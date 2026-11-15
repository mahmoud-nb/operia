#!/usr/bin/env node
// CLI d'Operia : prépare le workspace, démarre le serveur local et ouvre l'interface.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const CONFIG = 'operia.json'

const HELP = `
Operia ${pkg.version} — le système d'exploitation de votre business

Usage
  operia start [options]     Démarre le serveur local et ouvre l'interface
  operia init [dossier]      Crée un workspace dans le dossier indiqué
  operia mcp                 Explique comment brancher Claude Code / Cowork
  operia --version

Options de « start »
  --dir <chemin>   Workspace à utiliser (défaut : dossier courant s'il contient
                   ${CONFIG}, sinon ~/.operia)
  --port <n>       Port souhaité (défaut : 4747, ou le premier port libre suivant)
  --no-open        Ne pas ouvrir le navigateur
`

function parse(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--no-open') args.open = false
    else if (arg === '--dir' || arg === '--port') args[arg.slice(2)] = argv[++i]
    else if (arg.startsWith('--dir=') || arg.startsWith('--port=')) args[arg.slice(2, arg.indexOf('='))] = arg.slice(arg.indexOf('=') + 1)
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

function initWorkspace(home) {
  fs.mkdirSync(path.join(home, 'data'), { recursive: true })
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

async function waitFor(url, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url)
      if (response.ok) return true
    }
    catch { /* le serveur démarre */ }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return false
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
  const home = initWorkspace(resolveHome(args.dir))
  const port = await freePort(Number(args.port) || 4747)
  const url = `http://localhost:${port}`

  process.env.OPERIA_HOME = home
  process.env.NITRO_HOST = '127.0.0.1'
  process.env.NITRO_PORT = String(port)
  process.env.HOST = '127.0.0.1'
  process.env.PORT = String(port)

  console.log(`\n  Operia ${pkg.version}`)
  console.log(`  Workspace : ${home}`)
  await import(pathToFileURL(entry).href)

  const ready = await waitFor(`http://127.0.0.1:${port}/api/state`)
  console.log(ready ? `  Interface : ${url}\n  MCP       : ${url}/mcp\n\n  Ctrl+C pour arrêter.\n` : `  Le serveur ne répond pas encore sur ${url}.\n`)
  if (ready && args.open !== false) openBrowser(url)
}

function init(args) {
  const home = initWorkspace(path.resolve(args._[1] ?? '.'))
  console.log(`Workspace prêt : ${home}\nDémarrez avec : operia start --dir "${home}"`)
}

function mcp() {
  console.log(`
Operia expose un serveur MCP tant qu'il est démarré (operia start).

  Claude Code :
    claude mcp add --transport http operia http://localhost:4747/mcp

  Client limité à stdio (pont générique) :
    npx mcp-remote http://localhost:4747/mcp

Outils : get_business_brief, search_memory, read_memory, list_tasks, create_task,
save_entity, list_approvals, submit_for_approval, record_decision.
La gouvernance s'applique : un client externe prépare, vous validez dans Operia.
`)
}

const args = parse(process.argv.slice(2))
const command = args._[0] ?? (args.help || args.version ? '' : 'start')

if (args.version) console.log(pkg.version)
else if (args.help || command === 'help') console.log(HELP)
else if (command === 'start') start(args).catch((error) => { console.error(error.message); process.exit(1) })
else if (command === 'init') init(args)
else if (command === 'mcp') mcp()
else { console.error(`Commande inconnue : ${command}\n${HELP}`); process.exit(1) }
