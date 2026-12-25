// Vérifie les adaptateurs Claude et « compatible OpenAI » à travers l'application,
// contre le faux fournisseur local (aucun appel externe).
// Usage : `node tests/fake-llm.mjs` dans un terminal, puis `node tests/adapters.mjs`.
// Pour vérifier aussi les tarifs automatiques : serveur lancé avec
// OPERIA_PRICES_URL=http://127.0.0.1:4799/api/v1/models, et FAKE_PRICES=1 pour ce script.
import './session.mjs'

const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
const FAKE = `http://127.0.0.1:${process.env.FAKE_LLM_PORT ?? 4799}`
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
// Coût attendu au tarif du modèle effectivement retenu par le routage.
const price = (await api('GET', '/providers')).providers.find(p => p.id === 'anthropic').models.find(m => m.id === run.model)
const expected = ((1200 * price.in + 300 * price.in * 0.1 + 40 * price.out) + (1200 * price.in + 300 * price.in * 0.1 + 80 * price.out)) / 1e6
console.log('[anthropic] coût attendu :', expected, '→', Math.abs(run.cost - expected) < 1e-9 ? 'OK' : 'ÉCART')
if (Math.abs(run.cost - expected) >= 1e-9) throw new Error('coût Anthropic inattendu')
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

// Tarifs : catalogue public (OpenRouter imité par le faux fournisseur), saisie manuelle, suggestion.
// Les vérifications exigent un serveur lancé avec OPERIA_PRICES_URL=http://127.0.0.1:4799/api/v1/models.
const strict = process.env.FAKE_PRICES === '1'
const expect = (condition, message) => {
  if (condition) return
  if (strict) throw new Error(message)
  console.log(`  (vérification ignorée sans FAKE_PRICES=1 : ${message})`)
}
console.log('[tarifs] après le test :', test.prices)
let large = custom.models.find(m => m.id === 'fake-large')
console.log('[tarifs] fake-large :', { in: large.in, out: large.out, cacheRead: large.cacheRead, source: large.priceSource })
expect(large.priceSource === 'openrouter' && large.in === 2 && large.out === 8, 'tarif de fake-large non repris du catalogue public')
expect(test.prices?.missing?.includes('fake-mini'), 'fake-mini devrait rester sans tarif (aucune correspondance exacte)')
const edited = custom.models.map(m => (m.id === 'fake-large' ? { ...m, in: 3, out: 9 } : m))
await api('PATCH', '/providers/custom', { models: edited })
const retest = await api('POST', '/providers/custom/test')
large = (await api('GET', '/providers')).providers.find(p => p.id === 'custom').models.find(m => m.id === 'fake-large')
console.log('[tarifs] après saisie manuelle et nouveau test :', { in: large.in, out: large.out, source: large.priceSource, hint: large.priceHint && `${large.priceHint.source} ${large.priceHint.in}/${large.priceHint.out}` }, retest.prices)
expect(large.priceSource === 'manual' && large.in === 3, 'un tarif saisi à la main a été écrasé')
expect(large.priceHint?.in === 2 && retest.prices?.hints === 1, 'écart avec le tarif de référence non signalé')
const comparison = await api('GET', '/models/compare')
const row = comparison.rows.find(r => r.key === 'custom:fake-large')
console.log('[comparatif] profil :', comparison.profile, '| fake-large :', row && { typicalCost: row.typicalCost, source: row.priceSource, observed: row.observed?.runs ?? 0 })
expect(row && row.typicalCost > 0, 'coût d’une exécution type absent du comparatif')
reply = await ask('Quels sont nos concurrents ?')
run = await api('GET', `/runs/${reply.runId}`)
console.log('[openai-compat] réponse :', reply.kind, '|', reply.text)
console.log('[openai-compat] run :', { provider: run.provider, model: run.model, status: run.status, in: run.inputTokens, out: run.outputTokens, tools: run.trace.map(t => t.tool) })

// Embeddings par le fournisseur personnalisé : index revectorisé, recherche par le sens.
await api('PUT', '/embeddings', { model: 'custom:fake-embed-v1' })
await api('POST', '/entities', { type: 'offer', name: 'Pro plan', summary: 'Pricing: 49 per month, billed yearly.' })
let index
for (let i = 0; i < 40; i++) {
  await sleep(500)
  index = await api('GET', '/memory/index')
  if (index.model === 'custom:fake-embed-v1' && index.total > 0 && !index.pending && !index.running) break
}
console.log('\n[embeddings] index :', { model: index.model, semantic: index.semantic, total: index.total, ready: index.ready, tokens: index.tokens, error: index.lastError })
if (index.model !== 'custom:fake-embed-v1' || index.pending) throw new Error('index non revectorisé avec le fournisseur personnalisé')
const hits = await api('GET', `/memory/search?q=${encodeURIComponent('how expensive is it')}`)
console.log('[embeddings] recherche par le sens :', hits.slice(0, 3).map(h => `${h.kind}:${h.match}:${h.title}`))
if (hits[0]?.title !== 'Pro plan' || hits[0]?.match !== 'semantic') throw new Error('la recherche sémantique ne trouve pas l’offre')
await api('PUT', '/embeddings', { model: 'auto' })

// ── Choix des modèles : stratégies, repli automatique, escalade d'une étape faible ──
const must = (condition, message) => { if (!condition) throw new Error(message) }
const chosen = (plan, tier) => plan.tiers.find(t => t.tier === tier).chosen
await api('PUT', '/routing', { reasoning: '', balanced: '', fast: '' })
await api('PATCH', '/providers/custom', {
  models: [
    { id: 'fake-large', label: 'fake-large', tier: 'reasoning', in: 3, out: 9 },
    { id: 'fake-mini', label: 'fake-mini', tier: 'balanced', in: 0.5, out: 1 },
    { id: 'fake-broken', label: 'fake-broken', tier: 'balanced', in: 0.1, out: 0.2 },
  ],
})
let plan = await api('PUT', '/routing/policy', { strategy: 'quality', fallback: true, escalation: false })
const quality = chosen(plan, 'balanced')
plan = await api('PUT', '/routing/policy', { strategy: 'balanced' })
const balanced = chosen(plan, 'balanced')
console.log('\n[routage] niveau équilibré :', { qualité: quality.model, équilibrée: balanced.model, raison: balanced.reason, repli: plan.tiers.find(t => t.tier === 'balanced').alternatives.map(a => a.model) })
must(quality.model === 'fake-mini' && balanced.model === 'fake-broken', 'les stratégies devraient retenir des modèles différents')
console.log('[routage] conseils :', plan.hints.map(h => h.id))

// Résultats réels : emails mesurés, rédigés par deux modèles. fake-mini obtient nettement
// plus de réponses que la moyenne, fake-broken nettement moins : le moins cher est écarté.
// Les résultats sont écrits directement dans la base : SQLite seulement.
if ((await api('GET', '/database')).dialect !== 'sqlite') console.log('[routage] résultats réels : vérifiés sur SQLite seulement (données de test écrites dans le fichier)')
else {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(`${(await api('GET', '/state')).home}/data/operia.db`)
  const insert = db.prepare(`INSERT INTO "Outcome" ("id", "businessId", "kind", "channel", "title", "model", "status", "metrics", "source", "dueAt", "measuredAt", "createdAt", "updatedAt") VALUES (?, ?, 'email', 'Email', ?, ?, 'measured', ?, 'manual', ?, ?, ?, ?)`)
  const now = new Date().toISOString()
  for (let i = 0; i < 15; i++) {
    insert.run(`routing-test-mini-${i}`, business, `routing-test ${i}`, 'custom:fake-mini', JSON.stringify({ replied: i < 9 }), now, now, now, now)
    insert.run(`routing-test-broken-${i}`, business, `routing-test ${i}`, 'custom:fake-broken', JSON.stringify({ replied: i < 1 }), now, now, now, now)
  }
  try {
    const withResults = await api('PUT', '/routing/policy', { strategy: 'balanced', useResults: true })
    const pick = chosen(withResults, 'balanced')
    const hint = withResults.hints.find(h => h.id === 'resultsChanged')
    console.log('[routage] résultats réels :', { retenu: pick.model, raison: pick.reason, résultats: pick.results, conseil: hint?.params })
    must(pick.model === 'fake-mini' && pick.results?.verdict === 'better' && hint?.params?.other === 'fake-broken', 'les résultats réels n’ont pas changé le choix du modèle')
    const compare = await api('GET', '/models/compare')
    must(compare.rows.find(r => r.key === 'custom:fake-broken')?.results?.verdict === 'worse', 'le comparatif n’affiche pas les résultats réels')
    const without = await api('PUT', '/routing/policy', { useResults: false })
    must(chosen(without, 'balanced').model === 'fake-broken' && without.hints.some(h => h.id === 'resultsIgnored'), 'l’option « résultats réels » désactivée devrait rendre le choix au coût')
    await api('PUT', '/routing/policy', { useResults: true })
  }
  finally {
    db.prepare(`DELETE FROM "Outcome" WHERE "id" LIKE 'routing-test-%'`).run()
    db.close()
  }
}

// Repli : le modèle épinglé est en panne, le suivant prend le relais dans la même exécution.
await api('PUT', '/routing', { reasoning: 'custom:fake-broken', balanced: '', fast: '' })
reply = await ask('Quels sont nos concurrents ?')
run = await api('GET', `/runs/${reply.runId}`)
console.log('[routage] repli :', { status: run.status, modèle: `${run.provider}:${run.model}`, replis: run.routing.fallbacks })
must(run.status === 'done' && run.model !== 'fake-broken' && run.routing.fallbacks[0]?.from === 'custom:fake-broken', 'le repli automatique n’a pas pris le relais')
await api('PUT', '/routing', { reasoning: '', balanced: '', fast: '' })

// Escalade : l'orchestrateur juge les étapes faibles (1/5), elles sont refaites avec un modèle plus puissant.
await api('PATCH', '/providers/custom', {
  models: [
    { id: 'fake-large', label: 'fake-large', tier: 'reasoning', in: 3, out: 9 },
    { id: 'fake-mini', label: 'fake-mini', tier: 'balanced', in: 0.5, out: 1 },
  ],
})
await api('PUT', '/routing/policy', { escalation: true, escalateBelow: 2 })
const mission = await api('POST', '/workflows/prospect-qualification/start', { params: { prospect: 'Exemple Escalade SA' } })
await api('POST', `/missions/${mission.id}/approve`)
let finished
for (let i = 0; i < 60; i++) {
  await sleep(700)
  finished = await api('GET', `/missions/${mission.id}`)
  if (['done', 'failed'].includes(finished.status)) break
}
const steps = await Promise.all(finished.runs.filter(r => r.purpose === 'agent.step').map(r => api('GET', `/runs/${r.id}`)))
const escalations = steps.filter(r => r.routing?.escalatedFrom)
console.log('[routage] escalade :', { mission: finished.status, étapes: steps.map(r => `${r.model}${r.autoScore != null ? ` (${r.autoScore}/5)` : ''}${r.routing?.escalatedFrom ? ' ← escalade' : ''}`) })
must(finished.status === 'done' && escalations.length >= 1 && escalations.every(r => r.model === 'fake-large' && r.routing.source === 'escalation'), 'les étapes faibles n’ont pas été refaites avec un modèle plus puissant')
await api('PUT', '/routing/policy', { strategy: 'balanced', escalation: false, fallback: true })

await api('PATCH', '/providers/custom', { apiKey: '', baseUrl: '', enabled: false, models: [] })

const log = await (await fetch(FAKE + '/__log')).json()
console.log('\nRequêtes reçues par le faux fournisseur :')
for (const entry of log) console.log(JSON.stringify(entry))
console.log('\nsimulation de nouveau active :', (await api('GET', '/state')).simulation)
