import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { intlLocale, keyOf, tr, trOr } from '~/i18n'

marked.setOptions({ gfm: true, breaks: true })

/** Markdown → HTML assaini (les livrables d'agents peuvent contenir du contenu web). */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source ?? '', { async: false }) as string
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] })
}

// ───────────── Dates, nombres, coûts — selon la langue de l'interface ─────────────

export function formatDate(value: string | Date | null | undefined, withTime = true): string {
  if (!value) return '—'
  const date = new Date(value)
  return date.toLocaleString(intlLocale(), withTime
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Jour et mois, avec l'année seulement si ce n'est pas l'année en cours. */
export function formatDay(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

export function timeAgo(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000)
  if (seconds < 60) return tr('time.justNow')
  if (seconds < 3600) return tr('time.minutesAgo', { n: Math.floor(seconds / 60) })
  if (seconds < 86_400) return tr('time.hoursAgo', { n: Math.floor(seconds / 3600) })
  if (seconds < 7 * 86_400) return tr('time.daysAgo', { n: Math.floor(seconds / 86_400) })
  return formatDay(value)
}

export function formatNumber(value: number, digits = 1): string {
  return value.toLocaleString(intlLocale(), { maximumFractionDigits: digits })
}

export function formatCost(value: number | null | undefined): string {
  const cost = value ?? 0
  const currency = (n: number) => n.toLocaleString(intlLocale(), { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (cost > 0 && cost < 0.01) return `< ${currency(0.01)}`
  return currency(cost)
}

/** Montant dans la devise du fournisseur (un compte DeepSeek peut être en yuans). */
export function formatMoney(value: number, currency = 'USD'): string {
  return value.toLocaleString(intlLocale(), { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Montant précis (tarifs, coût d'une exécution) : trois chiffres significatifs sous 1 $. */
export function formatUnitPrice(value: number | null | undefined): string {
  const amount = value ?? 0
  const options: Intl.NumberFormatOptions = amount > 0 && amount < 1
    ? { style: 'currency', currency: 'USD', maximumSignificantDigits: 3 }
    : { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }
  return amount.toLocaleString(intlLocale(), options)
}

export function formatTokens(value: number | null | undefined): string {
  const tokens = value ?? 0
  if (tokens >= 1_000_000) return `${formatNumber(tokens / 1_000_000)} M`
  if (tokens >= 1000) return `${formatNumber(tokens / 1000)} k`
  return String(tokens)
}

export function formatDuration(ms: number | null | undefined): string {
  const value = ms ?? 0
  if (value < 1000) return `${value} ms`
  if (value < 60_000) return `${formatNumber(value / 1000)} s`
  return `${Math.floor(value / 60_000)} min ${Math.round((value % 60_000) / 1000)} s`
}

// ───────────── Libellés traduits à partir des identifiants ─────────────

export type Tone = 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'violet'

export const STATUS_TONES: Record<string, Tone> = {
  proposed: 'amber',
  approved: 'blue',
  running: 'blue',
  done: 'green',
  failed: 'red',
  cancelled: 'gray',
  todo: 'gray',
  in_progress: 'blue',
  review: 'amber',
  pending: 'amber',
  rejected: 'red',
  revising: 'blue',
  revised: 'gray',
  executed: 'green',
  done_manually: 'green',
  new: 'blue',
  accepted: 'green',
  dismissed: 'gray',
  scanned: 'green',
  draft: 'gray',
  discovery: 'amber',
  validation: 'amber',
  configuration: 'amber',
  active: 'green',
  available: 'gray',
  connected: 'green',
  error: 'red',
  answered: 'green',
  skipped: 'gray',
  waiting: 'amber',
  queued: 'gray',
}

/** Couleurs d'un budget selon son état. */
export const BUDGET_TONES: Record<string, { text: string, bar: string, badge: Tone }> = {
  none: { text: '', bar: 'bg-brand-500', badge: 'gray' },
  ok: { text: '', bar: 'bg-emerald-500', badge: 'green' },
  alert: { text: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-500', badge: 'amber' },
  reached: { text: 'text-red-600 dark:text-red-400', bar: 'bg-red-500', badge: 'red' },
}

export const statusLabel = (status: string) => trOr(`status.${keyOf(status)}`, status)
export const purposeLabel = (purpose: string) => trOr(`purpose.${keyOf(purpose)}`, purpose)
export const eventLabel = (type: string) => trOr(`events.${keyOf(type)}`, type)
export const departmentLabel = (id: string) => trOr(`departments.${keyOf(id)}.label`, id)
export const tierLabel = (id: string) => trOr(`tiers.${keyOf(id)}.label`, id)
export const levelLabel = (id: string) => trOr(`levels.${keyOf(id)}.label`, id)
export const entityTypeLabel = (type: string, plural = false) => trOr(`entityTypes.${keyOf(type)}.${plural ? 'plural' : 'label'}`, type)
export const sectionTitle = (id: string) => trOr(`sections.${keyOf(id)}.title`, id)
export const approvalTypeLabel = (type: string) => trOr(`approvalTypes.${keyOf(type)}`, type)
export const hookEventLabel = (event: string) => trOr(`hookEvents.${keyOf(event)}`, event)
export const hookActionLabel = (action: string) => trOr(`hookActions.${keyOf(action)}.label`, action)
export const toolLabel = (name: string, fallback = name) => trOr(`tools.${keyOf(name)}.label`, fallback)
export const connectorCategoryLabel = (category: string) => trOr(`connectorCategories.${category}`, category)
export const languageLabel = (code: string) => trOr(`languages.${keyOf(code)}`, code)

/** Noms des agents du business affiché (identifiant → nom), tenus à jour par trackAssist(). */
export const agentNames = reactive<Record<string, string>>({})

/** Noms des compétences du business affiché (identifiant → nom), chargés avec les agents. */
export const skillNames = reactive<Record<string, string>>({})
export const skillLabel = (slug: string) => skillNames[slug] ?? slug
export const agentLabel = (slug: string) => agentNames[slug] ?? slug

/** Origine d'un élément (« builtin », « agent:lead-researcher »…) en libellé lisible. */
export function originLabel(origin: string): string {
  // Une personne : son nom, « vous » s'il s'agit de soi ; idem pour son assistant.
  if (/^(user|mcp)(:|$)/.test(origin)) {
    const name = authorName(origin)
    if (origin.startsWith('user')) return name || tr('origins.user')
    return name ? tr('origins.mcpOf', { name }) : tr('origins.mcp')
  }
  if (origin.startsWith('client:')) return tr('origins.client', { name: origin.slice(7) })
  if (origin.startsWith('agent:')) return agentNames[origin.slice(6)] ?? origin.slice(6)
  if (origin.startsWith('hook:')) return tr('origins.hook')
  return trOr(`origins.${keyOf(origin)}`, origin)
}

/** Valeur d'un indicateur ou d'un objectif : nombre entier, taux (fraction 0-1), décimal ou valeur saisie. */
export function formatMeasure(value: number | null | undefined, format: string): string {
  if (value === null || value === undefined) return '—'
  if (format === 'rate') return value.toLocaleString(intlLocale(), { style: 'percent', maximumFractionDigits: 0 })
  if (format === 'count') return formatNumber(value, 0)
  return formatNumber(value, 2)
}

/** Résultats réels d'un modèle : écart à la moyenne de vos résultats et nombre de résultats comparables. */
export function resultsText(t: (key: string, params?: Record<string, unknown>) => string, results: { verdict: string, lift: number, n: number }): string {
  const gap = `${results.lift >= 1 ? '+' : '−'}${Math.round(Math.abs(results.lift - 1) * 100)}`
  return t(`routingPanel.results.${results.verdict}`, { gap, n: results.n, min: 10 })
}
