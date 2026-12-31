// Comptes et rôles : activer l'équipe ferme les accès sans compte ; chaque route refuse un rôle
// trop restreint ; un membre ne voit ni ne touche les business qui ne lui sont pas confiés ; le
// journal garde les noms ; le retour au solo retire tous les comptes.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createLaunchCode, readKey } from '../bin/access.mjs'
import { BASE, mcpHeaders, openSession, origin, rawFetch } from './session.mjs'

const home = process.env.OPERIA_TEST_HOME
const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
function check(condition, message, value) {
  if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value).slice(0, 700)}` : ''}`)
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Appels d'un navigateur : cookie, business affiché. */
function browser(cookie, business = '') {
  const send = async (url, { method = 'GET', body, on = business, headers = {} } = {}) => {
    const response = await rawFetch(`${BASE}${url}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(on ? { 'x-business': on } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) })
    const text = await response.text()
    let data = text
    try {
      data = JSON.parse(text)
    }
    catch { /* page HTML ou vide */ }
    return { status: response.status, data, cookie: response.headers.getSetCookie()[0]?.split(';')[0] }
  }
  const must = async (url, options) => {
    const result = await send(url, options)
    check(result.status < 300, `${options?.method ?? 'GET'} ${url} refusé`, [result.status, result.data?.message ?? result.data])
    return result.data
  }
  return { send, must, cookie }
}
const anyone = browser('')
const signIn = (email, password) => anyone.send('/session', { method: 'POST', body: { email, password } })
const PASSWORD = 'phrase de passe de test'

// ───────────── Deux business remplis, en solo ─────────────

const soloCookie = await openSession()
const solo = browser(soloCookie)
const otherSolo = await openSession()
const before = await solo.must('/state')
check(before.me.id === '' && before.me.role === 'admin' && before.team.active === false, 'le mode solo ne donne pas tous les droits sans compte', before.me)
const A = await solo.must('/businesses', { method: 'POST', body: { name: `Client Alpha ${Date.now()}`, activity: 'Vente de vélos', template: 'ecommerce', language: 'fr' } })
const demo = await solo.must('/simulation/demo', { method: 'POST', body: { language: 'fr' } })
const B = demo.business ?? demo
check(A.id && B.id && A.id !== B.id, 'business de test absents', [A, demo])
for (const { id } of [A, B]) {
  await solo.must('/business/status', { method: 'POST', body: { status: 'active' }, on: id })
  await solo.must('/tasks', { method: 'POST', body: { title: 'Tâche de test' }, on: id })
  await solo.must('/decisions', { method: 'POST', body: { title: 'Avant l’équipe', decision: 'Oui' }, on: id })
  const first = await solo.must('/entities', { method: 'POST', body: { type: 'prospect', name: 'Prospect de test' }, on: id })
  const second = await solo.must('/entities', { method: 'POST', body: { type: 'kpi', name: 'Indicateur de test', data: { measure: null } }, on: id })
  await solo.must('/relations', { method: 'POST', body: { fromId: first.id, toId: second.id, type: 'lié' }, on: id })
  await solo.must('/sources', { method: 'POST', body: { type: 'note', content: 'Une note' }, on: id })
  await solo.must('/reports', { method: 'POST', body: { period: 'month' }, on: id })
  await solo.must('/routines', { method: 'POST', body: { name: 'Routine de test', every: 'manual', scope: 'business', steps: [{ type: 'report', period: 'month' }] }, on: id })
  await solo.must('/hooks', { method: 'POST', body: { event: 'mission.completed', action: 'advisor.scan' }, on: id })
}
// Repères : rien de tout cela ne doit être lisible par un membre qui n'administre pas.
const MARKS = ['cle-de-test-invisible', 'commande-invisible', 'adresse-invisible.test', JSON.stringify(home).slice(1, -1)]
await solo.must('/connectors', { method: 'POST', body: { name: 'Outil interne', transport: 'stdio', command: 'commande-invisible', args: '--cle cle-de-test-invisible' } })
await solo.must('/connectors', { method: 'POST', body: { name: 'Service interne', transport: 'http', url: 'https://adresse-invisible.test/mcp', secret: { Authorization: 'cle-de-test-invisible' } } })
await solo.must('/providers/custom', { method: 'PATCH', body: { baseUrl: 'https://adresse-invisible.test/v1', apiKey: 'cle-de-test-invisible', enabled: false } })
const shared = await solo.must('/routines', { method: 'POST', body: { name: 'Routine commune', every: 'manual', scope: 'all', steps: [{ type: 'report', period: 'month' }] }, on: A.id })
const mcp = async (authorization, name, args = {}) => {
  const response = await rawFetch(`${origin}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name === 'tools/list' ? name : 'tools/call', params: name === 'tools/list' ? {} : { name, arguments: args } }),
  })
  return { status: response.status, text: await response.text() }
}
const { code: codeA } = await solo.must('/business', { on: A.id })
const { code: codeB } = await solo.must('/business', { on: B.id })
const ownerToken = mcpHeaders().authorization
const submit = (authorization, business, title) => mcp(authorization, 'submit_for_approval', { business, type: 'publication', title, content: 'Texte à relire', summary: 'Essai', channel: 'LinkedIn' })
for (const code of [codeA, codeA, codeB]) check(!(await submit(ownerToken, code, `Publication ${code}`)).text.includes('"isError":true'), 'soumission refusée')
ok('deux business remplis, en solo')

// ───────────── Activation ─────────────

for (const [label, body] of [['sans nom', { name: '', email: 'chef@example.com', password: PASSWORD }], ['email mal formé', { name: 'Chef', email: 'chef', password: PASSWORD }], ['mot de passe court', { name: 'Chef', email: 'chef@example.com', password: 'court' }]])
  check((await solo.send('/team', { method: 'POST', body })).status >= 400, `équipe activée ${label}`)
check((await solo.must('/state')).team.active === false, 'un refus a quand même activé l’équipe')
const activated = await solo.send('/team', { method: 'POST', body: { name: 'Camille Chef', email: ' Chef@Example.com ', password: PASSWORD } })
check(activated.status === 200 && activated.cookie, 'activation refusée', activated)
const owner = browser(activated.cookie)
check((await solo.send('/state')).status === 401 && (await browser(otherSolo).send('/state')).status === 401, 'une session sans compte reste ouverte')
const ownerState = await owner.must('/state')
check(ownerState.me.owner && ownerState.me.email === 'chef@example.com' && ownerState.businesses.length >= 2, 'le propriétaire n’a pas tous les droits', ownerState.me)
const visitor = (await anyone.send('/session')).data
check(visitor.team === true && !JSON.stringify(visitor).includes('example.com'), 'la page de connexion en dit trop', visitor)
const launched = browser(await openSession())
check((await launched.must('/state')).me.owner, 'le lien d’ouverture ne reconnaît plus le propriétaire')
check((await mcp(ownerToken, 'list_businesses')).status === 200, 'l’assistant du propriétaire ne fonctionne plus')
ok('activation : comptes exigés, propriétaire reconnu par son lien d’ouverture')

// ───────────── Invitations ─────────────

const invite = async (name, email, role, businesses) => owner.must('/team/members', { method: 'POST', body: { name, email, role, businesses } })
for (const [label, body] of [
  ['rôle inconnu', { name: 'X', email: 'x@example.com', role: 'root', businesses: null }],
  ['sans business', { name: 'X', email: 'x@example.com', role: 'viewer', businesses: [] }],
  ['business inconnu', { name: 'X', email: 'x@example.com', role: 'viewer', businesses: ['nimporte'] }],
  ['email déjà pris', { name: 'X', email: 'CHEF@example.com', role: 'viewer', businesses: null }],
]) check((await owner.send('/team/members', { method: 'POST', body })).status === 400, `invitation acceptée : ${label}`)

const members = {}
for (const [key, name, role, businesses] of [['viewer', 'Lina Lectrice', 'viewer', [A.id]], ['contributor', 'Théo Contributeur', 'contributor', [A.id]], ['manager', 'Rania Responsable', 'manager', [A.id]], ['admin', 'Ali Administrateur', 'admin', [A.id]], ['both', 'Zoé Partout', 'manager', null]]) {
  const email = `${key}@example.com`
  const { member, code } = await invite(name, email, role, businesses)
  check(!JSON.stringify(member).match(/password|hash|mcp/), 'la fiche d’un membre contient un secret', member)
  check((await signIn(email, PASSWORD)).status === 401, 'connexion possible avant d’avoir choisi un mot de passe')
  const known = await anyone.send('/session', { method: 'POST', body: { invite: code } })
  check(known.data.invite?.name === name, 'invitation illisible', known.data)
  check((await anyone.send('/session', { method: 'POST', body: { invite: code, password: 'court' } })).status === 400, 'mot de passe court accepté')
  const joined = await anyone.send('/session', { method: 'POST', body: { invite: code, password: `${PASSWORD} ${key}` } })
  check(joined.status === 200, 'invitation refusée', joined.data)
  check((await anyone.send('/session', { method: 'POST', body: { invite: code, password: PASSWORD } })).status === 401, 'une invitation sert deux fois')
  members[key] = { ...browser(joined.cookie, A.id), id: member.id, name, email }
}
check((await anyone.send('/session', { method: 'POST', body: { invite: 'nimporte' } })).status === 401, 'fausse invitation acceptée')
const { viewer, contributor, manager, admin, both } = members
const signed = await signIn(' Viewer@example.com', `${PASSWORD} viewer`)
check(signed.status === 200 && (await browser(signed.cookie, A.id).must('/state')).me.name === viewer.name, 'connexion refusée', signed.data)
const secrets = fs.readFileSync(path.join(home, 'data', 'team.json'), 'utf8')
check(!secrets.includes(PASSWORD) && !fs.readFileSync(path.join(home, 'data', 'access.json'), 'utf8').includes(signed.cookie.split('=')[1]), 'un mot de passe ou une session est enregistré en clair')
ok('invitations : une seule fois, mot de passe choisi par la personne, rien en clair')

// ───────────── Rôles : chaque route, pour chaque rôle trop restreint ─────────────

const source = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'core', 'roles.ts'), 'utf8')
const rules = [...source.matchAll(/^ {2}'(GET|POST|PUT|PATCH|DELETE) (\/[^']*)': (?:'(\w+)'|\['(\w+)', '(\w+)'\]),$/gm)].map(([, method, url, only, role, kind]) => ({ method, url, role: only ?? role, kind }))
check(rules.length > 150, 'table des droits illisible', rules.length)
/** Règles qu'aucune modification ne doit élargir par erreur. */
const LOCKED = {
  'POST /approvals/:id/decide': 'manager', 'POST /approvals/:id/release': 'manager', 'POST /missions/:id/continue': 'manager',  'PUT /budget': 'manager', 'POST /reviews': 'manager', 'POST /reviews/:id/items': 'manager', 'POST /reviews/:id/invite': 'manager', 'PUT /review-address': 'admin', 'PATCH /agents/:slug': 'manager', 'POST /hooks': 'manager',
  'POST /connectors': 'admin', 'PATCH /connectors/:slug': 'admin', 'PATCH /providers/:id': 'admin', 'POST /database/switch': 'admin', 'GET /database': 'admin', 'POST /updates/install': 'admin', 'POST /businesses': 'admin', 'DELETE /business': 'admin',
  'GET /license': 'admin', 'PUT /license': 'admin', 'DELETE /license': 'admin', 'PUT /license/businesses': 'admin',
  'GET /team': 'admin', 'POST /team/members': 'admin', 'PATCH /team/members/:id': 'admin', 'PUT /team/address': 'admin', 'DELETE /team': 'admin', 'PUT /team/two-factor': 'admin', 'GET /report-brand': 'admin', 'PUT /report-brand': 'admin', 'POST /report-brand/preview': 'admin', 'DELETE /team/members/:id/two-factor': 'admin',
}
for (const [route, role] of Object.entries(LOCKED)) check(rules.find(rule => `${rule.method} ${rule.url}` === route)?.role === role, `droit modifié pour ${route}`)
for (const rule of rules) if (rule.method !== 'GET') check(rule.role !== 'viewer' || /^\/(access|me|settings\/locale)/.test(rule.url), `un lecteur peut modifier : ${rule.method} ${rule.url}`)
const ORDER = ['viewer', 'contributor', 'manager', 'admin']
let refused = 0
for (const { method, url, role } of rules) {
  await Promise.all(ORDER.slice(0, ORDER.indexOf(role)).map(async (lower) => {
    const { status } = await members[lower].send(url.replace(/:\w+/g, 'x'), { method, ...(['GET', 'DELETE'].includes(method) ? {} : { body: { nimporte: true } }) })
    check(status === 403, `${method} ${url} permis au rôle ${lower}`, status)
    refused++
  }))
  const { status } = await anyone.send(url.replace(/:\w+/g, 'x'), { method })
  check(status === 401, `${method} ${url} répond sans compte`, status)
}
// Prochaine étape et « À faire » : seulement ce que la personne peut faire.
const DECIDES = ['deal', 'approval', 'approvals', 'publish', 'publishAll', 'budget', 'onboarding', 'model']
const [viewerGuide, workerGuide, managerGuide] = await Promise.all([viewer, contributor, manager].map(person => person.must('/guide')))
check(!viewerGuide.next.length && !viewerGuide.checklist.length, 'une étape proposée à un lecteur', viewerGuide)
check(workerGuide.next.length && !workerGuide.next.some(step => DECIDES.includes(step.id)), 'étape de responsable proposée à un contributeur', workerGuide.next)
check(managerGuide.next[0].id === 'approvals', 'le responsable devrait d’abord valider', managerGuide.next)
const [viewerInbox, workerInbox, managerInbox] = await Promise.all([viewer, contributor, manager].map(person => person.must('/inbox')))
check(viewerInbox.total === 0 && !viewerInbox.items.length, 'le lecteur a des choses à faire', viewerInbox)
check(workerInbox.counts.approval === 0 && !workerInbox.items.some(item => ['approval', 'todo'].includes(item.kind)) && managerInbox.counts.approval === 2, '« À faire » ne suit pas le rôle', [workerInbox.counts, managerInbox.counts])
ok(`rôles : ${rules.length} routes`, `${refused} refus vérifiés`)

// ───────────── Isolement des clients ─────────────

const state = await contributor.must('/state')
check(state.businesses.length === 1 && state.businesses[0].id === A.id && !state.home && !state.update, 'un membre voit d’autres business ou l’installation', state)
const [approvals, conversations, graph, hooks, insights, missions, outcomes, questions, reports, routines, activity, sources, tasks] = await Promise.all(['/approvals', '/conversations', '/graph', '/hooks', '/insights', '/missions', '/outcomes', '/questions', '/reports', '/routines', '/activity', '/sources', '/tasks'].map(url => owner.must(url, { on: B.id })))
const list = value => (Array.isArray(value) ? value : value.items ?? value.hooks ?? value.questions ?? value.tasks ?? value.missions ?? value.sources ?? value.reports ?? [])
const waiting = list(approvals).find(item => item.reviewable)
const foreignLink = await owner.must('/reviews', { method: 'POST', body: { recipient: 'Client Bêta', approvals: [waiting.id] }, on: B.id })
const relation = (graph.edges ?? graph.relations ?? graph.links ?? [])[0]
const foreign = {
  approval: list(approvals)[0]?.id, conversation: list(conversations)[0]?.id, entity: (graph.nodes ?? graph.entities)?.[0]?.id, hook: list(hooks)[0]?.id, insight: list(insights)[0]?.id, mission: list(missions)[0]?.id,
  outcome: list(outcomes)[0]?.id, question: list(questions)[0]?.id, relation: relation?.id, reviewLink: foreignLink.id, report: list(reports)[0]?.id, routine: list(routines).find(item => item.name === 'Routine de test')?.id, run: activity.recent[0]?.id, source: list(sources)[0]?.id, task: list(tasks)[0]?.id,
}
let hidden = 0
const missing = new Set()
for (const { method, url, kind } of rules.filter(rule => rule.kind)) {
  const id = foreign[kind]
  if (!id) missing.add(kind)
  // Avec l'en-tête du business permis, puis avec celui de l'autre : ni l'un ni l'autre n'ouvre l'objet.
  for (const on of [A.id, B.id]) {
    const { status, data } = await manager.send(url.replace(':id', id ?? 'inconnu'), { method, on, ...(['GET', 'DELETE'].includes(method) ? {} : { body: { action: 'approve', status: 'done' } }) })
    check(status === 404, `${method} ${url} atteint un autre business`, [status, data])
    hidden++
  }
}
check([...missing].every(kind => ['routineRun', 'question', 'outcome', 'insight'].includes(kind)), 'objets de test manquants', [...missing])
for (const { method, url } of rules.filter(rule => rule.method === 'GET' && rule.role !== 'admin' && !rule.url.includes(':'))) {
  const { status, data } = await contributor.send(url, { method, on: B.id })
  if (['/state', '/templates', '/providers', '/connectors', '/settings', '/access', '/docs', '/budgets', '/onboarding/config', '/guide', '/me/two-factor'].includes(url)) check(!JSON.stringify(data).includes(B.id), `${url} cite un autre business`)
  else check(status === 404 || status === 403, `${method} ${url} lit un autre business`, [status, data])
}
for (const [url, body] of [[`/goals/${foreign.entity}/link`, { measure: null }], [`/indicators/${foreign.entity}/link`, { measure: null }]]) check((await contributor.send(url, { method: 'PUT', body })).status >= 400, `${url} modifie un autre business`)
check((await contributor.send(`/pipeline/${foreign.entity}/stage`, { method: 'POST', body: { stage: 'contacted' } })).status >= 400, 'pipeline : autre business modifié')
check((await contributor.send('/relations', { method: 'POST', body: { fromId: foreign.entity, toId: graph.nodes?.[1]?.id, type: 'x' } })).status >= 400, 'relation créée entre objets d’un autre business')
check((await contributor.send('/chat', { method: 'POST', body: { conversationId: foreign.conversation, text: 'Bonjour' } })).status >= 400, 'message ajouté dans la conversation d’un autre business')
const own = list(await contributor.must('/tasks'))[0]
await contributor.send(`/tasks/${own.id}`, { method: 'PATCH', body: { businessId: B.id, title: 'Tâche corrigée' } })
check(list(await contributor.must('/tasks')).some(task => task.id === own.id), 'une tâche peut être déplacée vers un autre business')
ok('isolement : les objets d’un autre client n’existent pas pour un membre', `${hidden} accès refusés`)

// ───────────── Routines communes, sources, réglages ─────────────

check(!list(await manager.must('/routines')).some(item => item.id === shared.id) && list(await both.must('/routines')).some(item => item.id === shared.id), 'routine commune visible sans accès à tous les business')
check((await manager.send(`/routines/${shared.id}`)).status === 404, 'routine commune ouverte par son identifiant')
check((await manager.send('/routines', { method: 'POST', body: { name: 'Pour tous', every: 'manual', scope: 'all', steps: [{ type: 'report', period: 'month' }] } })).status === 400, 'routine commune créée sans accès à tous les business')
for (const type of ['folder', 'claude', 'nimporte']) check((await contributor.send('/sources', { method: 'POST', body: { type, uri: home } })).status === 403, `source « ${type} » permise hors administration`)
await contributor.must('/sources', { method: 'POST', body: { type: 'note', content: 'Note de Théo' } })
const site = await contributor.send('/sources', { method: 'POST', body: { type: 'website', uri: `${origin}/api/session` } })
const scanned = site.data?.id ? await contributor.send(`/sources/${site.data.id}/scan`, { method: 'POST' }) : site
check(!JSON.stringify(scanned.data).includes('"scanned"'), 'une page du réseau interne est lue pour un membre', scanned.data)
const agent = list(await manager.must('/agents'))[0]?.slug ?? 'orchestrator'
for (const { method, url, kind } of rules.filter(rule => rule.method === 'GET' && rule.role !== 'admin')) {
  const text = JSON.stringify((await manager.send(url.replace(':slug', agent).replace(/:\w+/g, kind ? 'x' : 'prospection'), { method })).data)
  const leaked = MARKS.filter(mark => text.includes(mark))
  check(!leaked.length && !/"(keyPreview|secretPreview|baseUrl|apiKey|secret)":"[^"]/.test(text), `${url} montre une clé, une commande ou un dossier`, leaked)
}
check(JSON.stringify(await admin.must('/connectors')).includes('commande-invisible'), 'un administrateur ne voit pas la configuration des connecteurs')
await contributor.must('/settings/locale', { method: 'PUT', body: { locale: 'ar' } })
check((await contributor.must('/state')).locale === 'ar' && (await manager.must('/state')).locale !== 'ar' && (await anyone.send('/session')).data.locale !== 'ar', 'la langue d’un membre change celle des autres')
await contributor.must('/settings/locale', { method: 'PUT', body: { locale: 'fr' } })
ok('routines communes, sources, clés et langue : chacun dans ses limites')

// ───────────── Journal nominatif ─────────────

const pending = list(await manager.must('/approvals?status=pending'))
check(pending.length >= 2, 'aucun contenu à valider', pending.length)
await manager.must(`/approvals/${pending[0].id}/decide`, { method: 'POST', body: { action: 'approve' } })
await both.must(`/approvals/${pending[1].id}/decide`, { method: 'POST', body: { action: 'reject', note: 'Non' } })
const decided = list(await owner.must('/approvals', { on: A.id }))
check(decided.find(item => item.id === pending[0].id).decidedBy === `user:${manager.id}` && decided.find(item => item.id === pending[1].id).decidedBy === `user:${both.id}`, 'on ne sait pas qui a décidé', decided.map(item => item.decidedBy))
await contributor.must('/decisions', { method: 'POST', body: { title: 'Pendant l’équipe', decision: 'Oui' } })
const journal = await owner.must('/journal', { on: A.id })
check(journal.decisions.find(item => item.title === 'Pendant l’équipe').madeBy === `user:${contributor.id}` && journal.decisions.find(item => item.title === 'Avant l’équipe').madeBy === 'user', 'décisions sans auteur', journal.decisions)
const events = (await owner.must('/activity', { on: A.id })).events
check(events.some(event => event.type === 'approval.approved' && event.actor === `user:${manager.id}`), 'journal d’activité sans auteur', events.slice(0, 5))
check(ownerState.team.people.length === 1 && (await owner.must('/state')).team.people.length === 6, 'noms de l’équipe absents')
const chat = await contributor.must('/chat', { method: 'POST', body: { text: 'Bonjour, où en est-on ?' } })
const conversation = await manager.must(`/conversations/${chat.conversationId ?? chat.conversation?.id ?? chat.id}`)
check(conversation.messages.find(message => message.role === 'user').meta.by === `user:${contributor.id}`, 'message sans auteur', conversation.messages[0])
ok('journal : qui a validé, refusé, décidé et demandé')

// ───────────── Assistants personnels (MCP) ─────────────

const token = async person => `Bearer ${(await person.must('/access')).mcpToken}`
const [viewerToken, contributorToken] = [await token(viewer), await token(contributor)]
check(new Set([ownerToken, viewerToken, contributorToken]).size === 3 && await token(owner) === ownerToken, 'jetons MCP partagés')
const seen = await mcp(contributorToken, 'list_businesses')
check(seen.status === 200 && seen.text.includes(codeA) && !seen.text.includes(codeB), 'l’assistant d’un membre voit d’autres business', seen.text)
check(/"isError":true/.test((await mcp(contributorToken, 'get_business_brief', { business: codeB })).text), 'l’assistant d’un membre lit un autre business')
check(!/"name":"(create_task|submit_for_approval|save_entity|record_decision)/.test((await mcp(viewerToken, 'tools/list')).text) && (await mcp(viewerToken, 'tools/list')).text.includes('search_memory'), 'l’assistant d’un lecteur peut écrire')
check(/"isError":true|error/.test((await mcp(viewerToken, 'create_task', { business: codeA, title: 'Interdit' })).text), 'l’assistant d’un lecteur a écrit')
await mcp(contributorToken, 'create_task', { business: codeA, title: 'Par l’assistant de Théo' })
check((await owner.must('/activity', { on: A.id })).events.some(event => event.actor === `mcp:${contributor.id}`), 'action de l’assistant sans auteur')
await contributor.must('/access/mcp-token', { method: 'POST' })
check((await mcp(contributorToken, 'list_businesses')).status === 401 && (await mcp(viewerToken, 'list_businesses')).status === 200, 'renouveler un jeton touche les autres')
ok('assistants : un jeton par personne, avec ses business et son rôle')

// ───────────── Flux en direct ─────────────

const controller = new AbortController()
const stream = await rawFetch(`${BASE}/events`, { headers: { cookie: contributor.cookie }, signal: controller.signal })
let received = ''
let closed = false
void (async () => {
  try {
    for await (const chunk of stream.body) received += Buffer.from(chunk).toString()
  }
  catch { /* fermé par le test */ }
  closed = true
})()
await wait(300)
await owner.must('/tasks', { method: 'POST', body: { title: 'Secret du client B' }, on: B.id })
await owner.must('/tasks', { method: 'POST', body: { title: 'Visible du client A' }, on: A.id })
await owner.must('/team/address', { method: 'PUT', body: { address: '' } })
await wait(500)
check(received.includes('Visible du client A') && !received.includes('Secret du client B') && !received.includes(B.id), 'le flux en direct montre un autre business', received.slice(0, 600))
check(!received.includes(ownerState.me.id) || !/"type":"team\.[^}]*"actor":"user/.test(received), 'le flux détaille la gestion de l’équipe')
ok('flux en direct : seulement ses business')

// ───────────── Gestion des accès ─────────────

check((await admin.send(`/team/members/${ownerState.me.id}`, { method: 'PATCH', body: { name: 'Pirate', email: 'p@example.com', role: 'viewer', businesses: null } })).status === 400, 'un administrateur modifie le propriétaire')
check((await admin.send(`/team/members/${ownerState.me.id}`, { method: 'DELETE' })).status === 400 && (await admin.send(`/team/members/${ownerState.me.id}/invite`, { method: 'POST' })).status === 400, 'un administrateur prend la place du propriétaire')
check((await admin.send(`/team/members/${admin.id}`, { method: 'DELETE' })).status === 400, 'un administrateur peut se retirer lui-même')
check((await admin.send('/team', { method: 'DELETE' })).status === 403, 'un administrateur désactive l’équipe')
await admin.must(`/team/members/${both.id}`, { method: 'PATCH', body: { name: 'Zoé Limitée', email: both.email, role: 'viewer', businesses: [B.id] } })
check((await both.send('/tasks', { on: A.id })).status === 404 && (await both.send('/tasks', { on: B.id })).status === 200 && (await both.send('/tasks', { method: 'POST', body: { title: 'Non' }, on: B.id })).status === 403, 'un changement de rôle attend la prochaine connexion')
check((await manager.send('/me/password', { method: 'POST', body: { current: 'faux mot de passe', password: 'une autre phrase de passe' } })).status === 400 && (await manager.send('/state')).status === 200, 'mot de passe changé sans l’ancien')
const second = await signIn(manager.email, `${PASSWORD} manager`)
const changed = await manager.send('/me/password', { method: 'POST', body: { current: `${PASSWORD} manager`, password: 'une autre phrase de passe' } })
check(changed.status === 200 && (await browser(second.cookie).send('/state')).status === 401 && (await browser(changed.cookie).send('/state')).status === 200, 'changer de mot de passe ne ferme pas les autres navigateurs')
const reset = await admin.must(`/team/members/${manager.id}/invite`, { method: 'POST' })
const back = await anyone.send('/session', { method: 'POST', body: { invite: reset.code, password: 'troisième phrase de passe' } })
check(back.status === 200 && (await browser(changed.cookie).send('/state')).status === 401 && (await signIn(manager.email, 'une autre phrase de passe')).status === 401, 'nouveau lien : l’ancien accès fonctionne encore')
await admin.must(`/team/members/${contributor.id}`, { method: 'DELETE' })
await owner.must('/tasks', { method: 'POST', body: { title: 'Après le départ' }, on: A.id })
await wait(400)
check((await contributor.send('/state')).status === 401 && (await signIn(contributor.email, `${PASSWORD} contributor`)).status === 401 && closed && !received.includes('Après le départ'), 'une personne retirée garde un accès', { closed })
controller.abort()
check((await owner.must('/state')).team.people.some(person => person.id === contributor.id && person.name === contributor.name), 'le nom d’une personne retirée disparaît du journal')
const attempts = []
for (let i = 0; i < 6; i++) attempts.push((await signIn(viewer.email, 'mauvais mot de passe')).status)
check(attempts.slice(0, 5).every(status => status === 401) && attempts[5] === 429 && (await signIn(viewer.email, `${PASSWORD} viewer`)).status === 429, 'essais illimités', attempts)
check((await viewer.send('/state')).status === 200, 'des essais ratés déconnectent la vraie personne')
ok('accès : rôle appliqué aussitôt, départ immédiat, essais limités')

// ───────────── Adresse de l'équipe ─────────────

/** Requête brute : fetch ne laisse pas choisir l'hôte. */
const remote = (host, requestPath, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(origin)
  const request = http.request({ hostname, port, path: requestPath, method, headers: { host, ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, (response) => {
    let text = ''
    response.on('data', (chunk) => { text += chunk })
    response.on('end', () => resolve({ status: response.statusCode, text, cookie: response.headers['set-cookie']?.[0] ?? '' }))
  })
  request.on('error', reject)
  request.end(body ? JSON.stringify(body) : undefined)
})
const HOST = 'operia.agence.test'
check((await remote(HOST, '/api/session')).status === 403, 'adresse inconnue acceptée')
for (const address of ['http://operia.agence.test', 'https://', 'https://a.test/chemin', 'https://moi:secret@a.test']) check((await owner.send('/team/address', { method: 'PUT', body: { address } })).status === 400, `adresse acceptée : ${address}`)
check((await owner.must('/team/address', { method: 'PUT', body: { address: ` ${HOST} ` } })).address === `https://${HOST}`, 'adresse mal enregistrée')
const secure = { origin: `https://${HOST}` }
check((await remote(HOST, '/api/session')).status === 200 && (await remote(HOST, '/api/state')).status === 401, 'adresse de l’équipe : connexion impossible, ou données ouvertes')
check((await remote(HOST, '/api/session', { method: 'POST', headers: secure, body: { code: createLaunchCode(readKey(home)) } })).status === 401, 'lien d’ouverture accepté à distance')
const login = await remote(HOST, '/api/session', { method: 'POST', headers: secure, body: { email: manager.email, password: 'troisième phrase de passe' } })
check(login.status === 200 && /; Secure/i.test(login.cookie) && /HttpOnly/i.test(login.cookie) && /SameSite=Strict/i.test(login.cookie), 'cookie mal protégé à distance', [login.status, login.cookie.replace(/=[^;]*/, '=…')])
const remoteCookie = login.cookie.split(';')[0]
check((await remote(HOST, '/api/state', { headers: { ...secure, cookie: remoteCookie } })).status === 200, 'session refusée à l’adresse de l’équipe')
for (const from of [`http://${HOST}`, 'https://ailleurs.test', 'null']) check((await remote(HOST, '/api/state', { headers: { origin: from, cookie: remoteCookie } })).status === 403, `page ${from} acceptée`)
check((await remote('autre.test', '/api/state', { headers: { cookie: remoteCookie } })).status === 403, 'autre adresse acceptée')
ok('adresse : HTTPS seulement, avec un compte')

// ───────────── Retour au solo ─────────────

const ended = await launched.send('/team', { method: 'DELETE' })
check(ended.status === 200 && ended.cookie, 'retour au solo refusé', ended.data)
const again = browser(ended.cookie)
const final = await again.must('/state')
check(final.me.id === '' && !final.team.active && final.team.people.some(person => person.name === manager.name), 'solo : droits ou noms perdus', [final.me, final.team])
for (const person of [owner, admin, viewer]) check((await person.send('/state')).status === 401, 'un compte reste ouvert après le retour au solo')
check((await signIn('chef@example.com', PASSWORD)).status === 401 && (await mcp(viewerToken, 'list_businesses')).status === 401 && (await mcp(ownerToken, 'list_businesses')).status === 200, 'un accès de l’équipe fonctionne encore')
check((await remote(HOST, '/api/session')).status === 403, 'l’adresse de l’équipe répond encore en solo')
check(!fs.readFileSync(path.join(home, 'data', 'team.json'), 'utf8').includes('example.com'), 'emails gardés après le retour au solo')
check((await browser(await openSession()).must('/state')).me.owner, 'le lien d’ouverture ne fonctionne plus')
// Rien ne reste pour la suite suivante, routine commune et connecteurs d'essai compris.
await again.must(`/routines/${shared.id}`, { method: 'DELETE', on: A.id })
for (const item of (await again.must('/connectors')).filter(item => ['outil-interne', 'service-interne'].includes(item.slug))) await again.must(`/connectors/${item.slug}`, { method: 'DELETE' })
await again.must('/providers/custom', { method: 'PATCH', body: { baseUrl: '', apiKey: '', enabled: false } })
for (const { id } of [A, B]) await again.must(`/business?confirm=${encodeURIComponent(id === A.id ? codeA : codeB)}`, { method: 'DELETE', on: id })
ok('retour au solo : plus aucun compte, historique intact')
