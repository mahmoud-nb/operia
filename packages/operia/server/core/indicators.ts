import { db } from './db'
import { emit } from './bus'
import { catalog } from './catalog'
import { fail, LOCALES } from './i18n'
import { interactions, meanKnown, type Metrics } from './outcomes'
import { pipelineStats, type PipelineStats } from './pipeline'
import { maintenance } from './transfer'

// Objectifs et indicateurs mesurés à partir des faits.
//
// Un indicateur (entité « kpi ») est soit relié à une mesure automatique, calculée à
// partir de ce qu'Operia sait déjà (étapes du pipeline, prospects, emails et
// publications réalisés, résultats mesurés), soit saisi : par l'utilisateur, par
// l'orchestrateur quand l'utilisateur lui donne un chiffre, ou par un assistant
// externe (MCP). Un objectif (entité « goal ») est relié à une mesure ou à un
// indicateur, avec une cible chiffrée et une échéance : sa progression se met à jour
// seule, et l'écart au rythme attendu alimente les conseils.

export const MEASURES = {
  customers_won: { kind: 'count' },
  prospects_found: { kind: 'count' },
  prospects_qualified: { kind: 'count' },
  prospects_contacted: { kind: 'count' },
  meetings: { kind: 'count' },
  emails_sent: { kind: 'count' },
  posts_published: { kind: 'count' },
  pages_published: { kind: 'count' },
  reply_rate: { kind: 'rate' },
  post_engagement: { kind: 'average' },
  pipeline_active: { kind: 'snapshot' },
  close_rate: { kind: 'snapshot-rate' },
} as const

export type MeasureKey = keyof typeof MEASURES
export const MEASURE_KEYS = Object.keys(MEASURES) as MeasureKey[]
export const PERIODS = { week: 7, month: 30, quarter: 90 } as const
export type Period = keyof typeof PERIODS

/** Format d'affichage : nombre entier, taux (fraction 0-1), décimal, valeur saisie (unité libre). */
export type Format = 'count' | 'rate' | 'decimal' | 'manual'

const DAY = 86_400_000
const SERIES = 6
const QUALIFIED_SCORE = 70

const isMeasure = (value: unknown): value is MeasureKey => typeof value === 'string' && value in MEASURES
const isPeriod = (value: unknown): value is Period => typeof value === 'string' && value in PERIODS
const formatOf = (measure: MeasureKey): Format => {
  const kind = MEASURES[measure].kind
  return kind === 'rate' || kind === 'snapshot-rate' ? 'rate' : kind === 'average' ? 'decimal' : 'count'
}
const windowed = (measure: MeasureKey) => !MEASURES[measure].kind.startsWith('snapshot')

// ───────────── Faits ─────────────

interface Facts {
  changes: { entityId: string, to: string, createdAt: Date }[]
  prospects: { createdAt: Date, score: number | null }[]
  outcomes: { kind: string, status: string, metrics: Metrics, createdAt: Date, measuredAt: Date | null }[]
  pipeline: PipelineStats
}

async function loadFacts(businessId: string): Promise<Facts> {
  const [changes, prospects, outcomes, pipeline] = await Promise.all([
    db().stageChange.findMany({ where: { businessId }, select: { entityId: true, to: true, createdAt: true } }),
    db().entity.findMany({ where: { businessId, type: 'prospect' }, select: { createdAt: true, data: true } }),
    db().outcome.findMany({ where: { businessId }, select: { kind: true, status: true, metrics: true, createdAt: true, measuredAt: true } }),
    pipelineStats(businessId),
  ])
  return {
    changes,
    prospects: prospects.map(p => ({ createdAt: p.createdAt, score: typeof (p.data as any)?.score === 'number' ? (p.data as any).score : null })),
    outcomes: outcomes.map(o => ({ ...o, metrics: (o.metrics ?? {}) as Metrics })),
    pipeline,
  }
}

const inside = (date: Date | null | undefined, from: Date, to: Date) => Boolean(date) && date!.getTime() >= from.getTime() && date!.getTime() < to.getTime()
const distinct = (items: { entityId: string }[]) => new Set(items.map(i => i.entityId)).size

/** Valeur d'une mesure sur la fenêtre [from, to). null : pas de donnée (taux sans dénominateur). */
function compute(facts: Facts, measure: MeasureKey, from: Date, to: Date): number | null {
  const stage = (name: string) => distinct(facts.changes.filter(c => c.to === name && inside(c.createdAt, from, to)))
  const measured = (kind: string) => facts.outcomes.filter(o => o.kind === kind && o.status === 'measured' && inside(o.measuredAt, from, to))
  switch (measure) {
    case 'customers_won': return stage('customer')
    case 'prospects_contacted': return stage('contacted')
    case 'prospects_found': return facts.prospects.filter(p => inside(p.createdAt, from, to)).length
    case 'prospects_qualified': return facts.prospects.filter(p => inside(p.createdAt, from, to) && (p.score ?? 0) >= QUALIFIED_SCORE).length
    case 'meetings': return measured('email').filter(o => o.metrics.meeting).length
    case 'emails_sent': return facts.outcomes.filter(o => o.kind === 'email' && inside(o.createdAt, from, to)).length
    case 'posts_published': return facts.outcomes.filter(o => o.kind === 'publication' && inside(o.createdAt, from, to)).length
    case 'pages_published': return facts.outcomes.filter(o => o.kind === 'page' && inside(o.createdAt, from, to)).length
    case 'reply_rate': {
      const emails = measured('email')
      return emails.length ? emails.filter(o => o.metrics.replied).length / emails.length : null
    }
    case 'post_engagement': {
      const average = meanKnown(measured('publication').map(o => interactions(o.metrics)))
      return average === null ? null : Math.round(average * 10) / 10
    }
    case 'pipeline_active': return facts.pipeline.counts.contacted + facts.pipeline.counts.discussion
    case 'close_rate': return facts.pipeline.rates.close
  }
}

/** Valeur de la fenêtre glissante qui se termine à `end`, et des fenêtres précédentes. */
function rolling(facts: Facts, measure: MeasureKey, period: Period, end = new Date()) {
  if (!windowed(measure)) {
    const value = compute(facts, measure, new Date(0), end)
    return { value, previous: null, series: [value] }
  }
  const span = PERIODS[period] * DAY
  const series: (number | null)[] = []
  for (let i = SERIES - 1; i >= 0; i--) {
    const to = new Date(end.getTime() - i * span)
    series.push(compute(facts, measure, new Date(to.getTime() - span), to))
  }
  return { value: series.at(-1) ?? null, previous: series.at(-2) ?? null, series }
}

// ───────────── Chiffres d'une période (rapports) ─────────────

const FIGURES = ['customers_won', 'meetings', 'prospects_found', 'prospects_contacted', 'emails_sent', 'reply_rate', 'posts_published', 'pages_published', 'interactions'] as const

/** Interactions relevées sur les publications mesurées dans la fenêtre. */
const engagement = (facts: Facts, from: Date, to: Date) => facts.outcomes
  .filter(o => o.kind === 'publication' && o.status === 'measured' && inside(o.measuredAt, from, to))
  .reduce((sum, o) => sum + (interactions(o.metrics) ?? 0), 0)

/** Mesures sur une période, comparées à une période antérieure (null : pas de comparaison). */
export async function periodFigures(businessId: string, period: { from: Date, to: Date }, before: { from: Date, to: Date } | null): Promise<{ id: string, format: Format, value: number | null, previous: number | null }[]> {
  const facts = await loadFacts(businessId)
  const measure = (id: (typeof FIGURES)[number], { from, to }: { from: Date, to: Date }) => (id === 'interactions' ? engagement(facts, from, to) : compute(facts, id, from, to))
  return FIGURES.map(id => ({ id, format: id === 'interactions' ? 'count' : formatOf(id), value: measure(id, period), previous: before ? measure(id, before) : null }))
}

// ───────────── Activité semaine par semaine ─────────────

const WEEKS = 8
export const TRENDS = ['prospects_found', 'emails_sent', 'posts_published', 'interactions', 'customers_won'] as const

/** Huit dernières semaines, la plus récente en dernier : ce qui a été fait et ce que cela a donné. */
export async function weeklyTrends(businessId: string) {
  const facts = await loadFacts(businessId)
  const now = Date.now()
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const to = new Date(now - (WEEKS - 1 - i) * 7 * DAY)
    return { from: new Date(to.getTime() - 7 * DAY), to }
  })
  return {
    weeks: weeks.map(({ from, to }) => ({ from: from.toISOString(), to: to.toISOString() })),
    series: TRENDS.map(id => ({ id, values: weeks.map(({ from, to }) => (id === 'interactions' ? engagement(facts, from, to) : compute(facts, id, from, to) ?? 0)) })),
    funnel: { total: facts.prospects.length, ...facts.pipeline.reached },
  }
}

// ───────────── Indicateurs ─────────────

type EntityRow = { id: string, businessId: string, name: string, summary: string, origin: string, createdAt: Date, data: unknown }
const dataOf = (entity: { data: unknown }) => (entity.data ?? {}) as Record<string, any>

/**
 * Indicateurs créés par un template avant que les mesures existent : on retrouve la
 * mesure prévue par le template d'après le nom (dans l'une des langues du catalogue).
 */
async function templateMeasure(template: string, name: string): Promise<{ measure: MeasureKey, period: Period } | null> {
  for (const lang of LOCALES) {
    const kpis = (await catalog(lang)).templates.find(t => t.id === template)?.kpis ?? []
    const kpi = kpis.find(k => k.name === name)
    if (kpi) return isMeasure(kpi.measure) ? { measure: kpi.measure, period: isPeriod(kpi.period) ? kpi.period : 'month' } : null
  }
  return null
}

export interface Indicator {
  id: string
  name: string
  summary: string
  metric: string
  measure: MeasureKey | null
  period: Period
  source: 'auto' | 'manual'
  format: Format
  value: number | null
  previous: number | null
  /** Date de la dernière valeur saisie (indicateur saisi). */
  at: Date | null
  series: (number | null)[]
  values: { id: string, value: number, at: Date, source: string, note: string }[]
  /** Indicateur saisi sans valeur récente (plus d'une période et demie). */
  stale: boolean
  /** Relevé automatiquement par les connecteurs (indicateur saisi), avec l'endroit où trouver le chiffre. */
  collect: boolean
  collectHint: string
  collectedAt: string | null
}

async function describeIndicators(businessId: string, facts: Facts): Promise<Indicator[]> {
  const [business, entities] = await Promise.all([
    db().business.findUniqueOrThrow({ where: { id: businessId }, select: { template: true } }),
    // Créés d'affilée, plusieurs peuvent avoir la même date : l'identifiant garde l'ordre de création.
    db().entity.findMany({ where: { businessId, type: 'kpi', status: { not: 'archived' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { values: { orderBy: { at: 'desc' }, take: 24 } } }),
  ])
  const list: Indicator[] = []
  for (const entity of entities) {
    let data = dataOf(entity)
    if (data.measure === undefined && entity.origin === 'template') {
      const found = await templateMeasure(business.template, entity.name)
      data = { ...data, measure: found?.measure ?? null, ...(found ? { period: found.period } : {}) }
      await db().entity.update({ where: { id: entity.id }, data: { data: data as never } })
    }
    const measure = isMeasure(data.measure) ? data.measure : null
    const period: Period = isPeriod(data.period) ? data.period : 'month'
    const values = entity.values.map(v => ({ id: v.id, value: v.value, at: v.at, source: v.source, note: v.note }))
    const base = { id: entity.id, name: entity.name, summary: entity.summary, metric: String(data.metric ?? ''), period, values, collect: Boolean(data.collect), collectHint: String(data.collectHint ?? ''), collectedAt: typeof data.collectedAt === 'string' ? data.collectedAt : null }
    if (measure) {
      const r = rolling(facts, measure, period)
      list.push({ ...base, measure, source: 'auto', format: formatOf(measure), value: r.value, previous: r.previous, at: null, series: r.series, stale: false })
    }
    else {
      const last = values[0]
      list.push({
        ...base,
        measure: null,
        source: 'manual',
        format: 'manual',
        value: last?.value ?? null,
        previous: values[1]?.value ?? null,
        at: last?.at ?? null,
        series: values.slice(0, SERIES).map(v => v.value).reverse(),
        stale: !last || last.at.getTime() < Date.now() - PERIODS[period] * 1.5 * DAY,
      })
    }
  }
  return list
}

// ───────────── Objectifs ─────────────

export interface GoalLink {
  measure: MeasureKey | null
  /** Objectif suivi par un indicateur (saisi ou automatique). */
  kpiId: string | null
  /** Objectif de rythme (« 2 publications par semaine ») : fenêtre glissante. Sinon cumul depuis le début. */
  period: Period | null
  targetValue: number | null
  dueDate: string | null
  startAt: string
  /** Lien proposé automatiquement d'après le libellé : à confirmer par l'utilisateur. */
  suggested: boolean
}

export type GoalStatus = 'achieved' | 'on_track' | 'behind' | 'late' | 'no_target' | 'unmeasured'

export interface Goal {
  id: string
  name: string
  summary: string
  metric: string
  target: string
  deadline: string
  link: GoalLink
  format: Format
  current: number | null
  progress: number | null
  /** Part du temps écoulé entre le début et l'échéance. */
  expected: number | null
  status: GoalStatus
  /** Avancement déclaré à la main (objectif non mesurable), en %. */
  manualProgress: number | null
}

const KEYWORDS: [MeasureKey, (text: string) => boolean][] = (() => {
  const any = (...words: string[]) => (text: string) => words.some(w => text.includes(w))
  const prospect = any('prospect', 'lead', 'محتمل')
  return [
    ['reply_rate', any('reply rate', 'response rate', 'taux de réponse', 'معدل الرد', 'نسبة الرد')],
    ['meetings', any('meeting', 'rendez-vous', 'rdv', 'demo', 'démo', 'موعد', 'مواعيد', 'لقاء')],
    ['pages_published', any('article', 'blog', 'landing', 'web page', 'page web', 'pages web', 'مقال', 'مدونة')],
    ['posts_published', any('post', 'publication', 'منشور')],
    ['prospects_qualified', text => prospect(text) && any('qualif', 'مؤهل', 'مؤهَّل')(text)],
    ['prospects_contacted', text => prospect(text) && any('contact', 'تواصل')(text)],
    ['prospects_found', prospect],
    ['emails_sent', any('email', 'e-mail', 'بريد')],
    ['customers_won', any('customer', 'client', 'signed', 'signé', 'contract', 'contrat', 'deal', 'عميل', 'عملاء', 'زبون', 'زبائن')],
  ]
})()

const WEEK = /(per|a|\/)\s*week|weekly|par semaine|\/\s*semaine|hebdo|أسبوع|أسبوعي/
const MONTH = /(per|a|\/)\s*month|monthly|par mois|\/\s*mois|mensuel|شهري|\/\s*شهر|في الشهر/

/** Premier nombre d'un libellé (« 20 prospects », « 1 000 € »). */
function firstNumber(text: string): number | null {
  const match = text.replace(/(\d)[\s  ](?=\d{3}\b)/g, '$1').match(/\d+(?:[.,]\d+)?/)
  return match ? Number(match[0].replace(',', '.')) : null
}

/** Échéance : date explicite, ou durée relative (« 60 days », « 3 mois », « 90 يومًا »). */
function dueDateFrom(deadline: string, start: Date): string | null {
  const text = deadline.trim().toLowerCase()
  if (!text) return null
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    const date = new Date(text)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  const amount = firstNumber(text)
  if (!amount) return null
  const unit = /week|semaine|أسبوع|أسابيع/.test(text) ? 7 : /month|mois|شهر|أشهر/.test(text) ? 30 : /year|an\b|ans\b|année|سنة|عام/.test(text) ? 365 : /day|jour|يوم|أيام/.test(text) ? 1 : 0
  return unit ? new Date(start.getTime() + amount * unit * DAY).toISOString() : null
}

/** Lien proposé d'après le libellé de l'objectif : mesure, rythme, cible et échéance. */
export function suggestLink(goal: { name: string, createdAt: Date, data: unknown }): GoalLink {
  const data = dataOf(goal)
  const text = `${goal.name} ${data.metric ?? ''}`.toLowerCase()
  const measure = KEYWORDS.find(([, match]) => match(text))?.[0] ?? null
  const label = `${text} ${String(data.target ?? '').toLowerCase()}`
  return {
    measure,
    kpiId: null,
    period: measure && MEASURES[measure].kind === 'count' ? (WEEK.test(label) ? 'week' : MONTH.test(label) ? 'month' : null) : null,
    targetValue: firstNumber(String(data.target ?? '')),
    dueDate: dueDateFrom(String(data.deadline ?? ''), goal.createdAt),
    startAt: goal.createdAt.toISOString(),
    suggested: Boolean(measure),
  }
}

function linkOf(goal: { name: string, createdAt: Date, data: unknown }): { link: GoalLink, fresh: boolean } {
  const raw = dataOf(goal).link
  if (!raw || typeof raw !== 'object') return { link: suggestLink(goal), fresh: true }
  return {
    fresh: false,
    link: {
      measure: isMeasure(raw.measure) ? raw.measure : null,
      kpiId: typeof raw.kpiId === 'string' && raw.kpiId ? raw.kpiId : null,
      period: isPeriod(raw.period) ? raw.period : null,
      targetValue: typeof raw.targetValue === 'number' && Number.isFinite(raw.targetValue) ? raw.targetValue : null,
      dueDate: typeof raw.dueDate === 'string' && raw.dueDate ? raw.dueDate : null,
      startAt: typeof raw.startAt === 'string' && raw.startAt ? raw.startAt : goal.createdAt.toISOString(),
      suggested: Boolean(raw.suggested),
    },
  }
}

function evaluate(link: GoalLink, facts: Facts, indicators: Indicator[]): { current: number | null, format: Format } {
  if (link.kpiId) {
    const indicator = indicators.find(i => i.id === link.kpiId)
    return { current: indicator?.value ?? null, format: indicator?.format ?? 'manual' }
  }
  if (!link.measure) return { current: null, format: 'manual' }
  const now = new Date()
  const from = link.period ? new Date(now.getTime() - PERIODS[link.period] * DAY) : new Date(link.startAt)
  return { current: compute(facts, link.measure, from, new Date(now.getTime() + 1)), format: formatOf(link.measure) }
}

async function describeGoals(businessId: string, facts: Facts, indicators: Indicator[]): Promise<{ goals: Goal[], updates: { id: string, data: Record<string, any>, achieved: boolean }[] }> {
  const entities = await db().entity.findMany({ where: { businessId, type: 'goal', status: { not: 'archived' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
  const goals: Goal[] = []
  const updates: { id: string, data: Record<string, any>, achieved: boolean }[] = []
  const now = Date.now()
  for (const entity of entities) {
    const data = dataOf(entity)
    const { link, fresh } = linkOf(entity)
    const { current, format } = evaluate(link, facts, indicators)
    const measured = Boolean(link.measure || link.kpiId)
    // Les taux se comparent en % : une cible de 20 signifie 20 %.
    const comparable = current === null ? null : format === 'rate' ? current * 100 : current
    const progress = measured && comparable !== null && link.targetValue ? Math.max(0, Math.min(1, comparable / link.targetValue)) : null
    const start = new Date(link.startAt).getTime()
    const due = link.dueDate ? new Date(link.dueDate).getTime() : null
    const expected = due && due > start ? Math.max(0, Math.min(1, (now - start) / (due - start))) : null
    // Avancement déclaré par l'utilisateur seulement (l'activation initialise progress à 0).
    const manualProgress = data.progressDeclared && typeof data.progress === 'number' && !measured ? data.progress : null

    let status: GoalStatus
    if (!measured) status = manualProgress !== null && manualProgress >= 100 ? 'achieved' : 'unmeasured'
    else if (!link.targetValue) status = 'no_target'
    // Objectif de rythme : jugé sur la dernière fenêtre, une fois la première écoulée ; jamais « atteint » pour une bonne semaine.
    else if (link.period) {
      const started = now - start >= PERIODS[link.period] * DAY
      status = due && now > due ? ((progress ?? 0) >= 1 ? 'achieved' : 'late') : started && (progress ?? 0) < 0.5 ? 'behind' : 'on_track'
    }
    else if (progress !== null && progress >= 1) status = 'achieved'
    else if (due && now > due) status = 'late'
    // Rythme : seulement pour un cumul (le reste n'avance pas linéairement).
    else if (expected !== null && expected >= 0.25 && !link.period && link.measure && MEASURES[link.measure].kind === 'count' && (progress ?? 0) < expected - 0.15) status = 'behind'
    else status = 'on_track'

    goals.push({
      id: entity.id,
      name: entity.name,
      summary: entity.summary,
      metric: String(data.metric ?? ''),
      target: String(data.target ?? ''),
      deadline: String(data.deadline ?? ''),
      link,
      format,
      current,
      progress,
      expected,
      status,
      manualProgress,
    })

    // Progression conservée sur l'entité : les agents la voient dans leur contexte.
    const percent = progress === null ? data.progress ?? 0 : Math.round(progress * 100)
    const achieved = status === 'achieved' && !data.achievedAt
    if (fresh || percent !== data.progress || achieved || (status !== 'achieved' && data.achievedAt && measured)) {
      updates.push({
        id: entity.id,
        achieved,
        data: { ...data, link, progress: percent, achievedAt: status === 'achieved' ? data.achievedAt ?? new Date().toISOString() : null },
      })
    }
  }
  return { goals, updates }
}

/** Objectifs et indicateurs, calculés à partir des faits ; conserve la progression des objectifs. */
export async function scoreboard(businessId: string) {
  const facts = await loadFacts(businessId)
  const indicators = await describeIndicators(businessId, facts)
  const { goals, updates } = await describeGoals(businessId, facts, indicators)
  for (const update of updates) {
    await db().entity.update({ where: { id: update.id }, data: { data: update.data as never } })
    const goal = goals.find(g => g.id === update.id)!
    if (update.achieved) await emit('goal.achieved', { id: goal.id, name: goal.name, current: goal.current, target: goal.link.targetValue }, { businessId })
  }
  return { goals, indicators }
}

// Recalcul après un fait nouveau (étape du pipeline, résultat mesuré, valeur saisie).
const timers = new Map<string, NodeJS.Timeout>()
export function scheduleScoreboard(businessId: string): void {
  clearTimeout(timers.get(businessId))
  timers.set(businessId, setTimeout(() => {
    timers.delete(businessId)
    if (maintenance()) return scheduleScoreboard(businessId)
    scoreboard(businessId).catch(error => console.error('[indicators]', error))
  }, 1500).unref())
}

// ───────────── Modifications ─────────────

export async function linkIndicator(businessId: string, id: string, input: Record<string, any>) {
  const entity = await db().entity.findFirstOrThrow({ where: { id, businessId, type: 'kpi' } })
  const data = dataOf(entity)
  if (input.measure !== undefined && input.measure !== null && input.measure !== '' && !isMeasure(input.measure)) fail('indicators.invalidMeasure')
  if (input.period !== undefined && !isPeriod(input.period)) fail('indicators.invalidPeriod')
  const next = {
    ...data,
    ...(input.measure !== undefined ? { measure: isMeasure(input.measure) ? input.measure : null } : {}),
    ...(input.period !== undefined ? { period: input.period } : {}),
    ...(typeof input.metric === 'string' ? { metric: input.metric.trim().slice(0, 80) } : {}),
    ...(typeof input.collect === 'boolean' ? { collect: input.collect } : {}),
    ...(typeof input.collectHint === 'string' ? { collectHint: input.collectHint.trim().slice(0, 300) } : {}),
  }
  await db().entity.update({ where: { id }, data: { data: next as never } })
  scheduleScoreboard(businessId)
  return next
}

export async function linkGoal(businessId: string, id: string, input: Record<string, any>) {
  const entity = await db().entity.findFirstOrThrow({ where: { id, businessId, type: 'goal' } })
  const data = dataOf(entity)
  const { link } = linkOf(entity)
  if (input.measure && !isMeasure(input.measure)) fail('indicators.invalidMeasure')
  if (input.period && !isPeriod(input.period)) fail('indicators.invalidPeriod')
  if (input.kpiId) await db().entity.findFirstOrThrow({ where: { id: String(input.kpiId), businessId, type: 'kpi' } })
  const number = (value: unknown) => (value === '' || value === null || value === undefined ? null : Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fail('indicators.invalidTarget'))
  const date = (value: unknown) => {
    if (!value) return null
    const parsed = new Date(String(value))
    return Number.isNaN(parsed.getTime()) ? fail('indicators.invalidDate') : parsed.toISOString()
  }
  const next: GoalLink = {
    measure: input.kpiId ? null : input.measure !== undefined ? (input.measure || null) : link.measure,
    kpiId: input.kpiId !== undefined ? (input.kpiId || null) : (input.measure ? null : link.kpiId),
    period: input.period !== undefined ? (input.period || null) : link.period,
    targetValue: input.targetValue !== undefined ? number(input.targetValue) : link.targetValue,
    dueDate: input.dueDate !== undefined ? date(input.dueDate) : link.dueDate,
    startAt: input.startAt ? date(input.startAt)! : link.startAt,
    suggested: false,
  }
  const declared = input.progress !== undefined && !next.measure && !next.kpiId
  const progress = declared ? Math.max(0, Math.min(100, Math.round(Number(input.progress) || 0))) : data.progress
  await db().entity.update({ where: { id }, data: { data: { ...data, link: next, progress, progressDeclared: declared } as never } })
  scheduleScoreboard(businessId)
  return next
}

export async function recordValue(businessId: string, id: string, input: { value: unknown, at?: unknown, note?: unknown, source?: string }) {
  const entity = await db().entity.findFirstOrThrow({ where: { id, businessId, type: 'kpi' } })
  const value = typeof input.value === 'string' ? Number(input.value.replace(/[\s  ]/g, '').replace(',', '.')) : Number(input.value)
  if (input.value === '' || input.value === null || input.value === undefined || !Number.isFinite(value)) fail('indicators.invalidValue')
  const at = input.at ? new Date(String(input.at)) : new Date()
  if (Number.isNaN(at.getTime())) fail('indicators.invalidDate')
  const row = await db().kpiValue.create({ data: { businessId, entityId: id, value, at, source: input.source ?? 'manual', note: String(input.note ?? '').slice(0, 500) } })
  const actor = input.source === 'mcp' ? 'mcp' : input.source === 'agent' ? 'orchestrator' : input.source === 'connector' ? 'connector' : input.source === 'simulation' ? 'simulation' : 'user'
  await emit('kpi.recorded', { id, name: entity.name, value, at: at.toISOString() }, { businessId, actor })
  return row
}

export async function deleteValue(businessId: string, valueId: string) {
  await db().kpiValue.deleteMany({ where: { id: valueId, businessId } })
  scheduleScoreboard(businessId)
}

/** Indicateur désigné par son nom (phrase de l'utilisateur, assistant externe) : correspondance sûre uniquement. */
export async function findIndicator(businessId: string, text: string) {
  const target = text.trim().toLowerCase()
  if (target.length < 2) return null
  const candidates = await db().entity.findMany({ where: { businessId, type: 'kpi', status: { not: 'archived' } } })
  const exact = candidates.filter(e => e.name.trim().toLowerCase() === target)
  if (exact.length === 1) return exact[0]!
  const partial = candidates.filter((e) => {
    const name = e.name.trim().toLowerCase()
    return name.length >= 3 && (target.includes(name) || name.includes(target))
  })
  return partial.length === 1 ? partial[0]! : null
}

// ───────────── Contexte des agents et conseils ─────────────

const show = (value: number | null, format: Format) => (value === null ? 'n/a' : format === 'rate' ? `${Math.round(value * 100)}%` : `${Math.round(value * 10) / 10}`)

export async function scoreboardBrief(businessId: string): Promise<string> {
  const { goals, indicators } = await scoreboard(businessId)
  const lines: string[] = []
  for (const goal of goals) {
    if (goal.status === 'unmeasured') {
      if (goal.manualProgress) lines.push(`- Goal "${goal.name}": ${goal.manualProgress}% (declared by the user)`)
      continue
    }
    const target = goal.link.targetValue ? ` / ${goal.link.targetValue}${goal.format === 'rate' ? '%' : ''}` : ''
    const due = goal.link.dueDate ? `, due ${goal.link.dueDate.slice(0, 10)}` : ''
    lines.push(`- Goal "${goal.name}": ${show(goal.current, goal.format)}${target}${due} — ${goal.status.replace('_', ' ')}`)
  }
  for (const indicator of indicators) {
    if (indicator.value === null) continue
    const when = indicator.source === 'auto'
      ? (windowed(indicator.measure!) ? ` (last ${PERIODS[indicator.period]} days${indicator.previous !== null ? `, previous ${show(indicator.previous, indicator.format)}` : ''})` : '')
      : ` (${indicator.at?.toISOString().slice(0, 10)}${indicator.metric ? `, ${indicator.metric}` : ''})`
    lines.push(`- Indicator "${indicator.name}": ${show(indicator.value, indicator.format)}${when}`)
  }
  return lines.length ? `## Goals and indicators (measured)\n${lines.join('\n')}` : ''
}

/** Signaux pour les conseils : objectifs en retard, objectifs non mesurés, indicateurs à mettre à jour. */
export async function scoreboardSignals(businessId: string) {
  const { goals, indicators } = await scoreboard(businessId)
  return {
    behind: goals.filter(g => g.status === 'behind'),
    unmeasured: goals.filter(g => g.status === 'unmeasured' && g.manualProgress === null),
    stale: indicators.filter(i => i.source === 'manual' && i.stale),
  }
}
