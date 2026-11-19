import fs from 'node:fs'
import path from 'node:path'
import { db } from './db'
import { emit } from './bus'
import { fail, t, tl } from './i18n'
import { memoryDir } from './paths'

// Business Memory : le cerveau métier.
//  - Connaissance narrative : fichiers Markdown, un par domaine (lisibles, éditables,
//    versionnables avec git).
//  - Connaissance structurée : entités + relations en base (graphe de connaissance).
// Les titres ci-dessous servent aux prompts (en anglais) ; l'interface les traduit
// à partir des identifiants.

export interface Section {
  id: string
  title: string
  hint: string
}

export const SECTIONS: Section[] = [
  { id: 'identity', title: 'Identity & positioning', hint: 'Who the company is, what it promises, to whom, and how it differs.' },
  { id: 'market', title: 'Market & competitors', hint: 'Market size and dynamics, competitors, alternatives, differentiation.' },
  { id: 'offer', title: 'Products, services & pricing', hint: 'Catalogue, features, offers, prices, terms.' },
  { id: 'customers', title: 'Customers & prospects', hint: 'Target segments, typical profiles, needs, current customers, leads.' },
  { id: 'goals', title: 'Business goals', hint: 'Quantified goals, deadlines, tracked indicators.' },
  { id: 'processes', title: 'Internal processes', hint: 'How work gets done: sales, delivery, support, communication rules.' },
  { id: 'resources', title: 'Tools & resources', hint: 'Tools in use, channels, team, budget, available assets.' },
  { id: 'results', title: 'Results & decisions', hint: 'What was tried, what worked, decisions already made.' },
]

export const ENTITY_TYPES: Record<string, { label: string, plural: string, section: string }> = {
  product: { label: 'Product', plural: 'Products', section: 'offer' },
  service: { label: 'Service', plural: 'Services', section: 'offer' },
  offer: { label: 'Offer / pricing', plural: 'Offers & pricing', section: 'offer' },
  feature: { label: 'Feature', plural: 'Features', section: 'offer' },
  segment: { label: 'Target segment', plural: 'Target segments', section: 'customers' },
  customer: { label: 'Customer', plural: 'Customers', section: 'customers' },
  prospect: { label: 'Prospect', plural: 'Prospects', section: 'customers' },
  competitor: { label: 'Competitor', plural: 'Competitors', section: 'market' },
  opportunity: { label: 'Opportunity', plural: 'Opportunities', section: 'market' },
  goal: { label: 'Goal', plural: 'Goals', section: 'goals' },
  kpi: { label: 'Indicator', plural: 'Indicators', section: 'goals' },
  process: { label: 'Process', plural: 'Processes', section: 'processes' },
  tool: { label: 'Tool', plural: 'Tools', section: 'resources' },
  channel: { label: 'Channel', plural: 'Channels', section: 'resources' },
}

// ───────────── Documents Markdown ─────────────

function docPath(code: string, section: string): string {
  if (!SECTIONS.some(s => s.id === section)) fail('errors.unknownSection', { section })
  return path.join(memoryDir(code), `${section}.md`)
}

export function readDoc(code: string, section: string): string {
  const file = docPath(code, section)
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
}

export async function writeDoc(
  business: { id: string, code: string },
  section: string,
  content: string,
  opts: { mode?: 'replace' | 'append', actor?: string, reason?: string } = {},
): Promise<string> {
  const file = docPath(business.code, section)
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const next = opts.mode === 'append' && current.trim()
    ? `${current.trimEnd()}\n\n${content.trim()}\n`
    : `${content.trim()}\n`
  fs.writeFileSync(file, next, 'utf8')
  await emit('memory.updated', { section, mode: opts.mode ?? 'replace', reason: opts.reason ?? '' }, {
    businessId: business.id,
    actor: opts.actor ?? 'user',
  })
  return next
}

export function listDocs(code: string) {
  return SECTIONS.map((section) => {
    const content = readDoc(code, section.id)
    return { ...section, content, length: content.trim().length }
  })
}

// ───────────── Entités & relations ─────────────

export async function saveEntity(
  businessId: string,
  input: { type: string, name: string, summary?: string, data?: Record<string, any>, status?: string },
  origin = 'user',
) {
  const type = input.type.trim().toLowerCase()
  const name = input.name.trim()
  if (!type || !name) fail('errors.entityRequired')

  const existing = await db().entity.findUnique({ where: { businessId_type_name: { businessId, type, name } } })
  if (existing) {
    const merged = { ...(existing.data as Record<string, any>), ...(input.data ?? {}) }
    return db().entity.update({
      where: { id: existing.id },
      data: {
        summary: input.summary?.trim() || existing.summary,
        data: merged as never,
        status: input.status ?? existing.status,
      },
    })
  }

  const entity = await db().entity.create({
    data: { businessId, type, name, summary: input.summary?.trim() ?? '', data: (input.data ?? {}) as never, status: input.status ?? 'active', origin },
  })
  await emit('entity.created', { id: entity.id, type, name, origin }, { businessId, actor: origin })
  // Événements métier dérivés, pratiques pour les hooks.
  if (type === 'product' || type === 'service') await emit('product.added', { id: entity.id, type, name }, { businessId, actor: origin })
  if (type === 'prospect') await emit('prospect.discovered', { id: entity.id, name }, { businessId, actor: origin })
  if (type === 'competitor') await emit('competitor.identified', { id: entity.id, name }, { businessId, actor: origin })
  return entity
}

export async function linkEntities(
  businessId: string,
  from: { type: string, name: string },
  to: { type: string, name: string },
  type: string,
) {
  const [a, b] = await Promise.all([
    db().entity.findUnique({ where: { businessId_type_name: { businessId, type: from.type, name: from.name } } }),
    db().entity.findUnique({ where: { businessId_type_name: { businessId, type: to.type, name: to.name } } }),
  ])
  if (!a || !b || a.id === b.id) return null
  return db().relation.upsert({
    where: { fromId_toId_type: { fromId: a.id, toId: b.id, type } },
    create: { businessId, fromId: a.id, toId: b.id, type },
    update: {},
  })
}

// ───────────── Recherche ─────────────
// Recherche lexicale pondérée : suffisante pour une mémoire d'entreprise (quelques
// dizaines de documents) et sans dépendance. La recherche vectorielle pourra s'y
// ajouter sans changer cette interface. Les lettres arabes sont conservées.

const STOP = new Set([
  'les', 'des', 'une', 'pour', 'avec', 'dans', 'sur', 'par', 'que', 'qui', 'est', 'aux', 'nos', 'notre', 'vos', 'votre', 'ses', 'son', 'ces', 'cette', 'quel', 'quelle', 'quels', 'quelles', 'sont', 'pas', 'plus',
  'the', 'and', 'for', 'with', 'our', 'your', 'are', 'what', 'which', 'this', 'that', 'from', 'how',
  'من', 'في', 'على', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'التي', 'الذي', 'ما', 'هل',
])

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ًͯ-ٟ]/g, '')
    .split(/[^a-z0-9ء-ي]+/)
    .filter(token => token.length > 2 && !STOP.has(token))
}

export interface SearchHit {
  kind: 'doc' | 'entity'
  ref: string
  title: string
  type?: string
  name?: string
  excerpt: string
  score: number
}

export async function searchMemory(business: { id: string, code: string }, query: string, limit = 8): Promise<SearchHit[]> {
  const terms = [...new Set(tokens(query))]
  if (!terms.length) return []
  const hits: SearchHit[] = []

  for (const section of SECTIONS) {
    const content = readDoc(business.code, section.id)
    if (!content.trim()) continue
    for (const paragraph of content.split(/\n{2,}/)) {
      const words = tokens(paragraph)
      if (!words.length) continue
      const score = terms.reduce((sum, term) => sum + words.filter(w => w.startsWith(term) || term.startsWith(w)).length, 0)
      if (score > 0) {
        hits.push({ kind: 'doc', ref: section.id, title: section.title, excerpt: paragraph.trim().slice(0, 700), score: score / Math.sqrt(words.length) })
      }
    }
  }

  const entities = await db().entity.findMany({ where: { businessId: business.id } })
  for (const entity of entities) {
    const text = `${entity.name} ${entity.summary} ${JSON.stringify(entity.data)}`
    const words = tokens(text)
    const nameWords = tokens(entity.name)
    const score = terms.reduce(
      (sum, term) => sum + words.filter(w => w.startsWith(term)).length + (nameWords.some(w => w.startsWith(term)) ? 3 : 0),
      0,
    )
    if (score > 0) {
      hits.push({
        kind: 'entity',
        ref: entity.id,
        type: entity.type,
        name: entity.name,
        title: `${ENTITY_TYPES[entity.type]?.label ?? entity.type} — ${entity.name}`,
        excerpt: `${entity.summary} ${compactData(entity.data)}`.trim().slice(0, 500),
        score: score / Math.sqrt(words.length + 1),
      })
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

function compactData(data: unknown): string {
  if (!data || typeof data !== 'object') return ''
  return Object.entries(data as Record<string, any>)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
    .join(' · ')
}

// ───────────── Contexte commun des agents ─────────────

/** Fiche synthétique du business, injectée dans le contexte de chaque agent (prompt). */
export async function businessBrief(businessId: string, opts: { sections?: string[], maxDoc?: number } = {}): Promise<string> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const entities = await db().entity.findMany({ where: { businessId, status: { not: 'archived' } }, orderBy: { createdAt: 'asc' } })
  const maxDoc = opts.maxDoc ?? 1800
  const lines: string[] = []

  lines.push(`# ${business.name}${business.brand && business.brand !== business.name ? ` (brand: ${business.brand})` : ''}`)
  if (business.tagline) lines.push(`Tagline: ${business.tagline}`)
  if (business.activity) lines.push(`Activity: ${business.activity}`)
  if (business.mission) lines.push(`Mission: ${business.mission}`)
  if (business.vision) lines.push(`Vision: ${business.vision}`)
  if (business.values) lines.push(`Values: ${business.values}`)
  lines.push(`Country: ${business.country || 'not specified'} · Working language: ${business.language}${business.website ? ` · Website: ${business.website}` : ''}`)
  if (business.summary) lines.push(`\nValidated summary: ${business.summary}`)

  for (const section of SECTIONS) {
    if (opts.sections && !opts.sections.includes(section.id)) continue
    const content = readDoc(business.code, section.id).trim()
    const related = entities.filter(e => ENTITY_TYPES[e.type]?.section === section.id)
    if (!content && !related.length) continue
    lines.push(`\n## ${section.title}`)
    if (content) lines.push(content.length > maxDoc ? `${content.slice(0, maxDoc)}\n[… truncated — use memory_read("${section.id}") for the full text]` : content)
    const byType = new Map<string, typeof related>()
    for (const entity of related) byType.set(entity.type, [...(byType.get(entity.type) ?? []), entity])
    for (const [type, list] of byType) {
      lines.push(`\n${ENTITY_TYPES[type]?.plural ?? type}:`)
      for (const entity of list.slice(0, 25)) {
        lines.push(`- ${entity.name}${entity.summary ? ` — ${entity.summary}` : ''}${compactData(entity.data) ? ` (${compactData(entity.data).slice(0, 220)})` : ''}`)
      }
      if (list.length > 25) lines.push(`- … and ${list.length - 25} more (use memory_search to find them)`)
    }
  }
  return lines.join('\n')
}

// ───────────── Analyse de complétude (gap analysis déterministe) ─────────────

export interface Check {
  id: string
  section: string
  label: string
  ok: boolean
  weight: number
  question: string
  why: string
}

export async function completeness(businessId: string): Promise<{ score: number, checks: Check[], bySection: Record<string, number> }> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const entities = await db().entity.findMany({ where: { businessId } })
  const doc = (id: string) => readDoc(business.code, id).trim().length
  const count = (...types: string[]) => entities.filter(e => types.includes(e.type)).length
  const offerings = entities.filter(e => e.type === 'product' || e.type === 'service')
  const hasPrice = (e: (typeof entities)[number]) => {
    const data = e.data as Record<string, any>
    return Boolean(data?.price || data?.pricing || data?.tarif || data?.prix)
  }
  const undescribed = offerings.filter(e => e.summary.trim().length < 30)

  // Libellés, questions et justifications dans la langue de l'interface.
  const check = (id: string, section: string, weight: number, ok: boolean, params?: Record<string, unknown>): Check => ({
    id,
    section,
    weight,
    ok,
    label: t(`checks.${id.replace('.', '_')}.label`),
    question: t(`checks.${id.replace('.', '_')}.question`, params),
    why: t(`checks.${id.replace('.', '_')}.why`),
  })

  const checks: Check[] = [
    check('identity.activity', 'identity', 3, business.activity.trim().length >= 20),
    check('identity.positioning', 'identity', 3, doc('identity') >= 200),
    check('offer.items', 'offer', 3, offerings.length > 0),
    check('offer.details', 'offer', 2, offerings.length > 0 && undescribed.length === 0, {
      items: undescribed.map(e => e.name).join(', ') || t('checks.offer_details.fallback'),
    }),
    check('offer.pricing', 'offer', 3, count('offer') > 0 || (offerings.length > 0 && offerings.every(hasPrice))),
    check('customers.segments', 'customers', 3, count('segment') > 0),
    check('market.competitors', 'market', 2, count('competitor') > 0),
    check('market.differentiation', 'market', 2, doc('market') >= 150),
    check('goals.items', 'goals', 2, count('goal') > 0),
    check('resources.tools', 'resources', 1, count('tool', 'channel') > 0 || doc('resources') >= 80),
    check('processes.doc', 'processes', 1, doc('processes') >= 80 || count('process') > 0),
  ]

  const total = checks.reduce((sum, c) => sum + c.weight, 0)
  const done = checks.filter(c => c.ok).reduce((sum, c) => sum + c.weight, 0)
  const bySection: Record<string, number> = {}
  for (const section of SECTIONS) {
    const own = checks.filter(c => c.section === section.id)
    if (!own.length) continue
    const weight = own.reduce((sum, c) => sum + c.weight, 0)
    bySection[section.id] = Math.round((own.filter(c => c.ok).reduce((sum, c) => sum + c.weight, 0) / weight) * 100)
  }
  return { score: Math.round((done / total) * 100), checks, bySection }
}

/** Squelette initial de la mémoire à la création d'un business, dans sa langue de travail. */
export function initMemory(business: { code: string, name: string, language: string, tagline: string, activity: string, mission: string, vision: string, values: string }): void {
  const lang = business.language
  const identity = [
    `# ${tl(lang, 'content.identityTitle', { name: business.name })}`,
    business.tagline && `> ${business.tagline}`,
    business.activity && `## ${tl(lang, 'content.activity')}\n${business.activity}`,
    business.mission && `## ${tl(lang, 'content.mission')}\n${business.mission}`,
    business.vision && `## ${tl(lang, 'content.vision')}\n${business.vision}`,
    business.values && `## ${tl(lang, 'content.values')}\n${business.values}`,
  ].filter(Boolean).join('\n\n')
  const file = path.join(memoryDir(business.code), 'identity.md')
  if (!fs.existsSync(file)) fs.writeFileSync(file, `${identity}\n`, 'utf8')
}
