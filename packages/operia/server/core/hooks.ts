import { scheduleScan } from './advisor'
import { db } from './db'
import { emit, onEvent, type BusEvent } from './bus'
import { gapPayload } from './discovery'
import { scheduleScoreboard } from './indicators'
import { releaseApproval } from './governance'
import { t } from './i18n'
import { proposeFromWorkflow } from './orchestrator'
import { maintenance } from './transfer'

// Hooks : le système nerveux. Des déclencheurs déterministes « événement → action »,
// sans LLM pour décider quoi faire. Automatiser sans consommer de tokens.

export const HOOK_EVENTS: string[] = [
  'business.initialized',
  'business.activated',
  'product.added',
  'prospect.discovered',
  'competitor.identified',
  'approval.requested',
  'approval.approved',
  'approval.rejected',
  'task.completed',
  'mission.completed',
  'mission.failed',
  'mission.waiting',
  'context.incomplete',
  'schedule.daily',
  'schedule.weekly',
  'outcome.due',
  'outcome.recorded',
  'prospect.converted',
  'goal.achieved',
  'budget.alert',
  'budget.reached',
]

/** Clé de traduction d'un identifiant d'événement ou d'action (« . », « : » et « - » deviennent « _ »). */
export const keyOf = (id: string) => id.replace(/[.:-]/g, '_')
export const hookEventLabel = (event: string) => t(`hookEvents.${keyOf(event)}`)
export const hookActionLabel = (action: string) => t(`hookActions.${keyOf(action)}`)
function template(value: any, payload: Record<string, any>): any {
  if (typeof value === 'string') return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => String(payload[key] ?? ''))
  if (Array.isArray(value)) return value.map(v => template(v, payload))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, template(v, payload)]))
  return value
}

type Action = (event: BusEvent, params: Record<string, any>) => Promise<string>

export const HOOK_ACTIONS: Record<string, { run: Action }> = {
  'advisor.scan': {

    async run(event) {
      scheduleScan(event.businessId!)
      return t('hooks.scanScheduled')
    },
  },
  'workflow.propose': {

    async run(event, params) {
      const mission = await proposeFromWorkflow(event.businessId!, String(params.workflow), template(params.params ?? {}, event.payload), { autoApprove: Boolean(params.autoApprove) })
      return t(params.autoApprove ? 'hooks.missionStarted' : 'hooks.missionProposed', { title: mission.title })
    },
  },
  'approval.release': {

    async run(event) {
      const result = await releaseApproval(String(event.payload.id))
      return result.result
    },
  },
  'roadmap.refresh': {

    async run(event) {
      const businessId = event.businessId!
      const open = await db().task.count({ where: { businessId, horizon: 'now', status: { in: ['todo', 'in_progress'] } } })
      if (open > 0) return t('hooks.roadmapUnchanged')
      const next = await db().task.findMany({ where: { businessId, horizon: 'next', status: 'todo' }, orderBy: [{ priority: 'asc' }, { order: 'asc' }], take: 3 })
      if (!next.length) return t('hooks.roadmapNothing')
      await db().task.updateMany({ where: { id: { in: next.map(t => t.id) } }, data: { horizon: 'now' } })
      await emit('roadmap.updated', { promoted: next.map(t => t.title) }, { businessId })
      return t('hooks.roadmapPromoted', { n: next.length })
    },
  },
  'insight.create': {

    async run(event, params) {
      const data = template(params, event.payload)
      const fingerprint = `hook:${String(data.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80)}`
      await db().insight.upsert({
        where: { businessId_fingerprint: { businessId: event.businessId!, fingerprint } },
        create: { businessId: event.businessId!, kind: data.kind ?? 'opportunity', priority: Number(data.priority ?? 2), title: String(data.title), detail: String(data.detail ?? ''), why: String(data.why ?? t('hooks.eventWhy', { event: hookEventLabel(event.type) })), fingerprint, origin: 'hook' },
        update: { detail: String(data.detail ?? ''), status: 'new' },
      })
      await emit('insights.updated', {}, { businessId: event.businessId })
      return t('hooks.insightCreated')
    },
  },
}

async function runHook(hook: { id: string, slug: string, name: string, action: string, params: unknown, businessId: string }, event: BusEvent): Promise<void> {
  const action = HOOK_ACTIONS[hook.action]
  if (!action) return
  const params = (hook.params ?? {}) as Record<string, any>

  // Filtre sur le contenu de l'événement, ex. { "filter": { "type": "publication" } }.
  for (const [key, expected] of Object.entries<any>(params.filter ?? {})) {
    if (event.payload[key] !== expected) return
  }
  if (params.onlyWhenActive) {
    const business = await db().business.findUnique({ where: { id: hook.businessId } })
    if (business?.status !== 'active') return
  }

  let result: string
  let ok = true
  try {
    result = await action.run({ ...event, businessId: hook.businessId }, params)
  }
  catch (error: any) {
    ok = false
    result = error?.message ?? String(error)
  }
  await db().hook.update({ where: { id: hook.id }, data: { runs: { increment: 1 }, lastRunAt: new Date() } })
  await emit('hook.triggered', { hook: hook.slug, name: hook.name, on: event.type, ok, result }, { businessId: hook.businessId, actor: `hook:${hook.slug}` })
}

// Vérification de complétude regroupée : émet « context.incomplete » quand il manque des informations.
const contextTimers = new Map<string, NodeJS.Timeout>()
function scheduleContextCheck(businessId: string): void {
  clearTimeout(contextTimers.get(businessId))
  contextTimers.set(businessId, setTimeout(async () => {
    contextTimers.delete(businessId)
    if (maintenance()) return scheduleContextCheck(businessId)
    try {
      const payload = await gapPayload(businessId)
      await emit(payload.missing.length ? 'context.incomplete' : 'context.complete', payload, { businessId })
    }
    catch { /* business supprimé entre-temps */ }
  }, 2000))
}

const CONTEXT_TRIGGERS = new Set(['memory.updated', 'entity.created', 'entity.updated', 'entity.deleted', 'business.updated', 'knowledge.extracted'])
const ADVISOR_TRIGGERS = new Set(['context.complete', 'approval.completed', 'approval.rejected', 'mission.failed', 'provider.updated', 'connector.updated', 'run.rated', 'mission.cancelled', 'outcome.scheduled', 'outcome.due', 'outcome.recorded', 'outcome.skipped', 'prospect.stage', 'kpi.recorded', 'goal.achieved', 'results.collected', 'budget.updated', 'budget.alert', 'budget.reached'])
/** Faits qui changent la progression des objectifs et la valeur des indicateurs. */
const SCOREBOARD_TRIGGERS = new Set(['prospect.stage', 'outcome.scheduled', 'outcome.recorded', 'kpi.recorded', 'entity.created', 'entity.updated', 'entity.deleted', 'business.activated'])

/** Dernière occurrence planifiée (jour ISO 1-7, heure locale) antérieure ou égale à maintenant. */
function lastOccurrence(event: string, params: Record<string, any>, now: Date): Date {
  const at = new Date(now)
  at.setHours(Number(params.hour ?? 8), 0, 0, 0)
  if (event === 'schedule.weekly') {
    const target = Number(params.day ?? 1)
    const today = at.getDay() === 0 ? 7 : at.getDay()
    at.setDate(at.getDate() - ((today - target + 7) % 7))
    if (at > now) at.setDate(at.getDate() - 7)
  }
  else if (at > now) {
    at.setDate(at.getDate() - 1)
  }
  return at
}

async function tick(): Promise<void> {
  // Changement de base en cours : les automatisations attendent la minute suivante.
  if (maintenance()) return
  const hooks = await db().hook.findMany({ where: { enabled: true, event: { startsWith: 'schedule.' } } })
  const now = new Date()
  for (const hook of hooks) {
    const due = lastOccurrence(hook.event, (hook.params ?? {}) as Record<string, any>, now)
    const reference = hook.lastRunAt ?? hook.createdAt
    if (reference < due) {
      await runHook(hook, { id: `schedule-${Date.now()}`, type: hook.event, businessId: hook.businessId, actor: 'scheduler', payload: { scheduledFor: due.toISOString() }, at: now.toISOString() })
    }
  }
}

let started = false
export function startHooks(): void {
  if (started) return
  started = true

  onEvent(async (event) => {
    if (!event.businessId || event.type.startsWith('hook.')) return
    if (CONTEXT_TRIGGERS.has(event.type)) scheduleContextCheck(event.businessId)
    if (ADVISOR_TRIGGERS.has(event.type)) scheduleScan(event.businessId)
    if (SCOREBOARD_TRIGGERS.has(event.type)) scheduleScoreboard(event.businessId)

    const hooks = await db().hook.findMany({ where: { businessId: event.businessId, event: event.type, enabled: true } })
    for (const hook of hooks) await runHook(hook, event)
  })

  setInterval(() => tick().catch(error => console.error('[hooks] planificateur', error)), 60_000).unref()
}
