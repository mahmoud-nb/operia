import { budgetView } from './budget'
import { db } from './db'
import { hasRealProvider } from './gateway'
import { scoreboard } from './indicators'
import { completeness } from './memory'
import { can, type Role } from './person'
import { stageOf } from './pipeline'
import { awaitsClient, reviewsOf } from './reviews'
import { worldView } from './simulation/world'

// Guide : à tout moment, la prochaine action utile, avec le lien qui y mène. Calculé
// d'après l'état réel du business (aucun modèle) : le tableau de bord ne dit jamais
// « tout est à jour » quand il reste un pas évident à faire.

export interface GuideStep {
  id: string
  params: Record<string, string | number>
  /** Page à ouvrir. */
  to?: string
  /** Action directe : lancer une tâche, demander une mission, faire avancer le temps. */
  action?: { kind: 'task' | 'ask' | 'advance', id?: string, days?: number }
}

/** Rôle qu'il faut pour faire une étape ; « contributeur » pour toutes les autres. */
const NEEDS: Record<string, Role> = {
  onboarding: 'manager', budget: 'manager', deal: 'manager', approval: 'manager', approvals: 'manager', publish: 'manager', publishAll: 'manager', model: 'admin',
}
/** En équipe, une étape n'est proposée qu'à qui peut la faire. */
const mine = (steps: GuideStep[]) => steps.filter(step => can(NEEDS[step.id] ?? 'contributor'))

export async function guide(businessId: string): Promise<{ next: GuideStep[], checklist: { id: string, done: boolean, to: string }[] }> {
  const client = db()
  const [business, state, board, approvals, todo, proposed, running, outcomes, missions, tasks, questions, entities, world, real, budget] = await Promise.all([
    client.business.findUniqueOrThrow({ where: { id: businessId } }),
    completeness(businessId),
    scoreboard(businessId),
    client.approval.findMany({ where: { businessId, status: 'pending' }, orderBy: { createdAt: 'desc' }, select: { id: true, title: true, type: true, payload: true } }),
    client.approval.findMany({ where: { businessId, status: { in: ['approved', 'failed'] } }, orderBy: { createdAt: 'desc' }, select: { id: true, title: true, payload: true } }),
    client.mission.findMany({ where: { businessId, status: 'proposed' }, orderBy: { createdAt: 'desc' }, select: { id: true, title: true, conversationId: true } }),
    client.mission.count({ where: { businessId, status: { in: ['approved', 'running'] } } }),
    client.outcome.findMany({ where: { businessId }, select: { status: true, dueAt: true } }),
    client.mission.count({ where: { businessId, status: 'done' } }),
    client.task.findMany({ where: { businessId, status: 'todo', missionId: null }, orderBy: [{ priority: 'asc' }, { order: 'asc' }], select: { id: true, title: true, agentSlug: true, horizon: true, dueDate: true } }),
    client.question.findMany({ where: { businessId, status: 'open' }, orderBy: { priority: 'asc' }, select: { id: true, question: true } }),
    client.entity.findMany({ where: { businessId, status: { not: 'archived' }, OR: [{ type: 'prospect' }, { stage: { not: '' } }] }, select: { id: true, name: true, stage: true, stageAt: true, data: true } }),
    worldView(businessId),
    hasRealProvider(),
    budgetView(businessId),
  ])

  if (business.status !== 'active') {
    return { next: mine([{ id: 'onboarding', params: { name: business.name }, to: '/onboarding' }]), checklist: [] }
  }

  const next: GuideStep[] = []
  // Plafond atteint : plus aucun agent ne travaille, le reste passe après.
  if (budget.blocked) next.push({ id: 'budget', params: { n: budget.paused.length }, to: '/journal?tab=costs' })
  const deals = approvals.filter(a => (a.payload as any)?.execution?.kind === 'simulated_deal')
  // Un contenu parti chez un client attend sa réponse ; dès qu'elle arrive, il passe en premier.
  const reviews = await reviewsOf(approvals)
  const contents = approvals.filter(a => !deals.includes(a) && !awaitsClient(reviews.get(a.id)))
    .sort((a, b) => Number(reviews.has(b.id)) - Number(reviews.has(a.id)))
  if (deals[0]) next.push({ id: 'deal', params: { title: deals[0].title }, to: `/approvals?open=${deals[0].id}` })
  if (contents[0]) next.push({ id: contents.length > 1 ? 'approvals' : 'approval', params: { n: contents.length, title: contents[0].title }, to: `/approvals?open=${contents[0].id}` })
  if (proposed[0]) next.push({ id: 'mission', params: { title: proposed[0].title }, to: `/chat${proposed[0].conversationId ? `?c=${proposed[0].conversationId}` : ''}` })
  if (todo.length > 1) next.push({ id: 'publishAll', params: { n: todo.length }, to: '/approvals?tab=todo' })
  else if (todo[0]) next.push({ id: 'publish', params: { title: todo[0].title }, to: `/approvals?tab=todo&open=${todo[0].id}` })
  const due = outcomes.filter(o => o.status === 'pending' && o.dueAt.getTime() <= Date.now())
  if (due.length) next.push({ id: 'results', params: { n: due.length }, to: '/approvals?tab=results' })

  const waiting = outcomes.filter(o => o.status === 'pending' && o.dueAt.getTime() > Date.now())
  const advanceTime: GuideStep = { id: 'time', params: { n: waiting.length }, action: { kind: 'advance', days: 7 } }
  // En simulation, publier puis attendre ne mène à rien : le temps avance sur demande.
  if (world.enabled && waiting.length && !running) next.push(advanceTime)

  const stages = entities.map(e => ({ ...e, stage: stageOf(e), score: Number((e.data as any)?.score ?? 0) }))
  // Un prospect dont la commande attend une décision figure déjà en tête.
  const ordering = new Set(deals.map(a => (a.payload as any).execution.entityId))
  const talking = stages.filter(e => e.stage === 'discussion' && !ordering.has(e.id)).sort((a, b) => (a.stageAt?.getTime() ?? 0) - (b.stageAt?.getTime() ?? 0))
  // Un prospect dont l'email est déjà rédigé n'est pas à contacter une seconde fois.
  const addressed = new Set([...approvals, ...todo].map(a => (a.payload as any)?.target).filter(Boolean))
  const hot = stages.filter(e => e.stage === 'new' && !addressed.has(e.name)).sort((a, b) => b.score - a.score)
  if (!missions && !running && !proposed.length) {
    next.push({ id: 'firstMission', params: {}, action: { kind: 'ask' } })
  }
  // Quelqu'un attend une réponse : cela passe avant le plan de travail.
  if (talking[0]) next.push({ id: 'talking', params: { name: talking[0].name }, to: `/pipeline?prospect=${talking[0].id}` })
  // Marché simulé : un prospect intéressé ne se décide que si le temps passe.
  if (world.enabled && !waiting.length && !running && !deals.length && talking.some(e => (e.data as any)?.simulated)) next.push({ id: 'decision', params: {}, action: { kind: 'advance', days: 7 } })
  const task = tasks.find(t => t.agentSlug && t.horizon !== 'later')
  if (task && !running) next.push({ id: 'task', params: { title: task.title }, to: `/tasks?task=${task.id}`, action: { kind: 'task', id: task.id } })
  if (hot[0]) next.push({ id: 'contact', params: { name: hot[0].name, score: hot[0].score }, to: `/pipeline?prospect=${hot[0].id}` })
  const own = tasks.find(t => !t.agentSlug && t.horizon === 'now')
  if (own) next.push({ id: 'ownTask', params: { title: own.title }, to: `/tasks?task=${own.id}` })
  if (questions[0]) next.push({ id: 'question', params: { question: questions[0].question, n: questions.length }, to: `/memory?tab=questions&q=${questions[0].id}` })
  const late = board.goals.find(g => ['behind', 'late'].includes(g.status))
  if (late) next.push({ id: 'goal', params: { name: late.name }, to: `/?goals=${late.id}` })
  if (board.goals.some(g => g.status === 'unmeasured')) next.push({ id: 'measure', params: {}, to: '/?goals=1' })
  if (!real && missions >= 2) next.push({ id: 'model', params: {}, to: '/settings?tab=models' })
  if (!mine(next).length) next.push(world.enabled ? advanceTime : { id: 'newMission', params: {}, action: { kind: 'ask' } })

  const published = outcomes.length > 0
  const measured = outcomes.some(o => o.status === 'measured')
  return {
    next: mine(next).slice(0, 5),
    checklist: !can('contributor') ? [] : [
      { id: 'memory', done: state.score >= 70, to: '/memory' },
      { id: 'mission', done: missions > 0, to: '/chat' },
      { id: 'approve', done: published, to: '/approvals' },
      { id: 'measure', done: measured, to: '/approvals?tab=results' },
      { id: 'customer', done: stages.some(e => e.stage === 'customer'), to: '/pipeline' },
    ],
  }
}

