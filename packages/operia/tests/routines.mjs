// Routines : rythme, enchaînement des étapes, pause, arrêt, portée (un business, tous, une
// sélection), déclenchement par le temps, demande en langage naturel.
// Usage : serveur démarré et `node tests/fake-llm.mjs` lancé, puis `node tests/routines.mjs`.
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
function check(condition, message, value) {
  if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value).slice(0, 900)}` : ''}`)
}
async function refused(label, promise) {
  const message = await promise.then(() => '', e => e.message)
  check(/→ 4\d\d/.test(message), `${label} : refus attendu`, message)
}
async function until(label, probe) {
  for (let i = 0; i < 80; i++) {
    const found = await probe()
    if (found) return found
    await sleep(250)
  }
  throw new Error(`trop long : ${label}`)
}
async function newBusiness(name, activity) {
  business = ''
  business = (await api('POST', '/businesses', { name, activity, language: 'fr' })).id
  await api('POST', '/discovery/extract')
  const config = await api('GET', '/onboarding/config')
  await api('POST', '/onboarding/configure', { agents: config.agents.map(a => a.slug) })
  await api('POST', '/onboarding/activate', await api('POST', '/onboarding/propose'))
  return business
}
const lastRun = async id => (await api('GET', `/routines/${id}`)).runs[0]
const settled = (id, ...states) => until(`passage ${states.join(' ou ')}`, async () => { const run = await lastRun(id); return run && states.includes(run.status) ? run : null })
const states = run => run.steps.map(s => s.state).join()

// ── Rythme ──
const { occurrences } = await createJiti(import.meta.url).import(new URL('../server/core/routines.ts', import.meta.url).href)
const local = date => date.toLocaleString('sv').slice(0, 16)
for (const [every, day, hour, now, last, next] of [
  ['day', 1, 8, [2026, 0, 5, 7, 59], '2026-01-04 08:00', '2026-01-05 08:00'],
  ['day', 1, 8, [2026, 0, 5, 8, 0], '2026-01-05 08:00', '2026-01-06 08:00'],
  ['week', 1, 8, [2026, 0, 4, 12, 0], '2025-12-29 08:00', '2026-01-05 08:00'], // dimanche
  ['week', 7, 8, [2026, 0, 4, 12, 0], '2026-01-04 08:00', '2026-01-11 08:00'],
  ['month', 1, 8, [2026, 0, 1, 7, 0], '2025-12-01 08:00', '2026-01-01 08:00'],
  ['month', 31, 18, [2026, 1, 10, 0, 0], '2026-01-31 18:00', '2026-02-28 18:00'], // dernier jour
  ['month', 31, 18, [2028, 1, 29, 18, 0], '2028-02-29 18:00', '2028-03-31 18:00'], // année bissextile
]) {
  const result = occurrences({ every, day, hour }, new Date(...now))
  check(local(result.last) === last && local(result.next) === next, `occurrence fausse : ${every} ${day} à ${hour} h, le ${now}`, [local(result.last), local(result.next)])
}
check(occurrences({ every: 'manual', day: 1, hour: 8 }) === null, 'une routine à la demande n’a pas d’occurrence')
ok('occurrences : jour, semaine, mois, dernier jour du mois')

// Tarifs d'heures creuses : DeepSeek facture moitié prix hors 01–04 h et 06–10 h UTC, en semaine.
const { priceFactor } = await createJiti(import.meta.url).import(new URL('../server/core/gateway/peak.ts', import.meta.url).href)
const { default: providers } = await import('../catalog/providers.json', { with: { type: 'json' } })
const deepseek = providers.find(p => p.id === 'deepseek').offPeak
for (const [at, factor] of [['2026-12-24T01:00Z', 1], ['2026-12-24T03:59Z', 1], ['2026-12-24T04:00Z', 0.5], ['2026-12-24T09:59Z', 1], ['2026-12-24T14:15Z', 0.5], ['2026-12-26T08:00Z', 0.5], ['2026-12-27T02:00Z', 0.5]])
  check(priceFactor(deepseek, new Date(at)) === factor, `tarif du ${at}`, priceFactor(deepseek, new Date(at)))
check(priceFactor(undefined, new Date()) === 1, 'un fournisseur sans heures creuses garde son tarif')
ok('tarif réduit en heures creuses')

// ── Définition ──
await api('PUT', '/settings/locale', { locale: 'fr' })
const one = await newBusiness('Client Un', 'Je crée des sites web pour les restaurants à Lille.')
const { templates } = await api('GET', '/routines')
check(templates.length === 5 && templates.every(t => t.steps.length && typeof t.name === 'string'), 'modèles absents ou non traduits', templates.map(t => t.name))
const work = (kind, title, extra = {}) => ({ type: 'agent', kind, title, task: `${title} pour {{business}}.`, ...extra })
await refused('sans nom', api('POST', '/routines', { name: ' ', steps: [work('research', 'Chercher')] }))
await refused('sans étape', api('POST', '/routines', { name: 'Vide', steps: [] }))
await refused('étape sans consigne', api('POST', '/routines', { name: 'X', steps: [{ type: 'agent', kind: 'post', title: 'Écrire' }] }))
await refused('étape inconnue', api('POST', '/routines', { name: 'X', steps: [{ type: 'supprimer' }] }))
await refused('rythme inconnu', api('POST', '/routines', { name: 'X', every: 'minute', steps: [work('research', 'Chercher')] }))
await refused('sélection vide', api('POST', '/routines', { name: 'X', scope: 'selection', targets: ['absent'], steps: [work('research', 'Chercher')] }))

// ── Un enchaînement complet ──
let routine = await api('POST', '/routines', {
  name: 'Semaine type', every: 'week', day: 1, hour: 8, enabled: true,
  steps: [{ type: 'collect', gate: true }, work('research', 'Trouver un sujet'), work('post', 'Écrire la publication', { gate: true }), { type: 'report', period: 'month' }],
})
check(!routine.enabled && routine.next === null, 'une routine doit être créée arrêtée', routine)
await api('POST', `/routines/${routine.id}/run`)
let run = await settled(routine.id, 'waiting', 'done', 'failed')
check(run.status === 'waiting' && states(run) === 'skipped,done,waiting,todo', 'la routine devrait attendre l’accord avant d’écrire', run)
check(run.steps[0].note.length > 10, 'étape passée sans explication', run.steps[0])
check(run.steps[1].missionId && run.steps[1].missionId === run.steps[2].missionId, 'les étapes qui se suivent devraient former une seule mission', run.steps)
await refused('relance pendant un passage', api('POST', `/routines/${routine.id}/run`))
const mission = await api('GET', `/missions/${run.steps[1].missionId}`)
check(mission.tasks.length === 2 && mission.tasks[0].status === 'done', 'mission inattendue', mission.tasks.map(t => [t.title, t.status]))
await api('POST', `/missions/${mission.id}/continue`, { note: 'Parle du printemps.' })
run = await settled(routine.id, 'done', 'failed')
check(run.status === 'done' && states(run) === 'skipped,done,done,done', 'enchaînement incomplet', run)
check(run.steps[3].reportId && (await api('GET', `/reports/${run.steps[3].reportId}`)).origin === 'routine', 'rapport absent', run.steps[3])
check(run.pending >= 1, 'la publication devrait attendre une validation', run)
const outgoing = (await api('GET', '/approvals')).items.filter(a => a.type !== 'checkpoint')
check(outgoing.length && outgoing.every(a => a.status === 'pending'), 'quelque chose est sorti sans validation', outgoing.map(a => [a.type, a.status]))
// Le bilan de fin sait ce que les livrables ne disent pas : accord donné, étapes faites par Operia.
const review = (await api('GET', '/journal?days=1')).runs.find(r => r.purpose === 'mission.consolidate' && r.missionId === mission.id)
const { input } = await api('GET', `/runs/${review.id}`)
check(/agreed to start step 2 \("Écrire la publication"\).*Parle du printemps/.test(input), 'le bilan ignore l’accord de l’utilisateur', input.slice(0, 900))
check(/recurring routine "Semaine type".*They are not missing/.test(input), 'le bilan ignore les étapes faites par Operia', input.slice(0, 900))
ok('routine complète', { étapes: states(run), à_valider: run.pending })

// Chaque passage garde la même conversation.
await api('PATCH', `/routines/${routine.id}`, { steps: [work('research', 'Trouver un sujet')] })
await api('POST', `/routines/${routine.id}/run`)
const again = await settled(routine.id, 'done', 'failed')
check(again.id !== run.id && again.conversationId === run.conversationId, 'chaque passage devrait suivre la même conversation', [run.conversationId, again.conversationId])

// ── Arrêter un passage ──
await api('PATCH', `/routines/${routine.id}`, { steps: [work('research', 'Chercher'), work('post', 'Écrire', { gate: true }), { type: 'report', period: 'month' }] })
await api('POST', `/routines/${routine.id}/run`)
run = await settled(routine.id, 'waiting')
await api('POST', `/routine-runs/${run.id}/cancel`)
run = await lastRun(routine.id)
check(run.status === 'cancelled' && !/todo|running/.test(states(run)), 'passage mal arrêté', run)
check((await api('GET', `/missions/${run.steps[0].missionId}`)).status === 'cancelled', 'la mission du passage arrêté continue')
ok('passage arrêté avec sa mission')

// ── Le temps déclenche les routines actives, sans empiler les occurrences manquées ──
await api('PATCH', `/routines/${routine.id}`, { steps: [work('research', 'Semaine type')], enabled: true })
let view = await api('GET', `/routines/${routine.id}`)
check(view.enabled && new Date(view.next) > new Date(), 'prochaine occurrence absente', view.next)
const count = view.runs.length
await api('POST', '/simulation/advance', { days: 30 })
view = await until('passage automatique', async () => { const v = await api('GET', `/routines/${routine.id}`); return v.runs.length > count && !v.active ? v : null })
check(view.runs.length === count + 1 && view.runs[0].trigger === 'schedule', 'quatre semaines manquées devraient donner un seul passage', view.runs.map(r => r.trigger))
// Une mission d'une seule étape du même nom n'est écrite qu'une fois dans le rapport.
const summary = await api('POST', '/reports', { period: 'quarter' })
const sheet = await (await fetch(`${BASE}/reports/${summary.id}/view`, { headers: { 'x-business': business } })).text()
check(/<h3>Semaine type <time>[^<]*<\/time><\/h3><\/article>/.test(sheet), 'le titre de la mission est répété dans le rapport', sheet.match(/<article>.*?<\/article>/g))
await api('DELETE', `/reports/${summary.id}`)
await api('PATCH', `/routines/${routine.id}`, { enabled: false })
await api('POST', '/simulation/advance', { days: 7 })
await sleep(500)
check((await api('GET', `/routines/${routine.id}`)).runs.length === count + 1, 'une routine arrêtée s’est lancée')
ok('déclenchement par le temps', { passages: view.runs.map(r => r.trigger) })

// ── Plusieurs clients ──
const two = await newBusiness('Client Deux', 'Je vends du thé en ligne.')
check(!(await api('GET', '/routines')).items.length, 'la routine d’un client apparaît chez un autre')
const global = await api('POST', '/routines', { ...templates.find(t => t.id === 'client_report'), template: 'client_report' })
check(global.scope === 'all' && global.businesses.length >= 2 && global.origin === 'template', 'routine globale mal créée', global)
await api('POST', `/routines/${global.id}/run`)
view = await until('rapport de chaque client', async () => { const v = await api('GET', `/routines/${global.id}`); return !v.active && v.runs.length ? v : null })
check(view.runs.length === view.businesses.length && view.runs.every(r => r.status === 'done' && r.steps[1].reportId), 'un rapport par client attendu', view.runs.map(r => [r.business, r.status]))
for (const id of [one, two]) {
  business = id
  const reportId = view.runs.find(r => r.businessId === id).steps[1].reportId
  check((await api('GET', '/reports')).items.some(r => r.id === reportId), 'rapport rangé chez le mauvais client')
}
const selected = await api('PATCH', `/routines/${global.id}`, { scope: 'selection', targets: [two] })
check(selected.scope === 'selection' && selected.businesses.map(b => b.id).join() === two, 'sélection non respectée', selected.businesses)
ok('routine globale', { clients: view.runs.map(r => r.business) })

// Une étape sans agent disponible est passée, avec sa raison.
for (const agent of (await api('GET', '/agents')).agents.filter(a => a.slug !== 'orchestrator' && a.enabled)) await api('PATCH', `/agents/${agent.slug}`, { enabled: false })
const alone = await api('POST', '/routines', { name: 'Sans équipe', steps: [work('research', 'Chercher')] })
await api('POST', `/routines/${alone.id}/run`)
run = await settled(alone.id, 'done', 'failed')
check(run.steps[0].state === 'skipped' && run.steps[0].note, 'étape sans agent mal expliquée', run)
ok('étape sans agent', run.steps[0].note)

// ── « Chaque lundi, … » dans la conversation ──
await api('PATCH', '/providers/custom', { apiKey: 'sk-openai-fake', baseUrl: FAKE, enabled: true, models: [{ id: 'fake-large', label: 'fake-large', tier: 'reasoning', in: 1, out: 1 }] })
const chat = await api('POST', '/chat', { text: 'Chaque lundi, trouve un sujet et écris une publication. ROUTINE-TEST' })
const reply = await until('réponse', async () => { const last = (await api('GET', `/conversations/${chat.conversationId}`)).messages.at(-1); return last.role === 'orchestrator' ? last : null })
const proposed = (await api('GET', '/routines')).items.find(r => r.origin === 'orchestrator')
check(proposed && !proposed.enabled && proposed.every === 'week' && proposed.steps.map(s => s.type).join() === 'collect,agent,agent', 'routine demandée mal enregistrée', proposed ?? reply)
check(reply.meta.effects.some(e => e.type === 'routine' && e.id === proposed.id), 'la réponse ne mène pas à la routine', reply.meta)
ok('routine demandée en langage naturel', { nom: proposed.name, active: proposed.enabled })

// Un travail qui revient ne doit pas empiler la même tâche de suivi.
const followUp = await api('POST', '/chat', { text: 'Note ce qu’il reste à vérifier. TASK-TEST' })
await until('réponse', async () => (await api('GET', `/conversations/${followUp.conversationId}`)).messages.at(-1).role === 'orchestrator')
const board = await api('GET', '/tasks')
const checks = (board.items ?? board.tasks ?? board).filter(task => /article 29/i.test(task.title))
check(checks.length === 1, 'la même tâche a été créée deux fois', checks.map(task => task.title))
ok('tâche de suivi non répétée')
await api('PATCH', '/providers/custom', { apiKey: '', baseUrl: '', enabled: false, models: [] })

// ── Suppression ──
business = one
const reports = (await api('GET', '/reports')).items.length
await api('DELETE', `/routines/${routine.id}`)
await refused('routine supprimée', api('GET', `/routines/${routine.id}`))
check((await api('GET', '/reports')).items.length === reports && (await api('GET', `/missions/${mission.id}`)).id, 'la suppression a emporté le travail produit')
ok('routine supprimée, travail conservé')
console.log('\nRoutines : tout est conforme.')
process.exit(0)
