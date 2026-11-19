// Vérifie les traductions de l'interface :
//  1. chaque clé statique utilisée dans app/ (t('…'), $t('…'), tr('…')) existe en anglais ;
//  2. chaque clé anglaise existe en français et en arabe (et inversement) ;
//  3. aucune traduction ne contient de syntaxe vue-i18n accidentelle (| @ $ non voulus).
// Usage : node scripts/check-i18n.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url)

async function load(locale) {
  const mod = await jiti.import(pathToFileURL(path.join(root, 'app/i18n', locale, 'index.ts')).href)
  return mod.default ?? mod
}

function flatten(object, prefix = '', out = new Map()) {
  for (const [key, value] of Object.entries(object)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, full, out)
    else if (Array.isArray(value)) value.forEach((item, i) => out.set(`${full}[${i}]`, item))
    else out.set(full, value)
  }
  return out
}

const locales = { en: flatten(await load('en')), fr: flatten(await load('fr')), ar: flatten(await load('ar')) }
const problems = []

for (const locale of ['fr', 'ar']) {
  for (const key of locales.en.keys()) if (!locales[locale].has(key)) problems.push(`[${locale}] clé manquante : ${key}`)
  for (const key of locales[locale].keys()) if (!locales.en.has(key)) problems.push(`[${locale}] clé en trop : ${key}`)
}

// Clés utilisées dans le code (littéraux seulement ; les clés dynamiques sont ignorées).
const files = []
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
  const full = path.join(dir, entry.name)
  if (entry.isDirectory() && entry.name !== 'i18n') walk(full)
  else if (/\.(vue|ts)$/.test(entry.name)) files.push(full)
})
walk(path.join(root, 'app'))
const pattern = /(?<![\w.])(?:\$t|t|tr|te|trOr)\(\s*'([a-zA-Z][\w.[\]]*)'/g
const prefixes = new Set([...locales.en.keys()].flatMap(k => k.split('.').map((_, i, all) => all.slice(0, i + 1).join('.'))))
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8')
  for (const match of source.matchAll(pattern)) {
    const key = match[1]
    if (!locales.en.has(key) && !prefixes.has(key)) problems.push(`[usage] ${path.relative(root, file)} : clé inconnue « ${key} »`)
  }
}

for (const [locale, map] of Object.entries(locales)) {
  for (const [key, value] of map) {
    if (typeof value !== 'string') continue
    if (/@[.:a-z{]/i.test(value)) problems.push(`[${locale}] « @ » interprété comme lien : ${key}`)
    const pipes = (value.match(/\|/g) ?? []).length
    if (pipes && pipes !== 2 && pipes !== 1) problems.push(`[${locale}] pluriel inattendu : ${key}`)
  }
}

// ───────────── Serveur (server/core/i18n) ─────────────
async function loadServer(locale) {
  const mod = await jiti.import(pathToFileURL(path.join(root, 'server/core/i18n', `${locale}.ts`)).href)
  return flatten(mod.default ?? mod)
}
const server = { en: await loadServer('en'), fr: await loadServer('fr'), ar: await loadServer('ar') }
for (const locale of ['fr', 'ar']) {
  for (const key of server.en.keys()) if (!server[locale].has(key)) problems.push(`[serveur ${locale}] clé manquante : ${key}`)
  for (const key of server[locale].keys()) if (!server.en.has(key)) problems.push(`[serveur ${locale}] clé en trop : ${key}`)
  // Mêmes paramètres d'interpolation que l'anglais.
  for (const [key, value] of server.en) {
    const names = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',')
    if (server[locale].has(key) && names(value) !== names(server[locale].get(key))) problems.push(`[serveur ${locale}] paramètres différents : ${key}`)
  }
}
const serverFiles = []
const walkServer = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
  const full = path.join(dir, entry.name)
  if (entry.isDirectory() && !['i18n', 'generated'].includes(entry.name)) walkServer(full)
  else if (entry.name.endsWith('.ts')) serverFiles.push(full)
})
walkServer(path.join(root, 'server'))
const serverPrefixes = new Set([...server.en.keys()].flatMap(k => k.split('.').map((_, i, all) => all.slice(0, i + 1).join('.'))))
const serverPatterns = [
  [/(?<![\w.])(?:t|fail)\(\s*'([a-zA-Z][\w.]*)'/g, k => [k]],
  [/(?<![\w.])tl\([^,()]+,\s*'([a-zA-Z][\w.]*)'/g, k => [k]],
  [/(?<![\w.])s\(\s*'([a-zA-Z][\w.]*)'/g, k => [`sim.${k}`]],
  [/(?<![\w.])texts\(\s*'([a-zA-Z]+)'/g, k => ['title', 'detail', 'why'].map(f => `advisor.${k}.${f}`)],
]
for (const file of serverFiles) {
  const source = fs.readFileSync(file, 'utf8')
  for (const [pattern, expand] of serverPatterns) {
    for (const match of source.matchAll(pattern)) {
      for (const key of expand(match[1])) {
        if (!server.en.has(key) && !serverPrefixes.has(key)) problems.push(`[serveur usage] ${path.relative(root, file)} : clé inconnue « ${key} »`)
      }
    }
  }
}
// Clés construites dynamiquement.
const dynamic = [
  ...['identity_activity', 'identity_positioning', 'offer_items', 'offer_details', 'offer_pricing', 'customers_segments', 'market_competitors', 'market_differentiation', 'goals_items', 'resources_tools', 'processes_doc'].flatMap(c => ['label', 'question', 'why'].map(f => `checks.${c}.${f}`)),
  ...['discovery', 'validation', 'configuration', 'active'].map(s => `advisor.steps.${s}`),
  ...['s1', 's2', 's3', 's4'].flatMap(s => ['title', 'task', 'why'].map(f => `sim.acquisition.${s}.${f}`)),
  ...['content', 'competitors'].flatMap(g => ['s1', 's2'].flatMap(s => ['title', 'task', 'why'].map(f => `sim.${g}.${s}.${f}`))),
  ...[1, 2, 3].flatMap(n => [`sim.activation.g${n}`, `sim.activation.m${n}`]),
  ...[1, 2, 3, 4, 5, 6].flatMap(n => [`sim.activation.r${n}`, `sim.activation.r${n}d`]),
]
for (const key of dynamic) if (!server.en.has(key)) problems.push(`[serveur dynamique] clé manquante : ${key}`)

console.log(`Clés : en ${locales.en.size} · fr ${locales.fr.size} · ar ${locales.ar.size} · fichiers analysés ${files.length}`)
console.log(`Serveur : en ${server.en.size} · fr ${server.fr.size} · ar ${server.ar.size} · fichiers analysés ${serverFiles.length}`)
if (problems.length) {
  console.log(problems.join('\n'))
  process.exitCode = 1
}
else {
  console.log('Traductions complètes et cohérentes.')
}
