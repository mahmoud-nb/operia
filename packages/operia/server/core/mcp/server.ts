import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { db } from '../db'
import { emit } from '../bus'
import { createApproval } from '../governance'
import { SECTIONS, businessBrief, readDoc, saveEntity, searchMemory } from '../memory'
import { BRAND } from '../paths'

// Operia exposé comme serveur MCP : Claude Code, Claude Desktop / Cowork ou tout
// client MCP peut lire la mémoire du business, suivre les tâches et soumettre des
// actions à validation. La gouvernance s'applique aussi ici : un client externe
// prépare, l'utilisateur valide dans l'interface.

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] })

async function resolveBusiness(code?: string) {
  if (code) {
    const business = await db().business.findUnique({ where: { code } })
    if (!business) throw new Error(`Business inconnu : ${code}. Utilisez list_businesses.`)
    return business
  }
  const all = await db().business.findMany({ orderBy: { createdAt: 'asc' } })
  if (all.length === 1) return all[0]!
  throw new Error(all.length ? `Plusieurs business existent : précisez « business » (${all.map(b => b.code).join(', ')}).` : 'Aucun business créé dans Operia.')
}

// Outils de consultation : un client MCP peut les utiliser sans validation.
const READ_ONLY = { readOnlyHint: true }

const business = z.string().optional().describe('Code du business (facultatif s’il n’y en a qu’un)')

export function buildMcpServer(): McpServer {
  const server = new McpServer({ name: BRAND.slug, version: BRAND.version })

  server.registerTool('list_businesses', { description: 'Liste les business gérés dans Operia.', inputSchema: {}, annotations: READ_ONLY }, async () => {
    const all = await db().business.findMany()
    return text(all.map(b => `${b.code} — ${b.name} (${b.status}) : ${b.activity.slice(0, 160)}`).join('\n') || 'Aucun business.')
  })

  server.registerTool('get_business_brief', {
    description: 'Fiche complète du business : identité, positionnement, offre, clients, marché, objectifs. À lire avant tout travail pour ce business.',
    inputSchema: { business },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    return text(await businessBrief(b.id, { maxDoc: 4000 }))
  })

  server.registerTool('search_memory', {
    description: 'Recherche dans la mémoire du business (documents et entités).',
    inputSchema: { business, query: z.string() },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const hits = await searchMemory(b, args.query, 10)
    return text(hits.map(h => `[${h.kind}] ${h.title}\n${h.excerpt}`).join('\n\n') || 'Aucun résultat.')
  })

  server.registerTool('read_memory', {
    description: `Lit un document de mémoire. Sections : ${SECTIONS.map(s => s.id).join(', ')}.`,
    inputSchema: { business, section: z.string() },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    return text(readDoc(b.code, args.section) || 'Document vide.')
  })

  server.registerTool('list_tasks', {
    description: 'Liste les tâches et le roadmap du business.',
    inputSchema: { business, status: z.string().optional().describe('todo, in_progress, done…') },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const tasks = await db().task.findMany({ where: { businessId: b.id, ...(args.status ? { status: args.status } : {}) }, orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }], take: 60 })
    return text(tasks.map(t => `- [${t.status}] ${t.title}${t.agentSlug ? ` (agent : ${t.agentSlug})` : ' (utilisateur)'}${t.horizon ? ` · ${t.horizon}` : ''}`).join('\n') || 'Aucune tâche.')
  })

  server.registerTool('create_task', {
    description: 'Ajoute une tâche au roadmap du business.',
    inputSchema: { business, title: z.string(), description: z.string().optional(), horizon: z.enum(['now', 'next', 'later']).optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const task = await db().task.create({ data: { businessId: b.id, title: args.title, description: args.description ?? '', horizon: args.horizon ?? 'next' } })
    await emit('task.created', { id: task.id, title: task.title }, { businessId: b.id, actor: 'mcp' })
    return text(`Tâche créée : ${task.title}`)
  })

  server.registerTool('save_entity', {
    description: 'Enregistre une entité dans la mémoire (prospect, concurrent, produit, segment, opportunité…).',
    inputSchema: { business, type: z.string(), name: z.string(), summary: z.string().optional(), data: z.record(z.string(), z.any()).optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const entity = await saveEntity(b.id, { type: args.type, name: args.name, summary: args.summary, data: args.data }, 'mcp')
    return text(`Entité enregistrée : ${entity.type} « ${entity.name} »`)
  })

  server.registerTool('list_approvals', {
    description: 'Liste les éléments en attente de validation humaine.',
    inputSchema: { business },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const approvals = await db().approval.findMany({ where: { businessId: b.id, status: 'pending' }, orderBy: { createdAt: 'desc' } })
    return text(approvals.map(a => `- ${a.title} [${a.type}] — ${a.summary}`).join('\n') || 'Rien en attente.')
  })

  server.registerTool('submit_for_approval', {
    description: "Soumet une action externe (publication, email, décision) à la validation de l'utilisateur dans Operia. Rien n'est publié : l'utilisateur valide dans l'interface.",
    inputSchema: {
      business,
      type: z.enum(['publication', 'email', 'crm', 'decision']),
      title: z.string(),
      content: z.string(),
      summary: z.string().optional(),
      channel: z.string().optional(),
    },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const approval = await createApproval({ businessId: b.id, type: args.type, title: args.title, summary: args.summary ?? 'Soumis depuis un client MCP.', payload: { content: args.content, channel: args.channel ?? '' }, agentSlug: 'mcp' })
    return text(`Soumis à validation (référence ${approval.id}).`)
  })

  server.registerTool('record_decision', {
    description: 'Consigne une décision dans le journal du business.',
    inputSchema: { business, title: z.string(), decision: z.string(), rationale: z.string().optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    await db().decision.create({ data: { businessId: b.id, title: args.title, decision: args.decision, rationale: args.rationale ?? '', madeBy: 'mcp' } })
    return text('Décision consignée.')
  })

  return server
}
