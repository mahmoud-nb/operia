import { db, getSetting, setSetting } from './db'
import { emit } from './bus'
import { contentLocale, fail, intlOf, tl } from './i18n'
import { periodFigures, scoreboard, type Format } from './indicators'
import { ctrOf, interactions, type Metrics } from './outcomes'
import { pipelineStats, type Stage } from './pipeline'
import { cleanBrand, readable, reportBrand, type ReportBrand } from './report-brand'

// Rapport d'activité d'un business sur une période, à remettre au client.
//
// Tout vient des faits enregistrés : aucun appel à un modèle d'IA, donc aucun coût et
// aucun chiffre inventé. Les données sont figées à la création (un rapport remis ne
// change plus tout seul) ; « Actualiser » les recalcule. Le document est une page HTML
// autonome, dans la langue de travail du business, imprimable et convertie en PDF
// (voir pdf.ts).

export const SECTIONS = ['figures', 'work', 'content', 'emails', 'pipeline', 'goals', 'decisions', 'next', 'cost'] as const
export type Section = (typeof SECTIONS)[number]
/** Décisions et coût restent internes, sauf choix contraire. */
const DEFAULT_SECTIONS: Section[] = ['figures', 'work', 'content', 'emails', 'pipeline', 'goals', 'next']

export const REPORT_PERIODS = ['month', 'last_month', 'week', 'quarter', 'custom'] as const
export type ReportPeriod = (typeof REPORT_PERIODS)[number]

const DAY = 86_400_000
const MAX_ROWS = 25

interface ReportData {
  business: string
  measuredAt: string
  /** Fin réelle des chiffres : la fin de la période, ou maintenant si elle est en cours. */
  until: string
  simulated: boolean
  /** Période de comparaison ; null si le business n'avait pas encore d'activité. */
  previous: { from: string, to: string } | null
  figures: { id: string, format: Format, value: number | null, previous: number | null }[]
  missions: { title: string, steps: string[], at: string }[]
  tasks: { title: string, at: string }[]
  content: { title: string, channel: string, kind: string, at: string, metrics: Metrics | null }[]
  emails: { title: string, at: string, metrics: Metrics | null }[]
  pipeline: { counts: Record<Stage, number>, won: string[], talking: string[] }
  goals: { name: string, target: string, format: Format, current: number | null, targetValue: number | null, progress: number | null, status: string }[]
  indicators: { name: string, metric: string, value: number, previous: number | null }[]
  decisions: { title: string, decision: string, at: string }[]
  cost: { spent: number, runs: number }
  /** Textes proposés : tant que l'utilisateur n'y a pas touché, une actualisation les remplace. */
  auto: { intro: string, next: string }
}

type ReportRow = { id: string, businessId: string, title: string, language: string, periodFrom: Date, periodTo: Date, intro: string, next: string, author: string, sections: unknown, data: unknown, origin: string, createdAt: Date, updatedAt: Date }
const dataOf = (row: { data: unknown }) => row.data as ReportData

// ───────────── Période ─────────────

const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const dayFrom = (value: unknown): Date | null => {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
}

/** Bornes [from, to) d'une période, en jours entiers à l'heure de la machine. */
export function periodRange(period: string, input: { from?: unknown, to?: unknown } = {}, now = new Date()): { from: Date, to: Date } {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  switch (period) {
    case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: new Date(now.getFullYear(), now.getMonth() + 1, 1) }
    case 'last_month': return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) }
    case 'week': return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6), to: tomorrow }
    case 'quarter': return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 89), to: tomorrow }
  }
  const from = dayFrom(input.from)
  const last = dayFrom(input.to)
  if (!from || !last || last < from || from > now) return fail('reports.invalidPeriod')
  return { from, to: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1) }
}

/** Même durée, juste avant : le mois précédent pour un mois entier, sinon autant de jours. */
function previousRange(from: Date, to: Date, until: Date): { from: Date, to: Date } {
  const months = from.getDate() === 1 && to.getDate() === 1 ? (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() : 0
  const start = months ? new Date(from.getFullYear(), from.getMonth() - months, 1) : new Date(from.getTime() - (to.getTime() - from.getTime()))
  const end = until >= to ? from : new Date(Math.min(from.getTime(), start.getTime() + until.getTime() - from.getTime()))
  return { from: start, to: end }
}

const wholeMonth = (from: Date, to: Date) => from.getDate() === 1 && to.getTime() === new Date(from.getFullYear(), from.getMonth() + 1, 1).getTime()
/** « 1–24 décembre 2026 » : dernier jour inclus. */
function rangeLabel(language: string, from: Date, to: Date): string {
  const last = new Date(Math.max(from.getTime(), to.getTime() - 1))
  const format = new Intl.DateTimeFormat(intlOf(language), { day: 'numeric', month: 'long', year: 'numeric' })
  return midnight(last).getTime() === midnight(from).getTime() ? format.format(from) : format.formatRange(from, last)
}
const dateLabel = (language: string, date: string | Date) => new Date(date).toLocaleDateString(intlOf(language), { day: 'numeric', month: 'long', year: 'numeric' })
const shortDate = (language: string, date: string | Date) => new Date(date).toLocaleDateString(intlOf(language), { day: 'numeric', month: 'short' })

function defaultTitle(language: string, from: Date, to: Date): string {
  if (wholeMonth(from, to)) return tl(language, 'reports.titleMonth', { month: from.toLocaleDateString(intlOf(language), { month: 'long', year: 'numeric' }) })
  return tl(language, 'reports.titleRange', { range: rangeLabel(language, from, to) })
}

// ───────────── Données ─────────────

/** Texte simple d'un livrable : sans titres ni mise en forme, coupé à une phrase. */
function plain(source: string, max = 280): string {
  const text = source
    .split(/\r?\n/)
    .filter(line => line.trim() && !/^\s*(#|>|\||```|---)/.test(line))
    .join(' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(^|\s)[-*•]\s+/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('؟ '))
  return sentence > max * 0.5 ? cut.slice(0, sentence + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`
}

async function collectData(business: { id: string, name: string, language: string, createdAt: Date }, from: Date, to: Date): Promise<ReportData> {
  const businessId = business.id
  const now = new Date()
  const until = to < now ? to : now
  const within = { gte: from, lt: until }
  const before = previousRange(from, to, until)
  const [firstRun, firstOutcome] = await Promise.all([
    db().run.findFirst({ where: { businessId }, orderBy: { startedAt: 'asc' }, select: { startedAt: true } }),
    db().outcome.findFirst({ where: { businessId }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
  ])
  // Comparer à une période où le business n'existait presque pas serait trompeur.
  const since = Math.min(business.createdAt.getTime(), firstRun?.startedAt.getTime() ?? Infinity, firstOutcome?.createdAt.getTime() ?? Infinity)
  const comparable = since <= before.from.getTime() + (before.to.getTime() - before.from.getTime()) * 0.25

  const [figures, missions, tasks, outcomes, stats, changes, board, decisions, cost, open, simulatedRuns, simulatedOutcomes] = await Promise.all([
    periodFigures(businessId, { from, to: until }, comparable ? before : null),
    db().mission.findMany({ where: { businessId, status: 'done', finishedAt: within }, orderBy: { finishedAt: 'desc' }, select: { title: true, finishedAt: true, tasks: { where: { status: 'done' }, orderBy: { order: 'asc' }, select: { title: true } } } }),
    db().task.findMany({ where: { businessId, missionId: null, status: 'done', completedAt: within }, orderBy: { completedAt: 'desc' }, select: { title: true, completedAt: true } }),
    db().outcome.findMany({ where: { businessId, createdAt: within }, orderBy: { createdAt: 'desc' }, select: { kind: true, channel: true, title: true, status: true, metrics: true, createdAt: true } }),
    pipelineStats(businessId),
    db().stageChange.findMany({ where: { businessId, createdAt: within }, orderBy: { createdAt: 'asc' }, select: { entityId: true, to: true, entity: { select: { name: true } } } }),
    scoreboard(businessId),
    db().decision.findMany({ where: { businessId, createdAt: within }, orderBy: { createdAt: 'desc' }, select: { title: true, decision: true, createdAt: true } }),
    db().run.aggregate({ where: { businessId, startedAt: within }, _sum: { cost: true }, _count: true }),
    db().task.findMany({ where: { businessId, missionId: null, status: { in: ['todo', 'in_progress'] }, horizon: { in: ['now', 'next'] } }, orderBy: [{ priority: 'asc' }, { order: 'asc' }], select: { title: true, horizon: true } }),
    db().run.count({ where: { businessId, startedAt: within, provider: 'simulation' } }),
    db().outcome.count({ where: { businessId, source: 'simulation', createdAt: within } }),
  ])

  const last = new Map(changes.map(change => [change.entityId, change]))
  const reached = (stage: string) => [...last.values()].filter(change => change.to === stage).map(change => change.entity.name)
  const metricsOf = (outcome: { status: string, metrics: unknown }) => (outcome.status === 'measured' ? (outcome.metrics ?? {}) as Metrics : null)
  const data: ReportData = {
    business: business.name,
    measuredAt: now.toISOString(),
    until: until.toISOString(),
    simulated: simulatedRuns + simulatedOutcomes > 0,
    previous: comparable ? { from: before.from.toISOString(), to: before.to.toISOString() } : null,
    figures,
    // Les étapes réalisées, pas la synthèse : elle s'adresse à l'utilisateur (validations en attente…), pas à son client.
    missions: missions.map(m => ({ title: m.title, steps: m.tasks.map(task => task.title).filter(step => step !== m.title), at: m.finishedAt!.toISOString() })),
    tasks: tasks.map(task => ({ title: task.title, at: task.completedAt!.toISOString() })),
    content: outcomes.filter(o => o.kind !== 'email').map(o => ({ title: o.title, channel: o.channel, kind: o.kind, at: o.createdAt.toISOString(), metrics: metricsOf(o) })),
    emails: outcomes.filter(o => o.kind === 'email').map(o => ({ title: o.title, at: o.createdAt.toISOString(), metrics: metricsOf(o) })),
    pipeline: { counts: stats.counts, won: reached('customer'), talking: reached('discussion') },
    goals: board.goals.map(g => ({ name: g.name, target: g.target, format: g.format, current: g.current, targetValue: g.link.targetValue, progress: g.progress ?? (g.manualProgress === null ? null : g.manualProgress / 100), status: g.status })),
    // Les indicateurs calculés figurent déjà parmi les chiffres clés.
    indicators: board.indicators.filter(i => i.source === 'manual' && i.value !== null).map(i => ({ name: i.name, metric: i.metric, value: i.value!, previous: i.previous })),
    decisions: decisions.map(d => ({ title: d.title, decision: plain(d.decision, 220), at: d.createdAt.toISOString() })),
    cost: { spent: cost._sum.cost ?? 0, runs: cost._count },
    auto: { intro: '', next: '' },
  }
  const upcoming = [...open.filter(task => task.horizon === 'now'), ...open.filter(task => task.horizon === 'next')].slice(0, 6)
  data.auto = { intro: introOf(business.language, data, from, to), next: upcoming.map(task => `- ${task.title}`).join('\n') }
  return data
}

const valueOf = (data: ReportData, id: string) => data.figures.find(figure => figure.id === id)?.value ?? 0

/** Résumé en quelques phrases, uniquement à partir des chiffres. */
function introOf(language: string, data: ReportData, from: Date, to: Date): string {
  const lang = contentLocale(language)
  const counted: [string, number][] = [
    ['missions', data.missions.length],
    ['posts', valueOf(data, 'posts_published') + valueOf(data, 'pages_published')],
    ['emails', valueOf(data, 'emails_sent')],
    ['prospects', valueOf(data, 'prospects_found')],
  ]
  const parts = counted.filter(([, n]) => n > 0).map(([id, n]) => tl(lang, `reports.counts.${id}.${n === 1 ? 'one' : 'many'}`, { n: n.toLocaleString(intlOf(lang)) }))
  const list = new Intl.ListFormat(intlOf(lang), { type: 'conjunction' })
  const month = wholeMonth(from, to)
  const period = month ? from.toLocaleDateString(intlOf(lang), { month: 'long', year: 'numeric' }) : rangeLabel(lang, from, new Date(data.until))
  const say = (key: string, params: Record<string, unknown> = {}) => tl(lang, `reports.intro.${key}`, params)
  const sentences = [parts.length ? say(month ? 'month' : 'range', { period, list: list.format(parts) }) : say('quiet', { period })]
  const best = data.content.filter(item => item.kind === 'publication' && item.metrics && interactions(item.metrics)).sort((a, b) => interactions(b.metrics!)! - interactions(a.metrics!)!)[0]
  if (best) sentences.push(say('best', { title: best.title, n: interactions(best.metrics!)!.toLocaleString(intlOf(lang)) }))
  if (data.pipeline.won.length) sentences.push(say(data.pipeline.won.length === 1 ? 'wonOne' : 'won', { names: list.format(data.pipeline.won.slice(0, 5)) }))
  const achieved = data.goals.filter(goal => goal.status === 'achieved')
  if (achieved.length) sentences.push(say(achieved.length === 1 ? 'goalOne' : 'goals', { names: list.format(achieved.map(goal => goal.name)) }))
  return sentences.join(' ')
}

// ───────────── Cycle de vie ─────────────

const cleanSections = (value: unknown): Section[] => SECTIONS.filter(id => Array.isArray(value) && value.includes(id))
/** Nom affiché dans « Préparé par » : le dernier utilisé, sinon celui de l'agence ou de l'utilisateur. */
export async function defaultAuthor(): Promise<string> {
  const saved = await getSetting<string | null>('report.author', null)
  return saved ?? ((await reportBrand()).name || String((await getSetting<Record<string, any>>('preferences', {})).userName ?? ''))
}

export async function createReport(businessId: string, input: Record<string, any> = {}, origin: 'user' | 'routine' = 'user') {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const { from, to } = periodRange(String(input.period ?? 'month'), input)
  const data = await collectData(business, from, to)
  const sections = cleanSections(input.sections)
  const title = String(input.title ?? '').trim().slice(0, 200) || defaultTitle(business.language, from, to)
  const row = await db().report.create({
    data: {
      businessId,
      title,
      language: contentLocale(business.language),
      periodFrom: from,
      periodTo: to,
      intro: data.auto.intro,
      next: data.auto.next,
      author: await defaultAuthor(),
      sections: (sections.length ? sections : DEFAULT_SECTIONS) as never,
      data: data as never,
      origin,
    },
  })
  await emit('report.created', { id: row.id, title }, { businessId, actor: origin === 'user' ? 'user' : 'system' })
  return reportView(row)
}

/** Recalcule les chiffres ; un texte modifié par l'utilisateur est conservé. */
export async function refreshReport(id: string) {
  const row = await db().report.findUniqueOrThrow({ where: { id } })
  const business = await db().business.findUniqueOrThrow({ where: { id: row.businessId } })
  const old = dataOf(row).auto
  const data = await collectData({ ...business, language: row.language }, row.periodFrom, row.periodTo)
  return reportView(await db().report.update({
    where: { id },
    data: { data: data as never, ...(row.intro === old.intro ? { intro: data.auto.intro } : {}), ...(row.next === old.next ? { next: data.auto.next } : {}) },
  }))
}

export async function updateReport(id: string, input: Record<string, any>) {
  const data: Record<string, any> = {}
  if (typeof input.title === 'string') {
    data.title = input.title.trim().slice(0, 200)
    if (!data.title) fail('reports.titleRequired')
  }
  if (typeof input.intro === 'string') data.intro = input.intro.slice(0, 5000)
  if (typeof input.next === 'string') data.next = input.next.slice(0, 5000)
  if (typeof input.author === 'string') {
    data.author = input.author.trim().slice(0, 120)
    await setSetting('report.author', data.author)
  }
  if (Array.isArray(input.sections)) data.sections = cleanSections(input.sections)
  return reportView(await db().report.update({ where: { id }, data }))
}

export async function listReports(businessId: string) {
  return (await db().report.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' } })).map(reportView)
}

/** Nombre d'éléments par section : une section vide n'apparaît pas dans le document. */
function contents(row: ReportRow): Record<Section, number> {
  const data = dataOf(row)
  return {
    figures: shownFigures(data).length,
    work: data.missions.length + data.tasks.length,
    content: data.content.length,
    emails: data.emails.length,
    pipeline: Object.values(data.pipeline.counts).reduce((sum, n) => sum + n, 0),
    goals: data.goals.length + data.indicators.length,
    decisions: data.decisions.length,
    next: row.next.trim() ? 1 : 0,
    cost: data.cost.runs,
  }
}

export function reportView(row: ReportRow) {
  const data = dataOf(row)
  const counts = contents(row)
  return {
    id: row.id,
    title: row.title,
    language: row.language,
    range: rangeLabel(row.language, row.periodFrom, new Date(data.until)),
    /** Période encore ouverte à la dernière mesure : les chiffres peuvent bouger. */
    partial: new Date(data.until) < row.periodTo,
    intro: row.intro,
    next: row.next,
    author: row.author,
    sections: SECTIONS.map(id => ({ id, shown: (row.sections as string[]).includes(id), count: counts[id] })),
    simulated: data.simulated,
    measuredAt: data.measuredAt,
    origin: row.origin,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

// ───────────── Document ─────────────

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[char]!)

/** Mise en forme simple des textes libres : paragraphes, listes, gras. Tout le reste est échappé. */
function rich(source: string): string {
  const inline = (text: string) => esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  const html: string[] = []
  let items: string[] = []
  let lines: string[] = []
  const flush = () => {
    if (lines.length) html.push(`<p>${lines.join('<br>')}</p>`)
    if (items.length) html.push(`<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>`)
    lines = []
    items = []
  }
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    const item = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/)
    if (!line) flush()
    else if (item) {
      if (lines.length) flush()
      items.push(inline(item[1]!))
    }
    else {
      if (items.length) flush()
      lines.push(inline(line.replace(/^#+\s*/, '')))
    }
  }
  flush()
  return html.join('')
}

const shownFigures = (data: ReportData) => data.figures.filter(figure => figure.value || figure.previous).slice(0, 9)

function formatValue(language: string, value: number | null, format: Format): string {
  if (value === null) return '—'
  const intl = intlOf(language)
  return format === 'rate' ? value.toLocaleString(intl, { style: 'percent', maximumFractionDigits: 0 }) : value.toLocaleString(intl, { maximumFractionDigits: 1 })
}

export async function reportHtml(id: string): Promise<{ html: string, title: string }> {
  const row = await db().report.findUniqueOrThrow({ where: { id } })
  return { html: renderReport(row, await reportBrand()), title: `${row.title} - ${dataOf(row).business}` }
}

/** Exemple de rapport avec une marque pas encore enregistrée : le même moteur que les vrais, avec des chiffres inventés. */
export function brandPreview(input: Record<string, unknown>, language: string): string {
  const lang = contentLocale(language)
  const brand = cleanBrand(input)
  const { from, to } = periodRange('last_month')
  const before = previousRange(from, to, to)
  const none = { missions: [], tasks: [], content: [], emails: [], goals: [], indicators: [], decisions: [], cost: { spent: 0, runs: 0 }, auto: { intro: '', next: '' } }
  const figure = (id: string, value: number, previous: number) => ({ id, format: 'number' as Format, value, previous })
  const data: ReportData = {
    ...none,
    business: tl(lang, 'reports.sampleClient'),
    measuredAt: to.toISOString(),
    until: to.toISOString(),
    simulated: false,
    previous: { from: before.from.toISOString(), to: before.to.toISOString() },
    figures: [figure('posts_published', 8, 5), figure('emails_sent', 24, 20), figure('prospects_found', 12, 9)],
    pipeline: { counts: { new: 6, contacted: 4, discussion: 2, customer: 1, lost: 0 }, won: [], talking: [] },
  }
  const now = new Date()
  return renderReport({ id: '', businessId: '', title: defaultTitle(lang, from, to), language: lang, periodFrom: from, periodTo: to, intro: introOf(lang, data, from, to), next: '', author: brand.name, sections: ['figures', 'pipeline'], data, origin: 'user', createdAt: now, updatedAt: now }, brand)
}

function renderReport(row: ReportRow, brand: ReportBrand): string {
  const data = dataOf(row)
  const lang = contentLocale(row.language)
  const say = (key: string, params?: Record<string, unknown>) => esc(tl(lang, `reports.doc.${key}`, params))
  const number = (value: number) => value.toLocaleString(intlOf(lang), { maximumFractionDigits: 1 })
  const more = (total: number) => (total > MAX_ROWS ? `<p class="note">${say('more', { n: number(total - MAX_ROWS) })}</p>` : '')
  const table = (head: string[], rows: string[][], total: number) => `<table><thead><tr>${head.map(cell => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${rows.map(cells => `<tr>${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>${more(total)}`
  /** Cellule courte (canal, date) : jamais coupée en deux lignes. */
  const short = (text: string) => `<span class="short">${esc(text)}</span>`
  const chips = (items: (string | false | null)[]) => items.filter(Boolean).join(' <span class="dot">·</span> ')

  const results = (item: { kind: string, metrics: Metrics | null }) => {
    const m = item.metrics
    if (!m) return `<span class="soft">${say('pending')}</span>`
    const count = (key: string, value: number | null | undefined) => typeof value === 'number' && say(`metrics.${key}.${(lang === 'fr' ? value < 2 : value === 1) ? 'one' : 'many'}`, { n: number(value) })
    const ctr = ctrOf(m)
    return chips(item.kind === 'page'
      ? [count('clicks', m.clicks), count('impressions', m.impressions), ctr !== null && say('metrics.ctr', { n: formatValue(lang, ctr, 'rate') }), typeof m.position === 'number' && say('metrics.position', { n: number(m.position) }), count('leads', m.leads || null)]
      : [count('impressions', m.impressions), count('interactions', interactions(m)), count('clicks', m.clicks || null), count('leads', m.leads || null)]) || '—'
  }
  const reply = (m: Metrics | null) => (!m ? `<span class="soft">${say('pending')}</span>` : m.meeting ? `<span class="good">${say('email.meeting')}</span>` : m.replied ? `<span class="${m.sentiment === 'negative' ? 'soft' : 'good'}">${say(`email.${m.sentiment ?? 'replied'}`)}</span>` : `<span class="soft">${say('email.none')}</span>`)

  const body: Record<Section, () => string> = {
    figures: () => `<div class="grid">${shownFigures(data).map((figure) => {
      const change = figure.previous === null || figure.value === null ? 0 : figure.value - figure.previous
      const trend = figure.previous === null ? '' : `<p class="trend ${change > 0 ? 'up' : change < 0 ? 'down' : ''}">${change > 0 ? '▲' : change < 0 ? '▼' : '='} <span>${say('against', { value: formatValue(lang, figure.previous, figure.format) })}</span></p>`
      return `<div class="figure"><p class="value">${formatValue(lang, figure.value, figure.format)}</p><p class="name">${say(`figures.${figure.id}`)}</p>${trend}</div>`
    }).join('')}</div>${data.previous ? `<p class="note">${say('compared', { range: rangeLabel(lang, new Date(data.previous.from), new Date(data.previous.to)) })}</p>` : ''}`,
    work: () => [
      ...data.missions.slice(0, MAX_ROWS).map(mission => `<article><h3>${esc(mission.title)} <time>${esc(shortDate(lang, mission.at))}</time></h3>${mission.steps.length ? `<p>${chips(mission.steps.map(esc))}</p>` : ''}</article>`),
      more(data.missions.length),
      data.tasks.length ? `<h3>${say('tasks')}</h3><ul>${data.tasks.slice(0, MAX_ROWS).map(task => `<li>${esc(task.title)} <time>${esc(shortDate(lang, task.at))}</time></li>`).join('')}</ul>${more(data.tasks.length)}` : '',
    ].join(''),
    content: () => table([say('cols.title'), say('cols.channel'), say('cols.date'), say('cols.results')], data.content.slice(0, MAX_ROWS).map(item => [esc(item.title), short(item.channel), short(shortDate(lang, item.at)), results(item)]), data.content.length),
    emails: () => table([say('cols.email'), say('cols.date'), say('cols.answer')], data.emails.slice(0, MAX_ROWS).map(item => [esc(item.title), short(shortDate(lang, item.at)), reply(item.metrics)]), data.emails.length),
    pipeline: () => {
      const entries = Object.entries(data.pipeline.counts).filter(([stage, n]) => n || stage !== 'lost')
      const top = Math.max(1, ...entries.map(([, n]) => n))
      const names = (key: string, list: string[]) => (list.length ? `<p><strong>${say(key)}</strong> ${esc(new Intl.ListFormat(intlOf(lang), { type: 'conjunction' }).format(list.slice(0, 12)))}${list.length > 12 ? '…' : ''}</p>` : '')
      return `<p class="note">${say('situation', { date: dateLabel(lang, data.measuredAt) })}</p><div class="bars">${entries.map(([stage, n]) => `<div class="bar"><span>${say(`stages.${stage}`)}</span><i><b style="width:${Math.round(n / top * 100)}%"></b></i><em>${number(n)}</em></div>`).join('')}</div>${names('won', data.pipeline.won)}${names('talking', data.pipeline.talking)}`
    },
    goals: () => {
      const goals = data.goals.map((goal) => {
        const target = goal.targetValue === null ? esc(goal.target) : goal.format === 'rate' ? `${number(goal.targetValue)} %` : number(goal.targetValue)
        const state = goal.current === null ? (goal.target ? `${say('target')} ${target}` : '') : `${formatValue(lang, goal.current, goal.format)}${target ? ` / ${target}` : ''}`
        return `<div class="goal"><div><strong>${esc(goal.name)}</strong><span>${chips([state, `<span class="${goal.status === 'achieved' || goal.status === 'on_track' ? 'good' : goal.status === 'late' || goal.status === 'behind' ? 'warn' : 'soft'}">${say(`goalStatus.${goal.status}`)}</span>`])}</span></div>${goal.progress === null ? '' : `<i><b style="width:${Math.round(goal.progress * 100)}%"></b></i>`}</div>`
      }).join('')
      const indicators = data.indicators.length ? table([say('cols.indicator'), say('cols.value'), say('cols.before')], data.indicators.map(i => [esc(i.name), `${number(i.value)}${i.metric ? ` <span class="soft">${esc(i.metric)}</span>` : ''}`, i.previous === null ? '—' : number(i.previous)]), data.indicators.length) : ''
      return `<p class="note">${say('situation', { date: dateLabel(lang, data.measuredAt) })}</p>${goals}${indicators}`
    },
    decisions: () => `<ul>${data.decisions.slice(0, MAX_ROWS).map(item => `<li><strong>${esc(item.title)}</strong> <time>${esc(shortDate(lang, item.at))}</time>${item.decision ? `<br>${esc(item.decision)}` : ''}</li>`).join('')}</ul>${more(data.decisions.length)}`,
    next: () => rich(row.next),
    cost: () => `<p>${say('cost', { amount: data.cost.spent.toLocaleString(intlOf(lang), { style: 'currency', currency: 'USD' }), n: number(data.cost.runs) })}</p>`,
  }
  const counts = contents(row)
  const sections = SECTIONS.filter(id => (row.sections as string[]).includes(id) && counts[id] > 0)
    .map(id => `<section class="${id}"><h2>${say(`sections.${id}`)}</h2>${body[id]()}</section>`).join('')
  const palette = brand.color ? `--accent:${brand.color};--ink:${readable(brand.color)};--bar:${brand.color}` : '--accent:#2b41ea;--ink:#2b41ea;--bar:#3f5ff5'
  const mark = brand.logo ? `<img class="logo" src="${esc(brand.logo)}" alt="${esc(brand.name)}">` : brand.name ? `<p class="agency">${esc(brand.name)}</p>` : ''
  // À sa marque, le document ne cite plus Operia : c'est celui de l'agence.
  const signature = mark || brand.contact ? chips([esc(brand.name), esc(brand.contact)]) : say('footer')
  const credit = chips([row.author ? say('by', { name: row.author }) : null, say('measured', { date: dateLabel(lang, data.measuredAt) })])

  return `<!DOCTYPE html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(`${row.title} - ${data.business}`)}</title>
<style>:root{${palette}}${STYLE}</style>
</head>
<body>
<main>
<header>${mark}<p class="eyebrow">${esc(row.title)}</p><h1>${esc(data.business)}</h1><p class="period">${esc(rangeLabel(lang, row.periodFrom, new Date(data.until)))}</p><p class="credit">${credit}</p></header>
${data.simulated ? `<p class="banner">${say('simulated')}</p>` : ''}
${row.intro.trim() ? `<div class="intro">${rich(row.intro)}</div>` : ''}
${sections || `<p class="soft">${say('empty')}</p>`}
${signature ? `<footer>${signature}</footer>` : ''}
</main>
</body>
</html>`
}

const STYLE = `
*{box-sizing:border-box;margin:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{background:#fff;color:#1b2333;font:14px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,"Noto Sans","Noto Sans Arabic",Tahoma,sans-serif}
main{max-width:820px;margin:0 auto;padding:44px 40px}
header{border-bottom:3px solid var(--accent);padding-bottom:20px;margin-bottom:22px}
.logo{display:block;width:auto;height:56px;max-width:260px;object-fit:contain;object-position:left center;margin-bottom:26px}
[dir=rtl] .logo{object-position:right center}
.agency{font-size:18px;font-weight:650;margin-bottom:22px}
.eyebrow{color:var(--ink);font-weight:600;font-size:13px}
h1{font-size:30px;line-height:1.2;margin:4px 0 2px;letter-spacing:-.01em;overflow-wrap:anywhere}
[dir=rtl] h1{letter-spacing:0}
.period{font-size:16px;color:#4a5568}
.credit{margin-top:10px;font-size:12px;color:#5b6678}
.banner{background:#fff4dc;border:1px solid #f0cf86;color:#6b4a00;border-radius:8px;padding:9px 13px;font-size:12.5px;margin-bottom:20px}
.intro{font-size:15.5px;margin-bottom:8px}
.intro p+p,.next p+p{margin-top:8px}
section{margin-top:30px}
h2{font-size:17px;margin-bottom:12px;break-after:avoid}
h3{font-size:14px;margin:14px 0 2px;break-after:avoid}
time{color:#5b6678;font-weight:400;font-size:12px;white-space:nowrap;margin-inline-start:6px}
ul{padding-inline-start:20px}
li{margin:4px 0}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.figure{border:1px solid #dfe4ee;border-radius:10px;padding:13px 15px;break-inside:avoid}
.value{font-size:25px;font-weight:650;line-height:1.15}
.name{font-size:12.5px;color:#4a5568;margin-top:3px}
.trend{font-size:12px;margin-top:6px;color:#5b6678}
.up{color:#0b7a4b}.down{color:#a35200}.trend span{color:#5b6678}
.note{font-size:12px;color:#5b6678;margin-top:8px}
article{break-inside:avoid;padding:10px 0;border-top:1px solid #e8ecf3}
article:first-of-type{border-top:0;padding-top:0}
article h3{margin-top:0}
article p{color:#384358}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}
th{text-align:start;font-weight:600;color:#5b6678;font-size:12px;padding:6px 8px;border-bottom:1.5px solid #cfd6e4}
td{padding:8px;border-bottom:1px solid #e8ecf3;vertical-align:top;overflow-wrap:anywhere}
th:first-child,td:first-child{padding-inline-start:0}
tr{break-inside:avoid}
thead{display:table-header-group}
.short{white-space:nowrap}
.dot{color:#aab3c3}
.soft{color:#5b6678}.good{color:#0b7a4b}.warn{color:#a35200}
.bars{margin:10px 0 12px}
.bar{display:grid;grid-template-columns:140px 1fr 44px;gap:12px;align-items:center;margin:7px 0;font-size:13px}
i{display:block;height:9px;border-radius:9px;background:#e9edf5;overflow:hidden}
i b{display:block;height:100%;border-radius:9px;background:var(--bar)}
.bar em{font-style:normal;font-weight:600;text-align:end}
.goal{padding:9px 0;break-inside:avoid}
.goal div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 14px;margin-bottom:5px;font-size:13.5px}
.goal+table{margin-top:14px}
footer{margin-top:40px;padding-top:12px;border-top:1px solid #dfe4ee;font-size:11.5px;color:#5b6678}
@media (max-width:560px){main{padding:26px 18px}.grid{grid-template-columns:repeat(2,1fr)}.bar{grid-template-columns:96px 1fr 34px}h1{font-size:25px}}
@page{size:A4;margin:15mm 14mm 16mm;@bottom-center{content:counter(page) " / " counter(pages);font:9px "Segoe UI",system-ui,sans-serif;color:#5b6678}}
@media print{main{max-width:none;padding:0}.grid{grid-template-columns:repeat(3,1fr)}}
`
