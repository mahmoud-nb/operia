import { db } from '../db'
import { listProviders } from './index'
import { routingUsage } from './plan'
import { PROVIDER_WIDE_ERRORS } from './types'
import { resultSignals } from './results'

// Comparatif des modèles : tarifs, coût d'une exécution type dans cet espace de
// travail, et ce qui a été observé dans le journal (coût, durée, échecs, qualité).

const DAYS = 90
/** Profil par défaut tant qu'aucune exécution réelle n'a été mesurée. */
const DEFAULT_PROFILE = { input: 20_000, output: 1_000 }

function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

export interface Observed {
  runs: number
  failed: number
  avgCost: number | null
  avgDurationMs: number | null
  avgInput: number | null
  avgOutput: number | null
  rating: number | null
  ratingCount: number
  autoScore: number | null
  autoScoreCount: number
}

export interface UsageProfile {
  input: number
  output: number
  runs: number
  measured: boolean
}

let cached: { at: number, profile: UsageProfile, observed: Map<string, Observed> } | null = null

/**
 * Observations du journal sur 90 jours, tous business confondus : profil d'une
 * exécution type et, par modèle (« fournisseur:modèle »), exécutions, échecs,
 * coût, durée et notes. Mises en cache une minute (consultées à chaque exécution).
 */
export async function observations(): Promise<{ profile: UsageProfile, observed: Map<string, Observed> }> {
  if (cached && Date.now() - cached.at < 60_000) return cached
  const since = new Date(Date.now() - DAYS * 86_400_000)
  const runs = await db().run.findMany({
    where: { startedAt: { gt: since }, provider: { not: 'simulation' } },
    select: { provider: true, model: true, status: true, cost: true, durationMs: true, inputTokens: true, outputTokens: true, rating: true, autoScore: true, routing: true },
  })

  // Profil d'une exécution type : médiane des exécutions réussies (robuste aux extrêmes).
  const done = runs.filter(r => r.status === 'done' && r.inputTokens > 0)
  const profile = done.length
    ? { input: median(done.map(r => r.inputTokens)), output: median(done.map(r => r.outputTokens)), runs: done.length, measured: true }
    : { ...DEFAULT_PROFILE, runs: 0, measured: false }

  const groups = new Map<string, typeof runs>()
  for (const run of runs) {
    const key = `${run.provider}:${run.model}`
    groups.set(key, [...(groups.get(key) ?? []), run])
  }
  const observed = new Map<string, Observed>()
  for (const [key, list] of groups) {
    const ok = list.filter(r => r.status === 'done')
    const ratings = list.filter(r => r.rating != null).map(r => r.rating!)
    const scores = list.filter(r => r.autoScore != null).map(r => r.autoScore!)
    observed.set(key, {
      runs: list.length,
      // Une panne du fournisseur (réseau, clé, débit) n'est pas imputée au modèle.
      failed: list.filter(r => r.status === 'failed' && !PROVIDER_WIDE_ERRORS.has(String((r.routing as Record<string, any>)?.providerError ?? ''))).length,
      avgCost: mean(ok.map(r => r.cost)),
      avgDurationMs: mean(ok.map(r => r.durationMs)),
      avgInput: mean(ok.map(r => r.inputTokens)),
      avgOutput: mean(ok.map(r => r.outputTokens)),
      rating: mean(ratings),
      ratingCount: ratings.length,
      autoScore: mean(scores),
      autoScoreCount: scores.length,
    })
  }
  cached = { at: Date.now(), profile, observed }
  return cached
}

/** À appeler quand une note change, pour que le routage en tienne compte sans attendre. */
export function invalidateObservations(): void {
  cached = null
}

/** Coût d'une exécution type ($) pour un modèle, ou null si son tarif est inconnu. */
export function typicalCost(profile: UsageProfile, input: number | null | undefined, output: number | null | undefined): number | null {
  return input != null && output != null ? (profile.input * input + profile.output * output) / 1_000_000 : null
}

export async function compareModels() {
  const providers = await listProviders()
  const { profile, observed } = await observations()
  const typical = (input: number | null, output: number | null) => typicalCost(profile, input, output)

  const rows = []
  const listed = new Set<string>()
  for (const provider of providers) {
    if (provider.kind === 'simulation' || provider.embeddingsOnly) continue
    const ready = provider.enabled && (provider.hasKey || provider.keyless)
    for (const model of provider.models) {
      const key = `${provider.id}:${model.id}`
      const seen = observed.get(key) ?? null
      // Modèles utilisables, et ceux qui ont servi même si le fournisseur est désactivé depuis.
      if (!ready && !seen) continue
      listed.add(key)
      rows.push({
        key,
        provider: provider.id,
        providerName: provider.name,
        model: model.id,
        label: model.label || model.id,
        tier: model.tier,
        in: model.in,
        out: model.out,
        // Sans tarif de cache connu, le coût est calculé à 10 % du prix d'entrée (estimation).
        cacheRead: model.cacheRead ?? (model.in != null ? Math.round(model.in * 0.1 * 10_000) / 10_000 : null),
        cacheEstimated: model.cacheRead == null && model.in != null,
        context: model.context ?? null,
        priceSource: model.priceSource ?? null,
        priceUpdatedAt: model.priceUpdatedAt ?? null,
        pricesAsOf: provider.pricesAsOf || null,
        priceHint: model.priceHint ?? null,
        available: ready,
        typicalCost: typical(model.in, model.out),
        observed: seen,
      })
    }
  }
  // Modèles qui ont servi mais ne figurent plus dans la liste de leur fournisseur.
  for (const [key, seen] of observed) {
    if (listed.has(key)) continue
    const [provider, ...rest] = key.split(':')
    rows.push({
      key,
      provider: provider!,
      providerName: providers.find(p => p.id === provider)?.name ?? provider!,
      model: rest.join(':'),
      label: rest.join(':'),
      tier: null,
      in: null,
      out: null,
      cacheRead: null,
      cacheEstimated: false,
      context: null,
      priceSource: null,
      priceUpdatedAt: null,
      pricesAsOf: null,
      priceHint: null,
      available: false,
      typicalCost: null,
      observed: seen,
    })
  }
  // Modèles retenus par le routage pour chaque niveau, et ceux qui servent de repli.
  const [usage, signals] = await Promise.all([routingUsage(), resultSignals()])
  return { profile, days: DAYS, rows: rows.map(row => ({ ...row, results: signals.get(row.key) ?? null, chosenFor: usage[row.key]?.chosenFor ?? [], fallbackFor: usage[row.key]?.fallbackFor ?? [] })) }
}
