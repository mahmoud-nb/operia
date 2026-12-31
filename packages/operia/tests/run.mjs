// Lance les scénarios de bout en bout contre le serveur construit (pnpm build), dans un
// workspace temporaire, en mode simulation. Utilisé par l'intégration continue et en local.
//
//   node tests/run.mjs                         toutes les suites sauf « database », sur SQLite
//   node tests/run.mjs e2e extras              suites choisies
//   node tests/run.mjs --db postgresql://…     même chose sur PostgreSQL ou MySQL / MariaDB (base vide)
//   node tests/run.mjs e2e database --target mysql://…
//                                              copie SQLite → base cible vide, bascule et retour
// Options : --port <n> (défaut 4830), --keep (garde le workspace temporaire).
// Les faux services suivent le port : des lancements espacés de 10 (--port 4840, 4850…) peuvent
// tourner en même temps, chacun avec son workspace.
// OPERIA_OUTPUT_DIR désigne un build ailleurs que dans .output.
// Le faux fournisseur d'IA compte comme un vrai modèle : les suites tournent avec une licence de
// test, signée par une clé créée à chaque lancement (voir license-key.mjs et license-hook.mjs).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { licenseToken, testKey } from './license-key.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SUITES = ['access', 'team', 'two-factor', 'reviews', 'e2e', 'extras', 'feedback', 'simulation', 'adapters', 'updates', 'clients', 'routines', 'license', 'migration', 'database']

const args = { suites: [], port: 4830, keep: false, db: '', target: '' }
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i]
  if (arg === '--db') args.db = process.argv[++i] ?? ''
  else if (arg === '--target') args.target = process.argv[++i] ?? ''
  else if (arg === '--port') args.port = Number(process.argv[++i])
  else if (arg === '--keep') args.keep = true
  else if (SUITES.includes(arg)) args.suites.push(arg)
  else {
    console.error(`Argument inconnu : ${arg}\nSuites : ${SUITES.join(', ')} ; options : --db, --target, --port, --keep`)
    process.exit(2)
  }
}
const shift = args.port - 4830
const FAKE_REGISTRY_PORT = 4796 + shift
const FAKE_MCP_PORT = 4797 + shift
const FAKE_LLM_PORT = 4799 + shift
if (!args.suites.length) args.suites = ['access', 'team', 'two-factor', 'reviews', 'e2e', 'extras', 'feedback', 'simulation', 'adapters', 'updates', 'clients', 'routines', 'license', 'migration']
if (args.suites.includes('database') && (!args.target || args.db)) {
  console.error('La suite « database » demande --target <adresse d’une base vide> et un serveur sur SQLite (sans --db).')
  process.exit(2)
}

const output = process.env.OPERIA_OUTPUT_DIR ? path.resolve(process.env.OPERIA_OUTPUT_DIR) : path.join(root, '.output')
const entry = path.join(output, 'server', 'index.mjs')
if (!fs.existsSync(entry)) {
  console.error(`Serveur non construit (${entry}) : lancez d'abord « pnpm build ».`)
  process.exit(2)
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'operia-tests-'))
const home = path.join(temp, 'workspace')
const updatesWorkspace = path.join(temp, 'updates-workspace')
const base = `http://127.0.0.1:${args.port}/api`
const key = testKey()
fs.mkdirSync(path.join(home, 'data'), { recursive: true })
fs.writeFileSync(path.join(home, 'data', 'license.json'), JSON.stringify({ tokens: [licenseToken(key.secret)], businesses: [] }))
const masked = url => url.replace(/:[^:@/]*@/, ':••••@')

// Environnement du serveur : rien du poste de développement (clés de fournisseurs, base,
// workspace) ne doit fuiter dans les scénarios, qui tournent en mode simulation.
const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.endsWith('_API_KEY') && !key.startsWith('OPERIA_') && !key.startsWith('NITRO_')))
const serverEnv = {
  ...clean,
  OPERIA_HOME: home,
  OPERIA_TEST_PUBLIC_KEY: key.publicKey,
  NITRO_HOST: '127.0.0.1',
  NITRO_PORT: String(args.port),
  HOST: '127.0.0.1',
  PORT: String(args.port),
  OPERIA_PRICES_URL: `http://127.0.0.1:${FAKE_LLM_PORT}/api/v1/models`,
  OPERIA_OUTCOME_DELAY_DAYS: '0',
  OPERIA_UPDATE_CHECK: '0',
  // Agents simulés sans temps d'attente visible.
  OPERIA_SIMULATION_PACE: '0',
  OPERIA_REGISTRY_URL: `http://127.0.0.1:${FAKE_REGISTRY_PORT}`,
  OPERIA_INSTALL: 'workspace',
  OPERIA_INSTALL_DIR: updatesWorkspace,
  OPERIA_PACKAGE_MANAGER: 'npm',
  NPM_CONFIG_CACHE: path.join(temp, 'npm-cache'),
  ...(args.db ? { OPERIA_DATABASE_URL: args.db } : {}),
}

const children = []
function start(name, script, env, logFile, options = []) {
  const log = fs.openSync(logFile, 'w')
  const child = spawn(process.execPath, [...options, script], { cwd: root, env, stdio: ['ignore', log, log] })
  child.name = name
  child.logFile = logFile
  children.push(child)
  return child
}

function stopAll() {
  for (const child of children) if (child.exitCode === null) child.kill()
}

async function waitReady(server) {
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) break
    try {
      const response = await fetch(`${base}/session`)
      if (response.ok) return true
      if (response.status === 503) {
        const body = await response.json().catch(() => ({}))
        if (body?.data?.database) throw new Error(`base de données : ${body.message}`)
      }
    }
    catch (error) {
      if (String(error.message).startsWith('base de données')) throw error
    }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  return false
}

function tail(file, lines = 40) {
  try {
    return fs.readFileSync(file, 'utf8').trim().split('\n').slice(-lines).join('\n')
  }
  catch {
    return ''
  }
}

function runSuite(suite) {
  const env = {
    ...clean,
    BASE: base,
    OPERIA_TEST_HOME: home,
    FAKE_LLM_PORT: String(FAKE_LLM_PORT),
    FAKE_MCP_PORT: String(FAKE_MCP_PORT),
    ...(suite === 'adapters' ? { FAKE_PRICES: '1' } : {}),
    ...(suite === 'updates' ? { WORKSPACE: updatesWorkspace, FAKE_REGISTRY_PORT: String(FAKE_REGISTRY_PORT) } : {}),
    ...(suite === 'license' ? { LICENSE_TEST_SECRET: key.secret, SERVER_ENTRY: entry, SERVER_PORT: String(args.port + 5) } : {}),
    ...(suite === 'database' ? { TARGET_URL: args.target } : {}),
  }
  return new Promise((resolve) => {
    const started = Date.now()
    const child = spawn(process.execPath, [path.join('tests', `${suite}.mjs`)], { cwd: root, env, stdio: 'inherit' })
    child.on('exit', code => resolve({ suite, code: code ?? 1, seconds: Math.round((Date.now() - started) / 1000) }))
  })
}

const results = []
let failed = false
try {
  console.log(`\n▶ Operia — scénarios ${args.suites.join(', ')}`)
  console.log(`  base : ${args.db ? masked(args.db) : 'SQLite'}${args.target ? ` · cible : ${masked(args.target)}` : ''}`)
  console.log(`  workspace temporaire : ${temp}\n`)

  start('fake-llm', path.join('tests', 'fake-llm.mjs'), { ...clean, FAKE_LLM_PORT: String(FAKE_LLM_PORT) }, path.join(temp, 'fake-llm.log'))
  const server = start('serveur', entry, serverEnv, path.join(temp, 'server.log'), ['--import', pathToFileURL(path.join(root, 'tests', 'license-hook.mjs')).href])
  if (!(await waitReady(server))) throw new Error('le serveur ne répond pas')

  for (const suite of args.suites) {
    // Après des écritures en rafale (e2e), on laisse l'indexation et les conseils se terminer
    // avant de copier la base.
    if (suite === 'database') await new Promise(resolve => setTimeout(resolve, 10_000))
    console.log(`\n━━ ${suite} ━━`)
    const result = await runSuite(suite)
    results.push(result)
    if (result.code !== 0) {
      failed = true
      break
    }
  }
}
catch (error) {
  failed = true
  console.error(`\n✘ ${error.message}`)
}
finally {
  stopAll()
  console.log('\n━━ Bilan ━━')
  for (const { suite, code, seconds } of results) console.log(`${code === 0 ? '✔' : '✘'} ${suite} (${seconds} s)`)
  const skipped = args.suites.filter(s => !results.some(r => r.suite === s))
  if (skipped.length) console.log(`· non lancées : ${skipped.join(', ')}`)
  if (failed) {
    console.log(`\nJournal du serveur (fin) :\n${tail(path.join(temp, 'server.log'))}`)
    console.log(`\nWorkspace et journaux conservés : ${temp}`)
  }
  else if (!args.keep) {
    await new Promise(resolve => setTimeout(resolve, 500))
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  process.exitCode = failed ? 1 : 0
}
