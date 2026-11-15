import { DEPARTMENTS } from '../agents'
import { catalog } from '../catalog'
import { encrypt, mask, decrypt } from '../crypto'
import { db, getSetting, setSetting } from '../db'
import { emit } from '../bus'
import { TIERS, TIER_LABELS, getRouting, listProviders, setRouting, testProvider, updateProvider } from '../gateway'
import { LEVEL_LABELS } from '../governance'
import { HOOK_ACTIONS, HOOK_EVENTS } from '../hooks'
import { disconnect, refreshConnector } from '../mcp/client'
import { SECTIONS } from '../memory'
import { BRAND, homeDir } from '../paths'
import { toolCatalog } from '../tools'
import { h, type Router } from './helpers'

const connectorView = (c: any) => {
  const { secret, ...rest } = c
  return { ...rest, hasSecret: Boolean(secret), secretPreview: secret ? mask(decrypt(secret)) : '' }
}

export function registerSettings(r: Router): void {
  // ───────────── Fournisseurs LLM ─────────────

  r.get('/providers', h(async () => ({ providers: await listProviders(), routing: await getRouting(), tiers: TIER_LABELS, tierOrder: TIERS })))

  r.patch('/providers/:id', h(async ({ param, body }) => {
    await updateProvider(param('id'), body)
    await emit('provider.updated', { id: param('id') }, { actor: 'user' })
    // Un changement de fournisseur concerne tous les business (conseil « aucun modèle configuré »).
    for (const business of await db().business.findMany({ select: { id: true } })) await emit('provider.updated', { id: param('id') }, { businessId: business.id, actor: 'user' })
    return (await listProviders()).find(p => p.id === param('id'))
  }))

  r.post('/providers/:id/test', h(async ({ param }) => testProvider(param('id'))))

  r.put('/routing', h(async ({ body }) => {
    await setRouting(body ?? {})
    return getRouting()
  }))

  // ───────────── Connecteurs ─────────────

  r.get('/connectors', h(async () => {
    const { connectors: defs } = await catalog()
    const rows = await db().connector.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] })
    return rows.map(row => ({ ...connectorView(row), ...(defs.find(d => d.slug === row.slug) ? { secretLabel: defs.find(d => d.slug === row.slug)!.secretLabel ?? '', docs: defs.find(d => d.slug === row.slug)!.docs ?? '', builtin: true } : { builtin: false }) }))
  }))

  // Ajout d'un serveur MCP : acte explicite de l'utilisateur, jamais automatique.
  r.post('/connectors', h(async ({ body }) => {
    const slug = String(body.slug || body.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (!slug) throw new Error('Un connecteur exige un nom.')
    const config = body.transport === 'http'
      ? { transport: 'http', url: String(body.url ?? '') }
      : { transport: 'stdio', command: String(body.command ?? ''), args: Array.isArray(body.args) ? body.args.map(String) : String(body.args ?? '').split(/\s+/).filter(Boolean) }
    const row = await db().connector.create({
      data: { slug, name: body.name || slug, category: body.category || 'Personnalisé', kind: 'mcp', description: body.description ?? '', config: config as never, secret: body.secret ? encrypt(JSON.stringify(body.secret)) : '', enabled: false },
    })
    return connectorView(row)
  }))

  r.patch('/connectors/:slug', h(async ({ param, body }) => {
    const data: Record<string, any> = {}
    if (typeof body.enabled === 'boolean') data.enabled = body.enabled
    if (body.config && typeof body.config === 'object') data.config = body.config
    if (Array.isArray(body.tools)) data.tools = body.tools
    if (body.secret !== undefined) data.secret = body.secret ? encrypt(typeof body.secret === 'string' ? body.secret : JSON.stringify(body.secret)) : ''
    const row = await db().connector.update({ where: { slug: param('slug') }, data })
    if (row.kind === 'mcp') await disconnect(row.slug)
    for (const business of await db().business.findMany({ select: { id: true } })) await emit('connector.updated', { slug: row.slug }, { businessId: business.id, actor: 'user' })
    return connectorView(row)
  }))

  r.post('/connectors/:slug/refresh', h(async ({ param }) => {
    const tools = await refreshConnector(param('slug'))
    return { tools }
  }))

  r.delete('/connectors/:slug', h(async ({ param }) => {
    const { connectors } = await catalog()
    if (connectors.some(c => c.slug === param('slug'))) throw new Error('Un connecteur du catalogue ne peut pas être supprimé ; désactivez-le.')
    await disconnect(param('slug'))
    await db().connector.delete({ where: { slug: param('slug') } })
  }))

  // ───────────── Hooks ─────────────

  r.get('/hooks', h(async ({ business }) => {
    const b = await business()
    return {
      hooks: await db().hook.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'asc' } }),
      events: HOOK_EVENTS,
      actions: Object.fromEntries(Object.entries(HOOK_ACTIONS).map(([k, v]) => [k, { label: v.label, description: v.description }])),
      log: await db().eventLog.findMany({ where: { businessId: b.id, type: 'hook.triggered' }, orderBy: { createdAt: 'desc' }, take: 30 }),
    }
  }))

  r.post('/hooks', h(async ({ business, body }) => {
    const b = await business()
    if (!HOOK_EVENTS[body.event]) throw new Error('Événement inconnu.')
    if (!HOOK_ACTIONS[body.action]) throw new Error('Action inconnue.')
    const slug = `custom-${Date.now().toString(36)}`
    return db().hook.create({ data: { businessId: b.id, slug, name: body.name || `${HOOK_EVENTS[body.event]} → ${HOOK_ACTIONS[body.action]!.label}`, description: body.description ?? '', event: body.event, action: body.action, params: (body.params ?? {}) as never, origin: 'custom' } })
  }))

  r.patch('/hooks/:id', h(async ({ param, body }) => db().hook.update({
    where: { id: param('id') },
    data: {
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(body.params && typeof body.params === 'object' ? { params: body.params } : {}),
      ...(typeof body.name === 'string' ? { name: body.name } : {}),
    },
  })))

  r.delete('/hooks/:id', h(async ({ param }) => {
    const hook = await db().hook.findUniqueOrThrow({ where: { id: param('id') } })
    if (hook.origin !== 'custom') throw new Error('Un hook du catalogue ne peut pas être supprimé ; désactivez-le.')
    await db().hook.delete({ where: { id: hook.id } })
  }))

  // ───────────── Préférences ─────────────

  r.get('/settings', h(async () => ({
    preferences: await getSetting('preferences', { theme: 'system', userName: '' }),
    workspace: { home: homeDir(), version: BRAND.version },
  })))

  r.put('/settings', h(async ({ body }) => {
    await setSetting('preferences', body.preferences ?? {})
  }))

  // ───────────── Documentation vivante ─────────────
  // Générée à partir de ce qui est réellement installé pour ce business.

  r.get('/docs', h(async ({ business }) => {
    const b = await business()
    const { docs, workflows } = await catalog()
    const [agents, skills, hooks, connectors] = await Promise.all([
      db().agent.findMany({ where: { businessId: b.id }, orderBy: [{ department: 'asc' }, { name: 'asc' }] }),
      db().skill.findMany({ where: { businessId: b.id }, orderBy: { name: 'asc' } }),
      db().hook.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'asc' } }),
      db().connector.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    ])
    return {
      brand: BRAND,
      guides: docs,
      agents: agents.map(a => ({ slug: a.slug, name: a.name, department: DEPARTMENTS[a.department]?.label ?? a.department, role: a.role, mission: a.mission, instructions: a.instructions, modelTier: a.modelTier, skills: a.skills, tools: a.tools, permission: a.permission, criteria: a.criteria, enabled: a.enabled, version: a.version })),
      skills: skills.map(s => ({ slug: s.slug, name: s.name, description: s.description, category: s.category, content: s.content, enabled: s.enabled, version: s.version, origin: s.origin })),
      hooks: hooks.map(k => ({ name: k.name, description: k.description, event: HOOK_EVENTS[k.event] ?? k.event, action: HOOK_ACTIONS[k.action]?.label ?? k.action, enabled: k.enabled, runs: k.runs })),
      connectors: connectors.map(c => ({ name: c.name, category: c.category, kind: c.kind, description: c.description, enabled: c.enabled, status: c.status, tools: (c.tools as unknown as any[]).map(t => ({ name: t.name, level: t.level })) })),
      workflows,
      tools: toolCatalog(),
      levels: LEVEL_LABELS,
      tiers: TIER_LABELS,
      sections: SECTIONS,
    }
  }))
}
