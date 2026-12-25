import { db } from '../db'
import { fail } from '../i18n'
import { emit } from '../bus'
import { authorOf } from '../person'
import { approveMission, cancelMission, continueMission, draftWorkflow, postUserMessage, proposeFromWorkflow, runRoadmapTask, stopMission, updateMissionPlan, workflowsFor } from '../orchestrator'
import { deleteWorkflow, duplicateWorkflow, getWorkflow, normalize, resetWorkflow, saveWorkflow, setWorkflowEnabled, validate } from '../workflows'
import { h, type Router } from './helpers'

/** Date saisie dans un formulaire (AAAA-MM-JJ) ; vide ou invalide = pas d'échéance. */
function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * La consigne envoyée à l'agent est technique et en anglais : on montre le titre annoncé
 * au lancement, ou les mots de l'utilisateur pour une conversation.
 */
async function withSubjects<T extends { id: string, purpose: string, input: string }>(businessId: string, runs: T[]) {
  const started = runs.length
    ? await db().eventLog.findMany({ where: { businessId, type: 'run.started' }, orderBy: { createdAt: 'desc' }, take: 400, select: { payload: true } })
    : []
  const titles = new Map(started.map(event => event.payload as Record<string, any>).map(p => [p.id, String(p.title ?? '')]))
  return runs.map(({ input, ...run }) => ({ ...run, subject: run.purpose === 'orchestrator.turn' ? input.slice(0, 200) : titles.get(run.id) ?? '' }))
}

/** Points de validation de chaque mission (pause avant une étape) : état et consigne donnée. */
async function withCheckpoints<T extends { id: string }>(missions: T[]) {
  const rows = missions.length
    ? await db().approval.findMany({ where: { missionId: { in: missions.map(m => m.id) }, type: 'checkpoint' }, orderBy: { createdAt: 'asc' }, select: { id: true, missionId: true, taskId: true, status: true, note: true, decidedAt: true } })
    : []
  return missions.map(mission => ({ ...mission, checkpoints: rows.filter(row => row.missionId === mission.id) }))
}

export function registerWork(r: Router): void {
  // ───────────── Conversation avec l'orchestrateur ─────────────

  r.get('/conversations', h(async ({ business }) => db().conversation.findMany({ where: { businessId: (await business()).id }, orderBy: { updatedAt: 'desc' }, take: 40 })))

  r.get('/conversations/:id', h(async ({ param }) => {
    const conversation = await db().conversation.findUniqueOrThrow({ where: { id: param('id') }, include: { messages: { orderBy: { createdAt: 'asc' } } } })
    const missionIds = conversation.messages.map(m => (m.meta as Record<string, any>)?.missionId).filter(Boolean)
    const missions = await db().mission.findMany({ where: { id: { in: missionIds } }, include: { tasks: { orderBy: { order: 'asc' } } } })
    return { ...conversation, missions: await withCheckpoints(missions) }
  }))

  r.delete('/conversations/:id', h(async ({ param }) => {
    await db().conversation.delete({ where: { id: param('id') } })
  }))

  r.post('/chat', h(async ({ business, body }) => postUserMessage((await business()).id, body.conversationId || null, String(body.text ?? ''))))

  // ───────────── Missions & workflows ─────────────

  r.get('/missions', h(async ({ business }) => db().mission.findMany({
    where: { businessId: (await business()).id },
    orderBy: { createdAt: 'desc' },
    take: 40,
    include: { tasks: { orderBy: { order: 'asc' }, select: { id: true, title: true, status: true, agentSlug: true, skillSlug: true, why: true, description: true, order: true, gate: true, condition: true } } },
  })))

  r.get('/missions/:id', h(async ({ param }) => {
    const mission = await db().mission.findUniqueOrThrow({ where: { id: param('id') }, include: { tasks: { orderBy: { order: 'asc' } } } })
    const [runs, approvals] = await Promise.all([
      db().run.findMany({ where: { missionId: mission.id }, orderBy: { startedAt: 'asc' } }),
      db().approval.findMany({ where: { missionId: mission.id }, orderBy: { createdAt: 'asc' } }),
    ])
    return { ...mission, runs, approvals }
  }))

  r.post('/missions/:id/approve', h(async ({ param }) => approveMission(param('id'))))
  r.post('/missions/:id/cancel', h(async ({ param }) => cancelMission(param('id'))))
  // Mission en pause avant une étape : reprendre (avec une consigne facultative) ou arrêter.
  r.post('/missions/:id/continue', h(async ({ param, body }) => continueMission(param('id'), String(body?.note ?? ''))))
  r.post('/missions/:id/stop', h(async ({ param, body }) => stopMission(param('id'), String(body?.note ?? ''))))
  r.put('/missions/:id/plan', h(async ({ param, body }) => updateMissionPlan(param('id'), body.steps ?? [])))

  r.get('/workflows', h(async ({ business, query }) => workflowsFor((await business()).id, { hidden: query.all === '1' })))

  // Éditeur visuel : lecture, vérification, enregistrement, copie, masquage, retour au catalogue.
  r.get('/workflows/:id', h(async ({ business, param }) => {
    const workflow = await getWorkflow((await business()).id, param('id'))
    if (!workflow) fail('orchestrator.unknownWorkflow', { workflow: param('id') })
    return workflow
  }))

  r.post('/workflows/validate', h(async ({ business, body }) => ({ issues: await validate((await business()).id, normalize(body.workflow ?? {})) })))

  r.post('/workflows/draft', h(async ({ business, body }) => draftWorkflow((await business()).id, String(body.description ?? ''))))

  r.post('/workflows', h(async ({ business, body }) => saveWorkflow((await business()).id, null, body.workflow ?? {})))

  r.put('/workflows/:id', h(async ({ business, param, body }) => saveWorkflow((await business()).id, param('id'), body.workflow ?? {})))

  r.patch('/workflows/:id', h(async ({ business, param, body }) => setWorkflowEnabled((await business()).id, param('id'), Boolean(body.enabled))))

  r.post('/workflows/:id/duplicate', h(async ({ business, param }) => duplicateWorkflow((await business()).id, param('id'))))

  r.post('/workflows/:id/reset', h(async ({ business, param }) => resetWorkflow((await business()).id, param('id'))))

  r.delete('/workflows/:id', h(async ({ business, param }) => deleteWorkflow((await business()).id, param('id'))))

  r.post('/workflows/:id/start', h(async ({ business, param, body }) => proposeFromWorkflow((await business()).id, param('id'), body.params ?? {}, { autoApprove: Boolean(body.autoApprove) })))

  // ───────────── Tâches & roadmap ─────────────

  r.get('/tasks', h(async ({ business }) => db().task.findMany({
    where: { businessId: (await business()).id, OR: [{ missionId: null }, { horizon: { not: '' } }] },
    orderBy: [{ priority: 'asc' }, { order: 'asc' }, { createdAt: 'asc' }],
  })))

  r.post('/tasks', h(async ({ business, body }) => {
    const b = await business()
    if (!String(body.title ?? '').trim()) fail('work.taskTitleRequired')
    const task = await db().task.create({
      data: { businessId: b.id, title: body.title.trim(), description: body.description ?? '', agentSlug: body.agentSlug ?? '', skillSlug: body.skillSlug ?? '', priority: Number(body.priority ?? 2), horizon: body.horizon ?? 'next', dueDate: parseDate(body.dueDate) },
    })
    await emit('task.created', { id: task.id, title: task.title }, { businessId: b.id, actor: 'user' })
    return task
  }))

  r.patch('/tasks/:id', h(async ({ business, param, body }) => {
    const b = await business()
    const before = await db().task.findUniqueOrThrow({ where: { id: param('id') } })
    const data: Record<string, any> = {}
    for (const key of ['title', 'description', 'agentSlug', 'skillSlug', 'status', 'horizon'] as const) if (typeof body[key] === 'string') data[key] = body[key]
    if (body.priority != null) data.priority = Number(body.priority)
    if (body.dueDate !== undefined) data.dueDate = parseDate(body.dueDate)
    // La date de réalisation suit le statut.
    if (data.status === 'done' && before.status !== 'done') data.completedAt = new Date()
    if (data.status && data.status !== 'done') data.completedAt = null
    const task = await db().task.update({ where: { id: before.id }, data })
    if (data.status === 'done' && before.status !== 'done') await emit('task.completed', { id: task.id, title: task.title, agent: task.agentSlug }, { businessId: b.id, actor: 'user' })
    else await emit('task.updated', { id: task.id }, { businessId: b.id, actor: 'user' })
    return task
  }))

  r.delete('/tasks/:id', h(async ({ param }) => {
    await db().task.delete({ where: { id: param('id') } })
  }))

  r.post('/tasks/:id/run', h(async ({ param }) => runRoadmapTask(param('id'))))

  // ───────────── Exécutions, journal, activité ─────────────

  r.get('/runs/:id', h(async ({ param }) => db().run.findUniqueOrThrow({ where: { id: param('id') } })))

  r.post('/runs/:id/rate', h(async ({ param, body }) => {
    const rating = Math.min(5, Math.max(1, Number(body.rating)))
    const run = await db().run.update({ where: { id: param('id') }, data: { rating, feedback: String(body.feedback ?? '') } })
    await emit('run.rated', { id: run.id, agent: run.agentSlug, rating }, { businessId: run.businessId, actor: 'user' })
    return run
  }))

  r.get('/journal', h(async ({ business, query }) => {
    const b = await business()
    const days = Number(query.days || 30)
    const since = new Date(Date.now() - days * 86_400_000)
    const [runs, decisions, agents, missions] = await Promise.all([
      db().run.findMany({
        where: { businessId: b.id, startedAt: { gt: since } },
        orderBy: { startedAt: 'desc' },
        take: 300,
        select: { id: true, agentSlug: true, skillSlug: true, purpose: true, provider: true, model: true, status: true, inputTokens: true, outputTokens: true, cost: true, durationMs: true, rating: true, autoScore: true, startedAt: true, missionId: true, taskId: true, input: true, error: true },
      }),
      db().decision.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'desc' }, take: 60 }),
      db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true } }),
      db().mission.findMany({ where: { businessId: b.id }, select: { id: true, title: true } }),
    ])
    const by = (key: 'agentSlug' | 'model') => {
      const map = new Map<string, { key: string, runs: number, tokens: number, cost: number }>()
      for (const run of runs) {
        const entry = map.get(run[key]) ?? { key: run[key], runs: 0, tokens: 0, cost: 0 }
        entry.runs++
        entry.tokens += run.inputTokens + run.outputTokens
        entry.cost += run.cost
        map.set(run[key], entry)
      }
      return [...map.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
    }
    return {
      runs: await withSubjects(b.id, runs),
      decisions,
      agents,
      missions,
      totals: {
        runs: runs.length,
        inputTokens: runs.reduce((sum, run) => sum + run.inputTokens, 0),
        outputTokens: runs.reduce((sum, run) => sum + run.outputTokens, 0),
        cost: runs.reduce((sum, run) => sum + run.cost, 0),
      },
      byAgent: by('agentSlug'),
      byModel: by('model'),
    }
  }))

  r.post('/decisions', h(async ({ business, body }) => {
    const b = await business()
    if (!String(body.title ?? '').trim()) fail('work.decisionTitleRequired')
    const decision = await db().decision.create({ data: { businessId: b.id, title: body.title, context: body.context ?? '', decision: body.decision ?? '', rationale: body.rationale ?? '', madeBy: authorOf('user') } })
    await emit('decision.recorded', { id: decision.id, title: decision.title }, { businessId: b.id, actor: 'user' })
    return decision
  }))

  r.get('/activity', h(async ({ business }) => {
    const b = await business()
    const select = { id: true, agentSlug: true, skillSlug: true, purpose: true, model: true, status: true, cost: true, inputTokens: true, outputTokens: true, durationMs: true, error: true, startedAt: true, missionId: true, taskId: true, input: true, rating: true, autoScore: true } as const
    const [missions, running, recent, failed, events] = await Promise.all([
      db().mission.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'desc' }, take: 25, include: { tasks: { orderBy: { order: 'asc' } } } }),
      db().run.findMany({ where: { businessId: b.id, status: 'running' }, orderBy: { startedAt: 'desc' } }),
      db().run.findMany({ where: { businessId: b.id, status: { not: 'running' } }, orderBy: { startedAt: 'desc' }, take: 40, select }),
      // Les échecs à part : un échec ancien ne disparaît pas derrière les 40 derniers travaux.
      db().run.findMany({ where: { businessId: b.id, status: 'failed' }, orderBy: { startedAt: 'desc' }, take: 40, select }),
      db().eventLog.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'desc' }, take: 80 }),
    ])
    const agents = await db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true, department: true } })
    return { missions: await withCheckpoints(missions), running, recent: await withSubjects(b.id, recent), failed: await withSubjects(b.id, failed), events, agents }
  }))
}
