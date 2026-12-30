// Mises à jour : vérification auprès d'un faux registre npm, installation dans un workspace.
//   node tests/updates.mjs
// Le serveur de test doit être lancé avec :
//   OPERIA_REGISTRY_URL=http://127.0.0.1:4796  OPERIA_INSTALL=workspace
//   OPERIA_INSTALL_DIR=<dossier vide ou workspace de test>  OPERIA_PACKAGE_MANAGER=npm
//   NPM_CONFIG_CACHE=<dossier temporaire> (le faux paquet ne va pas dans le cache npm habituel)
// et WORKSPACE=<même dossier> pour ce script.
import './session.mjs'
import { exec } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
const WORKSPACE = process.env.WORKSPACE
if (!WORKSPACE) throw new Error('WORKSPACE manquant : dossier du workspace de test (OPERIA_INSTALL_DIR du serveur).')
const PORT = Number(process.env.FAKE_REGISTRY_PORT ?? 4796)
const FAKE = '9.9.9'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function api(method, url, body) {
  const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}
const ok = (label, detail) => console.log(`✔ ${label}${detail === undefined ? '' : ` → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)

// Workspace : un package.json qui dépend d'Operia, comme après « npx create-operia ».
fs.mkdirSync(WORKSPACE, { recursive: true })
fs.rmSync(path.join(WORKSPACE, 'node_modules'), { recursive: true, force: true })
fs.rmSync(path.join(WORKSPACE, 'package-lock.json'), { force: true })
fs.writeFileSync(path.join(WORKSPACE, 'package.json'), `${JSON.stringify({ name: 'workspace-test', private: true, version: '0.0.0', dependencies: {} }, null, 2)}\n`)

// Faux paquet operia@9.9.9.
const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'operia-fake-'))
fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'operia', version: FAKE, description: 'faux paquet de test' }))
fs.writeFileSync(path.join(pkgDir, 'index.js'), 'module.exports = {}\n')
// Sans bloquer : npm peut prendre plusieurs secondes, et une connexion que le serveur ferme
// entre-temps doit être vue comme fermée avant la requête suivante.
const tgzName = (await promisify(exec)('npm pack --silent', { cwd: pkgDir })).stdout.trim().split('\n').at(-1)
const tarball = fs.readFileSync(path.join(pkgDir, tgzName))
const integrity = `sha512-${crypto.createHash('sha512').update(tarball).digest('base64')}`
const shasum = crypto.createHash('sha1').update(tarball).digest('hex')

const state = await api('GET', '/state')
const current = state.brand.version
let mode = 'normal'
const server = http.createServer((req, res) => {
  if (req.url.endsWith('.tgz')) {
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    return res.end(tarball)
  }
  if (req.url !== '/operia') {
    res.writeHead(404)
    return res.end('{}')
  }
  if (mode === 'unpublished') {
    res.writeHead(404, { 'content-type': 'application/json' })
    return res.end('{"error":"Not found"}')
  }
  if (mode === 'down') {
    res.writeHead(503)
    return res.end()
  }
  const dist = { tarball: `http://127.0.0.1:${PORT}/operia/-/${tgzName}`, integrity, shasum }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({
    'name': 'operia',
    'dist-tags': { latest: FAKE },
    'versions': {
      [current]: { name: 'operia', version: current, dist, ...(mode === 'deprecated' ? { deprecated: 'faille corrigée en 9.9.9' } : {}) },
      [FAKE]: { name: 'operia', version: FAKE, dist, engines: { node: mode === 'node' ? '>=99' : '>=22.16' } },
    },
  }))
})
await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve))

try {
  mode = 'unpublished'
  let status = await api('POST', '/updates/check')
  if (!status.unpublished || status.available) throw new Error(`non publié : ${JSON.stringify(status)}`)
  ok('aucune version publiée', { unpublished: status.unpublished })

  mode = 'normal'
  status = await api('POST', '/updates/check')
  if (!status.available || status.latest !== FAKE || status.node.ok !== true || !status.install.canInstall || status.command !== `npm install operia@${FAKE}`) throw new Error(`disponible : ${JSON.stringify(status)}`)
  const badge = (await api('GET', '/state')).update
  if (badge.latest !== FAKE) throw new Error(`barre latérale : ${JSON.stringify(badge)}`)
  ok('nouvelle version détectée', { latest: status.latest, mode: status.install.mode, command: status.command })

  mode = 'node'
  status = await api('POST', '/updates/check')
  if (status.node.ok !== false || status.node.required !== '>=99') throw new Error(`Node : ${JSON.stringify(status.node)}`)
  mode = 'deprecated'
  status = await api('POST', '/updates/check')
  if (!status.deprecated.includes('faille')) throw new Error(`dépréciée : ${JSON.stringify(status)}`)
  ok('Node trop ancien et version dépréciée signalés', { node: status.node.required, deprecated: status.deprecated })

  mode = 'down'
  status = await api('POST', '/updates/check')
  if (!status.error || status.latest !== FAKE) throw new Error(`registre indisponible : ${JSON.stringify(status)}`)
  ok('registre indisponible : dernière réponse conservée', status.error)

  const refusals = await Promise.all([
    api('POST', '/updates/install', { version: 'latest; rm -rf /' }).catch(e => e.message),
    api('POST', '/updates/install', { version: '1.2.3' }).catch(e => e.message),
    api('POST', '/updates/restart').catch(e => e.message),
  ])
  if (!refusals.every(r => /400/.test(r))) throw new Error(`refus : ${refusals}`)
  ok('version invalide ou inconnue, redémarrage sans supervision : refusés', refusals.map(r => r.replace(/^.*?400 /, '').slice(0, 70)))

  mode = 'normal'
  await api('POST', '/updates/check')
  const started = await api('POST', '/updates/install', { version: FAKE })
  if (started.state !== 'running') throw new Error(`installation : ${JSON.stringify(started)}`)
  let job
  for (let i = 0; i < 120; i++) {
    await sleep(1000)
    job = await api('GET', '/updates/job')
    if (job.state !== 'running') break
  }
  const installed = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'node_modules', 'operia', 'package.json'), 'utf8')).version
  const saved = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'package.json'), 'utf8')).dependencies.operia
  if (job.state !== 'done' || job.installed !== FAKE || installed !== FAKE || !saved.includes(FAKE)) throw new Error(`installation : ${JSON.stringify({ job, installed, saved })}`)
  ok('version installée dans le workspace', { state: job.state, installed, packageJson: saved })
}
finally {
  server.close()
  fs.rmSync(pkgDir, { recursive: true, force: true })
}
