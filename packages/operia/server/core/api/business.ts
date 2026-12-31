import fs from 'node:fs'
import { adviceFor } from '../advice'
import { scan } from '../advisor'
import { departmentsView } from '../agents'
import { budgetOverview, budgetView, setBudget } from '../budget'
import { catalog } from '../catalog'
import { db, getSetting } from '../db'
import { fail, uiLocale } from '../i18n'
import { emit } from '../bus'
import { addSource, answerQuestion, extractKnowledge, importClaude, scanSource } from '../discovery'
import { hasRealProvider } from '../gateway'
import { MEASURE_KEYS, PERIODS, deleteValue, linkGoal, linkIndicator, recordValue, scoreboard, weeklyTrends } from '../indicators'
import { licenseSummary } from '../license'
import { completeness } from '../memory'
import { activate, configureAgents, createBusiness, proposeActivation, setStatus, suggestedAgents, suggestTemplate, type IdentityInput } from '../onboarding'
import { BRAND, businessDir, homeDir } from '../paths'
import { can, canSee, currentPerson } from '../person'
import { roleRefused } from '../roles'
import { me, people, teamActive } from '../team'
import { updateBadge } from '../updates'
import { h, type Router } from './helpers'

const IDENTITY = ['name', 'brand', 'tagline', 'activity', 'mission', 'vision', 'values', 'country', 'language', 'website'] as const

export function registerBusiness(r: Router): void {
  r.get('/state', h(async () => ({
    brand: BRAND,
    home: can('admin') ? homeDir() : '',
    /** La personne connectée et son rôle ; en solo, elle peut tout et n'a pas de nom. */
    me: me(currentPerson()),
    team: { active: teamActive(), people: people() },
    simulation: !(await hasRealProvider()),
    license: await licenseSummary(),
    locale: uiLocale(),
    // Première utilisation : la langue n'a encore jamais été choisie.
    localeChosen: Boolean(await getSetting('ui.locale', '')),
    update: can('admin') ? await updateBadge() : undefined,
    businesses: (await db().business.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, code: true, name: true, status: true, template: true, activity: true, language: true } })).filter(b => canSee(b.id)),
  })))

  r.get('/templates', h(async ({ query }) => {
    // Noms et descriptions dans la langue de l'interface (le business n'existe pas encore).
    const { templates, agents } = await catalog(uiLocale())
    return {
      suggested: query.activity ? await suggestTemplate(query.activity) : 'generic',
      templates: templates.map(t => ({ ...t, agentNames: t.agents.map(slug => agents.find(a => a.slug === slug)?.name ?? slug) })),
    }
  }))

  r.post('/businesses', h(async ({ body }) => createBusiness(body as IdentityInput)))

  r.get('/business', h(async ({ business }) => {
    const b = await business()
    return db().business.findUniqueOrThrow({ where: { id: b.id } })
  }))

  r.patch('/business', h(async ({ business, body }) => {
    const b = await business()
    const data = Object.fromEntries(IDENTITY.filter(k => typeof body[k] === 'string').map(k => [k, body[k].trim()]))
    const updated = await db().business.update({ where: { id: b.id }, data })
    await emit('business.updated', { fields: Object.keys(data) }, { businessId: b.id, actor: 'user' })
    return updated
  }))

  r.post('/business/status', h(async ({ business, body }) => setStatus((await business()).id, body.status)))


  r.delete('/business', h(async ({ business, query }) => {
    const b = await business()
    if (query.confirm !== b.code) fail('business.confirmInvalid')
    await db().business.delete({ where: { id: b.id } })
    await db().eventLog.deleteMany({ where: { businessId: b.id } })
    // La mémoire Markdown et les livrables sont archivés, jamais effacés.
    const dir = businessDir(b.code)
    if (fs.existsSync(dir)) fs.renameSync(dir, `${dir}.archive-${Date.now()}`)
  }))

  // ───────────── Tableau de bord ─────────────

  r.get('/dashboard', h(async ({ business }) => {
    const b = await business()
    const week = new Date(Date.now() - 7 * 86_400_000)
    const [full, state, { goals, indicators }, insights, pendingApprovals, tasks, missions, runs, questions, events, trends, budget] = await Promise.all([
      db().business.findUniqueOrThrow({ where: { id: b.id } }),
      completeness(b.id),
      scoreboard(b.id),
      db().insight.findMany({ where: { businessId: b.id, status: 'new', priority: { lte: 2 } }, orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }], take: 3 }),
      db().approval.findMany({ where: { businessId: b.id, status: 'pending' }, orderBy: { createdAt: 'desc' }, take: 5 }),
      // Plan de travail : les tâches du roadmap, y compris celles qu'un agent exécute ou a terminées.
      db().task.findMany({
        where: { businessId: b.id, status: { not: 'cancelled' }, OR: [{ missionId: null }, { horizon: { not: '' } }] },
        orderBy: [{ priority: 'asc' }, { order: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, title: true, status: true, horizon: true, priority: true, agentSlug: true, missionId: true, dueDate: true, completedAt: true },
      }),
      db().mission.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'desc' }, take: 5, include: { tasks: { select: { status: true } } } }),
      db().run.findMany({ where: { businessId: b.id, startedAt: { gt: week } }, select: { cost: true, inputTokens: true, outputTokens: true, status: true } }),
      db().question.count({ where: { businessId: b.id, status: 'open' } }),
      db().eventLog.findMany({ where: { businessId: b.id, type: { in: ['mission.completed', 'mission.started', 'approval.requested', 'approval.approved', 'approval.completed', 'task.completed', 'business.activated', 'knowledge.extracted', 'agent.updated', 'outcome.recorded', 'prospect.stage', 'goal.achieved'] } }, orderBy: { createdAt: 'desc' }, take: 8 }),
      weeklyTrends(b.id),
      budgetView(b.id),
    ])
    const counts = await Promise.all([
      db().approval.count({ where: { businessId: b.id, status: 'pending' } }),
      db().task.count({ where: { businessId: b.id, status: { in: ['todo', 'in_progress'] }, OR: [{ missionId: null }, { horizon: { not: '' } }] } }),
      db().agent.count({ where: { businessId: b.id, enabled: true } }),
      db().insight.count({ where: { businessId: b.id, status: 'new' } }),
    ])
    const agents = await db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true } })

    const rank: Record<string, number> = { now: 0, next: 1, later: 2 }
    const open = tasks
      .filter(t => t.status !== 'done')
      .sort((a, b) => (rank[a.horizon || 'next'] ?? 1) - (rank[b.horizon || 'next'] ?? 1)
        || (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity)
        || a.priority - b.priority)
    const done = tasks
      .filter(t => t.status === 'done')
      .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0))
    const plan = { open: open.slice(0, 12), done: done.slice(0, 4), openCount: open.length, doneCount: done.length }

    return {
      business: full,
      completeness: state,
      goals,
      indicators,
      measures: MEASURE_KEYS,
      insights,
      approvals: pendingApprovals,
      plan,
      agents,
      missions,
      events,
      trends,
      budget,
      counts: { approvals: counts[0], tasks: counts[1], agents: counts[2], insights: counts[3], questions },
      week: {
        runs: runs.length,
        failed: runs.filter(r => r.status === 'failed').length,
        cost: runs.reduce((sum, r) => sum + r.cost, 0),
        tokens: runs.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0),
      },
    }
  }))

  // ───────────── Budget du mois ─────────────

  r.get('/budget', h(async ({ business }) => budgetView((await business()).id)))

  r.put('/budget', h(async ({ business, body }) => setBudget((await business()).id, body ?? {})))

  /** Business actifs accessibles : dépense et plafond du mois. */
  r.get('/budgets', h(() => budgetOverview()))

  // ───────────── Objectifs et indicateurs ─────────────

  r.get('/scoreboard', h(async ({ business }) => ({ ...(await scoreboard((await business()).id)), measures: MEASURE_KEYS, periods: Object.keys(PERIODS) })))

  r.put('/goals/:id/link', h(async ({ business, param, body }) => linkGoal((await business()).id, param('id'), body)))

  r.put('/indicators/:id/link', h(async ({ business, param, body }) => linkIndicator((await business()).id, param('id'), body)))

  r.post('/indicators/:id/values', h(async ({ business, param, body }) => recordValue((await business()).id, param('id'), { value: body.value, at: body.at, note: body.note, source: 'manual' })))

  r.delete('/indicators/values/:id', h(async ({ business, param }) => {
    await deleteValue((await business()).id, param('id'))
    return { ok: true }
  }))

  // ───────────── Parcours d'initialisation ─────────────

  r.get('/sources', h(async ({ business }) => {
    const sources = await db().source.findMany({ where: { businessId: (await business()).id }, orderBy: { createdAt: 'asc' } })
    return sources.map(({ content, ...s }) => ({ ...s, size: content.length, excerpt: content.slice(0, 400) }))
  }))

  r.post('/sources', h(async ({ business, body }) => {
    // Un dossier se lit sur l'ordinateur où Operia est installé, avec tout ce qu'il contient ;
    // une page du réseau interne aussi, vue de ce poste.
    if (!can('admin') && !['website', 'note', 'github'].includes(body.type)) throw roleRefused('admin')
    const source = await addSource((await business()).id, body.type, body.uri ?? '', body.content ?? '')
    const { content, ...scanned } = await scanSource(source.id)
    return { ...scanned, size: content.length, excerpt: content.slice(0, 400) }
  }))

  r.post('/sources/:id/scan', h(async ({ param }) => {
    const { content, ...scanned } = await scanSource(param('id'))
    return { ...scanned, size: content.length, excerpt: content.slice(0, 400) }
  }))

  r.delete('/sources/:id', h(async ({ param }) => {
    const source = await db().source.delete({ where: { id: param('id') } })
    await emit('source.deleted', { id: source.id }, { businessId: source.businessId, actor: 'user' })
  }))

  r.post('/sources/:id/import-claude', h(async ({ param, body }) => importClaude(param('id'), { agents: body.agents ?? [], skills: body.skills ?? [] })))

  r.post('/discovery/extract', h(async ({ business }) => extractKnowledge((await business()).id)))

  r.get('/questions', h(async ({ business, query }) => {
    const b = await business()
    const questions = await db().question.findMany({
      where: { businessId: b.id, ...(query.status ? { status: query.status } : {}) },
      orderBy: [{ status: 'asc' }, { priority: 'asc' }, { createdAt: 'asc' }],
    })
    // Avis préparé par l'orchestrateur pour les questions encore ouvertes.
    const advice = await adviceFor(b.id, questions.filter(q => q.status === 'open').map(q => q.id))
    return questions.map(q => ({ ...q, advice: advice.get(`question:${q.id}`) ?? null }))
  }))

  r.post('/questions/:id/answer', h(async ({ param, body }) => answerQuestion(param('id'), String(body.answer ?? ''))))

  r.get('/onboarding/config', h(async ({ business }) => {
    const b = await business()
    const { agents, templates } = await catalog(b.language)
    const [installed, suggested] = await Promise.all([db().agent.findMany({ where: { businessId: b.id } }), suggestedAgents(b.id)])
    const full = await db().business.findUniqueOrThrow({ where: { id: b.id } })
    return {
      departments: departmentsView(),
      template: templates.find(t => t.id === full.template) ?? null,
      agents: agents.filter(a => a.slug !== 'orchestrator').map(a => ({
        slug: a.slug, name: a.name, department: a.department, mission: a.mission, modelTier: a.modelTier, skills: a.skills,
        enabled: installed.find(i => i.slug === a.slug)?.enabled ?? suggested.includes(a.slug),
        // Utile d'après les clients visés et les objectifs : l'interface le signale.
        suggested: suggested.includes(a.slug),
      })),
    }
  }))

  r.post('/onboarding/configure', h(async ({ business, body }) => {
    const b = await business()
    await configureAgents(b.id, body.agents ?? [])
    return setStatus(b.id, 'configuration')
  }))

  r.post('/onboarding/propose', h(async ({ business }) => proposeActivation((await business()).id)))

  r.post('/onboarding/activate', h(async ({ business, body }) => {
    const b = await business()
    const result = await activate(b.id, { goals: body.goals ?? [], roadmap: body.roadmap ?? [] })
    await scan(b.id)
    return result
  }))
}
