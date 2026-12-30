// Relève, pendant « nuxt build », les modules que les bundlers écrivent vraiment dans le code
// compilé : une fois fondus dans un fichier, plus rien ne dit de quel paquet ils viennent.
// Branché par modules/embedded-modules.mjs, relu par scripts/third-party-notices.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
/** Un relevé par build : deux builds simultanés (OPERIA_BUILD_DIR) ne se mélangent pas. */
const folder = path.join(process.env.OPERIA_BUILD_DIR ? path.resolve(root, process.env.OPERIA_BUILD_DIR) : path.join(root, 'node_modules', '.cache'), 'operia-notices')
const recordFile = side => path.join(folder, `${side}.json`)

export const slash = file => file.replaceAll('\\', '/')
export const clearRecords = () => fs.rmSync(folder, { recursive: true, force: true })
/** @param {'browser' | 'server'} side */
export function readRecord(side) {
  if (!fs.existsSync(recordFile(side))) throw new Error(`Relevé des modules absent (${recordFile(side)}) : lancez « pnpm build ».`)
  return JSON.parse(fs.readFileSync(recordFile(side), 'utf8'))
}

const bareName = spec => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/')

/** Feuilles de style : Tailwind déroule lui-même ses « @import », le bundler ne les voit pas. */
function styleImports(file, found = new Map(), seen = new Set()) {
  if (seen.has(file) || !fs.existsSync(file)) return found
  seen.add(file)
  const text = fs.readFileSync(file, 'utf8')
  const css = file.endsWith('.vue') ? [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n') : text
  for (const [, spec] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@(?:import|plugin)\s+(?:url\(\s*)?["']([^"']+)["']/g)) {
    if (/^(https?:)?\/\//.test(spec)) continue
    if (/^[./~@]\//.test(spec) || spec.startsWith('..')) styleImports(path.resolve(path.dirname(file), spec), found, seen)
    else found.set(`${file} ${spec}`, { from: slash(file), name: bareName(spec) })
  }
  return found
}

/**
 * Plugin Rollup / Vite.
 * @param {'browser' | 'server'} side
 */
export function recordModules(side) {
  let base = root
  return {
    name: `operia:embedded-modules:${side}`,
    configResolved(config) { base = config.root },
    generateBundle(_options, bundle) {
      const files = []
      const modules = new Set()
      for (const [file, output] of Object.entries(bundle)) {
        files.push(path.posix.normalize(file))
        if (output.type === 'chunk') {
          // Taille nulle : tout le module a été élagué, rien n'en est distribué.
          for (const [id, module] of Object.entries(output.modules)) if (module.renderedLength > 0) modules.add(slash(id))
        }
        // Polices, images, feuilles de style : le fichier d'origine.
        else for (const original of output.originalFileNames ?? []) modules.add(slash(path.resolve(base, original)))
      }
      // Une feuille de style n'apparaît pas dans les morceaux de code : on la prend dans le graphe.
      const styles = side === 'browser' ? [...new Set([...this.getModuleIds()].map(id => id.split('?')[0]))].filter(id => /\.(css|vue)$/.test(id)) : []
      for (const id of styles) if (id.endsWith('.css')) modules.add(slash(id))
      const imports = styles.filter(id => !slash(id).includes('/node_modules/')).flatMap(id => [...styleImports(id).values()])
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(recordFile(side), JSON.stringify({ files: files.sort(), modules: [...modules].sort(), imports }, null, 1))
    },
  }
}
