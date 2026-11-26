import { catalog, type CatalogModel } from '../catalog'
import { getSetting, setSetting } from '../db'
import { fail, t, uiLocale } from '../i18n'
import { observations, typicalCost, type Observed, type UsageProfile } from './compare'
import { PRIORITY, getRouting, usableProviders, type Resolved, type Tier } from './index'
import { resultSignals, type ResultSignal } from './results'
import type { ProviderRuntime } from './types'
import { GatewayError } from './types'

// Routage des modèles.
//
// Un agent demande un niveau (raisonnement, équilibré, rapide). Le modèle est choisi :
//   1. modèle imposé dans la fiche de l'agent ;
//   2. modèle épinglé pour ce niveau dans les réglages ;
//   3. sinon, selon la stratégie :
//      - quality  : le meilleur modèle du niveau (ordre des fournisseurs, comme avant) ;
//      - balanced : le moins cher des modèles qui ont fait leurs preuves (qualité
//                   observée suffisante, peu d'échecs) ;
//      - economy  : gratuits et locaux d'abord, puis les moins chers.
// Résultats réels (réponses, engagement, clics des contenus produits par chaque
// modèle) : un modèle nettement meilleur est préféré, un modèle nettement moins bon
// passe après les autres — seulement quand l'écart est établi (voir results.ts).
// Les modèles suivants du classement servent de repli si le fournisseur tombe en
// panne. Une étape jugée faible peut être refaite avec un modèle plus puissant
// (escalade, voir orchestrator.ts).

export type Strategy = 'quality' | 'balanced' | 'economy'
export const STRATEGIES: Strategy[] = ['quality', 'balanced', 'economy']

export interface RoutingPolicy {
  strategy: Strategy
  /** Repli automatique sur un autre modèle quand un fournisseur échoue. */
  fallback: boolean
  /** Refaire une étape de mission jugée faible avec un modèle plus puissant. */
  escalation: boolean
  /** Note de l'orchestrateur (sur 5) à partir de laquelle une étape est refaite. */
  escalateBelow: number
  /** Tenir compte des résultats réels des contenus produits par chaque modèle. */
  useResults: boolean
}

export const DEFAULT_POLICY: RoutingPolicy = { strategy: 'balanced', fallback: true, escalation: false, escalateBelow: 2, useResults: true }

export async function getPolicy(): Promise<RoutingPolicy> {
  return { ...DEFAULT_POLICY, ...(await getSetting<Partial<RoutingPolicy>>('routing.policy', {})) }
}

export async function setPolicy(patch: Partial<RoutingPolicy>): Promise<RoutingPolicy> {
  const next = { ...(await getPolicy()) }
  if (patch.strategy !== undefined) {
    if (!STRATEGIES.includes(patch.strategy)) fail('routing.invalidStrategy')
    next.strategy = patch.strategy
  }
  if (typeof patch.fallback === 'boolean') next.fallback = patch.fallback
  if (typeof patch.escalation === 'boolean') next.escalation = patch.escalation
  if (typeof patch.useResults === 'boolean') next.useResults = patch.useResults
  if (patch.escalateBelow !== undefined) next.escalateBelow = Math.min(4, Math.max(1, Math.round(Number(patch.escalateBelow) || 2)))
  await setSetting('routing.policy', next)
  return next
}

// ───────────── Candidats et qualité observée ─────────────

/** Qualité présumée d'un modèle du catalogue tant qu'il n'a pas été évalué (sur 5). */
const PRIOR_QUALITY = 3.6
/** Poids de cet a priori, en nombre d'évaluations. */
const PRIOR_WEIGHT = 4
/** À partir de ce poids d'évaluations, un modèle est dit « éprouvé ». */
const PROVEN_EVIDENCE = 5

const TIER_RANK: Record<Tier, number> = { fast: 0, balanced: 1, reasoning: 2 }

export interface CandidateStats {
  quality: number
  evidence: number
  runs: number
  failureRate: number
  proven: boolean
  typicalCost: number | null
  free: boolean
  local: boolean
  /** Résultats réels des contenus produits par ce modèle (null : aucun résultat comparable). */
  results: ResultSignal | null
}

export interface Candidate {
  ref: string
  provider: ProviderRuntime
  providerName: string
  model: string
  info: CatalogModel
  tier: Tier
  priority: number
  order: number
  stats: CandidateStats
}

function statsOf(model: CatalogModel, seen: Observed | undefined, profile: UsageProfile, providerId: string, results: ResultSignal | null): CandidateStats {
  // Vos notes comptent double par rapport à celles de l'orchestrateur.
  const ratingWeight = 2 * (seen?.ratingCount ?? 0)
  const autoWeight = seen?.autoScoreCount ?? 0
  const evidence = ratingWeight + autoWeight
  const observed = evidence ? ((seen!.rating ?? 0) * ratingWeight + (seen!.autoScore ?? 0) * autoWeight) / evidence : 0
  const quality = (PRIOR_QUALITY * PRIOR_WEIGHT + observed * evidence) / (PRIOR_WEIGHT + evidence)
  const runs = seen?.runs ?? 0
  // Taux d'échec lissé : quelques échecs isolés ne disqualifient pas un modèle.
  const failureRate = ((seen?.failed ?? 0) + 0.2) / (runs + 4)
  const cost = typicalCost(profile, model.in, model.out)
  return {
    quality: Math.round(quality * 100) / 100,
    evidence,
    runs,
    failureRate: Math.round(failureRate * 1000) / 1000,
    proven: evidence >= PROVEN_EVIDENCE,
    typicalCost: cost,
    free: cost === 0,
    local: model.priceSource === 'local' || providerId === 'ollama',
    results,
  }
}

export async function candidates(): Promise<Candidate[]> {
  const [usable, { profile, observed }, { providers: defs }, signals] = await Promise.all([usableProviders(), observations(), catalog(uiLocale()), resultSignals()])
  const list: Candidate[] = []
  for (const entry of usable) {
    if (entry.runtime.kind === 'simulation') continue
    entry.models.forEach((model, order) => {
      const ref = `${entry.row.id}:${model.id}`
      list.push({
        ref,
        provider: entry.runtime,
        // Nom du fournisseur dans la langue de l'interface.
        providerName: defs.find(d => d.id === entry.row.id)?.name ?? entry.row.name,
        model: model.id,
        info: model,
        tier: (model.tier ?? 'balanced') as Tier,
        priority: PRIORITY.indexOf(entry.row.id) < 0 ? PRIORITY.length : PRIORITY.indexOf(entry.row.id),
        order,
        stats: statsOf(model, observed.get(ref), profile, entry.row.id, signals.get(ref) ?? null),
      })
    })
  }
  return list
}

/** Ordre des niveaux à essayer : le niveau demandé, puis au-dessus (qualité) ou en dessous (économie). */
function tierPreference(tier: Tier, strategy: Strategy): Tier[][] {
  if (tier === 'reasoning') return [['reasoning'], ['balanced'], ['fast']]
  if (tier === 'fast') return [['fast'], ['balanced'], ['reasoning']]
  if (strategy === 'economy') return [['balanced'], ['fast'], ['reasoning']]
  if (strategy === 'quality') return [['balanced'], ['reasoning'], ['fast']]
  // Équilibrée, sans modèle « équilibré » : les deux niveaux voisins sont comparés au prix.
  return [['balanced'], ['fast', 'reasoning']]
}

const byPriority = (a: Candidate, b: Candidate) => a.priority - b.priority || a.order - b.order
const byCost = (a: Candidate, b: Candidate) => {
  const ca = a.stats.typicalCost
  const cb = b.stats.typicalCost
  if (ca === null && cb === null) return byPriority(a, b)
  if (ca === null) return 1
  if (cb === null) return -1
  return ca - cb || byPriority(a, b)
}

/** Le modèle a-t-il le niveau requis pour la stratégie ? (qualité observée, échecs) */
function eligible(candidate: Candidate, strategy: Strategy): boolean {
  const { quality, failureRate, proven, local } = candidate.stats
  if (strategy === 'economy') return quality >= 2.8 && failureRate < 0.4
  if (strategy === 'balanced') return quality >= 3.3 && failureRate < 0.25 && (!local || (proven && quality >= 3.5))
  return failureRate < 0.5
}

/** Surcoût accepté (stratégie équilibrée) pour un modèle aux résultats nettement meilleurs. */
const RESULTS_PREMIUM = 3

/** Un modèle qui échoue peu, admissible ou non (notes encore faibles, pas encore éprouvé). */
const reliable = (c: Candidate) => c.stats.failureRate < 0.25

/**
 * Résultats réels, preuve plus forte que les notes : un modèle nettement moins bon passe
 * après toutes les alternatives fiables de son niveau ; un modèle nettement meilleur
 * passe devant, même si ses notes sont encore faibles (qualité : toujours ; équilibrée :
 * jusqu'à 3 fois le coût du moins cher ; économie : le coût reste le critère).
 */
function byResults(ok: Candidate[], rest: Candidate[], strategy: Strategy): Candidate[] {
  const verdict = (c: Candidate) => c.stats.results?.verdict
  const worse = [...ok, ...rest].filter(c => verdict(c) === 'worse')
  const okKept = ok.filter(c => verdict(c) !== 'worse')
  const restKept = rest.filter(c => verdict(c) !== 'worse')
  const fallback = restKept.filter(reliable)
  const failing = restKept.filter(c => !reliable(c))
  const pool = [...okKept, ...fallback]
  const costs = (okKept.length ? okKept : pool).map(c => c.stats.typicalCost).filter((v): v is number => v !== null)
  const cheapest = costs.length ? Math.min(...costs) : null
  const affordable = (c: Candidate) => strategy === 'quality'
    || (c.stats.typicalCost !== null && cheapest !== null && (cheapest === 0 ? c.stats.typicalCost === 0 : c.stats.typicalCost <= cheapest * RESULTS_PREMIUM))
  const better = strategy === 'economy'
    ? []
    : pool.filter(c => verdict(c) === 'better' && affordable(c)).sort((a, b) => b.stats.results!.lift - a.stats.results!.lift)
  return [...better, ...okKept.filter(c => !better.includes(c)), ...fallback.filter(c => !better.includes(c)), ...worse, ...failing]
}

/** Classement des candidats pour un niveau et une stratégie : le premier est le choix, les suivants le repli. */
export function rank(list: Candidate[], tier: Tier, strategy: Strategy, useResults = true): Candidate[] {
  const ranked: Candidate[] = []
  for (const levels of tierPreference(tier, strategy)) {
    const own = list.filter(c => levels.includes(c.tier))
    const ok = own.filter(c => eligible(c, strategy)).sort(strategy === 'quality' ? byPriority : byCost)
    const rest = own.filter(c => !eligible(c, strategy)).sort(byPriority)
    ranked.push(...(useResults ? byResults(ok, rest, strategy) : [...ok, ...rest]))
  }
  return ranked
}

/** Replis : d'autres fournisseurs d'abord (une panne touche souvent tout un fournisseur). */
function fallbackOrder(list: Candidate[], providerId: string): Candidate[] {
  return [...list.filter(c => c.provider.id !== providerId), ...list.filter(c => c.provider.id === providerId)]
}


const tierName = (tier: Tier) => t(`tiers.${tier}`)

function strategyReason(candidate: Candidate, tier: Tier, strategy: Strategy, useResults = true): string {
  const { typicalCost: cost, proven, free } = candidate.stats
  let reason: string
  if (strategy === 'quality') reason = t('gateway.reasonBest', { tier: tierName(tier), provider: candidate.providerName })
  else if (cost === null) reason = t('gateway.reasonUnknownPrice', { provider: candidate.providerName })
  else if (strategy === 'economy' && free) reason = t('gateway.reasonFree', { provider: candidate.providerName })
  else if (strategy === 'economy') reason = t('gateway.reasonEconomy', { tier: tierName(tier) })
  else reason = t(proven ? 'gateway.reasonBalanced' : 'gateway.reasonBalancedPresumed', { tier: tierName(tier) })
  if (candidate.tier !== tier) reason += ` ${t('gateway.reasonOtherTier', { tier: tierName(candidate.tier) })}`
  const results = candidate.stats.results
  if (useResults && results && strategy !== 'economy' && results.verdict === 'better') {
    reason = t('gateway.reasonResults', { lift: results.lift.toLocaleString(uiLocale() === 'fr' ? 'fr-FR' : 'en-US'), n: results.n, provider: candidate.providerName })
  }
  return reason
}

export type RoutingSource = 'agent' | 'manual' | 'strategy' | 'escalation' | 'simulation'

function toResolved(candidate: Candidate, reason: string, source: RoutingSource, strategy: Strategy): Resolved {
  return { provider: candidate.provider, model: candidate.model, info: candidate.info, reason, source, strategy, ref: candidate.ref, stats: candidate.stats, providerName: candidate.providerName }
}

/**
 * Choisit le modèle d'un agent : modèle imposé > modèle épinglé pour le niveau >
 * stratégie > simulation. Renvoie aussi la chaîne de repli (si activée).
 * La raison est rédigée dans la langue de l'interface.
 */
export async function resolveModel(tier: Tier, override = ''): Promise<Resolved> {
  const [list, policy, pinned] = await Promise.all([candidates(), getPolicy(), getRouting()])
  const ranked = rank(list, tier, policy.strategy, policy.useResults)

  let chosen: Resolved | null = null
  const forced = override && list.find(c => c.ref === override)
  if (forced) chosen = toResolved(forced, t('gateway.reasonOverride'), 'agent', policy.strategy)
  const pin = !chosen && pinned[tier] ? list.find(c => c.ref === pinned[tier]) : undefined
  if (pin) chosen = toResolved(pin, t('gateway.reasonRouting', { tier: tierName(tier) }), 'manual', policy.strategy)
  if (!chosen && ranked[0]) chosen = toResolved(ranked[0], strategyReason(ranked[0], tier, policy.strategy, policy.useResults), 'strategy', policy.strategy)

  if (!chosen) {
    const simulation = (await usableProviders()).find(u => u.runtime.kind === 'simulation')
    if (simulation) return { provider: simulation.runtime, model: 'simulation', info: simulation.models[0], reason: t('gateway.reasonSimulation'), source: 'simulation', strategy: policy.strategy, ref: 'simulation:simulation', providerName: t('routing.simulation'), alternatives: [] }
    throw new GatewayError(t('errors.noProvider'), 'no_provider')
  }

  const others = ranked.filter(c => c.ref !== chosen!.ref)
  chosen.alternatives = policy.fallback
    ? fallbackOrder(others, chosen.provider.id).slice(0, 3).map(c => toResolved(c, t('gateway.reasonFallback'), 'strategy', policy.strategy))
    : []
  return chosen
}

/** Modèle désigné explicitement (« fournisseur:modèle »), s'il est utilisable. */
export async function resolveRef(ref: string, source: RoutingSource, reason: string): Promise<Resolved | null> {
  const [list, policy] = await Promise.all([candidates(), getPolicy()])
  const hit = list.find(c => c.ref === ref)
  return hit ? { ...toResolved(hit, reason, source, policy.strategy), alternatives: [] } : null
}

/**
 * Modèle plus puissant pour refaire une étape jugée faible : le meilleur modèle du
 * niveau supérieur (ou du même niveau pour « raisonnement »), différent de celui utilisé.
 */
export async function escalationTarget(tier: Tier, usedRef: string): Promise<Candidate | null> {
  const [list, policy] = await Promise.all([candidates(), getPolicy()])
  const used = list.find(c => c.ref === usedRef)
  const floor = Math.max(TIER_RANK[tier], used ? TIER_RANK[used.tier] : 0)
  const target: Tier = floor >= 2 ? 'reasoning' : floor === 1 ? 'reasoning' : 'balanced'
  return rank(list, target, 'quality', policy.useResults).find(c => c.ref !== usedRef && TIER_RANK[c.tier] >= floor) ?? null
}
