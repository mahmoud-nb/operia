import { catalog, type CatalogEmbeddingModel } from './catalog'
import { db, getSetting, setSetting } from './db'
import { PRIORITY, runtimeOf, usableProviders } from './gateway'
import type { ProviderRuntime } from './gateway/types'
import { GatewayError } from './gateway/types'
import { t } from './i18n'
import { tokens } from './text'

// Embeddings : transformation d'un texte en vecteur pour la recherche sémantique.
//
// Fournisseurs : tout service exposant l'API « embeddings » compatible OpenAI
// (OpenAI, Gemini, Mistral, Ollama, Voyage AI, service personnalisé). Anthropic
// n'en propose pas : avec Claude, Voyage AI est le complément recommandé.
//
// Sans fournisseur, un vectoriseur local (hachage des mots et des trigrammes de
// caractères) garde la recherche fonctionnelle hors ligne : il tolère fautes de
// frappe et variations de mots, mais ne comprend pas le sens.

export const LOCAL_MODEL = 'local'
const LOCAL_DIMS = 512
const BATCH = 64
const MAX_INPUT_CHARS = 6000

/** Réglage : 'auto' | 'local' | 'fournisseur:modèle'. */
export const getEmbeddingSetting = () => getSetting<string>('embeddings.model', 'auto')
export const setEmbeddingSetting = (value: string) => setSetting('embeddings.model', value)

export interface EmbeddingChoice {
  /** 'local' ou 'fournisseur:modèle' : identifie l'espace vectoriel de l'index. */
  ref: string
  label: string
  semantic: boolean
  provider?: ProviderRuntime
  providerName?: string
  model?: string
  info?: CatalogEmbeddingModel
  /** Le modèle demandé n'est pas utilisable : repli sur le vectoriseur local. */
  fallback?: boolean
}

const LOCAL_CHOICE = (): EmbeddingChoice => ({ ref: LOCAL_MODEL, label: t('embeddings.local'), semantic: false })

function parseRef(ref: string): { provider: string, model: string } | null {
  const index = ref.indexOf(':')
  return index > 0 ? { provider: ref.slice(0, index), model: ref.slice(index + 1) } : null
}

/** Modèles d'embedding proposés, avec leur disponibilité (fournisseur activé et clé présente). */
export async function embeddingOptions() {
  const { providers } = await catalog('en')
  const usable = new Set((await usableProviders()).map(u => u.row.id))
  return providers
    .filter(p => p.embeddings?.length)
    .sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id))
    .flatMap(p => p.embeddings!.map(m => ({ ref: `${p.id}:${m.id}`, provider: p.id, model: m.id, label: m.label, dims: m.dims ?? null, price: m.in, ready: usable.has(p.id) })))
}

/** Résout un « fournisseur:modèle » vers un fournisseur utilisable, ou null. */
async function choiceFor(ref: string): Promise<EmbeddingChoice | null> {
  if (ref === LOCAL_MODEL) return LOCAL_CHOICE()
  const parsed = parseRef(ref)
  if (!parsed) return null
  const entry = (await usableProviders()).find(u => u.row.id === parsed.provider)
  if (!entry || entry.runtime.kind !== 'openai-compat') return null
  const { providers } = await catalog('en')
  const def = providers.find(p => p.id === parsed.provider)
  const info = def?.embeddings?.find(m => m.id === parsed.model)
  return {
    ref,
    label: `${def?.name ?? entry.row.name} · ${info?.label ?? parsed.model}`,
    semantic: true,
    provider: entry.runtime,
    providerName: def?.name ?? entry.row.name,
    model: parsed.model,
    info,
  }
}

/**
 * Modèle d'embedding effectif : choix explicite des réglages, sinon premier
 * fournisseur prêt qui en propose un, sinon le vectoriseur local.
 */
export async function resolveEmbedding(): Promise<EmbeddingChoice> {
  const setting = await getEmbeddingSetting()
  if (setting === LOCAL_MODEL) return LOCAL_CHOICE()
  if (setting !== 'auto') {
    const chosen = await choiceFor(setting)
    return chosen ?? { ...LOCAL_CHOICE(), fallback: true }
  }
  for (const option of await embeddingOptions()) {
    if (!option.ready) continue
    const choice = await choiceFor(option.ref)
    if (choice) return choice
  }
  return LOCAL_CHOICE()
}

/** Choix correspondant au modèle avec lequel un index a été construit (pour vectoriser une requête). */
export async function choiceForIndex(ref: string): Promise<EmbeddingChoice | null> {
  return choiceFor(ref)
}

// ───────────── Vectorisation ─────────────

function normalize(vector: Float32Array): Float32Array {
  let norm = 0
  for (const value of vector) norm += value * value
  norm = Math.sqrt(norm)
  if (norm > 0) for (let i = 0; i < vector.length; i++) vector[i]! /= norm
  return vector
}

/** FNV-1a 32 bits. */
function hash(text: string): number {
  let h = 0x811C9DC5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Vectoriseur local : mots et trigrammes de caractères hachés dans 512 dimensions. */
export function localEmbedding(text: string): Float32Array {
  const vector = new Float32Array(LOCAL_DIMS)
  const add = (feature: string, weight: number) => {
    const h = hash(feature)
    vector[h % LOCAL_DIMS]! += (h & 0x80000000 ? -1 : 1) * weight
  }
  for (const word of tokens(text)) {
    add(`w:${word}`, 1)
    const padded = ` ${word} `
    for (let i = 0; i + 3 <= padded.length; i++) add(`c:${padded.slice(i, i + 3)}`, 0.35)
  }
  return normalize(vector)
}

async function remoteEmbeddings(choice: EmbeddingChoice, inputs: string[], purpose: 'document' | 'query'): Promise<{ vectors: Float32Array[], tokens: number }> {
  const provider = choice.provider!
  const base = provider.baseUrl.replace(/\/+$/, '')
  const body: Record<string, any> = { model: choice.model, input: inputs }
  if (provider.options.inputType) body.input_type = purpose
  else body.encoding_format = 'float'
  let response: Response
  try {
    response = await fetch(`${base}/embeddings`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}),
        ...(provider.options.headers ?? {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    })
  }
  catch (error: any) {
    throw new GatewayError(t('gateway.network', { provider: provider.name, detail: ` (${base}): ${error?.message ?? error}` }), 'network', true)
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300)
    if (response.status === 401 || response.status === 403) throw new GatewayError(t('gateway.authInvalid', { provider: provider.name }), 'auth')
    if (response.status === 404) throw new GatewayError(t('gateway.notFound', { provider: provider.name, detail: detail || String(choice.model) }), 'not_found')
    if (response.status === 429) throw new GatewayError(t('gateway.rateLimit', { provider: provider.name }), 'rate_limit', true)
    throw new GatewayError(t('gateway.apiError', { provider: provider.name, status: response.status, detail }), 'api', response.status >= 500)
  }
  const data: any = await response.json()
  const rows: any[] = Array.isArray(data?.data) ? [...data.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)) : []
  if (rows.length !== inputs.length || !rows.every(r => Array.isArray(r.embedding))) throw new GatewayError(t('gateway.empty', { provider: provider.name }), 'api', true)
  return {
    vectors: rows.map(r => normalize(Float32Array.from(r.embedding as number[]))),
    tokens: Number(data?.usage?.prompt_tokens ?? data?.usage?.total_tokens ?? 0),
  }
}

/** Vectorise des textes avec le modèle choisi, par lots. Les vecteurs sont normalisés. */
export async function embed(choice: EmbeddingChoice, texts: string[], purpose: 'document' | 'query' = 'document'): Promise<{ vectors: Float32Array[], tokens: number, cost: number }> {
  const inputs = texts.map(text => text.slice(0, MAX_INPUT_CHARS) || ' ')
  if (!choice.semantic) return { vectors: inputs.map(localEmbedding), tokens: 0, cost: 0 }
  const vectors: Float32Array[] = []
  let used = 0
  for (let i = 0; i < inputs.length; i += BATCH) {
    const result = await remoteEmbeddings(choice, inputs.slice(i, i + BATCH), purpose)
    vectors.push(...result.vectors)
    used += result.tokens
  }
  return { vectors, tokens: used, cost: choice.info?.in ? (used * choice.info.in) / 1_000_000 : 0 }
}

/** Vérifie la connexion d'un fournisseur d'embeddings (bouton « Tester » des réglages). */
export async function testEmbeddings(providerId: string): Promise<void> {
  const row = await db().provider.findUniqueOrThrow({ where: { id: providerId } })
  const { providers } = await catalog('en')
  const def = providers.find(p => p.id === providerId)
  const model = def?.embeddings?.[0]
  if (!model) throw new Error(t('embeddings.noModel'))
  const runtime = await runtimeOf(row)
  await remoteEmbeddings({ ref: `${providerId}:${model.id}`, label: model.label, semantic: true, provider: runtime, model: model.id, info: model }, ['test'], 'query')
}

// ───────────── Stockage des vecteurs ─────────────

export function encodeVector(vector: Float32Array): string {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString('base64')
}

export function decodeVector(value: string): Float32Array | null {
  if (!value) return null
  const bytes = Buffer.from(value, 'base64')
  // Copie alignée : le tampon de Buffer peut ne pas commencer sur un multiple de 4.
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Float32Array(copy.buffer)
}

export function dot(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!
  return sum
}
