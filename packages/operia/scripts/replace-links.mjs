// Remplace par de vrais dossiers les liens que Nitro crée dans .output/server/node_modules quand un
// paquet est embarqué en plusieurs versions. « npm pack » laisse les liens de côté : sans cela, le
// paquet publié n'a pas « postgres-array » et ne peut pas ouvrir une base PostgreSQL.
// Lancé par « pnpm build ».
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = process.env.OPERIA_OUTPUT_DIR ? path.resolve(root, process.env.OPERIA_OUTPUT_DIR) : path.join(root, '.output')
const modules = path.join(output, 'server', 'node_modules')
/** Nitro y range chaque version ; seuls les liens y mènent. */
const versions = path.join(modules, '.nitro')

function findLinks(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) return [file]
    return entry.isDirectory() && file !== versions ? findLinks(file) : []
  })
}
const versionOf = dir => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version

/** Dossier que Node trouverait plus haut si ce lien n'existait pas. */
function foundAbove(link) {
  const name = link.slice(link.lastIndexOf(`node_modules${path.sep}`) + 'node_modules'.length + 1)
  let dir = link.slice(0, link.lastIndexOf(`${path.sep}node_modules${path.sep}`))
  while (dir.startsWith(modules)) {
    dir = path.dirname(dir)
    const candidate = path.join(dir, 'node_modules', name)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

const depth = file => file.split(path.sep).length
const links = fs.existsSync(modules) ? findLinks(modules).sort((a, b) => depth(a) - depth(b)) : []
for (const link of links) {
  const source = fs.realpathSync(link)
  fs.unlinkSync(link)
  // La même version est déjà plus haut : une seule copie suffit.
  const above = foundAbove(link)
  if (!above || versionOf(above) !== versionOf(source)) fs.cpSync(source, link, { recursive: true, dereference: true })
}
fs.rmSync(versions, { recursive: true, force: true })

const left = findLinks(output)
if (left.length) {
  console.error(`✗ Liens restants dans le build, absents du paquet npm :\n${left.join('\n')}`)
  process.exit(1)
}
console.log(`Liens remplacés par de vrais dossiers : ${links.length}`)
