// Crée une migration SQL à partir du schéma Prisma :
//   pnpm db:migration <nom>
// Compare le schéma à l'état produit par les migrations existantes (rejouées dans
// une base temporaire), puis écrit prisma/migrations/<NNNN>_<nom>/migration.sql.
// Les migrations sont appliquées au démarrage par Operia (server/core/db.ts).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'prisma', 'migrations')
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

const folder = `${String(existing.length + 1).padStart(4, '0')}_${name}`
fs.mkdirSync(path.join(dir, folder), { recursive: true })
fs.writeFileSync(path.join(dir, folder, 'migration.sql'), sql)
console.log(`Migration créée : prisma/migrations/${folder}/migration.sql`)
