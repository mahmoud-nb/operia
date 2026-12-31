import { db } from './db'
import { emit } from './bus'
import { canSee } from './person'
import { hasRealProvider } from './gateway'
import { fail, moneyLocale, t } from './i18n'
import { requireFeature } from './license'

// Budget mensuel d'un business : combien ses agents peuvent dépenser en modèles d'IA.
//
// Les dépenses viennent du journal (coût estimé de chaque exécution, en $US), par mois
// civil. À l'approche du plafond, un avertissement ; au plafond, plus aucun appel payant,
// sauf si l'utilisateur a choisi d'être seulement averti. Rien n'est perdu : un agent en
// plein travail conclut avec ce qu'il a, et la mission se met en pause avant l'étape suivante.

export type BudgetState = 'none' | 'ok' | 'alert' | 'reached'

const DAY = 86_400_000
export const DEFAULT_ALERT = 80
const MAX_BUDGET = 1_000_000

/** Mois civil en cours, à l'heure de la machine. */
export function budgetMonth(now = new Date()): { from: Date, to: Date } {
  return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: new Date(now.getFullYear(), now.getMonth() + 1, 1) }
}

export const formatDollars = (value: number) => value.toLocaleString(moneyLocale(), { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Exécutions en cours : leur coût n'est écrit dans le journal qu'à la fin.
const live = new Map<string, { businessId: string, cost: number }>()
export const trackCost = (runId: string, businessId: string, cost: number): void => {
  live.set(runId, { businessId, cost })
}
export const untrackCost = (runId: string): void => {
  live.delete(runId)
}
const liveCost = (businessId: string) => [...live.values()].reduce((sum, run) => (run.businessId === businessId ? sum + run.cost : sum), 0)

async function spentThisMonth(businessId: string): Promise<number> {
  const { _sum } = await db().run.aggregate({ where: { businessId, startedAt: { gte: budgetMonth().from } }, _sum: { cost: true } })
  return (_sum.cost ?? 0) + liveCost(businessId)
}

interface Limits { budget: number | null, budgetAlert: number, budgetStop: boolean }

function stateOf(limits: Limits, spent: number): BudgetState {
  if (limits.budget === null) return 'none'
  if (spent >= limits.budget) return 'reached'
  return spent >= limits.budget * limits.budgetAlert / 100 ? 'alert' : 'ok'
}

/**
 * Raison d'un blocage (texte pour l'utilisateur), ou chaîne vide si les agents peuvent
 * travailler. La simulation ne coûte rien : elle n'est jamais bloquée.
 */
export async function budgetBlock(businessId: string): Promise<string> {
  const business = await db().business.findUnique({ where: { id: businessId }, select: { name: true, budget: true, budgetAlert: true, budgetStop: true } })
  if (!business || business.budget === null || !business.budgetStop) return ''
  const spent = await spentThisMonth(businessId)
  if (spent < business.budget || !(await hasRealProvider())) return ''
  return t('budget.blocked', { name: business.name, spent: formatDollars(spent), limit: formatDollars(business.budget) })
}

/** Modèles utilisés depuis une date alors qu'ils n'ont pas de tarif : leur dépense compte pour 0. */
export async function unpricedModels(businessId: string, since: Date): Promise<string[]> {
  const used = await db().run.findMany({
    where: { businessId, startedAt: { gte: since }, provider: { not: 'simulation' } },
    distinct: ['provider', 'model'],
    select: { provider: true, model: true },
  })
  if (!used.length) return []
  const rows = await db().provider.findMany({ select: { id: true, models: true } })
  return used.filter(({ provider, model }) => {
    const info = ((rows.find(row => row.id === provider)?.models ?? []) as any[]).find(item => item.id === model)
    return !info || info.in == null || info.out == null
  }).map(({ provider, model }) => `${provider}:${model}`).sort()
}

/** Missions arrêtées par le budget : en pause, sans point de validation à décider. */
export async function pausedMissions(businessId: string) {
  return db().mission.findMany({
    where: { businessId, status: 'waiting', tasks: { none: { status: 'waiting' } } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, title: true, conversationId: true },
  })
}

export async function budgetView(businessId: string) {
  const { from, to } = budgetMonth()
  const [business, spent, unpriced, paused, real] = await Promise.all([
    db().business.findUniqueOrThrow({ where: { id: businessId }, select: { budget: true, budgetAlert: true, budgetStop: true } }),
    spentThisMonth(businessId),
    unpricedModels(businessId, from),
    pausedMissions(businessId),
    hasRealProvider(),
  ])
  const state = stateOf(business, spent)
  // Au rythme actuel ; trop tôt dans le mois, l'estimation n'aurait pas de sens.
  const elapsed = (Date.now() - from.getTime()) / DAY
  const forecast = elapsed >= 3 && spent > 0 ? spent / elapsed * ((to.getTime() - from.getTime()) / DAY) : null
  return {
    limit: business.budget,
    alert: business.budgetAlert,
    stop: business.budgetStop,
    spent,
    ratio: business.budget ? spent / business.budget : null,
    state,
    blocked: state === 'reached' && business.budgetStop && real,
    from,
    resetsAt: to,
    forecast,
    unpriced,
    paused,
    simulation: !real,
  }
}

/** Dépense du mois et plafond de chaque business : la vue d'ensemble d'une agence. */
export async function budgetOverview() {
  const { from } = budgetMonth()
  const [businesses, sums] = await Promise.all([
    db().business.findMany({ where: { status: 'active' }, orderBy: { name: 'asc' }, select: { id: true, name: true, budget: true, budgetAlert: true, budgetStop: true } }),
    db().run.groupBy({ by: ['businessId'], where: { startedAt: { gte: from } }, _sum: { cost: true }, _count: true }),
  ])
  const items = businesses.filter(business => canSee(business.id)).map((business) => {
    const row = sums.find(sum => sum.businessId === business.id)
    const spent = (row?._sum.cost ?? 0) + liveCost(business.id)
    return { id: business.id, name: business.name, runs: row?._count ?? 0, spent, limit: business.budget, ratio: business.budget ? spent / business.budget : null, state: stateOf(business, spent) }
  })
  return { items, spent: items.reduce((sum, item) => sum + item.spent, 0), limit: items.reduce((sum, item) => sum + (item.limit ?? 0), 0) }
}

export async function setBudget(businessId: string, input: Record<string, any>) {
  const data: Partial<Limits> = {}
  if ('limit' in input) {
    const empty = input.limit === null || String(input.limit).trim() === ''
    const limit = empty ? null : Number(String(input.limit).replace(/\s/g, '').replace(',', '.'))
    if (limit !== null && !(limit > 0 && limit <= MAX_BUDGET)) fail('budget.invalidLimit')
    data.budget = limit === null ? null : Math.round(limit * 100) / 100
  }
  if ('alert' in input) {
    const alert = Math.round(Number(input.alert))
    if (!(alert >= 1 && alert <= 99)) fail('budget.invalidAlert')
    data.budgetAlert = alert
  }
  if (typeof input.stop === 'boolean') data.budgetStop = input.stop
  // Retirer un plafond ne demande jamais de licence.
  if (data.budget !== null) await requireFeature('budget')
  await db().business.update({ where: { id: businessId }, data })
  await emit('budget.updated', { limit: data.budget ?? null }, { businessId, actor: 'user' })
  await checkBudget(businessId)
  return budgetView(businessId)
}

// Un seuil ne se signale qu'une fois par mois et par plafond.
const signalled = new Set<string>()

/** Après une dépense ou un changement de plafond : signale le seuil d'alerte et le plafond atteints. */
export async function checkBudget(businessId: string): Promise<void> {
  const business = await db().business.findUnique({ where: { id: businessId }, select: { name: true, budget: true, budgetAlert: true, budgetStop: true } })
  if (!business || business.budget === null) return
  const spent = await spentThisMonth(businessId)
  const state = stateOf(business, spent)
  if (state !== 'alert' && state !== 'reached') return
  const { from } = budgetMonth()
  const type = `budget.${state}`
  const key = [businessId, from.toISOString(), business.budget, state].join('|')
  if (signalled.has(key)) return
  signalled.add(key)
  // Même vérification après un redémarrage, d'après le journal des événements.
  const past = await db().eventLog.findMany({ where: { businessId, type, createdAt: { gte: from } }, select: { payload: true } })
  if (past.some(event => (event.payload as Record<string, any>).limit === business.budget)) return
  await emit(type, { name: business.name, spent: Math.round(spent * 100) / 100, limit: business.budget, percent: Math.round(spent / business.budget * 100), stop: business.budgetStop }, { businessId })
}
