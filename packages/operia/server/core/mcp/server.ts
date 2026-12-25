import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { db } from '../db'
import { emit } from '../bus'
import { createApproval } from '../governance'
import { SECTIONS, businessBrief, readDoc, saveEntity } from '../memory'
import { recordOutcome } from '../outcomes'
import { STAGES, findProspect, pipelineView, setStage } from '../pipeline'
import { findIndicator, recordValue, scoreboardBrief } from '../indicators'
import { hitLabel, searchMemory } from '../search'
import { BRAND } from '../paths'
import { authorOf, can, canSee } from '../person'

// Operia exposé comme serveur MCP : Claude Code, Claude Desktop / Cowork ou tout
// client MCP peut lire la mémoire du business, suivre les tâches et soumettre des
// actions à validation. La gouvernance s'applique aussi ici : un client externe
// prépare, l'utilisateur valide dans l'interface. En équipe, l'assistant a les business et
// les droits de la personne dont il présente le jeton, sans jamais pouvoir valider.

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] })

async function resolveBusiness(code?: string) {
  if (code) {
    const business = await db().business.findUnique({ where: { code } })
    if (!business || !canSee(business.id)) throw new Error(`Unknown business: ${code}. Use list_businesses.`)
    return business
  }
  const all = (await db().business.findMany({ orderBy: { createdAt: 'asc' } })).filter(b => canSee(b.id))
  if (all.length === 1) return all[0]!
  throw new Error(all.length ? `Several businesses exist: specify "business" (${all.map(b => b.code).join(', ')}).` : 'No business has been created in Operia yet.')
}

// Outils de consultation : un client MCP peut les utiliser sans validation.
const READ_ONLY = { readOnlyHint: true }

const business = z.string().optional().describe('Business code (optional when there is only one)')

export function buildMcpServer(): McpServer {
  const server = new McpServer({ name: BRAND.slug, version: BRAND.version })
  // Un lecteur ne voit même pas les outils qui écrivent.
  const write: McpServer['registerTool'] = can('contributor') ? server.registerTool.bind(server) : (() => undefined) as never

  server.registerTool('list_businesses', { description: 'Lists the businesses managed in Operia.', inputSchema: {}, annotations: READ_ONLY }, async () => {
    const all = (await db().business.findMany()).filter(b => canSee(b.id))
    return text(all.map(b => `${b.code} — ${b.name} (${b.status}) : ${b.activity.slice(0, 160)}`).join('\n') || 'No business.')
  })

  server.registerTool('get_business_brief', {
    description: 'Full business profile: identity, positioning, offer, customers, market, goals. Read it before any work for this business.',
    inputSchema: { business },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    return text(await businessBrief(b.id, { maxDoc: 4000 }))
  })

  server.registerTool('search_memory', {
    description: 'Searches the business memory by meaning and by keywords: memory documents, entities, analysed sources, mission deliverables and decisions.',
    inputSchema: { business, query: z.string().describe('A question or a description of what you are looking for') },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const hits = await searchMemory(b, args.query, { limit: 10 })
    return text(hits.map(h => `${hitLabel(h)}\n${h.excerpt}`).join('\n\n') || 'No result.')
  })

  server.registerTool('read_memory', {
    description: `Reads a memory document. Sections: ${SECTIONS.map(s => s.id).join(', ')}.`,
    inputSchema: { business, section: z.string() },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    return text(readDoc(b.code, args.section) || 'Empty document.')
  })

  server.registerTool('list_tasks', {
    description: 'Lists the tasks and roadmap of the business.',
    inputSchema: { business, status: z.string().optional().describe('todo, in_progress, done…') },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const tasks = await db().task.findMany({ where: { businessId: b.id, ...(args.status ? { status: args.status } : {}) }, orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }], take: 60 })
    return text(tasks.map(t => `- [${t.status}] ${t.title}${t.agentSlug ? ` (agent: ${t.agentSlug})` : ' (user)'}${t.horizon ? ` · ${t.horizon}` : ''}`).join('\n') || 'No task.')
  })

  write('create_task', {
    description: 'Adds a task to the business roadmap.',
    inputSchema: { business, title: z.string(), description: z.string().optional(), horizon: z.enum(['now', 'next', 'later']).optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const task = await db().task.create({ data: { businessId: b.id, title: args.title, description: args.description ?? '', horizon: args.horizon ?? 'next' } })
    await emit('task.created', { id: task.id, title: task.title }, { businessId: b.id, actor: 'mcp' })
    return text(`Task created: ${task.title}`)
  })

  write('save_entity', {
    description: 'Saves an entity in the memory (prospect, competitor, product, segment, opportunity…).',
    inputSchema: { business, type: z.string(), name: z.string(), summary: z.string().optional(), data: z.record(z.string(), z.any()).optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const entity = await saveEntity(b.id, { type: args.type, name: args.name, summary: args.summary, data: args.data }, 'mcp')
    return text(`Entity saved: ${entity.type} "${entity.name}"`)
  })

  server.registerTool('list_approvals', {
    description: 'Lists the items awaiting human approval.',
    inputSchema: { business },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const approvals = await db().approval.findMany({ where: { businessId: b.id, status: 'pending' }, orderBy: { createdAt: 'desc' } })
    return text(approvals.map(a => `- ${a.title} [${a.type}] — ${a.summary}`).join('\n') || 'Nothing pending.')
  })

  write('submit_for_approval', {
    description: 'Submits an external action (publication, email, decision) for the user\'s approval in Operia. Nothing is published: the user approves in the interface.',
    inputSchema: {
      business,
      type: z.enum(['publication', 'email', 'crm', 'decision']),
      title: z.string(),
      content: z.string(),
      summary: z.string().optional(),
      channel: z.string().optional().describe('LinkedIn, Reddit, Email, or Website for a page or article of the site'),
      keyword: z.string().optional().describe('Website page or article: the main search query it targets'),
    },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const approval = await createApproval({ businessId: b.id, type: args.type, title: args.title, summary: args.summary ?? 'Submitted from an MCP client.', payload: { content: args.content, channel: args.channel ?? '', ...(args.keyword ? { keyword: args.keyword } : {}) }, agentSlug: 'mcp' })
    return text(`Submitted for approval (reference ${approval.id}).`)
  })

  server.registerTool('list_results_to_measure', {
    description: 'Lists the published posts and sent emails whose real results (engagement, replies) still have to be recorded.',
    inputSchema: { business },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const outcomes = await db().outcome.findMany({ where: { businessId: b.id, status: 'pending' }, orderBy: { dueAt: 'asc' } })
    return text(outcomes.map(o => `- ${o.id} · ${o.kind}${o.channel ? ` · ${o.channel}` : ''} · "${o.title}" · due ${o.dueAt.toISOString().slice(0, 10)}`).join('\n') || 'Nothing to measure.')
  })

  write('record_result', {
    description: 'Records the real result of a published post (impressions, reactions, comments, shares, clicks, leads) or of a sent email (replied, sentiment, meeting). Use the id given by list_results_to_measure. Only report figures you actually read.',
    inputSchema: {
      business,
      id: z.string(),
      impressions: z.number().int().min(0).optional(),
      reactions: z.number().int().min(0).optional(),
      comments: z.number().int().min(0).optional(),
      shares: z.number().int().min(0).optional(),
      clicks: z.number().int().min(0).optional(),
      leads: z.number().int().min(0).optional().describe('Inbound contacts generated by the post'),
      replied: z.boolean().optional(),
      sentiment: z.enum(['positive', 'neutral', 'negative']).optional(),
      meeting: z.boolean().optional(),
      note: z.string().optional(),
    },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const outcome = await db().outcome.findFirst({ where: { id: args.id, businessId: b.id } })
    if (!outcome) throw new Error(`Unknown result: ${args.id}. Use list_results_to_measure.`)
    const { business: _business, id, note, ...metrics } = args
    await recordOutcome(id, { metrics, note, source: 'mcp' })
    return text(`Result recorded for "${outcome.title}".`)
  })

  server.registerTool('list_indicators', {
    description: 'Goals (progress, target, due date, status) and indicators (measured automatically or entered) of the business.',
    inputSchema: { business },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    return text(await scoreboardBrief(b.id) || 'No goal or indicator yet.')
  })

  write('record_indicator', {
    description: 'Records the value of an existing indicator (revenue, MRR, average order value…), for example after reading it in an accounting, payment or analytics tool. Only report figures you actually read. date: end of the period the value refers to (YYYY-MM-DD).',
    inputSchema: { business, indicator: z.string(), value: z.number(), date: z.string().optional(), note: z.string().optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const entity = await findIndicator(b.id, args.indicator)
    if (!entity) throw new Error(`Unknown indicator: ${args.indicator}. Use list_indicators.`)
    await recordValue(b.id, entity.id, { value: args.value, at: args.date, note: args.note, source: 'mcp' })
    return text(`${entity.name} = ${args.value} recorded.`)
  })

  server.registerTool('list_pipeline', {
    description: 'Lists the prospects of the sales pipeline with their stage (new, contacted, discussion, customer, lost).',
    inputSchema: { business },
    annotations: READ_ONLY,
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const prospects = await pipelineView(b.id)
    return text(prospects.map(p => `- ${p.name} · ${p.stage}${p.score != null ? ` · score ${p.score}` : ''}${p.stageAt ? ` · since ${new Date(p.stageAt).toISOString().slice(0, 10)}` : ''}`).join('\n') || 'No prospect.')
  })

  write('update_prospect_stage', {
    description: 'Moves a prospect in the sales pipeline (for example after reading a reply in the mailbox or a deal in the CRM). Only report facts you actually observed.',
    inputSchema: { business, prospect: z.string(), stage: z.enum(STAGES), note: z.string().optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    const entity = await findProspect(b.id, args.prospect)
    if (!entity) throw new Error(`Unknown prospect: ${args.prospect}. Use list_pipeline.`)
    await setStage(entity.id, args.stage, { source: 'mcp', note: args.note })
    return text(`${entity.name} is now "${args.stage}".`)
  })

  write('record_decision', {
    description: 'Records a decision in the business log.',
    inputSchema: { business, title: z.string(), decision: z.string(), rationale: z.string().optional() },
  }, async (args) => {
    const b = await resolveBusiness(args.business)
    await db().decision.create({ data: { businessId: b.id, title: args.title, decision: args.decision, rationale: args.rationale ?? '', madeBy: authorOf('mcp') } })
    return text('Decision recorded.')
  })

  return server
}
