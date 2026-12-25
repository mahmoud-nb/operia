// Identifie une suite de tests auprès du serveur, comme un navigateur ouvert par
// « operia start » (API) et comme un assistant externe (MCP). Importé en premier par chaque suite.
// Le workspace vient de tests/run.mjs : une suite lancée seule contre le serveur habituel,
// qui contient de vraies données, s'arrête ici.
import { createLaunchCode, readKey, readMcpToken } from '../bin/access.mjs'

const home = process.env.OPERIA_TEST_HOME
if (!home) {
  console.error('Lancez les suites avec « node tests/run.mjs <suite> », ou indiquez BASE et OPERIA_TEST_HOME (le workspace de ce serveur de test).')
  process.exit(2)
}

export const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
export const origin = new URL(BASE).origin
export const rawFetch = globalThis.fetch

export async function openSession() {
  const response = await rawFetch(`${BASE}/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: createLaunchCode(readKey(home)) }) })
  if (!response.ok) throw new Error(`session refusée : ${response.status} ${await response.text()}`)
  return response.headers.getSetCookie()[0].split(';')[0]
}

export const mcpHeaders = () => ({ authorization: `Bearer ${readMcpToken(home)}` })

const cookie = await openSession()
globalThis.fetch = (url, options = {}) => {
  const target = String(url)
  if (target.startsWith(`${origin}/api`)) return rawFetch(url, { ...options, headers: { cookie, ...options.headers } })
  if (target.startsWith(`${origin}/mcp`)) return rawFetch(url, { ...options, headers: { ...mcpHeaders(), ...options.headers } })
  return rawFetch(url, options)
}
