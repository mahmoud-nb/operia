// Parcours de bout en bout par l'API, en mode simulation.
// Usage : serveur démarré (pnpm dev), puis `node tests/e2e.mjs`.
// BASE=http://127.0.0.1:<port>/api pour viser une autre instance.
import './session.mjs'
import { fileURLToPath } from 'node:url'

const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
let business = ''

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(business ? { 'x-business': business } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { json = text }
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json?.message ?? text.slice(0, 300)}`)
  return json
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const step = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)

const created = await api('POST', '/businesses', {
  name: 'surgeMedia Test',
  tagline: 'Les médias de vos applications, sans la facture',
  activity: "Je développe une plateforme de gestion et d'optimisation des médias pour les applications web, auto-hébergée.",
  country: 'France',
})
business = created.id
step('business créé', { code: created.code, template: created.template, status: created.status })

const folder = await api('POST', '/sources', { type: 'folder', uri: process.env.FOLDER || fileURLToPath(new URL('../../..', import.meta.url)) })
step('source dossier', { status: folder.status, size: folder.size, error: folder.error })
const note = await api('POST', '/sources', { type: 'note', content: 'Nos clients sont des éditeurs de sites à fort trafic.' })
step('source note', note.status)

const extraction = await api('POST', '/discovery/extract')
step('extraction', extraction)
const questions = await api('GET', '/questions?status=open')
step('questions ouvertes', questions.map(q => q.question))

await api('POST', `/questions/${questions[0].id}/answer`, { answer: 'Éditeurs de sites médias et e-commerçants de 10 à 200 salariés. Ils paient trop cher leur CDN d’images.' })
step('réponse intégrée')
const memory = await api('GET', '/memory')
step('complétude', { score: memory.completeness.score, entities: memory.entities.map(e => `${e.type}:${e.name}`) })

const config = await api('GET', '/onboarding/config')
await api('POST', '/onboarding/configure', { agents: config.agents.filter(a => a.enabled).map(a => a.slug) })
step('agents configurés', config.agents.filter(a => a.enabled).length)
const plan = await api('POST', '/onboarding/propose')
step('proposition', { goals: plan.goals.length, roadmap: plan.roadmap.length })
const active = await api('POST', '/onboarding/activate', plan)
step('business activé', active.status)

const chat = await api('POST', '/chat', { text: 'Je veux trouver de nouveaux clients pour mon produit.' })
await sleep(2500)
let conversation = await api('GET', `/conversations/${chat.conversationId}`)
step('conversation', conversation.messages.map(m => `${m.role}/${m.kind}: ${m.content.slice(0, 70)}`))
const mission = conversation.missions[0]
if (!mission) throw new Error('aucune mission proposée')
step('mission proposée', { title: mission.title, steps: mission.tasks.map(t => `${t.agentSlug}:${t.skillSlug}`) })

await api('POST', `/missions/${mission.id}/approve`)
for (let i = 0; i < 40; i++) {
  await sleep(1000)
  const m = await api('GET', `/missions/${mission.id}`)
  if (['done', 'failed'].includes(m.status)) {
    step('mission terminée', { status: m.status, tasks: m.tasks.map(t => t.status), runs: m.runs.length, approvals: m.approvals.length, autoScores: m.runs.map(r => r.autoScore) })
    if (m.status === 'failed') console.log(m.tasks.map(t => t.output.slice(0, 200)))
    break
  }
}

const approvals = await api('GET', '/approvals?status=pending')
step('validations en attente', approvals.items.map(a => `${a.type}: ${a.title}`))

// Avis de l'orchestrateur : préparé automatiquement sur ce qui attend l'utilisateur.
async function waitAdvice(subject, id) {
  for (let i = 0; i < 40; i++) {
    const { advice } = await api('GET', `/advice/${subject}/${id}`)
    if (advice && advice.status !== 'pending') return advice
    await sleep(300)
  }
  throw new Error(`avis toujours en préparation : ${subject} ${id}`)
}
if (approvals.items[0]) {
  const advice = await waitAdvice('approval', approvals.items[0].id)
  if (advice.status !== 'ready' || !advice.summary || !advice.verdict) throw new Error(`avis non préparé : ${JSON.stringify(advice)}`)
  step("avis de l'orchestrateur", { verdict: advice.verdict, points: advice.points.length, suggestion: advice.suggestion.length > 0 })
  const inbox = await api('GET', '/inbox')
  if (!inbox.items.some(i => i.kind === 'approval' && i.id === approvals.items[0].id && i.advice?.status === 'ready')) throw new Error('validation absente de « À faire » ou sans avis')
  step('à faire', { total: inbox.total, kinds: [...new Set(inbox.items.map(i => i.kind))], auto: inbox.auto })
  const again = await api('POST', '/advice', { subject: 'approval', id: approvals.items[0].id, force: true })
  if (again.status !== 'pending') throw new Error('nouvelle analyse non relancée')
  step('nouvelle analyse', (await waitAdvice('approval', approvals.items[0].id)).status)
  const open = (await api('GET', '/questions?status=open'))[0]
  if (open) {
    await api('POST', '/advice', { subject: 'question', id: open.id })
    const suggested = await waitAdvice('question', open.id)
    if (suggested.status !== 'ready' || !suggested.suggestion) throw new Error(`réponse suggérée absente : ${JSON.stringify(suggested)}`)
    step('réponse suggérée', { verdict: suggested.verdict, answer: suggested.suggestion.slice(0, 60) })
  }
  const off = await api('PUT', '/advice/auto', { auto: false })
  const on = await api('PUT', '/advice/auto', { auto: true })
  if (off.auto !== false || on.auto !== true) throw new Error('réglage des avis automatiques ignoré')
  const refused = await api('POST', '/advice', { subject: 'approval', id: 'inconnu' }).catch(e => e.message)
  if (!String(refused).includes('400')) throw new Error('avis accepté sur un élément inconnu')
}
const live = await api('GET', '/activity/live')
if (!Array.isArray(live.runs) || !Array.isArray(live.missions)) throw new Error('activité en direct mal formée')
step('activité en direct', { runs: live.runs.length, missions: live.missions.length })
if (approvals.items[0]) {
  await api('POST', `/approvals/${approvals.items[0].id}/decide`, { action: 'approve' })
  await sleep(800)
  const todo = await api('GET', '/approvals?status=todo')
  step('validé, à publier manuellement', todo.items.map(a => a.status))
  await api('POST', `/approvals/${todo.items[0].id}/decide`, { action: 'manual_done', note: 'Publié sur LinkedIn' })
  step('marqué comme publié')

  // Résultat réel de la publication : créé à la réalisation, saisi ensuite.
  let outcome
  for (let i = 0; i < 20 && !outcome; i++) {
    await sleep(300)
    outcome = (await api('GET', '/outcomes')).items.find(o => o.approvalId === todo.items[0].id)
  }
  if (!outcome) throw new Error('aucun résultat à mesurer créé pour la publication')
  step('résultat à mesurer créé', { kind: outcome.kind, channel: outcome.channel, dueAt: outcome.dueAt.slice(0, 10) })
  const empty = await api('POST', `/outcomes/${outcome.id}`, { metrics: {} }).catch(e => e.message)
  if (!String(empty).includes('400')) throw new Error('résultat vide accepté')
  const recorded = await api('POST', `/outcomes/${outcome.id}`, { metrics: { impressions: 1200, reactions: 30, comments: 8, shares: 2, leads: 1, invalid: 5 }, note: 'Un éditeur de site a demandé une démo' })
  if (recorded.status !== 'measured' || recorded.metrics.invalid !== undefined) throw new Error('résultat mal enregistré')
  step('résultat enregistré', recorded.metrics)
}

await sleep(2500)
const insights = await api('GET', '/insights?status=new')
step('conseils', insights.map(i => `[P${i.priority}/${i.kind}] ${i.title}`))
const journal = await api('GET', '/journal')
step('journal', journal.totals)
// Centre d'activité et journal montrent les mêmes travaux, avec un sujet lisible et jamais la consigne technique.
const center = await api('GET', '/activity')
const known = new Map(journal.runs.map(run => [run.id, run]))
const listed = [...center.recent, ...center.failed]
if (!center.recent.length || listed.some(run => 'input' in run || run.subject !== known.get(run.id)?.subject)) throw new Error('le centre d\'activité et le journal ne concordent pas')
if (center.failed.some(run => run.status !== 'failed')) throw new Error('un travail réussi est classé dans les erreurs')
step('centre d\'activité', { recent: center.recent.length, failed: center.failed.length, titled: center.recent.filter(run => run.subject).length })
const dash = await api('GET', '/dashboard')
step('dashboard', dash.counts)
const hooks = await api('GET', '/hooks')
step('hooks déclenchés', hooks.log.map(l => `${l.payload.hook}(${l.payload.ok ? 'ok' : 'KO'}): ${l.payload.result}`).slice(0, 12))
for (const path of ['/agents', '/architecture', '/activity', '/providers', '/connectors', '/docs', '/graph', '/tasks', '/workflows', '/templates', '/settings']) {
  const data = await api('GET', path)
  step(`GET ${path}`, Array.isArray(data) ? `${data.length} éléments` : Object.keys(data).join(','))
}
const detail = await api('GET', '/agents/lead-researcher')
step('fiche agent', { runs: detail.runs.length, model: detail.model })
console.log('\nBUSINESS_ID=' + business)
