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
  const source = fs.readFileSync(file, 'utf8')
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
