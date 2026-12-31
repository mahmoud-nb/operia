import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { getWorkflow, listWorkflows, normalize, paramConditionMet, validate, type WorkflowView } from './workflows'
import { agentsBlock } from './block'
import { db } from './db'
import { emit } from './bus'
import type { ChatMessage } from './gateway/types'
import { escalationTarget, getPolicy, type Tier } from './gateway'
import { createApproval, decideApproval, decider, isRevisable, onDecision } from './governance'
import { fail, t, tl } from './i18n'
import { completeness, saveEntity } from './memory'
import { licenseBlock } from './license'
import { outcomeFeedback } from './outcomes'
import { STAGES, findProspect, setStage } from './pipeline'
import { findIndicator, recordValue } from './indicators'
import { outputsDir } from './paths'
import { can } from './person'
import { runAgent, type RunOptions } from './runtime'
import type { ToolImpl } from './tools'

// L'orchestrateur : seul interlocuteur de l'utilisateur.
// Comprendre → Planifier → Déléguer → Superviser → Conseiller → Faire évoluer.
// Il ne lance jamais une mission de lui-même : il propose un plan, l'utilisateur valide.
// Langues : les prompts sont en anglais ; ce qui s'affiche dans la conversation et les
// livrables suivent la langue de travail du business ; les erreurs, celle de l'interface.

/** Langue de travail d'un business. */
async function languageOf(businessId: string): Promise<string> {
  return (await db().business.findUnique({ where: { id: businessId }, select: { language: true } }))?.language ?? 'en'
}

const slugify = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
export const tool = <T extends z.ZodType>(def: ToolImpl<T>) => def as unknown as ToolImpl

// Points d'extension des routines (routines.ts dépend de ce module, pas l'inverse) :
// ce que les agents d'une mission doivent savoir en plus, et les outils de la conversation.
export const missionContexts: ((missionId: string) => Promise<string>)[] = []
export const turnTools: (() => ToolImpl)[] = []

// ───────────── Missions ─────────────

export interface StepInput {
  title: string
  agent: string
  skill?: string
  task: string
  expected?: string
  why?: string
  /** Attendre la validation de l'utilisateur avant l'étape (ignoré sur la première). */
  gate?: boolean
  /** Condition sur les résultats précédents, vérifiée juste avant l'étape. */
  condition?: string
}

/** Champs d'une tâche de mission propres au contrôle de l'exécution. */
const controls = (step: StepInput, index: number) => ({ gate: index > 0 && Boolean(step.gate), condition: String(step.condition ?? '').trim().slice(0, 500) })

export interface MissionInput {
  title: string
  objective: string
  rationale?: string
  deliverables?: string[]
  steps: StepInput[]
}

export async function createMission(
  businessId: string,
  input: MissionInput,
  opts: { conversationId?: string | null, workflow?: string, announce?: boolean } = {},
) {
  const agents = await db().agent.findMany({ where: { businessId, enabled: true } })
  const skills = await db().skill.findMany({ where: { businessId, enabled: true } })
  const unknown = input.steps.filter(s => !agents.some(a => a.slug === s.agent)).map(s => s.agent)
  if (unknown.length) fail('orchestrator.unknownAgents', { agents: [...new Set(unknown)].join(', '), available: agents.filter(a => a.slug !== 'orchestrator').map(a => a.slug).join(', ') })
  if (!input.steps.length) fail('orchestrator.noSteps')

  const mission = await db().mission.create({
    data: {
      businessId,
      conversationId: opts.conversationId ?? null,
      title: input.title,
      objective: input.objective,
      rationale: input.rationale ?? '',
      deliverables: (input.deliverables ?? []) as never,
      workflow: opts.workflow ?? '',
      tasks: {
        create: input.steps.map((step, index) => ({
          businessId,
          title: step.title,
          description: step.task,
          expected: step.expected ?? '',
          agentSlug: step.agent,
          skillSlug: step.skill && skills.some(s => s.slug === step.skill) ? step.skill : '',
          why: step.why ?? '',
          ...controls(step, index),
          order: index,
        })),
      },
    },
  })

  if (opts.announce !== false) {
    const conversationId = opts.conversationId ?? (await ensureConversation(businessId, input.title))
    if (!opts.conversationId) await db().mission.update({ where: { id: mission.id }, data: { conversationId } })
    await db().message.create({
      data: { conversationId, role: 'orchestrator', kind: 'plan', content: tl(await languageOf(businessId), 'orchestrator.planProposed', { title: input.title }), meta: { missionId: mission.id } as never },
    })
    await emit('chat.message', { conversationId }, { businessId, actor: 'orchestrator' })
  }
  await emit('mission.proposed', { id: mission.id, title: mission.title, workflow: opts.workflow ?? '' }, { businessId, actor: 'orchestrator' })
  return mission
}

/** Remplace les {{paramètres}} d'un texte. */
export function fillTemplate(template: string, params: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => params[key] ?? '').replace(/[ \t]+\n/g, '\n').trim()
}

/** Étapes d'un modèle de mission, avec ses paramètres et les agents actifs du business. */
export async function workflowPlan(businessId: string, workflowId: string, params: Record<string, string>) {
  const workflow = await getWorkflow(businessId, workflowId)
  if (!workflow) fail('orchestrator.unknownWorkflow', { workflow: workflowId })
  if (!workflow.enabled) fail('workflows.hidden', { title: workflow.title })
  const missing = workflow.params.filter(p => p.required && !params[p.key]?.trim()).map(p => p.label)
  if (missing.length) fail('orchestrator.missingParams', { params: missing.join(', ') })

  const agents = await db().agent.findMany({ where: { businessId, enabled: true } })
  // Conditions sur un paramètre : décidées dès maintenant, l'étape sort du plan si besoin.
  const skipped: string[] = []
  const steps: StepInput[] = workflow.steps
    .filter(step => agents.some(a => a.slug === step.agent))
    .filter((step) => {
      if (step.when?.type !== 'param' || paramConditionMet(step.when, params)) return true
      skipped.push(fillTemplate(step.title, params) || step.title)
      return false
    })
    .map(step => ({
      title: fillTemplate(step.title, params),
      agent: step.agent,
      skill: step.skill,
      task: fillTemplate(step.task, params),
      expected: step.expected ? fillTemplate(step.expected, params) : '',
      why: step.why,
      gate: step.gate,
      condition: step.when?.type === 'result' ? fillTemplate(step.when.text, params) : '',
    }))
  if (!steps.length) fail(skipped.length ? 'workflows.allSkipped' : 'orchestrator.noWorkflowAgent')
  return { workflow, steps, skipped }
}

/** Instancie un workflow du catalogue : plan type, sans appel LLM. */
export async function proposeFromWorkflow(
  businessId: string,
  workflowId: string,
  params: Record<string, string> = {},
  opts: { conversationId?: string | null, autoApprove?: boolean } = {},
) {
  const language = await languageOf(businessId)
  const { workflow, steps, skipped } = await workflowPlan(businessId, workflowId, params)
  const mission = await createMission(businessId, {
    title: fillTemplate(workflow.title, params) || workflow.title,
    objective: fillTemplate(workflow.objective, params),
    rationale: [
      tl(language, 'orchestrator.workflowRationale', { title: workflow.title }),
      skipped.length ? tl(language, 'orchestrator.stepsLeftOut', { steps: skipped.join(', ') }) : '',
    ].filter(Boolean).join(' '),
    deliverables: workflow.deliverables,
    steps,
  }, { conversationId: opts.conversationId, workflow: workflow.id })

  if (opts.autoApprove) await approveMission(mission.id)
  return mission
}

export async function updateMissionPlan(missionId: string, steps: StepInput[]) {
  const mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  if (mission.status !== 'proposed') fail('orchestrator.planLocked')
  await db().task.deleteMany({ where: { missionId } })
  await db().task.createMany({
    data: steps.map((step, index) => ({
      businessId: mission.businessId,
      missionId,
      title: step.title,
      description: step.task,
      expected: step.expected ?? '',
      agentSlug: step.agent,
      skillSlug: step.skill ?? '',
      why: step.why ?? '',
      ...controls(step, index),
      order: index,
    })),
  })
  await emit('mission.updated', { id: missionId }, { businessId: mission.businessId, actor: 'user' })
}

// File d'exécution : une mission à la fois par business.
const queues = new Map<string, Promise<void>>()

function enqueue(businessId: string, job: () => Promise<void>): void {
  const previous = queues.get(businessId) ?? Promise.resolve()
  const next = previous.then(job).catch(error => console.error('[orchestrator] mission failed', error))
  queues.set(businessId, next)
}

export async function approveMission(missionId: string) {
  const mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  // En pause à cause du budget ou de la licence : reprise là où elle s'était arrêtée.
  const paused = mission.status === 'waiting' && !(await pendingCheckpoint(missionId))
  if (!paused && !['proposed', 'failed'].includes(mission.status)) fail('orchestrator.cannotStart')
  if (paused) {
    const block = await agentsBlock(mission.businessId)
    if (block) throw new Error(block)
  }
  await db().mission.update({ where: { id: missionId }, data: { status: 'approved' } })
  await emit(paused ? 'mission.resumed' : 'mission.approved', { id: missionId, title: mission.title }, { businessId: mission.businessId, actor: 'user' })
  enqueue(mission.businessId, () => executeMission(missionId))
  return mission
}

export async function cancelMission(missionId: string) {
  const mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  if (['done', 'cancelled'].includes(mission.status)) return mission
  await db().mission.update({ where: { id: missionId }, data: { status: 'cancelled', finishedAt: new Date() } })
  await db().task.updateMany({ where: { missionId, status: { in: ['todo', 'in_progress', 'waiting'] } }, data: { status: 'cancelled' } })
  // Mission annulée pendant une pause : le point de validation n'attend plus personne.
  await db().approval.updateMany({ where: { missionId, type: 'checkpoint', status: 'pending' }, data: { status: 'rejected', result: t('orchestrator.checkpointCancelled'), decidedAt: new Date() } })
  await emit('mission.cancelled', { id: missionId, title: mission.title }, { businessId: mission.businessId, actor: 'user' })
  return mission
}

// ───────────── Points de validation ─────────────
// Une étape marquée « pause » attend la validation de l'utilisateur : la mission passe
// « en attente » (elle ne bloque plus la file), un élément « checkpoint » apparaît dans
// les validations avec les livrables obtenus. Valider reprend la mission (la consigne
// éventuelle est transmise aux étapes suivantes) ; refuser l'arrête.

const pendingCheckpoint = (missionId: string) => db().approval.findFirst({ where: { missionId, type: 'checkpoint', status: 'pending' }, orderBy: { createdAt: 'desc' } })

/** Reprend une mission en pause (bouton « Continuer » de la carte de mission). */
export async function continueMission(missionId: string, note = '') {
  const checkpoint = await pendingCheckpoint(missionId)
  if (!checkpoint) fail('orchestrator.notWaiting')
  await decideApproval(checkpoint.id, 'approve', { note: String(note).trim().slice(0, 2000) })
  return db().mission.findUniqueOrThrow({ where: { id: missionId } })
}

/** Arrête une mission en pause (bouton « Arrêter » de la carte de mission). */
export async function stopMission(missionId: string, note = '') {
  const checkpoint = await pendingCheckpoint(missionId)
  if (!checkpoint) fail('orchestrator.notWaiting')
  await decideApproval(checkpoint.id, 'reject', { note: String(note).trim().slice(0, 2000) })
  return db().mission.findUniqueOrThrow({ where: { id: missionId } })
}

// Décision prise ici ou depuis la page Validations : même suite.
onDecision('checkpoint', async (approval, action) => {
  if (!approval.missionId) return
  const mission = await db().mission.findUnique({ where: { id: approval.missionId } })
  if (!mission || mission.status !== 'waiting') return
  const lang = await languageOf(mission.businessId)
  const step = approval.taskId ? await db().task.findUnique({ where: { id: approval.taskId }, select: { title: true } }) : null
  if (action === 'approve') {
    await db().approval.update({ where: { id: approval.id }, data: { status: 'executed', result: t('orchestrator.checkpointResumed') } })
    await db().task.updateMany({ where: { missionId: mission.id, status: 'waiting' }, data: { status: 'todo' } })
    await db().mission.update({ where: { id: mission.id }, data: { status: 'approved' } })
    await emit('mission.resumed', { id: mission.id, title: mission.title, step: step?.title ?? '', note: approval.note }, { businessId: mission.businessId, actor: 'user' })
    enqueue(mission.businessId, () => executeMission(mission.id))
    return
  }
  await db().mission.update({ where: { id: mission.id }, data: { status: 'cancelled', finishedAt: new Date() } })
  await db().task.updateMany({ where: { missionId: mission.id, status: { in: ['todo', 'waiting'] } }, data: { status: 'cancelled' } })
  await emit('mission.cancelled', { id: mission.id, title: mission.title, step: step?.title ?? '', note: approval.note }, { businessId: mission.businessId, actor: 'user' })
  await announce(mission.businessId, mission.conversationId, 'notice', tl(lang, 'orchestrator.missionStoppedByUser', { mission: mission.title, step: step?.title ?? '' }), { missionId: mission.id })
})

// ───────────── Corrections demandées ─────────────
// « Demander une correction » renvoie un contenu en attente à l'agent qui l'a préparé, avec
// la remarque de l'utilisateur. L'agent soumet une nouvelle version, à valider à son tour ;
// l'ancienne reste dans l'historique avec la remarque. Si l'agent n'y arrive pas, l'ancienne
// version revient en attente : rien n'est perdu.

export async function requestRevision(id: string, input: { note?: string, content?: string }) {
  const note = String(input.note ?? '').trim().slice(0, 2000)
  if (!note) fail('governance.revisionNote')
  const approval = await db().approval.findUniqueOrThrow({ where: { id } })
  if (approval.status !== 'pending') fail('errors.approvalAlreadyHandled')
  const agent = approval.agentSlug ? await db().agent.findUnique({ where: { businessId_slug: { businessId: approval.businessId, slug: approval.agentSlug } } }) : null
  if (!isRevisable(approval) || !agent?.enabled) fail('governance.notRevisable')

  // Ce que l'utilisateur a déjà retouché sert de point de départ à la nouvelle version.
  const payload = approval.payload as Record<string, any>
  const edited = typeof input.content === 'string' && input.content.trim() && input.content !== payload.content ? { content: input.content, editedByUser: true } : {}
  // Deux clics rapprochés ne lancent qu'une correction.
  const { count } = await db().approval.updateMany({ where: { id, status: 'pending' }, data: { status: 'revising', note, result: '', decidedBy: decider(), payload: { ...payload, ...edited } as never } })
  if (!count) fail('errors.approvalAlreadyHandled')
  await emit('approval.revision_requested', { id, type: approval.type, title: approval.title, note }, { businessId: approval.businessId, actor: 'user' })
  enqueue(approval.businessId, () => reviseApproval(id))
  return db().approval.findUniqueOrThrow({ where: { id } })
}

async function reviseApproval(id: string): Promise<void> {
  const approval = await db().approval.findUnique({ where: { id } })
  if (approval?.status !== 'revising') return
  const lang = await languageOf(approval.businessId)
  const { editedByUser: _edited, previous: _previous, correction: _correction, ...payload } = approval.payload as Record<string, any>
  const current = String(payload.content ?? '')
  const origin = approval.runId ? await db().run.findUnique({ where: { id: approval.runId }, select: { skillSlug: true } }) : null

  let submitted = ''
  const submit = tool({
    name: 'revision_submit',
    label: 'Submit a new version',
    group: 'governance',
    level: 'prepare',
    description: 'Submits the corrected version for the user\'s approval. Type, channel and recipient stay the same. Call it exactly once, with the complete final content.',
    schema: z.object({
      content: z.string().min(1).describe('Complete corrected content, ready to use'),
      changes: z.string().describe('What was changed to follow the correction, in one or two sentences for the user. Say it if part of the request could not be followed, and why'),
      title: z.string().default('').describe('New title, only if the correction requires one'),
      checks: z.array(z.string()).default([]).describe('Checks performed on the corrected version'),
    }),
    async run({ content, changes, title, checks }, ctx) {
      if (submitted) return 'A new version has already been submitted. Do not submit another one.'
      if (content.trim() === current.trim()) throw new Error('The content is identical to the previous version: apply the requested correction.')
      const next = await createApproval({
        businessId: approval.businessId,
        type: approval.type,
        title: title.trim() || approval.title,
        summary: changes,
        payload: { ...payload, content, previous: current, correction: approval.note, revisionOf: id, version: (Number(payload.version) || 1) + 1 },
        checks,
        agentSlug: approval.agentSlug,
        missionId: approval.missionId,
        taskId: approval.taskId,
        runId: ctx.runId,
      })
      submitted = next.id
      await db().approval.update({ where: { id }, data: { status: 'revised', decidedAt: new Date() } })
      ctx.effects.push({ type: 'approval', id: next.id, label: t('effects.approval', { title: next.title }) })
      return `New version submitted for the user's approval (reference ${next.id}). Do not consider the action as done.`
    },
  })

  const result = await runAgent({
    businessId: approval.businessId,
    agentSlug: approval.agentSlug,
    purpose: 'approval.revise',
    title: tl(lang, 'orchestrator.correctionTitle', { title: approval.title }),
    task: [
      `# Correct "${approval.title}"`,
      'The user reviewed this item, prepared earlier, and asks for a correction before approving it.',
      `## Correction requested by the user\n${approval.note}`,
      `## Current version\nType: ${approval.type}${payload.channel ? ` · channel: ${payload.channel}` : ''}${payload.target ? ` · target: ${payload.target}` : ''}\n\n${current}`,
      'Rewrite the complete content so that it follows the correction, and keep what was not criticised. If the correction asks for a fact missing from the business memory (price, figure, date…), do not make it up: leave a clearly marked blank in square brackets and say it in "changes". Then submit it with revision_submit.',
    ].join('\n\n'),
    skillSlug: origin?.skillSlug || undefined,
    missionId: approval.missionId,
    taskId: approval.taskId,
    rationale: tl(lang, 'orchestrator.correctionRationale'),
    extraTools: [submit],
    withoutTools: ['submit_for_approval'],
    meta: { approvalType: approval.type, content: current, note: approval.note },
  }).catch((error: any) => ({ status: 'failed' as const, error: error?.message ?? String(error) }))
  if (submitted) return

  // Pas de nouvelle version : l'élément revient en attente, avec la raison et la remarque.
  const reason = result.error || tl(lang, 'orchestrator.correctionMissing')
  await db().approval.updateMany({ where: { id, status: 'revising' }, data: { status: 'pending', result: tl(lang, 'orchestrator.correctionFailed', { error: reason }) } })
  await emit('approval.revision_failed', { id, type: approval.type, title: approval.title, error: reason }, { businessId: approval.businessId })
}

/** Lance une tâche du roadmap assignée à un agent, comme une mission à une étape. */
export async function runRoadmapTask(taskId: string) {
  const task = await db().task.findUniqueOrThrow({ where: { id: taskId } })
  if (!task.agentSlug) fail('orchestrator.userTask')
  if (task.missionId) fail('orchestrator.taskInMission')
  const mission = await db().mission.create({
    data: {
      businessId: task.businessId,
      title: task.title,
      objective: task.description || task.title,
      rationale: tl(await languageOf(task.businessId), 'orchestrator.roadmapRationale'),
      status: 'approved',
    },
  })
  await db().task.update({ where: { id: taskId }, data: { missionId: mission.id, status: 'todo', order: 0 } })
  await emit('mission.approved', { id: mission.id, title: mission.title }, { businessId: task.businessId, actor: 'user' })
  enqueue(task.businessId, () => executeMission(mission.id))
  return mission
}

function saveDeliverable(code: string, mission: { title: string, createdAt: Date }, index: number, title: string, body: string): void {
  try {
    const dir = path.join(outputsDir(code), `${mission.createdAt.toISOString().slice(0, 10)}-${slugify(mission.title)}`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${String(index + 1).padStart(2, '0')}-${slugify(title) || 'deliverable'}.md`), `# ${title}\n\n${body}\n`, 'utf8')
  }
  catch (error) {
    console.error('[orchestrator] cannot write deliverable', error)
  }
}

type MissionRow = Awaited<ReturnType<ReturnType<typeof db>['mission']['findUniqueOrThrow']>>
type TaskRow = Awaited<ReturnType<ReturnType<typeof db>['task']['findMany']>>[number]

type Output = { title: string, agent: string, output: string }
const previousResults = (outputs: Output[]) => outputs.map((o, i) => `### Step ${i + 1} — ${o.title} (${o.agent})\n${o.output.slice(0, 4000)}`).join('\n\n')

/** Consignes données par l'utilisateur aux points de validation de la mission. */
async function checkpointNotes(missionId: string): Promise<string[]> {
  const rows = await db().approval.findMany({ where: { missionId, type: 'checkpoint', status: { in: ['approved', 'executed'] }, note: { not: '' } }, orderBy: { createdAt: 'asc' } })
  return rows.map(row => row.note)
}

/** Exécution d'une étape : consigne, contexte de la mission et livrables des étapes précédentes. */
function stepOptions(businessId: string, mission: MissionRow, task: TaskRow, outputs: Output[], guidance: string[] = [], background = ''): RunOptions {
  const previous = previousResults(outputs)
  return {
    businessId,
    agentSlug: task.agentSlug,
    title: task.title,
    // Consignes données aux points de validation : dans la consigne elle-même, pour
    // qu'elles priment et restent visibles dans le détail de l'exécution.
    task: [
      `# ${task.title}`,
      task.description,
      task.expected && `Expected result: ${task.expected}`,
      guidance.length && `## Instructions from the user\nGiven after reviewing the progress of the mission; follow them:\n${guidance.map(note => `- ${note}`).join('\n')}`,
    ].filter(Boolean).join('\n\n'),
    context: [`Mission: ${mission.title}`, `Objective: ${mission.objective}`, background, previous && `Results of the previous steps:\n\n${previous}`].filter(Boolean).join('\n'),
    skillSlug: task.skillSlug || undefined,
    missionId: mission.id,
    taskId: task.id,
    conversationId: mission.conversationId,
    rationale: task.why,
  }
}

/**
 * Escalade : une étape que l'orchestrateur a jugée faible (note ≤ seuil) est refaite
 * avec un modèle plus puissant, une seule fois. Le livrable est remplacé si la
 * nouvelle exécution réussit. Désactivée par défaut : elle double le coût de l'étape.
 */
async function escalateWeakSteps(business: { id: string, code: string, language: string }, mission: MissionRow, tasks: TaskRow[]): Promise<TaskRow[]> {
  const policy = await getPolicy()
  if (!policy.escalation) return []
  const runs = await db().run.findMany({
    where: { missionId: mission.id, purpose: 'agent.step', status: 'done', autoScore: { lte: policy.escalateBelow } },
    orderBy: { startedAt: 'desc' },
  })
  const latest = new Map<string, (typeof runs)[number]>()
  for (const run of runs) if (run.taskId && !latest.has(run.taskId)) latest.set(run.taskId, run)

  const escalated: TaskRow[] = []
  for (const [taskId, run] of latest) {
    if ((run.routing as Record<string, any>)?.escalatedFrom) continue
    const index = tasks.findIndex(t => t.id === taskId)
    const task = tasks[index]
    if (!task) continue
    const agent = await db().agent.findUnique({ where: { businessId_slug: { businessId: business.id, slug: task.agentSlug } } })
    if (!agent) continue
    const usedRef = `${run.provider}:${run.model}`
    const target = await escalationTarget(agent.modelTier as Tier, usedRef)
    if (!target) continue
    const outputs = tasks.slice(0, index).map(t => ({ title: t.title, agent: t.agentSlug, output: t.output }))
    const options = stepOptions(business.id, mission, task, outputs, await checkpointNotes(mission.id))
    const result = await runAgent({
      ...options,
      modelRef: target.ref,
      escalatedFrom: { runId: run.id, model: usedRef, score: run.autoScore! },
      rationale: [options.rationale, t('orchestrator.escalationReason', { score: run.autoScore!, model: usedRef })].filter(Boolean).join('\n'),
    }).catch(() => null)
    if (!result || result.status !== 'done') continue
    await db().task.update({ where: { id: task.id }, data: { output: result.output } })
    saveDeliverable(business.code, mission, index, task.title, result.output)
    task.output = result.output
    await emit('run.escalated', { runId: result.runId, from: usedRef, to: target.ref, task: task.title, score: run.autoScore }, { businessId: business.id, actor: 'orchestrator' })
    await announce(business.id, mission.conversationId, 'notice', tl(business.language, 'orchestrator.escalated', { step: task.title, score: run.autoScore!, from: usedRef, to: target.ref }), { missionId: mission.id })
    escalated.push(task)
  }
  return escalated
}

type BusinessRow = { id: string, code: string, language: string }

/** Budget du mois atteint : la mission attend, avec tout ce qui est déjà fait. */
async function pauseMission(business: BusinessRow, mission: MissionRow, task: TaskRow, reason: string): Promise<void> {
  await db().task.update({ where: { id: task.id }, data: { status: 'todo' } })
  await db().mission.update({ where: { id: mission.id }, data: { status: 'waiting' } })
  const cause = await licenseBlock(business.id) ? 'license' : 'budget'
  await announce(business.id, mission.conversationId, 'notice', tl(business.language, `orchestrator.${cause}Paused`, { mission: mission.title, step: task.title }), { missionId: mission.id })
  await emit('mission.paused', { id: mission.id, title: mission.title, step: task.title, reason }, { businessId: business.id, actor: 'orchestrator' })
}

/**
 * Pause avant une étape. Renvoie vrai si l'utilisateur a déjà validé la suite ; sinon
 * crée le point de validation (avec les livrables obtenus), met la mission en attente
 * et renvoie faux : l'exécution reprendra après sa décision.
 */
async function passGate(business: BusinessRow, mission: MissionRow, task: TaskRow, index: number, outputs: Output[]): Promise<boolean> {
  const checkpoint = await db().approval.findFirst({ where: { missionId: mission.id, taskId: task.id, type: 'checkpoint' }, orderBy: { createdAt: 'desc' } })
  if (checkpoint && ['approved', 'executed'].includes(checkpoint.status)) return true
  let waiting = ''
  if (checkpoint?.status !== 'pending') {
    const lang = business.language
    // Le titre de l'étape sert d'en-tête, sauf si le livrable commence déjà par lui.
    const section = (o: Output) => {
      const body = o.output.trimStart()
      return body.match(/^#{1,6}\s+(.+)/)?.[1]?.trim() === o.title.trim() ? body : `## ${o.title}\n\n${body}`
    }
    const content = outputs.length ? outputs.map(section).join('\n\n---\n\n').slice(0, 30000) : tl(lang, 'orchestrator.checkpointNothing')
    const approval = await createApproval({
      businessId: business.id,
      type: 'checkpoint',
      title: tl(lang, 'orchestrator.checkpointTitle', { step: task.title, mission: mission.title }),
      summary: tl(lang, 'orchestrator.checkpointSummary', { done: outputs.length, n: index + 1, step: task.title }),
      payload: { content, conversationId: mission.conversationId, step: index + 1, next: task.title, agent: task.agentSlug },
      missionId: mission.id,
      taskId: task.id,
    })
    await announce(business.id, mission.conversationId, 'notice', tl(lang, 'orchestrator.waiting', { mission: mission.title, step: task.title }), { missionId: mission.id, approvalId: approval.id })
    waiting = approval.id
  }
  await db().task.update({ where: { id: task.id }, data: { status: 'waiting' } })
  await db().mission.update({ where: { id: mission.id }, data: { status: 'waiting' } })
  // Une fois l'état écrit : ceux qui réagissent à la pause relisent la mission en base.
  if (waiting) await emit('mission.waiting', { id: mission.id, title: mission.title, step: task.title, approvalId: waiting }, { businessId: business.id, actor: 'orchestrator' })
  await emit('mission.updated', { id: mission.id }, { businessId: business.id, actor: 'orchestrator' })
  return false
}

/**
 * Condition d'une étape sur les résultats précédents, jugée par l'orchestrateur avec un
 * modèle rapide. Renvoie null si le jugement n'a pas pu être obtenu (l'étape s'exécute).
 */
async function checkCondition(business: BusinessRow, mission: MissionRow, task: TaskRow, outputs: Output[]): Promise<{ met: boolean, reason: string } | null> {
  let verdict: { met: boolean, reason: string } | null = null
  await runAgent({
    businessId: business.id,
    agentSlug: 'orchestrator',
    purpose: 'mission.condition',
    tier: 'fast',
    title: tl(business.language, 'orchestrator.conditionTitle', { step: task.title }),
    missionId: mission.id,
    conversationId: mission.conversationId,
    task: [
      `Before the step "${task.title}" of the mission "${mission.title}", decide whether its condition is met, based only on the results of the previous steps (given as context).`,
      `Condition: ${task.condition}`,
      `Call condition_check once with met (true or false) and reason: one short sentence in the working language of the business (${business.language}) saying what in the results supports the answer. If the results do not allow a clear answer, the condition is not met.`,
    ].join('\n\n'),
    context: [`Mission: ${mission.title}`, `Objective: ${mission.objective}`, outputs.length ? `Results of the previous steps:\n\n${previousResults(outputs)}` : 'No previous results.'].join('\n'),
    onlyTools: ['condition_check'],
    extraTools: [tool({
      name: 'condition_check',
      label: 'Check a condition',
      group: 'orchestration',
      level: 'read',
      description: 'Records whether the condition of the next step of the mission is met.',
      schema: z.object({ met: z.boolean(), reason: z.string().default('') }),
      async run(input) {
        verdict = { met: input.met, reason: input.reason.slice(0, 500) }
        return 'Recorded.'
      },
    })],
    maxIterations: 2,
    meta: { condition: task.condition, step: task.title, results: outputs.length },
  }).catch(() => null)
  return verdict
}

async function executeMission(missionId: string): Promise<void> {
  let mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  if (mission.status !== 'approved') return
  const business = await db().business.findUniqueOrThrow({ where: { id: mission.businessId } })
  const lang = business.language
  mission = await db().mission.update({ where: { id: missionId }, data: { status: 'running', startedAt: mission.startedAt ?? new Date() } })
  await emit('mission.started', { id: missionId, title: mission.title }, { businessId: business.id, actor: 'orchestrator' })

  const tasks = await db().task.findMany({ where: { missionId }, orderBy: { order: 'asc' } })
  const background = (await Promise.all(missionContexts.map(context => context(missionId)))).filter(Boolean).join('\n\n')
  const outputs: Output[] = tasks.filter(t => t.status === 'done').map(t => ({ title: t.title, agent: t.agentSlug, output: t.output }))

  for (const [index, task] of tasks.entries()) {
    if (task.status === 'done' || task.status === 'skipped') continue
    // L'utilisateur peut annuler pendant l'exécution.
    const current = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
    if (current.status === 'cancelled') return

    const block = await agentsBlock(business.id)
    if (block) return pauseMission(business, mission, task, block)

    // Pause avant l'étape : la mission attend la validation de l'utilisateur.
    if (task.gate && index > 0 && !(await passGate(business, mission, task, index, outputs))) return

    // Condition sur les résultats précédents : l'orchestrateur la vérifie maintenant.
    if (task.condition) {
      const verdict = await checkCondition(business, mission, task, outputs)
      if (verdict && !verdict.met) {
        const reason = verdict.reason.trim() || tl(lang, 'orchestrator.conditionNotMet')
        await db().task.update({ where: { id: task.id }, data: { status: 'skipped', output: reason } })
        await emit('task.skipped', { id: task.id, title: task.title, reason, missionId }, { businessId: business.id, actor: 'orchestrator' })
        await announce(business.id, mission.conversationId, 'notice', tl(lang, 'orchestrator.stepSkipped', { step: task.title, reason }), { missionId })
        continue
      }
      if (!verdict) await announce(business.id, mission.conversationId, 'notice', tl(lang, 'orchestrator.conditionUnchecked', { step: task.title }), { missionId })
    }

    await db().task.update({ where: { id: task.id }, data: { status: 'in_progress' } })
    await emit('task.started', { id: task.id, title: task.title, agent: task.agentSlug, missionId }, { businessId: business.id, actor: `agent:${task.agentSlug}` })

    const result = await runAgent(stepOptions(business.id, mission, task, outputs, await checkpointNotes(missionId), background))
      .catch((error: any) => ({ status: 'failed' as const, output: '', error: error?.message ?? String(error), effects: [], toolsCalled: [], runId: '', cost: 0 }))

    if ('blocked' in result && result.blocked) return pauseMission(business, mission, task, result.error ?? '')

    if (result.status === 'failed') {
      await db().task.update({ where: { id: task.id }, data: { status: 'failed', output: tl(lang, 'orchestrator.stepFailed', { error: result.error ?? '' }) } })
      await db().mission.update({ where: { id: missionId }, data: { status: 'failed', finishedAt: new Date() } })
      await emit('task.failed', { id: task.id, title: task.title, error: result.error }, { businessId: business.id })
      await emit('mission.failed', { id: missionId, title: mission.title, error: result.error }, { businessId: business.id })
      await announce(business.id, mission.conversationId, 'notice', tl(lang, 'orchestrator.missionStopped', { mission: mission.title, step: task.title, error: result.error ?? '' }), { missionId })
      return
    }

    await db().task.update({ where: { id: task.id }, data: { status: 'done', output: result.output, completedAt: new Date() } })
    outputs.push({ title: task.title, agent: task.agentSlug, output: result.output })
    saveDeliverable(business.code, mission, index, task.title, result.output)
    await emit('task.completed', { id: task.id, title: task.title, agent: task.agentSlug, missionId }, { businessId: business.id, actor: `agent:${task.agentSlug}` })
  }

  // ── Supervision : contrôle qualité et consolidation par l'orchestrateur ──
  const all = await db().task.findMany({ where: { missionId }, orderBy: { order: 'asc' } })
  const done = all.filter(task => task.status === 'done')
  const pending = await db().approval.count({ where: { missionId, status: 'pending' } })
  const facts = await settledFacts(business.id, missionId, all)
  const consolidation = await runAgent({
    businessId: business.id,
    agentSlug: 'orchestrator',
    purpose: 'mission.consolidate',
    title: tl(lang, 'orchestrator.summaryTitle', { title: mission.title }),
    missionId,
    conversationId: mission.conversationId,
    task: [
      `The mission "${mission.title}" is complete. Objective: ${mission.objective}`,
      ...facts,
      'Here are the deliverables of each step.',
      ...all.map((t, i) => t.status === 'skipped'
        ? `## Step ${i + 1} — ${t.title}\nSkipped: its condition was not met (${t.output.slice(0, 300)}).`
        : `## Step ${i + 1} — ${t.title}\n(task id: ${t.id} · agent: ${t.agentSlug})\n\n${t.output.slice(0, 6000)}`),
      pending ? `${pending} item(s) are awaiting the user's approval. The app already lists them for the user: mention them, but never create a task to approve, send or publish them.` : '',
      'Expected work: 1) assess each step with step_review (score 1 to 5 against the quality criteria: accuracy, usefulness, consistency with the memory); 2) save durable facts and create the follow-up tasks that are really useful, two at most; 3) write a short summary for the user: key results, priorities, what awaits their approval, recommended next actions.',
    ].filter(Boolean).join('\n\n'),
    extraTools: [stepReviewTool(missionId), questionAskTool()],
    onlyTools: ['step_review', 'task_create', 'insight_suggest', 'memory_write', 'entity_save', 'decision_record', 'question_ask'],
    meta: { tasks: done.map(t => ({ id: t.id, title: t.title })) },
  }).catch(() => null)

  // Étapes jugées faibles refaites avec un modèle plus puissant (si l'escalade est activée).
  const escalated = await escalateWeakSteps(business, mission, done)
  let summary = consolidation?.output || tl(lang, 'orchestrator.missionDone', { n: done.length })
  if (escalated.length) summary += `\n\n> ${tl(lang, 'orchestrator.escalatedSummary', { steps: escalated.map(task => `"${task.title}"`).join(', ') })}`
  await db().mission.update({ where: { id: missionId }, data: { status: 'done', summary, finishedAt: new Date() } })
  await announce(business.id, mission.conversationId, 'result', summary, { missionId })
  await emit('mission.completed', { id: missionId, title: mission.title, workflow: mission.workflow }, { businessId: business.id, actor: 'orchestrator' })
}

/**
 * Ce que les livrables ne disent pas à l'orchestrateur : les pauses déjà acceptées par
 * l'utilisateur, les étapes d'une routine qu'Operia exécute lui-même et les tâches déjà
 * ouvertes. Sans cela, il croit l'accord oublié, ou crée une tâche en double.
 */
async function settledFacts(businessId: string, missionId: string, tasks: TaskRow[]): Promise<string[]> {
  const [agreed, run, open] = await Promise.all([
    db().approval.findMany({ where: { missionId, type: 'checkpoint', status: { in: ['approved', 'executed'] } }, orderBy: { createdAt: 'asc' }, select: { taskId: true, note: true } }),
    db().routineRun.findFirst({ where: { missionId }, orderBy: { createdAt: 'desc' }, include: { routine: { select: { name: true } } } }),
    db().task.findMany({ where: { businessId, missionId: null, status: { in: ['todo', 'in_progress'] } }, orderBy: { createdAt: 'desc' }, take: 40, select: { title: true } }),
  ])
  const facts = agreed.map(({ taskId, note }) => {
    const index = tasks.findIndex(task => task.id === taskId)
    return `The user reviewed the previous results and agreed to start step ${index + 1} ("${tasks[index]?.title ?? ''}") before it ran${note ? `, with this instruction: "${note}"` : ''}.`
  })
  if (run) {
    const own = (run.steps as unknown as { type: string, title: string }[]).filter(step => step.type === 'collect' || step.type === 'report').map(step => `"${step.title}"`)
    facts.push(`This mission is one run of the recurring routine "${run.routine.name}", which starts again by itself: do not create a task to repeat it.${own.length ? ` Operia carries out these other steps itself, outside this mission: ${own.join(', ')}. They are not missing.` : ''}`)
  }
  if (open.length) facts.push(`Follow-up tasks already open, some created by the agents during this mission: ${open.map(task => `"${task.title}"`).join('; ')}. Do not create one that says the same thing in other words.`)
  return facts
}

// ───────────── Conversation ─────────────

async function ensureConversation(businessId: string, title: string): Promise<string> {
  const latest = await db().conversation.findFirst({ where: { businessId }, orderBy: { updatedAt: 'desc' } })
  if (latest) return latest.id
  return (await db().conversation.create({ data: { businessId, title: title.slice(0, 80) } })).id
}

async function announce(businessId: string, conversationId: string | null, kind: string, content: string, meta: Record<string, any> = {}) {
  const id = conversationId ?? (await ensureConversation(businessId, 'Orchestrator'))
  await db().message.create({ data: { conversationId: id, role: 'orchestrator', kind, content, meta: meta as never } })
  await db().conversation.update({ where: { id }, data: { updatedAt: new Date() } })
  await emit('chat.message', { conversationId: id }, { businessId, actor: 'orchestrator' })
}

export async function postUserMessage(businessId: string, conversationId: string | null, text: string) {
  const content = text.trim()
  if (!content) fail('orchestrator.emptyMessage')
  const conversation = conversationId
    ? await db().conversation.findFirstOrThrow({ where: { id: conversationId, businessId } })
    : await db().conversation.create({ data: { businessId, title: content.slice(0, 70) } })
  const message = await db().message.create({ data: { conversationId: conversation.id, role: 'user', content, meta: { by: decider() } } })
  await db().conversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } })
  await emit('chat.message', { conversationId: conversation.id }, { businessId, actor: 'user' })

  // La réponse est produite en arrière-plan ; l'interface suit par événements.
  void orchestratorTurn(businessId, conversation.id, message.id).catch(error => console.error('[orchestrator] turn failed', error))
  return { conversationId: conversation.id, messageId: message.id }
}

async function situation(businessId: string, language: string): Promise<string> {
  const [agents, skills, state, questions, openTasks, approvals, missions] = await Promise.all([
    db().agent.findMany({ where: { businessId, enabled: true, slug: { not: 'orchestrator' } }, orderBy: { department: 'asc' } }),
    db().skill.findMany({ where: { businessId, enabled: true } }),
    completeness(businessId),
    db().question.findMany({ where: { businessId, status: 'open' }, orderBy: { priority: 'asc' }, take: 6 }),
    db().task.count({ where: { businessId, status: { in: ['todo', 'in_progress'] } } }),
    db().approval.count({ where: { businessId, status: 'pending' } }),
    db().mission.findMany({ where: { businessId, status: { in: ['proposed', 'running', 'approved', 'waiting'] } }, take: 5 }),
  ])
  const usable = (await listWorkflows(businessId)).filter(w => w.available)

  return [
    '## Your team of agents',
    ...agents.map(a => `- ${a.slug} — ${a.name} (${a.department}): ${a.mission}${(a.skills as unknown as string[]).length ? ` Skills: ${(a.skills as unknown as string[]).join(', ')}.` : ''}`),
    '\n## Installed skills',
    skills.map(s => `${s.slug} (${s.description.slice(0, 80)})`).join('; '),
    '\n## Available workflows (standard plans, prefer them when they match the request)',
    ...usable.map(w => `- ${w.id} — ${w.title}: ${w.description}${w.params.length ? ` Parameters: ${w.params.map(p => `${p.key}${p.required ? ' (required)' : ''}`).join(', ')}.` : ''}`),
    '\n## Current situation',
    `- Context completeness: ${state.score}%${state.checks.filter(c => !c.ok).length ? ` — missing: ${state.checks.filter(c => !c.ok).map(c => c.id).join('; ')}` : ''}`,
    `- Open tasks: ${openTasks} · Pending approvals: ${approvals}`,
    missions.length ? `- Missions in progress or proposed: ${missions.map(m => `${m.title} (${m.status})`).join('; ')}` : '',
    questions.length ? `- Questions already asked and unanswered: ${questions.map(q => q.question).join(' | ')}` : '',
  ].filter(Boolean).join('\n')
}

async function orchestratorTurn(businessId: string, conversationId: string, messageId: string): Promise<void> {
  await emit('chat.typing', { conversationId, active: true }, { businessId })
  try {
    const all = await db().message.findMany({ where: { conversationId }, orderBy: { createdAt: 'asc' } })
    const index = all.findIndex(m => m.id === messageId)
    const current = all[index]!
    const history: ChatMessage[] = []
    for (const message of all.slice(Math.max(0, index - 24), index)) {
      const role = message.role === 'user' ? 'user' : 'assistant'
      const text = message.kind === 'plan' ? `[Mission plan proposed to the user: ${message.content}]` : message.content
      const last = history.at(-1)
      if (last && last.role === role) last.content.push({ type: 'text', text: `\n\n${text}` })
      else history.push({ role, content: [{ type: 'text', text }] })
    }
    while (history.length && history[0]!.role !== 'user') history.shift()

    const agents = await db().agent.findMany({ where: { businessId, enabled: true }, select: { slug: true, name: true } })
    const language = await languageOf(businessId)
    const result = await runAgent({
      businessId,
      agentSlug: 'orchestrator',
      purpose: 'orchestrator.turn',
      title: tl(language, 'orchestrator.conversation'),
      task: current.content,
      history,
      conversationId,
      systemExtra: await situation(businessId, language),
      extraTools: [missionProposeTool(conversationId), workflowProposeTool(conversationId), questionAskTool(), prospectStageTool(), indicatorRecordTool(),
        // Mêmes droits que dans les pages : l'identité et les routines se règlent à partir du rôle « manager ».
        ...(can('manager') ? [businessUpdateTool(), ...turnTools.map(build => build())] : [])],
      effort: 'medium',
      meta: { agents },
    })

    const content = result.status === 'failed'
      ? tl(language, 'orchestrator.turnFailed', { error: result.error ?? '' })
      : result.output || tl(language, 'orchestrator.done')
    await db().message.create({
      data: { conversationId, role: 'orchestrator', kind: result.status === 'failed' ? 'notice' : 'text', content, meta: { runId: result.runId, effects: result.effects } as never },
    })
    await db().conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } })
  }
  finally {
    await emit('chat.typing', { conversationId, active: false }, { businessId })
    await emit('chat.message', { conversationId }, { businessId, actor: 'orchestrator' })
  }
}

// ───────────── Outils propres à l'orchestrateur ─────────────

function missionProposeTool(conversationId: string | null): ToolImpl {
  return tool({
    name: 'mission_propose',
    label: 'Propose a mission',
    group: 'orchestration',
    level: 'prepare',
    description: 'Proposes a mission plan to the user: ordered steps, each assigned to an agent of the team, with the reason for that choice. The plan is shown for approval; nothing runs before the user agrees. Each step receives the deliverables of the previous ones.',
    schema: z.object({
      title: z.string(),
      objective: z.string().describe('What the user wants to achieve'),
      rationale: z.string().describe('Why this strategy'),
      deliverables: z.array(z.string()).default([]),
      steps: z.array(z.object({
        title: z.string(),
        agent: z.string().describe('Identifier of an agent of the team'),
        skill: z.string().optional().describe('Skill to apply, if relevant'),
        task: z.string().describe('Precise, self-contained instruction for the agent'),
        expected: z.string().optional().describe('Shape of the expected result'),
        why: z.string().describe('Why this agent (and skill) for this step'),
        gate: z.boolean().optional().describe('Pause the mission before this step until the user has reviewed the previous results and agreed to continue. Only when the user asks for it or when the next step depends on a choice they should make.'),
        condition: z.string().optional().describe('Run this step only if this condition about the previous results holds (checked just before the step), e.g. "at least one qualified prospect was found". Leave empty for a step that always runs.'),
      })).min(1),
    }),
    async run(input, ctx) {
      const mission = await createMission(ctx.business.id, input, { conversationId })
      ctx.effects.push({ type: 'mission', id: mission.id, label: t('effects.mission', { title: mission.title }) })
      return `Plan saved and shown to the user for approval (mission ${mission.id}). End your turn with a short message presenting the plan; do not execute anything.`
    },
  })
}

function workflowProposeTool(conversationId: string | null): ToolImpl {
  return tool({
    name: 'workflow_propose',
    label: 'Propose a workflow',
    group: 'orchestration',
    level: 'prepare',
    description: 'Proposes a mission to the user from a catalogue workflow (standard plan). Faster and more reliable than rebuilding a plan when a workflow matches the request.',
    schema: z.object({ workflow: z.string(), params: z.record(z.string(), z.string()).default({}) }),
    async run({ workflow, params }, ctx) {
      const mission = await proposeFromWorkflow(ctx.business.id, workflow, params, { conversationId })
      ctx.effects.push({ type: 'mission', id: mission.id, label: t('effects.mission', { title: mission.title }) })
      return `Workflow instantiated and shown to the user for approval (mission ${mission.id}).`
    },
  })
}

function questionAskTool(): ToolImpl {
  return tool({
    name: 'question_ask',
    label: 'Ask a targeted question',
    group: 'orchestration',
    level: 'prepare',
    description: 'Records a targeted question for the user when essential information is missing from the memory. At most three open questions at a time; never ask a question that was already asked.',
    schema: z.object({
      topic: z.enum(['identity', 'market', 'offer', 'customers', 'goals', 'processes', 'resources', 'results']),
      question: z.string(),
      why: z.string().describe('How the answer unblocks the work'),
      priority: z.number().int().min(1).max(3).default(2),
    }),
    async run({ topic, question, why, priority }, ctx) {
      const open = await db().question.findMany({ where: { businessId: ctx.business.id, status: 'open' } })
      if (open.some(q => q.question.trim().toLowerCase() === question.trim().toLowerCase())) return 'This question is already open.'
      const row = await db().question.create({ data: { businessId: ctx.business.id, topic, question, why, priority } })
      await emit('question.asked', { id: row.id, question }, { businessId: ctx.business.id, actor: 'orchestrator' })
      ctx.effects.push({ type: 'question', id: row.id, label: t('effects.question', { question }) })
      return 'Question saved.'
    },
  })
}

function businessUpdateTool(): ToolImpl {
  return tool({
    name: 'business_update',
    label: 'Update the identity',
    group: 'orchestration',
    level: 'prepare',
    description: "Updates the business identity card from information given by the user.",
    schema: z.object({
      tagline: z.string().optional(),
      activity: z.string().optional(),
      mission: z.string().optional(),
      vision: z.string().optional(),
      values: z.string().optional(),
      country: z.string().optional(),
      website: z.string().optional(),
    }),
    async run(input, ctx) {
      const data = Object.fromEntries(Object.entries(input).filter(([, v]) => typeof v === 'string' && v.trim()))
      if (!Object.keys(data).length) return 'No field to update.'
      await db().business.update({ where: { id: ctx.business.id }, data })
      await emit('business.updated', { fields: Object.keys(data) }, { businessId: ctx.business.id, actor: 'orchestrator' })
      return `Identity updated: ${Object.keys(data).join(', ')}.`
    },
  })
}

function indicatorRecordTool(): ToolImpl {
  return tool({
    name: 'indicator_record',
    label: 'Record an indicator value',
    group: 'orchestration',
    level: 'prepare',
    description: 'Records a figure the user gives for a business indicator (revenue, MRR, average order value, number of customers served…). Creates the indicator when it does not exist yet. Never invent a figure; counts that Operia measures itself (customers won, prospects, meetings, emails, posts) do not need it.',
    schema: z.object({
      indicator: z.string().describe('Name of the indicator, as in the memory when it exists (e.g. "Revenue")'),
      value: z.number(),
      date: z.string().default('').describe('Date the value refers to, YYYY-MM-DD (end of the period); today if empty'),
      unit: z.string().default('').describe('Unit for a new indicator, e.g. "€ / month", "%"'),
      note: z.string().default(''),
    }),
    async run({ indicator, value, date, unit, note }, ctx) {
      let entity = await findIndicator(ctx.business.id, indicator)
      if (!entity) {
        entity = await saveEntity(ctx.business.id, { type: 'kpi', name: indicator.trim(), summary: '', data: { metric: unit, measure: null } }, 'orchestrator')
      }
      await recordValue(ctx.business.id, entity.id, { value, at: date || undefined, note, source: 'agent' })
      ctx.effects.push({ type: 'entity', id: entity.id, label: t('effects.indicator', { name: entity.name, value: String(value) }) })
      return `Recorded: ${entity.name} = ${value}${date ? ` (${date})` : ''}.`
    },
  })
}

function prospectStageTool(): ToolImpl {
  return tool({
    name: 'prospect_update_stage',
    label: 'Update a prospect stage',
    group: 'orchestration',
    level: 'prepare',
    description: 'Moves a prospect in the sales pipeline when the user reports a fact: contacted, in discussion (reply, meeting), customer (deal signed) or lost. Only use it for facts the user states; save a new prospect with entity_save first.',
    schema: z.object({
      prospect: z.string().describe('Name of the prospect, as saved in the memory'),
      stage: z.enum(STAGES),
      note: z.string().default('').describe('What happened (reply, meeting date, amount signed, reason for loss…)'),
    }),
    async run({ prospect, stage, note }, ctx) {
      const entity = await findProspect(ctx.business.id, prospect)
      if (!entity) return `No prospect named "${prospect}" in the memory. Save it with entity_save (type prospect) first, or ask the user for the exact name.`
      await setStage(entity.id, stage, { source: 'agent', note })
      ctx.effects.push({ type: 'entity', id: entity.id, label: t('effects.stage', { name: entity.name, stage: t(`pipeline.stages.${stage}`) }) })
      return `Pipeline updated: ${entity.name} is now "${stage}".`
    },
  })
}

function stepReviewTool(missionId: string): ToolImpl {
  return tool({
    name: 'step_review',
    label: 'Review a step',
    group: 'orchestration',
    level: 'prepare',
    description: 'Scores the deliverable of a mission step (1 = unusable, 5 = excellent) with a factual comment. Used to measure agent performance.',
    schema: z.object({ task_id: z.string(), score: z.number().int().min(1).max(5), comment: z.string().default('') }),
    async run({ task_id, score, comment }) {
      const run = await db().run.findFirst({ where: { missionId, taskId: task_id }, orderBy: { startedAt: 'desc' } })
      if (!run) return 'Step not found.'
      await db().run.update({ where: { id: run.id }, data: { autoScore: score, ...(run.feedback ? {} : { feedback: comment ? `[auto] ${comment}` : '' }) } })
      return 'Review saved.'
    },
  })
}

// ───────────── Boucle d'amélioration ─────────────

/** Propose une révision des instructions d'un agent à partir des retours ; soumise à validation. */
export async function proposeAgentRevision(businessId: string, slug: string) {
  const agent = await db().agent.findUniqueOrThrow({ where: { businessId_slug: { businessId, slug } } })
  const language = await languageOf(businessId)
  const runs = await db().run.findMany({
    where: { businessId, agentSlug: slug, OR: [{ rating: { not: null } }, { autoScore: { not: null } }, { feedback: { not: '' } }] },
    orderBy: { startedAt: 'desc' },
    take: 15,
  })
  const rejected = await db().approval.findMany({ where: { businessId, agentSlug: slug, status: { in: ['rejected', 'revised'] }, note: { not: '' } }, orderBy: { createdAt: 'desc' }, take: 10 })
  // Les résultats mesurés (engagement, réponses) priment sur les impressions : ce sont des faits.
  const results = await outcomeFeedback(businessId, slug)
  const feedback = [
    ...results,
    ...runs.map(r => `- Run of ${r.startedAt.toISOString().slice(0, 10)} — user score: ${r.rating ?? 'n/a'}/5 · orchestrator score: ${r.autoScore ?? 'n/a'}/5${r.feedback ? ` · comment: ${r.feedback}` : ''}`),
    ...rejected.map(a => `- ${a.status === 'revised' ? 'Correction requested on' : 'Rejected proposal'} "${a.title}": ${a.note}`),
  ].join('\n')
  if (!feedback) fail('orchestrator.noFeedback')

  let saved: { instructions: string, reason: string } | null = null
  await runAgent({
    businessId,
    agentSlug: 'orchestrator',
    purpose: 'agent.improve',
    title: tl(language, 'orchestrator.revisionTitle', { name: agent.name }),
    task: `Revise the instructions of the agent "${agent.name}" (${agent.mission}) based on the feedback below. Measured results (real engagement, replies) weigh more than scores: compare what worked with what did not, and turn the difference into concrete instructions. Keep what works, fix what the feedback points out, stay concise. Keep the instructions in the language they are written in. Save the proposal with agent_revision_save.\n\n## Current instructions\n${agent.instructions}\n\n## Feedback\n${feedback}`,
    onlyTools: ['agent_revision_save'],
    extraTools: [tool({
      name: 'agent_revision_save',
      label: 'Save a revision',
      group: 'orchestration',
      level: 'prepare',
      description: 'Saves the proposed new instructions for the agent. They will be submitted to the user for approval.',
      schema: z.object({ instructions: z.string(), reason: z.string().describe('What changes and why') }),
      async run(input) {
        saved = input
        return 'Proposal saved.'
      },
    })],
    meta: { instructions: agent.instructions, feedback },
  })
  const proposal = saved as { instructions: string, reason: string } | null
  if (!proposal) fail('orchestrator.noRevision')

  return createApproval({
    businessId,
    type: 'system',
    title: t('orchestrator.revisionApproval', { name: agent.name }),
    summary: proposal.reason,
    payload: {
      content: proposal.instructions,
      previous: agent.instructions,
      execution: { kind: 'agent_revision', agentSlug: slug, instructions: proposal.instructions, reason: proposal.reason },
    },
    checks: [t('orchestrator.revisionCheck1'), t('orchestrator.revisionCheck2', { n: runs.length + rejected.length + results.length })],
    agentSlug: 'orchestrator',
  })
}

export async function workflowsFor(businessId: string, opts: { hidden?: boolean } = {}): Promise<WorkflowView[]> {
  return listWorkflows(businessId, opts)
}

/**
 * Brouillon de workflow rédigé par l'orchestrateur à partir d'une description : il
 * n'est pas enregistré, l'utilisateur le relit et l'ajuste dans l'éditeur.
 */
export async function draftWorkflow(businessId: string, description: string) {
  const text = description.trim()
  if (text.length < 10) fail('workflows.describe')
  const [agents, skills, language] = await Promise.all([
    db().agent.findMany({ where: { businessId, enabled: true, slug: { not: 'orchestrator' } } }),
    db().skill.findMany({ where: { businessId, enabled: true }, select: { slug: true, description: true } }),
    languageOf(businessId),
  ])
  let draft: Record<string, any> | null = null
  const result = await runAgent({
    businessId,
    agentSlug: 'orchestrator',
    purpose: 'workflow.draft',
    title: tl(language, 'workflows.draftTitle'),
    task: [
      'Design a reusable workflow (a standard mission plan) from the description below, then save it with workflow_draft (a single call).',
      '- 2 to 6 steps, in execution order. Each step is done by one agent of the team and receives the deliverables of the previous steps.',
      '- For each step: a short title, the agent, the most relevant skill if any, the task written as instructions to the agent, the expected result and why this agent.',
      '- Parameters: only what changes from one launch to the next (a segment, a product, a theme). Use them in the texts as {{key}} (lowercase keys). Mark a parameter required only when the workflow cannot work without it.',
      '- Execution control, only when the description asks for it: gate: true on a step makes the mission wait for the user\'s approval before that step (never on the first step); when makes a step conditional, either on a parameter ({"type":"param","param":"key","op":"filled"|"empty"|"equals","value":"…"}) or on the previous results ({"type":"result","text":"at least one prospect was found"}).',
      '- Deliverables: what the user gets at the end, in a few words each.',
      `- Agents of the team: ${agents.map(a => `${a.slug} (${a.mission.slice(0, 90)})`).join('; ')}.`,
      `- Skills: ${skills.map(s => `${s.slug} (${s.description.slice(0, 60)})`).join('; ')}.`,
      '',
      `## Description\n${text}`,
    ].join('\n'),
    onlyTools: ['workflow_draft'],
    extraTools: [tool({
      name: 'workflow_draft',
      label: 'Draft a workflow',
      group: 'orchestration',
      level: 'prepare',
      description: 'Saves the drafted workflow; the user reviews it in the visual editor before saving it.',
      schema: z.object({
        title: z.string(),
        description: z.string().default(''),
        objective: z.string().default(''),
        params: z.array(z.object({ key: z.string(), label: z.string(), required: z.boolean().default(false) })).default([]),
        steps: z.array(z.object({
          title: z.string(),
          agent: z.string(),
          skill: z.string().default(''),
          task: z.string(),
          expected: z.string().default(''),
          why: z.string().default(''),
          gate: z.boolean().optional(),
          // Objet à plat (pas d'anyOf) : accepté par tous les fournisseurs.
          when: z.object({
            type: z.enum(['param', 'result']),
            param: z.string().optional(),
            op: z.enum(['filled', 'empty', 'equals']).optional(),
            value: z.string().optional(),
            text: z.string().optional(),
          }).optional(),
        })).min(1),
        deliverables: z.array(z.string()).default([]),
      }),
      async run(input) {
        draft = input
        return 'Draft saved.'
      },
    })],
    meta: { agents: agents.map(a => ({ slug: a.slug, name: a.name })), skills: skills.map(s => s.slug) },
  })
  const proposal = draft as Record<string, any> | null
  if (!proposal) fail(result.status === 'failed' ? 'workflows.draftFailed' : 'workflows.noDraft')
  const def = normalize(proposal)
  return { workflow: def, issues: await validate(businessId, def), runId: result.runId }
}
