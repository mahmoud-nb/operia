import { catalog } from '../catalog'
import { db, getSetting, setSetting } from '../db'
import { fail, t, uiLocale } from '../i18n'
import { usableProviders } from './index'
import type { ProviderRuntime } from './types'

// Solde des comptes chez les fournisseurs d'IA.
//
// Le solde appartient au compte, pas à un modèle ni à un business. Deux sources :
//  - api    : le fournisseur le donne avec la clé (DeepSeek, OpenRouter) ;
//  - manual : aucun accès prévu avec une clé ordinaire (Anthropic, OpenAI, Google…).
//             L'utilisateur saisit le montant lu chez le fournisseur ; Operia en retire
//             le coût estimé de ses propres appels depuis. C'est donc une estimation.
// La clé ne part que vers l'adresse du fournisseur auquel elle appartient.

interface Amount { currency: string, amount: number }
interface Reading { amounts: Amount[], available: boolean, /** Plafond de la clé, pas solde du compte. */ keyLimit?: boolean }
interface Entered { amount: number, at: string }

export interface BalanceView {
  id: string
  name: string
  source: 'api' | 'manual' | 'none'
  amounts: Amount[]
  keyLimit: boolean
  /** Date de lecture (api) ou de saisie (manual). */
  at: string | null
  entered: number | null
  spent7: number
  state: 'ok' | 'low' | 'empty' | 'unknown'
  error: string
  billingUrl: string
}

const DAY = 86_400_000
const TTL = 5 * 60_000
const ENTERED = 'provider.balances'
const MAX_AMOUNT = 1_000_000

async function get(provider: ProviderRuntime, path: string): Promise<{ status: number, data: any }> {
  const base = provider.baseUrl.replace(/\/+$/, '')
  const response = await fetch(`${base}${path}`, {
    headers: { accept: 'application/json', authorization: `Bearer ${provider.apiKey}` },
    signal: AbortSignal.timeout(10_000),
  })
  return { status: response.status, data: response.ok ? await response.json().catch(() => null) : null }
}

const failed = (provider: ProviderRuntime, status: number) => new Error(status === 401 ? t('gateway.authInvalid', { provider: provider.name }) : t('balance.unreadable', { status }))

/** Lecture propre à chaque fournisseur ; `null` : il ne donne pas de solde pour cette clé. */
const READERS: Record<string, (provider: ProviderRuntime) => Promise<Reading | null>> = {
  // https://api-docs.deepseek.com/api/get-user-balance : montants en texte, une ligne par devise.
  deepseek: async (provider) => {
    const { status, data } = await get({ ...provider, baseUrl: provider.baseUrl.replace(/\/v1\/*$/, '') }, '/user/balance')
    if (status !== 200) throw failed(provider, status)
    const all: Amount[] = (Array.isArray(data?.balance_infos) ? data.balance_infos : [])
      .map((info: any) => ({ currency: String(info?.currency ?? 'USD'), amount: Number(info?.total_balance) }))
      .filter((info: Amount) => Number.isFinite(info.amount))
    if (!all.length) throw failed(provider, status)
    const held = all.filter(info => info.amount !== 0)
    return { amounts: held.length ? held : all.slice(0, 1), available: data.is_available !== false }
  },
  // Le crédit du compte demande une clé de gestion ; une clé ordinaire donne au mieux son propre plafond.
  openrouter: async (provider) => {
    const credits = await get(provider, '/credits')
    const { total_credits: bought, total_usage: used } = credits.data?.data ?? {}
    if (typeof bought === 'number' && typeof used === 'number') return { amounts: [{ currency: 'USD', amount: bought - used }], available: bought - used > 0 }
    const key = await get(provider, '/key')
    if (key.status !== 200) throw failed(provider, key.status)
    const left = key.data?.data?.limit_remaining
    return typeof left === 'number' ? { amounts: [{ currency: 'USD', amount: left }], available: left > 0, keyLimit: true } : null
  },
}

const cache = new Map<string, { until: number, at: string, reading: Reading | null, error: string }>()

/** À appeler quand un fournisseur change (clé, adresse). */
export const forgetBalance = (id: string): void => {
  cache.delete(id)
}

async function read(provider: ProviderRuntime, fresh: boolean) {
  const known = cache.get(provider.id)
  if (known && !fresh && known.until > Date.now()) return known
  let reading: Reading | null = null
  let error = ''
  try {
    reading = await READERS[provider.id]!(provider)
  }
  catch (failure: any) {
    error = failure?.name === 'TimeoutError' || failure?.message === 'fetch failed' ? t('balance.unreachable') : failure?.message ?? String(failure)
  }
  const entry = { until: Date.now() + (error ? TTL / 5 : TTL), at: new Date().toISOString(), reading, error }
  cache.set(provider.id, entry)
  return entry
}

/** Solde de chaque fournisseur payant et actif. */
export async function providerBalances(fresh = false): Promise<BalanceView[]> {
  const [usable, { providers: defs }, entered, week] = await Promise.all([
    usableProviders(),
    catalog(uiLocale()),
    getSetting<Record<string, Entered>>(ENTERED, {}),
    db().run.groupBy({ by: ['provider'], where: { startedAt: { gte: new Date(Date.now() - 7 * DAY) } }, _sum: { cost: true } }),
  ])
  return Promise.all(usable
    // Rien à payer en simulation, ni pour un modèle exécuté sur la machine.
    .filter(({ row, runtime }) => runtime.kind !== 'simulation' && row.id !== 'ollama' && Boolean(runtime.apiKey))
    .map(async ({ row, runtime }) => {
      const def = defs.find(item => item.id === row.id)
      const spent7 = week.find(item => item.provider === row.id)?._sum.cost ?? 0
      const view: BalanceView = { id: row.id, name: def?.name ?? row.name, source: 'none', amounts: [], keyLimit: false, at: null, entered: entered[row.id]?.amount ?? null, spent7, state: 'unknown', error: '', billingUrl: def?.billingUrl ?? '' }
      let available = true
      const known = READERS[row.id] ? await read(runtime, fresh) : null
      if (known?.reading) {
        Object.assign(view, { source: 'api', amounts: known.reading.amounts, keyLimit: Boolean(known.reading.keyLimit), at: known.at })
        available = known.reading.available
      }
      else if (entered[row.id]) {
        const { amount, at } = entered[row.id]!
        const { _sum } = await db().run.aggregate({ where: { provider: row.id, startedAt: { gte: new Date(at) } }, _sum: { cost: true } })
        Object.assign(view, { source: 'manual', amounts: [{ currency: 'USD', amount: Math.max(0, amount - (_sum.cost ?? 0)) }], at })
      }
      view.error = known?.error ?? ''
      if (view.amounts.length) {
        const dollars = view.amounts.every(item => item.currency === 'USD') ? view.amounts.reduce((sum, item) => sum + item.amount, 0) : null
        view.state = !available || view.amounts.every(item => item.amount <= 0) ? 'empty' : dollars !== null && dollars < spent7 ? 'low' : 'ok'
      }
      return view
    }))
}

/** Solde lu par l'utilisateur chez le fournisseur ; vide pour l'oublier. */
export async function enterBalance(id: string, value: unknown): Promise<BalanceView[]> {
  await db().provider.findUniqueOrThrow({ where: { id } })
  const text = String(value ?? '').replace(/\s/g, '').replace(',', '.')
  const balances = { ...(await getSetting<Record<string, Entered>>(ENTERED, {})) }
  if (text) {
    const amount = Number(text)
    if (!(amount >= 0 && amount <= MAX_AMOUNT)) fail('balance.invalid')
    balances[id] = { amount: Math.round(amount * 100) / 100, at: new Date().toISOString() }
  }
  else {
    delete balances[id]
  }
  await setSetting(ENTERED, balances)
  return providerBalances()
}
