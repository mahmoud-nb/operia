import { scheduleScan } from './advisor'
import { db } from './db'
import { emit, onEvent, type BusEvent } from './bus'
import { gapPayload } from './discovery'
import { releaseApproval } from './governance'
import { proposeFromWorkflow } from './orchestrator'

// Hooks : le système nerveux. Des déclencheurs déterministes « événement → action »,
// sans LLM pour décider quoi faire. Automatiser sans consommer de tokens.

export const HOOK_EVENTS: Record<string, string> = {
  'business.initialized': 'Business initialisé',
  'business.activated': 'Business activé',
  'product.added': 'Nouveau produit ou service ajouté',
  'prospect.discovered': 'Prospect découvert',
  'competitor.identified': 'Concurrent identifié',
  'approval.requested': 'Validation demandée',
  'approval.approved': 'Contenu ou action validé',
  'approval.rejected': 'Contenu ou action refusé',
  'task.completed': 'Tâche terminée',
  'mission.completed': 'Mission terminée',
  'mission.failed': 'Mission en échec',
  'context.incomplete': 'Contexte incomplet',
  'schedule.daily': 'Planification quotidienne',
  'schedule.weekly': 'Planification hebdomadaire',
}

function template(value: any, payload: Record<string, any>): any {
  if (typeof value === 'string') return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => String(payload[key] ?? ''))
  if (Array.isArray(value)) return value.map(v => template(v, payload))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, template(v, payload)]))
  return value
}

type Action = (event: BusEvent, params: Record<string, any>) => Promise<string>

export const HOOK_ACTIONS: Record<string, { label: string, description: string, run: Action }> = {
  'advisor.scan': {
    label: 'Analyser le contexte',
    description: 'Relance le Business Advisor : informations manquantes, risques, opportunités.',
    async run(event) {
      scheduleScan(event.businessId!)
      return 'Analyse planifiée.'
    },
  },
  'workflow.propose': {
    label: 'Préparer une mission (workflow)',
    description: 'Instancie un workflow du catalogue. Par défaut la mission attend votre validation ; « autoApprove » la lance directement (travail interne uniquement).',
    async run(event, params) {
      const mission = await proposeFromWorkflow(event.businessId!, String(params.workflow), template(params.params ?? {}, event.payload), { autoApprove: Boolean(params.autoApprove) })
      return `Mission ${params.autoApprove ? 'lancée' : 'proposée'} : ${mission.title}`
    },
  },
  'approval.release': {
    label: "Autoriser l'exécution",
    description: "Après votre validation : exécute l'action via son connecteur s'il existe, sinon la laisse « à réaliser manuellement ».",
    async run(event) {
      const result = await releaseApproval(String(event.payload.id))
      return result.result
    },
  },
  'roadmap.refresh': {
    label: 'Actualiser le roadmap',
    description: "Quand l'horizon « maintenant » est vide, y fait remonter les chantiers prioritaires de l'horizon suivant.",
    async run(event) {
      const businessId = event.businessId!
      const open = await db().task.count({ where: { businessId, horizon: 'now', status: { in: ['todo', 'in_progress'] } } })
      if (open > 0) return 'Roadmap inchangé.'
      const next = await db().task.findMany({ where: { businessId, horizon: 'next', status: 'todo' }, orderBy: [{ priority: 'asc' }, { order: 'asc' }], take: 3 })
      if (!next.length) return 'Aucun chantier à faire remonter.'
      await db().task.updateMany({ where: { id: { in: next.map(t => t.id) } }, data: { horizon: 'now' } })
      await emit('roadmap.updated', { promoted: next.map(t => t.title) }, { businessId })
      return `${next.length} chantier(s) passé(s) à l'horizon « maintenant ».`
    },
  },
  'insight.create': {
    label: 'Créer un conseil',
    description: "Ajoute un conseil dans l'Advisor à partir de l'événement.",
    async run(event, params) {
      const data = template(params, event.payload)
      const fingerprint = `hook:${String(data.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80)}`
      await db().insight.upsert({
        where: { businessId_fingerprint: { businessId: event.businessId!, fingerprint } },
        create: { businessId: event.businessId!, kind: data.kind ?? 'opportunity', priority: Number(data.priority ?? 2), title: String(data.title), detail: String(data.detail ?? ''), why: String(data.why ?? `Événement ${event.type}`), fingerprint, origin: 'hook' },
        update: { detail: String(data.detail ?? ''), status: 'new' },
      })
      await emit('insights.updated', {}, { businessId: event.businessId })
      return 'Conseil créé.'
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
    try {
      const payload = await gapPayload(businessId)
      await emit(payload.missing.length ? 'context.incomplete' : 'context.complete', payload, { businessId })
    }
    catch { /* business supprimé entre-temps */ }
  }, 2000))
}

const CONTEXT_TRIGGERS = new Set(['memory.updated', 'entity.created', 'entity.updated', 'entity.deleted', 'business.updated', 'knowledge.extracted'])
const ADVISOR_TRIGGERS = new Set(['context.complete', 'approval.completed', 'approval.rejected', 'mission.failed', 'provider.updated', 'connector.updated', 'run.rated', 'mission.cancelled'])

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

    const hooks = await db().hook.findMany({ where: { businessId: event.businessId, event: event.type, enabled: true } })
    for (const hook of hooks) await runHook(hook, event)
  })

  setInterval(() => tick().catch(error => console.error('[hooks] planificateur', error)), 60_000).unref()
}
