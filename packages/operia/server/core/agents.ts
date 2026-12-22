import { catalog } from './catalog'
import { db } from './db'
import { emit } from './bus'
import { resolveModel, type Tier } from './gateway'
import { registerExecutor } from './governance'
import { fail, t } from './i18n'

// Agent Registry : installation depuis le catalogue, modifications versionnées,
// retour arrière, statistiques et recommandations de modèle.

export const DEPARTMENTS = ['orchestrator', 'sales', 'marketing', 'product', 'productivity', 'it', 'finance']

/** Départements et leur libellé dans la langue de l'interface. */
export function departmentsView(): Record<string, { label: string }> {
  return Object.fromEntries(DEPARTMENTS.map(id => [id, { label: t(`departments.${id}`) }]))
}
const EDITABLE = ['name', 'role', 'mission', 'instructions', 'modelTier', 'model', 'skills', 'tools', 'connectors', 'permission', 'criteria', 'enabled'] as const

/** Installe (ou complète) les agents et skills du catalogue pour un business. */
export async function installCatalog(businessId: string, agentSlugs: string[], extraSkills: string[] = []): Promise<void> {
  // Les agents et skills sont installés dans la langue de travail du business.
  const business = await db().business.findUnique({ where: { id: businessId }, select: { language: true } })
  const { agents, skills } = await catalog(business?.language)
  const wanted = agents.filter(a => a.slug === 'orchestrator' || agentSlugs.includes(a.slug))
  const skillSlugs = new Set([...wanted.flatMap(a => a.skills), ...extraSkills])

  for (const skill of skills.filter(s => skillSlugs.has(s.slug))) {
    await db().skill.upsert({
      where: { businessId_slug: { businessId, slug: skill.slug } },
      create: { businessId, slug: skill.slug, name: skill.name, description: skill.description, category: skill.category, content: skill.content, tools: skill.tools as never },
      update: {},
    })
  }
  for (const agent of wanted) {
    await db().agent.upsert({
      where: { businessId_slug: { businessId, slug: agent.slug } },
      create: {
        businessId,
        slug: agent.slug,
        name: agent.name,
        department: agent.department,
        role: agent.role,
        mission: agent.mission,
        instructions: agent.instructions,
        modelTier: agent.modelTier,
        skills: agent.skills as never,
        tools: agent.tools as never,
        permission: agent.permission,
        criteria: agent.criteria as never,
      },
      update: {},
    })
  }
}

export async function updateAgent(businessId: string, slug: string, patch: Record<string, any>, reason = t('agents.manualEdit')) {
  const agent = await db().agent.findUniqueOrThrow({ where: { businessId_slug: { businessId, slug } } })
  const data: Record<string, any> = {}
  for (const key of EDITABLE) if (patch[key] !== undefined) data[key] = patch[key]
  if (!Object.keys(data).length) return agent

  // Activer / désactiver n'est pas un changement de comportement : pas de nouvelle version.
  const behavioural = Object.keys(data).some(k => k !== 'enabled')
  if (behavioural) {
    const { id: _id, businessId: _b, createdAt: _c, updatedAt: _u, ...snapshot } = agent
    await db().agentVersion.create({ data: { agentId: agent.id, version: agent.version, snapshot: snapshot as never, reason } })
    data.version = agent.version + 1
  }
  const updated = await db().agent.update({ where: { id: agent.id }, data })
  await emit('agent.updated', { slug, version: updated.version, reason }, { businessId, actor: 'user' })
  return updated
}

export async function rollbackAgent(businessId: string, slug: string, version: number) {
  const agent = await db().agent.findUniqueOrThrow({ where: { businessId_slug: { businessId, slug } } })
  const target = await db().agentVersion.findFirst({ where: { agentId: agent.id, version } })
  if (!target) fail('agents.versionNotFound', { version })
  const snapshot = target.snapshot as Record<string, any>
  const patch: Record<string, any> = {}
  for (const key of EDITABLE) if (snapshot[key] !== undefined && key !== 'enabled') patch[key] = snapshot[key]
  return updateAgent(businessId, slug, patch, t('agents.rollback', { version }))
}

export async function createAgent(businessId: string, input: Record<string, any>, origin = 'custom') {
  const slug = String(input.slug || input.name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (!slug) fail('agents.nameRequired')
  const agent = await db().agent.create({
    data: {
      businessId,
      slug,
      name: input.name ?? slug,
      department: input.department ?? 'productivity',
      role: input.role ?? '',
      mission: input.mission ?? '',
      instructions: input.instructions ?? '',
      modelTier: input.modelTier ?? 'balanced',
      skills: (input.skills ?? []) as never,
      tools: (input.tools ?? ['memory_search', 'memory_read']) as never,
      permission: input.permission ?? 'prepare',
      criteria: (input.criteria ?? []) as never,
      enabled: input.enabled ?? true,
      origin,
    },
  })
  await emit('agent.created', { slug, name: agent.name }, { businessId, actor: 'user' })
  return agent
}

/** Statistiques d'exécution et d'évaluation par agent. */
export async function agentStats(businessId: string) {
  const runs = await db().run.findMany({
    where: { businessId },
    select: { agentSlug: true, status: true, cost: true, durationMs: true, inputTokens: true, outputTokens: true, rating: true, autoScore: true, startedAt: true },
  })
  const stats: Record<string, { runs: number, failed: number, cost: number, tokens: number, avgMs: number, rating: number | null, autoScore: number | null, lastRun: Date | null }> = {}
  for (const run of runs) {
    const s = (stats[run.agentSlug] ??= { runs: 0, failed: 0, cost: 0, tokens: 0, avgMs: 0, rating: null, autoScore: null, lastRun: null })
    s.runs++
    if (run.status === 'failed') s.failed++
    s.cost += run.cost
    s.tokens += run.inputTokens + run.outputTokens
    s.avgMs += run.durationMs
    if (!s.lastRun || run.startedAt > s.lastRun) s.lastRun = run.startedAt
  }
  for (const [slug, s] of Object.entries(stats)) {
    s.avgMs = s.runs ? Math.round(s.avgMs / s.runs) : 0
    const own = runs.filter(r => r.agentSlug === slug)
    const rated = own.filter(r => r.rating != null)
    const scored = own.filter(r => r.autoScore != null)
    s.rating = rated.length ? rated.reduce((sum, r) => sum + r.rating!, 0) / rated.length : null
    s.autoScore = scored.length ? scored.reduce((sum, r) => sum + r.autoScore!, 0) / scored.length : null
  }
  return stats
}

/** Modèle effectivement utilisé par chaque agent, et pourquoi. */
export async function modelRecommendations(businessId: string) {
  const agents = await db().agent.findMany({ where: { businessId } })
  const out: Record<string, { provider: string, model: string, label: string, tier: Tier, tierLabel: string, reason: string }> = {}
  const tierLabel = (tier: Tier) => t(`tiers.${tier}`)
  // Le choix ne dépend que du niveau et du modèle imposé : il est calculé une fois pour tous les agents concernés.
  const choices = new Map<string, ReturnType<typeof resolveModel>>()
  for (const agent of agents) {
    const tier = agent.modelTier as Tier
    const key = `${tier}|${agent.model}`
    if (!choices.has(key)) choices.set(key, resolveModel(tier, agent.model))
    try {
      const resolved = await choices.get(key)!
      out[agent.slug] = {
        provider: resolved.provider.id,
        model: resolved.model,
        label: resolved.info?.label ?? resolved.model,
        tier,
        tierLabel: tierLabel(tier),
        reason: resolved.reason,
      }
    }
    catch (error: any) {
      out[agent.slug] = { provider: '', model: '', label: t('agents.unavailable'), tier, tierLabel: tierLabel(tier), reason: error?.message ?? '' }
    }
  }
  return out
}

/** Évolutions du système validées par l'utilisateur (voir governance.releaseApproval). */
export function registerSystemExecutors(): void {
  registerExecutor('agent_revision', async ({ businessId, payload }) => {
    const { agentSlug, instructions, reason } = payload.execution
    const updated = await updateAgent(businessId, agentSlug, { instructions }, reason || t('agents.revisionReason'))
    return t('agents.revised', { version: updated.version })
  })
  registerExecutor('agent_create', async ({ businessId, payload }) => {
    const agent = await createAgent(businessId, payload.execution.agent, 'custom')
    return t('agents.created', { name: agent.name })
  })
  registerExecutor('skill_create', async ({ businessId, payload }) => {
    const input = payload.execution.skill
    const slug = String(input.slug || input.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    await db().skill.upsert({
      where: { businessId_slug: { businessId, slug } },
      create: { businessId, slug, name: input.name ?? slug, description: input.description ?? '', category: input.category ?? 'custom', content: input.content ?? '', origin: 'custom' },
      update: { content: input.content ?? '', description: input.description ?? '' },
    })
    if (input.agent) {
      const agent = await db().agent.findUnique({ where: { businessId_slug: { businessId, slug: input.agent } } })
      if (agent) {
        const skills = new Set([...(agent.skills as unknown as string[]), slug])
        await updateAgent(businessId, agent.slug, { skills: [...skills] }, t('agents.skillAdded', { slug }))
      }
    }
    return t('agents.skillCreated', { slug })
  })
}
