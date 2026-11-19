import { catalog, type CatalogModel, type CatalogProvider } from '../catalog'
import { db } from '../db'
import { t } from '../i18n'

// Tarifs des modèles et leur provenance.
//
// Les fournisseurs n'indiquent pas leurs prix dans la liste de leurs modèles. Chaque
// tarif garde donc sa source :
//  - catalog    : catalogue d'Operia, vérifié sur la page officielle du fournisseur ;
//  - openrouter : catalogue public d'OpenRouter, appliqué seulement quand le nom du
//                 modèle correspond exactement (suggestion datée, à vérifier) ;
//  - manual     : saisi par l'utilisateur, jamais écrasé ;
//  - local      : modèle exécuté sur la machine (Ollama), gratuit.
// Le catalogue d'OpenRouter n'est consulté que sur demande (bouton « Tester »).

export type PriceSource = 'catalog' | 'openrouter' | 'manual' | 'local'

export interface PriceSummary {
  updated: number
  filled: number
  unchanged: number
  missing: string[]
  hints: number
  marketError: string
}

const MARKET_URL = () => process.env.OPERIA_PRICES_URL || 'https://openrouter.ai/api/v1/models'
const MARKET_TTL = 6 * 3_600_000

/** Préfixe des modèles de chaque fournisseur dans le catalogue d'OpenRouter. */
const VENDORS: Record<string, string> = { openai: 'openai', anthropic: 'anthropic', google: 'google', mistral: 'mistralai', deepseek: 'deepseek' }

interface MarketPrice {
  id: string
  in: number
  out: number
  cacheRead: number | null
}

let market: { at: number, prices: MarketPrice[] } | null = null

const perMillion = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) return null
  return Math.round(number * 1_000_000 * 10_000) / 10_000
}

async function marketPrices(): Promise<MarketPrice[]> {
  if (market && Date.now() - market.at < MARKET_TTL) return market.prices
  const response = await fetch(MARKET_URL(), { headers: { 'user-agent': 'operia', accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(t('prices.unreachable', { status: response.status }))
  const data: any = await response.json()
  const prices = (Array.isArray(data?.data) ? data.data : [])
    // Les variantes (« :free », « :batch »…) ne sont pas le tarif de référence.
    .filter((m: any) => typeof m?.id === 'string' && !m.id.includes(':') && m.pricing)
    .map((m: any) => ({ id: m.id.toLowerCase(), in: perMillion(m.pricing.prompt), out: perMillion(m.pricing.completion), cacheRead: perMillion(m.pricing.input_cache_read) }))
    .filter((p: any): p is MarketPrice => p.in !== null && p.out !== null)
  market = { at: Date.now(), prices }
  return prices
}

/** Identifiant comparable : minuscules, sans préfixe « models/ », points remplacés par des tirets. */
const normalize = (id: string) => id.toLowerCase().replace(/^models\//, '').replace(/\./g, '-')

/** Correspondance exacte uniquement : un tarif approximatif serait pire qu'un tarif absent. */
function marketMatch(providerId: string, modelId: string, prices: MarketPrice[]): MarketPrice | null {
  const id = normalize(modelId)
  if (providerId === 'openrouter') return prices.find(p => normalize(p.id) === id) ?? null
  const vendor = VENDORS[providerId]
  if (vendor) return prices.find(p => normalize(p.id) === `${vendor}/${id}`) ?? null
  // Autres fournisseurs (service personnalisé…) : nom identique chez un seul éditeur.
  const candidates = prices.filter(p => normalize(p.id.split('/').pop() ?? '') === id)
  return candidates.length === 1 ? candidates[0]! : null
}

const hasPrice = (model: CatalogModel) => model.in != null && model.out != null
const samePrice = (a: { in: number | null, out: number | null, cacheRead?: number | null }, b: { in: number | null, out: number | null, cacheRead?: number | null }) =>
  a.in === b.in && a.out === b.out && (a.cacheRead ?? null) === (b.cacheRead ?? null)

function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost')
  }
  catch {
    return false
  }
}

/** Source d'un tarif enregistré avant le suivi de provenance. */
function inferSource(model: CatalogModel, known?: CatalogModel): void {
  if (model.priceSource || !hasPrice(model)) return
  model.priceSource = known && hasPrice(known) && samePrice(model, known) ? 'catalog' : 'manual'
}

/**
 * Applique les tarifs du catalogue d'Operia : complète les tarifs absents et met à
 * jour ceux qui viennent du catalogue. Les tarifs saisis par l'utilisateur restent.
 * Retourne true si un modèle a changé.
 */
export function applyCatalogPrices(models: CatalogModel[], def: CatalogProvider | undefined): boolean {
  let changed = false
  const now = new Date().toISOString()
  for (const model of models) {
    const known = def?.models.find(m => m.id === model.id)
    const before = JSON.stringify(model)
    inferSource(model, known)
    if (known && hasPrice(known) && model.priceSource !== 'manual' && !(model.priceSource === 'catalog' && samePrice(model, known))) {
      Object.assign(model, { in: known.in, out: known.out, cacheRead: known.cacheRead ?? null, priceSource: 'catalog', priceUpdatedAt: now })
    }
    if (known?.context && !model.context) model.context = known.context
    if ((!model.label || model.label === model.id) && known?.label) model.label = known.label
    if (JSON.stringify(model) !== before) changed = true
  }
  return changed
}

/**
 * Met à jour les tarifs d'un fournisseur (bouton « Tester et découvrir les modèles ») :
 * catalogue d'Operia d'abord, puis OpenRouter pour les modèles qu'il ne connaît pas.
 * Pour un tarif saisi à la main, un écart avec la référence est seulement signalé.
 */
export async function refreshPrices(providerId: string): Promise<PriceSummary> {
  const row = await db().provider.findUniqueOrThrow({ where: { id: providerId } })
  const { providers } = await catalog('en')
  const def = providers.find(p => p.id === providerId)
  const models = (row.models as unknown as CatalogModel[]).map(m => ({ ...m }))
  const summary: PriceSummary = { updated: 0, filled: 0, unchanged: 0, missing: [], hints: 0, marketError: '' }
  const now = new Date().toISOString()
  const local = providerId === 'ollama' && isLocalUrl(row.baseUrl)
  let prices: MarketPrice[] | null = null
  const lookup = async (modelId: string) => {
    if (prices === null) {
      prices = await marketPrices().catch((error: any) => {
        summary.marketError = error?.message ?? String(error)
        return []
      })
    }
    return marketMatch(providerId, modelId, prices)
  }

  for (const model of models) {
    const known = def?.models.find(m => m.id === model.id)
    inferSource(model, known)
    let reference: { in: number, out: number, cacheRead: number | null, source: PriceSource } | null = null
    if (local) reference = { in: 0, out: 0, cacheRead: 0, source: 'local' }
    else if (known && hasPrice(known)) reference = { in: known.in!, out: known.out!, cacheRead: known.cacheRead ?? null, source: 'catalog' }
    else {
      const hit = await lookup(model.id)
      if (hit) reference = { in: hit.in, out: hit.out, cacheRead: hit.cacheRead, source: 'openrouter' }
    }

    if (model.priceSource === 'manual') {
      if (reference && !samePrice(model, reference)) {
        model.priceHint = { in: reference.in, out: reference.out, cacheRead: reference.cacheRead, source: reference.source, at: now }
        summary.hints++
      }
      else delete model.priceHint
      summary.unchanged++
      continue
    }
    delete model.priceHint
    if (!reference) {
      if (!hasPrice(model)) summary.missing.push(model.id)
      else summary.unchanged++
      continue
    }
    if (samePrice(model, reference) && model.priceSource === reference.source) {
      summary.unchanged++
      continue
    }
    const had = hasPrice(model)
    Object.assign(model, { in: reference.in, out: reference.out, cacheRead: reference.cacheRead, priceSource: reference.source, priceUpdatedAt: now })
    if (had) summary.updated++
    else summary.filled++
  }
  await db().provider.update({ where: { id: providerId }, data: { models: models as never } })
  return summary
}

/**
 * Provenance des tarifs après une modification dans les réglages : un tarif changé à
 * la main devient « saisi par vous » ; appliquer une suggestion garde sa source ; un
 * tarif vidé redevient automatique.
 */
export function withProvenance(stored: CatalogModel[], incoming: CatalogModel[]): CatalogModel[] {
  const now = new Date().toISOString()
  return incoming.map((input) => {
    const model: CatalogModel = { ...input }
    for (const key of ['in', 'out', 'cacheRead'] as const) {
      const value = model[key] as unknown
      if (value === '' || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) model[key] = null
    }
    const previous = stored.find(m => m.id === model.id)
    if (!hasPrice(model)) {
      delete model.priceSource
      delete model.priceUpdatedAt
      delete model.priceHint
      return model
    }
    if (previous && samePrice(previous, model)) return model
    const hint = previous?.priceHint
    if (hint && samePrice(hint, model)) {
      Object.assign(model, { priceSource: hint.source, priceUpdatedAt: now })
    }
    else Object.assign(model, { priceSource: 'manual', priceUpdatedAt: now })
    delete model.priceHint
    return model
  })
}
