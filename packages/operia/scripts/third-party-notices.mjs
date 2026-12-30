// Écrit THIRD-PARTY-NOTICES.txt, joint au paquet npm : chaque paquet tiers embarqué par le build,
// avec sa version, sa licence, son dépôt et le texte de sa licence. Lancé par « pnpm build ».
//
// Trois sources : les paquets copiés dans .output/server/node_modules, les modules fondus dans le
// code du serveur et dans celui du navigateur (relevés par scripts/embedded-modules.mjs).
// Les textes viennent du paquet installé ; à défaut, de scripts/licences/<nom>.txt, à compléter à la
// main depuis le dépôt d'origine. Un texte introuvable est annoncé ici et en tête du fichier.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readRecord, slash } from './embedded-modules.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = process.env.OPERIA_OUTPUT_DIR ? path.resolve(root, process.env.OPERIA_OUTPUT_DIR) : path.join(root, '.output')
const FILE = 'THIRD-PARTY-NOTICES.txt'
// Un build de test (OPERIA_OUTPUT_DIR) garde ses mentions chez lui : celles du paquet décrivent .output.
const target = path.join(process.env.OPERIA_OUTPUT_DIR ? output : root, FILE)

const SEPARATE = 'separate folder in .output/server/node_modules'
const SERVER = 'compiled into .output/server/chunks'
const BROWSER = 'compiled into .output/public'

/** Code ajouté par les outils de build eux-mêmes : préfixe du module, chemin de dépendances jusqu'à l'outil. */
const TOOLS = [
  ['vite/', ['nuxt', '@nuxt/vite-builder', 'vite']],
  ['rolldown/', ['nuxt', '@nuxt/vite-builder', 'vite', 'rolldown']],
  ['plugin-vue:', ['nuxt', '@nuxt/vite-builder', '@vitejs/plugin-vue']],
  ['commonjsHelpers.js', ['nuxt', '@nuxt/nitro-server', 'nitropack', '@rollup/plugin-commonjs']],
  ['virtual:#nitro-internal', ['nuxt', '@nuxt/nitro-server', 'nitropack']],
  ['virtual:#internal/', ['nuxt', '@nuxt/nitro-server']],
  ['virtual:nuxt', ['nuxt']],
]
/** La licence d'un outil de build liste aussi ses propres dépendances, absentes d'Operia. */
const TOOL_DEPENDENCIES = '\n# Licenses of bundled dependencies'

const REMARKS = {
  mariadb: ({ version }) => `The MariaDB driver is licensed under the GNU Lesser General Public License, version 2.1 or later.
It is not compiled into Operia: it stays a separate folder, .output/server/node_modules/mariadb, loaded
at run time only when a MySQL or MariaDB database is used. Operia ships the driver files it needs without
changing their code; the build only rewrites package.json. You may replace this folder with another
version, modified or not, of the driver, then restart Operia. Complete source code of this version:
https://registry.npmjs.org/mariadb/-/mariadb-${version}.tgz`,
}

const json = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const clean = text => text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').replace(/[ \t]+$/gm, '').replace(/^\n+/, '').trimEnd()
const problems = []

// ── Paquets installés ───────────────────────────────────────────────────────────────────────────

/** Dossier d'un paquet vu depuis un autre, selon la règle de Node. */
function installedFrom(from, name) {
  for (let dir = fs.realpathSync(from); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name)
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate)
    if (dir === path.dirname(dir)) throw new Error(`Paquet « ${name} » introuvable depuis ${from}.`)
  }
}

const store = (() => {
  for (let dir = root; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', '.pnpm')
    if (fs.existsSync(candidate)) return candidate
    if (dir === path.dirname(dir)) throw new Error('Dossier node_modules/.pnpm introuvable : lancez « pnpm install ».')
  }
})()
const stored = fs.readdirSync(store)

/** Nitro ne copie que les fichiers utiles, sans la licence : retrouver le paquet installé, à la même version. */
function installedVersion(name, version) {
  // pnpm raccourcit les noms de dossiers trop longs, version comprise : seul le package.json fait foi.
  const likely = stored.filter(entry => entry.startsWith(`${name.replace('/', '+')}@`))
  for (const entry of [...likely, ...stored]) {
    const dir = path.join(store, entry, 'node_modules', name)
    if (fs.existsSync(path.join(dir, 'package.json')) && json(path.join(dir, 'package.json')).version === version) return fs.realpathSync(dir)
  }
  throw new Error(`${name}@${version} est dans le build mais pas dans ${store}.`)
}

// ── Inventaire ──────────────────────────────────────────────────────────────────────────────────

const packages = new Map()

function embed(dir, how, files = []) {
  const manifest = json(path.join(dir, 'package.json'))
  const key = `${manifest.name}@${manifest.version}`
  if (!packages.has(key)) packages.set(key, { name: manifest.name, version: manifest.version, dir, manifest, how: new Set(), files: new Set(), tool: true })
  const entry = packages.get(key)
  entry.how.add(how)
  for (const file of files) entry.files.add(file)
  return entry
}

function listFiles(dir, skip = () => false) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (skip(entry.name)) return []
    return entry.isDirectory() ? listFiles(file, skip) : [file]
  })
}

/** Paquets copiés tels quels, y compris les versions multiples (.nitro) et les dossiers imbriqués. */
function separatePackages(folder, seen = new Set()) {
  if (!fs.existsSync(folder) || seen.has(fs.realpathSync(folder))) return
  seen.add(fs.realpathSync(folder))
  for (const name of fs.readdirSync(folder)) {
    const dir = path.join(folder, name)
    if (!fs.statSync(dir).isDirectory()) continue
    if (name === '.nitro' || (name.startsWith('@') && !fs.existsSync(path.join(dir, 'package.json')))) {
      separatePackages(dir, seen)
      continue
    }
    if (!fs.existsSync(path.join(dir, 'package.json'))) {
      problems.push(`${slash(path.relative(output, dir))} : dossier sans package.json, paquet inconnu.`)
      continue
    }
    const { name: id, version } = json(path.join(dir, 'package.json'))
    embed(installedVersion(id, version), SEPARATE, listFiles(dir, entry => entry === 'node_modules')).tool = false
    separatePackages(path.join(dir, 'node_modules'), seen)
  }
}

function compiledPackages(side, how) {
  const { modules, imports } = readRecord(side)
  for (const module of modules) {
    // « raw: » : fichier embarqué tel quel par Nitro (le catalogue, les migrations).
    const id = module.replace(/^\0raw:/, '')
    if (id.startsWith('\0') || id.startsWith('virtual:')) {
      const name = id.replace(/^\0/, '')
      // Simple renvoi vers un paquet resté à part : aucun code de ce paquet n'est écrit ici.
      const tool = /\?commonjs-/.test(name) ? TOOLS.find(([prefix]) => prefix === 'commonjsHelpers.js') : TOOLS.find(([prefix]) => name.startsWith(prefix))
      if (tool) embed(tool[1].reduce(installedFrom, root), how)
      else problems.push(`Module « ${name} » : origine inconnue, à ajouter à TOOLS (scripts/third-party-notices.mjs).`)
      continue
    }
    const file = id.split('?')[0]
    const [, folder, name] = file.match(/^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//) ?? []
    // Hors de node_modules : le code d'Operia. « .cache » : fichiers écrits par Nuxt pendant le build.
    if (!name || name === '.cache') continue
    embed(folder + name, how, [file]).tool = false
  }
  for (const { from, name } of imports) embed(installedFrom(path.dirname(from), name), how).tool = false
}

/** Aucun fichier du build ne doit échapper au relevé (police, image, morceau de code ajouté après coup…). */
function checkCoverage(side, folder, ignore) {
  const known = new Set(readRecord(side).files)
  const unknown = listFiles(folder, name => name === 'node_modules').map(file => slash(path.relative(folder, file))).filter(file => !known.has(file) && !ignore(file))
  for (const file of unknown) problems.push(`${slash(path.relative(root, path.join(folder, file)))} : fichier absent du relevé des modules.`)
}

// ── Textes ──────────────────────────────────────────────────────────────────────────────────────

const LICENCE_FILE = /^(licen[cs]es?|unlicense|copying|notices?|third[-_ ]?party.*)([-.].*)?$/i
const isNotice = file => /^(notice|third)/i.test(path.basename(file))

/** Texte complété à la main : quatre lignes « clé: valeur », une ligne vide, le texte. */
function supplement(name) {
  const file = path.join(root, 'scripts', 'licences', `${name.replace('/', '__')}.txt`)
  if (!fs.existsSync(file)) return null
  const text = clean(fs.readFileSync(file, 'utf8'))
  const end = text.indexOf('\n\n')
  return { ...Object.fromEntries(text.slice(0, end).split('\n').map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()])), text: clean(text.slice(end)) }
}

/** Certains paquets n'ont leur licence que dans une section du README. */
function readmeLicence(dir) {
  const readme = fs.readdirSync(dir).find(name => /^readme(\.md)?$/i.test(name))
  if (!readme) return null
  const [, section] = clean(fs.readFileSync(path.join(dir, readme), 'utf8')).match(/(?:^|\n)#+[ \t]*licen[cs]e[^\n]*\n([\s\S]*?)(?=\n#+[ \t]|$)/i) ?? []
  return section && /copyright/i.test(section) && /permission/i.test(section) ? { label: `${readme}, licence section`, text: clean(section) } : null
}

function licenceTexts({ name, dir, tool }) {
  const files = listFiles(dir, entry => entry === 'node_modules')
    .filter(file => LICENCE_FILE.test(path.basename(file)) && !/\.([cm]?[jt]s|map|json)$/.test(file))
    .map(file => slash(path.relative(dir, file)))
    .sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : 1))
  const texts = files.map((file) => {
    const text = clean(fs.readFileSync(path.join(dir, file), 'utf8'))
    return { label: file, text: tool ? text.split(TOOL_DEPENDENCIES)[0].trim() : text }
  }).filter(({ text }) => text)
  // Une licence plus profonde ne couvre que le code recopié à cet endroit, pas le paquet lui-même.
  if (!files.some(file => !file.includes('/') && !isNotice(file))) {
    const other = readmeLicence(dir) ?? supplement(name)
    if (other) texts.unshift({ label: other.label ?? `missing from the package, copied from ${other.source}`, text: other.text })
    else return { texts, missing: true }
  }
  return { texts, missing: false }
}

/** Projets recopiés à l'intérieur d'un paquet : dossiers « vendor » et liste laissée par esbuild. */
function copiedProjects({ dir, files }) {
  const names = new Set()
  for (const file of files) {
    if (!/\.[cm]?js$/.test(file) || !fs.existsSync(file)) continue
    const vendor = slash(file).split('/node_modules/').at(-1).match(/\/_?vendor(?:ed)?\/((?:@[^/]+\/)?[^/]+)\//)
    if (vendor) names.add(vendor[1])
    const [, list] = fs.readFileSync(file, 'utf8').match(/Bundled license information:([\s\S]*?)\*\//) ?? []
    for (const [, project] of (list ?? '').matchAll(/^((?:@[^/\s]+\/)?[^/\s]+)\/\S+:$/gm)) names.add(project)
  }
  const own = listFiles(dir, entry => entry === 'node_modules').map(slash).filter(file => LICENCE_FILE.test(path.basename(file)))
  return [...names].filter(name => !own.some(file => file.includes(`/${name}/`))).sort()
}

// ── Fichier ─────────────────────────────────────────────────────────────────────────────────────

const declared = ({ license, licenses }) => [license ?? licenses ?? []].flat().map(l => l.type ?? l).join(' OR ') || null
function repository({ repository: field, homepage }) {
  const url = field?.url ?? field
  if (!url) return homepage ?? null
  if (/^[\w.-]+\/[\w.-]+$/.test(url)) return `https://github.com/${url}`
  return url.replace(/^git\+/, '').replace(/^github:/, 'https://github.com/').replace(/^(git|ssh):\/\/(git@)?/, 'https://').replace(/^git@([^:]+):/, 'https://$1/').replace(/\.git$/, '')
}

function main() {
  separatePackages(path.join(output, 'server', 'node_modules'))
  compiledPackages('server', SERVER)
  compiledPackages('browser', BROWSER)
  checkCoverage('server', path.join(output, 'server'), file => file === 'package.json')
  // Fichiers écrits par Nuxt (numéro de build) et fichiers propres à Operia (dossier public/).
  checkCoverage('browser', path.join(output, 'public'), file => /^_nuxt\/builds\/.*\.json$/.test(file) || fs.existsSync(path.join(root, 'public', file)))

  const entries = [...packages.values()].map((entry) => {
    const licence = declared(entry.manifest)
    if (!licence) problems.push(`${entry.name}@${entry.version} : aucune licence déclarée.`)
    // Fondu dans le code, un paquet sous GPL ou LGPL ne peut plus être remplacé par l'utilisateur.
    if (/GPL/i.test(licence ?? '') && [...entry.how].some(how => how !== SEPARATE)) problems.push(`${entry.name}@${entry.version} (${licence}) est fondu dans le code compilé : il doit rester un dossier séparé.`)
    return { title: `${entry.name} ${entry.version}`, licence, repository: repository(entry.manifest), how: [...entry.how], remark: REMARKS[entry.name]?.(entry), ...licenceTexts(entry), copied: copiedProjects(entry) }
  })
  for (const { title, copied } of [...entries]) {
    for (const name of copied) {
      const extra = supplement(name)
      entries.push({ title: name, licence: extra?.licence ?? null, repository: extra?.repository ?? null, how: [`copied inside ${title}`], texts: extra ? [{ label: `copied from ${extra.source}`, text: extra.text }] : [], missing: !extra })
    }
  }
  if (problems.length) throw new Error(problems.join('\n'))

  entries.sort((a, b) => (a.title < b.title ? -1 : 1))
  const missing = entries.filter(entry => entry.missing)
  const line = '='.repeat(100)
  const width = Math.max(...entries.map(({ title }) => title.length)) + 2
  const { version } = json(path.join(root, 'package.json'))
  fs.writeFileSync(target, `${[
    `OPERIA ${version} - THIRD-PARTY NOTICES

This package contains the ${entries.length} third-party components listed below. Each one remains under its own
licence, reproduced here; the licence of Operia itself is in the LICENSE file. File generated by the build.

Ce paquet contient les ${entries.length} composants tiers ci-dessous. Chacun reste sous sa propre licence, reproduite ici ;
celle d'Operia est dans le fichier LICENSE. Fichier produit par le build.`,
    ...(missing.length ? [`LICENCE TEXT NOT FOUND / TEXTE DE LICENCE INTROUVABLE :\n${missing.map(({ title }) => `  ${title}`).join('\n')}`] : []),
    entries.map(({ title, licence }) => `  ${title.padEnd(width)}${licence ?? 'unknown'}`).join('\n'),
    ...entries.map(entry => [
      `${line}\n${entry.title}\n${line}`,
      `Licence:    ${entry.licence ?? 'unknown'}\nRepository: ${entry.repository ?? 'unknown'}\nIncluded:   ${entry.how.join('\n            ')}`,
      ...(entry.remark ? [entry.remark] : []),
      ...entry.texts.map(({ label, text }) => `--- ${label} ---\n\n${text}`),
      ...(entry.missing ? ['*** LICENCE TEXT NOT FOUND ***'] : []),
    ].join('\n\n')),
  ].join('\n\n')}\n`)

  console.log(`Mentions tierces : ${entries.length} composants dans ${slash(path.relative(process.cwd(), target))}`)
  for (const { title, how } of missing) {
    // Sur GitHub Actions, la ligne « ::warning:: » ressort dans le résumé du travail.
    console.warn(`${process.env.GITHUB_ACTIONS ? '::warning::' : '⚠ '}${title} (${how.join(', ')}) : texte de licence introuvable. Ajoutez-le dans packages/operia/scripts/licences/.`)
  }
}

try {
  main()
}
catch (error) {
  // Mieux vaut aucun fichier qu'un ancien, ou qu'une liste incomplète.
  fs.rmSync(target, { force: true })
  console.error(`✗ Mentions tierces non écrites\n${error.message}`)
  process.exit(1)
}
