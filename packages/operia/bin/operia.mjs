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
Operia ${pkg.version} — the operating system for your business

Usage
  operia start [options]     Starts the local server and opens the interface
  operia open [options]      Opens the interface of an Operia that is already running,
                             and gets this browser recognised (no password)
  operia init [folder]       Creates a workspace in the given folder
                             (asks which database to use)
  operia db                  Shows the workspace's database
  operia update [--check]    Checks the latest published version and installs it
                             (workspace created by create-operia), or shows the command
  operia mcp                 Shows the command that connects Claude Code / Cowork
  operia --version

Options for "start" and "open"
  --dir <path>     Workspace to use (default: current folder if it contains
                   ${CONFIG}, otherwise ~/.operia)
  --port <n>       Preferred port (default: 4747, or the next free port)
  --no-open        Do not open the browser: shows the opening link,
                   valid once and for five minutes

Database ("init" and "start")
  --db <address>   Built-in SQLite by default. Otherwise, an empty database on a server:
                     postgresql://user:password@server:5432/operia
                     mysql://user:password@server:3306/operia (MySQL or MariaDB)
                   The address is stored encrypted in the workspace. The
                   OPERIA_DATABASE_URL environment variable, if set, takes priority.
                   To change database later, with your data copied:
                   Settings › Workspace › Database.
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
  if (!dialect) return 'Address not recognised: use postgresql://, mysql://, mariadb:// or file:.'
  if (dialect === 'SQLite') return ''
  try {
    const parsed = new URL(url)
    if (!parsed.hostname) return 'Include the server in the address.'
    if (!parsed.pathname.replace(/^\//, '')) return 'Include the database name at the end of the address (…/database_name).'
  }
  catch {
    return 'Invalid connection address.'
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
    return '(encrypted address unreadable: the data/.secret key has changed)'
  }
}

/** Choix interactif de la base à la création du workspace. */
async function askDatabase() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    console.log(`
Database
  1) SQLite — built in, no server to install (recommended to get started)
  2) PostgreSQL
  3) MySQL / MariaDB
`)
    const choice = (await rl.question('Your choice [1]: ')).trim() || '1'
    if (choice !== '2' && choice !== '3') return ''
    const example = choice === '2' ? 'postgresql://user:password@localhost:5432/operia' : 'mysql://user:password@localhost:3306/operia'
    console.log(`\nThe database must exist and be empty. Example: ${example}`)
    for (;;) {
      const url = (await rl.question('Connection address (blank for SQLite): ')).trim()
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
    if (error) throw new Error(`--db: ${error}`)
    saveDatabase(home, database)
  }
  const file = path.join(home, CONFIG)
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `${JSON.stringify({ name: 'operia-workspace', createdWith: pkg.version, createdAt: new Date().toISOString() }, null, 2)}\n`)
  }
  const ignore = path.join(home, '.gitignore')
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, 'node_modules\n# Local database and encryption key: never commit\ndata/\n')
  return home
}

function freePort(start) {
  return new Promise((resolve, reject) => {
    const attempt = (port) => {
      if (port > start + 50) return reject(new Error(`No free port between ${start} and ${start + 50}.`))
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
    console.error(`No Operia is running on the workspace ${home}.\nStart it with "operia start", or give its folder (--dir) or its port (--port).`)
    process.exit(1)
  }
  const url = launchUrl(home, port)
  if (args.open === false) return console.log(url)
  openBrowser(url)
  console.log(`Operia is opening in your browser: http://localhost:${port}`)
}

/** Attend que le serveur réponde ; renvoie '' s'il est prêt, sinon la raison connue (base injoignable…). */
async function waitFor(url, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.ok) return ''
      if (response.status === 503) {
        const body = await response.json().catch(() => ({}))
        if (body?.data?.database) return body.message ?? 'database unreachable'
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
      console.log(`Operia ${version} — no version published on the npm registry.`)
      return
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    latest = (await response.json())['dist-tags']?.latest
  }
  catch (error) {
    console.error(`npm registry unreachable: ${error.message}`)
    process.exit(1)
  }
  if (!latest || compareVersions(latest, version) <= 0) {
    console.log(`Operia ${version} is up to date.`)
    return
  }
  const info = installation()
  const command = updateCommand(info, latest)
  console.log(`New version available: ${latest} (installed: ${version}).`)
  if (args.check || info.mode !== 'workspace') {
    console.log(`\nTo install it:\n  ${command}\n\nThen restart Operia. For the changes, see Documentation › What's new.`)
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
    console.error('\nThe installation failed: Operia stays on its current version.')
    process.exit(result.status ?? 1)
  }
  console.log(`\nOperia ${latest} is installed. Restart it ("npm run start"): migrations are applied at startup, after a copy of the SQLite database is made.`)
}

async function start(args) {
  // Operia s'appuie sur le SQLite intégré à Node (node:sqlite).
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 16)) {
    console.error(`Operia requires Node.js 22.16 or later (current version: ${process.versions.node}).`)
    process.exit(1)
  }
  const entry = path.join(root, '.output', 'server', 'index.mjs')
  if (!fs.existsSync(entry)) {
    console.error('The server is not built. From the sources: "pnpm build", or "pnpm dev" for development mode.')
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
  console.log(`  Workspace: ${home}`)
  if (database) console.log(`  Database:  ${maskUrl(database)}`)

  let stopping = false
  let first = true
  const launch = () => {
    const child = spawn(process.execPath, [entry], { env, stdio: 'inherit' })
    child.on('exit', (code, signal) => {
      if (!stopping && code === RESTART_CODE) {
        console.log(`\n  Restarting Operia ${currentVersion()}…\n`)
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
        console.log(`  Interface: ${args.open === false ? launchUrl(home, port) : url}\n  MCP:       ${url}/mcp (see "operia mcp")\n\n  Another browser: "operia open". Ctrl+C to stop.\n`)
      }
      else if (problem === 'timeout') console.log(`  The server is not responding yet at ${url}.\n`)
      else console.log(`\n  Database: ${problem}\n  Correct the address (operia start --db <address>, or OPERIA_DATABASE_URL), then start Operia again.\n`)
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
  console.log(`\nWorkspace ready: ${home}`)
  console.log(`Database: ${saved ? maskUrl(saved) : 'SQLite (data/operia.db)'}`)
  console.log(`Start with: operia start --dir "${home}"`)
}

function showDatabase(args) {
  const home = resolveHome(args.dir)
  const env = process.env.OPERIA_DATABASE_URL?.trim()
  const saved = fs.existsSync(path.join(home, CONFIG)) ? savedDatabase(home) : ''
  const url = env || saved
  console.log(`Workspace: ${home}`)
  if (!url) console.log(`Database:  SQLite (${path.join(home, 'data', 'operia.db')})`)
  else console.log(`Database:  ${dialectOf(url) ?? '?'} — ${maskUrl(url)}\nSet by:    ${env ? 'the OPERIA_DATABASE_URL variable' : 'the workspace setting (data/database.json)'}`)
  console.log('\nTo change database, with your data copied: Settings › Workspace › Database.')
}

async function mcp(args) {
  const home = resolveHome(args.dir)
  const token = readMcpToken(home)
  if (!token) {
    console.error(`The workspace ${home} has no token yet: start Operia once first ("operia start").`)
    process.exit(1)
  }
  const url = `http://localhost:${Number(args.port) || await findRunning(home) || 4747}/mcp`
  console.log(`
Operia exposes an MCP server while it is running (operia start).

  Claude Code:
    claude mcp add --transport http operia ${url} --header "Authorization: Bearer ${token}"

  Client limited to stdio (generic bridge):
    npx mcp-remote ${url} --header "Authorization: Bearer ${token}"

Tools: get_business_brief, search_memory, read_memory, list_tasks, create_task,
save_entity, list_approvals, submit_for_approval, record_decision.
This token allows reading and preparing, never approving: you approve in Operia.
To replace it: Connectors page › New token.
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
else { console.error(`Unknown command: ${command}\n${HELP}`); process.exit(1) }
