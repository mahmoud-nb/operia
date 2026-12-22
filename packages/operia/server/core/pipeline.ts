import { db } from './db'
import { emit } from './bus'
import { fail } from './i18n'

// Pipeline commercial : Nouveau → Contacté → En discussion → Client, ou Perdu.
//
// Les étapes avancent automatiquement sur des faits (un email de prise de contact
// réalisé, une réponse positive ou un rendez-vous mesurés), et seulement vers
// l'avant, jamais jusqu'à « Client » ni « Perdu » : ces deux décisions reviennent à
// l'utilisateur (ou à l'orchestrateur quand l'utilisateur le lui dit). Chaque
// changement est conservé avec sa source.

export const STAGES = ['new', 'contacted', 'discussion', 'customer', 'lost'] as const
export type Stage = (typeof STAGES)[number]
export type StageSource = 'user' | 'auto' | 'agent' | 'mcp'

const RANK: Record<Stage, number> = { new: 0, contacted: 1, discussion: 2, customer: 3, lost: 3 }
const DAY = 86_400_000

export const stageOf = (entity: { stage: string }): Stage => (STAGES.includes(entity.stage as Stage) ? entity.stage as Stage : 'new')

/** Entités suivies dans le pipeline : les prospects, et toute entité déjà placée dans une étape. */
const inPipeline = (businessId: string) => ({ businessId, status: { not: 'archived' }, OR: [{ type: 'prospect' }, { stage: { not: '' } }] })

export async function setStage(entityId: string, to: string, opts: { source?: StageSource, note?: string } = {}) {
  if (!STAGES.includes(to as Stage)) fail('pipeline.invalidStage')
  const entity = await db().entity.findUniqueOrThrow({ where: { id: entityId } })
  const from = stageOf(entity)
  if (from === to && entity.stage) return entity
  const updated = await db().entity.update({ where: { id: entityId }, data: { stage: to, stageAt: new Date() } })
  await db().stageChange.create({ data: { businessId: entity.businessId, entityId, from, to, source: opts.source ?? 'user', note: String(opts.note ?? '').slice(0, 1000) } })
  const actor = opts.source === 'auto' ? 'system' : opts.source === 'agent' ? 'orchestrator' : opts.source ?? 'user'
  await emit('prospect.stage', { id: entityId, name: entity.name, from, to, source: opts.source ?? 'user' }, { businessId: entity.businessId, actor })
  if (to === 'customer') await emit('prospect.converted', { id: entityId, name: entity.name }, { businessId: entity.businessId, actor })
  return updated
}

/** Avance automatique sur un fait : seulement vers l'avant, jamais pour un client ou un prospect perdu. */
export async function advance(entityId: string, to: 'contacted' | 'discussion', note: string) {
  const entity = await db().entity.findUnique({ where: { id: entityId } })
  if (!entity) return null
  const current = stageOf(entity)
  if (current === 'customer' || current === 'lost' || RANK[current] >= RANK[to]) return null
  return setStage(entityId, to, { source: 'auto', note })
}

/** Prospect désigné par son nom (destinataire d'un email, phrase de l'utilisateur) : correspondance sûre uniquement. */
export async function findProspect(businessId: string, text: string) {
  const target = text.trim().toLowerCase()
  if (target.length < 2) return null
  const candidates = await db().entity.findMany({ where: inPipeline(businessId) })
  const exact = candidates.filter(e => e.name.trim().toLowerCase() === target)
  if (exact.length === 1) return exact[0]!
  // Nom contenu dans le texte (« Jeanne, Exemple SA ») ou l'inverse, si une seule entité correspond.
  const partial = candidates.filter((e) => {
    const name = e.name.trim().toLowerCase()
    return name.length >= 3 && (target.includes(name) || name.includes(target))
  })
  return partial.length === 1 ? partial[0]! : null
}

export interface PipelineStats {
  counts: Record<Stage, number>
  /** Prospects passés au moins une fois par chaque étape. */
  reached: { contacted: number, discussion: number, customer: number }
  /** Contacté → En discussion, En discussion → Client (null sans données). */
  rates: { reply: number | null, close: number | null }
  /** Délai moyen entre le premier contact et la signature, en jours. */
  daysToCustomer: number | null
}

export async function pipelineStats(businessId: string): Promise<PipelineStats> {
  const [entities, changes] = await Promise.all([
    db().entity.findMany({ where: inPipeline(businessId), select: { id: true, stage: true } }),
    db().stageChange.findMany({ where: { businessId }, orderBy: { createdAt: 'asc' }, select: { entityId: true, to: true, createdAt: true } }),
  ])
  const counts = Object.fromEntries(STAGES.map(stage => [stage, 0])) as Record<Stage, number>
  for (const entity of entities) counts[stageOf(entity)]++

  const reachedBy = (stages: Stage[]) => new Set(entities.filter(e => stages.includes(stageOf(e))).map(e => e.id).concat(changes.filter(c => stages.includes(c.to as Stage)).map(c => c.entityId)))
  const contacted = reachedBy(['contacted', 'discussion', 'customer'])
  const discussion = reachedBy(['discussion', 'customer'])
  const customer = reachedBy(['customer'])
  const durations: number[] = []
  for (const id of customer) {
    const first = changes.find(c => c.entityId === id && c.to === 'contacted')
    const signed = changes.find(c => c.entityId === id && c.to === 'customer')
    if (first && signed && signed.createdAt > first.createdAt) durations.push((signed.createdAt.getTime() - first.createdAt.getTime()) / DAY)
  }
  return {
    counts,
    reached: { contacted: contacted.size, discussion: discussion.size, customer: customer.size },
    rates: {
      reply: contacted.size ? discussion.size / contacted.size : null,
      close: discussion.size ? customer.size / discussion.size : null,
    },
    daysToCustomer: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
  }
}

/** Prospects suivis, avec leur dernier changement et le dernier résultat mesuré. */
export async function pipelineView(businessId: string) {
  const entities = await db().entity.findMany({ where: inPipeline(businessId), orderBy: [{ stageAt: 'desc' }, { createdAt: 'desc' }] })
  const ids = entities.map(e => e.id)
  const [changes, outcomes] = await Promise.all([
    db().stageChange.findMany({ where: { entityId: { in: ids } }, orderBy: { createdAt: 'desc' } }),
    db().outcome.findMany({ where: { entityId: { in: ids } }, orderBy: { createdAt: 'desc' } }),
  ])
  return entities.map((entity) => {
    const data = (entity.data ?? {}) as Record<string, any>
    return {
      id: entity.id,
      name: entity.name,
      type: entity.type,
      summary: entity.summary,
      score: typeof data.score === 'number' ? data.score : null,
      website: data.website ?? data.site ?? '',
      stage: stageOf(entity),
      stageAt: entity.stageAt,
      createdAt: entity.createdAt,
      origin: entity.origin,
      simulated: Boolean(data.simulated),
      history: changes.filter(c => c.entityId === entity.id).slice(0, 20),
      outcome: outcomes.find(o => o.entityId === entity.id) ?? null,
    }
  })
}

/** Signaux pour les conseils : relances à faire, prospects qualifiés jamais contactés. */
export async function pipelineSignals(businessId: string) {
  const now = Date.now()
  const entities = await db().entity.findMany({ where: inPipeline(businessId) })
  const stalled = entities.filter(e => stageOf(e) === 'contacted' && e.stageAt && e.stageAt.getTime() < now - 14 * DAY)
  const waiting = entities.filter((e) => {
    const score = (e.data as Record<string, any>)?.score
    return stageOf(e) === 'new' && typeof score === 'number' && score >= 70 && e.createdAt.getTime() < now - 7 * DAY
  }).sort((a, b) => ((b.data as any).score ?? 0) - ((a.data as any).score ?? 0))
  return { stalled, waiting }
}

/** Résumé pour le contexte des agents. */
export async function pipelineBrief(businessId: string): Promise<string> {
  const stats = await pipelineStats(businessId)
  const total = Object.values(stats.counts).reduce((a, b) => a + b, 0)
  if (!total) return ''
  const { counts, rates } = stats
  const parts = [`${counts.new} new`, `${counts.contacted} contacted`, `${counts.discussion} in discussion`, `${counts.customer} customers`, `${counts.lost} lost`]
  const conversion = [
    rates.reply !== null ? `contacted → discussion ${Math.round(rates.reply * 100)}%` : '',
    rates.close !== null ? `discussion → customer ${Math.round(rates.close * 100)}%` : '',
  ].filter(Boolean).join(', ')
  return `- Sales pipeline: ${parts.join(', ')}${conversion ? ` (${conversion})` : ''}.`
}
