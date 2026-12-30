// Installe un paquet construit (npm pack) dans un dossier temporaire, comme chez un utilisateur,
// charge tous les modules du serveur, démarre Operia, ouvre une session et arrête tout.
// Détecte un fichier oublié dans le paquet.
//
//   node scripts/try-package.mjs chemin/operia-0.2.0.tgz
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const file = path.resolve(process.argv[2] ?? '')
if (!process.argv[2] || !fs.existsSync(file)) {
  console.error('Usage : node scripts/try-package.mjs <paquet.tgz>')
  process.exit(2)
}

const PORT = 4890
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'operia-paquet-'))
fs.writeFileSync(path.join(temp, 'package.json'), '{ "private": true }\n')
const install = spawnSync(`npm install --no-audit --no-fund "${file}"`, { cwd: temp, stdio: 'inherit', shell: true })
if (install.status !== 0) process.exit(1)

// Rien du poste ne doit influencer l'essai : ni clés d'IA, ni workspace, ni base.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.endsWith('_API_KEY') && !key.startsWith('OPERIA_')))
const installed = path.join(temp, 'node_modules', 'operia')

/** Le démarrage n'ouvre que SQLite : les pilotes des autres bases ne sont chargés qu'à la demande. */
function loadModules() {
  const server = path.join(installed, '.output', 'server')
  const names = new Set()
  for (const file of ['index.mjs', ...fs.readdirSync(path.join(server, 'chunks'), { recursive: true }).map(name => path.join('chunks', name))]) {
    if (!file.endsWith('.mjs')) continue
    const code = fs.readFileSync(path.join(server, file), 'utf8')
    for (const [, name] of code.matchAll(/(?:^(?:import|export)\b[^'"\n]*|\bimport\()["']([^'"./][^'"]*)["']/gm)) names.add(name)
  }
  for (const name of ['@prisma/adapter-pg', '@prisma/adapter-mariadb']) if (!names.has(name)) throw new Error(`${name} n’est plus chargé par le serveur : revoir cet essai.`)
  const check = path.join(server, 'essai.mjs')
  fs.writeFileSync(check, `for (const name of ${JSON.stringify([...names])}) await import(name).catch((error) => { console.log(name + ' : ' + error.message); process.exitCode = 1 })\n`)
  const result = spawnSync(process.execPath, [check], { cwd: temp, env, encoding: 'utf8' })
  fs.rmSync(check)
  if (result.status !== 0) throw new Error(`Modules du serveur introuvables :\n${result.stdout || result.stderr}`)
}
try {
  loadModules()
}
catch (error) {
  console.error(`✗ ${error.message}`)
  process.exit(1)
}

const cli = path.join(installed, 'bin', 'operia.mjs')
const server = spawn(process.execPath, [cli, 'start', '--no-open', '--port', String(PORT), '--dir', path.join(temp, 'workspace')], { cwd: temp, env })
let output = ''
server.stdout.on('data', (chunk) => { output += chunk })
server.stderr.on('data', (chunk) => { output += chunk })

async function tryIt() {
  const end = Date.now() + 60_000
  let link
  while (!(link = output.match(/http:\/\/localhost:(\d+)\/#launch=(\S+)/))) {
    if (server.exitCode !== null || Date.now() > end) throw new Error('Operia n’a pas démarré.')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  const base = `http://127.0.0.1:${link[1]}`
  const page = await fetch(base)
  if (!page.ok || !(await page.text()).includes('/_nuxt/')) throw new Error(`Interface : réponse ${page.status}`)
  const session = await fetch(`${base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: decodeURIComponent(link[2]) }) })
  if (!session.ok) throw new Error(`Session : réponse ${session.status}`)
  const state = await fetch(`${base}/api/state`, { headers: { cookie: session.headers.getSetCookie()[0].split(';')[0] } })
  if (!state.ok) throw new Error(`Données : réponse ${state.status}`)
}

let failed = false
try {
  await tryIt()
  console.log(`✔ ${path.basename(file)} s’installe, charge ses modules, démarre et répond.`)
}
catch (error) {
  failed = true
  console.error(`✗ ${error.message}\n${output}`)
}
finally {
  server.kill()
  if (server.exitCode === null) await new Promise(resolve => server.once('exit', resolve))
}
process.exit(failed ? 1 : 0)
