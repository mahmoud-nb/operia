import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { catalog, type CatalogWorkflow } from './catalog'
import { db } from './db'
import { emit } from './bus'
import type { ChatMessage } from './gateway/types'
import { createApproval } from './governance'
import { completeness } from './memory'
import { outputsDir } from './paths'
import { runAgent } from './runtime'
import type { ToolImpl } from './tools'

// L'orchestrateur : seul interlocuteur de l'utilisateur.
// Comprendre → Planifier → Déléguer → Superviser → Conseiller → Faire évoluer.
// Il ne lance jamais une mission de lui-même : il propose un plan, l'utilisateur valide.

const slugify = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
const tool = <T extends z.ZodType>(def: ToolImpl<T>) => def as unknown as ToolImpl

// ───────────── Missions ─────────────

export interface StepInput {
  title: string
  agent: string
  skill?: string
  task: string
  expected?: string
  why?: string
}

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
  if (unknown.length) throw new Error(`Agents inconnus ou désactivés : ${[...new Set(unknown)].join(', ')}. Agents disponibles : ${agents.filter(a => a.slug !== 'orchestrator').map(a => a.slug).join(', ')}.`)
  if (!input.steps.length) throw new Error('Une mission exige au moins une étape.')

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
          order: index,
        })),
      },
    },
  })

  if (opts.announce !== false) {
    const conversationId = opts.conversationId ?? (await ensureConversation(businessId, input.title))
    if (!opts.conversationId) await db().mission.update({ where: { id: mission.id }, data: { conversationId } })
    await db().message.create({
      data: { conversationId, role: 'orchestrator', kind: 'plan', content: `Plan proposé : ${input.title}`, meta: { missionId: mission.id } as never },
    })
    await emit('chat.message', { conversationId }, { businessId, actor: 'orchestrator' })
  }
  await emit('mission.proposed', { id: mission.id, title: mission.title, workflow: opts.workflow ?? '' }, { businessId, actor: 'orchestrator' })
  return mission
}

function render(template: string, params: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => params[key] ?? '').replace(/[ \t]+\n/g, '\n').trim()
}

/** Instancie un workflow du catalogue : plan type, sans appel LLM. */
export async function proposeFromWorkflow(
  businessId: string,
  workflowId: string,
  params: Record<string, string> = {},
  opts: { conversationId?: string | null, autoApprove?: boolean } = {},
) {
  const { workflows } = await catalog()
  const workflow = workflows.find(w => w.id === workflowId)
  if (!workflow) throw new Error(`Workflow inconnu : ${workflowId}`)
  const missing = workflow.params.filter(p => p.required && !params[p.key]?.trim()).map(p => p.label)
  if (missing.length) throw new Error(`Paramètres requis manquants : ${missing.join(', ')}`)

  const agents = await db().agent.findMany({ where: { businessId, enabled: true } })
  const steps = workflow.steps
    .filter(step => agents.some(a => a.slug === step.agent))
    .map(step => ({ ...step, title: render(step.title, params), task: render(step.task, params), expected: step.expected ? render(step.expected, params) : '' }))
  if (!steps.length) throw new Error("Aucun des agents requis par ce workflow n'est activé.")

  const mission = await createMission(businessId, {
    title: render(workflow.title, params) || workflow.title,
    objective: render(workflow.objective, params),
    rationale: `Workflow « ${workflow.title} » : plan type éprouvé, instancié sans appel au modèle.`,
    deliverables: workflow.deliverables,
    steps,
  }, { conversationId: opts.conversationId, workflow: workflow.id })

  if (opts.autoApprove) await approveMission(mission.id)
  return mission
}

export async function updateMissionPlan(missionId: string, steps: StepInput[]) {
  const mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  if (mission.status !== 'proposed') throw new Error("Seul un plan en attente de validation peut être modifié.")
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
      order: index,
    })),
  })
  await emit('mission.updated', { id: missionId }, { businessId: mission.businessId, actor: 'user' })
}

// File d'exécution : une mission à la fois par business.
const queues = new Map<string, Promise<void>>()

function enqueue(businessId: string, job: () => Promise<void>): void {
  const previous = queues.get(businessId) ?? Promise.resolve()
  const next = previous.then(job).catch(error => console.error('[orchestrator] mission en échec', error))
  queues.set(businessId, next)
}

export async function approveMission(missionId: string) {
  const mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  if (!['proposed', 'failed'].includes(mission.status)) throw new Error('Cette mission ne peut pas être lancée dans son état actuel.')
  await db().mission.update({ where: { id: missionId }, data: { status: 'approved' } })
  await emit('mission.approved', { id: missionId, title: mission.title }, { businessId: mission.businessId, actor: 'user' })
  enqueue(mission.businessId, () => executeMission(missionId))
  return mission
}

export async function cancelMission(missionId: string) {
  const mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  if (['done', 'cancelled'].includes(mission.status)) return mission
  await db().mission.update({ where: { id: missionId }, data: { status: 'cancelled', finishedAt: new Date() } })
  await db().task.updateMany({ where: { missionId, status: { in: ['todo', 'in_progress'] } }, data: { status: 'cancelled' } })
  await emit('mission.cancelled', { id: missionId, title: mission.title }, { businessId: mission.businessId, actor: 'user' })
  return mission
}

/** Lance une tâche du roadmap assignée à un agent, comme une mission à une étape. */
export async function runRoadmapTask(taskId: string) {
  const task = await db().task.findUniqueOrThrow({ where: { id: taskId } })
  if (!task.agentSlug) throw new Error("Cette tâche vous est assignée : elle n'est pas exécutable par un agent.")
  if (task.missionId) throw new Error('Cette tâche appartient déjà à une mission.')
  const mission = await db().mission.create({
    data: {
      businessId: task.businessId,
      title: task.title,
      objective: task.description || task.title,
      rationale: 'Tâche du roadmap lancée directement par l’utilisateur.',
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
    fs.writeFileSync(path.join(dir, `${String(index + 1).padStart(2, '0')}-${slugify(title) || 'livrable'}.md`), `# ${title}\n\n${body}\n`, 'utf8')
  }
  catch (error) {
    console.error('[orchestrator] écriture du livrable impossible', error)
  }
}

async function executeMission(missionId: string): Promise<void> {
  let mission = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
  if (mission.status !== 'approved') return
  const business = await db().business.findUniqueOrThrow({ where: { id: mission.businessId } })
  mission = await db().mission.update({ where: { id: missionId }, data: { status: 'running', startedAt: mission.startedAt ?? new Date() } })
  await emit('mission.started', { id: missionId, title: mission.title }, { businessId: business.id, actor: 'orchestrator' })

  const tasks = await db().task.findMany({ where: { missionId }, orderBy: { order: 'asc' } })
  const outputs: { title: string, agent: string, output: string }[] = tasks.filter(t => t.status === 'done').map(t => ({ title: t.title, agent: t.agentSlug, output: t.output }))

  for (const [index, task] of tasks.entries()) {
    if (task.status === 'done') continue
    // L'utilisateur peut annuler pendant l'exécution.
    const current = await db().mission.findUniqueOrThrow({ where: { id: missionId } })
    if (current.status === 'cancelled') return

    await db().task.update({ where: { id: task.id }, data: { status: 'in_progress' } })
    await emit('task.started', { id: task.id, title: task.title, agent: task.agentSlug, missionId }, { businessId: business.id, actor: `agent:${task.agentSlug}` })

    const previous = outputs.map((o, i) => `### Étape ${i + 1} — ${o.title} (${o.agent})\n${o.output.slice(0, 4000)}`).join('\n\n')
    const result = await runAgent({
      businessId: business.id,
      agentSlug: task.agentSlug,
      title: task.title,
      task: [`# ${task.title}`, task.description, task.expected && `Résultat attendu : ${task.expected}`].filter(Boolean).join('\n\n'),
      context: [`Mission : ${mission.title}`, `Objectif : ${mission.objective}`, previous && `Résultats des étapes précédentes :\n\n${previous}`].filter(Boolean).join('\n'),
      skillSlug: task.skillSlug || undefined,
      missionId,
      taskId: task.id,
      conversationId: mission.conversationId,
      rationale: task.why,
    }).catch((error: any) => ({ status: 'failed' as const, output: '', error: error?.message ?? String(error), effects: [], toolsCalled: [], runId: '', cost: 0 }))

    if (result.status === 'failed') {
      await db().task.update({ where: { id: task.id }, data: { status: 'failed', output: `Échec : ${result.error ?? 'erreur inconnue'}` } })
      await db().mission.update({ where: { id: missionId }, data: { status: 'failed', finishedAt: new Date() } })
      await emit('task.failed', { id: task.id, title: task.title, error: result.error }, { businessId: business.id })
      await emit('mission.failed', { id: missionId, title: mission.title, error: result.error }, { businessId: business.id })
      await announce(business.id, mission.conversationId, 'notice', `La mission « ${mission.title} » s'est arrêtée à l'étape « ${task.title} » : ${result.error}. Vous pouvez la relancer depuis le centre d'activité.`, { missionId })
      return
    }

    await db().task.update({ where: { id: task.id }, data: { status: 'done', output: result.output, completedAt: new Date() } })
    outputs.push({ title: task.title, agent: task.agentSlug, output: result.output })
    saveDeliverable(business.code, mission, index, task.title, result.output)
    await emit('task.completed', { id: task.id, title: task.title, agent: task.agentSlug, missionId }, { businessId: business.id, actor: `agent:${task.agentSlug}` })
  }

  // ── Supervision : contrôle qualité et consolidation par l'orchestrateur ──
  const done = await db().task.findMany({ where: { missionId }, orderBy: { order: 'asc' } })
  const pending = await db().approval.count({ where: { missionId, status: 'pending' } })
  const consolidation = await runAgent({
    businessId: business.id,
    agentSlug: 'orchestrator',
    purpose: 'mission.consolidate',
    title: `Synthèse — ${mission.title}`,
    missionId,
    conversationId: mission.conversationId,
    task: [
      `La mission « ${mission.title} » est terminée. Objectif : ${mission.objective}`,
      'Voici les livrables de chaque étape.',
      ...done.map((t, i) => `## Étape ${i + 1} — ${t.title}\n(identifiant de tâche : ${t.id} · agent : ${t.agentSlug})\n\n${t.output.slice(0, 6000)}`),
      pending ? `${pending} élément(s) attendent la validation de l'utilisateur.` : '',
      "Travail attendu : 1) évalue chaque étape avec step_review (note de 1 à 5 selon les critères de qualité : exactitude, utilité, respect de la mémoire) ; 2) enregistre les faits durables et crée les tâches de suivi utiles ; 3) rédige pour l'utilisateur une synthèse courte : résultats clés, priorités, ce qui attend sa validation, prochaines actions recommandées.",
    ].filter(Boolean).join('\n\n'),
    extraTools: [stepReviewTool(missionId), questionAskTool()],
    onlyTools: ['step_review', 'task_create', 'insight_suggest', 'memory_write', 'entity_save', 'decision_record', 'question_ask'],
    meta: { tasks: done.map(t => ({ id: t.id, title: t.title })) },
  }).catch(() => null)

  const summary = consolidation?.output || `Mission terminée : ${done.length} étape(s) réalisée(s). Les livrables sont disponibles dans le centre d'activité.`
  await db().mission.update({ where: { id: missionId }, data: { status: 'done', summary, finishedAt: new Date() } })
  await announce(business.id, mission.conversationId, 'result', summary, { missionId })
  await emit('mission.completed', { id: missionId, title: mission.title, workflow: mission.workflow }, { businessId: business.id, actor: 'orchestrator' })
}

// ───────────── Conversation ─────────────

async function ensureConversation(businessId: string, title: string): Promise<string> {
  const latest = await db().conversation.findFirst({ where: { businessId }, orderBy: { updatedAt: 'desc' } })
  if (latest) return latest.id
  return (await db().conversation.create({ data: { businessId, title: title.slice(0, 80) } })).id
}

async function announce(businessId: string, conversationId: string | null, kind: string, content: string, meta: Record<string, any> = {}) {
  const id = conversationId ?? (await ensureConversation(businessId, 'Orchestrateur'))
  await db().message.create({ data: { conversationId: id, role: 'orchestrator', kind, content, meta: meta as never } })
  await db().conversation.update({ where: { id }, data: { updatedAt: new Date() } })
  await emit('chat.message', { conversationId: id }, { businessId, actor: 'orchestrator' })
}

export async function postUserMessage(businessId: string, conversationId: string | null, text: string) {
  const content = text.trim()
  if (!content) throw new Error('Message vide.')
  const conversation = conversationId
    ? await db().conversation.findUniqueOrThrow({ where: { id: conversationId } })
    : await db().conversation.create({ data: { businessId, title: content.slice(0, 70) } })
  const message = await db().message.create({ data: { conversationId: conversation.id, role: 'user', content } })
  await db().conversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } })
  await emit('chat.message', { conversationId: conversation.id }, { businessId, actor: 'user' })

  // La réponse est produite en arrière-plan ; l'interface suit par événements.
  void orchestratorTurn(businessId, conversation.id, message.id).catch(error => console.error('[orchestrator] tour en échec', error))
  return { conversationId: conversation.id, messageId: message.id }
}

async function situation(businessId: string): Promise<string> {
  const [agents, skills, state, questions, openTasks, approvals, missions] = await Promise.all([
    db().agent.findMany({ where: { businessId, enabled: true, slug: { not: 'orchestrator' } }, orderBy: { department: 'asc' } }),
    db().skill.findMany({ where: { businessId, enabled: true } }),
    completeness(businessId),
    db().question.findMany({ where: { businessId, status: 'open' }, orderBy: { priority: 'asc' }, take: 6 }),
    db().task.count({ where: { businessId, status: { in: ['todo', 'in_progress'] } } }),
    db().approval.count({ where: { businessId, status: 'pending' } }),
    db().mission.findMany({ where: { businessId, status: { in: ['proposed', 'running', 'approved'] } }, take: 5 }),
  ])
  const { workflows } = await catalog()
  const usable = workflows.filter(w => w.steps.some(s => agents.some(a => a.slug === s.agent)))

  return [
    "## Ton équipe d'agents",
    ...agents.map(a => `- ${a.slug} — ${a.name} (${a.department}) : ${a.mission}${(a.skills as unknown as string[]).length ? ` Skills : ${(a.skills as unknown as string[]).join(', ')}.` : ''}`),
    '\n## Skills installés',
    skills.map(s => `${s.slug} (${s.description.slice(0, 80)})`).join(' ; '),
    '\n## Workflows disponibles (plans types, à préférer quand ils correspondent à la demande)',
    ...usable.map(w => `- ${w.id} — ${w.title} : ${w.description}${w.params.length ? ` Paramètres : ${w.params.map(p => `${p.key}${p.required ? ' (requis)' : ''}`).join(', ')}.` : ''}`),
    '\n## Situation actuelle',
    `- Complétude du contexte : ${state.score} %${state.checks.filter(c => !c.ok).length ? ` — manquant : ${state.checks.filter(c => !c.ok).map(c => c.label).join(' ; ')}` : ''}`,
    `- Tâches ouvertes : ${openTasks} · Validations en attente : ${approvals}`,
    missions.length ? `- Missions en cours ou proposées : ${missions.map(m => `${m.title} (${m.status})`).join(' ; ')}` : '',
    questions.length ? `- Questions déjà posées et sans réponse : ${questions.map(q => q.question).join(' | ')}` : '',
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
      const text = message.kind === 'plan' ? `[Plan de mission proposé à l'utilisateur : ${message.content}]` : message.content
      const last = history.at(-1)
      if (last && last.role === role) last.content.push({ type: 'text', text: `\n\n${text}` })
      else history.push({ role, content: [{ type: 'text', text }] })
    }
    while (history.length && history[0]!.role !== 'user') history.shift()

    const agents = await db().agent.findMany({ where: { businessId, enabled: true }, select: { slug: true, name: true } })
    const result = await runAgent({
      businessId,
      agentSlug: 'orchestrator',
      purpose: 'orchestrator.turn',
      title: 'Conversation',
      task: current.content,
      history,
      conversationId,
      systemExtra: await situation(businessId),
      extraTools: [missionProposeTool(conversationId), workflowProposeTool(conversationId), questionAskTool(), businessUpdateTool()],
      effort: 'medium',
      meta: { agents },
    })

    const content = result.status === 'failed'
      ? `Je n'ai pas pu traiter votre demande : ${result.error}`
      : result.output || 'C’est fait.'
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
    label: 'Proposer une mission',
    group: 'orchestration',
    level: 'prepare',
    description: "Propose un plan de mission à l'utilisateur : étapes ordonnées, chacune confiée à un agent de l'équipe, avec la raison de ce choix. Le plan est affiché pour validation ; rien n'est exécuté avant l'accord de l'utilisateur. Chaque étape reçoit les livrables des précédentes.",
    schema: z.object({
      title: z.string(),
      objective: z.string().describe("Ce que l'utilisateur veut obtenir"),
      rationale: z.string().describe('Pourquoi cette stratégie'),
      deliverables: z.array(z.string()).default([]),
      steps: z.array(z.object({
        title: z.string(),
        agent: z.string().describe("Identifiant d'un agent de l'équipe"),
        skill: z.string().optional().describe('Skill à appliquer, si pertinent'),
        task: z.string().describe("Consigne précise et autonome pour l'agent"),
        expected: z.string().optional().describe('Forme du résultat attendu'),
        why: z.string().describe('Pourquoi cet agent (et ce skill) pour cette étape'),
      })).min(1),
    }),
    async run(input, ctx) {
      const mission = await createMission(ctx.business.id, input, { conversationId })
      ctx.effects.push({ type: 'mission', id: mission.id, label: `Plan proposé : ${mission.title}` })
      return `Plan enregistré et présenté à l'utilisateur pour validation (mission ${mission.id}). Termine ton tour par un court message qui présente le plan ; n'exécute rien.`
    },
  })
}

function workflowProposeTool(conversationId: string | null): ToolImpl {
  return tool({
    name: 'workflow_propose',
    label: 'Proposer un workflow',
    group: 'orchestration',
    level: 'prepare',
    description: "Propose à l'utilisateur une mission à partir d'un workflow du catalogue (plan type). Plus rapide et plus fiable que de reconstruire un plan quand un workflow correspond à la demande.",
    schema: z.object({ workflow: z.string(), params: z.record(z.string(), z.string()).default({}) }),
    async run({ workflow, params }, ctx) {
      const mission = await proposeFromWorkflow(ctx.business.id, workflow, params, { conversationId })
      ctx.effects.push({ type: 'mission', id: mission.id, label: `Plan proposé : ${mission.title}` })
      return `Workflow instancié et présenté à l'utilisateur pour validation (mission ${mission.id}).`
    },
  })
}

function questionAskTool(): ToolImpl {
  return tool({
    name: 'question_ask',
    label: 'Poser une question ciblée',
    group: 'orchestration',
    level: 'prepare',
    description: "Enregistre une question ciblée pour l'utilisateur quand une information indispensable manque à la mémoire. Trois questions ouvertes au maximum à la fois ; ne jamais reposer une question déjà posée.",
    schema: z.object({
      topic: z.enum(['identity', 'market', 'offer', 'customers', 'goals', 'processes', 'resources', 'results']),
      question: z.string(),
      why: z.string().describe('En quoi la réponse débloque le travail'),
      priority: z.number().int().min(1).max(3).default(2),
    }),
    async run({ topic, question, why, priority }, ctx) {
      const open = await db().question.findMany({ where: { businessId: ctx.business.id, status: 'open' } })
      if (open.some(q => q.question.trim().toLowerCase() === question.trim().toLowerCase())) return 'Cette question est déjà ouverte.'
      const row = await db().question.create({ data: { businessId: ctx.business.id, topic, question, why, priority } })
      await emit('question.asked', { id: row.id, question }, { businessId: ctx.business.id, actor: 'orchestrator' })
      ctx.effects.push({ type: 'question', id: row.id, label: `Question : ${question}` })
      return 'Question enregistrée.'
    },
  })
}

function businessUpdateTool(): ToolImpl {
  return tool({
    name: 'business_update',
    label: "Mettre à jour l'identité",
    group: 'orchestration',
    level: 'prepare',
    description: "Met à jour la fiche d'identité du business à partir d'une information donnée par l'utilisateur.",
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
      if (!Object.keys(data).length) return 'Aucun champ à mettre à jour.'
      await db().business.update({ where: { id: ctx.business.id }, data })
      await emit('business.updated', { fields: Object.keys(data) }, { businessId: ctx.business.id, actor: 'orchestrator' })
      return `Identité mise à jour : ${Object.keys(data).join(', ')}.`
    },
  })
}

function stepReviewTool(missionId: string): ToolImpl {
  return tool({
    name: 'step_review',
    label: 'Évaluer une étape',
    group: 'orchestration',
    level: 'prepare',
    description: "Évalue le livrable d'une étape de la mission (1 = inutilisable, 5 = excellent) avec un commentaire factuel. Sert à mesurer la performance des agents.",
    schema: z.object({ task_id: z.string(), score: z.number().int().min(1).max(5), comment: z.string().default('') }),
    async run({ task_id, score, comment }) {
      const run = await db().run.findFirst({ where: { missionId, taskId: task_id }, orderBy: { startedAt: 'desc' } })
      if (!run) return 'Étape introuvable.'
      await db().run.update({ where: { id: run.id }, data: { autoScore: score, ...(run.feedback ? {} : { feedback: comment ? `[Orchestrateur] ${comment}` : '' }) } })
      return 'Évaluation enregistrée.'
    },
  })
}

// ───────────── Boucle d'amélioration ─────────────

/** Propose une révision des instructions d'un agent à partir des retours ; soumise à validation. */
export async function proposeAgentRevision(businessId: string, slug: string) {
  const agent = await db().agent.findUniqueOrThrow({ where: { businessId_slug: { businessId, slug } } })
  const runs = await db().run.findMany({
    where: { businessId, agentSlug: slug, OR: [{ rating: { not: null } }, { autoScore: { not: null } }, { feedback: { not: '' } }] },
    orderBy: { startedAt: 'desc' },
    take: 15,
  })
  const rejected = await db().approval.findMany({ where: { businessId, agentSlug: slug, status: 'rejected', note: { not: '' } }, orderBy: { createdAt: 'desc' }, take: 10 })
  const feedback = [
    ...runs.map(r => `- Exécution du ${r.startedAt.toISOString().slice(0, 10)} — note utilisateur : ${r.rating ?? 'n/d'}/5 · note orchestrateur : ${r.autoScore ?? 'n/d'}/5${r.feedback ? ` · commentaire : ${r.feedback}` : ''}`),
    ...rejected.map(a => `- Proposition refusée « ${a.title} » : ${a.note}`),
  ].join('\n')
  if (!feedback) throw new Error("Aucun retour enregistré pour cet agent : notez d'abord quelques livrables.")

  let saved: { instructions: string, reason: string } | null = null
  await runAgent({
    businessId,
    agentSlug: 'orchestrator',
    purpose: 'agent.improve',
    title: `Révision de l'agent ${agent.name}`,
    task: `Révise les instructions de l'agent « ${agent.name} » (${agent.mission}) à partir des retours ci-dessous. Garde ce qui fonctionne, corrige ce que les retours signalent, reste concis. Enregistre la proposition avec agent_revision_save.\n\n## Instructions actuelles\n${agent.instructions}\n\n## Retours\n${feedback}`,
    onlyTools: ['agent_revision_save'],
    extraTools: [tool({
      name: 'agent_revision_save',
      label: 'Enregistrer une révision',
      group: 'orchestration',
      level: 'prepare',
      description: "Enregistre la proposition de nouvelles instructions pour l'agent. Elle sera soumise à la validation de l'utilisateur.",
      schema: z.object({ instructions: z.string(), reason: z.string().describe('Ce qui change et pourquoi') }),
      async run(input) {
        saved = input
        return 'Proposition enregistrée.'
      },
    })],
    meta: { instructions: agent.instructions, feedback },
  })
  const proposal = saved as { instructions: string, reason: string } | null
  if (!proposal) throw new Error("Le modèle n'a pas produit de proposition de révision.")

  return createApproval({
    businessId,
    type: 'system',
    title: `Réviser les instructions de l'agent ${agent.name}`,
    summary: proposal.reason,
    payload: {
      content: proposal.instructions,
      previous: agent.instructions,
      execution: { kind: 'agent_revision', agentSlug: slug, instructions: proposal.instructions, reason: proposal.reason },
    },
    checks: ['Version actuelle conservée : retour arrière possible depuis la fiche de l’agent', `Fondé sur ${runs.length + rejected.length} retour(s) enregistré(s)`],
    agentSlug: 'orchestrator',
  })
}

export async function workflowsFor(businessId: string): Promise<(CatalogWorkflow & { available: boolean })[]> {
  const { workflows } = await catalog()
  const agents = await db().agent.findMany({ where: { businessId, enabled: true }, select: { slug: true } })
  return workflows.map(w => ({ ...w, available: w.steps.some(s => agents.some(a => a.slug === s.agent)) }))
}
