import { adviceAuto, adviceFor, requestAdvice, setAdviceAuto, type Subject } from '../advice'
import { db } from '../db'
import { fail } from '../i18n'
import { checkDue } from '../outcomes'
import { can } from '../person'
import { reviewsOf } from '../reviews'
import { h, type Router } from './helpers'

// Assistance de l'orchestrateur dans toute l'interface :
//  - ce qui attend l'utilisateur, avec l'avis préparé pour chaque élément ;
//  - ce qui est en cours (agents au travail, missions en exécution).

const view = (advice: any) => advice
  ? { status: advice.status, verdict: advice.verdict, summary: advice.summary, points: advice.points, suggestion: advice.suggestion, sources: advice.sources, error: advice.error, runId: advice.runId, updatedAt: advice.updatedAt }
  : null

const mine = (kind: string) => can(kind === 'approval' || kind === 'todo' ? 'manager' : 'contributor')

export function registerAssist(r: Router): void {
  /**
   * Tout ce qui attend une intervention de l'utilisateur, du plus urgent au moins urgent.
   * En équipe, seulement ce que la personne peut faire : valider et publier revient au responsable.
   */
  r.get('/inbox', h(async ({ business }) => {
    const b = await business()
    await checkDue()
    const [approvals, todo, missions, questions, outcomes, agents] = await Promise.all([
      db().approval.findMany({ where: { businessId: b.id, status: 'pending' }, orderBy: { createdAt: 'desc' }, take: 50 }),
      db().approval.findMany({ where: { businessId: b.id, status: { in: ['approved', 'failed'] } }, orderBy: { createdAt: 'desc' }, take: 30 }),
      db().mission.findMany({ where: { businessId: b.id, status: 'proposed' }, orderBy: { createdAt: 'desc' }, take: 20, include: { tasks: { select: { id: true } } } }),
      db().question.findMany({ where: { businessId: b.id, status: 'open' }, orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }], take: 30 }),
      db().outcome.findMany({ where: { businessId: b.id, status: 'pending', dueAt: { lte: new Date() } }, orderBy: { dueAt: 'asc' }, take: 30 }),
      db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true } }),
    ])
    const advice = await adviceFor(b.id, [...approvals.map(a => a.id), ...questions.map(q => q.id)])
    const reviews = await reviewsOf(approvals)
    const agentName = (slug: string) => agents.find(a => a.slug === slug)?.name ?? slug

    const items = [
      ...approvals.map(a => ({ kind: 'approval', id: a.id, title: a.title, detail: a.summary, type: a.type, agent: agentName(a.agentSlug), at: a.createdAt, advice: view(advice.get(`approval:${a.id}`)), reviews: reviews.get(a.id) ?? [], ...(a.type === 'checkpoint' ? { conversationId: (a.payload as Record<string, any>)?.conversationId ?? null } : {}) })),
      ...missions.map(m => ({ kind: 'mission', id: m.id, title: m.title, detail: m.objective, steps: m.tasks.length, conversationId: m.conversationId, at: m.createdAt, advice: null })),
      ...questions.map(q => ({ kind: 'question', id: q.id, title: q.question, detail: q.why, topic: q.topic, at: q.createdAt, advice: view(advice.get(`question:${q.id}`)) })),
      ...outcomes.map(o => ({ kind: 'outcome', id: o.id, title: o.title, detail: o.channel, type: o.kind, at: o.dueAt, advice: null })),
      ...todo.map(a => ({ kind: 'todo', id: a.id, title: a.title, detail: a.status === 'failed' ? a.result : a.summary, type: a.type, failed: a.status === 'failed', agent: agentName(a.agentSlug), at: a.decidedAt ?? a.createdAt, advice: null })),
    ].filter(item => mine(item.kind))
    // Les listes sont limitées, pas les nombres : le menu et les pages doivent dire la même chose.
    const [approval, todoCount, mission, question, outcome, adviceCount, tasks] = await Promise.all([
      db().approval.count({ where: { businessId: b.id, status: 'pending' } }),
      db().approval.count({ where: { businessId: b.id, status: { in: ['approved', 'failed'] } } }),
      db().mission.count({ where: { businessId: b.id, status: 'proposed' } }),
      db().question.count({ where: { businessId: b.id, status: 'open' } }),
      db().outcome.count({ where: { businessId: b.id, status: 'pending', dueAt: { lte: new Date() } } }),
      // Pas de conseils signalés avant l'activation du business.
      b.status === 'active' ? db().insight.count({ where: { businessId: b.id, status: 'new' } }) : 0,
      // Les tâches encore affichées sur la page du plan d'action.
      db().task.count({ where: { businessId: b.id, OR: [{ missionId: null }, { horizon: { not: '' } }], status: { notIn: ['done', 'cancelled'] } } }),
    ])
    const all = { approval, mission, question, outcome, todo: todoCount }
    const counts = Object.fromEntries(Object.entries(all).map(([kind, n]) => [kind, mine(kind) ? n : 0]))
    return { items, counts, available: { advice: adviceCount, tasks }, total: Object.values(counts).reduce((sum, n) => sum + n, 0), auto: await adviceAuto() }
  }))

  /** Demande (ou relance) l'avis de l'orchestrateur sur un élément en attente. */
  r.post('/advice', h(async ({ business, body }) => {
    const b = await business()
    const subject = String(body.subject ?? '') as Subject
    const id = String(body.id ?? '')
    if (!id) fail('advice.notWaiting')
    return view(await requestAdvice(b.id, subject, id, { force: Boolean(body.force) }))
  }))

  r.get('/advice/:subject/:id', h(async ({ business, param }) => {
    const b = await business()
    const row = await db().advice.findFirst({ where: { businessId: b.id, subject: param('subject'), subjectId: param('id') } })
    return { advice: view(row) }
  }))

  /** Préparation automatique des avis (réglage global). */
  r.put('/advice/auto', h(async ({ body }) => {
    await setAdviceAuto(Boolean(body.auto))
    return { auto: await adviceAuto() }
  }))

  /** Ce qui travaille en ce moment : exécutions d'agents et missions. */
  r.get('/activity/live', h(async ({ business }) => {
    const b = await business()
    const [runs, missions, agents] = await Promise.all([
      db().run.findMany({ where: { businessId: b.id, status: 'running' }, orderBy: { startedAt: 'asc' }, take: 20, select: { id: true, agentSlug: true, purpose: true, model: true, startedAt: true, taskId: true, missionId: true } }),
      db().mission.findMany({ where: { businessId: b.id, status: { in: ['approved', 'running'] } }, orderBy: { createdAt: 'asc' }, take: 10, include: { tasks: { orderBy: { order: 'asc' }, select: { id: true, title: true, status: true, agentSlug: true } } } }),
      db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true } }),
    ])
    const tasks = await db().task.findMany({ where: { id: { in: runs.map(r => r.taskId).filter((id): id is string => Boolean(id)) } }, select: { id: true, title: true } })
    const agentName = (slug: string) => agents.find(a => a.slug === slug)?.name ?? slug
    return {
      runs: runs.map(run => ({ id: run.id, agent: run.agentSlug, agentName: agentName(run.agentSlug), purpose: run.purpose, title: tasks.find(task => task.id === run.taskId)?.title ?? '', model: run.model, startedAt: run.startedAt, missionId: run.missionId })),
      missions: missions.map((mission) => {
        const current = mission.tasks.find(task => task.status === 'in_progress')
        return {
          id: mission.id,
          title: mission.title,
          status: mission.status,
          conversationId: mission.conversationId,
          done: mission.tasks.filter(task => task.status === 'done').length,
          total: mission.tasks.length,
          current: current ? { title: current.title, agentName: agentName(current.agentSlug) } : null,
        }
      }),
    }
  }))
}
