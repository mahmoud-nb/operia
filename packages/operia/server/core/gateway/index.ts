import { catalog, type CatalogModel } from '../catalog'
import { decrypt, encrypt, mask } from '../crypto'
import { db, getSetting, setSetting } from '../db'
import { t, uiLocale } from '../i18n'
import { anthropicChat, anthropicModels } from './anthropic'
import { openaiChat, openaiModels } from './openai-compat'
import { applyCatalogPrices, refreshPrices, withProvenance, type PriceSummary } from './prices'
import { simulationChat } from './simulation'
import type { ChatRequest, ChatResponse, ProviderRuntime } from './types'
import { GatewayError } from './types'

// LLM Gateway : fournisseurs, catalogue de modèles, routage par niveau et calcul
// des coûts. Les agents ne connaissent qu'un niveau (reasoning / balanced / fast) ;
// la passerelle choisit le modèle concret selon ce qui est configuré.

export type Tier = 'reasoning' | 'balanced' | 'fast'
export const TIERS: Tier[] = ['reasoning', 'balanced', 'fast']

export const PRIORITY = ['anthropic', 'openai', 'google', 'mistral', 'deepseek', 'groq', 'openrouter', 'voyage', 'ollama', 'custom', 'simulation']

const tierName = (tier: Tier) => t(`tiers.${tier}`)

/** Crée les fournisseurs du catalogue au premier démarrage, et met à jour les modèles connus. */
export async function seedProviders(): Promise<void> {
  const { providers } = await catalog('en')
  for (const provider of providers) {
    const existing = await db().provider.findUnique({ where: { id: provider.id } })
    if (!existing) {
      await db().provider.create({
        data: {
          id: provider.id,
          name: provider.name,
          kind: provider.kind,
          baseUrl: provider.baseUrl,
          enabled: provider.kind === 'simulation',
          models: provider.models.map(m => (hasCatalogPrice(m) ? { ...m, priceSource: 'catalog', priceUpdatedAt: new Date().toISOString() } : m)) as never,
          options: (provider.options ?? {}) as never,
        },
      })
    }
    else if (provider.models.length) {
      // Conserve les ajouts et réglages de l'utilisateur, ajoute les nouveaux modèles du
      // catalogue, et applique ses tarifs (absents, ou venant d'une version précédente
      // du catalogue). Les tarifs saisis à la main ne sont jamais modifiés.
      const merged = (existing.models as unknown as CatalogModel[]).map(m => ({ ...m }))
      let changed = applyCatalogPrices(merged, provider)
      for (const model of provider.models) {
        if (!merged.some(m => m.id === model.id)) {
          merged.push(hasCatalogPrice(model) ? { ...model, priceSource: 'catalog', priceUpdatedAt: new Date().toISOString() } : model)
          changed = true
        }
      }
      if (changed) await db().provider.update({ where: { id: provider.id }, data: { models: merged as never } })
    }
  }
}

const hasCatalogPrice = (model: CatalogModel) => model.in != null && model.out != null

async function envKeyOf(id: string): Promise<string> {
  const { providers } = await catalog('en')
  const name = providers.find(p => p.id === id)?.envKey
  return name ? (process.env[name] ?? '') : ''
}

export async function runtimeOf(row: { id: string, kind: string, baseUrl: string, apiKey: string, options: unknown }): Promise<ProviderRuntime> {
  return {
    id: row.id,
    kind: row.kind as ProviderRuntime['kind'],
    baseUrl: row.baseUrl,
    apiKey: decrypt(row.apiKey) || (await envKeyOf(row.id)),
    options: (row.options ?? {}) as Record<string, any>,
  }
}

/** Vue des fournisseurs pour l'interface : jamais de clé en clair. Nom et note dans la langue de l'interface. */
export async function listProviders() {
  const { providers: defs } = await catalog(uiLocale())
  const rows = await db().provider.findMany()
  return rows
    .sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id))
    .map((row) => {
      const def = defs.find(d => d.id === row.id)
      const stored = decrypt(row.apiKey)
      const fromEnv = !stored && def?.envKey ? Boolean(process.env[def.envKey]) : false
      return {
        id: row.id,
        name: def?.name ?? row.name,
        kind: row.kind,
        baseUrl: row.baseUrl,
        enabled: row.enabled,
        keyless: Boolean(def?.keyless) || row.kind === 'simulation',
        hasKey: Boolean(stored) || fromEnv,
        keyPreview: stored ? mask(stored) : '',
        keyFromEnv: fromEnv,
        envKey: def?.envKey ?? '',
        note: def?.note ?? '',
        embeddingsOnly: Boolean(def?.embeddingsOnly),
        pricesAsOf: def?.pricesAsOf ?? '',
        embeddings: def?.embeddings ?? [],
        models: row.models as unknown as CatalogModel[],
        options: row.options as Record<string, any>,
      }
    })
}

export async function updateProvider(id: string, patch: { apiKey?: string, baseUrl?: string, enabled?: boolean, models?: CatalogModel[], options?: Record<string, any> }) {
  const data: Record<string, any> = {}
  if (patch.apiKey !== undefined) data.apiKey = encrypt(patch.apiKey.trim())
  if (patch.baseUrl !== undefined) data.baseUrl = patch.baseUrl.trim()
  if (patch.enabled !== undefined) data.enabled = patch.enabled
  if (patch.models !== undefined) {
    const stored = (await db().provider.findUniqueOrThrow({ where: { id } })).models as unknown as CatalogModel[]
    data.models = withProvenance(stored, patch.models)
  }
  if (patch.options !== undefined) data.options = patch.options
  await db().provider.update({ where: { id }, data })
}

function guessTier(id: string): Tier {
  const name = id.toLowerCase()
  if (/(mini|nano|flash|haiku|small|lite|instant|8b|tiny)/.test(name)) return 'fast'
  if (/(opus|pro|large|ultra|reason|o1|o3|o4|max|fable|mythos)/.test(name)) return 'reasoning'
  return 'balanced'
}

/** Interroge le fournisseur pour découvrir ses modèles ; les tarifs inconnus restent à renseigner. */
export async function syncModels(id: string): Promise<CatalogModel[]> {
  const row = await db().provider.findUniqueOrThrow({ where: { id } })
  if (row.kind === 'simulation') return row.models as unknown as CatalogModel[]
  const runtime = await runtimeOf(row)
  const remote = runtime.kind === 'anthropic' ? await anthropicModels(runtime) : await openaiModels(runtime)
  const current = row.models as unknown as CatalogModel[]
  const merged: CatalogModel[] = [...current]
  for (const model of remote) {
    if (merged.some(m => m.id === model.id)) continue
    if (/(embed|whisper|tts|audio|image|dall|moderation|rerank|guard)/i.test(model.id)) continue
    merged.push({ id: model.id, label: model.label || model.id, tier: guessTier(model.id), in: null, out: null, context: (model as any).context })
  }
  await db().provider.update({ where: { id }, data: { models: merged as never } })
  return merged
}

export async function testProvider(id: string): Promise<{ ok: boolean, message: string, models?: number, prices?: PriceSummary }> {
  try {
    const { providers } = await catalog('en')
    if (providers.find(p => p.id === id)?.embeddingsOnly) {
      // Pas de liste de modèles chez un fournisseur d'embeddings : on vectorise un mot.
      const { testEmbeddings } = await import('../embeddings')
      await testEmbeddings(id)
      return { ok: true, message: t('gateway.connected') }
    }
    const models = await syncModels(id)
    // Même geste : vérifier ce que propose le fournisseur, modèles et tarifs.
    const prices = await refreshPrices(id)
    return { ok: true, message: t('gateway.connected'), models: models.length, prices }
  }
  catch (error: any) {
    return { ok: false, message: error?.message ?? String(error) }
  }
}

// ───────────── Routage ─────────────

export interface Resolved {
  provider: ProviderRuntime
  model: string
  info?: CatalogModel
  reason: string
}

type Routing = Partial<Record<Tier, string>> // "provider:model"

export const getRouting = () => getSetting<Routing>('routing.tiers', {})
export const setRouting = (routing: Routing) => setSetting('routing.tiers', routing)

export async function usableProviders() {
  const rows = await db().provider.findMany({ where: { enabled: true } })
  const { providers } = await catalog('en')
  const usable = []
  for (const row of rows.sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id))) {
    const runtime = await runtimeOf(row)
    const def = providers.find(p => p.id === row.id)
    const ready = runtime.kind === 'simulation' || Boolean(runtime.apiKey) || Boolean(def?.keyless)
    if (ready) usable.push({ row, runtime, models: row.models as unknown as CatalogModel[] })
  }
  return usable
}

function parseRef(ref: string): { provider: string, model: string } | null {
  const index = ref.indexOf(':')
  return index > 0 ? { provider: ref.slice(0, index), model: ref.slice(index + 1) } : null
}

/**
 * Choisit le modèle d'un agent : surcharge explicite > routage défini dans les
 * réglages > premier fournisseur réel disponible pour ce niveau > simulation.
 * La raison est rédigée dans la langue de l'interface.
 */
export async function resolveModel(tier: Tier, override = ''): Promise<Resolved> {
  const usable = await usableProviders()
  const find = (ref: string) => {
    const parsed = parseRef(ref)
    const entry = parsed && usable.find(u => u.row.id === parsed.provider)
    if (!parsed || !entry) return null
    return { provider: entry.runtime, model: parsed.model, info: entry.models.find(m => m.id === parsed.model) }
  }

  if (override) {
    const hit = find(override)
    if (hit) return { ...hit, reason: t('gateway.reasonOverride') }
  }

  const routing = await getRouting()
  if (routing[tier]) {
    const hit = find(routing[tier]!)
    if (hit) return { ...hit, reason: t('gateway.reasonRouting', { tier: tierName(tier) }) }
  }

  for (const entry of usable) {
    if (entry.runtime.kind === 'simulation') continue
    const model = entry.models.find(m => m.tier === tier) ?? entry.models.find(m => m.tier === 'balanced') ?? entry.models[0]
    if (model) {
      return {
        provider: entry.runtime,
        model: model.id,
        info: model,
        reason: t('gateway.reasonBest', { tier: tierName(tier), provider: entry.row.name }),
      }
    }
  }

  const simulation = usable.find(u => u.runtime.kind === 'simulation')
  if (simulation) return { provider: simulation.runtime, model: 'simulation', info: simulation.models[0], reason: t('gateway.reasonSimulation') }
  throw new GatewayError(t('errors.noProvider'), 'no_provider')
}

export async function hasRealProvider(): Promise<boolean> {
  return (await usableProviders()).some(u => u.runtime.kind !== 'simulation' && u.models.length > 0)
}

// ───────────── Appel ─────────────

/**
 * Coût d'un appel. `usage.input` exclut les tokens lus depuis le cache, comptés à
 * part à leur propre tarif (Anthropic et adaptateur compatible OpenAI normalisés).
 */
export function costOf(usage: ChatResponse['usage'], info?: CatalogModel): number {
  if (!info || info.in == null || info.out == null) return 0
  const cacheRead = info.cacheRead ?? info.in * 0.1
  const input = usage.input * info.in + usage.cacheRead * cacheRead + usage.cacheWrite * info.in * 1.25
  return (input + usage.output * info.out) / 1_000_000
}

export async function chat(resolved: Resolved, req: Omit<ChatRequest, 'model'>): Promise<ChatResponse & { cost: number }> {
  const full: ChatRequest = { ...req, model: resolved.model }
  let response: ChatResponse
  if (resolved.provider.kind === 'anthropic') response = await anthropicChat(resolved.provider, full, resolved.info)
  else if (resolved.provider.kind === 'openai-compat') response = await openaiChat(resolved.provider, full)
  else response = await simulationChat(full)
  return { ...response, cost: costOf(response.usage, resolved.info) }
}

/** Le fournisseur sait-il chercher sur le web nativement pour ce modèle ? */
export function nativeWebSearch(resolved: Resolved): boolean {
  return resolved.provider.kind === 'anthropic' && Boolean(resolved.info?.webSearch)
}
