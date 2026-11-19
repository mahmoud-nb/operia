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

// Résultats réels : email de prospection envoyé → réponse mesurée → statistiques, contexte et révision.
const emailApproval = done.approvals.find(a => a.type === 'email')
if (!emailApproval) throw new Error('la prise de contact devrait être un email')
await api('POST', `/approvals/${emailApproval.id}/decide`, { action: 'approve' })
await sleep(500)
await api('POST', `/approvals/${emailApproval.id}/decide`, { action: 'manual_done', note: 'Envoyé' })
let emailOutcome
for (let i = 0; i < 20 && !emailOutcome; i++) {
  await sleep(300)
  emailOutcome = (await api('GET', '/outcomes?status=pending')).items.find(o => o.approvalId === emailApproval.id)
}
if (!emailOutcome) throw new Error('aucun résultat à mesurer pour l’email')
ok('email : résultat à mesurer', { channel: emailOutcome.channel, agent: emailOutcome.agentSlug, skill: emailOutcome.skillSlug, model: emailOutcome.model, due: emailOutcome.due })
if (emailOutcome.due) {
  // Échéance immédiate (OPERIA_OUTCOME_DELAY_DAYS=0) : le conseil « résultats à saisir » apparaît.
  let insights = []
  for (let i = 0; i < 10 && !insights.some(x => x.fingerprint === 'outcome:due'); i++) {
    await sleep(500)
    insights = await api('GET', '/insights?status=new')
  }
  if (!insights.some(x => x.fingerprint === 'outcome:due')) throw new Error('conseil « résultats à saisir » absent')
  ok('conseil : résultats à saisir', insights.find(x => x.fingerprint === 'outcome:due').title)
}
await api('POST', `/outcomes/${emailOutcome.id}`, { metrics: { replied: true, sentiment: 'positive', meeting: true } })
const prospector = await api('GET', `/agents/${emailOutcome.agentSlug}`)
if (prospector.outcomes?.emails?.replies !== 1) throw new Error('statistiques de résultats absentes de la fiche agent')
ok('fiche agent : résultats', prospector.outcomes.emails)
const brief = await api('POST', '/chat', { text: 'Quels résultats avons-nous obtenus ?' })
ok('conversation après résultats', Boolean(brief.conversationId))

// Boucle d'amélioration : note → proposition → validation → version → retour arrière
const run = done.runs.find(r => r.agentSlug === 'account-analyst')
await api('POST', `/runs/${run.id}/rate`, { rating: 2, feedback: 'Trop générique, pas assez de faits sur le prospect.' })
const proposal = await api('POST', '/agents/account-analyst/improve')
ok('révision proposée', { type: proposal.type, title: proposal.title })
await api('POST', `/approvals/${proposal.id}/decide`, { action: 'approve' })
await sleep(1200)
let agent = await api('GET', '/agents/account-analyst')
const approvalAfter = (await api('GET', '/approvals?status=history')).items.find(a => a.id === proposal.id)
ok('révision appliquée', { version: agent.agent.version, versions: agent.versions.length, approval: approvalAfter?.status, ajout: /Adjustments|Ajustements/.test(agent.agent.instructions) })
await api('POST', '/agents/account-analyst/rollback', { version: 1 })
agent = await api('GET', '/agents/account-analyst')
ok('retour arrière', { version: agent.agent.version, restauré: !/Adjustments|Ajustements/.test(agent.agent.instructions) })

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

// Recherche dans la mémoire : index d'extraits (vectoriseur local en simulation) et recherche hybride
let index
for (let i = 0; i < 40; i++) {
  index = await api('GET', '/memory/index')
  if (index.total > 0 && !index.pending && !index.running) break
  await sleep(500)
}
if (!index.total || index.pending) throw new Error(`index incomplet : ${JSON.stringify(index)}`)
ok('index de recherche', { model: index.model, total: index.total, byKind: index.byKind })
const deliverableHits = await api('GET', `/memory/search?q=${encodeURIComponent('Exemple Industrie')}`)
if (!deliverableHits.some(h => h.kind === 'deliverable')) throw new Error('livrable introuvable par la recherche')
ok('recherche : livrables passés', deliverableHits.slice(0, 3).map(h => `${h.kind}:${h.match}`))
const fuzzy = await api('GET', `/memory/search?q=${encodeURIComponent('diagnostiques organisationel')}`)
ok('recherche tolérante (fautes, variantes)', fuzzy.slice(0, 2).map(h => `${h.kind}:${h.match}:${h.title}`))
const onlyDocs = await api('GET', `/memory/search?q=${encodeURIComponent('communication')}&kinds=doc`)
if (onlyDocs.some(h => h.kind !== 'doc')) throw new Error('filtre par type ignoré')
ok('recherche filtrée par type', onlyDocs.map(h => h.kind))
const refused = await api('PUT', '/embeddings', { model: 'not a model' }).catch(e => e.message)
if (!refused.includes('400')) throw new Error('modèle d’embedding invalide accepté')
ok('modèle d’embedding invalide refusé', refused.slice(0, 60))
const rebuilt = await api('POST', '/memory/index/rebuild')
ok('reconstruction de l’index lancée', { total: rebuilt.total })

// Suppression du business (mémoire archivée)
const full = await api('GET', '/business')
await api('DELETE', `/business?confirm=${full.code}`)
ok('business supprimé', (await api('GET', '/state')).businesses.length)

// Langues : contenu installé dans la langue de travail, messages dans la langue de l'interface
const check = (label, condition, detail) => {
  if (!condition) throw new Error(`${label} : ${JSON.stringify(detail)}`)
  ok(label, detail)
}
const previous = (await api('GET', '/state')).locale
const fr = await api('POST', '/businesses', { name: 'Test Langue FR', activity: 'Boutique en ligne de thé bio.', language: 'fr' })
business = fr.id
const frAgents = (await api('GET', '/agents')).agents
check('agents installés en français', frAgents.some(a => a.name === 'Orchestrateur'), frAgents.map(a => a.name).slice(0, 3))
await api('DELETE', `/business?confirm=${fr.code}`)

const ar = await api('POST', '/businesses', { name: 'Test Langue AR', activity: 'متجر إلكتروني لبيع الشاي العضوي.', language: 'ar' })
business = ar.id
check('template suggéré depuis une activité en arabe', ar.template === 'ecommerce', ar.template)
const arAgents = (await api('GET', '/agents')).agents
check('agents installés en arabe', arAgents.some(a => a.name === 'المنسّق'), arAgents.map(a => a.name).slice(0, 3))
const arDecision = await api('POST', '/discovery/extract').then(() => api('GET', '/questions?status=open'))
check('questions de simulation en arabe', arDecision.some(q => /[\u0600-\u06FF]/.test(q.question)), arDecision.map(q => q.question).slice(0, 1))

await api('PUT', '/settings/locale', { locale: 'ar' })
check('langue de l\'interface enregistrée', (await api('GET', '/state')).locale === 'ar', 'ar')
const arError = await api('POST', '/tasks', { title: '' }).catch(e => e.message)
check('erreur serveur traduite', /[\u0600-\u06FF]/.test(arError), arError)
await api('PUT', '/settings/locale', { locale: 'en' })
const enError = await api('POST', '/tasks', { title: '' }).catch(e => e.message)
check('erreur serveur en anglais', enError.includes('A task needs a title'), enError)
const invalid = await api('PUT', '/settings/locale', { locale: 'xx' }).catch(e => e.message)
check('langue inconnue refusée', invalid.includes('Unknown language'), invalid)
await api('PUT', '/settings/locale', { locale: previous || 'en' })
await api('DELETE', `/business?confirm=${ar.code}`)
