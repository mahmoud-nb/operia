import { db } from '../db'
import { fail, t } from '../i18n'
import { emit } from '../bus'
import { ENTITY_TYPES, SECTIONS, completeness, listDocs, saveEntity, writeDoc } from '../memory'
import { STAGES, pipelineStats, pipelineView, setStage } from '../pipeline'
import { CHUNK_KINDS, indexStatus, rebuildIndex, searchMemory, type ChunkKind } from '../search'
import { h, type Router } from './helpers'

export function registerMemory(r: Router): void {
  r.get('/memory', h(async ({ business }) => {
    const b = await business()
    const entities = await db().entity.findMany({ where: { businessId: b.id }, orderBy: [{ type: 'asc' }, { name: 'asc' }] })
    return {
      sections: SECTIONS,
      entityTypes: ENTITY_TYPES,
      docs: listDocs(b.code),
      completeness: await completeness(b.id),
      entities,
    }
  }))

  r.put('/memory/docs/:section', h(async ({ business, param, body }) => {
    const b = await business()
    await writeDoc(b, param('section'), String(body.content ?? ''), { mode: 'replace', actor: 'user', reason: t('memory.manualEdit') })
  }))

  r.get('/memory/search', h(async ({ business, query }) => {
    const kinds = (query.kinds ?? '').split(',').filter((k): k is ChunkKind => CHUNK_KINDS.includes(k as ChunkKind))
    return searchMemory(await business(), query.q ?? '', { limit: 12, ...(kinds.length ? { kinds } : {}) })
  }))

  // Pipeline commercial : prospects par étape, statistiques de conversion.
  r.get('/pipeline', h(async ({ business }) => {
    const b = await business()
    const [prospects, stats] = await Promise.all([pipelineView(b.id), pipelineStats(b.id)])
    return { stages: STAGES, prospects, stats }
  }))

  r.post('/pipeline/:id/stage', h(async ({ business, param, body }) => {
    const b = await business()
    const entity = await db().entity.findFirstOrThrow({ where: { id: param('id'), businessId: b.id } })
    return setStage(entity.id, String(body.stage ?? ''), { source: 'user', note: body.note })
  }))

  // Index de recherche : état et reconstruction.
  r.get('/memory/index', h(async ({ business }) => indexStatus((await business()).id)))

  r.post('/memory/index/rebuild', h(async ({ business }) => {
    const b = await business()
    await rebuildIndex(b.id)
    return indexStatus(b.id)
  }))

  r.post('/entities', h(async ({ business, body }) => saveEntity((await business()).id, { type: body.type, name: body.name, summary: body.summary, data: body.data, status: body.status }, 'user')))

  r.patch('/entities/:id', h(async ({ business, param, body }) => {
    const b = await business()
    const entity = await db().entity.update({
      where: { id: param('id') },
      data: {
        ...(typeof body.name === 'string' ? { name: body.name.trim() } : {}),
        ...(typeof body.summary === 'string' ? { summary: body.summary.trim() } : {}),
        ...(body.data && typeof body.data === 'object' ? { data: body.data } : {}),
        ...(typeof body.status === 'string' ? { status: body.status } : {}),
      },
    })
    await emit('entity.updated', { id: entity.id, type: entity.type, name: entity.name }, { businessId: b.id, actor: 'user' })
    return entity
  }))

  r.delete('/entities/:id', h(async ({ business, param }) => {
    const b = await business()
    const entity = await db().entity.delete({ where: { id: param('id') } })
    await emit('entity.deleted', { type: entity.type, name: entity.name }, { businessId: b.id, actor: 'user' })
  }))

  r.post('/relations', h(async ({ business, body }) => {
    const b = await business()
    if (!body.fromId || !body.toId || body.fromId === body.toId) fail('memory.relationDistinct')
    if (await db().entity.count({ where: { businessId: b.id, id: { in: [String(body.fromId), String(body.toId)] } } }) !== 2) fail('errors.notFound')
    return db().relation.upsert({
      where: { fromId_toId_type: { fromId: body.fromId, toId: body.toId, type: String(body.type || 'related_to') } },
      create: { businessId: b.id, fromId: body.fromId, toId: body.toId, type: String(body.type || 'related_to') },
      update: {},
    })
  }))

  r.delete('/relations/:id', h(async ({ param }) => {
    await db().relation.delete({ where: { id: param('id') } })
  }))

  // Graphe de connaissance : le business au centre, les domaines, puis les entités et leurs relations.
  r.get('/graph', h(async ({ business }) => {
    const b = await business()
    const [entities, relations] = await Promise.all([
      db().entity.findMany({ where: { businessId: b.id } }),
      db().relation.findMany({ where: { businessId: b.id } }),
    ])
    const nodes: { id: string, label: string, kind: string, type?: string, summary?: string }[] = [{ id: 'root', label: b.name, kind: 'root' }]
    const edges: { id: string, from: string, to: string, label: string, kind: string }[] = []
    const usedTypes = [...new Set(entities.map(e => e.type))]
    for (const type of usedTypes) {
      nodes.push({ id: `type:${type}`, label: ENTITY_TYPES[type]?.plural ?? type, kind: 'group', type })
      edges.push({ id: `root-${type}`, from: 'root', to: `type:${type}`, label: '', kind: 'structure' })
    }
    for (const entity of entities) {
      nodes.push({ id: entity.id, label: entity.name, kind: 'entity', type: entity.type, summary: entity.summary })
      edges.push({ id: `group-${entity.id}`, from: `type:${entity.type}`, to: entity.id, label: '', kind: 'structure' })
    }
    for (const relation of relations) edges.push({ id: relation.id, from: relation.fromId, to: relation.toId, label: relation.type, kind: 'relation' })
    return { nodes, edges, entityTypes: ENTITY_TYPES }
  }))
}
