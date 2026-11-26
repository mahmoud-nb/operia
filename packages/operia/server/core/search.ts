import { db, getSetting, setSetting } from './db'
import { emit, onEvent } from './bus'
import { choiceForIndex, decodeVector, dot, embed, encodeVector, LOCAL_MODEL, resolveEmbedding } from './embeddings'
import { ENTITY_TYPES, SECTIONS, compactData, readDoc } from './memory'
import { chunkMarkdown, chunkText, sha1, tokens } from './text'
import { maintenance } from './transfer'

// Recherche dans la mémoire : index d'extraits + recherche hybride.
//
// L'index découpe en extraits tout ce que le business sait : documents de mémoire
// (par titre), entités, sources analysées, livrables des missions et décisions.
// Chaque extrait garde une empreinte de son texte : après une modification, seuls
// les extraits nouveaux ou changés sont revectorisés. L'index se reconstruit à
// tout moment à partir des données d'origine ; il n'est jamais la source de vérité.
//
// La recherche combine la similarité des vecteurs (le sens) et les mots-clés (les
// termes exacts : noms propres, références) par fusion des rangs (RRF).

export type ChunkKind = 'doc' | 'entity' | 'source' | 'deliverable' | 'decision'
export const CHUNK_KINDS: ChunkKind[] = ['doc', 'entity', 'source', 'deliverable', 'decision']

interface Draft {
  kind: ChunkKind
  ref: string
  position: number
  title: string
  text: string
  /** Texte vectorisé : le contexte (section, titre) aide le modèle. */
  input: string
  hash: string
}

const MAX_SOURCE_CHUNKS = 80
const MAX_DELIVERABLE_CHUNKS = 20
const MAX_TASKS = 300

/** Tous les extraits à indexer pour un business, calculés à partir des données d'origine. */
async function collect(businessId: string): Promise<Draft[]> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const drafts: Draft[] = []
  const push = (kind: ChunkKind, ref: string, position: number, title: string, text: string, context: string) => {
    const input = [context, text].filter(Boolean).join('\n')
    drafts.push({ kind, ref, position, title, text, input, hash: sha1(`${kind}\n${input}`) })
  }

  for (const section of SECTIONS) {
    const content = readDoc(business.code, section.id)
    chunkMarkdown(content).forEach((chunk, index) => {
      push('doc', section.id, index, chunk.heading, chunk.text, [section.title, chunk.heading].filter(Boolean).join(' › '))
    })
  }

  const entities = await db().entity.findMany({ where: { businessId, status: { not: 'archived' } } })
  for (const entity of entities) {
    const label = ENTITY_TYPES[entity.type]?.label ?? entity.type
    const text = [entity.summary, compactData(entity.data)].filter(Boolean).join('\n')
    push('entity', entity.id, 0, entity.name, text || entity.name, `${label}: ${entity.name}`)
  }

  const sources = await db().source.findMany({ where: { businessId, status: 'scanned' } })
  for (const source of sources) {
    const title = source.title || source.uri
    chunkText(source.content).slice(0, MAX_SOURCE_CHUNKS).forEach((text, index) => push('source', source.id, index, title, text, `Source (${source.type}): ${title}`))
  }

  const tasks = await db().task.findMany({
    where: { businessId, status: 'done', output: { not: '' } },
    orderBy: { updatedAt: 'desc' },
    take: MAX_TASKS,
    select: { id: true, title: true, output: true, mission: { select: { title: true } } },
  })
  for (const task of tasks) {
    const context = task.mission?.title && task.mission.title !== task.title ? `${task.mission.title} › ${task.title}` : task.title
    chunkMarkdown(task.output).slice(0, MAX_DELIVERABLE_CHUNKS).forEach((chunk, index) => {
      push('deliverable', task.id, index, task.title, chunk.text, [`Deliverable: ${context}`, chunk.heading].filter(Boolean).join(' › '))
    })
  }

  const decisions = await db().decision.findMany({ where: { businessId } })
  for (const decision of decisions) {
    const text = [decision.context, decision.decision, decision.rationale].filter(Boolean).join('\n')
    push('decision', decision.id, 0, decision.title, text, `Decision: ${decision.title}`)
  }
  return drafts
}

// ───────────── Synchronisation de l'index ─────────────

interface IndexStats {
  tokens: number
  cost: number
  lastSync: string | null
  lastError: string
}

const statsKey = (businessId: string) => `index.stats.${businessId}`
const readStats = (businessId: string) => getSetting<IndexStats>(statsKey(businessId), { tokens: 0, cost: 0, lastSync: null, lastError: '' })

const running = new Set<string>()
const dirty = new Set<string>()
const timers = new Map<string, NodeJS.Timeout>()

/** Met l'index à jour : ajoute, modifie et supprime les extraits ; vectorise ce qui a changé. */
export async function syncIndex(businessId: string): Promise<{ added: number, updated: number, removed: number, embedded: number }> {
  if (running.has(businessId)) {
    dirty.add(businessId)
    return { added: 0, updated: 0, removed: 0, embedded: 0 }
  }
  running.add(businessId)
  const stats = await readStats(businessId)
  try {
    const choice = await resolveEmbedding()
    const drafts = await collect(businessId)
    const existing = await db().memoryChunk.findMany({ where: { businessId } })
    const key = (c: { kind: string, ref: string, position: number }) => `${c.kind}|${c.ref}|${c.position}`
    const byKey = new Map(existing.map(c => [key(c), c]))
    // Vecteurs réutilisables : même texte, même modèle.
    const known = new Map(existing.filter(c => c.model === choice.ref && c.vector).map(c => [c.hash, c.vector]))

    const missing = [...new Map(drafts.filter(d => !known.has(d.hash)).map(d => [d.hash, d])).values()]
    let error = ''
    let embedded = 0
    if (missing.length) {
      // Vectorisation par paquets : une panne en cours de route conserve ce qui est fait.
      for (let i = 0; i < missing.length; i += 64) {
        const batch = missing.slice(i, i + 64)
        try {
          const result = await embed(choice, batch.map(d => d.input), 'document')
          batch.forEach((draft, index) => known.set(draft.hash, encodeVector(result.vectors[index]!)))
          embedded += batch.length
          stats.tokens += result.tokens
          stats.cost += result.cost
        }
        catch (failure: any) {
          error = failure?.message ?? String(failure)
          break
        }
      }
    }

    let added = 0
    let updated = 0
    const keep = new Set<string>()
    const creates: any[] = []
    for (const draft of drafts) {
      const k = key(draft)
      keep.add(k)
      const vector = known.get(draft.hash) ?? ''
      const current = byKey.get(k)
      if (!current) {
        creates.push({ businessId, kind: draft.kind, ref: draft.ref, position: draft.position, title: draft.title, text: draft.text, hash: draft.hash, model: choice.ref, vector })
        added++
      }
      else if (!vector && current.hash === draft.hash && current.vector) {
        // Le nouveau modèle a échoué : l'extrait garde son vecteur précédent, la
        // recherche par le sens continue de fonctionner jusqu'à la prochaine tentative.
        if (current.title !== draft.title) await db().memoryChunk.update({ where: { id: current.id }, data: { title: draft.title } })
      }
      else if (current.hash !== draft.hash || current.model !== choice.ref || current.vector !== vector || current.title !== draft.title) {
        await db().memoryChunk.update({ where: { id: current.id }, data: { title: draft.title, text: draft.text, hash: draft.hash, model: choice.ref, vector } })
        updated++
      }
    }
    if (creates.length) await db().memoryChunk.createMany({ data: creates })
    const stale = existing.filter(c => !keep.has(key(c))).map(c => c.id)
    if (stale.length) await db().memoryChunk.deleteMany({ where: { id: { in: stale } } })

    stats.lastSync = new Date().toISOString()
    stats.lastError = error
    await setSetting(statsKey(businessId), stats)
    if (added || updated || stale.length) cache.delete(businessId)
    if (added || updated || stale.length || error) {
      await emit('memory.indexed', { added, updated, removed: stale.length, embedded, model: choice.ref, error }, { businessId })
    }
    return { added, updated, removed: stale.length, embedded }
  }
  catch (failure: any) {
    stats.lastError = failure?.message ?? String(failure)
    await setSetting(statsKey(businessId), stats).catch(() => {})
    throw failure
  }
  finally {
    running.delete(businessId)
    if (dirty.delete(businessId)) scheduleIndex(businessId, 500)
  }
}

/** Mise à jour regroupée : plusieurs modifications rapprochées ne déclenchent qu'un passage. */
export function scheduleIndex(businessId: string, delay = 2500): void {
  clearTimeout(timers.get(businessId))
  timers.set(businessId, setTimeout(() => {
    timers.delete(businessId)
    if (maintenance()) return scheduleIndex(businessId, 5000)
    syncIndex(businessId).catch(error => console.error('[search] index update failed', error?.message ?? error))
  }, delay))
}

/** Reconstruit l'index d'un business (changement de modèle, demande de l'utilisateur). */
export async function rebuildIndex(businessId: string): Promise<void> {
  await db().memoryChunk.deleteMany({ where: { businessId } })
  cache.delete(businessId)
  scheduleIndex(businessId, 0)
}

export async function scheduleAll(delay = 2500): Promise<void> {
  for (const business of await db().business.findMany({ select: { id: true } })) scheduleIndex(business.id, delay)
}

const TRIGGERS = new Set([
  'memory.updated', 'entity.created', 'entity.updated', 'entity.deleted', 'source.scanned', 'source.deleted',
  'task.completed', 'task.updated', 'decision.recorded', 'knowledge.extracted', 'business.activated', 'mission.completed',
  // Un fournisseur ajouté ou retiré peut changer le modèle d'embedding (réglage automatique).
  'provider.updated',
])

let started = false
/** Abonne l'index aux événements du système et le met à jour au démarrage. */
export function startIndexer(): void {
  if (started) return
  started = true
  onEvent(async (event) => {
    if (event.businessId && TRIGGERS.has(event.type)) scheduleIndex(event.businessId)
  })
  // Indexe les données existantes (première installation, mise à jour d'Operia, changement de modèle).
  void scheduleAll(4000)
}

export async function indexStatus(businessId: string) {
  const choice = await resolveEmbedding()
  const chunks = await db().memoryChunk.findMany({ where: { businessId }, select: { kind: true, model: true, vector: true } })
  const ready = chunks.filter(c => c.model === choice.ref && c.vector).length
  // Extraits encore vectorisés avec un modèle précédent (changement en cours ou en échec).
  const previous = chunks.filter(c => c.model !== choice.ref && c.vector).length
  const byKind = Object.fromEntries(CHUNK_KINDS.map(kind => [kind, chunks.filter(c => c.kind === kind).length]))
  const stats = await readStats(businessId)
  return {
    model: choice.ref,
    label: choice.label,
    semantic: choice.semantic,
    fallback: Boolean(choice.fallback),
    total: chunks.length,
    ready,
    pending: chunks.length - ready - previous,
    previous,
    running: running.has(businessId) || timers.has(businessId),
    byKind,
    ...stats,
  }
}

// ───────────── Recherche ─────────────

interface CachedChunk {
  id: string
  kind: ChunkKind
  ref: string
  position: number
  title: string
  text: string
  model: string
  vector: Float32Array | null
  words: string[]
}

const cache = new Map<string, CachedChunk[]>()

async function loadChunks(businessId: string): Promise<CachedChunk[]> {
  const hit = cache.get(businessId)
  if (hit) return hit
  const rows = await db().memoryChunk.findMany({ where: { businessId }, orderBy: [{ kind: 'asc' }, { ref: 'asc' }, { position: 'asc' }] })
  const chunks = rows.map(row => ({
    id: row.id,
    kind: row.kind as ChunkKind,
    ref: row.ref,
    position: row.position,
    title: row.title,
    text: row.text,
    model: row.model,
    vector: decodeVector(row.vector),
    words: tokens(`${row.title} ${row.text}`),
  }))
  cache.set(businessId, chunks)
  return chunks
}

export interface SearchHit {
  kind: ChunkKind
  ref: string
  title: string
  /** Type de l'entité (kind = entity). */
  type?: string
  name?: string
  excerpt: string
  score: number
  /** semantic : trouvé par le sens · keyword : par les mots · both : les deux. */
  match: 'semantic' | 'keyword' | 'both'
}

export interface SearchOptions {
  limit?: number
  kinds?: ChunkKind[]
  /** Extraits maximum par élément (une section, une source, un livrable…). */
  perRef?: number
}

const RRF_K = 60

/** Recherche hybride : sens (vecteurs) + mots-clés, fusionnés par rang. */
export async function searchMemory(business: { id: string }, query: string, opts: SearchOptions = {}): Promise<SearchHit[]> {
  const limit = opts.limit ?? 8
  const perRef = opts.perRef ?? 2
  const text = query.trim()
  if (!text) return []
  let chunks = await loadChunks(business.id)
  if (opts.kinds) chunks = chunks.filter(c => opts.kinds!.includes(c.kind))
  if (!chunks.length) return []

  // ── Mots-clés ──
  const terms = [...new Set(tokens(text))]
  const lexical = terms.length
    ? chunks
        .map((chunk) => {
          const titleWords = tokens(chunk.title)
          const score = terms.reduce((sum, term) => sum
            + chunk.words.filter(w => w.startsWith(term) || (w.length > 3 && term.startsWith(w))).length
            + (titleWords.some(w => w.startsWith(term)) ? 2 : 0), 0)
          return { chunk, score: score / Math.sqrt(chunk.words.length + 1) }
        })
        .filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 40)
    : []

  // ── Sens : la requête est vectorisée avec le modèle de l'index ──
  let semantic: { chunk: CachedChunk, score: number }[] = []
  const models = new Map<string, number>()
  for (const chunk of chunks) if (chunk.vector) models.set(chunk.model, (models.get(chunk.model) ?? 0) + 1)
  const indexModel = [...models.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (indexModel) {
    try {
      const choice = await choiceForIndex(indexModel)
      if (choice) {
        const [queryVector] = (await embed(choice, [text], 'query')).vectors
        const scored = chunks
          .filter(c => c.vector && c.model === indexModel)
          .map(chunk => ({ chunk, score: dot(queryVector!, chunk.vector!) }))
          .sort((a, b) => b.score - a.score)
        const best = scored[0]?.score ?? 0
        // Seuil relatif au meilleur résultat : écarte ce qui n'a qu'un lointain rapport.
        const floor = indexModel === LOCAL_MODEL ? 0.08 : 0.2
        semantic = scored.filter(item => item.score >= floor && item.score >= best * 0.6).slice(0, 40)
      }
    }
    catch (error: any) {
      // Fournisseur indisponible : la recherche par mots-clés prend le relais.
      console.error('[search] query embedding failed', error?.message ?? error)
    }
  }

  // ── Fusion des rangs ──
  const fused = new Map<string, { chunk: CachedChunk, score: number, semantic: boolean, keyword: boolean }>()
  semantic.forEach((item, rank) => {
    const entry = fused.get(item.chunk.id) ?? { chunk: item.chunk, score: 0, semantic: false, keyword: false }
    entry.score += 1 / (RRF_K + rank + 1)
    entry.semantic = true
    fused.set(item.chunk.id, entry)
  })
  lexical.forEach((item, rank) => {
    const entry = fused.get(item.chunk.id) ?? { chunk: item.chunk, score: 0, semantic: false, keyword: false }
    entry.score += 1 / (RRF_K + rank + 1)
    entry.keyword = true
    fused.set(item.chunk.id, entry)
  })

  const perRefCount = new Map<string, number>()
  const selected = [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .filter((entry) => {
      const k = `${entry.chunk.kind}|${entry.chunk.ref}`
      const count = perRefCount.get(k) ?? 0
      if (count >= perRef) return false
      perRefCount.set(k, count + 1)
      return true
    })
    .slice(0, limit)

  const entityIds = selected.filter(e => e.chunk.kind === 'entity').map(e => e.chunk.ref)
  const entities = entityIds.length ? await db().entity.findMany({ where: { id: { in: entityIds } }, select: { id: true, type: true, name: true } }) : []
  return selected.map(({ chunk, score, semantic: bySense, keyword }) => {
    const entity = entities.find(e => e.id === chunk.ref)
    return {
      kind: chunk.kind,
      ref: chunk.ref,
      title: chunk.title,
      ...(entity ? { type: entity.type, name: entity.name } : {}),
      excerpt: chunk.text.slice(0, 700),
      score: Math.round(score * 10_000) / 10_000,
      match: bySense && keyword ? 'both' : bySense ? 'semantic' : 'keyword',
    }
  })
}

/** Libellé d'un résultat pour un modèle (outil memory_search, serveur MCP). */
export function hitLabel(hit: SearchHit): string {
  switch (hit.kind) {
    case 'doc': return `[document:${hit.ref}] ${SECTIONS.find(s => s.id === hit.ref)?.title ?? hit.ref}${hit.title ? ` › ${hit.title}` : ''}`
    case 'entity': return `[entity:${hit.type ?? ''}] ${hit.name ?? hit.title}`
    case 'source': return `[source] ${hit.title}`
    case 'deliverable': return `[deliverable] ${hit.title}`
    default: return `[decision] ${hit.title}`
  }
}

/**
 * Extraits utiles à une tâche, ajoutés au contexte de l'agent. La fiche du business
 * contient déjà les entités et le début des documents : on y ajoute ce qu'elle ne
 * montre pas (sources, livrables passés, décisions, passages de documents longs).
 */
export async function contextFor(business: { id: string, code: string }, query: string, opts: { maxChars?: number, briefDocChars?: number } = {}): Promise<{ text: string, titles: string[] }> {
  const maxChars = opts.maxChars ?? 4000
  const briefDocChars = opts.briefDocChars ?? 1800
  const longDocs = new Set(SECTIONS.filter(s => readDoc(business.code, s.id).trim().length > briefDocChars).map(s => s.id))
  const hits = (await searchMemory(business, query.slice(0, 2000), { limit: 10, kinds: ['doc', 'source', 'deliverable', 'decision'], perRef: 2 }))
    .filter(hit => hit.kind !== 'doc' || longDocs.has(hit.ref))
  const parts: string[] = []
  const titles: string[] = []
  let used = 0
  for (const hit of hits) {
    const block = `### ${hitLabel(hit)}\n${hit.excerpt}`
    if (used + block.length > maxChars) break
    parts.push(block)
    const title = hitLabel(hit).replace(/^\[[^\]]*\]\s*/, '')
    if (!titles.includes(title)) titles.push(title)
    used += block.length
  }
  return { text: parts.join('\n\n'), titles }
}
