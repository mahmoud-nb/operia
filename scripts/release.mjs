// Prépare et vérifie une version. La publication elle-même est faite par GitHub Actions
// (.github/workflows/publish.yml) quand un tag « vX.Y.Z » est poussé.
//
//   node scripts/release.mjs 0.2.0            met les versions à jour, enregistre et crée le tag (rien n'est poussé)
//   node scripts/release.mjs --verify v0.2.0  vérifie qu'un tag peut être publié (utilisé par GitHub Actions)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGES = ['packages/operia', 'packages/create-operia']
const MANIFESTS = ['.', ...PACKAGES].map(dir => path.join(root, dir, 'package.json'))
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$/

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const text = file => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const name = file => path.relative(root, file).replaceAll('\\', '/')

function stop(problems) {
  if (!problems.length) return
  console.error(`\n${problems.map(p => `  ✗ ${p}`).join('\n')}\n`)
  process.exit(1)
}

/** Une version publiée sur npm ne se remplace pas : mieux vaut s'arrêter avant. */
function licenceProblems() {
  return PACKAGES.flatMap((dir) => {
    const { license } = read(path.join(root, dir, 'package.json'))
    if (!license || license === 'UNLICENSED') return [`${dir} : licence « ${license ?? 'absente'} ». Publié ainsi, personne n'aurait le droit de l'utiliser.`]
    const file = path.join(root, dir, 'LICENSE')
    if (!fs.existsSync(file)) return [`${dir} : fichier LICENSE absent.`]
    return text(file) === text(path.join(root, 'LICENSE')) ? [] : [`${dir} : LICENSE diffère de celui de la racine.`]
  })
}

function verify(tag) {
  const version = tag?.replace(/^v/, '')
  if (!tag?.startsWith('v') || !SEMVER.test(version)) stop([`Tag « ${tag ?? ''} » : attendu vX.Y.Z ou vX.Y.Z-beta.1`])
  stop([
    ...MANIFESTS.filter(file => read(file).version !== version).map(file => `${name(file)} est en version ${read(file).version}, le tag demande ${version}`),
    ...licenceProblems(),
  ])
  console.log(`${tag} peut être publié.`)
}

function prepare(version) {
  if (!SEMVER.test(version ?? '')) stop(['Usage : node scripts/release.mjs 0.2.0'])
  const problems = licenceProblems()
  if (git('branch', '--show-current') !== 'main') problems.push('Une version se prépare depuis la branche main.')
  if (git('status', '--porcelain', '--untracked-files=no')) problems.push('Des modifications ne sont pas enregistrées.')
  if (git('tag', '--list', `v${version}`)) problems.push(`Le tag v${version} existe déjà.`)
  stop(problems)

  for (const file of MANIFESTS) {
    // Remplacement ciblé : le reste du fichier garde sa mise en forme.
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/("version":\s*")[^"]+"/, `$1${version}"`))
  }
  git('add', ...MANIFESTS.map(name))
  // La toute première version porte déjà le bon numéro : il n'y a alors rien à enregistrer.
  if (git('diff', '--cached', '--name-only')) git('commit', '-m', `Version ${version}`)
  git('tag', '-a', `v${version}`, '-m', `Operia ${version}`)
  console.log(`\nVersion ${version} prête, rien n'est encore publié. Pour lancer la publication :\n\n  git push origin main v${version}\n`)
}

const [first, second] = process.argv.slice(2)
if (first === '--verify') verify(second)
else prepare(first?.replace(/^v/, ''))
