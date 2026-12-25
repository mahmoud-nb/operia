// Boucle de retour : résultats partiels (un chiffre non relevé n'est pas un zéro, un contact
// généré est un succès), correction demandée → nouvelle version, et agents de prospection
// proposés d'après l'objectif.
// Usage : serveur démarré et `node tests/fake-llm.mjs` lancé, puis `node tests/feedback.mjs`.
import './session.mjs'
import { createJiti } from 'jiti'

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
const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
const check = (condition, message, value) => { if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value)}` : ''}`) }
async function until(label, probe) {
  for (let i = 0; i < 60; i++) {
    const found = await probe()
    if (found) return found
    await sleep(300)
  }
  throw new Error(`trop long : ${label}`)
}
const pending = async () => (await api('GET', '/approvals?status=pending')).items
const refused = async (promise, label) => {
  const message = await promise.then(() => '', e => e.message)
  check(/→ 4\d\d/.test(message), `${label} : refus attendu`, message)
  return message
}

// ── Règles, sans serveur ──
const jiti = createJiti(import.meta.url)
{
  const { interactions, ctrOf, meanKnown } = await jiti.import('../server/core/outcomes.ts')
  check(interactions({ impressions: 1200, leads: 3 }) === null, 'interactions inconnues comptées comme zéro')
  check(interactions({ reactions: 0, comments: 2 }) === 2 && interactions({ reactions: 0 }) === 0, 'interactions relevées mal additionnées')
  check(ctrOf({ impressions: 100 }) === null && ctrOf({ impressions: 100, clicks: 0 }) === 0, 'taux de clic : clics inconnus et nuls confondus')
  check(meanKnown([null, 10, undefined, 20]) === 15 && meanKnown([null]) === null, 'moyenne des valeurs connues')

  const { successes } = await jiti.import('../server/core/gateway/results.ts')
  const posts = successes([{ impressions: 1200, leads: 3 }, { reactions: 40, leads: 0 }, { reactions: 5 }, { leads: 0 }].map(metrics => ({ kind: 'publication', metrics })))
  check(JSON.stringify(posts) === '[true,true,false,false]', 'succès des publications', posts)
  const pages = successes([{ impressions: 500, leads: 1 }, { impressions: 100, clicks: 0 }].map(metrics => ({ kind: 'page', metrics })))
  check(JSON.stringify(pages) === '[true,false]', 'succès des pages', pages)
  ok('règles : chiffres inconnus et contacts générés')

  const { sellsToBusinesses: sells, seeksBusinesses: seeks } = await jiti.import('../server/core/simulation/profile.ts')
  const cases = [
    [sells, true, ['Savonnerie artisanale : savons faits main, vendus en ligne et par des boutiques revendeuses.', 'Boulangerie qui livre les restaurants et hôtels de Lyon', 'Handmade candles sold through independent retailers', 'Thé en vrac destiné aux épiceries fines et concept stores']],
    [sells, false, ['Salon de coiffure à Nantes', 'Revendeur de vélos électriques à Lille', 'Vêtements pour enfants vendus en ligne', 'Bijoux livrés aux clients de notre boutique']],
    [seeks, true, ["3 nouvelles boutiques d'ici fin mars 2027", "Signer 5 restaurants avant l'été", 'Faire de la prospection chaque semaine', 'Find 10 new retailers by June', 'Trouver des revendeurs en Belgique', 'كسب 3 متاجر جديدة']],
    [seeks, false, ['Gagner 50 nouveaux clients en 90 jours.', 'Développer mon entreprise', 'Trouver des clients pour mon entreprise', 'Augmenter le panier moyen de ma boutique', 'Win back customers of our shop']],
  ]
  for (const [test, expected, texts] of cases) for (const text of texts) check(test(text) === expected, `${expected ? 'prospection attendue' : 'prospection inutile'}`, text)
  ok('règles : objectifs qui demandent de la prospection')
}

// ── Conseils : des analyses simultanées ne se gênent pas ──
{
  // Business tout neuf : aucun conseil n'existe encore, chaque analyse veut donc créer les mêmes.
  const fresh = await api('POST', '/businesses', { name: 'Analyses Test', activity: 'Atelier de réparation de vélos à Lille.', language: 'fr', template: 'local' })
  business = fresh.id
  const scans = await Promise.allSettled(Array.from({ length: 8 }, () => api('POST', '/advisor/scan')))
  const failed = scans.filter(s => s.status === 'rejected').map(s => s.reason.message)
  check(!failed.length, 'analyses simultanées en erreur', failed)
  const advice = (await api('GET', '/insights')).filter(i => i.origin === 'advisor')
  const created = scans.map(s => s.value.created)
  check(advice.length > 0 && created.filter(Boolean).length <= 1, 'conseils en double ou manquants', { created, found: advice.length })
  ok('conseils : huit analyses en même temps, chaque conseil créé une seule fois', advice.length)
  await api('DELETE', `/business?confirm=${fresh.code}`)
  business = ''
}

// ── Agents proposés d'après l'objectif ──
const PROSPECTING = ['lead-researcher', 'account-analyst', 'prospecting-agent']
const team = async () => (await api('GET', '/onboarding/config')).agents
{
  const salon = await api('POST', '/businesses', { name: 'Salon Test', activity: 'Salon de coiffure à Nantes.', language: 'fr', template: 'local' })
  business = salon.id
  check(!(await team()).some(a => a.suggested), 'agents de prospection proposés sans raison')
  await api('POST', '/discovery/extract')
  check(!(await team()).some(a => a.suggested), 'agents de prospection proposés à une activité pour particuliers')
  const goals = (await api('GET', '/questions?status=open')).find(q => q.topic === 'goals')
  await api('POST', `/questions/${goals.id}/answer`, { answer: 'Trouver 3 boutiques qui revendent nos soins.' })
  // Comme l'interface : la mémoire est validée avant de choisir l'équipe.
  await api('POST', '/business/status', { status: 'configuration' })
  const proposed = await team()
  check(PROSPECTING.every(slug => proposed.find(a => a.slug === slug)?.suggested && proposed.find(a => a.slug === slug).enabled), 'agents de prospection non proposés après la réponse', proposed.filter(a => a.enabled).map(a => a.slug))
  await api('POST', '/onboarding/configure', { agents: proposed.filter(a => a.enabled && a.slug !== 'prospecting-agent').map(a => a.slug) })
  const kept = (await team()).find(a => a.slug === 'prospecting-agent')
  check(!kept.enabled, 'choix de l’utilisateur ignoré', kept)
  ok('agents proposés d’après un objectif, choix de l’utilisateur respecté')
}
const shop = await api('POST', '/businesses', { name: 'Savonnerie Test', activity: "Savonnerie artisanale : savons faits main, vendus en ligne et par des boutiques revendeuses. Objectif : 3 nouvelles boutiques d'ici fin mars 2027.", language: 'fr', template: 'ecommerce' })
business = shop.id
await api('POST', '/business/status', { status: 'configuration' })
const agents = await team()
check(PROSPECTING.every(slug => agents.find(a => a.slug === slug)?.enabled), 'agents de prospection absents pour un objectif de revendeurs')
await api('POST', '/onboarding/configure', { agents: agents.filter(a => a.enabled).map(a => a.slug) })
await api('POST', '/onboarding/activate', await api('POST', '/onboarding/propose'))
ok('agents proposés d’après l’activité', agents.filter(a => a.suggested).map(a => a.slug))

// ── Correction demandée ──
async function newPost() {
  const mission = await api('POST', '/workflows/content-week/start', { params: {} })
  await api('POST', `/missions/${mission.id}/approve`)
  await until('mission', async () => ['done', 'failed'].includes((await api('GET', `/missions/${mission.id}`)).status))
  const post = (await pending()).find(a => a.missionId === mission.id && a.type === 'publication')
  check(post, 'aucune publication à valider')
  return post
}
const first = await newPost()
check(first.revisable === true, 'correction non proposée')
await refused(api('POST', `/approvals/${first.id}/revise`, { note: '  ' }), 'correction sans remarque')
const draft = `${first.payload.content}\n\nPhrase ajoutée par l’utilisateur.`
const both = await Promise.allSettled([1, 2].map(() => api('POST', `/approvals/${first.id}/revise`, { note: 'Ajoute le prix conseillé.', content: draft })))
check(both.filter(r => r.status === 'fulfilled').length === 1, 'double clic : une seule correction attendue', both.map(r => r.status))
const second = await until('nouvelle version', async () => (await pending()).find(a => a.payload.revisionOf === first.id))
check((await pending()).filter(a => a.payload.revisionOf === first.id).length === 1, 'plusieurs nouvelles versions')
check(second.payload.version === 2 && second.payload.previous === draft && second.payload.correction === 'Ajoute le prix conseillé.', 'nouvelle version mal reliée', second.payload)
check(second.payload.content !== draft && second.payload.content.includes('Phrase ajoutée par l’utilisateur.'), 'retouche de l’utilisateur perdue')
check(second.payload.channel === first.payload.channel && second.missionId === first.missionId && second.runId !== first.runId, 'canal, mission ou exécution incorrects')
const old = (await api('GET', '/approvals?status=history')).items.find(a => a.id === first.id)
check(old?.status === 'revised' && old.note === 'Ajoute le prix conseillé.', 'version précédente absente de l’historique', old)
await refused(api('POST', `/approvals/${first.id}/decide`, { action: 'approve' }), 'validation d’une version remplacée')
await api('POST', `/approvals/${second.id}/revise`, { note: 'Plus court.' })
const third = await until('troisième version', async () => (await pending()).find(a => a.payload.revisionOf === second.id))
check(third.payload.version === 3 && third.payload.previous === second.payload.content, 'troisième version', third.payload)
ok('correction demandée : nouvelles versions à valider', { versions: 3, summary: third.summary })

// Une évolution du système ou une action de connecteur ne se corrige pas ainsi.
{
  const slug = third.agentSlug
  const system = await api('POST', `/agents/${slug}/improve`)
  const listed = (await pending()).find(a => a.id === system.id)
  check(listed.revisable === false, 'correction proposée pour une évolution du système')
  await refused(api('POST', `/approvals/${system.id}/revise`, { note: 'Autre chose' }), 'correction d’une évolution du système')
  // Le mode simulation ne cite que le début des retours : on lit la consigne complète dans le journal.
  const improve = (await api('GET', '/journal')).runs.find(r => r.purpose === 'agent.improve')
  const { input } = await api('GET', `/runs/${improve.id}`)
  check(/Correction requested on .*: Ajoute le prix conseillé\./.test(input) && /Correction requested on .*: Plus court\./.test(input), 'remarques de correction absentes de la révision de l’agent', input.slice(-600))
  ok('remarques de correction reprises dans la révision de l’agent')
  await api('POST', `/approvals/${system.id}/decide`, { action: 'reject', note: 'Test' })
}

// ── Résultat partiel : 1 200 vues et 3 contacts, engagement non relevé ──
await api('POST', `/approvals/${third.id}/decide`, { action: 'approve' })
await api('POST', `/approvals/${third.id}/decide`, { action: 'manual_done', note: 'https://example.com/post' })
const outcome = await until('résultat à mesurer', async () => (await api('GET', '/outcomes')).items.find(o => o.approvalId === third.id))
await api('POST', `/outcomes/${outcome.id}`, { metrics: { impressions: 1200, leads: 3 } })
{
  const stats = (await api('GET', `/agents/${third.agentSlug}`)).outcomes.publications
  check(stats.measured === 1 && stats.rated === 0 && stats.avgInteractions === null && stats.leads === 3 && stats.best?.leads === 3, 'statistiques d’un résultat partiel', stats)
  ok('résultat partiel : contacts comptés, engagement inconnu', stats)
}

// ── Correction qui échoue : le modèle répond sans soumettre de nouvelle version ──
const other = await newPost()
await api('PATCH', '/providers/custom', { apiKey: 'sk-fake', baseUrl: FAKE, enabled: true })
try {
  await api('POST', '/providers/custom/test')
  await api('POST', `/approvals/${other.id}/revise`, { note: 'Change le titre.' })
  const back = await until('retour en attente', async () => (await pending()).find(a => a.id === other.id))
  check(back.payload.content === other.payload.content && back.note === 'Change le titre.' && back.result, 'contenu ou remarque perdus après un échec', back)
  check(!(await pending()).some(a => a.payload.revisionOf === other.id), 'version créée malgré l’échec')
  ok('correction non aboutie : le contenu revient en attente', back.result)

  // Ce que le modèle a réellement reçu sur les résultats passés.
  const log = await (await fetch(`${FAKE}/__log`)).json()
  const results = log.filter(l => l.tools?.includes('revision_submit')).at(-1)
  check(results && !results.tools.includes('submit_for_approval'), 'outils de correction', results?.tools)
  check(/3 inbound contacts, engagement not recorded, 1200 impressions/.test(results.results ?? '') && !/\b0(?:\.0)? interactions/.test(results.results), 'résultats transmis au modèle', results.results)
  ok('résultats transmis à l’agent', results.results.split('\n').slice(1, 3))
}
finally {
  await api('PATCH', '/providers/custom', { apiKey: '', baseUrl: '', enabled: false })
}
await api('POST', `/approvals/${other.id}/decide`, { action: 'approve' })
check((await api('GET', '/approvals?status=todo')).items.find(a => a.id === other.id)?.result === '', 'message d’échec conservé après validation')
ok('validation après un échec')
