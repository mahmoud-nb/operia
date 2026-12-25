// Accès local : sans session ni jeton rien ne répond ; un lien d'ouverture sert une fois ;
// un assistant (jeton MCP) prépare sans pouvoir valider ; les autres sites et adresses sont refusés.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { promisify } from 'node:util'
import { LAUNCH_TTL, accessFile, createLaunchCode, readKey } from '../bin/access.mjs'
import { BASE, mcpHeaders, openSession, origin, rawFetch } from './session.mjs'

const home = process.env.OPERIA_TEST_HOME
const key = readKey(home)
const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
function check(condition, message, value) {
  if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value).slice(0, 700)}` : ''}`)
}
const json = { 'content-type': 'application/json' }
const status = async (url, options) => (await rawFetch(url, options)).status
const tryCode = code => rawFetch(`${BASE}/session`, { method: 'POST', headers: json, body: JSON.stringify({ code }) })
/** Requête brute : fetch ne laisse choisir ni l'hôte, ni un chemin non normalisé. */
const raw = (requestPath, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(origin)
  const request = http.request({ hostname, port, path: requestPath, method, headers }, (response) => {
    let body = ''
    response.on('data', (chunk) => { body += chunk })
    response.on('end', () => resolve({ status: response.statusCode, body }))
  })
  request.on('error', reject)
  request.end()
})

// ── Sans rien ──
for (const [method, url] of [['GET', '/state'], ['GET', '/events'], ['GET', '/access'], ['GET', '/database'], ['POST', '/approvals/x/decide'], ['POST', '/connectors'], ['GET', '/reports/x/view'], ['GET', '/route-inconnue']]) {
  const response = await rawFetch(`${BASE}${url}`, { method, ...(method === 'POST' ? { headers: json, body: '{}' } : {}) })
  check(response.status === 401, `${method} ${url} devrait être refusé sans session`, response.status)
}
for (const requestPath of ['/%61pi/state', '//api/state', '/api//state', '/./api/state', '/x/../api/state', '/API/state', '/api%2Fstate', '/api/state?x=/api/session', '/api/session/../state', '/api/session%2F..%2Fstate', '/api/session/state']) {
  const { status: code, body } = await raw(requestPath)
  check(!body.includes('"businesses"'), `contournement par l'adresse ${requestPath}`, [code, body.slice(0, 200)])
}
const visitor = await (await rawFetch(`${BASE}/session`)).json()
check(visitor.signedIn === false && Object.keys(visitor).sort().join() === 'command,local,locale,signedIn,team,workspace', 'la route publique en dit trop', visitor)
check(await status(`${BASE}/state`, { headers: { cookie: `operia_${visitor.workspace}=nimporte` } }) === 401, 'un faux cookie est accepté')
ok('sans session : tout est refusé')

// ── Lien d'ouverture ──
const code = createLaunchCode(key)
const opened = await tryCode(code)
const setCookie = opened.headers.getSetCookie()[0] ?? ''
check(opened.ok && /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie), 'lien valable refusé, ou cookie mal protégé', [opened.status, setCookie])
const cookie = setCookie.split(';')[0]
check(await status(`${BASE}/state`, { headers: { cookie } }) === 200, 'navigateur reconnu mais refusé')
check((await tryCode(code)).status === 401, 'un lien déjà utilisé fonctionne encore')
const [at, nonce, signature] = createLaunchCode(key).split('.')
for (const [label, bad] of [
  ['périmé', createLaunchCode(key, Date.now() - LAUNCH_TTL - 1000)],
  ['du futur', createLaunchCode(key, Date.now() + 3_600_000)],
  ['prolongé', `${(Number.parseInt(at, 36) + 60_000).toString(36)}.${nonce}.${signature}`],
  ['d’une autre installation', createLaunchCode(Buffer.alloc(32, 1))],
  ['vide', ''], ['absent', undefined], ['mal formé', 'a.b'], ['objet', { a: 1 }],
]) check((await tryCode(bad)).status === 401, `lien ${label} accepté`)
ok('lien d’ouverture : une fois, cinq minutes, ce workspace seulement')

// ── Assistant externe ──
const call = (headers, name = 'list_businesses', args = {}) => rawFetch(`${origin}/mcp`, {
  method: 'POST',
  headers: { ...json, accept: 'application/json, text/event-stream', ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name === 'tools/list' ? 'tools/list' : 'tools/call', params: name === 'tools/list' ? {} : { name, arguments: args } }),
})
check((await call({})).status === 401, 'MCP répond sans jeton')
check((await call({ authorization: 'Bearer operia_faux' })).status === 401, 'MCP accepte un faux jeton')
check((await call({ cookie })).status === 401, 'MCP demande le jeton, pas la session du navigateur')
check((await call(mcpHeaders())).status === 200, 'MCP refuse le bon jeton')
const tools = await (await call(mcpHeaders(), 'tools/list')).text()
check(tools.includes('submit_for_approval') && !/"name":"[^"]*(approve|decide|release|connector|setting)/i.test(tools), 'un outil MCP permet de valider ou de régler', tools.slice(0, 600))
for (const [method, url] of [['GET', '/state'], ['GET', '/access'], ['POST', '/approvals/x/decide'], ['POST', '/connectors']])
  check(await status(`${BASE}${url}`, { method, headers: { ...json, ...mcpHeaders() }, ...(method === 'POST' ? { body: '{}' } : {}) }) === 401, `le jeton MCP ouvre ${method} ${url}`)
ok('jeton MCP : prépare, ne valide pas')

// ── Autres sites et autres adresses ──
const { host, port } = new URL(origin)
check((await raw('/api/state', { cookie, host: 'exemple.fr' })).status === 403, 'hôte inconnu accepté')
check((await raw('/api/state', { cookie, host, origin: 'https://exemple.fr' })).status === 403, 'page d’un autre site acceptée')
check((await raw('/api/state', { cookie, host, origin: `http://127.0.0.1:${Number(port) + 1}` })).status === 403, 'page d’un autre serveur local acceptée')
check((await raw('/api/state', { cookie, host, 'sec-fetch-site': 'same-site' })).status === 403, 'appel depuis un autre serveur local accepté')
check((await raw('/api/state', { cookie, host, origin, 'sec-fetch-site': 'same-origin' })).status === 200, 'l’interface elle-même est refusée')
ok('autres sites et adresses refusés')

// ── Déconnexion et nouveau jeton ──
const other = await openSession()
const owner = (method, url, headers = { cookie }) => rawFetch(`${BASE}${url}`, { method, headers: { ...json, ...headers }, ...(method === 'POST' ? { body: '{}' } : {}) }).then(r => r.json())
check((await owner('GET', '/access')).browsers >= 2, 'navigateurs mal comptés')
check((await owner('POST', '/access/close-others')).browsers === 1, 'les autres navigateurs restent connectés')
check(await status(`${BASE}/state`, { headers: { cookie: other } }) === 401 && await status(`${BASE}/state`, { headers: { cookie } }) === 200, 'déconnexion mal appliquée')
const before = mcpHeaders()
const { mcpToken } = await owner('POST', '/access/mcp-token')
check((await call(before)).status === 401 && (await call({ authorization: `Bearer ${mcpToken}` })).status === 200, 'l’ancien jeton fonctionne encore, ou le nouveau pas')
check(mcpHeaders().authorization === `Bearer ${mcpToken}`, 'la ligne de commande et le serveur calculent un jeton différent')
const stored = fs.readFileSync(accessFile(home), 'utf8')
check(!stored.includes(mcpToken) && !stored.includes(cookie.split('=')[1]), 'le fichier d’accès contient un secret en clair')
ok('déconnexion des autres navigateurs, nouveau jeton')

// ── Ligne de commande ──
const cli = async (...args) => (await promisify(execFile)(process.execPath, [path.join('bin', 'operia.mjs'), ...args, '--dir', home])).stdout
const link = (await cli('open', '--no-open', '--port', port)).trim()
check(link.startsWith(`http://localhost:${port}/#launch=`) && (await tryCode(link.split('#launch=')[1])).ok, 'operia open : lien refusé', link.replace(/=.*/, '=…'))
check((await cli('mcp', '--port', port)).includes(`http://localhost:${port}/mcp --header "Authorization: Bearer ${mcpToken}"`), 'operia mcp : commande inexacte')
const missing = await promisify(execFile)(process.execPath, [path.join('bin', 'operia.mjs'), 'open', '--no-open', '--dir', path.join(home, 'absent')]).then(() => '', error => error.stderr)
check(missing.includes('operia start'), 'operia open sans serveur : message peu clair', missing)
ok('operia open, operia mcp')

// ── Fichier d'accès supprimé : tout le monde est déconnecté, sans redémarrage ──
fs.rmSync(accessFile(home))
check(await status(`${BASE}/state`, { headers: { cookie } }) === 401, 'session valable après suppression du fichier d’accès')
check(await status(`${BASE}/state`, { headers: { cookie: await openSession() } }) === 200, 'impossible de se reconnecter')
ok('remise à zéro')
