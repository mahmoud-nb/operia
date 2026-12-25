import { scheduleScan } from '../advisor'
import { catalog } from '../catalog'
import { collectAllowed, collectSettings, forgetConnector } from '../collect'
import { encrypt, mask, decrypt } from '../crypto'
import { db, getSetting, setSetting } from '../db'
import { emit } from '../bus'
import { LOCAL_MODEL, embeddingOptions, getEmbeddingSetting, resolveEmbedding, setEmbeddingSetting } from '../embeddings'
import { enterBalance, providerBalances } from '../gateway/balance'
import { compareModels, invalidateObservations } from '../gateway/compare'
import { routingPlan } from '../gateway/plan'
import { setPolicy } from '../gateway/router'
import { scheduleAll } from '../search'
import { TIERS, getRouting, listProviders, setRouting, testProvider, updateProvider } from '../gateway'
import { LEVELS } from '../governance'
import { HOOK_ACTIONS, HOOK_EVENTS, hookActionLabel, hookEventLabel } from '../hooks'
import { fail, isLocale, setUiLocaleCache, uiLocale } from '../i18n'
import { accessView, closeOtherSessions, renewMcpToken } from '../access'
import { can, currentPerson } from '../person'
import { updateSelf } from '../team'
import { disconnect, refreshConnector } from '../mcp/client'
import { SECTIONS } from '../memory'
import { BRAND, homeDir } from '../paths'
import { toolCatalog } from '../tools'
import { h, type Router } from './helpers'

/** Hors administration : ce qui sert à lire l'interface, sans clé, adresse ni commande. */
const providerSummary = ({ id, name, note, enabled, keyless, hasKey, embeddingsOnly, embeddings, models }: any) => ({ id, name, note, enabled, keyless, hasKey, embeddingsOnly, embeddings, models })
const connectorSummary = ({ slug, name, category, kind, description, enabled, status, tools, builtin, collect }: any) => ({ slug, name, category, kind, description, enabled, status, tools, builtin, collect })

const connectorView = (c: any) => {
  const { secret, ...rest } = c
  return { ...rest, hasSecret: Boolean(secret), secretPreview: secret ? mask(decrypt(secret)) : '' }
}

export function registerSettings(r: Router): void {
  // ───────────── Fournisseurs LLM ─────────────

  r.get('/providers', h(async () => {
    const providers = await listProviders()
    return { providers: can('admin') ? providers : providers.map(providerSummary), routing: await getRouting(), tierOrder: TIERS }
  }))

  // Solde chez les fournisseurs : lu avec la clé quand c'est possible, sinon saisi.
  r.get('/providers/balances', h(async ({ query }) => ({ items: await providerBalances(query.fresh === '1') })))
  r.put('/providers/:id/balance', h(async ({ param, body }) => ({ items: await enterBalance(param('id'), body.amount) })))

  r.patch('/providers/:id', h(async ({ param, body }) => {
    await updateProvider(param('id'), body)
    await emit('provider.updated', { id: param('id') }, { actor: 'user' })
    // Un changement de fournisseur concerne tous les business (conseil « aucun modèle configuré »).
    for (const business of await db().business.findMany({ select: { id: true } })) await emit('provider.updated', { id: param('id') }, { businessId: business.id, actor: 'user' })
    return (await listProviders()).find(p => p.id === param('id'))
  }))

  r.post('/providers/:id/test', h(async ({ param }) => {
    const result = await testProvider(param('id'))
    // Modèles et tarifs ont pu changer : les conseils (tarifs manquants…) sont réévalués.
    if (result.ok) for (const business of await db().business.findMany({ select: { id: true } })) await emit('provider.updated', { id: param('id') }, { businessId: business.id, actor: 'user' })
    return result
  }))

  // Comparatif des modèles : tarifs, exécution type, observations du journal.
  r.get('/models/compare', h(() => compareModels()))

  r.put('/routing', h(async ({ body }) => {
    await setRouting(body ?? {})
    return getRouting()
  }))

  // Choix des modèles : stratégie, repli, escalade, et ce qu'Operia retient pour chaque niveau.
  r.get('/routing/plan', h(() => {
    invalidateObservations()
    return routingPlan()
  }))

  r.put('/routing/policy', h(async ({ body }) => {
    await setPolicy(body ?? {})
    // Les conseils (économies possibles, fournisseur unique…) dépendent de la stratégie.
    for (const business of await db().business.findMany({ select: { id: true } })) await emit('provider.updated', { id: 'routing' }, { businessId: business.id, actor: 'user' })
    return routingPlan()
  }))

  // ───────────── Recherche sémantique (embeddings) ─────────────

  const embeddingsView = async () => {
    const choice = await resolveEmbedding()
    return {
      setting: await getEmbeddingSetting(),
      current: { ref: choice.ref, label: choice.label, semantic: choice.semantic, fallback: Boolean(choice.fallback) },
      options: await embeddingOptions(),
    }
  }

  r.get('/embeddings', h(embeddingsView))

  r.put('/embeddings', h(async ({ body }) => {
    const model = String(body.model ?? '').trim()
    if (!(model === 'auto' || model === LOCAL_MODEL || /^[\w-]+:\S+$/.test(model))) fail('embeddings.invalid')
    await setEmbeddingSetting(model)
    // Changer de modèle revectorise toute la mémoire : l'index se met à jour en arrière-plan.
    await scheduleAll(300)
    return embeddingsView()
  }))

  // ───────────── Connecteurs ─────────────

  r.get('/connectors', h(async () => {
    const { connectors: defs } = await catalog(uiLocale())
    const rows = await db().connector.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] })
    const settings = await collectSettings()
    const items = rows.map((row) => {
      const def = defs.find(d => d.slug === row.slug)
      // Lecture des résultats : seulement pour un serveur MCP (outils en lecture).
      const collect = row.kind === 'mcp' && collectAllowed(settings, row)
      return def
        ? { ...connectorView(row), collect, name: def.name, description: def.description, secretLabel: def.secretLabel ?? '', docs: def.docs ?? '', builtin: true }
        : { ...connectorView(row), collect, builtin: false }
    })
    return can('admin') ? items : items.map(connectorSummary)
  }))

  // Ajout d'un serveur MCP : acte explicite de l'utilisateur, jamais automatique.
  r.post('/connectors', h(async ({ body }) => {
    const slug = String(body.slug || body.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (!slug) fail('connectors.nameRequired')
    const config = body.transport === 'http'
      ? { transport: 'http', url: String(body.url ?? '') }
      : { transport: 'stdio', command: String(body.command ?? ''), args: Array.isArray(body.args) ? body.args.map(String) : String(body.args ?? '').split(/\s+/).filter(Boolean) }
    const row = await db().connector.create({
      data: { slug, name: body.name || slug, category: body.category || 'Custom', kind: 'mcp', description: body.description ?? '', config: config as never, secret: body.secret ? encrypt(JSON.stringify(body.secret)) : '', enabled: false },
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
    if (connectors.some(c => c.slug === param('slug'))) fail('connectors.builtinLocked')
    await disconnect(param('slug'))
    await db().connector.delete({ where: { slug: param('slug') } })
    await forgetConnector(param('slug'))
  }))

  // ───────────── Hooks ─────────────

  r.get('/hooks', h(async ({ business }) => {
    const b = await business()
    return {
      hooks: await db().hook.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'asc' } }),
      events: Object.fromEntries(HOOK_EVENTS.map(id => [id, hookEventLabel(id)])),
      actions: Object.fromEntries(Object.keys(HOOK_ACTIONS).map(id => [id, { label: hookActionLabel(id) }])),
      log: await db().eventLog.findMany({ where: { businessId: b.id, type: 'hook.triggered' }, orderBy: { createdAt: 'desc' }, take: 30 }),
    }
  }))

  r.post('/hooks', h(async ({ business, body }) => {
    const b = await business()
    if (!HOOK_EVENTS.includes(body.event)) fail('hooks.unknownEvent')
    if (!HOOK_ACTIONS[body.action]) fail('hooks.unknownAction')
    const slug = `custom-${Date.now().toString(36)}`
    return db().hook.create({ data: { businessId: b.id, slug, name: body.name || `${hookEventLabel(body.event)} → ${hookActionLabel(body.action)}`, description: body.description ?? '', event: body.event, action: body.action, params: (body.params ?? {}) as never, origin: 'custom' } })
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
    if (hook.origin !== 'custom') fail('hooks.builtinLocked')
    await db().hook.delete({ where: { id: hook.id } })
  }))

  // ───────────── Préférences ─────────────

  r.get('/settings', h(async () => ({
    preferences: await getSetting('preferences', { theme: 'system', userName: '' }),
    workspace: { home: can('admin') ? homeDir() : '', version: BRAND.version },
  })))

  r.put('/settings', h(async ({ body }) => {
    await setSetting('preferences', body.preferences ?? {})
  }))

  // Langue de l'interface : messages du serveur, conseils de l'Advisor, documentation.
  r.put('/settings/locale', h(async ({ body }) => {
    const locale = String(body.locale ?? '')
    if (!isLocale(locale)) fail('settings.unknownLocale')
    // En équipe, chacun a sa langue. Celle du propriétaire reste celle du workspace.
    const person = currentPerson()
    if (person?.id) updateSelf(person.id, { locale })
    if (person && !person.owner) return { locale }
    await setSetting('ui.locale', locale)
    setUiLocaleCache(locale)
    // Les conseils de l'Advisor sont rédigés dans la langue de l'interface : on les régénère.
    for (const business of await db().business.findMany({ select: { id: true } })) {
      scheduleScan(business.id)
      await emit('settings.updated', { locale }, { businessId: business.id, actor: 'user' })
    }
    return { locale }
  }))

  // ───────────── Accès à cette installation ─────────────

  // Ceux de la personne connectée : ses navigateurs, et le jeton de son assistant.
  r.get('/access', h(() => accessView(currentPerson()!)))

  r.post('/access/close-others', h(async ({ event }) => {
    closeOtherSessions(event)
    return accessView(currentPerson()!)
  }))

  r.post('/access/mcp-token', h(async () => {
    renewMcpToken(currentPerson()!)
    return accessView(currentPerson()!)
  }))

  // ───────────── Documentation vivante ─────────────
  // Générée à partir de ce qui est réellement installé pour ce business.

  r.get('/docs', h(async ({ business }) => {
    const b = await business()
    const { docs } = await catalog(uiLocale())
    const { workflows } = await catalog(b.language)
    const [agents, skills, hooks, connectors] = await Promise.all([
      db().agent.findMany({ where: { businessId: b.id }, orderBy: [{ department: 'asc' }, { name: 'asc' }] }),
      db().skill.findMany({ where: { businessId: b.id }, orderBy: { name: 'asc' } }),
      db().hook.findMany({ where: { businessId: b.id }, orderBy: { createdAt: 'asc' } }),
      db().connector.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    ])
    return {
      brand: BRAND,
      guides: docs,
      agents: agents.map(a => ({ slug: a.slug, name: a.name, department: a.department, role: a.role, mission: a.mission, instructions: a.instructions, modelTier: a.modelTier, skills: a.skills, tools: a.tools, permission: a.permission, criteria: a.criteria, enabled: a.enabled, version: a.version })),
      skills: skills.map(s => ({ slug: s.slug, name: s.name, description: s.description, category: s.category, content: s.content, enabled: s.enabled, version: s.version, origin: s.origin })),
      hooks: hooks.map(k => ({ name: k.name, description: k.description, event: k.event, action: k.action, enabled: k.enabled, runs: k.runs })),
      connectors: connectors.map(c => ({ name: c.name, category: c.category, kind: c.kind, description: c.description, enabled: c.enabled, status: c.status, tools: (c.tools as unknown as any[]).map(t => ({ name: t.name, level: t.level })) })),
      workflows,
      tools: toolCatalog(),
      levels: LEVELS,
      tiers: TIERS,
      sections: SECTIONS,
    }
  }))
}
