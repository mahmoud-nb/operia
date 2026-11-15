// Chemins secondaires : boucle d'amélioration, versions, revue stratégique, hooks,
// workflows, tâche du roadmap, client MCP, relations, suppression.
const BASE = process.env.BASE || 'http://127.0.0.1:4747/api'
let business = ''
async function api(method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(business ? { 'x-business': business } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message}`)
  return json
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
async function waitMission(id) {
  for (let i = 0; i < 40; i++) {
    await sleep(700)
    const m = await api('GET', `/missions/${id}`)
    if (['done', 'failed'].includes(m.status)) return m
  }
  throw new Error('mission trop longue')
}

const b = await api('POST', '/businesses', { name: 'Test Extras', activity: 'Cabinet de conseil en organisation pour PME industrielles.' })
business = b.id
ok('business', { template: b.template })
await api('POST', '/discovery/extract')
const cfg = await api('GET', '/onboarding/config')
await api('POST', '/onboarding/configure', { agents: cfg.agents.filter(a => a.enabled).map(a => a.slug) })
await api('POST', '/onboarding/activate', await api('POST', '/onboarding/propose'))

// Workflow avec paramètre requis
try { await api('POST', '/workflows/prospect-qualification/start', { params: {} }) }
catch (e) { ok('paramètre requis contrôlé', e.message.slice(0, 80)) }
const wf = await api('POST', '/workflows/prospect-qualification/start', { params: { prospect: 'Exemple Industrie SA' } })
ok('workflow instancié', wf.title)
await api('POST', `/missions/${wf.id}/approve`)
const done = await waitMission(wf.id)
ok('mission workflow', { status: done.status, steps: done.tasks.map(t => `${t.agentSlug}:${t.status}`), approvals: done.approvals.map(a => a.type) })

// Boucle d'amélioration : note → proposition → validation → version → retour arrière
const run = done.runs.find(r => r.agentSlug === 'account-analyst')
await api('POST', `/runs/${run.id}/rate`, { rating: 2, feedback: 'Trop générique, pas assez de faits sur le prospect.' })
const proposal = await api('POST', '/agents/account-analyst/improve')
ok('révision proposée', { type: proposal.type, title: proposal.title })
await api('POST', `/approvals/${proposal.id}/decide`, { action: 'approve' })
await sleep(1200)
let agent = await api('GET', '/agents/account-analyst')
const approvalAfter = (await api('GET', '/approvals?status=history')).items.find(a => a.id === proposal.id)
ok('révision appliquée', { version: agent.agent.version, versions: agent.versions.length, approval: approvalAfter?.status, ajout: agent.agent.instructions.includes('Ajustements') })
await api('POST', '/agents/account-analyst/rollback', { version: 1 })
agent = await api('GET', '/agents/account-analyst')
ok('retour arrière', { version: agent.agent.version, restauré: !agent.agent.instructions.includes('Ajustements') })

// Tâche du roadmap lancée directement
const tasks = await api('GET', '/tasks')
const runnable = tasks.find(t => t.agentSlug && t.status === 'todo')
const m2 = await api('POST', `/tasks/${runnable.id}/run`)
const done2 = await waitMission(m2.id)
ok('tâche du roadmap exécutée', { status: done2.status, tâche: (await api('GET', '/tasks')).find(t => t.id === runnable.id).status })

// Revue stratégique, hook personnalisé, décision
const review = await api('POST', '/advisor/review')
ok('revue stratégique', { created: review.created })
const hook = await api('POST', '/hooks', { event: 'mission.completed', action: 'insight.create', params: { title: 'Mission terminée : {{title}}', detail: 'Relire les livrables.' } })
ok('hook créé', hook.name)
const wf2 = await api('POST', '/workflows/roadmap-review/start', { params: {}, autoApprove: true })
await waitMission(wf2.id)
await sleep(1500)
const insights = await api('GET', '/insights?status=new')
ok('hook personnalisé déclenché', insights.filter(i => i.origin === 'hook').map(i => i.title))
await api('DELETE', `/hooks/${hook.id}`)

// Entités, relations, graphe, recherche
const p = await api('POST', '/entities', { type: 'product', name: 'Audit flash', summary: 'Diagnostic organisationnel en 5 jours', data: { pricing: '4 500 €' } })
const s = await api('POST', '/entities', { type: 'segment', name: 'PME industrielles', summary: '50 à 250 salariés' })
await api('POST', '/relations', { fromId: p.id, toId: s.id, type: 'targets' })
const graph = await api('GET', '/graph')
ok('graphe', { nodes: graph.nodes.length, relations: graph.edges.filter(e => e.kind === 'relation').length })
ok('recherche', (await api('GET', '/memory/search?q=audit%20diagnostic')).slice(0, 2).map(h => h.title))
await api('PUT', '/memory/docs/processes', { content: '## Règles de communication\nTon sobre, pas de superlatifs, vouvoiement. Toujours citer un cas concret.' })
ok('complétude après ajouts', (await api('GET', '/memory')).completeness.score)

// Client MCP : Operia se connecte à son propre serveur MCP
const origin = new URL(BASE).origin
await api('POST', '/connectors', { name: 'Operia (auto-test)', transport: 'http', url: `${origin}/mcp` })
const refreshed = await api('POST', '/connectors/operia-auto-test-/refresh').catch(async () => api('POST', `/connectors/${(await api('GET', '/connectors')).find(c => c.name === 'Operia (auto-test)').slug}/refresh`))
ok('client MCP : outils découverts', refreshed.tools.map(t => `${t.name}:${t.level}`).slice(0, 5))
const slug = (await api('GET', '/connectors')).find(c => c.name === 'Operia (auto-test)').slug
await api('DELETE', `/connectors/${slug}`)

// Suppression du business (mémoire archivée)
const full = await api('GET', '/business')
await api('DELETE', `/business?confirm=${full.code}`)
ok('business supprimé', (await api('GET', '/state')).businesses.length)
