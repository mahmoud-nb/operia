// Crée une migration SQL à partir du schéma Prisma, pour chaque base prise en charge :
//   pnpm db:migration <nom>
// SQLite : compare le schéma à l'état produit par les migrations existantes (rejouées
// dans une base temporaire), puis écrit prisma/migrations/<NNNN>_<nom>/migration.sql.
// PostgreSQL et MySQL / MariaDB : compare le schéma à la copie enregistrée lors de la
// migration précédente (prisma/snapshot.prisma), sans serveur de base de données, et
// écrit prisma/migrations-<base>/<NNNN>_<nom>/migration.sql.
// Une migration écrite à la main (reprise de données) doit être déclinée pour chaque base.
// Les migrations sont appliquées au démarrage par Operia (server/core/db.ts).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DIALECTS, SOURCE, fixMysqlSql, root, variantSchema } from './prisma-variants.mjs'

const dir = path.join(root, 'prisma', 'migrations')
const snapshot = path.join(root, 'prisma', 'snapshot.prisma')
const name = (process.argv[2] ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
if (!name) {
  console.error('Usage : pnpm db:migration <nom>')
  process.exit(1)
}

const existing = fs.existsSync(dir) ? fs.readdirSync(dir).filter(d => fs.existsSync(path.join(dir, d, 'migration.sql'))).sort() : []
const temp = path.join(os.tmpdir(), 'operia-migration-' + Date.now() + '.db')
const db = new DatabaseSync(temp)
for (const migration of existing) db.exec(fs.readFileSync(path.join(dir, migration, 'migration.sql'), 'utf8'))
db.close()

const prisma = path.join(root, 'node_modules', 'prisma', 'build', 'index.js')
let sql = ''
try {
  // prisma.config.ts lit DATABASE_URL : on le pointe sur la base temporaire.
  sql = execFileSync(process.execPath, [prisma, 'migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: `file:${temp.split('\\').join('/')}` },
  })
}
finally {
  fs.rmSync(temp, { force: true })
}

// Prisma écrit les valeurs par défaut JSON sans guillemets pour SQLite : on les corrige.
sql = sql.replace(/DEFAULT \{\}/g, "DEFAULT '{}'").replace(/DEFAULT \[\]/g, "DEFAULT '[]'")
if (!/\b(CREATE|ALTER|DROP|INSERT|PRAGMA)\b/.test(sql)) {
  console.log('Aucun changement de schéma : pas de migration à créer.')
  process.exit(0)
}

// SQLite : Prisma recrée souvent une table entière pour y ajouter une colonne. C'est lourd
// et risqué (tout ce qui dépend de la table est en jeu) : un ajout s'écrit en ALTER TABLE.
const recreated = [...sql.matchAll(/DROP TABLE "(\w+)"/g)].map(m => m[1])

const number = Math.max(0, ...existing.map(d => Number.parseInt(d, 10)).filter(Number.isFinite)) + 1
const folder = `${String(number).padStart(4, '0')}_${name}`
fs.mkdirSync(path.join(dir, folder), { recursive: true })
fs.writeFileSync(path.join(dir, folder, 'migration.sql'), sql)
console.log(`Migration créée : prisma/migrations/${folder}/migration.sql`)
if (recreated.length) {
  console.warn(`\n⚠ Cette migration recrée ${recreated.join(', ')}. Pour de simples ajouts, remplacez ce bloc par des`)
  console.warn('  ALTER TABLE … ADD COLUMN …, puis lancez « node tests/run.mjs migration » avant d’ouvrir une vraie base.\n')
}

// Autres bases : différence entre la copie du schéma et le schéma actuel.
const current = fs.readFileSync(SOURCE, 'utf8')
const previous = fs.readFileSync(snapshot, 'utf8')
for (const dialect of DIALECTS) {
  const from = path.join(os.tmpdir(), `operia-from-${dialect}-${Date.now()}.prisma`)
  const to = path.join(os.tmpdir(), `operia-to-${dialect}-${Date.now()}.prisma`)
  fs.writeFileSync(from, variantSchema(previous, dialect, './client'))
  fs.writeFileSync(to, variantSchema(current, dialect, './client'))
  let script = ''
  try {
    script = execFileSync(process.execPath, [prisma, 'migrate', 'diff', '--from-schema', from, '--to-schema', to, '--script'], { cwd: root, encoding: 'utf8' })
  }
  finally {
    fs.rmSync(from, { force: true })
    fs.rmSync(to, { force: true })
  }
  if (dialect === 'mysql') script = fixMysqlSql(script)
  const target = path.join(root, 'prisma', `migrations-${dialect}`, folder)
  fs.mkdirSync(target, { recursive: true })
  fs.writeFileSync(path.join(target, 'migration.sql'), script)
  console.log(`Migration créée : prisma/migrations-${dialect}/${folder}/migration.sql`)
}
fs.writeFileSync(snapshot, snapshotOf(current))

function snapshotOf(schema) {
  return `// Copie du schéma au moment de la dernière migration (scripts/new-migration.mjs) : ne pas modifier.\n${schema}`
}
