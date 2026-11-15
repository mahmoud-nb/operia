import fs from 'node:fs'
import path from 'node:path'
import { db } from './db'
import { emit } from './bus'
import { memoryDir } from './paths'

// Business Memory : le cerveau métier.
//  - Connaissance narrative : fichiers Markdown, un par domaine (lisibles, éditables,
//    versionnables avec git).
//  - Connaissance structurée : entités + relations en base (graphe de connaissance).

export interface Section {
  id: string
  title: string
  hint: string
}

export const SECTIONS: Section[] = [
  { id: 'identity', title: 'Identité & positionnement', hint: "Qui est l'entreprise, ce qu'elle promet, à qui, et en quoi elle est différente." },
  { id: 'market', title: 'Marché & concurrents', hint: 'Taille et dynamique du marché, concurrents, alternatives, différenciation.' },
  { id: 'offer', title: 'Produits, services & tarifs', hint: 'Catalogue, fonctionnalités, offres, prix, conditions.' },
  { id: 'customers', title: 'Clients & prospects', hint: 'Segments ciblés, profils types, besoins, clients actuels, pistes.' },
  { id: 'goals', title: 'Objectifs commerciaux', hint: 'Objectifs chiffrés, échéances, indicateurs suivis.' },
  { id: 'processes', title: 'Processus internes', hint: 'Comment le travail se fait : vente, production, support, règles de communication.' },
  { id: 'resources', title: 'Outils & ressources', hint: 'Outils utilisés, canaux, équipe, budget, actifs disponibles.' },
  { id: 'results', title: 'Résultats & décisions', hint: 'Ce qui a été essayé, ce qui a marché, décisions déjà prises.' },
]

export const ENTITY_TYPES: Record<string, { label: string, plural: string, section: string }> = {
  product: { label: 'Produit', plural: 'Produits', section: 'offer' },
  service: { label: 'Service', plural: 'Services', section: 'offer' },
  offer: { label: 'Offre / tarif', plural: 'Offres & tarifs', section: 'offer' },
  feature: { label: 'Fonctionnalité', plural: 'Fonctionnalités', section: 'offer' },
  segment: { label: 'Segment cible', plural: 'Segments cibles', section: 'customers' },
  customer: { label: 'Client', plural: 'Clients', section: 'customers' },
  prospect: { label: 'Prospect', plural: 'Prospects', section: 'customers' },
  competitor: { label: 'Concurrent', plural: 'Concurrents', section: 'market' },
  opportunity: { label: 'Opportunité', plural: 'Opportunités', section: 'market' },
  goal: { label: 'Objectif', plural: 'Objectifs', section: 'goals' },
  kpi: { label: 'Indicateur', plural: 'Indicateurs', section: 'goals' },
  process: { label: 'Processus', plural: 'Processus', section: 'processes' },
  tool: { label: 'Outil', plural: 'Outils', section: 'resources' },
  channel: { label: 'Canal', plural: 'Canaux', section: 'resources' },
}

// ───────────── Documents Markdown ─────────────

function docPath(code: string, section: string): string {
  if (!SECTIONS.some(s => s.id === section)) throw new Error(`Section de mémoire inconnue : ${section}`)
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
  if (!type || !name) throw new Error('Une entité exige un type et un nom.')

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
// ajouter sans changer cette interface.

const STOP = new Set(['les', 'des', 'une', 'pour', 'avec', 'dans', 'sur', 'par', 'que', 'qui', 'est', 'aux', 'the', 'and', 'for', 'with', 'nos', 'notre', 'vos', 'votre', 'ses', 'son', 'ces', 'cette', 'quel', 'quelle', 'quels', 'quelles', 'sont', 'pas', 'plus'])

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(t => t.length > 2 && !STOP.has(t))
}

export interface SearchHit {
  kind: 'doc' | 'entity'
  ref: string
  title: string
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

/** Fiche synthétique du business, injectée dans le contexte de chaque agent. */
export async function businessBrief(businessId: string, opts: { sections?: string[], maxDoc?: number } = {}): Promise<string> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const entities = await db().entity.findMany({ where: { businessId, status: { not: 'archived' } }, orderBy: { createdAt: 'asc' } })
  const maxDoc = opts.maxDoc ?? 1800
  const lines: string[] = []

  lines.push(`# ${business.name}${business.brand && business.brand !== business.name ? ` (marque : ${business.brand})` : ''}`)
  if (business.tagline) lines.push(`Slogan : ${business.tagline}`)
  if (business.activity) lines.push(`Activité : ${business.activity}`)
  if (business.mission) lines.push(`Mission : ${business.mission}`)
  if (business.vision) lines.push(`Vision : ${business.vision}`)
  if (business.values) lines.push(`Valeurs : ${business.values}`)
  lines.push(`Pays : ${business.country || 'non précisé'} · Langue de travail : ${business.language}${business.website ? ` · Site : ${business.website}` : ''}`)
  if (business.summary) lines.push(`\nRésumé validé : ${business.summary}`)

  for (const section of SECTIONS) {
    if (opts.sections && !opts.sections.includes(section.id)) continue
    const content = readDoc(business.code, section.id).trim()
    const related = entities.filter(e => ENTITY_TYPES[e.type]?.section === section.id)
    if (!content && !related.length) continue
    lines.push(`\n## ${section.title}`)
    if (content) lines.push(content.length > maxDoc ? `${content.slice(0, maxDoc)}\n[… tronqué — utiliser memory_read("${section.id}") pour le texte complet]` : content)
    const byType = new Map<string, typeof related>()
    for (const entity of related) byType.set(entity.type, [...(byType.get(entity.type) ?? []), entity])
    for (const [type, list] of byType) {
      lines.push(`\n${ENTITY_TYPES[type]?.plural ?? type} :`)
      for (const entity of list.slice(0, 25)) {
        lines.push(`- ${entity.name}${entity.summary ? ` — ${entity.summary}` : ''}${compactData(entity.data) ? ` (${compactData(entity.data).slice(0, 220)})` : ''}`)
      }
      if (list.length > 25) lines.push(`- … et ${list.length - 25} autres (memory_search pour les retrouver)`)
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

  const checks: Check[] = [
    {
      id: 'identity.activity', section: 'identity', weight: 3, ok: business.activity.trim().length >= 20,
      label: "Description de l'activité",
      question: 'Pouvez-vous décrire votre activité en deux ou trois phrases : ce que vous faites et pour qui ?',
      why: "C'est le point de départ de toute analyse : sans elle, les agents travaillent à l'aveugle.",
    },
    {
      id: 'identity.positioning', section: 'identity', weight: 3, ok: doc('identity') >= 200,
      label: 'Positionnement et proposition de valeur',
      question: "Quelle est votre promesse principale et qu'est-ce qui vous distingue des autres solutions ?",
      why: 'Le positionnement guide les contenus, la prospection et les argumentaires.',
    },
    {
      id: 'offer.items', section: 'offer', weight: 3, ok: offerings.length > 0,
      label: 'Au moins un produit ou service décrit',
      question: 'Quels produits ou services vendez-vous ? Donnez leur nom et une courte description.',
      why: 'Les agents ne peuvent ni promouvoir ni vendre une offre qui ne figure pas dans la mémoire.',
    },
    {
      id: 'offer.details', section: 'offer', weight: 2, ok: offerings.length > 0 && undescribed.length === 0,
      label: 'Chaque produit / service a une description',
      question: `Il manque une description pour : ${undescribed.map(e => e.name).join(', ') || 'vos offres'}. Que fait chacune et quel problème résout-elle ?`,
      why: "Une offre sans description produit des contenus et des argumentaires génériques.",
    },
    {
      id: 'offer.pricing', section: 'offer', weight: 3, ok: count('offer') > 0 || (offerings.length > 0 && offerings.every(hasPrice)),
      label: 'Modèle tarifaire',
      question: 'Quel est votre modèle tarifaire (prix, formules, abonnement, sur devis…) ?',
      why: "Sans tarifs, impossible de qualifier un prospect ou d'évaluer la rentabilité d'une action.",
    },
    {
      id: 'customers.segments', section: 'customers', weight: 3, ok: count('segment') > 0,
      label: 'Clients ciblés',
      question: 'Qui sont vos clients cibles (type d’entreprise ou de personne, taille, secteur, problème à résoudre) ?',
      why: 'La prospection et les contenus doivent viser un public précis.',
    },
    {
      id: 'market.competitors', section: 'market', weight: 2, ok: count('competitor') > 0,
      label: 'Concurrents identifiés',
      question: 'Quels sont vos principaux concurrents ou les alternatives que vos clients utilisent aujourd’hui ?',
      why: 'Connaître les alternatives permet de construire une différenciation crédible.',
    },
    {
      id: 'market.differentiation', section: 'market', weight: 2, ok: doc('market') >= 150,
      label: 'Avantages face aux concurrents',
      question: 'Quels avantages avez-vous par rapport à ces concurrents (prix, qualité, spécialisation, service…) ?',
      why: "C'est la matière première des messages commerciaux.",
    },
    {
      id: 'goals.items', section: 'goals', weight: 2, ok: count('goal') > 0,
      label: 'Objectifs commerciaux',
      question: 'Quels sont vos objectifs pour les 3 à 12 prochains mois (chiffre d’affaires, nombre de clients, lancement…) ?',
      why: 'Le roadmap et les priorités des agents découlent des objectifs.',
    },
    {
      id: 'resources.tools', section: 'resources', weight: 1, ok: count('tool', 'channel') > 0 || doc('resources') >= 80,
      label: 'Outils et canaux utilisés',
      question: 'Quels outils et canaux utilisez-vous déjà (réseaux sociaux, CRM, emailing, site, analytics…) ?',
      why: 'Les agents adaptent leurs recommandations aux moyens réellement disponibles.',
    },
    {
      id: 'processes.doc', section: 'processes', weight: 1, ok: doc('processes') >= 80 || count('process') > 0,
      label: 'Processus et règles de communication',
      question: 'Avez-vous des règles à respecter (ton de communication, sujets à éviter, étapes de vente, validations) ?',
      why: 'Ces règles sont vérifiées avant de vous présenter une publication ou un email.',
    },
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

/** Squelette initial de la mémoire à la création d'un business. */
export function initMemory(business: { code: string, name: string, tagline: string, activity: string, mission: string, vision: string, values: string }): void {
  const identity = [
    `# Identité — ${business.name}`,
    business.tagline && `> ${business.tagline}`,
    business.activity && `## Activité\n${business.activity}`,
    business.mission && `## Mission\n${business.mission}`,
    business.vision && `## Vision\n${business.vision}`,
    business.values && `## Valeurs\n${business.values}`,
  ].filter(Boolean).join('\n\n')
  const file = path.join(memoryDir(business.code), 'identity.md')
  if (!fs.existsSync(file)) fs.writeFileSync(file, `${identity}\n`, 'utf8')
}
