import { DEPARTMENTS, agentStats, createAgent, modelRecommendations, rollbackAgent, updateAgent } from '../agents'
import { catalog } from '../catalog'
import { db } from '../db'
import { emit } from '../bus'
import { TIER_LABELS } from '../gateway'
import { LEVEL_LABELS } from '../governance'
import { HOOK_ACTIONS, HOOK_EVENTS } from '../hooks'
import { proposeAgentRevision } from '../orchestrator'
import { toolCatalog } from '../tools'
import { h, type Router } from './helpers'

export function registerAgents(r: Router): void {
  r.get('/agents', h(async ({ business }) => {
    const b = await business()
    const [agents, skills, stats, models, connectors] = await Promise.all([
      db().agent.findMany({ where: { businessId: b.id }, orderBy: [{ department: 'asc' }, { name: 'asc' }] }),
      db().skill.findMany({ where: { businessId: b.id }, orderBy: { name: 'asc' }, select: { slug: true, name: true, description: true, category: true, enabled: true, origin: true, version: true } }),
      agentStats(b.id),
      modelRecommendations(b.id),
      db().connector.findMany({ where: { kind: 'mcp', enabled: true }, select: { slug: true, name: true, category: true, tools: true } }),
    ])
    const { agents: available } = await catalog()
    return {
      agents,
      skills,
      stats,
      models,
      connectors,
      departments: DEPARTMENTS,
      tiers: TIER_LABELS,
      levels: LEVEL_LABELS,
      tools: toolCatalog(),
      // Agents du catalogue non encore installés pour ce business.
      available: available.filter(a => !agents.some(i => i.slug === a.slug)).map(a => ({ slug: a.slug, name: a.name, department: a.department, mission: a.mission })),
    }
  }))

  r.get('/agents/:slug', h(async ({ business, param }) => {
    const b = await business()
    const agent = await db().agent.findUniqueOrThrow({ where: { businessId_slug: { businessId: b.id, slug: param('slug') } } })
    const [versions, runs, tasks, stats, models] = await Promise.all([
      db().agentVersion.findMany({ where: { agentId: agent.id }, orderBy: { version: 'desc' }, take: 20 }),
      db().run.findMany({
        where: { businessId: b.id, agentSlug: agent.slug },
        orderBy: { startedAt: 'desc' },
        take: 25,
        select: { id: true, purpose: true, skillSlug: true, status: true, model: true, provider: true, cost: true, inputTokens: true, outputTokens: true, durationMs: true, rating: true, autoScore: true, feedback: true, rationale: true, input: true, error: true, startedAt: true },
      }),
      db().task.findMany({ where: { businessId: b.id, agentSlug: agent.slug }, orderBy: { updatedAt: 'desc' }, take: 20, select: { id: true, title: true, status: true, missionId: true, updatedAt: true, horizon: true } }),
      agentStats(b.id),
      modelRecommendations(b.id),
    ])
    return { agent, versions, runs, tasks, stats: stats[agent.slug] ?? null, model: models[agent.slug] ?? null }
  }))

  r.post('/agents', h(async ({ business, body }) => {
    const b = await business()
    // Installation d'un agent du catalogue, ou création d'un agent sur mesure.
    if (body.fromCatalog) {
      const { agents, skills } = await catalog()
      const def = agents.find(a => a.slug === body.fromCatalog)
      if (!def) throw new Error('Agent inconnu dans le catalogue.')
      for (const skill of skills.filter(s => def.skills.includes(s.slug))) {
        await db().skill.upsert({
          where: { businessId_slug: { businessId: b.id, slug: skill.slug } },
          create: { businessId: b.id, slug: skill.slug, name: skill.name, description: skill.description, category: skill.category, content: skill.content, tools: skill.tools as never },
          update: {},
        })
      }
      return createAgent(b.id, { ...def, slug: def.slug }, 'builtin')
    }
    return createAgent(b.id, body)
  }))

  r.patch('/agents/:slug', h(async ({ business, param, body }) => updateAgent((await business()).id, param('slug'), body, body.reason || 'Modification manuelle')))

  r.post('/agents/:slug/rollback', h(async ({ business, param, body }) => rollbackAgent((await business()).id, param('slug'), Number(body.version))))

  r.post('/agents/:slug/improve', h(async ({ business, param }) => proposeAgentRevision((await business()).id, param('slug'))))

  r.delete('/agents/:slug', h(async ({ business, param }) => {
    const b = await business()
    if (param('slug') === 'orchestrator') throw new Error("L'orchestrateur ne peut pas être supprimé.")
    await db().agent.delete({ where: { businessId_slug: { businessId: b.id, slug: param('slug') } } })
    await emit('agent.deleted', { slug: param('slug') }, { businessId: b.id, actor: 'user' })
  }))

  // ───────────── Skills ─────────────

  r.get('/skills/:slug', h(async ({ business, param }) => {
    const b = await business()
    const skill = await db().skill.findUniqueOrThrow({ where: { businessId_slug: { businessId: b.id, slug: param('slug') } } })
    const agents = await db().agent.findMany({ where: { businessId: b.id }, select: { slug: true, name: true, skills: true } })
    const uses = await db().run.count({ where: { businessId: b.id, skillSlug: skill.slug } })
    return { skill, usedBy: agents.filter(a => (a.skills as unknown as string[]).includes(skill.slug)).map(a => ({ slug: a.slug, name: a.name })), uses }
  }))

  r.post('/skills', h(async ({ business, body }) => {
    const b = await business()
    const slug = String(body.slug || body.name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (!slug) throw new Error('Un skill exige un nom.')
    return db().skill.create({ data: { businessId: b.id, slug, name: body.name || slug, description: body.description ?? '', category: body.category ?? 'custom', content: body.content ?? '', origin: 'custom' } })
  }))

  r.put('/skills/:slug', h(async ({ business, param, body }) => {
    const b = await business()
    const skill = await db().skill.findUniqueOrThrow({ where: { businessId_slug: { businessId: b.id, slug: param('slug') } } })
    const changed = typeof body.content === 'string' && body.content !== skill.content
    return db().skill.update({
      where: { id: skill.id },
      data: {
        ...(typeof body.name === 'string' ? { name: body.name } : {}),
        ...(typeof body.description === 'string' ? { description: body.description } : {}),
        ...(typeof body.content === 'string' ? { content: body.content } : {}),
        ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
        ...(changed ? { version: skill.version + 1 } : {}),
      },
    })
  }))

  // ───────────── Architecture du business ─────────────

  r.get('/architecture', h(async ({ business }) => {
    const b = await business()
    const [agents, skills, hooks, connectors, models] = await Promise.all([
      db().agent.findMany({ where: { businessId: b.id }, orderBy: { name: 'asc' } }),
      db().skill.findMany({ where: { businessId: b.id }, select: { slug: true, name: true, description: true, enabled: true, category: true } }),
      db().hook.findMany({ where: { businessId: b.id }, orderBy: { name: 'asc' } }),
      db().connector.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }], select: { slug: true, name: true, category: true, kind: true, enabled: true, status: true } }),
      modelRecommendations(b.id),
    ])
    return { business: b, departments: DEPARTMENTS, agents, skills, hooks, connectors, models, hookEvents: HOOK_EVENTS, hookActions: Object.fromEntries(Object.entries(HOOK_ACTIONS).map(([k, v]) => [k, { label: v.label, description: v.description }])) }
  }))
}
