import { db } from './db'
import { emit } from './bus'

// Gouvernance : trois niveaux d'autorisation, et validation humaine obligatoire
// pour toute action qui sort du système.
//   read    — consulter (mémoire, web, connecteurs en lecture)
//   prepare — préparer : écrire dans la mémoire interne, créer des tâches, soumettre
//             un brouillon à validation. Rien ne sort.
//   execute — agir réellement à l'extérieur. Toujours derrière une validation humaine.

export type Level = 'read' | 'prepare' | 'execute'
export const LEVELS: Level[] = ['read', 'prepare', 'execute']

export const LEVEL_LABELS: Record<Level, { label: string, description: string }> = {
  read: { label: 'Lecture', description: 'Consulter les informations, sans rien modifier.' },
  prepare: { label: 'Préparation', description: 'Préparer une action et enrichir la mémoire interne, sans rien exécuter à l’extérieur.' },
  execute: { label: 'Exécution', description: 'Demander l’exécution d’actions externes — chacune reste soumise à votre validation.' },
}

export function allows(permission: string, level: Level): boolean {
  return LEVELS.indexOf(permission as Level) >= LEVELS.indexOf(level)
}

export const APPROVAL_TYPES: Record<string, string> = {
  publication: 'Publication',
  email: 'Email',
  crm: 'Mise à jour CRM',
  decision: 'Décision',
  system: 'Évolution du système',
  tool: 'Action via connecteur',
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

type Executor = (approval: { id: string, businessId: string, type: string, payload: Record<string, any> }) => Promise<string>

// Exécuteurs enregistrés par les autres modules (connecteurs MCP, évolutions système).
const executors = new Map<string, Executor>()
export function registerExecutor(kind: string, executor: Executor): void {
  executors.set(kind, executor)
}

export async function decideApproval(
  id: string,
  action: 'approve' | 'reject' | 'manual_done',
  opts: { note?: string, payload?: Record<string, any> } = {},
) {
  const approval = await db().approval.findUniqueOrThrow({ where: { id } })

  if (action === 'manual_done') {
    if (!['approved', 'failed'].includes(approval.status)) throw new Error('Seul un élément validé peut être marqué comme réalisé.')
    const updated = await db().approval.update({
      where: { id },
      data: { status: 'done_manually', result: opts.note ?? 'Réalisé manuellement par l’utilisateur.', decidedAt: new Date() },
    })
    await emit('approval.completed', { id, type: approval.type, title: approval.title, mode: 'manual' }, { businessId: approval.businessId, actor: 'user' })
    return updated
  }

  if (approval.status !== 'pending') throw new Error('Cet élément a déjà été traité.')

  if (action === 'reject') {
    const updated = await db().approval.update({ where: { id }, data: { status: 'rejected', note: opts.note ?? '', decidedAt: new Date() } })
    await emit('approval.rejected', { id, type: approval.type, title: approval.title, note: opts.note ?? '' }, { businessId: approval.businessId, actor: 'user' })
    return updated
  }

  // L'utilisateur peut corriger le contenu avant de valider.
  const payload = opts.payload ? { ...(approval.payload as Record<string, any>), ...opts.payload } : (approval.payload as Record<string, any>)
  const updated = await db().approval.update({
    where: { id },
    data: { status: 'approved', note: opts.note ?? '', payload: payload as never, decidedAt: new Date() },
  })
  await emit('approval.approved', { id, type: approval.type, title: approval.title }, { businessId: approval.businessId, actor: 'user' })
  if (approval.type === 'publication' || approval.type === 'email') {
    await emit('content.approved', { id, type: approval.type, title: approval.title }, { businessId: approval.businessId, actor: 'user' })
  }
  return updated
}

/**
 * Exécute réellement une action validée, si un exécuteur existe pour elle
 * (connecteur, évolution système). Sinon l'élément reste « validé » : à
 * l'utilisateur de le réaliser puis de le marquer comme fait.
 */
export async function releaseApproval(id: string): Promise<{ executed: boolean, result: string }> {
  const approval = await db().approval.findUniqueOrThrow({ where: { id } })
  if (approval.status !== 'approved') return { executed: false, result: 'Élément non validé.' }
  const payload = approval.payload as Record<string, any>
  const kind: string | undefined = payload.execution?.kind
  const executor = kind ? executors.get(kind) : undefined
  if (!executor) return { executed: false, result: 'Aucune exécution automatique : à réaliser manuellement.' }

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
