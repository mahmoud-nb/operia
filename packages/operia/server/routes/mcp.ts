import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { buildMcpServer } from '../core/mcp/server'

// Point d'accès MCP (Streamable HTTP, sans état) : http://localhost:4747/mcp
export default defineEventHandler(async (event) => {
  if (event.method !== 'POST') {
    setResponseStatus(event, 405)
    return { jsonrpc: '2.0', error: { code: -32000, message: 'Méthode non autorisée : utilisez POST.' }, id: null }
  }
  const body = await readBody(event)
  const server = buildMcpServer()
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  event.node.res.on('close', () => {
    void transport.close()
    void server.close()
  })
  await server.connect(transport)
  await transport.handleRequest(event.node.req, event.node.res, body)
  event._handled = true
})
