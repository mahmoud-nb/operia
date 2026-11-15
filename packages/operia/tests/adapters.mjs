// Vérifie les adaptateurs Claude et « compatible OpenAI » à travers l'application,
// contre le faux fournisseur local (aucun appel externe).
// Usage : `node tests/fake-llm.mjs` dans un terminal, puis `node tests/adapters.mjs`.
const BASE = process.env.BASE || 'http://127.0.0.1:4747/api'
const FAKE = 'http://127.0.0.1:4799'
let business = ''

async function api(method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(business ? { 'x-business': business } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message}`)
  return json
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function ask(text) {
  const { conversationId } = await api('POST', '/chat', { text })
  for (let i = 0; i < 30; i++) {
    await sleep(700)
    const c = await api('GET', `/conversations/${conversationId}`)
    const last = c.messages.at(-1)
    if (last.role === 'orchestrator') return { text: last.content, runId: last.meta.runId, kind: last.kind }
  }
  throw new Error('pas de réponse')
}

const state = await api('GET', '/state')
if (!state.businesses.length) throw new Error('Aucun business : lancez avant « node tests/e2e.mjs ».')
business = state.businesses.at(-1).id
console.log('business :', state.businesses.at(-1).name)

// ── Anthropic ──
await api('PATCH', '/providers/anthropic', { apiKey: 'sk-test-fake', baseUrl: FAKE, enabled: true })
let reply = await ask('Qui sont nos clients cibles ?')
let run = await api('GET', `/runs/${reply.runId}`)
console.log('\n[anthropic] réponse :', reply.kind, '|', reply.text)
console.log('[anthropic] run :', { provider: run.provider, model: run.model, status: run.status, in: run.inputTokens, out: run.outputTokens, cost: run.cost, tools: run.trace.map(t => `${t.tool}${t.error ? '(err)' : ''}`) })
const expected = ((1200 * 4 + 300 * 4 * 0.1 + 40 * 20) + (1200 * 4 + 300 * 4 * 0.1 + 80 * 20)) / 1e6
console.log('[anthropic] coût attendu :', expected, '→', Math.abs(run.cost - expected) < 1e-9 ? 'OK' : 'ÉCART')
const recommendation = (await api('GET', '/agents')).models
console.log('[anthropic] modèles par agent :', Object.fromEntries(Object.entries(recommendation).slice(0, 4).map(([k, v]) => [k, v.model])))

// Clé invalide → message lisible
await api('PATCH', '/providers/anthropic', { baseUrl: 'http://127.0.0.1:4798' })
reply = await ask('Test réseau')
console.log('[anthropic] fournisseur injoignable :', reply.kind, '|', reply.text.slice(0, 120))
await api('PATCH', '/providers/anthropic', { apiKey: '', baseUrl: '', enabled: false })

// ── Compatible OpenAI ──
await api('PATCH', '/providers/custom', { apiKey: 'sk-openai-fake', baseUrl: FAKE, enabled: true })
const test = await api('POST', '/providers/custom/test')
console.log('\n[openai-compat] test :', test)
const custom = (await api('GET', '/providers')).providers.find(p => p.id === 'custom')
console.log('[openai-compat] modèles découverts :', custom.models.map(m => `${m.id}:${m.tier}`))
reply = await ask('Quels sont nos concurrents ?')
run = await api('GET', `/runs/${reply.runId}`)
console.log('[openai-compat] réponse :', reply.kind, '|', reply.text)
console.log('[openai-compat] run :', { provider: run.provider, model: run.model, status: run.status, in: run.inputTokens, out: run.outputTokens, tools: run.trace.map(t => t.tool) })
await api('PATCH', '/providers/custom', { apiKey: '', baseUrl: '', enabled: false, models: [] })

const log = await (await fetch(FAKE + '/__log')).json()
console.log('\nRequêtes reçues par le faux fournisseur :')
for (const entry of log) console.log(JSON.stringify(entry))
console.log('\nsimulation de nouveau active :', (await api('GET', '/state')).simulation)
