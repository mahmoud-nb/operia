import { approveMission, createMission } from '../orchestrator'
import { db } from '../db'
import { hasRealProvider } from '../gateway'
import { decideApproval, releaseApproval } from '../governance'
import { fail, uiLocale } from '../i18n'
import { saveEntity, writeDoc } from '../memory'
import { activate, createBusiness } from '../onboarding'
import { trackApproval } from '../outcomes'
import { buildMission } from './missions'
import { hurry } from './pace'
import { packOf } from './packs'
import { loadProfile } from './profile'
import { storyOf } from './stories'
import { advance, markDemo } from './world'

// Business de démonstration : une boulangerie qui travaille depuis un mois avec Operia.
//
// Rien n'est rempli à la main : les missions passent par le vrai circuit (plan, agents,
// validations, résultats) en accéléré, puis le temps avance semaine après semaine. On
// découvre donc l'application telle qu'elle sera, avec des décisions encore à prendre.

const creating = new Set<string>()

async function runMission(businessId: string, input: Parameters<typeof createMission>[1]): Promise<void> {
  const mission = await createMission(businessId, input)
  await approveMission(mission.id)
  for (let i = 0; i < 600; i++) {
    const { status } = await db().mission.findUniqueOrThrow({ where: { id: mission.id }, select: { status: true } })
    if (['done', 'failed', 'cancelled'].includes(status)) return
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

/** L'utilisateur de la démonstration valide, publie et envoie ce qui est prêt. */
async function releaseAll(businessId: string, notes: { sent: string, published: string }): Promise<void> {
  const pending = await db().approval.findMany({ where: { businessId, status: 'pending' }, orderBy: { createdAt: 'asc' } })
  for (const approval of pending) {
    await decideApproval(approval.id, 'approve')
    const { executed } = await releaseApproval(approval.id)
    if (executed) continue
    const current = await db().approval.findUniqueOrThrow({ where: { id: approval.id }, select: { status: true } })
    if (['approved', 'failed'].includes(current.status)) await decideApproval(approval.id, 'manual_done', { note: approval.type === 'email' ? notes.sent : notes.published })
    await trackApproval(approval.id)
  }
}

export async function createDemo(language = uiLocale() as string) {
  if (await hasRealProvider()) fail('world.realModel')
  if (creating.size) fail('world.busy')
  creating.add('demo')
  const story = storyOf(language)
  const { demo } = story
  let id = ''
  try {
    const business = await createBusiness({ name: demo.name, brand: demo.name.replace(/\s*\(.*\)$/, ''), tagline: demo.tagline, activity: demo.activity, values: demo.values, country: demo.country, language: ['fr', 'en', 'ar'].includes(language) ? language : 'en', template: 'local' })
    id = business.id
    hurry(id, true)
    await markDemo(id)

    // Ce que l'utilisateur aurait dit pendant l'initialisation.
    for (const offer of demo.offers) await saveEntity(id, { type: offer.type, name: offer.name, summary: offer.summary, data: { pricing: offer.price } })
    for (const segment of demo.segments) await saveEntity(id, { type: 'segment', name: segment.name, summary: segment.summary })
    for (const competitor of demo.competitors) await saveEntity(id, { type: 'competitor', name: competitor.name, summary: competitor.summary })
    for (const item of demo.tools) await saveEntity(id, { type: item.type, name: item.name })
    await writeDoc(business, 'identity', demo.answers.edge, { mode: 'append' })
    await writeDoc(business, 'market', demo.market, { mode: 'append' })
    await writeDoc(business, 'processes', demo.processes, { mode: 'append' })
    const pack = packOf(language)
    const questions = pack.questions(await loadProfile(id, language))
    const answered: [string, keyof typeof demo.answers, string][] = [['customers', 'customers', 'customers'], ['market', 'competitors', 'market'], ['offer', 'pricing', 'offer'], ['market', 'edge', 'market']]
    for (const [topic, key] of answered) {
      const question = questions[key as keyof typeof questions]
      await db().question.create({ data: { businessId: id, topic, question: question.question, why: question.why, priority: 1, status: 'answered', answer: demo.answers[key], answeredAt: new Date() } })
    }
    await db().business.update({ where: { id }, data: { summary: pack.extract(await loadProfile(id, language), { segments: demo.segments.map(s => s.name), prices: [] }).summary } })

    // Activation : objectifs et plan de travail.
    const agents = await db().agent.findMany({ where: { businessId: id, enabled: true }, select: { slug: true, name: true } })
    const plan = pack.activation(await loadProfile(id, language))
    await activate(id, {
      goals: plan.goals,
      roadmap: plan.roadmap.map(({ agents: wanted, ...item }) => ({ ...item, agent: wanted.find(slug => agents.some(a => a.slug === slug)) ?? '' })),
    })
    // L'unité « montant » du modèle de départ devient la devise du business.
    const currency = demo.offers[0]!.price.match(/€|£|\$|درهم/)?.[0]
    for (const kpi of currency ? await db().entity.findMany({ where: { businessId: id, type: 'kpi' } }) : []) {
      const data = kpi.data as Record<string, any>
      if (['amount', 'المبلغ'].includes(data.metric)) await db().entity.update({ where: { id: kpi.id }, data: { data: { ...data, metric: currency } as never } })
    }
    await db().decision.create({ data: { businessId: id, ...demo.decision, madeBy: 'user' } })

    // Quatre semaines d'activité, une mission par semaine.
    for (const week of ['acquisition', 'followup', 'content', 'acquisition'] as const) {
      await runMission(id, buildMission(pack.plans[week](await loadProfile(id, language), demo.requests[week]), agents, demo.requests[week]))
      await releaseAll(id, demo)
      await advance(id, 7, { quiet: true, fortunate: true })
    }
    // Les deux premiers chantiers sont faits ; le reste attend l'utilisateur.
    const first = await db().task.findMany({ where: { businessId: id, missionId: null, horizon: 'now', status: 'todo' }, orderBy: { order: 'asc' }, take: 2 })
    for (const [index, task] of first.entries()) await db().task.update({ where: { id: task.id }, data: { status: 'done', completedAt: new Date(Date.now() - (18 - index * 6) * 86_400_000) } })
    // Une dernière mission laisse des contenus à valider.
    await runMission(id, buildMission(pack.plans.content(await loadProfile(id, language), demo.requests.content), agents, demo.requests.content))
    return db().business.findUniqueOrThrow({ where: { id } })
  }
  catch (error) {
    if (id) await db().business.delete({ where: { id } }).catch(() => null)
    throw error
  }
  finally {
    if (id) hurry(id, false)
    creating.clear()
  }
}
