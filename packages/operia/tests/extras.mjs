// Chemins secondaires : boucle d'amélioration, versions, revue stratégique, hooks,
// workflows, tâche du roadmap, client MCP, relations, suppression.
import { mcpHeaders } from './session.mjs'
import { spawn } from 'node:child_process'

const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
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
// Pipeline : le destinataire de l'email est un prospect connu → « Contacté » quand l'email est réalisé.
const target = emailApproval.payload?.target || 'Example Ltd (simulated)'
const prospect = await api('POST', '/entities', { type: 'prospect', name: target, summary: 'Prospect de test', data: { score: 82, website: 'example.com' } })
const cardOf = async () => {
  const pipe = await api('GET', '/pipeline')
  return { pipe, card: pipe.prospects.find(p => p.id === prospect.id) }
}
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
{
  const { card } = await cardOf()
  if (card?.stage !== 'contacted' || card.history[0]?.source !== 'auto') throw new Error(`pipeline : « contacted » automatique attendu, obtenu ${JSON.stringify({ stage: card?.stage, history: card?.history })}`)
  ok('pipeline : contacté automatiquement', card.history[0].note)
}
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
{
  const { card } = await cardOf()
  if (card?.stage !== 'discussion') throw new Error(`pipeline : « discussion » attendu après le rendez-vous, obtenu « ${card?.stage} »`)
  ok('pipeline : en discussion après le rendez-vous', card.history[0].note)
  const invalidStage = await api('POST', `/pipeline/${prospect.id}/stage`, { stage: 'signed' }).catch(e => e.message)
  if (!/400|422|pipeline/i.test(invalidStage)) throw new Error(`étape invalide acceptée : ${invalidStage}`)
  ok('pipeline : étape invalide refusée', invalidStage)
  await api('POST', `/pipeline/${prospect.id}/stage`, { stage: 'customer', note: 'Signé : 4 500 €' })
  const after = await cardOf()
  if (after.card.stage !== 'customer' || after.pipe.stats.counts.customer < 1 || after.pipe.stats.rates.reply === null) throw new Error(`pipeline : client attendu, obtenu ${JSON.stringify(after.pipe.stats)}`)
  ok('pipeline : client', { counts: after.pipe.stats.counts, rates: after.pipe.stats.rates, history: after.card.history.map(h => `${h.from}→${h.to}:${h.source}`) })
  const { events } = await api('GET', '/activity')
  if (!events.some(e => e.type === 'prospect.converted')) throw new Error('événement prospect.converted absent')
  ok('événement prospect.converted', events.filter(e => e.type.startsWith('prospect.')).map(e => e.type))
}

// Objectifs et indicateurs : mesures automatiques (pipeline, résultats), valeurs saisies, progression, retard.
{
  const board = await api('GET', '/scoreboard')
  const signed = board.indicators.find(i => i.measure === 'customers_won')
  const meetings = board.indicators.find(i => i.measure === 'meetings')
  if (!signed || signed.value < 1 || !meetings || meetings.value < 1) throw new Error(`indicateurs automatiques : ${JSON.stringify(board.indicators.map(i => [i.name, i.measure, i.value]))}`)
  ok('indicateurs automatiques', board.indicators.map(i => `${i.name}=${i.value ?? '—'}${i.source === 'auto' ? ' (auto)' : ''}`))

  const qualified = board.goals.find(g => g.link.measure === 'prospects_qualified')
  const posts = board.goals.find(g => g.link.measure === 'posts_published')
  if (!qualified || qualified.link.targetValue !== 20 || !qualified.link.dueDate || !qualified.link.suggested || posts?.link.period !== 'week') throw new Error(`liens d’objectifs proposés : ${JSON.stringify(board.goals.map(g => g.link))}`)
  ok('objectifs reliés d’après le libellé', board.goals.map(g => `${g.name}: ${g.link.measure ?? '—'}/${g.link.period ?? 'cumul'} → ${g.status}`))

  const manual = board.indicators.find(i => i.source === 'manual')
  const refusedValue = await api('POST', `/indicators/${manual.id}/values`, { value: 'abc' }).catch(e => e.message)
  if (!/400/.test(refusedValue)) throw new Error(`valeur invalide acceptée : ${refusedValue}`)
  await api('POST', `/indicators/${manual.id}/values`, { value: '600', at: '2026-10-31', note: 'Octobre' })
  await api('POST', `/indicators/${manual.id}/values`, { value: '650,5', note: 'Novembre' })

  // Objectif relié à l'indicateur saisi, cible atteinte → objectif atteint et événement goal.achieved.
  const unmeasured = board.goals.find(g => g.status === 'unmeasured')
  await api('PUT', `/goals/${unmeasured.id}/link`, { kpiId: manual.id, targetValue: 600, dueDate: '2027-06-30' })
  const after = await api('GET', '/scoreboard')
  const tracked = after.indicators.find(i => i.id === manual.id)
  const linked = after.goals.find(g => g.id === unmeasured.id)
  if (tracked.value !== 650.5 || tracked.previous !== 600 || linked.status !== 'achieved') throw new Error(`indicateur saisi : ${JSON.stringify({ tracked, linked })}`)
  ok('indicateur saisi et objectif atteint', { indicator: tracked.name, value: tracked.value, previous: tracked.previous, goal: linked.status })
  const { events } = await api('GET', '/activity')
  if (!events.some(e => e.type === 'goal.achieved')) throw new Error('événement goal.achieved absent')

  // Retard : cumul commencé il y a 60 jours, échéance dans 30 jours, cible hors d'atteinte.
  await api('PUT', `/goals/${qualified.id}/link`, { targetValue: 50, startAt: new Date(Date.now() - 60 * 86_400_000).toISOString(), dueDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) })
  const behind = (await api('GET', '/scoreboard')).goals.find(g => g.id === qualified.id)
  if (behind.status !== 'behind' || behind.link.suggested) throw new Error(`objectif en retard non détecté : ${JSON.stringify(behind)}`)
  ok('objectif en retard détecté', { current: behind.current, target: behind.link.targetValue, expected: `${Math.round(behind.expected * 100)} %` })
  let tips = []
  for (let i = 0; i < 10 && !tips.some(x => x.fingerprint === `risk:goal-behind:${qualified.id}`); i++) {
    await api('POST', '/advisor/scan')
    tips = await api('GET', '/insights?status=new')
  }
  const tip = tips.find(x => x.fingerprint === `risk:goal-behind:${qualified.id}`)
  if (!tip || tip.action?.workflow !== 'client-acquisition') throw new Error('conseil « objectif en retard » absent')
  ok('conseil : objectif en retard', tip.title)

  // Assistant externe (MCP) : saisie d'un indicateur puis lecture du tableau.
  const mcp = async (name, args) => {
    const res = await fetch(`${new URL(BASE).origin}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { business: b.code, ...args } } }),
    })
    const raw = await res.text()
    const payload = JSON.parse(raw.trim().startsWith('{') ? raw : raw.split('\n').find(l => l.startsWith('data:')).slice(5))
    return payload.result?.content?.[0]?.text ?? JSON.stringify(payload)
  }
  await mcp('record_indicator', { indicator: manual.name, value: 700, note: 'Relevé MCP' })
  const listing = await mcp('list_indicators', {})
  if (!listing.includes(`"${manual.name}": 700`)) throw new Error(`list_indicators : ${listing.slice(0, 400)}`)
  ok('MCP : record_indicator puis list_indicators', listing.split('\n').filter(l => l.includes(manual.name)))
}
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
await api('POST', '/connectors', { name: 'Operia (auto-test)', transport: 'http', url: `${origin}/mcp`, secret: mcpHeaders() })
const refreshed = await api('POST', '/connectors/operia-auto-test-/refresh').catch(async () => api('POST', `/connectors/${(await api('GET', '/connectors')).find(c => c.name === 'Operia (auto-test)').slug}/refresh`))
ok('client MCP : outils découverts', refreshed.tools.map(t => `${t.name}:${t.level}`).slice(0, 5))
if (!['list_pipeline', 'update_prospect_stage'].every(name => refreshed.tools.some(t => t.name === name))) throw new Error('outils MCP du pipeline absents')
{
  // Appel direct du serveur MCP (sans état) : liste du pipeline.
  const res = await fetch(`${origin}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_pipeline', arguments: { business: b.code } } }),
  })
  const raw = await res.text()
  const payload = JSON.parse(raw.trim().startsWith('{') ? raw : raw.split('\n').find(l => l.startsWith('data:')).slice(5))
  const listing = payload.result?.content?.[0]?.text ?? ''
  if (!listing.includes(target) || !listing.includes('customer')) throw new Error(`list_pipeline : ${raw.slice(0, 300)}`)
  ok('MCP : list_pipeline', listing.split('\n')[0])
}
const slug = (await api('GET', '/connectors')).find(c => c.name === 'Operia (auto-test)').slug
await api('DELETE', `/connectors/${slug}`)

// Lecture automatique des résultats par un connecteur (faux serveur MCP en lecture seule).
{
  const fake = spawn(process.execPath, ['tests/fake-mcp.mjs'], { stdio: 'ignore' })
  try {
    await sleep(1500)
    const callOperia = async (name, args) => {
      const res = await fetch(`${new URL(BASE).origin}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { business: b.code, ...args } } }),
      })
      const raw = await res.text()
      const payload = JSON.parse(raw.trim().startsWith('{') ? raw : raw.split('\n').find(l => l.startsWith('data:')).slice(5))
      return payload.result?.content?.[0]?.text ?? ''
    }
    // Une publication et un email réalisés, un prospect visé, un indicateur à relever.
    await api('POST', '/entities', { type: 'prospect', name: 'Fake Corp', summary: 'Prospect de test (lecture automatique)', data: { score: 75 } })
    const done = []
    for (const [type, title, channel] of [['publication', 'Post: why self-hosting media pays off', 'LinkedIn'], ['email', 'First contact — Fake Corp', 'Email'], ['publication', 'Guide: image CDN costs explained', 'Website']]) {
      const reply = await callOperia('submit_for_approval', { type, title, content: `${title}\n\nTest content.`, channel, ...(channel === 'Website' ? { keyword: 'image cdn cost' } : {}) })
      const id = reply.match(/reference (\w+)/)[1]
      await api('POST', `/approvals/${id}/decide`, { action: 'approve' })
      await sleep(300)
      await api('POST', `/approvals/${id}/decide`, { action: 'manual_done', note: 'Fait' })
      done.push(id)
    }
    const board = await api('GET', '/scoreboard')
    const revenue = board.indicators.find(i => i.source === 'manual' && !i.collect && !i.values.length)
    await api('PUT', `/indicators/${revenue.id}/link`, { collect: true, collectHint: 'Revenue tool, current month' })

    // Connecteur personnalisé : n'est pas une source tant que l'utilisateur ne l'autorise pas.
    const leftover = (await api('GET', '/connectors')).find(c => c.name === 'Fake results')
    if (leftover) await api('DELETE', `/connectors/${leftover.slug}`)
    await api('PUT', '/results/collect', { connector: 'fake-results', allowed: false }).catch(() => {})
    await api('POST', '/connectors', { name: 'Fake results', category: 'Custom', transport: 'http', url: `http://127.0.0.1:${process.env.FAKE_MCP_PORT ?? 4797}/mcp` })
    const fakeSlug = (await api('GET', '/connectors')).find(c => c.name === 'Fake results').slug
    await api('PATCH', `/connectors/${fakeSlug}`, { enabled: true })
    const { tools } = await api('POST', `/connectors/${fakeSlug}/refresh`)
    const levels = Object.fromEntries(tools.map(t => [t.name, t.level]))
    if (levels.get_post_stats !== 'read' || levels.send_message !== 'execute') throw new Error(`niveaux des outils : ${JSON.stringify(levels)}`)
    const before = await api('POST', '/results/collect')
    if (before.status !== 'no-source') throw new Error(`lecture sans source autorisée : ${JSON.stringify(before)}`)
    await api('PUT', '/results/collect', { connector: fakeSlug, allowed: true })
    const status = await api('GET', '/results/collect')
    if (!status.sources.some(s => s.slug === fakeSlug) || status.waiting < 3) throw new Error(`état de la lecture : ${JSON.stringify(status)}`)
    ok('lecture automatique : source autorisée', { sources: status.sources.map(s => `${s.name} (${s.reads} lecture)`), waiting: status.waiting, auto: status.auto })

    const report = await api('POST', '/results/collect')
    // Trois résultats (publication, email, page) et les indicateurs à relever, dont l'indicateur SEO du template.
    const collectable = (await api('GET', '/scoreboard')).indicators.filter(i => i.source === 'manual' && i.collect)
    if (!collectable.some(i => i.collectHint.includes('Search Console'))) throw new Error(`indicateur SEO du template absent : ${JSON.stringify(collectable.map(i => i.name))}`)
    if (report.status !== 'done' || report.recorded !== 3 + collectable.length) throw new Error(`lecture : ${JSON.stringify(report)}`)
    const outcomes = (await api('GET', '/outcomes')).items.filter(o => done.includes(o.approvalId))
    const post = outcomes.find(o => o.kind === 'publication')
    const mail = outcomes.find(o => o.kind === 'email')
    if (post.status !== 'measured' || post.source !== 'connector' || post.metrics.reactions !== 34 || !post.note) throw new Error(`publication lue : ${JSON.stringify(post)}`)
    if (mail.status !== 'measured' || mail.metrics.replied !== true || mail.metrics.sentiment !== 'positive') throw new Error(`email lu : ${JSON.stringify(mail)}`)
    const readValue = (await api('GET', '/scoreboard')).indicators.find(i => i.id === revenue.id)
    if (readValue.value !== 12400 || readValue.values[0].source !== 'connector') throw new Error(`indicateur lu : ${JSON.stringify(readValue)}`)
    // Page du site : résultats de recherche lus, conseil SEO avec une demande prête pour l'orchestrateur.
    const web = outcomes.find(o => o.kind === 'page')
    if (!web || web.status !== 'measured' || web.metrics.position !== 11.4 || web.keyword !== 'image cdn cost') throw new Error(`page lue : ${JSON.stringify(web)}`)
    let seoTip
    for (let i = 0; i < 10 && !seoTip; i++) {
      await api('POST', '/advisor/scan')
      seoTip = (await api('GET', '/insights?status=new')).find(x => x.fingerprint === `opportunity:seo-near:${web.id}`)
    }
    if (!seoTip || !seoTip.action?.to?.startsWith('/chat?ask=')) throw new Error('conseil SEO absent')
    ok('page web : résultats de recherche et conseil SEO', { metrics: web.metrics, tip: seoTip.title, ask: decodeURIComponent(seoTip.action.to.slice(10)).slice(0, 80) })
    const card = (await api('GET', '/pipeline')).prospects.find(p => p.name === 'Fake Corp')
    if (card?.stage !== 'discussion') throw new Error(`prospect après réponse lue : ${card?.stage}`)
    ok('lecture automatique : résultats enregistrés', { post: post.metrics, email: mail.metrics, indicator: readValue.value, prospect: card.stage, evidence: post.note.slice(0, 60) })

    const again = await api('POST', '/results/collect')
    ok('lecture suivante', again.status)
    await api('DELETE', `/connectors/${fakeSlug}`)
  }
  finally {
    fake.kill()
  }
}

// Éditeur de workflows : vérification, création, lancement, version modifiée du catalogue, masquage, copie, suppression, brouillon.
{
  const team = (await api('GET', '/agents')).agents.filter(a => a.enabled && a.slug !== 'orchestrator')
  const [first, second] = team
  const all = await api('GET', '/workflows?all=1')
  if (!all.length || !all.every(w => w.origin === 'catalog' || w.origin === 'modified' || w.origin === 'custom')) throw new Error('liste des workflows')

  const invalid = { title: '', steps: [{ title: 'Étape', agent: 'agent-inexistant', task: 'Analyse {{segment}}' }] }
  const { issues } = await api('POST', '/workflows/validate', { workflow: invalid })
  const codes = issues.map(i => i.code)
  if (!['titleRequired', 'agentUnknown', 'unknownPlaceholder'].every(c => codes.includes(c))) throw new Error(`vérification : ${codes}`)
  const refused = await api('POST', '/workflows', { workflow: invalid }).catch(e => e.message)
  if (!/400/.test(refused)) throw new Error('workflow invalide enregistré')
  ok('workflow : vérification', codes)

  const created = await api('POST', '/workflows', { workflow: {
    title: 'Veille sectorielle',
    description: 'Veille mensuelle sur un secteur.',
    objective: 'Suivre le secteur {{secteur}}',
    params: [{ key: 'secteur', label: 'Secteur à suivre', required: true }],
    steps: [
      { title: 'Collecter les nouvelles', agent: first.slug, task: 'Recherche les nouvelles du secteur {{secteur}} du dernier mois.', expected: 'Liste de faits datés' },
      { title: 'Synthétiser', agent: second.slug, task: 'Synthétise les faits en trois enseignements.' },
    ],
    deliverables: ['Note de veille'],
  } })
  const id = created.workflow.id
  if (created.workflow.origin !== 'custom' || id !== 'veille-sectorielle') throw new Error(`création : ${JSON.stringify(created.workflow)}`)
  const missing = await api('POST', `/workflows/${id}/start`, { params: {} }).catch(e => e.message)
  if (!/400/.test(missing)) throw new Error('paramètre requis non contrôlé')
  const mission = await api('POST', `/workflows/${id}/start`, { params: { secteur: 'imprimerie' } })
  const plan = await api('GET', `/missions/${mission.id}`).catch(() => null)
  const tasks = plan?.tasks ?? []
  if (mission.workflow !== id || !mission.objective.includes('imprimerie') || (tasks.length && !tasks[0].description.includes('imprimerie'))) throw new Error(`lancement : ${JSON.stringify({ objective: mission.objective, tasks: tasks.map(t => t.description) })}`)
  await api('POST', `/missions/${mission.id}/cancel`).catch(() => {})
  ok('workflow créé et lancé', { id, objective: mission.objective, steps: tasks.length })

  // Version modifiée d'un workflow du catalogue : même identifiant, retour possible à l'original.
  const base = all.find(w => w.id === 'roadmap-review')
  const modified = await api('PUT', '/workflows/roadmap-review', { workflow: { ...base, title: `${base.title} (version maison)` } })
  if (modified.workflow.origin !== 'modified' || modified.workflow.id !== 'roadmap-review') throw new Error('version modifiée')
  const restored = await api('POST', '/workflows/roadmap-review/reset')
  if (restored.origin !== 'catalog' || restored.title !== base.title) throw new Error('retour à la version du catalogue')
  ok('workflow du catalogue : modifié puis rétabli', { modified: modified.workflow.title, restored: restored.title })

  // Masquer : plus proposé ni lancé ; réafficher sans garder de copie.
  await api('PATCH', '/workflows/roadmap-review', { enabled: false })
  if ((await api('GET', '/workflows')).some(w => w.id === 'roadmap-review')) throw new Error('workflow masqué encore listé')
  const blocked = await api('POST', '/workflows/roadmap-review/start', { params: {} }).catch(e => e.message)
  if (!/400/.test(blocked)) throw new Error('workflow masqué lancé')
  const shown = await api('PATCH', '/workflows/roadmap-review', { enabled: true })
  if (!shown.enabled || shown.origin !== 'catalog') throw new Error('réaffichage')
  ok('workflow masqué puis réaffiché', blocked.slice(0, 70))

  // Copie, automatisation, suppression (l'automatisation est désactivée).
  const copy = await api('POST', `/workflows/${id}/duplicate`)
  if (copy.workflow.origin !== 'custom' || copy.workflow.id === id) throw new Error('copie')
  const hook = await api('POST', '/hooks', { event: 'schedule.weekly', action: 'workflow.propose', params: { workflow: id, autoApprove: false, day: 1, hour: 8 } })
  if ((await api('GET', `/workflows/${id}`)).hooks !== 1) throw new Error('automatisation non comptée')
  const removed = await api('DELETE', `/workflows/${id}`)
  const hookAfter = (await api('GET', '/hooks')).hooks.find(h => h.id === hook.id)
  if (removed.hooksDisabled !== 1 || hookAfter?.enabled) throw new Error(`suppression : ${JSON.stringify({ removed, hook: hookAfter?.enabled })}`)
  const catalogLocked = await api('DELETE', '/workflows/roadmap-review').catch(e => e.message)
  if (!/400/.test(catalogLocked)) throw new Error('workflow du catalogue supprimé')
  await api('DELETE', `/hooks/${hook.id}`)
  await api('DELETE', `/workflows/${copy.workflow.id}`)
  ok('workflow copié puis supprimé', { copy: copy.workflow.title, hooksDisabled: removed.hooksDisabled })

  // Brouillon rédigé par l'orchestrateur (non enregistré).
  const draft = await api('POST', '/workflows/draft', { description: 'Chaque mois, trouver des prospects dans le segment des agences et préparer une approche.' })
  if (!draft.workflow.steps.length || draft.issues.some(i => i.level === 'error')) throw new Error(`brouillon : ${JSON.stringify(draft)}`)
  if ((await api('GET', '/workflows?all=1')).some(w => w.title === draft.workflow.title)) throw new Error('brouillon enregistré à tort')
  ok('workflow : brouillon de l’orchestrateur', { title: draft.workflow.title, steps: draft.workflow.steps.map(s => s.agent), params: draft.workflow.params.map(p => p.key) })

  // Contrôle de l'exécution : pause avant une étape, conditions sur un paramètre et sur le résultat.
  const third = team[2] ?? first
  const waitStatus = async (missionId, statuses) => {
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      const m = await api('GET', `/missions/${missionId}`)
      if (statuses.includes(m.status)) return m
    }
    throw new Error(`mission ${missionId} : statut attendu ${statuses}`)
  }
  const control = await api('POST', '/workflows/validate', { workflow: {
    title: 'Contrôle',
    params: [{ key: 'offre', label: 'Offre' }, { key: 'segment', label: 'Segment', required: true }],
    steps: [
      { title: 'A', agent: first.slug, task: 'Tâche A {{segment}}', when: { type: 'result', text: 'quelque chose' } },
      { title: 'B', agent: second.slug, task: 'Tâche B', when: { type: 'param', param: 'inconnu', op: 'filled' } },
      { title: 'C', agent: third.slug, task: 'Tâche C', when: { type: 'param', param: 'offre', op: 'equals' } },
      { title: 'D', agent: first.slug, task: 'Tâche D', when: { type: 'param', param: 'segment', op: 'empty' } },
    ],
  } })
  const controlCodes = control.issues.map(i => i.code)
  if (!['conditionFirst', 'conditionParam', 'conditionValue', 'conditionNever'].every(c => controlCodes.includes(c))) throw new Error(`vérification du contrôle : ${controlCodes}`)
  ok('contrôle de l’exécution : vérification', controlCodes.filter(c => c.startsWith('condition')))

  const controlled = await api('POST', '/workflows', { workflow: {
    title: 'Prospection contrôlée',
    objective: 'Trouver des prospects dans le segment {{segment}}',
    params: [{ key: 'segment', label: 'Segment', required: true }, { key: 'offre', label: 'Offre à proposer' }],
    steps: [
      { title: 'Rechercher', agent: first.slug, task: 'Cherche des prospects dans le segment {{segment}}.', gate: true },
      { title: 'Qualifier', agent: second.slug, task: 'Qualifie les prospects trouvés.', gate: true },
      { title: 'Proposer l’offre', agent: third.slug, task: 'Prépare une approche pour {{offre}}.', when: { type: 'param', param: 'offre', op: 'filled' } },
      { title: 'Relancer', agent: first.slug, task: 'Prépare une relance.', when: { type: 'result', text: 'aucun prospect n’a répondu' } },
      { title: 'Synthèse', agent: second.slug, task: 'Résume la mission pour {{segment}}.', when: { type: 'result', text: 'au moins un prospect a été qualifié' } },
    ],
  } })
  const cw = controlled.workflow
  if (cw.steps[0].gate || cw.steps[1].gate !== true || cw.steps[2].when?.op !== 'filled' || cw.steps[4].when?.type !== 'result') throw new Error(`contrôle enregistré : ${JSON.stringify(cw.steps)}`)

  // Lancement automatique : l'étape « Proposer l'offre » sort du plan (offre vide), la pause tient quand même.
  const run1 = await api('POST', `/workflows/${cw.id}/start`, { params: { segment: 'imprimerie' }, autoApprove: true })
  const paused = await waitStatus(run1.id, ['waiting', 'done', 'failed'])
  const checkpoint = paused.approvals.find(a => a.type === 'checkpoint')
  if (paused.status !== 'waiting' || paused.tasks.length !== 4 || paused.tasks.map(t => t.status).join() !== 'done,waiting,todo,todo' || checkpoint?.status !== 'pending') {
    throw new Error(`pause : ${JSON.stringify({ status: paused.status, tasks: paused.tasks.map(t => `${t.title}:${t.status}`), checkpoint })}`)
  }
  if (!paused.rationale.includes('Proposer l’offre') || !checkpoint.payload.content.includes('Rechercher') || checkpoint.payload.next !== 'Qualifier') throw new Error(`point de validation : ${JSON.stringify({ rationale: paused.rationale, payload: checkpoint.payload })}`)
  const inbox = await api('GET', '/inbox')
  if (!inbox.items.some(item => item.kind === 'approval' && item.type === 'checkpoint' && item.conversationId === paused.conversationId)) throw new Error('point de validation absent de la boîte de réception')
  ok('contrôle : mission en pause avant « Qualifier »', { tasks: paused.tasks.map(t => `${t.title}:${t.status}`), leftOut: 'Proposer l’offre' })

  // Reprise avec une consigne : transmise aux étapes suivantes ; conditions jugées par l'orchestrateur.
  const guidance = 'Ne garder que les PME de plus de 20 salariés.'
  const resumed = await api('POST', `/missions/${run1.id}/continue`, { note: guidance })
  if (!['approved', 'running', 'done'].includes(resumed.status)) throw new Error(`reprise : ${resumed.status}`)
  const finished = await waitMission(run1.id)
  const statuses = finished.tasks.map(t => t.status).join()
  const qualify = finished.runs.find(r => r.taskId === finished.tasks[1].id && r.purpose === 'agent.step')
  const checks = finished.runs.filter(r => r.purpose === 'mission.condition')
  const passedCheckpoint = finished.approvals.find(a => a.type === 'checkpoint')
  if (finished.status !== 'done' || statuses !== 'done,done,skipped,done' || !finished.tasks[2].output || checks.length !== 2) {
    throw new Error(`conditions : ${JSON.stringify({ status: finished.status, statuses, skipped: finished.tasks[2].output, checks: checks.length })}`)
  }
  if (!qualify?.input.includes(guidance) || passedCheckpoint.status !== 'executed' || passedCheckpoint.note !== guidance) throw new Error(`consigne : ${JSON.stringify({ input: qualify?.input, checkpoint: passedCheckpoint })}`)
  const again = await api('POST', `/missions/${run1.id}/continue`, {}).catch(e => e.message)
  if (!/400/.test(again)) throw new Error('reprise d’une mission qui n’attend pas')
  ok('contrôle : reprise, consigne transmise, condition non remplie ignorée', { statuses, skipped: finished.tasks[2].output.slice(0, 60) })

  // Arrêt depuis la page Validations (refus du point de validation), puis annulation pendant une pause.
  const run2 = await api('POST', `/workflows/${cw.id}/start`, { params: { segment: 'agences', offre: 'audit' }, autoApprove: true })
  const paused2 = await waitStatus(run2.id, ['waiting', 'done', 'failed'])
  if (paused2.tasks.length !== 5) throw new Error(`offre renseignée : ${paused2.tasks.length} étapes`)
  await api('POST', `/approvals/${paused2.approvals.find(a => a.type === 'checkpoint').id}/decide`, { action: 'reject', note: '' })
  const stopped = await api('GET', `/missions/${run2.id}`)
  if (stopped.status !== 'cancelled' || stopped.tasks.slice(1).some(t => t.status !== 'cancelled')) throw new Error(`arrêt : ${JSON.stringify({ status: stopped.status, tasks: stopped.tasks.map(t => t.status) })}`)
  const run3 = await api('POST', `/workflows/${cw.id}/start`, { params: { segment: 'artisans' }, autoApprove: true })
  await waitStatus(run3.id, ['waiting'])
  await api('POST', `/missions/${run3.id}/cancel`)
  const cancelled = await api('GET', `/missions/${run3.id}`)
  if (cancelled.approvals.find(a => a.type === 'checkpoint')?.status !== 'rejected' || cancelled.tasks.some(t => t.status === 'waiting')) throw new Error('annulation pendant la pause')
  ok('contrôle : arrêt au point de validation et annulation pendant la pause', { stopped: stopped.status, cancelled: cancelled.status })
  await api('DELETE', `/workflows/${cw.id}`)
}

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
