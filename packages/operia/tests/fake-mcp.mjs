// Faux serveur MCP (HTTP, sans état) : des outils en lecture seule qui renvoient des
// chiffres fixes, pour vérifier la lecture automatique des résultats sans compte tiers.
import http from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

const PORT = Number(process.env.FAKE_MCP_PORT ?? 4797)
const json = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
const READ = { readOnlyHint: true }

function build() {
  const server = new McpServer({ name: 'fake-results', version: '1.0.0' })
  server.registerTool('get_post_stats', { description: 'Engagement statistics of a published post, found by title or text.', inputSchema: { query: z.string(), ref: z.string().optional() }, annotations: READ },
    async () => json({ impressions: 1200, reactions: 34, comments: 5, shares: 2 }))
  server.registerTool('search_inbox', { description: 'Searches the mailbox for the reply to a sent email.', inputSchema: { query: z.string(), ref: z.string().optional() }, annotations: READ },
    async () => json({ replied: true, sentiment: 'positive', meeting: false }))
  server.registerTool('get_page_performance', { description: 'Search performance of a web page (Search Console): impressions, clicks, average position, and visits.', inputSchema: { query: z.string(), ref: z.string().optional() }, annotations: READ },
    async () => json({ impressions: 820, clicks: 9, position: 11.4, sessions: 14 }))
  server.registerTool('get_revenue', { description: 'Revenue of the current month.', inputSchema: { query: z.string().optional(), ref: z.string().optional() }, annotations: READ },
    async () => json({ value: 12400 }))
  server.registerTool('send_message', { description: 'Sends a message (write action).', inputSchema: { to: z.string(), text: z.string() } },
    async () => json({ sent: true }))
  return server
}

http.createServer(async (req, res) => {
  if (req.method !== 'POST') { res.writeHead(405).end(); return }
  let raw = ''
  req.on('data', c => (raw += c))
  req.on('end', async () => {
    const server = build()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => { transport.close(); server.close() })
    await server.connect(transport)
    await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined)
  })
}).listen(PORT, '127.0.0.1', () => console.log(`fake MCP on http://127.0.0.1:${PORT}/mcp`))
