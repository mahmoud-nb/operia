import { z } from 'zod'
import { installCatalog } from './agents'
import { catalog } from './catalog'
import { db } from './db'
import { emit } from './bus'
import { authorOf } from './person'
import { LOCALES, fail, t, tl } from './i18n'
import { MEASURE_KEYS, suggestLink, type MeasureKey } from './indicators'
import { requireBusinessSlot } from './license'
import { initMemory, saveEntity } from './memory'
import { runAgent } from './runtime'
import { seeksBusinesses, sellsToBusinesses } from './simulation/profile'
import type { ToolImpl } from './tools'

// Parcours d'initialisation d'un business :
// identité → découverte → extraction → questions ciblées → validation →
// configuration des agents → activation (objectifs, roadmap, premières tâches).

const tool = <T extends z.ZodType>(def: ToolImpl<T>) => def as unknown as ToolImpl

export interface IdentityInput {
  name: string
  code?: string
  brand?: string
  tagline?: string
  activity?: string
  mission?: string
  vision?: string
  values?: string
  country?: string
  language?: string
  website?: string
  template?: string
}

/** Trouver des organisations, les qualifier, préparer la prise de contact. */
const PROSPECTING_AGENTS = ['lead-researcher', 'account-analyst', 'prospecting-agent']

function slug(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
}

/** Propose un template d'après la description de l'activité (mots-clés de toutes les langues, sans LLM). */
export async function suggestTemplate(activity: string): Promise<string> {
  const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const text = normalize(activity)
  const keywords = new Map<string, Set<string>>()
  for (const locale of LOCALES) {
    for (const template of (await catalog(locale)).templates) {
      const set = keywords.get(template.id) ?? new Set<string>()
      for (const keyword of template.keywords) set.add(normalize(keyword))
      keywords.set(template.id, set)
    }
  }
  let best = { id: 'generic', score: 0 }
  for (const [id, set] of keywords) {
    const score = [...set].filter(k => k && text.includes(k)).length
    if (score > best.score) best = { id, score }
  }
  return best.id
}

export async function installHooks(businessId: string): Promise<void> {
  const business = await db().business.findUnique({ where: { id: businessId }, select: { language: true } })
  const { hooks } = await catalog(business?.language)
  for (const hook of hooks) {
    await db().hook.upsert({
      where: { businessId_slug: { businessId, slug: hook.slug } },
      create: { businessId, slug: hook.slug, name: hook.name, description: hook.description, event: hook.event, action: hook.action, params: hook.params as never, enabled: hook.enabled },
      update: {},
    })
  }
}

export async function createBusiness(input: IdentityInput) {
  const name = input.name?.trim()
  if (!name) fail('onboarding.nameRequired')
  await requireBusinessSlot()
  const language = input.language?.trim() || 'en'
  const { templates } = await catalog(language)

  let code = slug(input.code || name) || 'business'
  for (let n = 2; await db().business.findUnique({ where: { code } }); n++) code = `${slug(input.code || name)}-${n}`

  const templateId = input.template && templates.some(t => t.id === input.template) ? input.template : await suggestTemplate(input.activity ?? '')
  const template = templates.find(t => t.id === templateId) ?? templates.find(t => t.id === 'generic')

  const business = await db().business.create({
    data: {
      code,
      name,
      brand: input.brand?.trim() || name,
      tagline: input.tagline?.trim() ?? '',
      activity: input.activity?.trim() ?? '',
      mission: input.mission?.trim() ?? '',
      vision: input.vision?.trim() ?? '',
      values: input.values?.trim() ?? '',
      country: input.country?.trim() ?? '',
      language,
      website: input.website?.trim() ?? '',
      template: template?.id ?? 'generic',
      status: 'discovery',
    },
  })

  initMemory(business)
  // Une activité qui vend à des entreprises a besoin d'agents de prospection, même avec un modèle « commerce local ».
  const prospecting = sellsToBusinesses(business.activity) || seeksBusinesses(business.activity, business.mission) ? PROSPECTING_AGENTS : []
  await installCatalog(business.id, [...new Set([...(template?.agents ?? []), ...prospecting])], template?.extraSkills ?? [])
  await installHooks(business.id)
  for (const kpi of template?.kpis ?? []) {
    await db().entity.create({ data: { businessId: business.id, type: 'kpi', name: kpi.name, summary: kpi.hint, data: { metric: kpi.metric, ...(kpi.measure ? { measure: kpi.measure, period: kpi.period ?? 'month' } : {}), ...(kpi.collect ? { collect: true, collectHint: kpi.collectHint ?? '' } : {}) } as never, origin: 'template' } })
  }
  await emit('business.initialized', { code, name, template: business.template }, { businessId: business.id, actor: 'user' })
  return business
}

/**
 * Agents de prospection à proposer d'après ce que l'utilisateur a dit depuis la création :
 * clients visés, objectifs saisis ou donnés en réponse à une question. Cochés d'avance tant
 * que l'utilisateur n'a pas choisi son équipe ; plus rien n'est proposé une fois l'activité lancée.
 */
export async function suggestedAgents(businessId: string): Promise<string[]> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  if (business.status === 'active') return []
  const [entities, answers] = await Promise.all([
    db().entity.findMany({ where: { businessId, type: { in: ['segment', 'goal'] } }, select: { type: true, name: true, summary: true } }),
    db().question.findMany({ where: { businessId, status: 'answered', topic: { in: ['goals', 'customers'] } }, select: { topic: true, answer: true } }),
  ])
  const segments = entities.filter(e => e.type === 'segment').map(e => e.name)
  const customers = answers.filter(a => a.topic === 'customers').map(a => a.answer ?? '')
  const goals = [business.activity, business.mission, ...entities.filter(e => e.type === 'goal').map(e => `${e.name}. ${e.summary}`), ...answers.filter(a => a.topic === 'goals').map(a => a.answer ?? '')]
  const targets = [...segments, ...customers]
  return sellsToBusinesses(business.activity) || (targets.length > 0 && sellsToBusinesses('', targets)) || seeksBusinesses(...goals) ? PROSPECTING_AGENTS : []
}

export async function setStatus(businessId: string, status: string) {
  const allowed = ['discovery', 'validation', 'configuration', 'active']
  if (!allowed.includes(status)) fail('onboarding.unknownStep', { status })
  return db().business.update({ where: { id: businessId }, data: { status } })
}

/** Active ou désactive des départements entiers / des agents, et installe les agents manquants. */
export async function configureAgents(businessId: string, enabledSlugs: string[]) {
  const { agents } = await catalog('en')
  // Un agent proposé puis décoché est installé, mais désactivé : le refus de l'utilisateur est retenu.
  const slugs = new Set([...enabledSlugs, ...await suggestedAgents(businessId)])
  await installCatalog(businessId, [...slugs].filter(s => agents.some(a => a.slug === s)))
  const installed = await db().agent.findMany({ where: { businessId } })
  for (const agent of installed) {
    const enabled = agent.slug === 'orchestrator' || enabledSlugs.includes(agent.slug)
    if (agent.enabled !== enabled) await db().agent.update({ where: { id: agent.id }, data: { enabled } })
  }
  await emit('agents.configured', { enabled: enabledSlugs.length }, { businessId, actor: 'user' })
}

export interface ActivationPlan {
  goals: { name: string, metric: string, target: string, deadline: string, measure?: string, targetValue?: number, period?: string }[]
  roadmap: { title: string, description: string, horizon: 'now' | 'next' | 'later', agent: string, skill?: string, priority: number, dueDate?: string }[]
}

/** Échéance proposée quand aucune n'est donnée : un mois pour « maintenant », trois pour « ensuite ». */
function dueDateFor(horizon: string, given?: string): Date | null {
  if (given?.trim()) {
    const date = new Date(given)
    if (!Number.isNaN(date.getTime())) return date
  }
  const days = ({ now: 30, next: 90 } as Record<string, number>)[horizon]
  return days ? new Date(Date.now() + days * 86_400_000) : null
}

/** L'orchestrateur propose objectifs et roadmap ; l'utilisateur ajuste puis active. */
export async function proposeActivation(businessId: string): Promise<ActivationPlan> {
  const agents = await db().agent.findMany({ where: { businessId, enabled: true, slug: { not: 'orchestrator' } } })
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId }, select: { language: true } })
  let plan: ActivationPlan | null = null

  const result = await runAgent({
    businessId,
    agentSlug: 'orchestrator',
    purpose: 'onboarding.activate',
    title: tl(business.language, 'onboarding.activationTitle'),
    effort: 'high',
    task: [
      'The business context has been validated. Propose its first goals and roadmap, then save them with activation_save (a single call).',
      '- 3 to 5 measurable goals over a 3-12 month horizon, consistent with the memory and with any goals the user has already stated.',
      '- When Operia can measure a goal by itself, set measure (customers_won, prospects_found, prospects_qualified, prospects_contacted, meetings, emails_sent, posts_published: counts; reply_rate, close_rate: %; post_engagement: interactions per post), the numeric targetValue (a percentage for rates) and, for a pace ("2 posts per week"), period. Leave measure empty for anything else (revenue, positioning…).',
      '- 6 to 10 workstreams ordered by horizon: now (this month), next (after that), later. Start with what unblocks the rest.',
      `- Assign each workstream to the most relevant agent (agent field), or leave it empty when the action belongs to the user. Available agents: ${agents.map(a => `${a.slug} (${a.mission.slice(0, 90)})`).join('; ')}.`,
      '- Stay realistic for a small organisation: few workstreams, well chosen.',
    ].join('\n'),
    onlyTools: ['activation_save'],
    extraTools: [tool({
      name: 'activation_save',
      label: 'Save goals and roadmap',
      group: 'orchestration',
      level: 'prepare',
      description: 'Saves the proposed initial goals and roadmap, which the user then reviews and validates.',
      schema: z.object({
        goals: z.array(z.object({
          name: z.string(),
          metric: z.string().default(''),
          target: z.string().default(''),
          deadline: z.string().default('').describe('Duration ("90 days") or date YYYY-MM-DD'),
          measure: z.enum(MEASURE_KEYS as [MeasureKey, ...MeasureKey[]]).optional(),
          targetValue: z.number().positive().optional(),
          period: z.enum(['week', 'month', 'quarter']).optional(),
        })).min(1),
        roadmap: z.array(z.object({
          title: z.string(),
          description: z.string().default(''),
          horizon: z.enum(['now', 'next', 'later']).default('next'),
          agent: z.string().default(''),
          skill: z.string().optional(),
          priority: z.number().int().min(1).max(3).default(2),
          dueDate: z.string().optional().describe('Planned due date, formatted YYYY-MM-DD'),
        })).min(1),
      }),
      async run(input) {
        plan = input
        return 'Proposal saved.'
      },
    })],
    meta: { agents: agents.map(a => ({ slug: a.slug, name: a.name })) },
  })

  const proposal = plan as ActivationPlan | null
  if (result.status === 'failed') throw new Error(result.error ?? t('onboarding.proposalFailed'))
  if (!proposal) fail('onboarding.noProposal')
  // Un agent inconnu devient une tâche de l'utilisateur plutôt qu'une erreur.
  proposal.roadmap = proposal.roadmap.map(item => ({ ...item, agent: agents.some(a => a.slug === item.agent) ? item.agent : '' }))
  return proposal
}

export async function activate(businessId: string, plan: ActivationPlan) {
  for (const goal of plan.goals) {
    if (!goal.name?.trim()) continue
    // Mesure choisie par l'orchestrateur ; sinon, le lien est proposé d'après le libellé (indicators.ts).
    const now = new Date()
    const suggested = suggestLink({ name: goal.name, createdAt: now, data: goal })
    const link = goal.measure
      ? { ...suggested, measure: goal.measure, period: goal.period ?? null, targetValue: goal.targetValue ?? suggested.targetValue, suggested: false }
      // Un objectif cité dans une réponse existe déjà, sans mesure : le lien est refait avec sa cible.
      : suggested
    await saveEntity(businessId, { type: 'goal', name: goal.name, summary: [goal.metric, goal.target].filter(Boolean).join(' : '), data: { metric: goal.metric, target: goal.target, deadline: goal.deadline, progress: 0, link } }, 'orchestrator')
  }
  for (const [index, item] of plan.roadmap.entries()) {
    if (!item.title?.trim()) continue
    await db().task.create({
      data: { businessId, title: item.title, description: item.description ?? '', horizon: item.horizon ?? 'next', agentSlug: item.agent ?? '', skillSlug: item.skill ?? '', priority: item.priority ?? 2, order: index, dueDate: dueDateFor(item.horizon ?? 'next', item.dueDate) },
    })
  }
  const business = await db().business.update({ where: { id: businessId }, data: { status: 'active' } })
  const lang = business.language
  await db().decision.create({
    data: {
      businessId,
      title: tl(lang, 'onboarding.decisionTitle'),
      context: tl(lang, 'onboarding.decisionContext'),
      decision: tl(lang, 'onboarding.decisionText', { goals: plan.goals.length, tasks: plan.roadmap.length }),
      madeBy: authorOf('user'),
    },
  })
  await emit('business.activated', { goals: plan.goals.length, tasks: plan.roadmap.length }, { businessId, actor: 'user' })
  return business
}
