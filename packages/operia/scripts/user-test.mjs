// Prépare et ouvre une installation d'Operia pour un essai avec une personne.
//
//   pnpm user-test P1             ouvre l'essai de P1 (créé la première fois, repris ensuite)
//   pnpm user-test P1 --reset     recommence l'essai de P1 depuis le début
//   pnpm user-test --prepare      construit tout à l'avance, sans rien ouvrir
//
// Chaque personne part d'une copie du même business de démonstration : les réponses
// attendues sont donc les mêmes pour tous. Tout reste dans .user-tests (jamais versionné),
// loin du workspace habituel, et aucune clé d'IA du poste n'est utilisée.
// Autres options : --no-open (ne pas ouvrir le navigateur), --new-model (refaire le modèle).
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createLaunchCode, readKey } from '../bin/access.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, '.user-tests')
const build = path.join(dir, 'build')
const model = path.join(dir, 'model')
const notes = path.join(dir, 'notes')
// Hors de la plage des tests automatisés (4796 à 4860) et du serveur habituel (4747).
const BASE_PORT = 4900

const args = process.argv.slice(2)
const has = flag => args.includes(flag)
const person = args.find(arg => !arg.startsWith('--'))?.toUpperCase()
const unknown = args.filter(arg => arg.startsWith('--') && !['--reset', '--prepare', '--no-open', '--new-model'].includes(arg))
if (unknown.length || (!person && !has('--prepare')) || (person && !/^P[1-9]$/.test(person))) {
  console.error('Usage : pnpm user-test P1 [--reset] [--no-open]   (P1 à P9, jamais le nom de la personne)\n        pnpm user-test --prepare [--new-model]')
  process.exit(2)
}

const stop = (message) => {
  console.error(`\n✘ ${message}`)
  process.exit(1)
}

// ───────────── Construction ─────────────

/** Empreinte du code de l'application : la même avant et après un commit. */
function fingerprint() {
  const hash = createHash('sha256')
  for (const source of ['app', 'bin', 'server', 'catalog', 'prisma', 'nuxt.config.ts']) {
    const target = path.join(root, source)
    const files = fs.statSync(target).isDirectory()
      ? fs.readdirSync(target, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name))
      : [target]
    // Le client Prisma généré est refait à chaque installation, sans changer l'application.
    for (const file of files.map(name => path.relative(root, name).replaceAll(path.sep, '/')).filter(name => !name.startsWith('server/generated/')).sort()) {
      hash.update(file).update(fs.readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n'))
    }
  }
  return hash.digest('hex')
}

/** Construit à part, sans toucher à .output ni au serveur de développement ouvert à côté. */
function ensureBuild() {
  const entry = path.join(build, 'server', 'index.mjs')
  const stamp = path.join(dir, 'build.txt')
  const version = fingerprint()
  if (fs.existsSync(entry) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === version) return
  // Changer la version entre deux personnes fausserait la comparaison : on le signale.
  if (fs.existsSync(entry) && fs.existsSync(model) && !has('--new-model')) {
    console.log('\n  Le code a changé depuis la préparation. La version préparée est gardée, pour que tout\n  le monde voie la même chose. Pour passer à la nouvelle : pnpm user-test --prepare --new-model')
    return
  }
  console.log('\n  Construction d’Operia (une à deux minutes)…')
  if (!fs.existsSync(path.join(root, 'server', 'generated'))) spawnSync(process.execPath, [path.join('scripts', 'generate.mjs')], { cwd: root, stdio: 'inherit' })
  const nuxt = path.join(root, 'node_modules', 'nuxt', 'bin', 'nuxt.mjs')
  const result = spawnSync(process.execPath, [nuxt, 'build'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, OPERIA_BUILD_DIR: path.join(dir, '.nuxt'), OPERIA_OUTPUT_DIR: build, NUXT_IGNORE_LOCK: '1' },
  })
  if (result.status !== 0) stop(`La construction a échoué.\n${`${result.stdout}\n${result.stderr}`.trim().split('\n').slice(-20).join('\n')}`)
  fs.writeFileSync(stamp, version)
}

// ───────────── Serveur ─────────────

let server
process.on('exit', () => server?.kill())
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0))

async function serve(home, port, pace) {
  if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) stop(`Le port ${port} est déjà utilisé : cet essai est peut-être déjà ouvert.`)
  // Rien du poste ne doit entrer dans l'essai : ni clé d'IA, ni base, ni workspace.
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.endsWith('_API_KEY') && !key.startsWith('OPERIA_') && !key.startsWith('NITRO_')))
  const log = fs.openSync(path.join(home, 'server.log'), 'a')
  server = spawn(process.execPath, [path.join(build, 'server', 'index.mjs')], {
    cwd: root,
    stdio: ['ignore', log, log],
    env: { ...clean, OPERIA_HOME: home, NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port), HOST: '127.0.0.1', PORT: String(port), OPERIA_UPDATE_CHECK: '0', ...(pace ? { OPERIA_SIMULATION_PACE: pace } : {}) },
  })
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) break
    if (await fetch(`http://127.0.0.1:${port}/api/session`).then(r => r.ok, () => false)) {
      // Le script s'identifie comme le ferait un navigateur, par un lien à usage unique.
      const opened = await fetch(`http://127.0.0.1:${port}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: createLaunchCode(readKey(home)) }) })
      const cookie = opened.headers.getSetCookie()[0]?.split(';')[0] ?? ''
      return async (method, url, body, business = '') => {
        const response = await fetch(`http://127.0.0.1:${port}/api${url}`, { method, headers: { 'content-type': 'application/json', 'x-business': business, cookie }, body: body ? JSON.stringify(body) : undefined })
        if (!response.ok) stop(`${method} ${url} : ${response.status} ${await response.text()}`)
        return response.json()
      }
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return stop(`Operia ne démarre pas. Journal : ${path.join(home, 'server.log')}`)
}

async function halt() {
  const closed = new Promise(resolve => server.once('exit', resolve))
  server.kill()
  await closed
  server = undefined
}

/** Business de démonstration, créé une fois puis copié pour chaque personne. */
async function ensureModel() {
  if (fs.existsSync(path.join(model, 'ready.txt')) && !has('--new-model')) return
  console.log('\n  Préparation du business de démonstration…')
  fs.rmSync(model, { recursive: true, force: true })
  fs.mkdirSync(path.join(model, 'data'), { recursive: true })
  const call = await serve(model, BASE_PORT, '0')
  await call('PUT', '/settings/locale', { locale: 'fr' })
  await call('POST', '/simulation/demo', { language: 'fr' })
  // Laisse finir ce que l'application prépare en arrière-plan (avis, conseils).
  await new Promise(resolve => setTimeout(resolve, 8000))
  await halt()
  fs.writeFileSync(path.join(model, 'ready.txt'), new Date().toISOString())
}

// ───────────── Essai ─────────────

fs.mkdirSync(notes, { recursive: true })
// Refaire le modèle changerait les noms et les chiffres au milieu des essais.
const existing = [...fs.readdirSync(dir), ...fs.readdirSync(notes).map(name => `notes/${name}`)].filter(name => /^(notes\/)?P[1-9](\.md)?$/.test(name))
if (has('--new-model') && existing.length) stop(`Des essais existent déjà avec le modèle actuel. Rangez-les ailleurs, ou supprimez-les, avant de le refaire :\n  ${existing.map(name => path.join(dir, name)).join('\n  ')}`)
ensureBuild()
await ensureModel()
if (!person) {
  console.log('\n  Tout est prêt. Pour ouvrir le premier essai : pnpm user-test P1\n')
  process.exit(0)
}

const home = path.join(dir, person)
const sessionFile = path.join(home, 'session.json')
const previous = fs.existsSync(sessionFile) ? JSON.parse(fs.readFileSync(sessionFile, 'utf8')) : null
let session = previous
if (!previous || has('--reset')) {
  // Un port par essai : le navigateur n'y retrouve ni menu ouvert ni choix du précédent.
  session = { port: (previous?.port ?? BASE_PORT + Number(person[1]) - 10) + 10, startedAt: new Date().toISOString() }
  fs.rmSync(home, { recursive: true, force: true })
  fs.cpSync(model, home, { recursive: true, filter: source => !/(ready\.txt|server\.log|access\.json)$/.test(source) })
  fs.writeFileSync(sessionFile, `${JSON.stringify(session, null, 2)}\n`)
}
const call = await serve(home, session.port)

// Fiche de l'essai (questions, bonnes réponses, notes), créée une fois et jamais écrasée.
// Les noms et les chiffres viennent du business de démonstration : ils changent d'un modèle à l'autre.
const sheet = path.join(notes, `${person}.md`)
if (!fs.existsSync(sheet)) {
  const business = (await call('GET', '/state')).businesses[0].id
  const [{ items }, { goals }] = await Promise.all([call('GET', '/outcomes', undefined, business), call('GET', '/dashboard', undefined, business)])
  const byDate = kind => items.filter(item => item.kind === kind).sort((x, y) => String(x.publishedAt).localeCompare(String(y.publishedAt)))
  const post = byDate('publication')[0]
  const { impressions, reactions = 0, comments = 0, shares = 0, leads = 0 } = post.metrics
  const facts = {
    PERSON: person,
    DATE: new Date().toLocaleDateString('fr-FR'),
    MAIL: byDate('email').at(-1).title.split(' : ').at(-1),
    POST: post.title,
    POST_RESULT: `${impressions.toLocaleString('fr-FR')} impressions, ${reactions + comments + shares} interactions, ${leads} contact`,
    GOALS: goals.filter(goal => goal.current != null).map(goal => `${goal.metric} ${goal.current} sur ${goal.target}`).join(', '),
  }
  const template = fs.readFileSync(path.join(root, 'scripts', 'user-test-notes.md'), 'utf8')
  fs.writeFileSync(sheet, template.replace(/\{\{(\w+)\}\}/g, (_, key) => facts[key]))
}
// Le navigateur est reconnu par ce lien, comme avec « operia start » : rien à saisir pour la personne.
const url = `http://localhost:${session.port}/#launch=${createLaunchCode(readKey(home))}`
console.log(`\n  Essai ${person} — ${previous && !has('--reset') ? 'reprise' : 'nouveau'}\n  Interface : ${url}\n  Fiche     : ${sheet}\n\n  Ctrl+C pour arrêter. Les actions de ${person} restent dans .user-tests/${person}.\n`)
if (!has('--no-open')) {
  const [command, argv] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(command, argv, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}
server.on('exit', code => process.exit(code ?? 0))
