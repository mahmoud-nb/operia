import { parse as parseYaml } from 'yaml'
import type { OffPeak } from './gateway/peak'
import type { CatalogRoutine } from './routines'
import { DEFAULT_LOCALE, LOCALES, contentLocale, type Locale } from './i18n'

// Catalogue embarqué : définitions d'agents et de skills (Markdown + frontmatter,
// même format que Claude Code), templates métier, hooks, workflows, connecteurs,
// modèles LLM et documentation.
//
// Multilingue :
//  - agents/*.md et skills/*/SKILL.md sont la version de référence, en anglais ;
//  - locales/<langue>/agents/<slug>.md et locales/<langue>/skills/<slug>.md
//    surchargent les champs traduits (titre, rôle, description, critères) et, si
//    leur corps n'est pas vide, les instructions ;
//  - docs/<langue>/*.md contient la documentation de chaque langue ;
//  - dans les fichiers JSON, un texte traduit s'écrit { "en": "…", "fr": "…", "ar": "…" }.

export interface CatalogAgent {
  slug: string
  name: string
  department: string
  role: string
  mission: string
  modelTier: 'reasoning' | 'balanced' | 'fast'
  skills: string[]
  tools: string[]
  permission: 'read' | 'prepare' | 'execute'
  criteria: string[]
  instructions: string
}

export interface CatalogSkill {
  slug: string
  name: string
  description: string
  category: string
  tools: string[]
  content: string
}

export interface CatalogWorkflow {
  id: string
  title: string
  description: string
  params: { key: string, label: string, required?: boolean }[]
  objective: string
  deliverables: string[]
  steps: { title: string, agent: string, skill?: string, task: string, expected?: string, why?: string }[]
}

export interface CatalogTemplate {
  id: string
  name: string
  description: string
  keywords: string[]
  agents: string[]
  extraSkills: string[]
  /** measure / period : indicateur calculé automatiquement à partir des faits (voir indicators.ts). */
  kpis: { name: string, metric: string, hint: string, measure?: string, period?: string, collect?: boolean, collectHint?: string }[]
  workflows: string[]
  memoryHints: Record<string, string>
}

export interface CatalogHook {
  slug: string
  name: string
  description: string
  event: string
  action: string
  params: Record<string, any>
  enabled: boolean
}

export interface CatalogConnector {
  slug: string
  name: string
  category: string
  kind: 'native' | 'mcp' | 'manual'
  description: string
  config?: Record<string, any>
  secretLabel?: string
  docs?: string
}

export interface CatalogModel {
  id: string
  label: string
  tier: 'reasoning' | 'balanced' | 'fast'
  in: number | null
  out: number | null
  /** Prix des tokens lus depuis le cache ($ / million) ; à défaut, 10 % du prix d'entrée. */
  cacheRead?: number | null
  /** Provenance du tarif (voir gateway/prices.ts). */
  priceSource?: 'catalog' | 'openrouter' | 'manual' | 'local'
  priceUpdatedAt?: string
  /** Tarif de référence différent d'un tarif saisi à la main. */
  priceHint?: { in: number, out: number, cacheRead: number | null, source: 'catalog' | 'openrouter' | 'manual' | 'local', at: string }
  context?: number
  effort?: boolean
  webSearch?: string
  fallbacks?: boolean
}

export interface CatalogEmbeddingModel {
  id: string
  label: string
  dims?: number
  /** Prix en dollars par million de tokens. */
  in: number | null
}

export interface CatalogProvider {
  id: string
  name: string
  kind: 'anthropic' | 'openai-compat' | 'simulation'
  baseUrl: string
  envKey?: string
  keyless?: boolean
  /** Fournisseur dédié aux embeddings : aucun modèle de conversation. */
  embeddingsOnly?: boolean
  /** Page du fournisseur où lire et recharger son crédit. */
  billingUrl?: string
  /** Tarif réduit en dehors des heures pleines (les tarifs affichés sont ceux des heures pleines). */
  offPeak?: OffPeak
  /** Date de vérification des tarifs du catalogue sur la page du fournisseur (AAAA-MM-JJ). */
  pricesAsOf?: string
  note?: string
  options?: Record<string, any>
  models: CatalogModel[]
  embeddings?: CatalogEmbeddingModel[]
}

export interface CatalogDoc {
  slug: string
  title: string
  order: number
  content: string
}

export interface Catalog {
  agents: CatalogAgent[]
  skills: CatalogSkill[]
  workflows: CatalogWorkflow[]
  templates: CatalogTemplate[]
  hooks: CatalogHook[]
  routines: CatalogRoutine[]
  connectors: CatalogConnector[]
  providers: CatalogProvider[]
  docs: CatalogDoc[]
}

export function parseFrontmatter(raw: string): { meta: Record<string, any>, body: string } {
  const text = raw.replace(/^﻿/, '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!match) return { meta: {}, body: text.trim() }
  let meta: Record<string, any> = {}
  try {
    meta = (parseYaml(match[1] ?? '') as Record<string, any>) ?? {}
  }
  catch {
    meta = {}
  }
  return { meta, body: (match[2] ?? '').trim() }
}

export function toList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).map(s => s.trim()).filter(Boolean)
  if (typeof value === 'string') return value.split(',').map(s => s.trim()).filter(Boolean)
  return []
}

/** Remplace récursivement chaque objet { en, fr, ar } par le texte de la langue demandée. */
export function localize<T>(value: T, locale: Locale): T {
  if (Array.isArray(value)) return value.map(item => localize(item, locale)) as T
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length && keys.includes(DEFAULT_LOCALE) && keys.every(k => (LOCALES as string[]).includes(k))) {
      const texts = value as Record<string, string>
      return (texts[locale] ?? texts[DEFAULT_LOCALE]) as T
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, localize(v, locale)])) as T
  }
  return value
}

async function readText(key: string): Promise<string> {
  const raw = await useStorage('assets:catalog').getItemRaw(key)
  if (raw == null) return ''
  return typeof raw === 'string' ? raw : Buffer.from(raw as Uint8Array).toString('utf8')
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const text = await readText(key)
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  }
  catch (error) {
    console.error(`[catalog] JSON invalide : ${key}`, error)
    return fallback
  }
}

async function keys(prefix: string): Promise<string[]> {
  return (await useStorage('assets:catalog').getKeys(prefix)).sort()
}

const lastSegment = (key: string) => key.split(':').at(-1)!

/** Surcharges de traduction : locales:<langue>:<agents|skills>:<slug>.md */
async function overrides(locale: Locale, kind: 'agents' | 'skills') {
  const result = new Map<string, { meta: Record<string, any>, body: string }>()
  if (locale === DEFAULT_LOCALE) return result
  for (const key of await keys(`locales:${locale}:${kind}`)) {
    if (!key.endsWith('.md')) continue
    result.set(lastSegment(key).replace(/\.md$/, ''), parseFrontmatter(await readText(key)))
  }
  return result
}

async function loadCatalog(locale: Locale): Promise<Catalog> {
  const agentOverrides = await overrides(locale, 'agents')
  const agents: CatalogAgent[] = []
  for (const key of await keys('agents')) {
    if (!key.endsWith('.md')) continue
    const { meta, body } = parseFrontmatter(await readText(key))
    const slug = String(meta.name ?? lastSegment(key).replace(/\.md$/, ''))
    const local = agentOverrides.get(slug)
    agents.push({
      slug,
      name: String(local?.meta.title ?? meta.title ?? slug),
      department: String(meta.department ?? 'productivity'),
      role: String(local?.meta.role ?? meta.role ?? ''),
      mission: String(local?.meta.description ?? meta.description ?? ''),
      modelTier: (meta.tier ?? 'balanced') as CatalogAgent['modelTier'],
      skills: toList(meta.skills),
      tools: toList(meta.tools),
      permission: (meta.permission ?? 'prepare') as CatalogAgent['permission'],
      criteria: toList(local?.meta.criteria ?? meta.criteria),
      instructions: local?.body || body,
    })
  }

  const skillOverrides = await overrides(locale, 'skills')
  const skills: CatalogSkill[] = []
  for (const key of await keys('skills')) {
    if (!key.endsWith('SKILL.md')) continue
    const { meta, body } = parseFrontmatter(await readText(key))
    const slug = String(meta.name ?? key.split(':').at(-2))
    const local = skillOverrides.get(slug)
    skills.push({
      slug,
      name: String(local?.meta.title ?? meta.title ?? slug),
      description: String(local?.meta.description ?? meta.description ?? ''),
      category: String(meta.category ?? 'general'),
      tools: toList(meta.tools),
      content: local?.body || body,
    })
  }

  const templates: CatalogTemplate[] = []
  for (const key of await keys('templates')) {
    if (!key.endsWith('.json')) continue
    const template = await readJson<CatalogTemplate | null>(key, null)
    if (template) templates.push(localize(template, locale))
  }

  const docs: CatalogDoc[] = []
  let docKeys = (await keys(`docs:${locale}`)).filter(k => k.endsWith('.md'))
  if (!docKeys.length) docKeys = (await keys(`docs:${DEFAULT_LOCALE}`)).filter(k => k.endsWith('.md'))
  for (const key of docKeys) {
    const { meta, body } = parseFrontmatter(await readText(key))
    docs.push({ slug: lastSegment(key).replace(/\.md$/, ''), title: String(meta.title ?? key), order: Number(meta.order ?? 99), content: body })
  }
  docs.sort((a, b) => a.order - b.order)

  return {
    agents,
    skills,
    templates,
    docs,
    workflows: localize(await readJson<CatalogWorkflow[]>('workflows.json', []), locale),
    hooks: localize(await readJson<CatalogHook[]>('hooks.json', []), locale),
    routines: localize(await readJson<CatalogRoutine[]>('routines.json', []), locale),
    connectors: localize(await readJson<CatalogConnector[]>('connectors.json', []), locale),
    providers: localize(await readJson<CatalogProvider[]>('providers.json', []), locale),
  }
}

const cache = new Map<Locale, Catalog>()

/** Catalogue dans une langue (langue de travail d'un business ou de l'interface). */
export async function catalog(language: string = DEFAULT_LOCALE): Promise<Catalog> {
  const locale = contentLocale(language)
  if (import.meta.dev || !cache.has(locale)) cache.set(locale, await loadCatalog(locale))
  return cache.get(locale)!
}
