import { adviceFor } from '../advice'
import { scan, strategicReview } from '../advisor'
import { db } from '../db'
import { emit } from '../bus'
import { APPROVAL_TYPES, decideApproval, editApproval, isRevisable, releaseApproval } from '../governance'
import { proposeAgentRevision, proposeFromWorkflow, requestRevision } from '../orchestrator'
import { fail, t } from '../i18n'
import { checkDue, recordOutcome, skipOutcome } from '../outcomes'
import { collectResults, collectStatus, setCollectSettings } from '../collect'
import { isReviewable, reviewsOf } from '../reviews'
import { h, type Router } from './helpers'

export function registerGovernance(r: Router): void {
  // ───────────── Validations ─────────────

  r.get('/approvals', h(async ({ business, query }) => {
    const b = await business()
    const where = query.status === 'pending' ? { status: 'pending' }
      : query.status === 'todo' ? { status: { in: ['approved', 'failed'] } }
        : query.status === 'history' ? { status: { in: ['rejected', 'revised', 'executed', 'done_manually'] } }
          : {}
    const [items, counts, agents, revising] = await Promise.all([
      db().approval.findMany({ where: { businessId: b.id, ...where }, orderBy: { createdAt: 'desc' }, take: 100 }),
      db().approval.groupBy({ by: ['status'], where: { businessId: b.id }, _count: true }),
      db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true, enabled: true } }),
      db().approval.findMany({ where: { businessId: b.id, status: 'revising' }, orderBy: { createdAt: 'desc' }, select: { id: true, type: true, title: true, note: true, agentSlug: true } }),
    ])
    const enabled = new Set(agents.filter(agent => agent.enabled).map(agent => agent.slug))
    const advice = await adviceFor(b.id, items.filter(item => item.status === 'pending').map(item => item.id))
    const reviews = await reviewsOf(items)
    return {
      items: items.map(item => ({
        ...item,
        advice: advice.get(`approval:${item.id}`) ?? null,
        revisable: isRevisable(item) && enabled.has(item.agentSlug),
        /** Peut être envoyé à un client, et ce que les clients en ont dit. */
        reviewable: isReviewable(item),
        reviews: reviews.get(item.id) ?? [],
      })),
      /** Contenus dont un agent prépare une nouvelle version. */
      revising,
      counts: Object.fromEntries(counts.map(c => [c.status, c._count])),
      types: APPROVAL_TYPES,
      agents,
    }
  }))

  r.patch('/approvals/:id', h(async ({ param, body }) => editApproval(param('id'), body.content)))

  r.post('/approvals/:id/decide', h(async ({ param, body }) => {
    if (!['approve', 'reject', 'manual_done'].includes(body.action)) fail('governance.unknownAction')
    return decideApproval(param('id'), body.action, { note: body.note, payload: body.payload })
  }))

  // Correction demandée : l'agent prépare une nouvelle version, à valider à son tour.
  r.post('/approvals/:id/revise', h(async ({ param, body }) => requestRevision(param('id'), { note: body.note, content: body.content })))

  // Exécution manuelle d'une action validée (quand le hook d'exécution automatique est désactivé).
  r.post('/approvals/:id/release', h(async ({ param }) => releaseApproval(param('id'))))

  // ───────────── Résultats des actions ─────────────

  // Lecture automatique par les connecteurs : état, réglage, lecture à la demande.
  r.get('/results/collect', h(async ({ business }) => collectStatus((await business()).id)))

  r.put('/results/collect', h(async ({ business, body }) => {
    await setCollectSettings(body ?? {})
    return collectStatus((await business()).id)
  }))

  r.post('/results/collect', h(async ({ business }) => collectResults((await business()).id, { force: true, trigger: 'manual' })))

  r.get('/outcomes', h(async ({ business, query }) => {
    const b = await business()
    await checkDue()
    const status = ['pending', 'measured', 'skipped'].includes(query.status ?? '') ? query.status : undefined
    const outcomes = await db().outcome.findMany({
      where: { businessId: b.id, ...(status ? { status } : {}) },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
      take: 200,
    })
    const approvals = await db().approval.findMany({
      where: { id: { in: outcomes.map(o => o.approvalId).filter((id): id is string => Boolean(id)) } },
      select: { id: true, payload: true, decidedAt: true, result: true },
    })
    const now = Date.now()
    const items = outcomes.map((outcome) => {
      const approval = approvals.find(a => a.id === outcome.approvalId)
      const payload = (approval?.payload ?? {}) as Record<string, any>
      return { ...outcome, due: outcome.status === 'pending' && outcome.dueAt.getTime() <= now, excerpt: String(payload.content ?? '').slice(0, 400), target: payload.target ?? '', keyword: payload.keyword ?? '', link: approval?.result ?? '', publishedAt: approval?.decidedAt ?? null }
    })
    const counts = {
      due: items.filter(i => i.due).length,
      pending: items.filter(i => i.status === 'pending').length,
      measured: items.filter(i => i.status === 'measured').length,
    }
    const agents = await db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true } })
    return { items, counts, agents }
  }))

  r.post('/outcomes/:id', h(async ({ param, body }) => recordOutcome(param('id'), { metrics: body.metrics ?? {}, note: body.note })))

  r.post('/outcomes/:id/skip', h(async ({ param }) => skipOutcome(param('id'))))

  // ───────────── Business Advisor ─────────────

  r.get('/insights', h(async ({ business, query }) => {
    const b = await business()
    return db().insight.findMany({
      where: { businessId: b.id, ...(query.status ? { status: query.status } : {}) },
      orderBy: [{ status: 'asc' }, { priority: 'asc' }, { createdAt: 'desc' }],
      take: 150,
    })
  }))

  r.post('/insights/:id', h(async ({ param, body }) => {
    if (!['new', 'accepted', 'dismissed', 'done'].includes(body.status)) fail('governance.unknownStatus')
    const insight = await db().insight.update({ where: { id: param('id') }, data: { status: body.status } })
    await emit('insights.updated', {}, { businessId: insight.businessId, actor: 'user' })
    return insight
  }))

  // Applique l'action suggérée par un conseil. Les actions qui modifient le système
  // passent elles-mêmes par une validation.
  r.post('/insights/:id/apply', h(async ({ param }) => {
    const insight = await db().insight.findUniqueOrThrow({ where: { id: param('id') } })
    const action = (insight.action ?? {}) as Record<string, any>
    let result: Record<string, any> = { kind: 'none' }

    if (action.type === 'workflow') {
      const mission = await proposeFromWorkflow(insight.businessId, action.workflow, action.params ?? {})
      result = { kind: 'mission', missionId: mission.id, to: '/chat' }
    }
    else if (action.type === 'improve_agent') {
      const approval = await proposeAgentRevision(insight.businessId, action.slug)
      result = { kind: 'approval', approvalId: approval.id, to: '/approvals' }
    }
    else if (action.type === 'ask') {
      const exists = await db().question.findFirst({ where: { businessId: insight.businessId, status: 'open', question: action.question } })
      if (!exists) await db().question.create({ data: { businessId: insight.businessId, topic: action.topic ?? 'identity', question: action.question, why: insight.why, priority: insight.priority } })
      result = { kind: 'question', to: '/memory?tab=questions' }
    }
    // « chat » : ouvre l'orchestrateur avec une demande préparée, à relire avant l'envoi.
    else if (action.type === 'open' || action.type === 'chat') {
      result = { kind: 'open', to: action.to }
    }
    await db().insight.update({ where: { id: insight.id }, data: { status: 'accepted' } })
    await emit('insights.updated', {}, { businessId: insight.businessId, actor: 'user' })
    return result
  }))

  r.post('/advisor/scan', h(async ({ business }) => scan((await business()).id)))

  r.post('/advisor/review', h(async ({ business }) => {
    const result = await strategicReview((await business()).id)
    if (result.status === 'failed') throw new Error(result.error ?? t('governance.reviewFailed'))
    return { summary: result.output, created: result.effects.filter(e => e.type === 'insight').length }
  }))
}
