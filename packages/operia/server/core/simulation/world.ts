import { emit } from '../bus'
import { db, getSetting, setSetting } from '../db'
import { hasRealProvider } from '../gateway'
import { createApproval, registerExecutor } from '../governance'
import { fail, t } from '../i18n'
import { recordValue } from '../indicators'
import { saveEntity } from '../memory'
import { interactions, recordOutcome, type Metrics } from '../outcomes'
import { setStage, stageOf } from '../pipeline'
import { maintenance } from '../transfer'
import { loadProfile } from './profile'
import { draftProspects } from './prospects'
import { storyOf } from './stories'
import { amountOf, between, clip, random } from './text'

// Marché simulé : en mode simulation, l'utilisateur fait avancer le temps et voit
// comment son business réagit (engagement, réponses, demandes entrantes, commandes).
//
// Il n'y a pas d'horloge parallèle : avancer d'une semaine recule de sept jours tout ce
// qui est déjà daté. Échéances, tendances, retards et rapports hebdomadaires se
// calculent donc comme dans la réalité, sans cas particulier ailleurs dans le code.
//
// Règles : rien n'avance sans un geste de l'utilisateur ; rien n'est inventé dès qu'un
// vrai modèle est configuré ; une commande reste une décision de l'utilisateur ; tout ce
// qui est créé ici porte la marque « simulation » et peut être supprimé d'un coup.

const DAY = 86_400_000
export const STEPS = [1, 7, 30]

export interface WorldEvent {
  kind: 'post' | 'page' | 'reply' | 'meeting' | 'refusal' | 'silence' | 'lead' | 'deal' | 'hesitation' | 'indicator'
  tone: 'good' | 'neutral' | 'bad'
  title: string
  detail: string
  to: string
}
export interface WorldReport { days: number, at: string, events: WorldEvent[] }
interface WorldState { day: number, demo?: boolean, report?: WorldReport | null }

const keyOf = (businessId: string) => `simulation.${businessId}`
const readState = (businessId: string) => getSetting<WorldState>(keyOf(businessId), { day: 0 })

/** Données inventées encore présentes : à supprimer avant de travailler avec un vrai modèle. */
async function simulatedCount(businessId: string): Promise<number> {
  const [entities, outcomes, values] = await Promise.all([
    db().entity.findMany({ where: { businessId, type: { in: ['prospect', 'competitor'] } }, select: { data: true } }),
    db().outcome.count({ where: { businessId, source: 'simulation' } }),
    db().kpiValue.count({ where: { businessId, source: 'simulation' } }),
  ])
  return entities.filter(e => (e.data as any)?.simulated).length + outcomes + values
}

export async function worldView(businessId: string) {
  const [state, real, pending, simulated] = await Promise.all([
    readState(businessId),
    hasRealProvider(),
    db().outcome.findMany({ where: { businessId, status: 'pending' }, orderBy: { dueAt: 'asc' }, select: { dueAt: true } }),
    simulatedCount(businessId),
  ])
  const next = pending[0] ? Math.max(1, Math.ceil((pending[0].dueAt.getTime() - Date.now()) / DAY)) : null
  return { enabled: !real, demo: Boolean(state.demo), day: state.day, report: state.report ?? null, waiting: pending.length, nextIn: next, simulated }
}

// ───────────── Temps ─────────────

const back = (date: Date | null | undefined, ms: number) => (date ? new Date(date.getTime() - ms) : date)
const backIso = (value: unknown, ms: number) => {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(time) ? value : new Date(time - ms).toISOString()
}

/** Recule de `ms` tout ce qui est daté dans le business. */
async function age(businessId: string, ms: number): Promise<void> {
  const client = db()
  const conversations = await client.conversation.findMany({ where: { businessId }, select: { id: true, createdAt: true } })
  const updates: any[] = []
  const shift = async (model: any, where: Record<string, any>, fields: string[], opts: { take?: number } = {}) => {
    const rows = await model.findMany({ where, select: Object.fromEntries(['id', ...fields].map(field => [field, true])), ...(opts.take ? { orderBy: { createdAt: 'desc' }, take: opts.take } : {}) })
    for (const { id, ...dates } of rows) {
      const data = Object.fromEntries(Object.entries(dates).filter(([, value]) => value).map(([field, value]) => [field, back(value as Date, ms)]))
      if (Object.keys(data).length) updates.push(model.update({ where: { id }, data }))
    }
  }
  const own = { businessId }
  await shift(client.outcome, own, ['createdAt', 'dueAt', 'measuredAt', 'notifiedAt', 'collectedAt'])
  await shift(client.stageChange, own, ['createdAt'])
  await shift(client.kpiValue, own, ['at', 'createdAt'])
  await shift(client.mission, own, ['createdAt', 'startedAt', 'finishedAt'])
  await shift(client.task, own, ['createdAt', 'completedAt', 'dueDate'])
  await shift(client.run, own, ['startedAt', 'finishedAt'])
  await shift(client.approval, own, ['createdAt', 'decidedAt'])
  await shift(client.decision, own, ['createdAt'])
  await shift(client.insight, own, ['createdAt'])
  await shift(client.question, own, ['createdAt', 'answeredAt'])
  await shift(client.hook, own, ['createdAt', 'lastRunAt'])
  // Les routines globales aussi : en simulation, le temps passe pour tout le monde.
  await shift(client.routine, { OR: [own, { businessId: null }] }, ['enabledAt', 'lastRunAt'])
  await shift(client.routineRun, own, ['createdAt', 'startedAt', 'finishedAt'])
  await shift(client.eventLog, own, ['createdAt'], { take: 600 })
  await shift(client.message, { conversationId: { in: conversations.map(c => c.id) } }, ['createdAt'])
  for (const conversation of conversations) updates.push(client.conversation.update({ where: { id: conversation.id }, data: { createdAt: back(conversation.createdAt, ms)! } }))
  for (const entity of await client.entity.findMany({ where: own, select: { id: true, type: true, createdAt: true, stageAt: true, data: true } })) {
    const data = (entity.data ?? {}) as Record<string, any>
    const goal = entity.type === 'goal' && data.link
      ? { ...data, achievedAt: backIso(data.achievedAt, ms), link: { ...data.link, startAt: backIso(data.link.startAt, ms), dueDate: backIso(data.link.dueDate, ms) } }
      : null
    const offered = data.offeredAt ? { ...data, offeredAt: backIso(data.offeredAt, ms) } : null
    updates.push(client.entity.update({ where: { id: entity.id }, data: { createdAt: back(entity.createdAt, ms)!, ...(entity.stageAt ? { stageAt: back(entity.stageAt, ms) } : {}), ...(goal || offered ? { data: (goal ?? offered) as never } : {}) } }))
  }
  for (let i = 0; i < updates.length; i += 100) await client.$transaction(updates.slice(i, i + 100))
}

// ───────────── Réactions ─────────────

const running = new Set<string>()

/**
 * Fait passer `days` jours : le marché réagit à ce qui a été publié et envoyé.
 * `fortunate` (démonstration) : tant qu'il n'y a pas de client, un prospect finit par en devenir un.
 */
export async function advance(businessId: string, days: number, opts: { quiet?: boolean, fortunate?: boolean } = {}): Promise<WorldReport> {
  if (!STEPS.includes(days)) fail('world.invalidStep')
  if (maintenance()) fail('world.busy')
  if (await hasRealProvider()) fail('world.realModel')
  if (running.has(businessId)) fail('world.busy')
  if (await db().mission.count({ where: { businessId, status: { in: ['approved', 'running'] } } })) fail('world.missionRunning')
  running.add(businessId)
  try {
    await age(businessId, days * DAY)
    const lucky = Boolean(opts.fortunate) && !(await db().entity.count({ where: { businessId, stage: 'customer' } }))
    const events = [
      ...await reactions(businessId, lucky),
      ...await negotiations(businessId, days, lucky),
      ...await figures(businessId),
    ]
    const state = await readState(businessId)
    const report: WorldReport = { days, at: new Date().toISOString(), events }
    await setSetting(keyOf(businessId), { ...state, day: state.day + days, report })
    if (!opts.quiet) await emit('simulation.advanced', { days, day: state.day + days, events: events.length }, { businessId, actor: 'user' })
    return report
  }
  finally {
    running.delete(businessId)
  }
}

/** Publications et emails arrivés à échéance : engagement, réponses, demandes entrantes. */
async function reactions(businessId: string, lucky: boolean): Promise<WorldEvent[]> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const story = storyOf(business.language)
  const due = await db().outcome.findMany({ where: { businessId, status: 'pending', dueAt: { lte: new Date() } }, orderBy: { dueAt: 'asc' } })
  const events: WorldEvent[] = []
  // L'audience grandit avec la régularité : publier plus souvent finit par payer.
  let audience = await db().outcome.count({ where: { businessId, kind: 'publication', status: 'measured' } })
  let sure = lucky && !(await db().entity.count({ where: { businessId, stage: 'discussion' } }))
  for (const outcome of due) {
    const rnd = random(outcome.id)
    let metrics: Metrics
    let note = story.notes.post
    if (outcome.kind === 'email') {
      const prospect = outcome.entityId ? await db().entity.findUnique({ where: { id: outcome.entityId } }) : null
      const score = Number((prospect?.data as any)?.score ?? 60)
      const replied = rnd() < (score >= 75 ? 0.68 : 0.45) || sure
      const mood = rnd()
      const sentiment = mood < 0.68 || sure ? 'positive' : mood < 0.9 ? 'neutral' : 'negative'
      const meeting = replied && sentiment === 'positive' && (rnd() < 0.65 || sure)
      sure = false
      metrics = { replied, ...(replied ? { sentiment, meeting } : {}) } as Metrics
      note = !replied ? story.notes.silent : meeting ? story.notes.meeting : story.notes[sentiment]
      const name = prospect?.name ?? outcome.title
      const kind = !replied ? 'silence' : meeting ? 'meeting' : sentiment === 'negative' ? 'refusal' : 'reply'
      events.push({ kind, tone: !replied ? 'neutral' : sentiment === 'positive' ? 'good' : sentiment === 'neutral' ? 'neutral' : 'bad', title: t(`world.events.${kind}.title`, { name }), detail: t(`world.events.${kind}.detail`), to: prospect ? `/pipeline?prospect=${prospect.id}` : '/approvals?tab=results' })
    }
    else if (outcome.kind === 'page') {
      const impressions = between(rnd, 260, 1600)
      const clicks = Math.round(impressions * (0.01 + rnd() * 0.04))
      metrics = { impressions, clicks, position: between(rnd, 6, 26), sessions: Math.round(clicks * 1.2), leads: rnd() < 0.35 ? 1 : 0 }
      note = story.notes.page
      events.push({ kind: 'page', tone: 'good', title: t('world.events.page.title', { title: outcome.title }), detail: t('world.events.page.detail', { impressions, clicks }), to: '/approvals?tab=results' })
    }
    else {
      const impressions = Math.round(between(rnd, 320, 1500) * (1 + Math.min(audience, 20) * 0.05))
      const reactionCount = Math.round(impressions * (0.02 + rnd() * 0.035))
      metrics = {
        impressions,
        reactions: reactionCount,
        comments: Math.round(reactionCount * (0.08 + rnd() * 0.16)),
        shares: Math.round(reactionCount * rnd() * 0.12),
        clicks: Math.round(impressions * (0.008 + rnd() * 0.02)),
        leads: rnd() < 0.42 ? (rnd() < 0.2 ? 2 : 1) : 0,
      }
      audience++
      events.push({ kind: 'post', tone: reactionCount / impressions > 0.032 ? 'good' : 'neutral', title: t('world.events.post.title', { title: outcome.title }), detail: t('world.events.post.detail', { impressions, n: interactions(metrics) }), to: '/approvals?tab=results' })
    }
    await recordOutcome(outcome.id, { metrics, note, source: 'simulation' })
    await db().outcome.update({ where: { id: outcome.id }, data: { measuredAt: outcome.dueAt } })

    // Une publication qui intéresse fait venir des demandes.
    if (metrics.leads) {
      const profile = await loadProfile(businessId, business.language)
      for (const lead of draftProspects(profile, metrics.leads, outcome.id)) {
        const score = Math.min(96, lead.score + 10)
        const entity = await saveEntity(businessId, { type: 'prospect', name: lead.name, summary: story.inbound(lead, clip(outcome.title, 60)), data: { score, segment: lead.segment, size: lead.size, contact: lead.contact, need: lead.need, ...(lead.place ? { place: lead.place } : {}), inbound: true, simulated: true } }, 'simulation')
        events.push({ kind: 'lead', tone: 'good', title: t('world.events.lead.title', { name: lead.name }), detail: t('world.events.lead.detail', { title: outcome.title }), to: `/pipeline?prospect=${entity.id}` })
      }
    }
  }
  return events
}

/** Prospects en discussion : certains passent commande, d'autres hésitent. La décision reste à l'utilisateur. */
async function negotiations(businessId: string, days: number, lucky: boolean): Promise<WorldEvent[]> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const story = storyOf(business.language)
  const open = await db().entity.findMany({ where: { businessId, type: 'prospect', stage: 'discussion' } })
  const pending = await db().approval.findMany({ where: { businessId, type: 'decision', status: 'pending' }, select: { payload: true } })
  const events: WorldEvent[] = []
  let profile: Awaited<ReturnType<typeof loadProfile>> | null = null
  for (const entity of open) {
    const data = (entity.data ?? {}) as Record<string, any>
    if (!data.simulated || !entity.stageAt || entity.stageAt.getTime() > Date.now() - 4 * DAY) continue
    if (pending.some(a => (a.payload as any)?.execution?.entityId === entity.id)) continue
    if (data.offeredAt && Date.parse(data.offeredAt) > Date.now() - 6 * DAY) continue
    profile ??= await loadProfile(businessId, business.language)
    const tries = Number(data.offers ?? 0)
    const rnd = random(`${entity.id}:${tries}`)
    const ready = rnd() < 0.5 + Math.min(days, 14) * 0.02 || (lucky && !events.some(e => e.kind === 'deal') && !pending.length)
    await db().entity.update({ where: { id: entity.id }, data: { data: { ...data, offeredAt: new Date().toISOString(), offers: tries + 1 } as never } })
    if (!ready) {
      events.push({ kind: 'hesitation', tone: 'neutral', title: t('world.events.hesitation.title', { name: entity.name }), detail: t('world.events.hesitation.detail'), to: `/pipeline?prospect=${entity.id}` })
      continue
    }
    const deal = story.deal(profile, entity.name, profile.price)
    const approval = await createApproval({
      businessId,
      type: 'decision',
      title: deal.title,
      summary: deal.summary,
      payload: { content: deal.content, target: entity.name, simulated: true, execution: { kind: 'simulated_deal', entityId: entity.id, amount: amountOf(profile.price) ?? 0, label: profile.price } },
      checks: deal.checks,
    })
    events.push({ kind: 'deal', tone: 'good', title: deal.title, detail: t('world.events.deal.detail', { amount: profile.price }), to: `/approvals?open=${approval.id}` })
  }
  return events
}

const MONEY = /[€$£]|درهم|دولار|ريال/

/** Indicateurs saisis : une valeur par semaine, qui suit l'activité réelle du pipeline. */
async function figures(businessId: string): Promise<WorldEvent[]> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId }, select: { language: true } })
  const story = storyOf(business.language)
  const kpis = await db().entity.findMany({ where: { businessId, type: 'kpi', status: { not: 'archived' } }, include: { values: { orderBy: { at: 'desc' }, take: 1 } } })
  const customers = await db().entity.findMany({ where: { businessId, stage: 'customer' }, select: { data: true } })
  const signed = customers.reduce((sum, e) => sum + Number((e.data as any)?.amount ?? 0), 0)
  const events: WorldEvent[] = []
  for (const kpi of kpis) {
    const data = (kpi.data ?? {}) as Record<string, any>
    const last = kpi.values[0]
    // Mesure automatique, ou chiffre donné par l'utilisateur : la simulation n'y touche pas.
    if (data.measure || (last && last.source !== 'simulation')) continue
    if (last && last.at.getTime() > Date.now() - 7 * DAY + 60_000) continue
    const unit = String(data.metric ?? '')
    const seed = random(kpi.id)
    const drift = random(`${kpi.id}:${last?.at.toISOString() ?? ''}:${last?.value ?? ''}`)
    const start = startOf(unit, kpi.name, seed)
    const base = Number(data.simulatedBase ?? start.value)
    const previous = last ? last.value : base
    const organic = previous * (start.trend + (drift() - 0.45) * start.noise)
    // Le chiffre d'affaires mensuel additionne les commandes que l'utilisateur a confirmées.
    const revenue = start.revenue ? base * (1 + 0.012 * (customers.length + 1)) + signed + base * (drift() - 0.5) * 0.04 : null
    const value = round(revenue ?? Math.min(start.max, Math.max(start.min, previous + organic)), start.digits)
    if (data.simulatedBase === undefined) await db().entity.update({ where: { id: kpi.id }, data: { data: { ...data, simulatedBase: base } as never } })
    await recordValue(businessId, kpi.id, { value, note: story.notes.kpi, source: 'simulation' })
    if (last && Math.abs(value - last.value) / Math.max(1, last.value) >= 0.04) {
      events.push({ kind: 'indicator', tone: value >= last.value ? 'good' : 'bad', title: t('world.events.indicator.title', { name: kpi.name }), detail: t('world.events.indicator.detail', { from: format(last.value), to: format(value), unit }), to: '/' })
    }
  }
  return events
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits
const format = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))

/** Ordre de grandeur plausible d'après l'unité de l'indicateur. */
function startOf(unit: string, name: string, rnd: () => number): { value: number, min: number, max: number, trend: number, noise: number, digits: number, revenue?: boolean } {
  const text = `${unit} ${name}`.toLowerCase()
  if (/\/ ?5|sur 5|out of 5|من 5/.test(text)) return { value: round(4.2 + rnd() * 0.4, 1), min: 3.8, max: 4.9, trend: 0.004, noise: 0.02, digits: 1 }
  if (/%/.test(unit)) return { value: between(rnd, 12, 38), min: 2, max: 90, trend: 0.01, noise: 0.08, digits: 1 }
  if (MONEY.test(unit)) {
    if (/moyen|average|order value|ticket|panier|متوسط/.test(text)) return { value: between(rnd, 24, 70), min: 5, max: 400, trend: 0.006, noise: 0.05, digits: 1 }
    if (/coût|cost|acquisition|تكلفة/.test(text)) return { value: between(rnd, 60, 140), min: 15, max: 400, trend: -0.012, noise: 0.05, digits: 0 }
    if (/jour|day|يوم/.test(text)) return { value: between(rnd, 480, 720), min: 200, max: 2000, trend: 0.004, noise: 0.02, digits: 0 }
    return { value: between(rnd, 60, 180) * 100, min: 0, max: 1e9, trend: 0.02, noise: 0.05, digits: 0, revenue: true }
  }
  if (/clic|click|نقر/.test(text)) return { value: between(rnd, 80, 320), min: 0, max: 1e6, trend: 0.05, noise: 0.12, digits: 0 }
  if (/semaine|week|أسبوع/.test(text)) return { value: between(rnd, 140, 420), min: 0, max: 1e6, trend: 0.015, noise: 0.1, digits: 0 }
  return { value: between(rnd, 18, 90), min: 0, max: 1e6, trend: 0.03, noise: 0.1, digits: 0 }
}

// ───────────── Décision et nettoyage ─────────────

/** Commande confirmée : le prospect devient client, son montant alimente le chiffre d'affaires simulé. */
export function registerSimulation(): void {
  registerExecutor('simulated_deal', async ({ businessId, payload }) => {
    const { entityId, amount, label } = payload.execution as { entityId: string, amount: number, label: string }
    const entity = await db().entity.findFirstOrThrow({ where: { id: entityId, businessId } })
    const business = await db().business.findUniqueOrThrow({ where: { id: businessId }, select: { language: true } })
    await db().entity.update({ where: { id: entityId }, data: { data: { ...(entity.data as Record<string, any>), amount } as never } })
    if (!['customer', 'lost'].includes(stageOf(entity))) await setStage(entityId, 'customer', { source: 'user', note: storyOf(business.language).dealNote(label) })
    return t('world.dealDone', { name: entity.name })
  })
}

/** Supprime tout ce que la simulation a inventé ; ce que l'utilisateur a saisi reste. */
export async function clearSimulation(businessId: string): Promise<{ removed: number }> {
  const entities = await db().entity.findMany({ where: { businessId, type: { in: ['prospect', 'competitor'] } }, select: { id: true, data: true } })
  const ids = entities.filter(e => (e.data as any)?.simulated).map(e => e.id)
  const approvals = (await db().approval.findMany({ where: { businessId, type: 'decision' }, select: { id: true, payload: true } })).filter(a => (a.payload as any)?.simulated).map(a => a.id)
  const reports = (await db().report.findMany({ where: { businessId }, select: { id: true, data: true } })).filter(r => (r.data as any)?.simulated).map(r => r.id)
  const removed = [
    await db().report.deleteMany({ where: { id: { in: reports } } }),
    await db().outcome.deleteMany({ where: { businessId, OR: [{ source: 'simulation' }, { entityId: { in: ids } }] } }),
    await db().kpiValue.deleteMany({ where: { businessId, source: 'simulation' } }),
    await db().approval.deleteMany({ where: { id: { in: approvals } } }),
    await db().entity.deleteMany({ where: { id: { in: ids } } }),
  ].reduce((sum, result) => sum + result.count, 0)
  const state = await readState(businessId)
  await setSetting(keyOf(businessId), { ...state, day: 0, report: null })
  await emit('simulation.cleared', { removed }, { businessId, actor: 'user' })
  return { removed }
}

export async function markDemo(businessId: string): Promise<void> {
  await setSetting(keyOf(businessId), { ...(await readState(businessId)), demo: true })
}

