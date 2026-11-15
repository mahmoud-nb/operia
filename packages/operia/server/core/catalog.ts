import { parse as parseYaml } from 'yaml'

// Catalogue embarqué : définitions d'agents et de skills (Markdown + frontmatter,
// même format que Claude Code), templates métier, hooks, workflows, connecteurs,
// modèles LLM et documentation.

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
  kpis: { name: string, metric: string, hint: string }[]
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
  context?: number
  effort?: boolean
  webSearch?: string
  fallbacks?: boolean
}

export interface CatalogProvider {
  id: string
  name: string
  kind: 'anthropic' | 'openai-compat' | 'simulation'
  baseUrl: string
  envKey?: string
  keyless?: boolean
  note?: string
  options?: Record<string, any>
  models: CatalogModel[]
}

export interface CatalogDoc {
  slug: string
  title: string
  order: number
  content: string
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

let cache: {
  agents: CatalogAgent[]
  skills: CatalogSkill[]
  workflows: CatalogWorkflow[]
  templates: CatalogTemplate[]
  hooks: CatalogHook[]
  connectors: CatalogConnector[]
  providers: CatalogProvider[]
  docs: CatalogDoc[]
} | null = null

export async function catalog() {
  if (cache && !import.meta.dev) return cache

  const agents: CatalogAgent[] = []
  for (const key of await keys('agents')) {
    if (!key.endsWith('.md')) continue
    const { meta, body } = parseFrontmatter(await readText(key))
    const slug = String(meta.name ?? key.split(':').at(-1)!.replace(/\.md$/, ''))
    agents.push({
      slug,
      name: String(meta.title ?? slug),
      department: String(meta.department ?? 'productivity'),
      role: String(meta.role ?? ''),
      mission: String(meta.description ?? ''),
      modelTier: (meta.tier ?? 'balanced') as CatalogAgent['modelTier'],
      skills: toList(meta.skills),
      tools: toList(meta.tools),
      permission: (meta.permission ?? 'prepare') as CatalogAgent['permission'],
      criteria: toList(meta.criteria),
      instructions: body,
    })
  }

  const skills: CatalogSkill[] = []
  for (const key of await keys('skills')) {
    if (!key.endsWith('SKILL.md')) continue
    const { meta, body } = parseFrontmatter(await readText(key))
    const slug = String(meta.name ?? key.split(':').at(-2))
    skills.push({
      slug,
      name: String(meta.title ?? slug),
      description: String(meta.description ?? ''),
      category: String(meta.category ?? 'general'),
      tools: toList(meta.tools),
      content: body,
    })
  }

  const templates: CatalogTemplate[] = []
  for (const key of await keys('templates')) {
    if (!key.endsWith('.json')) continue
    const template = await readJson<CatalogTemplate | null>(key, null)
    if (template) templates.push(template)
  }

  const docs: CatalogDoc[] = []
  for (const key of await keys('docs')) {
    if (!key.endsWith('.md')) continue
    const { meta, body } = parseFrontmatter(await readText(key))
    docs.push({
      slug: key.split(':').at(-1)!.replace(/\.md$/, ''),
      title: String(meta.title ?? key),
      order: Number(meta.order ?? 99),
      content: body,
    })
  }
  docs.sort((a, b) => a.order - b.order)

  cache = {
    agents,
    skills,
    templates,
    docs,
    workflows: await readJson<CatalogWorkflow[]>('workflows.json', []),
    hooks: await readJson<CatalogHook[]>('hooks.json', []),
    connectors: await readJson<CatalogConnector[]>('connectors.json', []),
    providers: await readJson<CatalogProvider[]>('providers.json', []),
  }
  return cache
}
