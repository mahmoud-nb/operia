import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { buildMcpServer } from '../core/mcp/server'
import { asPerson, type Person } from '../core/person'

// Point d'accès MCP (Streamable HTTP, sans état) : http://localhost:4747/mcp
export default defineEventHandler(async (event) => {
  if (event.method !== 'POST') {
    setResponseStatus(event, 405)
    return { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: use POST.' }, id: null }
  }
  const body = await readBody(event)
  // Fixée par le garde d'après le jeton : ses droits et ses business sont ceux de l'assistant.
  const person = event.context.person as Person
  const server = asPerson(person, buildMcpServer)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  event.node.res.on('close', () => {
    void transport.close()
    void server.close()
  })
  await asPerson(person, async () => {
    await server.connect(transport)
    await transport.handleRequest(event.node.req, event.node.res, body)
  })
  event._handled = true
})
