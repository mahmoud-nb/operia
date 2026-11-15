import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { z } from 'zod'
import { decrypt } from '../crypto'
import { db } from '../db'
import { createApproval, registerExecutor } from '../governance'
import { BRAND } from '../paths'
import type { ToolImpl } from '../tools'

// MCP Manager : MCP (Model Context Protocol) est le standard d'intégration des
// connecteurs. Un connecteur = un serveur MCP local (stdio) ou distant (HTTP),
// ajouté explicitement par l'utilisateur. Ses outils en lecture sont utilisables
// directement ; tous les autres passent par une validation humaine.

export interface ConnectorTool {
  name: string
  description: string
  schema: Record<string, any>
  level: 'read' | 'execute'
}

const clients = new Map<string, Client>()

function parseSecret(secret: string): Record<string, string> {
  try {
    const parsed = JSON.parse(decrypt(secret) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  }
  catch {
    return {}
  }
}

async function connect(slug: string): Promise<Client> {
  const existing = clients.get(slug)
  if (existing) return existing

  const row = await db().connector.findUniqueOrThrow({ where: { slug } })
  if (row.kind !== 'mcp') throw new Error(`Le connecteur « ${row.name} » n'est pas un serveur MCP.`)
  const config = row.config as Record<string, any>
  const secrets = parseSecret(row.secret)

  const client = new Client({ name: BRAND.slug, version: BRAND.version })
  if (config.transport === 'http') {
    if (!config.url) throw new Error('Adresse du serveur MCP manquante.')
    await client.connect(new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: secrets } }))
  }
  else {
    if (!config.command) throw new Error('Commande du serveur MCP manquante.')
    const env = Object.fromEntries(Object.entries({ ...process.env, ...secrets }).filter(([, v]) => typeof v === 'string')) as Record<string, string>
    await client.connect(new StdioClientTransport({ command: String(config.command), args: (config.args ?? []).map(String), env }))
  }
  client.onclose = () => clients.delete(slug)
  clients.set(slug, client)
  return client
}

export async function disconnect(slug: string): Promise<void> {
  const client = clients.get(slug)
  clients.delete(slug)
  await client?.close().catch(() => {})
}

/** Se connecte, liste les outils et classe chacun par niveau de gouvernance. */
export async function refreshConnector(slug: string): Promise<ConnectorTool[]> {
  await disconnect(slug)
  const row = await db().connector.findUniqueOrThrow({ where: { slug } })
  const previous = (row.tools as unknown as ConnectorTool[]) ?? []
  try {
    const client = await connect(slug)
    const { tools } = await client.listTools()
    const next: ConnectorTool[] = tools.map((tool) => {
      const known = previous.find(p => p.name === tool.name)
      return {
        name: tool.name,
        description: tool.description ?? '',
        schema: tool.inputSchema as Record<string, any>,
        // Le niveau déjà choisi par l'utilisateur est conservé ; sinon seuls les
        // outils explicitement déclarés en lecture seule sont utilisables sans validation.
        level: known?.level ?? (tool.annotations?.readOnlyHint === true ? 'read' : 'execute'),
      }
    })
    await db().connector.update({ where: { slug }, data: { tools: next as never, status: 'connected', error: '' } })
    return next
  }
  catch (error: any) {
    await db().connector.update({ where: { slug }, data: { status: 'error', error: String(error?.message ?? error).slice(0, 500) } })
    throw error
  }
}

export async function callConnectorTool(slug: string, name: string, args: Record<string, any>): Promise<string> {
  const client = await connect(slug)
  const result = await client.callTool({ name, arguments: args })
  const parts = Array.isArray(result.content) ? result.content : []
  const text = parts.map((part: any) => (part.type === 'text' ? part.text : `[${part.type}]`)).join('\n')
  if (result.isError) throw new Error(text || 'Le connecteur a renvoyé une erreur.')
  return text || 'Action réalisée.'
}

/** Outils des connecteurs attribués à un agent, enveloppés dans la gouvernance. */
export async function connectorTools(slugs: string[]): Promise<ToolImpl[]> {
  if (!slugs.length) return []
  const rows = await db().connector.findMany({ where: { slug: { in: slugs }, kind: 'mcp', enabled: true } })
  const tools: ToolImpl[] = []
  for (const row of rows) {
    for (const def of (row.tools as unknown as ConnectorTool[]) ?? []) {
      tools.push({
        name: `mcp__${row.slug}__${def.name}`.replace(/[^\w-]/g, '_').slice(0, 64),
        label: `${row.name} · ${def.name}`,
        description: `[Connecteur ${row.name}${def.level === 'execute' ? ' — soumis à validation humaine' : ''}] ${def.description}`.slice(0, 1000),
        level: def.level === 'read' ? 'read' : 'execute',
        group: 'connector',
        schema: z.record(z.string(), z.any()),
        rawSchema: def.schema,
        async run(input, ctx) {
          if (def.level === 'read') return callConnectorTool(row.slug, def.name, input as Record<string, any>)
          const approval = await createApproval({
            businessId: ctx.business.id,
            type: 'tool',
            title: `${row.name} : ${def.name}`,
            summary: `L'agent ${ctx.agent.name} demande à exécuter « ${def.name} » via le connecteur ${row.name}.`,
            payload: { execution: { kind: 'mcp', connector: row.slug, tool: def.name, args: input }, content: JSON.stringify(input, null, 2) },
            agentSlug: ctx.agent.slug,
            missionId: ctx.missionId,
            taskId: ctx.taskId,
            runId: ctx.runId,
          })
          ctx.effects.push({ type: 'approval', id: approval.id, label: `À valider : ${row.name} · ${def.name}` })
          return `Action préparée et soumise à la validation de l'utilisateur (référence ${approval.id}). Elle n'est pas encore exécutée.`
        },
      } as ToolImpl)
    }
  }
  return tools
}

export function registerMcpExecutor(): void {
  registerExecutor('mcp', async ({ payload }) => {
    const { connector, tool, args } = payload.execution
    return callConnectorTool(connector, tool, args ?? {})
  })
}
