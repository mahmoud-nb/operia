#!/usr/bin/env node
// CLI d'Operia : prépare le workspace, démarre le serveur local et ouvre l'interface.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { createLaunchCode, readKey, readMcpToken, workspaceId } from './access.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const CONFIG = 'operia.json'

const HELP = `
Operia ${pkg.version} — le système d'exploitation de votre business

Usage
  operia start [options]     Démarre le serveur local et ouvre l'interface
  operia open [options]      Ouvre l'interface d'un Operia déjà démarré, et fait
                             reconnaître ce navigateur (aucun mot de passe)
  operia init [dossier]      Crée un workspace dans le dossier indiqué
                             (demande quelle base de données utiliser)
  operia db                  Indique la base de données du workspace
  operia update [--check]    Vérifie la dernière version publiée et l'installe
                             (workspace créé par create-operia), ou indique la commande
  operia mcp                 Affiche la commande qui branche Claude Code / Cowork
  operia --version

Options de « start » et « open »
  --dir <chemin>   Workspace à utiliser (défaut : dossier courant s'il contient
                   ${CONFIG}, sinon ~/.operia)
  --port <n>       Port souhaité (défaut : 4747, ou le premier port libre suivant)
  --no-open        Ne pas ouvrir le navigateur : affiche le lien d'ouverture,
                   valable cinq minutes et une seule fois

Base de données (« init » et « start »)
  --db <adresse>   SQLite intégrée par défaut. Sinon, une base vide sur un serveur :
                     postgresql://utilisateur:motdepasse@serveur:5432/operia
                     mysql://utilisateur:motdepasse@serveur:3306/operia (MySQL ou MariaDB)
                   L'adresse est enregistrée chiffrée dans le workspace. La variable
                   d'environnement OPERIA_DATABASE_URL, si elle est définie, prime.
                   Changer de base plus tard, avec copie des données :
                   Réglages › Espace de travail › Base de données.
`

function parse(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--no-open') args.open = false
    else if (arg === '--check') args.check = true
    else if (arg === '--dir' || arg === '--port' || arg === '--db') args[arg.slice(2)] = argv[++i]
    else if (arg.startsWith('--dir=') || arg.startsWith('--port=') || arg.startsWith('--db=')) args[arg.slice(2, arg.indexOf('='))] = arg.slice(arg.indexOf('=') + 1)
    else if (arg === '-h' || arg === '--help') args.help = true
    else if (arg === '-v' || arg === '--version') args.version = true
    else args._.push(arg)
  }
  return args
}

function resolveHome(dir) {
  if (dir) return path.resolve(dir)
  if (process.env.OPERIA_HOME) return path.resolve(process.env.OPERIA_HOME)
  if (fs.existsSync(path.join(process.cwd(), CONFIG))) return process.cwd()
  return path.join(os.homedir(), '.operia')
}

// ───────────── Base de données ─────────────

const DIALECTS = { postgres: 'PostgreSQL', postgresql: 'PostgreSQL', mysql: 'MySQL / MariaDB', mariadb: 'MySQL / MariaDB', file: 'SQLite', sqlite: 'SQLite' }

function dialectOf(url) {
  return DIALECTS[String(url).trim().match(/^([a-z0-9+]+):/i)?.[1]?.toLowerCase() ?? '']
}

function maskUrl(url) {
  try {
    const parsed = new URL(url)
    if (parsed.password) parsed.password = '••••'
    return decodeURIComponent(parsed.toString())
  }
  catch {
    return url.replace(/:[^:@/]*@/, ':••••@')
  }
}

/** Vérifie une adresse de base avant de l'enregistrer ; renvoie un message d'erreur ou ''. */
function checkUrl(url) {
  const dialect = dialectOf(url)
  if (!dialect) return 'Adresse non reconnue : utilisez postgresql://, mysql://, mariadb:// ou file:.'
  if (dialect === 'SQLite') return ''
  try {
    const parsed = new URL(url)
    if (!parsed.hostname) return "Indiquez le serveur dans l'adresse."
    if (!parsed.pathname.replace(/^\//, '')) return "Indiquez le nom de la base à la fin de l'adresse (…/nom_de_la_base)."
  }
  catch {
    return 'Adresse de connexion invalide.'
  }
  return ''
}

/** Enregistre la base du workspace ; le serveur chiffre l'adresse à sa première lecture. */
function saveDatabase(home, url) {
  const file = path.join(home, 'data', 'database.json')
  const sqliteDefault = dialectOf(url) === 'SQLite' && ['', 'operia.db'].includes(url.replace(/^(file|sqlite):(\/\/)?/i, ''))
  if (sqliteDefault) fs.rmSync(file, { force: true })
  else fs.writeFileSync(file, `${JSON.stringify({ url, savedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 })
}

/** Adresse enregistrée dans le workspace (déchiffrée avec la clé du workspace). */
function savedDatabase(home) {
  const file = path.join(home, 'data', 'database.json')
  if (!fs.existsSync(file)) return ''
  const { url = '' } = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!url.startsWith('v1:')) return url
  try {
    const key = Buffer.from(fs.readFileSync(path.join(home, 'data', '.secret'), 'utf8').trim(), 'hex')
    const [, iv, tag, data] = url.split(':')
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
  }
  catch {
    return '(adresse chiffrée illisible : la clé data/.secret a changé)'
  }
}

/** Choix interactif de la base à la création du workspace. */
async function askDatabase() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    console.log(`
Base de données
  1) SQLite — intégrée, aucun serveur à installer (recommandé pour commencer)
  2) PostgreSQL
  3) MySQL / MariaDB
`)
    const choice = (await rl.question('Votre choix [1] : ')).trim() || '1'
    if (choice !== '2' && choice !== '3') return ''
    const example = choice === '2' ? 'postgresql://utilisateur:motdepasse@localhost:5432/operia' : 'mysql://utilisateur:motdepasse@localhost:3306/operia'
    console.log(`\nLa base doit exister et être vide. Exemple : ${example}`)
    for (;;) {
      const url = (await rl.question('Adresse de connexion (vide : SQLite) : ')).trim()
      if (!url) return ''
      const error = checkUrl(url)
      if (!error) return url
      console.log(`  ${error}`)
    }
  }
  finally {
    rl.close()
  }
}

function initWorkspace(home, database) {
  fs.mkdirSync(path.join(home, 'data'), { recursive: true })
  if (database !== undefined) {
    const error = checkUrl(database)
    if (error) throw new Error(`--db : ${error}`)
    saveDatabase(home, database)
  }
  const file = path.join(home, CONFIG)
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `${JSON.stringify({ name: 'operia-workspace', createdWith: pkg.version, createdAt: new Date().toISOString() }, null, 2)}\n`)
  }
  const ignore = path.join(home, '.gitignore')
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, 'node_modules\n# Base locale et clé de chiffrement : ne jamais versionner\ndata/\n')
  return home
}

function freePort(start) {
  return new Promise((resolve, reject) => {
    const attempt = (port) => {
      if (port > start + 50) return reject(new Error(`Aucun port libre entre ${start} et ${start + 50}.`))
      const probe = net.createServer()
      probe.once('error', () => attempt(port + 1))
      probe.once('listening', () => probe.close(() => resolve(port)))
      probe.listen(port, '127.0.0.1')
    }
    attempt(start)
  })
}

function openBrowser(url) {
  const [command, args] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  try {
    spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
  }
  catch { /* pas de navigateur disponible : l'adresse est affichée */ }
}

/** Lien qui fait reconnaître le navigateur : signé avec la clé du workspace, à usage unique. */
const launchUrl = (home, port) => `http://localhost:${port}/#launch=${createLaunchCode(readKey(home))}`

const portFile = home => path.join(home, 'data', 'server.json')

/** Port d'un Operia démarré sur ce workspace, ou 0. */
async function findRunning(home, wanted) {
  const key = readKey(home)
  if (!key) return 0
  const id = workspaceId(key)
  // Dernier port utilisé (noté par « start »), puis la plage que « start » parcourt lui-même.
  let last = 0
  try {
    last = Number(JSON.parse(fs.readFileSync(portFile(home), 'utf8')).port) || 0
  }
  catch { /* jamais lancé par « operia start » */ }
  const ports = wanted ? [wanted] : [...(last ? [last] : []), ...Array.from({ length: 51 }, (_, i) => 4747 + i)]
  const found = await Promise.all(ports.map(port => fetch(`http://127.0.0.1:${port}/api/session`, { signal: AbortSignal.timeout(5000) })
    .then(response => response.json()).then(session => (session.workspace === id ? port : 0)).catch(() => 0)))
  return found.find(Boolean) ?? 0
}

async function open(args) {
  const home = resolveHome(args.dir)
  const port = await findRunning(home, Number(args.port) || 0)
  if (!port) {
    console.error(`Aucun Operia démarré sur le workspace ${home}.\nDémarrez-le avec « operia start », ou indiquez son dossier (--dir) ou son port (--port).`)
    process.exit(1)
  }
  const url = launchUrl(home, port)
  if (args.open === false) return console.log(url)
  openBrowser(url)
  console.log(`Operia s'ouvre dans votre navigateur : http://localhost:${port}`)
}

/** Attend que le serveur réponde ; renvoie '' s'il est prêt, sinon la raison connue (base injoignable…). */
async function waitFor(url, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.ok) return ''
      if (response.status === 503) {
        const body = await response.json().catch(() => ({}))
        if (body?.data?.database) return body.message ?? 'base de données injoignable'
      }
    }
    catch { /* le serveur démarre */ }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return 'timeout'
}

// ───────────── Installation et mises à jour ─────────────

// Code de sortie par lequel le serveur demande à être relancé (après une mise à jour).
const RESTART_CODE = 75

const currentVersion = () => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version

function dependenciesOf(file) {
  try {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { ...json.dependencies, ...json.devDependencies }
  }
  catch {
    return {}
  }
}

function managerOf(dir) {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm'
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn'
  if (fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bun.lock'))) return 'bun'
  if (fs.existsSync(path.join(dir, 'package-lock.json'))) return 'npm'
  const agent = process.env.npm_config_user_agent ?? ''
  return ['pnpm', 'yarn', 'bun'].find(name => agent.startsWith(name)) ?? 'npm'
}

/** Comment Operia est installé : dans un workspace, globalement, par npx, ou depuis les sources. */
function installation() {
  if (root.split(path.sep).includes('_npx')) return { mode: 'npx' }
  // « npm run start » dans un workspace créé par create-operia.
  const project = process.env.npm_package_json
  if (project && dependenciesOf(project)[pkg.name]) return { mode: 'workspace', dir: path.dirname(project), manager: managerOf(path.dirname(project)) }
  const marker = `${path.sep}node_modules${path.sep}`
  const at = root.indexOf(marker)
  if (at >= 0) {
    const dir = root.slice(0, at)
    if (dependenciesOf(path.join(dir, 'package.json'))[pkg.name]) return { mode: 'workspace', dir, manager: managerOf(dir) }
    return { mode: 'global' }
  }
  if (fs.existsSync(path.join(root, '..', '..', 'pnpm-workspace.yaml'))) return { mode: 'source' }
  return { mode: 'unknown' }
}

function compareVersions(a, b) {
  const parse = v => /^v?(\d+)\.(\d+)\.(\d+)(?:-(.+))?/.exec(v) ?? []
  const [, ...x] = parse(a)
  const [, ...y] = parse(b)
  for (let i = 0; i < 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i])
  if ((x[3] ?? '') === (y[3] ?? '')) return 0
  return !x[3] ? 1 : !y[3] ? -1 : String(x[3]).localeCompare(String(y[3]))
}

function updateCommand(info, version) {
  const spec = `${pkg.name}@${version}`
  if (info.mode === 'workspace') return { npm: `npm install ${spec}`, pnpm: `pnpm add ${spec}`, yarn: `yarn add ${spec}`, bun: `bun add ${spec}` }[info.manager]
  if (info.mode === 'global') return `npm install -g ${spec}`
  if (info.mode === 'npx') return `npx ${spec} start`
  if (info.mode === 'source') return 'git pull && pnpm install && pnpm build'
  return `npm install ${spec}`
}

async function update(args) {
  const registry = (process.env.OPERIA_REGISTRY_URL || 'https://registry.npmjs.org').replace(/\/+$/, '')
  const version = currentVersion()
  let latest
  try {
    const response = await fetch(`${registry}/${pkg.name}`, { headers: { accept: 'application/vnd.npm.install-v1+json' }, signal: AbortSignal.timeout(10_000) })
    if (response.status === 404) {
      console.log(`Operia ${version} — aucune version publiée sur le registre npm.`)
      return
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    latest = (await response.json())['dist-tags']?.latest
  }
  catch (error) {
    console.error(`Registre npm injoignable : ${error.message}`)
    process.exit(1)
  }
  if (!latest || compareVersions(latest, version) <= 0) {
    console.log(`Operia ${version} est à jour.`)
    return
  }
  const info = installation()
  const command = updateCommand(info, latest)
  console.log(`Nouvelle version disponible : ${latest} (installée : ${version}).`)
  if (args.check || info.mode !== 'workspace') {
    console.log(`\nPour l'installer :\n  ${command}\n\nPuis redémarrez Operia. Nouveautés : Documentation › Nouveautés.`)
    return
  }
  console.log(`\n$ ${command}\n`)
  const [manager, ...rest] = command.split(' ')
  const extra = process.env.OPERIA_REGISTRY_URL ? [`--registry=${registry}`] : []
  const argv = [...rest, ...(manager === 'npm' ? ['--no-audit', '--no-fund'] : []), ...extra]
  // Windows : npm, pnpm… sont des scripts .cmd, lancés par le shell.
  const result = process.platform === 'win32'
    ? spawnSync([manager, ...argv].join(' '), { cwd: info.dir, stdio: 'inherit', shell: true })
    : spawnSync(manager, argv, { cwd: info.dir, stdio: 'inherit' })
  if (result.status !== 0) {
    console.error('\nL\'installation a échoué : Operia reste dans sa version actuelle.')
    process.exit(result.status ?? 1)
  }
  console.log(`\nOperia ${latest} est installé. Redémarrez-le (« npm run start ») : les migrations s'appliquent au démarrage, après une copie de la base SQLite.`)
}

async function start(args) {
  // Operia s'appuie sur le SQLite intégré à Node (node:sqlite).
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 16)) {
    console.error(`Operia demande Node.js 22.16 ou plus récent (version actuelle : ${process.versions.node}).`)
    process.exit(1)
  }
  const entry = path.join(root, '.output', 'server', 'index.mjs')
  if (!fs.existsSync(entry)) {
    console.error("Le serveur n'est pas construit. Depuis les sources : « pnpm build », ou « pnpm dev » pour le mode développement.")
    process.exit(1)
  }
  const home = initWorkspace(resolveHome(args.dir), args.db)
  const port = await freePort(Number(args.port) || 4747)
  const url = `http://localhost:${port}`
  const info = installation()
  fs.writeFileSync(portFile(home), `${JSON.stringify({ port }, null, 2)}\n`)

  // Le serveur tourne dans un processus enfant : après une mise à jour installée depuis
  // l'interface, il se termine avec le code 75 et la ligne de commande le relance.
  const env = {
    ...process.env,
    OPERIA_HOME: home,
    NITRO_HOST: '127.0.0.1',
    NITRO_PORT: String(port),
    HOST: '127.0.0.1',
    PORT: String(port),
    OPERIA_SUPERVISED: '1',
    OPERIA_INSTALL: info.mode === 'unknown' ? '' : info.mode,
    OPERIA_INSTALL_DIR: info.dir ?? '',
    OPERIA_PACKAGE_MANAGER: info.manager ?? '',
  }

  const database = process.env.OPERIA_DATABASE_URL?.trim() || savedDatabase(home)
  console.log(`\n  Operia ${currentVersion()}`)
  console.log(`  Workspace : ${home}`)
  if (database) console.log(`  Base      : ${maskUrl(database)}`)

  let stopping = false
  let first = true
  const launch = () => {
    const child = spawn(process.execPath, [entry], { env, stdio: 'inherit' })
    child.on('exit', (code, signal) => {
      if (!stopping && code === RESTART_CODE) {
        console.log(`\n  Redémarrage d'Operia ${currentVersion()}…\n`)
        launch()
        return
      }
      process.exit(code ?? (signal ? 1 : 0))
    })
    for (const name of ['SIGINT', 'SIGTERM']) {
      process.removeAllListeners(name)
      process.on(name, () => {
        stopping = true
        child.kill(name)
      })
    }
    waitFor(`http://127.0.0.1:${port}/api/session`).then((problem) => {
      if (!first) return
      first = false
      if (!problem) {
        console.log(`  Interface : ${args.open === false ? launchUrl(home, port) : url}\n  MCP       : ${url}/mcp (voir « operia mcp »)\n\n  Autre navigateur : « operia open ». Ctrl+C pour arrêter.\n`)
      }
      else if (problem === 'timeout') console.log(`  Le serveur ne répond pas encore sur ${url}.\n`)
      else console.log(`\n  Base de données : ${problem}\n  Corrigez l'adresse (operia start --db <adresse>, ou OPERIA_DATABASE_URL), puis relancez Operia.\n`)
      if (!problem && args.open !== false) openBrowser(launchUrl(home, port))
    })
  }
  launch()
}

async function init(args) {
  const home = path.resolve(args._[1] ?? '.')
  const fresh = !fs.existsSync(path.join(home, CONFIG))
  // Nouveau workspace créé depuis un terminal : on demande quelle base utiliser.
  let database = args.db
  if (database === undefined && fresh && process.stdin.isTTY && !process.env.OPERIA_DATABASE_URL) {
    const chosen = await askDatabase()
    if (chosen) database = chosen
  }
  initWorkspace(home, database)
  const saved = savedDatabase(home)
  console.log(`\nWorkspace prêt : ${home}`)
  console.log(`Base de données : ${saved ? maskUrl(saved) : 'SQLite (data/operia.db)'}`)
  console.log(`Démarrez avec : operia start --dir "${home}"`)
}

function showDatabase(args) {
  const home = resolveHome(args.dir)
  const env = process.env.OPERIA_DATABASE_URL?.trim()
  const saved = fs.existsSync(path.join(home, CONFIG)) ? savedDatabase(home) : ''
  const url = env || saved
  console.log(`Workspace : ${home}`)
  if (!url) console.log(`Base      : SQLite (${path.join(home, 'data', 'operia.db')})`)
  else console.log(`Base      : ${dialectOf(url) ?? '?'} — ${maskUrl(url)}\nDéfinie par : ${env ? 'la variable OPERIA_DATABASE_URL' : 'le réglage du workspace (data/database.json)'}`)
  console.log('\nPour changer de base, avec copie des données : Réglages › Espace de travail › Base de données.')
}

async function mcp(args) {
  const home = resolveHome(args.dir)
  const token = readMcpToken(home)
  if (!token) {
    console.error(`Le workspace ${home} n'a pas encore de jeton : démarrez Operia une première fois (« operia start »).`)
    process.exit(1)
  }
  const url = `http://localhost:${Number(args.port) || await findRunning(home) || 4747}/mcp`
  console.log(`
Operia expose un serveur MCP tant qu'il est démarré (operia start).

  Claude Code :
    claude mcp add --transport http operia ${url} --header "Authorization: Bearer ${token}"

  Client limité à stdio (pont générique) :
    npx mcp-remote ${url} --header "Authorization: Bearer ${token}"

Outils : get_business_brief, search_memory, read_memory, list_tasks, create_task,
save_entity, list_approvals, submit_for_approval, record_decision.
Ce jeton permet de lire et de préparer, jamais de valider : vous validez dans Operia.
Pour le remplacer : page Connecteurs › Nouveau jeton.
`)
}

const args = parse(process.argv.slice(2))
const command = args._[0] ?? (args.help || args.version ? '' : 'start')

if (args.version) console.log(pkg.version)
else if (args.help || command === 'help') console.log(HELP)
else if (command === 'start') start(args).catch((error) => { console.error(error.message); process.exit(1) })
else if (command === 'open') open(args).catch((error) => { console.error(error.message); process.exit(1) })
else if (command === 'init') init(args).catch((error) => { console.error(error.message); process.exit(1) })
else if (command === 'db') showDatabase(args)
else if (command === 'update') update(args).catch((error) => { console.error(error.message); process.exit(1) })
else if (command === 'mcp') mcp(args).catch((error) => { console.error(error.message); process.exit(1) })
else { console.error(`Commande inconnue : ${command}\n${HELP}`); process.exit(1) }
