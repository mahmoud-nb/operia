// Relecture par le client : le lien n'ouvre que ses contenus, sans compte ; une réponse est
// enregistrée sur le texte réellement lu et ne valide rien ; l'adresse des clients ne donne
// accès ni à l'interface, ni à l'API, ni à MCP ; un lien retiré ou expiré ne répond plus.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { BASE, mcpHeaders, openSession, origin, rawFetch } from './session.mjs'

const home = process.env.OPERIA_TEST_HOME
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

const cookie = await openSession()
let business = ''
async function send(method, url, body, on = business) {
  const response = await rawFetch(`${BASE}${url}`, { method, headers: { cookie, ...(on ? { 'x-business': on } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: response.status, data: await response.json().catch(() => null) }
}
async function api(method, url, body, on) {
  const { status, data } = await send(method, url, body, on)
  check(status < 300, `${method} ${url} refusé`, [status, data?.message])
  return data
}
/** Ce que fait le navigateur du client, à l'adresse voulue. fetch ne laisse pas choisir l'en-tête Host. */
const page = (host, body, { method = body ? 'POST' : 'GET', url = '/review', headers = {} } = {}) => new Promise((resolve, reject) => {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)
  // Chemin envoyé tel quel : une adresse passée en texte serait simplifiée (« /a/../b » → « /b »).
  const { hostname, port } = new URL(origin)
  const request = http.request({ hostname, port, path: url, method, headers: { host, ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}), ...headers } }, (response) => {
    let received = ''
    response.on('data', (chunk) => { received += chunk })
    response.on('end', () => {
      let data = received
      try {
        data = JSON.parse(received)
      }
      catch { /* page HTML */ }
      resolve({ status: response.statusCode, data, headers: response.headers })
    })
  })
  request.on('error', reject)
  request.end(text || undefined)
})

const HOST = 'relecture.agence.test'
const LOCAL = new URL(origin).host
const client = { origin: `https://${HOST}`, 'accept-language': 'fr-FR,fr;q=0.9' }
const open = (code, host = HOST) => page(host, { code }, { headers: host === HOST ? client : {} })
const answer = (code, item, value, comment = '', host = HOST) => page(host, { code, item: item.id, digest: item.digest, answer: value, comment }, { headers: host === HOST ? client : {} })

// ───────────── Un business, des contenus préparés par un agent et par un assistant ─────────────

const made = await api('POST', '/businesses', { name: `Savonnerie ${Date.now()}`, activity: 'Savonnerie artisanale : savons faits main, vendus en ligne et par des boutiques.', template: 'ecommerce', language: 'fr' })
business = made.id
const other = await api('POST', '/businesses', { name: `Autre ${Date.now()}`, activity: 'Vélos', template: 'ecommerce', language: 'en' })
await api('POST', '/onboarding/activate', await api('POST', '/onboarding/propose'))
const submit = async (title, type = 'publication', code = made.code, content = `Texte de ${title}`) => {
  const response = await rawFetch(`${origin}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...mcpHeaders() },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'submit_for_approval', arguments: { business: code, type, title, content, summary: 'Note interne à ne pas montrer', channel: 'LinkedIn' } } }),
  })
  return (await response.text()).match(/reference (\w+)/)?.[1]
}
const approvals = async (status = 'pending', on = business) => (await api('GET', `/approvals?status=${status}`, undefined, on)).items
const HOSTILE = 'Offre <script>alert(1)</script>\n\n<img src=x onerror=alert(1)> **gras** & "guillemets"'
const [one, two, decision, foreign] = [await submit('Annonce'), await submit('Piège', 'publication', made.code, HOSTILE), await submit('Choix interne', 'decision'), await submit('Ailleurs', 'publication', other.code)]
check(one && two && decision && foreign, 'contenus de test absents')
const mission = await api('POST', '/workflows/content-week/start', { params: {} })
await api('POST', `/missions/${mission.id}/approve`)
await until('mission', async () => ['done', 'failed'].includes((await api('GET', `/missions/${mission.id}`)).status))
const post = (await approvals()).find(item => item.missionId === mission.id && item.type === 'publication')
check(post?.revisable && post.reviewable, 'publication d’un agent absente ou impossible à envoyer', post)
check((await approvals()).find(item => item.id === decision).reviewable === false, 'une décision interne peut être envoyée à un client')

// ───────────── Création ─────────────

// Aucun nom donné jusqu'ici : celui de l'agence est proposé.
await api('PUT', '/report-brand', { name: 'Agence Horizon' })
check((await api('GET', '/reviews')).sender === 'Agence Horizon', 'le nom de l’agence n’est pas proposé comme expéditeur')
await api('PUT', '/report-brand', {})

const create = (body, on) => send('POST', '/reviews', { recipient: 'Nadia Cliente', sender: 'Agence Exemple', message: 'Merci de relire <b>vite</b>.', days: 14, approvals: [one], ...body }, on)
for (const [label, body, on] of [
  ['sans destinataire', { recipient: '  ' }], ['sans contenu', { approvals: [] }], ['contenu inconnu', { approvals: [one, 'nimporte'] }],
  ['décision interne', { approvals: [one, decision] }], ['contenu d’un autre business', { approvals: [one, foreign] }], ['depuis un autre business', {}, other.id],
]) check((await create(body, on)).status === 400, `lien créé : ${label}`)
check((await api('GET', '/reviews')).links.length === 0, 'un refus a laissé un lien')
const link = await create({ approvals: [one, two, post.id] })
check(link.status === 200 && /^[\w-]{43}$/.test(link.data.code) && link.data.address === '' && link.data.text.includes('{url}') && link.data.text.includes('Nadia Cliente'), 'lien mal formé', { ...link.data, code: '…' })
const { code, id } = link.data
const listed = await api('GET', '/reviews')
check(listed.links[0].state === 'active' && listed.links[0].items.length === 3 && listed.links[0].seenAt === null && listed.sender === 'Agence Exemple', 'lien mal affiché', listed)
check(!JSON.stringify(listed).includes(code) && !JSON.stringify(await api('GET', '/journal')).includes(code), 'le code du lien apparaît dans l’interface ou le journal')
check((await api('POST', `/reviews/${id}/invite`)).code === code, 'lien impossible à recopier')
const sqlite = path.join(home, 'data', 'operia.db')
if (fs.existsSync(sqlite)) check(!fs.readFileSync(sqlite).includes(code) && !(fs.existsSync(`${sqlite}-wal`) && fs.readFileSync(`${sqlite}-wal`).includes(code)), 'le code est lisible dans la base')
ok('création : contenus du business seulement, code jamais lisible')

// ───────────── Adresse des clients ─────────────

check((await page(HOST)).data === 'Host not allowed.' && (await open(code)).status === 403, 'la page répond à une adresse inconnue')
for (const address of ['http://relecture.agence.test', 'https://', 'https://a.test/chemin', 'https://moi:secret@a.test']) check((await send('PUT', '/review-address', { address })).status === 400, `adresse acceptée : ${address}`)
check((await api('PUT', '/review-address', { address: ` ${HOST} ` })).address === `https://${HOST}`, 'adresse mal enregistrée')
check((await api('POST', `/reviews/${id}/invite`)).address === `https://${HOST}`, 'adresse absente du lien')
for (const url of ['/', '/approvals', '/api/session', '/api/state', '/api/reviews', '/api/approvals', '/mcp', '/reviewer', '/review/', '/review/x', '/Review', '//review', '/api/../review']) {
  for (const method of ['GET', 'POST']) {
    const { status, data } = await page(HOST, method === 'POST' ? {} : undefined, { method, url, headers: { cookie, ...mcpHeaders(), ...client } })
    check(status === 404 && data === 'Not Found', `l’adresse des clients ouvre ${method} ${url}`, [status, String(data?.message ?? data).slice(0, 80)])
  }
}
const shell = await page(HOST, undefined, { headers: { 'sec-fetch-site': 'cross-site' } })
const csp = shell.headers['content-security-policy'] ?? ''
check(shell.status === 200 && shell.headers['content-type'].startsWith('text/html') && !shell.headers['set-cookie'], 'page du client absente', shell.status)
check(csp.includes("default-src 'none'") && csp.includes("frame-ancestors 'none'") && !csp.includes('unsafe') && shell.headers['referrer-policy'] === 'no-referrer' && shell.headers['cache-control'] === 'no-store' && /noindex/.test(shell.headers['x-robots-tag']), 'page du client mal protégée', shell.headers)
const nonce = csp.match(/script-src 'nonce-([^']+)'/)[1]
check(shell.data.includes(`<script nonce="${nonce}">`) && !(await page(HOST)).headers['content-security-policy'].includes(nonce), 'le jeton des scripts ne change pas')
check(!/Operia|agence|savonnerie/i.test(shell.data.replace(/"local":"[^"]*"/g, '')), 'la page vide révèle Operia ou un nom')
for (const [label, headers] of [['autre origine', { origin: 'https://ailleurs.test' }], ['sans chiffrement', { origin: `http://${HOST}` }], ['autre site', { 'sec-fetch-site': 'cross-site' }]]) {
  const { status, data } = await page(HOST, { code }, { headers })
  check(status === 403, `demande acceptée : ${label}`, [status, data])
}
ok('adresse des clients : la page de relecture, et rien d’autre')

// ───────────── Codes ─────────────

const wrong = `${code.slice(0, -1)}${code.endsWith('A') ? 'B' : 'A'}`
for (const value of [undefined, '', 'court', wrong, `${code} `, { $ne: '' }, [code, code], 'x'.repeat(43)]) {
  const result = await open(value)
  check(result.status === 404 && /plus valable/.test(result.data.error) && Object.keys(result.data).length === 1, 'faux code accepté, ou réponse trop bavarde', [value, result])
}
check(/no longer works/.test((await page(HOST, { code: wrong }, { headers: { ...client, 'accept-language': 'de, en;q=0.5' } })).data.error), 'langue du navigateur ignorée')
for (const body of ['', 'pas du json', '[]', 'null', '"texte"']) check([404, 413].includes((await page(HOST, body || undefined, { method: 'POST', headers: client })).status), `corps mal formé accepté : ${body}`)
check((await page(HOST, { code, x: 'x'.repeat(20_000) }, { headers: client })).status === 413, 'corps trop long accepté')
check((await page(HOST, undefined, { method: 'POST', headers: { ...client, 'transfer-encoding': 'chunked' } })).status === 413, 'corps sans taille annoncée accepté')
for (const method of ['PUT', 'DELETE', 'PATCH']) check((await page(HOST, { code }, { method, headers: client })).status === 405, `${method} accepté`)
check((await api('GET', '/reviews')).links[0].seenAt === null, 'un essai raté compte comme une ouverture')
ok('codes : inconnu, tronqué ou mal formé, toujours la même réponse')

// ───────────── Ce que voit le client ─────────────

const preview = await open(code, LOCAL)
check(preview.status === 200 && (await api('GET', '/reviews')).links[0].seenAt === null, 'un aperçu sur cet ordinateur compte comme une ouverture par le client')
let view = (await open(code)).data
check(view.lang === 'fr' && view.dir === 'ltr' && view.recipient === 'Nadia Cliente' && view.sender === 'Agence Exemple' && view.items.length === 3 && view.items.every(item => item.state === 'todo' && item.open), 'page du client incorrecte', view)
check((await api('GET', '/reviews')).links[0].seenAt, 'ouverture par le client non notée')
check(view.items.find(item => item.title === 'Piège').content === HOSTILE, 'le texte montré n’est pas le texte exact')
const seen = JSON.stringify(view)
for (const hidden of ['Note interne', 'Choix interne', 'Ailleurs', made.code, business, one, two, post.id, post.agentSlug, 'checks', 'hash']) check(!seen.includes(hidden), `le client voit une information interne : ${hidden}`)
const itemOf = title => view.items.find(item => item.title === title)
const reviewOf = async (approval, status = 'pending') => (await approvals(status)).find(item => item.id === approval)
check((await reviewOf(one)).reviews[0]?.seen === true && (await reviewOf(one)).reviews[0].answer === '', 'état « chez le client » absent', (await reviewOf(one)).reviews)
const steps = JSON.stringify((await api('GET', '/guide')).next)
check(![one, two, post.id].some(item => steps.includes(item)), 'le guide demande de valider un contenu parti chez le client', steps)
ok('page : textes exacts, rien d’interne')

// ───────────── Réponses ─────────────

for (const [label, body] of [['réponse inconnue', { answer: 'publier' }], ['correction sans commentaire', { answer: 'changes', comment: '  ' }], ['contenu hors du lien', { answer: 'approved', item: 'nimporte' }]]) {
  const item = itemOf('Annonce')
  check((await page(HOST, { code, item: item.id, digest: item.digest, comment: '', ...body }, { headers: client })).status === 400, `accepté : ${label}`)
}
check((await page(HOST, { code, item: itemOf('Annonce').id, answer: 'approved', digest: 'faux' }, { headers: client })).status === 409, 'réponse acceptée sans avoir lu le texte')
check((await answer(wrong, itemOf('Annonce'), 'approved')).status === 404, 'réponse acceptée avec un faux code')
check((await reviewOf(one)).reviews[0].answer === '', 'une réponse refusée est enregistrée')
const accepted = await answer(code, itemOf('Annonce'), 'approved')
check(accepted.status === 200 && accepted.data.items.find(item => item.title === 'Annonce').state === 'approved', 'accord refusé', accepted)
await answer(code, itemOf('Annonce'), 'approved')
const kept = await reviewOf(one)
check(kept?.status === 'pending' && kept.decidedAt === null && kept.reviews[0].answer === 'approved' && kept.reviews[0].content === 'Texte de Annonce' && !kept.reviews[0].local && !kept.reviews[0].changed, 'l’accord du client a décidé à la place de l’équipe, ou n’est pas gardé', kept)
const log = (await api('GET', '/journal')).events ?? await api('GET', '/activity')
const events = JSON.stringify(log)
check(events.includes('client:Nadia Cliente'), 'réponse du client absente du journal', events.slice(0, 300))
check((await answer(code, itemOf('Piège'), 'changes', 'Trop <b>long</b>', LOCAL)).status === 200, 'réponse saisie sur cet ordinateur refusée')
check((await reviewOf(two)).reviews[0].local === true && (await reviewOf(two)).reviews[0].comment === 'Trop <b>long</b>', 'réponse saisie sur cet ordinateur non signalée')
check((await answer(code, itemOf('Piège'), 'approved')).data.items.find(item => item.title === 'Piège').state === 'approved' && (await reviewOf(two)).reviews[0].local === false, 'le client ne peut pas changer d’avis')
const inbox = (await api('GET', '/inbox')).items.find(item => item.id === one)
check(inbox.reviews[0].answer === 'approved' && JSON.stringify((await api('GET', '/guide')).next).includes('/approvals?open='), 'réponse absente du panneau ou du guide', inbox)
ok('réponses : enregistrées sur le texte lu, la décision reste à l’équipe')

// ───────────── Correction, nouvelle version, décision ─────────────

const title = post.title
check((await answer(code, view.items.find(item => item.content === post.payload.content), 'changes', 'Ajoutez le prix.')).status === 200, 'demande de correction refusée')
await api('POST', `/approvals/${post.id}/revise`, { note: 'Ajoutez le prix.' })
const next = await until('nouvelle version', async () => (await approvals()).find(item => item.payload.revisionOf === post.id))
view = (await open(code)).data
check(view.items.length === 3 && view.items.some(item => item.state === 'progress' && !item.open) && !JSON.stringify(view).includes(JSON.stringify(next.payload.content).slice(1, -1)), 'le client voit une version que l’équipe n’a pas envoyée', view.items.map(item => [item.title, item.state]))
check(next.reviews.length === 0, 'nouvelle version envoyée sans accord')
check((await send('POST', `/reviews/${id}/items`, { approvals: [foreign] })).status === 400, 'contenu d’un autre business ajouté au lien')
await api('POST', `/reviews/${id}/items`, { approvals: [next.id] })
await api('POST', `/reviews/${id}/items`, { approvals: [next.id] })
view = (await open(code)).data
const fresh = view.items.find(item => item.version === 2)
check(view.items.length === 3 && fresh?.state === 'todo' && fresh.asked === 'Ajoutez le prix.' && fresh.content === next.payload.content, 'nouvelle version mal présentée', [title, view.items.map(item => [item.title, item.version, item.state])])
await answer(code, fresh, 'approved')
// Le responsable retouche le texte en validant : l'écart avec ce que le client a accepté reste visible.
await api('POST', `/approvals/${next.id}/decide`, { action: 'approve', payload: { content: `${next.payload.content}\n\nAjout.` } })
const decided = await reviewOf(next.id, 'todo')
check(decided.reviews[0].changed && decided.reviews[0].content === next.payload.content, 'retouche après l’accord du client non signalée', decided.reviews)
view = (await open(code)).data
const closed = view.items.find(item => item.version === 2)
check(closed.state === 'approved' && !closed.open && closed.content === next.payload.content, 'le client ne voit plus ce qu’il a accepté', closed)
check((await answer(code, closed, 'changes', 'Trop tard')).status === 409, 'réponse acceptée après la décision')
ok('nouvelle version : envoyée par l’équipe seulement, retouche signalée')

// ───────────── Texte retouché avant la décision ─────────────

check((await send('PATCH', `/approvals/${one}`, { content: '  ' })).status === 400 && (await send('PATCH', `/approvals/${next.id}`, { content: 'Trop tard' })).status === 400, 'texte vide, ou d’un contenu déjà validé, enregistré')
await api('PATCH', `/approvals/${one}`, { content: 'Texte de Annonce, revu' })
check((await reviewOf(one)).reviews[0].changed && (await api('POST', `/reviews/${id}/invite`)).text.includes('Un contenu attend'), 'texte retouché : le client n’a pas à le relire')
view = (await open(code)).data
check(itemOf('Annonce').state === 'todo' && itemOf('Annonce').changed && itemOf('Annonce').content === 'Texte de Annonce, revu', 'le client ne voit pas le texte retouché', itemOf('Annonce'))
await answer(code, itemOf('Annonce'), 'approved')
check((await api('POST', `/reviews/${id}/invite`)).text.includes('que vous avez relus'), 'message : rien n’est plus à relire')
ok('texte retouché : le client le relit par le même lien')

check((await send('PUT', '/team/address', { address: HOST })).status === 400, 'même adresse acceptée pour l’équipe et pour les clients')

// ───────────── Fin de vie d'un lien ─────────────

if (fs.existsSync(sqlite)) {
  const { DatabaseSync } = await import('node:sqlite')
  const old = (await create({ approvals: [one] })).data
  const base = new DatabaseSync(sqlite)
  base.exec('PRAGMA busy_timeout = 5000')
  base.prepare('UPDATE "ReviewLink" SET "expiresAt" = ? WHERE "id" = ?').run(new Date(Date.now() - 1000).toISOString(), old.id)
  base.close()
  check((await open(old.code)).status === 404 && (await send('POST', `/reviews/${old.id}/invite`)).status === 400 && (await send('POST', `/reviews/${old.id}/items`, { approvals: [two] })).status === 400, 'un lien expiré fonctionne encore')
  check((await api('GET', '/reviews')).links.find(item => item.id === old.id).state === 'expired', 'expiration non affichée')
}
await api('DELETE', `/reviews/${id}`)
check((await open(code)).status === 404 && (await answer(code, itemOf('Annonce'), 'changes', 'Encore')).status === 404, 'un lien retiré fonctionne encore')
check((await reviewOf(one)).reviews[0].answer === 'approved', 'retirer un lien efface la réponse du client')
await api('PUT', '/review-address', { address: '' })
check((await page(HOST)).status === 403, 'l’adresse retirée répond encore')
const last = (await create({ approvals: [one] })).data
await api('DELETE', `/business?confirm=${encodeURIComponent(made.code)}`)
check((await open(last.code, LOCAL)).status === 404, 'le lien survit au business')
await api('DELETE', `/business?confirm=${encodeURIComponent(other.code)}`, undefined, other.id)
ok('fin : lien retiré, expiré ou business supprimé, plus rien ne répond')
