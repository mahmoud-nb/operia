import { db } from './db'
import { emit } from './bus'
import { fail, t } from './i18n'
import { authorOf, currentPerson } from './person'

// Gouvernance : trois niveaux d'autorisation, et validation humaine obligatoire
// pour toute action qui sort du système.
//   read    — consulter (mémoire, web, connecteurs en lecture)
//   prepare — préparer : écrire dans la mémoire interne, créer des tâches, soumettre
//             un brouillon à validation. Rien ne sort.
//   execute — agir réellement à l'extérieur. Toujours derrière une validation humaine.
// Les libellés affichés sont traduits par l'interface à partir de ces identifiants.

export type Level = 'read' | 'prepare' | 'execute'
export const LEVELS: Level[] = ['read', 'prepare', 'execute']
// checkpoint : pause d'une mission avant une étape ; valider la reprend, refuser l'arrête.
export const APPROVAL_TYPES = ['publication', 'email', 'crm', 'decision', 'system', 'tool', 'checkpoint'] as const

export function allows(permission: string, level: Level): boolean {
  return LEVELS.indexOf(permission as Level) >= LEVELS.indexOf(level)
}

/** Contenus qu'un agent peut refaire d'après une remarque ; ni action de connecteur, ni évolution du système. */
const REVISABLE_TYPES = ['publication', 'email', 'crm', 'decision']
export function isRevisable(approval: { type: string, status: string, agentSlug: string, payload: unknown }): boolean {
  return approval.status === 'pending' && REVISABLE_TYPES.includes(approval.type) && Boolean(approval.agentSlug) && !(approval.payload as Record<string, any> | null)?.execution
}

export interface ApprovalInput {
  businessId: string
  type: string
  title: string
  summary?: string
  payload?: Record<string, any>
  checks?: string[]
  agentSlug?: string
  missionId?: string | null
  taskId?: string | null
  runId?: string | null
}

export async function createApproval(input: ApprovalInput) {
  const approval = await db().approval.create({
    data: {
      businessId: input.businessId,
      type: input.type,
      title: input.title.slice(0, 200),
      summary: input.summary ?? '',
      payload: (input.payload ?? {}) as never,
      checks: (input.checks ?? []) as never,
      agentSlug: input.agentSlug ?? '',
      missionId: input.missionId ?? null,
      taskId: input.taskId ?? null,
      runId: input.runId ?? null,
    },
  })
  await emit('approval.requested', { id: approval.id, type: approval.type, title: approval.title }, {
    businessId: input.businessId,
    actor: input.agentSlug ? `agent:${input.agentSlug}` : 'system',
  })
  return approval
}

/** Texte retouché avant la décision, pour l'envoyer tel quel à un client ou le laisser à un responsable. */
export async function editApproval(id: string, content: unknown) {
  const text = String(content ?? '')
  if (!text.trim()) fail('governance.emptyContent')
  const approval = await db().approval.findUniqueOrThrow({ where: { id } })
  const payload = approval.payload as Record<string, any>
  if (approval.status !== 'pending') fail('errors.approvalAlreadyHandled')
  if (!REVISABLE_TYPES.includes(approval.type) || payload.execution) fail('governance.notEditable')
  if (text === payload.content) return approval
  const updated = await db().approval.update({ where: { id }, data: { payload: { ...payload, content: text, editedByUser: true } as never } })
  await emit('approval.edited', { id, type: approval.type, title: approval.title }, { businessId: approval.businessId, actor: 'user' })
  return updated
}

type Executor = (approval: { id: string, businessId: string, type: string, payload: Record<string, any> }) => Promise<string>

// Exécuteurs enregistrés par les autres modules (connecteurs MCP, évolutions système).
const executors = new Map<string, Executor>()
export function registerExecutor(kind: string, executor: Executor): void {
  executors.set(kind, executor)
}

// Suites d'une décision propres à un type (reprise ou arrêt d'une mission en pause),
// exécutées avant la réponse pour que l'interface voie tout de suite le nouvel état.
type DecisionHandler = (approval: { id: string, businessId: string, missionId: string | null, taskId: string | null, note: string }, action: 'approve' | 'reject') => Promise<void>
const decisionHandlers = new Map<string, DecisionHandler>()
export function onDecision(type: string, handler: DecisionHandler): void {
  decisionHandlers.set(type, handler)
}

/** Qui décide, en équipe ; vide en solo, où c'est toujours la même personne. */
export const decider = (): string => (currentPerson()?.id ? authorOf('user') : '')

export async function decideApproval(
  id: string,
  action: 'approve' | 'reject' | 'manual_done',
  opts: { note?: string, payload?: Record<string, any> } = {},
) {
  const approval = await db().approval.findUniqueOrThrow({ where: { id } })
  const decidedBy = decider()

  if (action === 'manual_done') {
    if (!['approved', 'failed'].includes(approval.status)) fail('errors.approvalNotApproved')
    const updated = await db().approval.update({
      where: { id },
      // La personne qui a validé reste indiquée, même si une autre publie.
      data: { status: 'done_manually', result: opts.note || t('governance.doneManually'), decidedAt: new Date(), decidedBy: approval.decidedBy || decidedBy },
    })
    await emit('approval.completed', { id, type: approval.type, title: approval.title, mode: 'manual' }, { businessId: approval.businessId, actor: 'user' })
    return updated
  }

  if (approval.status !== 'pending') fail('errors.approvalAlreadyHandled')

  const handler = decisionHandlers.get(approval.type)
  if (action === 'reject') {
    const updated = await db().approval.update({ where: { id }, data: { status: 'rejected', note: opts.note ?? '', result: '', decidedAt: new Date(), decidedBy } })
    await emit('approval.rejected', { id, type: approval.type, title: approval.title, note: opts.note ?? '' }, { businessId: approval.businessId, actor: 'user' })
    if (handler) await handler(updated, 'reject')
    return updated
  }

  // L'utilisateur peut corriger le contenu avant de valider.
  const payload = opts.payload ? { ...(approval.payload as Record<string, any>), ...opts.payload } : (approval.payload as Record<string, any>)
  const updated = await db().approval.update({
    where: { id },
    data: { status: 'approved', note: opts.note ?? '', result: '', payload: payload as never, decidedAt: new Date(), decidedBy },
  })
  await emit('approval.approved', { id, type: approval.type, title: approval.title }, { businessId: approval.businessId, actor: 'user' })
  if (approval.type === 'publication' || approval.type === 'email') {
    await emit('content.approved', { id, type: approval.type, title: approval.title }, { businessId: approval.businessId, actor: 'user' })
  }
  if (handler) {
    await handler(updated, 'approve')
    return db().approval.findUniqueOrThrow({ where: { id } })
  }
  return updated
}

/**
 * Exécute réellement une action validée, si un exécuteur existe pour elle
 * (connecteur, évolution système). Sinon l'élément reste « validé » : à
 * l'utilisateur de le réaliser puis de le marquer comme fait.
 */
export function releaseApproval(id: string): Promise<{ executed: boolean, result: string }> {
  // Une action validée ne s'exécute qu'une fois, même si elle est demandée deux fois en même temps.
  const current = releasing.get(id)
  if (current) return current
  const job = release(id).finally(() => releasing.delete(id))
  releasing.set(id, job)
  return job
}
const releasing = new Map<string, Promise<{ executed: boolean, result: string }>>()

async function release(id: string): Promise<{ executed: boolean, result: string }> {
  const approval = await db().approval.findUniqueOrThrow({ where: { id } })
  if (approval.status !== 'approved') return { executed: false, result: t('governance.notApproved') }
  const payload = approval.payload as Record<string, any>
  const kind: string | undefined = payload.execution?.kind
  const executor = kind ? executors.get(kind) : undefined
  if (!executor) return { executed: false, result: t('governance.manual') }

  try {
    const result = await executor({ id, businessId: approval.businessId, type: approval.type, payload })
    await db().approval.update({ where: { id }, data: { status: 'executed', result: result.slice(0, 4000) } })
    await emit('approval.completed', { id, type: approval.type, title: approval.title, mode: 'auto' }, { businessId: approval.businessId })
    return { executed: true, result }
  }
  catch (error: any) {
    const message = error?.message ?? String(error)
    await db().approval.update({ where: { id }, data: { status: 'failed', result: message.slice(0, 4000) } })
    await emit('approval.failed', { id, title: approval.title, error: message }, { businessId: approval.businessId })
    return { executed: false, result: message }
  }
}
