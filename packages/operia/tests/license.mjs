// Licence : tout est libre en simulation ; avec un vrai modèle, un business et une personne sans
// licence, puis ce que chaque offre ajoute ; les données restent toujours accessibles ; échéance,
// délai de grâce et renouvellement ; une licence modifiée ou signée par une autre clé est refusée.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createLaunchCode, readKey } from '../bin/access.mjs'
import { FEATURES, licenseToken } from './license-key.mjs'
import { BASE, mcpHeaders, openSession, origin, rawFetch } from './session.mjs'

const home = process.env.OPERIA_TEST_HOME
const secret = process.env.LICENSE_TEST_SECRET
const FAKE = `http://127.0.0.1:${process.env.FAKE_LLM_PORT ?? 4799}`
const PRO = ['results', 'budget', 'pdf', 'shared-routines']
const PASSWORD = 'phrase de passe de test'
const token = options => licenseToken(secret, options)

const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
function check(condition, message, value) {
  if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value).slice(0, 700)}` : ''}`)
}
async function until(label, probe) {
  for (let i = 0; i < 80; i++) {
    const found = await probe()
    if (found) return found
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`trop long : ${label}`)
}

let cookie = await openSession()
let business = ''
async function send(method, url, body, { on = business, as = cookie, base = BASE } = {}) {
  const response = await rawFetch(`${base}${url}`, { method, headers: { cookie: as, ...(on ? { 'x-business': on } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const text = await response.text()
  let data = text
  try {
    data = JSON.parse(text)
  }
  catch { /* page HTML ou PDF */ }
  return { status: response.status, data, cookie: response.headers.getSetCookie()[0]?.split(';')[0] }
}
async function api(method, url, body, options) {
  const { status, data } = await send(method, url, body, options)
  check(status < 300, `${method} ${url} refusé`, [status, data?.message])
  return data
}
/** Refus dû à la licence : 402, avec un message qui dit où aller. */
async function locked(label, method, url, body, options) {
  const { status, data } = await send(method, url, body, options)
  check(status === 402 && /licen[cs]e/i.test(data.message), `${label} : licence attendue`, [status, data?.message])
  return data.message
}
const install = async options => api('PUT', '/license', { token: token(options) })
const summary = async () => (await api('GET', '/state')).license
const file = path.join(home, 'data', 'license.json')
/** Licence déjà installée quand elle est arrivée à échéance : l'installation, elle, la refuserait. */
const stored = (...tokens) => fs.writeFileSync(file, JSON.stringify({ tokens, businesses: [] }))
async function ask(text, on) {
  const { conversationId } = await api('POST', '/chat', { text }, { on })
  return until('réponse de l’orchestrateur', async () => {
    const last = (await api('GET', `/conversations/${conversationId}`, undefined, { on })).messages.at(-1)
    return last.role === 'orchestrator' && !last.pending ? last : null
  })
}
const works = async on => !/n’ai pas pu/.test((await ask('Où en est-on ?', on)).content)
const REPORT = [{ type: 'report', period: 'month' }]
const routine = (scope, extra = {}) => ({ name: `Routine ${scope}`, every: 'manual', scope, steps: REPORT, ...extra })

const initial = fs.readFileSync(file, 'utf8')
const { locale } = await api('GET', '/state')
await api('PUT', '/settings/locale', { locale: 'fr' })
await api('DELETE', '/license')

// ───────────── Simulation : tout est libre ─────────────

let license = await summary()
check(!license.enforced && license.features.length === FEATURES.length && license.businesses === null && license.state === 'none', 'la simulation est limitée', license)
const make = name => send('POST', '/businesses', { name: `${name} ${Date.now()}`, activity: 'Vente de vélos', template: 'ecommerce', language: 'fr' })
const [A, B] = [(await make('Alpha')).data, (await make('Bêta')).data]
business = A.id
for (const { id } of [A, B]) await api('POST', '/onboarding/activate', await api('POST', '/onboarding/propose', undefined, { on: id }), { on: id })
const demo = await api('POST', '/simulation/demo', { language: 'fr' })
const demoId = (demo.business ?? demo).id
await api('PUT', '/report-brand', { name: 'Agence Horizon', contact: 'contact@horizon.test' })
const shared = await api('POST', '/routines', routine('all'))
const report = await api('POST', '/reports', { period: 'month' })
await api('PUT', '/budget', { limit: 500, alert: 80, stop: true })
const submitted = await rawFetch(`${origin}/mcp`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...mcpHeaders() },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'submit_for_approval', arguments: { business: A.code, type: 'publication', title: 'Annonce', content: 'Texte', summary: '', channel: 'LinkedIn' } } }),
})
const approval = (await submitted.text()).match(/reference (\w+)/)?.[1]
const link = await api('POST', '/reviews', { recipient: 'Cliente', approvals: [approval] })
ok('simulation : plusieurs business, routine commune, marque, budget et relecture sans licence')

// ───────────── Vrai modèle, sans licence ─────────────

await api('PATCH', '/providers/custom', { apiKey: 'sk-fake', baseUrl: FAKE, enabled: true, models: [{ id: 'fake-large', label: 'fake-large', tier: 'reasoning', in: 1, out: 1 }, { id: 'fake-mini', label: 'fake-mini', tier: 'balanced', in: 1, out: 1 }] })
await api('PUT', '/routing', { reasoning: 'custom:fake-large', balanced: 'custom:fake-mini', fast: 'custom:fake-mini' })
license = await summary()
check(license.enforced && !license.features.length && license.businesses === 1 && license.users === 1 && license.uncovered.length >= 2, 'limites de la version gratuite absentes', license)
let view = await api('GET', '/license')
check(view.items.find(item => item.id === demoId).demo && view.used === view.items.filter(item => !item.demo).length, 'une démonstration compte comme un business', view)

check((await send('PUT', '/license/businesses', { ids: [A.id, B.id] })).status === 400, 'deux business choisis alors qu’un seul est couvert')
await api('PUT', '/license/businesses', { ids: [A.id] })
check(await works(A.id), 'les agents du business couvert sont arrêtés')
const stopped = await ask('Où en est-on ?', B.id)
check(/n’ai pas pu/.test(stopped.content) && stopped.content.includes(B.name) && /Licence/.test(stopped.content), 'un business hors licence fait travailler ses agents', stopped)
await api('PUT', '/license/businesses', { ids: [B.id] })
check(await works(B.id) && !(await works(A.id)), 'le choix du business couvert n’est pas suivi')
await api('PUT', '/license/businesses', { ids: [A.id] })
ok('sans licence : un business au choix', stopped.content.slice(0, 120))

// Un business hors licence garde toutes ses données, à lire comme à modifier.
for (const url of ['/business', '/memory', '/dashboard', '/tasks', '/pipeline', '/reports', '/routines', '/approvals?status=pending', '/journal']) await api('GET', url, undefined, { on: B.id })
await api('POST', '/tasks', { title: 'Tâche à la main' }, { on: B.id })
await api('POST', '/reports', { period: 'month' }, { on: B.id })
ok('hors licence : données lisibles et modifiables')

await locked('business de plus', 'POST', '/businesses', { name: 'Gamma', activity: 'Vélos', template: 'ecommerce', language: 'fr' })
await locked('équipe', 'POST', '/team', { name: 'Olga', email: 'olga@exemple.test', password: PASSWORD })
await locked('nouvelle routine commune', 'POST', '/routines', routine('all'))
await locked('lancement d’une routine commune', 'POST', `/routines/${shared.id}/run`)
await locked('PDF', 'GET', `/reports/${report.id}/pdf`)
await locked('lien de relecture', 'POST', '/reviews', { recipient: 'Cliente', approvals: [approval] })
await locked('ajout à un lien', 'POST', `/reviews/${link.id}/items`, { approvals: [approval] })
await locked('marque', 'PUT', '/report-brand', { name: 'Autre agence' })
await locked('budget', 'PUT', '/budget', { limit: 900 })
ok('sans licence : fonctions Pro et Agence refusées', await locked('budget', 'PUT', '/budget', { limit: 900 }))

// Lecture des résultats : un connecteur est prêt, il ne manque que la licence.
await api('POST', '/connectors', { name: 'Essai licence', transport: 'http', url: `${origin}/mcp`, secret: mcpHeaders() })
const { slug } = (await api('GET', '/connectors')).find(item => item.name === 'Essai licence')
await api('PATCH', `/connectors/${slug}`, { enabled: true })
await api('POST', `/connectors/${slug}/refresh`)
await api('PUT', '/results/collect', { connector: slug, allowed: true, enabled: true })
await locked('lecture des résultats', 'POST', '/results/collect')
check(!(await api('GET', '/results/collect')).auto, 'la lecture automatique reste active sans licence')
const collecting = await api('POST', '/routines', routine('business', { steps: [{ type: 'collect' }, ...REPORT] }))
await api('POST', `/routines/${collecting.id}/run`)
const run = await until('routine', async () => { const last = (await api('GET', `/routines/${collecting.id}`)).runs[0]; return ['done', 'failed'].includes(last.status) ? last : null })
check(run.status === 'done' && run.steps[0].state === 'skipped' && /licence/i.test(run.steps[0].note) && run.steps[1].state === 'done', 'une étape sous licence bloque toute la routine', run.steps)

// Ce qui était en place continue de protéger ou de servir, et peut toujours être retiré.
check((await api('GET', '/budget')).limit === 500 && (await api('PUT', '/budget', { limit: null })).limit === null, 'budget perdu, ou impossible à retirer')
const seen = await rawFetch(`${origin}/review`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: link.code }) })
check(seen.ok && (await seen.text()).includes('Annonce'), 'un lien déjà envoyé ne répond plus')
const html = async () => (await send('GET', `/reports/${report.id}/view`)).data
check(!(await html()).includes('contact@horizon.test') && (await api('GET', '/report-brand')).name === 'Agence Horizon', 'marque affichée sans licence, ou perdue')
ok('sans licence : budget, lien et marque déjà en place respectés')

// ───────────── Licences refusées ─────────────

const good = token()
const [head, body, signature] = good.split('.')
const forged = `${head}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), users: 999 })).toString('base64url')}.${signature}`
const refusals = [
  ['texte quelconque', 'bonjour'], ['vide', '  '], ['jeton coupé', good.slice(0, -20)], ['contenu modifié', forged],
  ['autre produit (en-tête)', token({ header: { typ: 'surge-media-license' } })], ['autre produit (contenu)', token({ aud: 'surge-media' })],
  ['clé inconnue', token({ header: { kid: 'autre-cle' } })], ['algorithme changé', token({ header: { alg: 'none' } })],
  ['version suivante', token({ v: 2 })], ['nombre absent', token({ businesses: undefined })], ['nombre nul', token({ users: 0 })], ['dates inversées', token({ from: 10, to: 5 })],
  ['échue', token({ from: -400, to: -40 })],
]
const messages = new Set()
for (const [label, value] of refusals) {
  const { status, data } = await send('PUT', '/license', { token: value })
  check(status === 400 && data.message && !data.message.includes('license.'), `licence acceptée, ou refus sans explication : ${label}`, [status, data?.message])
  messages.add(data.message)
}
check(messages.size >= 7 && (await summary()).state === 'none', 'refus mal expliqués, ou licence enregistrée quand même', [...messages])
ok('licences refusées', `${refusals.length} cas, ${messages.size} explications`)

// ───────────── Pro ─────────────

const used = view.used
// Reçue par email : coupée en plusieurs lignes.
await api('PUT', '/license', { token: token({ jti: 'TEST-PRO', plan: 'pro', features: PRO, businesses: used + 1, users: 1 }).replace(/.{70}/g, '$&\r\n') })
license = await api('GET', '/license')
check(license.state === 'valid' && (await summary()).features.join() === PRO.join() && license.limits.businesses === used + 1 && license.items.every(item => item.covered || item.demo), 'offre Pro mal lue', license)
check(await works(B.id), 'un business couvert par la licence est arrêté')
check((await api('PUT', '/budget', { limit: 400 })).limit === 400, 'budget refusé avec Pro')
await api('POST', `/routines/${shared.id}/run`)
check((await send('GET', `/reports/${report.id}/pdf`)).status !== 402, 'PDF refusé avec Pro')
check((await send('POST', '/results/collect')).status === 200 && (await api('GET', '/results/collect')).auto, 'résultats refusés avec Pro')
const extra = await make('Gamma')
check(extra.status === 200, 'business compris dans la licence refusé', extra.data)
await locked('business au-delà de la licence', 'POST', '/businesses', { name: 'Delta', activity: 'Vélos', template: 'ecommerce', language: 'fr' })
await locked('équipe avec Pro', 'POST', '/team', { name: 'Olga', email: 'olga@exemple.test', password: PASSWORD })
await locked('relecture avec Pro', 'POST', '/reviews', { recipient: 'Cliente', approvals: [approval] })
await locked('marque avec Pro', 'PUT', '/report-brand', { name: 'Autre agence' })
ok('Pro : ses fonctions, et rien de l’offre Agence')

// ───────────── Agence : comptes ─────────────

await install({ jti: 'TEST-AGENCE', users: 2 })
check((await html()).includes('contact@horizon.test'), 'la marque ne revient pas avec la licence')
check((await send('POST', '/reviews', { recipient: 'Autre cliente', approvals: [approval] })).status === 200, 'relecture refusée avec Agence')
const owner = await send('POST', '/team', { name: 'Olga', email: 'olga@exemple.test', password: PASSWORD })
check(owner.status === 200, 'équipe refusée avec Agence', owner.data)
cookie = owner.cookie
const invited = await api('POST', '/team/members', { name: 'Marc', email: 'marc@exemple.test', role: 'admin' })
await locked('compte de trop', 'POST', '/team/members', { name: 'Zoé', email: 'zoe@exemple.test', role: 'viewer' })
const joined = await send('POST', '/session', { invite: invited.code, password: `${PASSWORD} bis` }, { as: '' })
check(joined.status === 200 && joined.data.signedIn, 'invitation refusée', joined.data)
const member = { as: joined.cookie }
check((await api('GET', '/state', undefined, member)).me.role === 'admin' && (await send('POST', '/tasks', { title: 'Par Marc' }, member)).status === 200, 'un compte couvert perd ses droits')
await install({ jti: 'TEST-AGENCE', users: 1 })
const { me } = await api('GET', '/state', undefined, member)
check(me.limited && me.role === 'viewer' && (await api('GET', '/tasks', undefined, member)), 'un compte hors licence devrait garder la lecture', me)
check((await send('POST', '/tasks', { title: 'Par Marc' }, member)).status === 403 && (await send('PUT', '/license', { token: good }, member)).status === 403, 'un compte hors licence peut encore modifier')
check((await api('GET', '/state')).me.role === 'admin' && (await send('POST', '/tasks', { title: 'Par Olga' })).status === 200, 'le propriétaire perd ses droits')
await install({ jti: 'TEST-AGENCE', users: 2 })
check((await api('GET', '/state', undefined, member)).me.role === 'admin', 'le rôle ne revient pas avec la licence')
const left = await send('DELETE', '/team')
check(left.status === 200, 'retour au mode sans compte refusé', left.data)
cookie = left.cookie ?? await openSession()
ok('Agence : comptes couverts, puis lecture seule au-delà')

// ───────────── Échéance et renouvellement ─────────────

await install({ jti: 'TEST-A', to: 10 })
check((await summary()).state === 'expiring', 'échéance proche non signalée')
await install({ jti: 'TEST-B', from: 10, to: 375 })
view = await api('GET', '/license')
check(view.state === 'expiring' && view.license.id === 'TEST-A' && view.next?.id === 'TEST-B' && (await summary()).state === 'none', 'renouvellement anticipé mal pris en compte', view)
stored(token({ jti: 'TEST-A', from: -375, to: -10 }))
license = await summary()
check(license.state === 'grace' && license.features.length === FEATURES.length && license.businesses === null && license.graceEndsAt > Date.now(), 'le délai de grâce ne garde pas tout ouvert', license)
stored(token({ jti: 'TEST-A', from: -400, to: -31 }))
license = await summary()
check(license.state === 'expired' && !license.features.length && license.businesses === 1, 'licence échue encore appliquée', license)
check(/échéance/.test(await locked('budget après échéance', 'PUT', '/budget', { limit: 900 })), 'le refus ne dit pas que la licence est échue')
// La licence suivante prend la suite toute seule, quel que soit l'ordre des fichiers.
stored(token({ jti: 'TEST-A', from: -400, to: -31 }), token({ jti: 'TEST-B', from: -31, to: 334 }))
check((await api('GET', '/license')).license.id === 'TEST-B', 'le renouvellement ne prend pas la suite')
fs.writeFileSync(file, 'illisible')
check((await summary()).state === 'none' && (await send('GET', '/state')).status === 200, 'un fichier abîmé empêche Operia de répondre')
ok('échéance : rappel, délai de grâce, renouvellement')

// ───────────── Retour au départ ─────────────

await api('PATCH', '/providers/custom', { apiKey: '', baseUrl: '', enabled: false, models: [] })
await api('DELETE', `/connectors/${slug}`)
check(!(await summary()).enforced, 'les limites restent en simulation')
for (const { id, code } of [A, B, extra.data]) await api('DELETE', `/business?confirm=${code}`, undefined, { on: id })
await api('DELETE', `/routines/${shared.id}`, undefined, { on: demoId })
await api('PUT', '/report-brand', {}, { on: demoId })
fs.writeFileSync(file, initial)
check((await api('GET', '/license')).state === 'valid', 'licence de départ non rétablie')
if (locale) await api('PUT', '/settings/locale', { locale })

// ───────────── Build publié, sans la clé de test ─────────────

// La même licence, donnée par la variable d'environnement au serveur tel qu'il est publié.
const { OPERIA_TEST_HOME: _home, LICENSE_TEST_SECRET: _secret, SERVER_ENTRY: entry, SERVER_PORT, ...env } = process.env
const workspace = path.join(path.dirname(home), 'workspace-publie')
const server = spawn(process.execPath, [entry], { env: { ...env, OPERIA_HOME: workspace, OPERIA_UPDATE_CHECK: '0', OPERIA_LICENSE: good, NITRO_HOST: '127.0.0.1', NITRO_PORT: SERVER_PORT, HOST: '127.0.0.1', PORT: SERVER_PORT }, stdio: 'ignore' })
try {
  const base = `http://127.0.0.1:${SERVER_PORT}/api`
  await until('second serveur', async () => (await rawFetch(`${base}/session`).catch(() => null))?.ok)
  const opened = await send('POST', '/session', { code: createLaunchCode(readKey(workspace)) }, { base, as: '', on: '' })
  const there = { base, as: opened.cookie, on: '' }
  view = await api('GET', '/license', undefined, there)
  check(view.env && view.state === 'invalid' && view.reason && !view.license, 'le build publié accepte une licence de test', view)
  check((await send('PUT', '/license', { token: good }, there)).status === 400 && (await send('DELETE', '/license', undefined, there)).status === 400, 'une licence donnée par la variable se modifie depuis l’interface')
}
finally {
  server.kill()
}
ok('build publié : licence de test refusée, variable d’environnement prioritaire', view.reason)

console.log('\nLicence : tout est bon.')
