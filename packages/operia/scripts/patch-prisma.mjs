// Le client Prisma généré calcule `__dirname` à partir de `import.meta.url`.
// Une fois empaqueté par Nitro, cette valeur vaut « file:///_entry.js » au moment
// où le module s'évalue : `fileURLToPath` la refuse sous Windows (chemin non absolu)
// et le serveur ne démarre pas. On rend ce calcul tolérant ; avec un adaptateur de
// pilote, Prisma n'a de toute façon pas besoin de ce chemin.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const generated = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/generated')
// Un client par base : SQLite (référence), PostgreSQL, MySQL / MariaDB.
const clients = ['prisma', 'prisma-postgresql', 'prisma-mysql']
const processImport = "import * as process from 'node:process'\n"
const original = "globalThis['__dirname'] = path.dirname(fileURLToPath(import.meta.url))"
const patched = [
  'try {',
  "  globalThis['__dirname'] = path.dirname(fileURLToPath(import.meta.url))",
  '}',
  'catch {',
  "  globalThis['__dirname'] = process.cwd()",
  '}',
].join('\n')

for (const name of clients) {
  const file = path.join(generated, name, 'client.ts')
  if (!fs.existsSync(file)) {
    console.error(`[patch-prisma] client ${name} introuvable : lancez « pnpm generate ».`)
    process.exit(1)
  }
  let source = fs.readFileSync(file, 'utf8')
  // Nitro place en tête de chaque morceau du bundle « import process from 'node:process' » :
  // un second import nommé « process » rend le morceau invalide (« Identifier 'process' has
  // already been declared »). C'est le cas des clients PostgreSQL et MySQL, chargés à la
  // demande dans leur propre morceau. Le « process » global de Node suffit.
  if (source.includes(processImport)) {
    source = source.replace(processImport, '')
    fs.writeFileSync(file, source)
    console.log(`[patch-prisma] ${name} : import de node:process retiré.`)
  }
  if (source.includes(patched)) {
    console.log(`[patch-prisma] ${name} : déjà appliqué.`)
  }
  else if (source.includes(original)) {
    fs.writeFileSync(file, source.replace(original, patched))
    console.log(`[patch-prisma] ${name} : client corrigé pour le bundle Nitro.`)
  }
  else {
    // Le client généré a changé de forme : à revoir lors d'une montée de version de Prisma.
    console.warn(`[patch-prisma] ${name} : motif introuvable — vérifiez le démarrage du build sous Windows.`)
  }
}
