import { db } from './db'
import { emit, onEvent } from './bus'
import { fail, tl } from './i18n'
import { advance, findProspect, pipelineBrief } from './pipeline'
import { maintenance } from './transfer'

// Résultats réels des actions sorties du système.
//
// Quand une publication ou un email est réalisé, un résultat « à mesurer » est créé
// avec une échéance (quelques jours plus tard). À l'échéance, un événement
// « outcome.due » est émis : il alimente les conseils et peut déclencher un hook.
// Les chiffres sont saisis par l'utilisateur, ou par un assistant externe via le
// serveur MCP. Ils servent ensuite aux conseils, aux révisions d'agents et au
// contexte des agents : la boucle d'amélioration repose sur des faits.

export type OutcomeKind = 'publication' | 'email' | 'page'
export const OUTCOME_KINDS: OutcomeKind[] = ['publication', 'email', 'page']

const DAY = 86_400_000
/**
 * Délai avant mesure : l'engagement d'un post se stabilise en quelques jours, une
 * réponse à un email en une semaine, le référencement d'une page en quatre semaines.
 */
const DELAY_DAYS: Record<OutcomeKind, number> = { publication: 3, email: 5, page: 28 }

/** Canal d'une page ou d'un article du site (référencement), par opposition aux réseaux sociaux. */
const WEB_CHANNEL = /\b(web|website|site|blog|article|seo|landing)\b|site web|موقع|مدونة|مقال/i
const SOCIAL_CHANNEL = /linkedin|reddit|twitter|\bx\b|facebook|instagram|tiktok|youtube|threads|mastodon/i
export const isWebChannel = (channel: string) => WEB_CHANNEL.test(channel) && !SOCIAL_CHANNEL.test(channel)

/** Type de résultat d'une validation réalisée : publication sociale, email, ou page du site. */
function kindOf(approval: { type: string, payload: unknown }): OutcomeKind | null {
  if (approval.type === 'email') return 'email'
  if (approval.type !== 'publication') return null
  return isWebChannel(String((approval.payload as Record<string, any>)?.channel ?? '')) ? 'page' : 'publication'
}

function delayDays(kind: OutcomeKind): number {
  const override = process.env.OPERIA_OUTCOME_DELAY_DAYS
  return override !== undefined && override !== '' && Number.isFinite(Number(override)) ? Number(override) : DELAY_DAYS[kind]
}

const COUNTERS = ['impressions', 'reactions', 'comments', 'shares', 'clicks', 'leads'] as const
/** Page du site : impressions et clics dans les résultats de recherche, position moyenne, visites, contacts. */
const PAGE_COUNTERS = ['impressions', 'clicks', 'sessions', 'leads'] as const
const SENTIMENTS = ['positive', 'neutral', 'negative'] as const

export interface Metrics {
  impressions?: number
  reactions?: number
  comments?: number
  shares?: number
  clicks?: number
  leads?: number
  /** Page : position moyenne dans les résultats de recherche (1 = premier résultat). */
  position?: number
  /** Page : visites (sessions) issues de la recherche. */
  sessions?: number
  replied?: boolean
  sentiment?: (typeof SENTIMENTS)[number]
  meeting?: boolean
}

/** Ne garde que des valeurs valides : entiers positifs, oui / non, sentiment connu. */
export function cleanMetrics(kind: string, input: Record<string, any> = {}): Metrics {
  const metrics: Metrics = {}
  if (kind === 'email') {
    if (typeof input.replied === 'boolean') metrics.replied = input.replied
    if (metrics.replied && SENTIMENTS.includes(input.sentiment)) metrics.sentiment = input.sentiment
    if (typeof input.meeting === 'boolean') metrics.meeting = input.meeting
    if (metrics.meeting) metrics.replied = true
    return metrics
  }
  if (kind === 'page') {
    for (const key of PAGE_COUNTERS) {
      const value = input[key]
      if (value === '' || value === null || value === undefined) continue
      const number = Math.floor(Number(value))
      if (Number.isFinite(number) && number >= 0) metrics[key] = number
    }
    const position = Number(String(input.position ?? '').replace(',', '.'))
    if (input.position !== '' && input.position !== null && input.position !== undefined && Number.isFinite(position) && position >= 1) metrics.position = Math.round(position * 10) / 10
    return metrics
  }
  for (const key of COUNTERS) {
    const value = input[key]
    if (value === '' || value === null || value === undefined) continue
    const number = Math.floor(Number(value))
    if (Number.isFinite(number) && number >= 0) metrics[key] = number
  }
  return metrics
}

// Un chiffre laissé vide est inconnu, pas nul : il ne compte ni dans une moyenne, ni comme un échec.

/** Somme des valeurs connues ; null si aucune ne l'est. */
export function sumKnown(values: (number | null | undefined)[]): number | null {
  const known = values.filter((value): value is number => typeof value === 'number')
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null
}

/** Moyenne des valeurs connues ; null si aucune ne l'est. */
export function meanKnown(values: (number | null | undefined)[]): number | null {
  const known = values.filter(value => typeof value === 'number')
  return known.length ? sumKnown(known)! / known.length : null
}

/** Interactions d'une publication : réactions, commentaires et partages relevés (null si aucun ne l'a été). */
export const interactions = (metrics: Metrics): number | null => sumKnown([metrics.reactions, metrics.comments, metrics.shares])

/** Taux de clic d'une page dans les résultats de recherche (null sans impression ou sans clics relevés). */
export const ctrOf = (metrics: Metrics): number | null => (metrics.impressions && metrics.clicks !== undefined ? metrics.clicks / metrics.impressions : null)

/** Les contacts générés passent avant les interactions : c'est ce que le business cherche. */
const byValue = (a: { metrics: unknown }, b: { metrics: unknown }) => {
  const [x, y] = [a.metrics as Metrics, b.metrics as Metrics]
  return (y.leads ?? 0) - (x.leads ?? 0) || (interactions(y) ?? -1) - (interactions(x) ?? -1)
}

// ───────────── Cycle de vie ─────────────

/** Crée le résultat à mesurer d'une publication ou d'un email réalisé. */
export function trackApproval(approvalId: string): ReturnType<typeof createTracking> {
  // Deux signaux rapprochés (double clic, événement et appel direct) partagent le même suivi.
  const current = tracking.get(approvalId)
  if (current) return current
  const job = createTracking(approvalId).finally(() => tracking.delete(approvalId))
  tracking.set(approvalId, job)
  return job
}
const tracking = new Map<string, ReturnType<typeof createTracking>>()

async function createTracking(approvalId: string) {
  const approval = await db().approval.findUnique({ where: { id: approvalId } })
  const kind = approval ? kindOf(approval) : null
  if (!approval || !kind) return null
  const existing = await db().outcome.findUnique({ where: { approvalId } })
  if (existing) return existing
  const run = approval.runId ? await db().run.findUnique({ where: { id: approval.runId }, select: { skillSlug: true, provider: true, model: true } }) : null
  const payload = (approval.payload ?? {}) as Record<string, any>
  // Email de prise de contact : le prospect visé (destinataire, ou nom cité dans le titre).
  const prospect = kind === 'email'
    ? (await findProspect(approval.businessId, String(payload.target ?? ''))) ?? (await findProspect(approval.businessId, approval.title))
    : null
  const outcome = await db().outcome.create({
    data: {
      businessId: approval.businessId,
      approvalId,
      entityId: prospect?.id ?? null,
      kind,
      channel: String(payload.channel ?? (kind === 'email' ? 'Email' : '')),
      title: approval.title,
      agentSlug: approval.agentSlug,
      skillSlug: run?.skillSlug ?? '',
      model: run ? `${run.provider}:${run.model}` : '',
      dueAt: new Date(Date.now() + delayDays(kind) * DAY),
    },
  })
  await emit('outcome.scheduled', { id: outcome.id, kind, title: outcome.title, dueAt: outcome.dueAt.toISOString() }, { businessId: approval.businessId })
  if (prospect) {
    const business = await db().business.findUnique({ where: { id: approval.businessId }, select: { language: true } })
    await advance(prospect.id, 'contacted', tl(business?.language ?? 'en', 'pipeline.auto.emailSent', { title: approval.title }))
  }
  return outcome
}

export async function recordOutcome(id: string, input: { metrics?: Record<string, any>, note?: string, source?: string }) {
  const outcome = await db().outcome.findUniqueOrThrow({ where: { id } })
  const metrics = cleanMetrics(outcome.kind, input.metrics)
  if (!Object.keys(metrics).length) fail('outcomes.emptyMetrics')
  const updated = await db().outcome.update({
    where: { id },
    data: { status: 'measured', metrics: metrics as never, note: String(input.note ?? outcome.note).slice(0, 2000), source: input.source ?? 'manual', measuredAt: new Date() },
  })
  await emit('outcome.recorded', { id, kind: outcome.kind, channel: outcome.channel, title: outcome.title, agent: outcome.agentSlug, metrics }, { businessId: outcome.businessId, actor: input.source === 'mcp' ? 'mcp' : input.source === 'connector' ? 'connector' : input.source === 'simulation' ? 'simulation' : 'user' })
  // Réponse positive ou rendez-vous : le prospect passe « en discussion ».
  if (outcome.entityId && outcome.kind === 'email' && metrics.replied && (metrics.sentiment === 'positive' || metrics.meeting)) {
    const business = await db().business.findUnique({ where: { id: outcome.businessId }, select: { language: true } })
    await advance(outcome.entityId, 'discussion', tl(business?.language ?? 'en', metrics.meeting ? 'pipeline.auto.meeting' : 'pipeline.auto.replied', { title: outcome.title }))
  }
  return updated
}

export async function skipOutcome(id: string) {
  const outcome = await db().outcome.update({ where: { id }, data: { status: 'skipped', measuredAt: new Date() } })
  await emit('outcome.skipped', { id, title: outcome.title }, { businessId: outcome.businessId, actor: 'user' })
  return outcome
}

/** Résultats arrivés à échéance : un événement par résultat, une seule fois. */
export async function checkDue(): Promise<number> {
  const due = await db().outcome.findMany({ where: { status: 'pending', notifiedAt: null, dueAt: { lte: new Date() } } })
  for (const outcome of due) {
    await db().outcome.update({ where: { id: outcome.id }, data: { notifiedAt: new Date() } })
    await emit('outcome.due', { id: outcome.id, kind: outcome.kind, channel: outcome.channel, title: outcome.title }, { businessId: outcome.businessId })
  }
  return due.length
}

let started = false
export function startOutcomes(): void {
  if (started) return
  started = true
  onEvent(async (event) => {
    if (event.type === 'approval.completed' && event.payload.id) await trackApproval(String(event.payload.id))
  })
  const check = () => maintenance() ? undefined : checkDue().catch(error => console.error('[outcomes] due check failed', error?.message ?? error))
  setTimeout(check, 5000).unref()
  setInterval(check, 10 * 60_000).unref()
}

// ───────────── Exploitation des résultats ─────────────

type Row = { kind: string, channel: string, title: string, agentSlug: string, metrics: unknown, measuredAt: Date | null }

export interface OutcomeStats {
  /** `rated` : publications dont les interactions ont été relevées ; la moyenne ne porte que sur elles. */
  publications: { measured: number, rated: number, interactions: number | null, avgInteractions: number | null, leads: number | null, best: { title: string, channel: string, interactions: number | null, leads: number } | null }
  emails: { measured: number, replies: number, replyRate: number | null, positive: number, meetings: number }
  pages: { measured: number, clicks: number | null, impressions: number | null, ctr: number | null, avgPosition: number | null, leads: number | null, best: { title: string, clicks: number } | null }
}

function summarize(rows: Row[]): OutcomeStats {
  const posts = rows.filter(r => r.kind === 'publication')
  const emails = rows.filter(r => r.kind === 'email')
  const pages = rows.filter(r => r.kind === 'page')
  const pageMetrics = pages.map(r => r.metrics as Metrics)
  // Taux de clic : seulement les pages dont on connaît les impressions et les clics.
  const searched = pageMetrics.filter(m => ctrOf(m) !== null)
  const seen = sumKnown(searched.map(m => m.impressions))
  const positions = pageMetrics.map(m => m.position).filter((p): p is number => typeof p === 'number')
  const bestPage = pages.filter(r => (r.metrics as Metrics).clicks !== undefined).sort((a, b) => (b.metrics as Metrics).clicks! - (a.metrics as Metrics).clicks!)[0]
  const engagement = posts.map(r => interactions(r.metrics as Metrics))
  const best = posts.filter(r => (r.metrics as Metrics).leads || interactions(r.metrics as Metrics) !== null).sort(byValue)[0]
  const replies = emails.filter(r => (r.metrics as Metrics).replied).length
  return {
    publications: {
      measured: posts.length,
      rated: engagement.filter(value => value !== null).length,
      interactions: sumKnown(engagement),
      avgInteractions: meanKnown(engagement),
      leads: sumKnown(posts.map(r => (r.metrics as Metrics).leads)),
      best: best ? { title: best.title, channel: best.channel, interactions: interactions(best.metrics as Metrics), leads: (best.metrics as Metrics).leads ?? 0 } : null,
    },
    emails: {
      measured: emails.length,
      replies,
      replyRate: emails.length ? replies / emails.length : null,
      positive: emails.filter(r => (r.metrics as Metrics).sentiment === 'positive').length,
      meetings: emails.filter(r => (r.metrics as Metrics).meeting).length,
    },
    pages: {
      measured: pages.length,
      clicks: sumKnown(pageMetrics.map(m => m.clicks)),
      impressions: sumKnown(pageMetrics.map(m => m.impressions)),
      ctr: seen ? sumKnown(searched.map(m => m.clicks))! / seen : null,
      avgPosition: positions.length ? Math.round((positions.reduce((a, b) => a + b, 0) / positions.length) * 10) / 10 : null,
      leads: sumKnown(pageMetrics.map(m => m.leads)),
      best: bestPage ? { title: bestPage.title, clicks: (bestPage.metrics as Metrics).clicks! } : null,
    },
  }
}

const measured = (businessId: string, where: Record<string, any> = {}) => db().outcome.findMany({
  where: { businessId, status: 'measured', ...where },
  orderBy: { measuredAt: 'desc' },
  select: { kind: true, channel: true, title: true, agentSlug: true, metrics: true, measuredAt: true },
})

/** Résultats par agent (fiche de l'agent, conseils). */
export async function outcomeStatsByAgent(businessId: string): Promise<Record<string, OutcomeStats>> {
  const rows = await measured(businessId)
  const agents = [...new Set(rows.map(r => r.agentSlug))]
  return Object.fromEntries(agents.map(slug => [slug, summarize(rows.filter(r => r.agentSlug === slug))]))
}

/** Engagement moyen des publications par canal (là où il a été relevé), et contacts obtenus par publication. */
export async function channelStats(businessId: string): Promise<{ channel: string, measured: number, avgInteractions: number, leadsPerPost: number }[]> {
  const rows = (await measured(businessId, { kind: 'publication' })).filter(r => r.channel)
  const channels = [...new Set(rows.map(r => r.channel))]
  return channels.flatMap((channel) => {
    const own = rows.filter(r => r.channel === channel).map(r => r.metrics as Metrics)
    const engagement = own.map(interactions)
    const avgInteractions = meanKnown(engagement)
    if (avgInteractions === null) return []
    return [{ channel, measured: engagement.filter(value => value !== null).length, avgInteractions, leadsPerPost: meanKnown(own.map(m => m.leads)) ?? 0 }]
  })
}

function describe(row: Row): string {
  const m = row.metrics as Metrics
  if (row.kind === 'email') {
    const reply = m.replied ? `replied${m.sentiment ? ` (${m.sentiment})` : ''}` : 'no reply'
    return `Email "${row.title}": ${reply}${m.meeting ? ', meeting booked' : ''}`
  }
  if (row.kind === 'page') {
    const ctr = ctrOf(m)
    const parts = [
      m.clicks !== undefined && `${m.clicks} clicks from search`,
      m.impressions !== undefined && `${m.impressions} impressions${ctr !== null ? ` (CTR ${(ctr * 100).toFixed(1)}%)` : ''}`,
      m.position !== undefined && `average position ${m.position}`,
      m.sessions !== undefined && `${m.sessions} visits`,
      m.leads !== undefined && `${m.leads} inbound contacts`,
    ]
    return `Web page "${row.title}": ${parts.filter(Boolean).join(', ')}`
  }
  // Seuls les chiffres relevés sont cités : un agent ne doit pas prendre un oubli pour un échec.
  const engagement = interactions(m)
  const detail = (['reactions', 'comments', 'shares'] as const).filter(key => m[key] !== undefined).map(key => `${m[key]} ${key}`).join(', ')
  const parts = [
    m.leads !== undefined && `${m.leads} inbound contacts`,
    engagement !== null ? `${engagement} interactions (${detail})` : 'engagement not recorded',
    m.impressions !== undefined && `${m.impressions} impressions`,
    m.clicks !== undefined && `${m.clicks} clicks`,
  ]
  return `Post "${row.title}"${row.channel ? ` (${row.channel})` : ''}: ${parts.filter(Boolean).join(', ')}`
}

/**
 * Résumé des résultats mesurés, ajouté au contexte de chaque agent : ce qui a
 * marché, ce qui n'a pas marché. Vide tant qu'aucun résultat n'est mesuré.
 */
export async function outcomesBrief(businessId: string): Promise<string> {
  const rows = await measured(businessId)
  const pipeline = await pipelineBrief(businessId)
  if (!rows.length) return pipeline ? `## Measured results of past actions\n${pipeline}` : ''
  const stats = summarize(rows)
  const lines: string[] = pipeline ? [pipeline] : []
  if (stats.publications.measured) {
    const { measured: count, rated, avgInteractions, leads } = stats.publications
    const byChannel = await channelStats(businessId)
    const average = avgInteractions === null
      ? 'engagement not recorded'
      : `${avgInteractions.toFixed(1)} interactions on average${rated < count ? ` over the ${rated} with recorded engagement` : ''}${byChannel.length > 1 ? ` (${byChannel.map(c => `${c.channel}: ${c.avgInteractions.toFixed(1)} over ${c.measured}`).join('; ')})` : ''}`
    lines.push(`- Posts measured: ${count}, ${average}, ${leads === null ? 'inbound contacts not recorded' : `${leads} inbound contacts`}.`)
    // Les meilleures publications sont celles qui amènent des contacts, puis celles qui font réagir.
    const posts = rows.filter(r => r.kind === 'publication')
    const ranked = posts.filter(r => (r.metrics as Metrics).leads || interactions(r.metrics as Metrics) !== null).sort(byValue)
    const best = ranked.slice(0, 3)
    lines.push(...best.map(r => `  - Best: ${describe(r)}`))
    // Une publication sans engagement relevé n'est jamais citée comme faible.
    if (ranked.length > 3) lines.push(...ranked.slice(3).slice(-2).filter(r => !(r.metrics as Metrics).leads).map(r => `  - Weakest: ${describe(r)}`))
    if (!best.length) lines.push(...posts.slice(0, 3).map(r => `  - ${describe(r)}`))
  }
  if (stats.emails.measured) {
    lines.push(`- Emails measured: ${stats.emails.measured}, ${stats.emails.replies} replies (${Math.round(stats.emails.replyRate! * 100)}%), ${stats.emails.positive} positive, ${stats.emails.meetings} meetings.`)
  }
  if (stats.pages.measured) {
    lines.push(`- Web pages measured (search, 4 weeks after publication): ${stats.pages.measured}, ${stats.pages.clicks ?? 'unknown'} clicks for ${stats.pages.impressions ?? 'unknown'} impressions${stats.pages.ctr !== null ? ` (CTR ${(stats.pages.ctr * 100).toFixed(1)}%)` : ''}${stats.pages.avgPosition !== null ? `, average position ${stats.pages.avgPosition}` : ''}, ${stats.pages.leads ?? 'unknown'} inbound contacts.`)
    const pages = rows.filter(r => r.kind === 'page').sort((a, b) => ((b.metrics as Metrics).clicks ?? 0) - ((a.metrics as Metrics).clicks ?? 0))
    lines.push(...pages.slice(0, 3).map(r => `  - ${describe(r)}`))
  }
  const small = stats.publications.measured + stats.emails.measured + stats.pages.measured < 10
  return `## Measured results of past actions\n${lines.join('\n')}${small ? '\n(Small sample: treat these figures as indications, not proof.)' : ''}`
}

/** Résultats d'un agent, joints aux retours lors d'une révision de ses instructions. */
export async function outcomeFeedback(businessId: string, agentSlug: string): Promise<string[]> {
  const rows = await db().outcome.findMany({
    where: { businessId, agentSlug, status: 'measured' },
    orderBy: { measuredAt: 'desc' },
    take: 15,
    select: { kind: true, channel: true, title: true, agentSlug: true, metrics: true, measuredAt: true },
  })
  return rows.map(r => `- Measured result: ${describe(r)}`)
}
