import { z } from 'zod'
import { installCatalog } from './agents'
import { catalog } from './catalog'
import { db } from './db'
import { emit } from './bus'
import { initMemory, saveEntity } from './memory'
import { runAgent } from './runtime'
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

function slug(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
}

/** Propose un template d'après la description de l'activité (mots-clés, sans LLM). */
export async function suggestTemplate(activity: string): Promise<string> {
  const { templates } = await catalog()
  const text = activity.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  let best = { id: 'generic', score: 0 }
  for (const template of templates) {
    const score = template.keywords.filter(k => text.includes(k.toLowerCase())).length
    if (score > best.score) best = { id: template.id, score }
  }
  return best.id
}

export async function installHooks(businessId: string): Promise<void> {
  const { hooks } = await catalog()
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
  if (!name) throw new Error('Le nom du business est obligatoire.')
  const { templates } = await catalog()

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
      language: input.language?.trim() || 'fr',
      website: input.website?.trim() ?? '',
      template: template?.id ?? 'generic',
      status: 'discovery',
    },
  })

  initMemory(business)
  await installCatalog(business.id, template?.agents ?? [], template?.extraSkills ?? [])
  await installHooks(business.id)
  for (const kpi of template?.kpis ?? []) {
    await db().entity.create({ data: { businessId: business.id, type: 'kpi', name: kpi.name, summary: kpi.hint, data: { metric: kpi.metric } as never, origin: 'template' } })
  }
  await emit('business.initialized', { code, name, template: business.template }, { businessId: business.id, actor: 'user' })
  return business
}

export async function setStatus(businessId: string, status: string) {
  const allowed = ['discovery', 'validation', 'configuration', 'active']
  if (!allowed.includes(status)) throw new Error(`Étape inconnue : ${status}`)
  return db().business.update({ where: { id: businessId }, data: { status } })
}

/** Active ou désactive des départements entiers / des agents, et installe les agents manquants. */
export async function configureAgents(businessId: string, enabledSlugs: string[]) {
  const { agents } = await catalog()
  await installCatalog(businessId, enabledSlugs.filter(s => agents.some(a => a.slug === s)))
  const installed = await db().agent.findMany({ where: { businessId } })
  for (const agent of installed) {
    const enabled = agent.slug === 'orchestrator' || enabledSlugs.includes(agent.slug)
    if (agent.enabled !== enabled) await db().agent.update({ where: { id: agent.id }, data: { enabled } })
  }
  await emit('agents.configured', { enabled: enabledSlugs.length }, { businessId, actor: 'user' })
}

export interface ActivationPlan {
  goals: { name: string, metric: string, target: string, deadline: string }[]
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
  let plan: ActivationPlan | null = null

  const result = await runAgent({
    businessId,
    agentSlug: 'orchestrator',
    purpose: 'onboarding.activate',
    title: 'Objectifs et roadmap initiaux',
    effort: 'high',
    task: [
      "Le contexte du business est validé. Propose ses premiers objectifs et son roadmap, puis enregistre-les avec activation_save (un seul appel).",
      '- 3 à 5 objectifs mesurables à horizon 3-12 mois, cohérents avec la mémoire et avec les objectifs déjà exprimés par l’utilisateur.',
      '- 6 à 10 chantiers ordonnés par horizon : now (ce mois-ci), next (ensuite), later (plus tard). Commence par ce qui débloque le reste.',
      `- Assigne chaque chantier à l'agent le plus pertinent (champ agent), ou laisse vide si l'action revient à l'utilisateur. Agents disponibles : ${agents.map(a => `${a.slug} (${a.mission.slice(0, 90)})`).join(' ; ')}.`,
      '- Reste réaliste pour une petite structure : peu de chantiers, bien choisis.',
    ].join('\n'),
    onlyTools: ['activation_save'],
    extraTools: [tool({
      name: 'activation_save',
      label: 'Enregistrer objectifs et roadmap',
      group: 'orchestration',
      level: 'prepare',
      description: "Enregistre la proposition d'objectifs et de roadmap initiaux, soumise ensuite à la validation de l'utilisateur.",
      schema: z.object({
        goals: z.array(z.object({ name: z.string(), metric: z.string().default(''), target: z.string().default(''), deadline: z.string().default('') })).min(1),
        roadmap: z.array(z.object({
          title: z.string(),
          description: z.string().default(''),
          horizon: z.enum(['now', 'next', 'later']).default('next'),
          agent: z.string().default(''),
          skill: z.string().optional(),
          priority: z.number().int().min(1).max(3).default(2),
          dueDate: z.string().optional().describe('Échéance prévue, au format AAAA-MM-JJ'),
        })).min(1),
      }),
      async run(input) {
        plan = input
        return 'Proposition enregistrée.'
      },
    })],
    meta: { agents: agents.map(a => ({ slug: a.slug, name: a.name })) },
  })

  const proposal = plan as ActivationPlan | null
  if (result.status === 'failed') throw new Error(result.error ?? 'La proposition a échoué.')
  if (!proposal) throw new Error("Le modèle n'a pas produit de proposition. Relancez la génération.")
  // Un agent inconnu devient une tâche de l'utilisateur plutôt qu'une erreur.
  proposal.roadmap = proposal.roadmap.map(item => ({ ...item, agent: agents.some(a => a.slug === item.agent) ? item.agent : '' }))
  return proposal
}

export async function activate(businessId: string, plan: ActivationPlan) {
  for (const goal of plan.goals) {
    if (!goal.name?.trim()) continue
    await saveEntity(businessId, { type: 'goal', name: goal.name, summary: [goal.metric, goal.target].filter(Boolean).join(' : '), data: { metric: goal.metric, target: goal.target, deadline: goal.deadline, progress: 0 } }, 'orchestrator')
  }
  for (const [index, item] of plan.roadmap.entries()) {
    if (!item.title?.trim()) continue
    await db().task.create({
      data: { businessId, title: item.title, description: item.description ?? '', horizon: item.horizon ?? 'next', agentSlug: item.agent ?? '', skillSlug: item.skill ?? '', priority: item.priority ?? 2, order: index, dueDate: dueDateFor(item.horizon ?? 'next', item.dueDate) },
    })
  }
  const business = await db().business.update({ where: { id: businessId }, data: { status: 'active' } })
  await db().decision.create({
    data: { businessId, title: 'Activation du business', context: 'Fin du parcours d’initialisation', decision: `${plan.goals.length} objectif(s) et ${plan.roadmap.length} chantier(s) validés.`, madeBy: 'user' },
  })
  await emit('business.activated', { goals: plan.goals.length, tasks: plan.roadmap.length }, { businessId, actor: 'user' })
  return business
}
