// Mise à jour d'une base existante : aucune donnée ne doit disparaître.
//  1. les migrations livrées, appliquées à une base remplie arrêtée à la version précédente ;
//  2. une migration qui recrée une table (DROP TABLE), même si tout le reste en dépend ;
//  3. une migration en échec : la base reste comme avant.
// Sans serveur : le vrai code de migration (server/core/database.ts) est appelé directement.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'prisma', 'migrations')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'operia-migration-'))
const ok = (label, detail) => console.log(`✔ ${label}${detail === undefined ? '' : ` → ${detail}`}`)
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

const shipped = fs.readdirSync(dir).filter(name => fs.existsSync(path.join(dir, name, 'migration.sql'))).sort()
  .map(name => ({ name, sql: fs.readFileSync(path.join(dir, name, 'migration.sql'), 'utf8') }))

// Le serveur lit les migrations dans ses fichiers embarqués : on lui présente celles du test.
let bundle = []
globalThis.useStorage = () => ({
  getKeys: async () => bundle.map(m => `${m.name}:migration.sql`),
  getItem: async key => bundle.find(m => key.includes(m.name))?.sql ?? null,
  getItemRaw: async key => bundle.find(m => key.includes(m.name))?.sql ?? null,
})
const jiti = createJiti(import.meta.url)
const { migrateSqlite } = await jiti.import(pathToFileURL(path.join(root, 'server/core/database.ts')).href)

const TABLES = ['Business', 'Entity', 'Mission', 'Task', 'Run', 'Agent']
/** Base remplie, arrêtée juste avant la dernière migration. */
function older(file) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE "_prisma_migrations" ("id" TEXT PRIMARY KEY NOT NULL, "checksum" TEXT NOT NULL, "finished_at" DATETIME, "migration_name" TEXT NOT NULL, "logs" TEXT, "rolled_back_at" DATETIME, "started_at" DATETIME NOT NULL DEFAULT current_timestamp, "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0)')
  for (const { name, sql } of shipped.slice(0, -1)) {
    db.exec(sql)
    db.prepare('INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, applied_steps_count) VALUES (?, ?, ?, ?, 1)').run(crypto.randomUUID(), 'test', Date.now(), name)
  }
  const now = new Date().toISOString()
  db.prepare('INSERT INTO "Business" (id, code, name, updatedAt) VALUES (?, ?, ?, ?)').run('b1', 'atelier', 'Atelier', now)
  db.prepare('INSERT INTO "Agent" (id, businessId, slug, name, department, updatedAt) VALUES (?, ?, ?, ?, ?, ?)').run('a1', 'b1', 'planner', 'Planificateur', 'productivity', now)
  db.prepare('INSERT INTO "Mission" (id, businessId, title) VALUES (?, ?, ?)').run('m1', 'b1', 'Première mission')
  for (let i = 0; i < 20; i++) {
    db.prepare('INSERT INTO "Entity" (id, businessId, type, name, updatedAt) VALUES (?, ?, ?, ?, ?)').run(`e${i}`, 'b1', 'prospect', `Prospect ${i}`, now)
    db.prepare('INSERT INTO "Task" (id, businessId, missionId, title, updatedAt) VALUES (?, ?, ?, ?, ?)').run(`t${i}`, 'b1', 'm1', `Tâche ${i}`, now)
    db.prepare('INSERT INTO "Run" (id, businessId, agentSlug) VALUES (?, ?, ?)').run(`r${i}`, 'b1', 'planner')
  }
  db.close()
}
const counts = (file) => {
  const db = new DatabaseSync(file, { readOnly: true })
  const result = Object.fromEntries(TABLES.map(table => [table, db.prepare(`SELECT count(*) n FROM "${table}"`).get().n]))
  const orphans = db.prepare('PRAGMA foreign_key_check').all().length
  db.close()
  return JSON.stringify({ ...result, orphelins: orphans })
}

try {
  // 1. Migration livrée.
  const file = path.join(temp, 'livree.db')
  older(file)
  const before = counts(file)
  bundle = shipped
  const applied = await migrateSqlite(file)
  assert(applied.length === 1 && applied[0] === shipped.at(-1).name, `migrations appliquées inattendues : ${applied}`)
  assert(counts(file) === before, `données perdues : ${before} → ${counts(file)}`)
  ok(`mise à jour vers ${applied[0]}, données intactes`, before)
  assert(fs.readdirSync(path.join(temp, 'backups')).length === 1, 'pas de copie de sécurité avant la migration')
  ok('copie de sécurité faite avant la mise à jour')

  // 2. Table recréée : c'est ce que Prisma propose pour un simple ajout de colonne.
  const recreate = (table) => {
    const db = new DatabaseSync(file, { readOnly: true })
    const sql = db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(table).sql
    db.close()
    return `PRAGMA defer_foreign_keys=ON;\nPRAGMA foreign_keys=OFF;\n${sql.replace(`"${table}"`, `"new_${table}"`)};\nINSERT INTO "new_${table}" SELECT * FROM "${table}";\nDROP TABLE "${table}";\nALTER TABLE "new_${table}" RENAME TO "${table}";\nPRAGMA foreign_keys=ON;\nPRAGMA defer_foreign_keys=OFF;`
  }
  bundle = [...shipped, { name: '9001_recreate', sql: recreate('Business') }]
  await migrateSqlite(file)
  assert(counts(file) === before, `table recréée : données perdues, ${before} → ${counts(file)}`)
  ok('table « Business » recréée, tout ce qui en dépend est encore là')

  // 3. Échec : rien ne change.
  bundle = [...bundle, { name: '9002_broken', sql: 'DELETE FROM "Business";\nDROP TABLE "Business";\nCREATE TABLE incomplete (;' }]
  const failure = await migrateSqlite(file).then(() => '', error => error.message)
  assert(failure.includes('9002_broken') && counts(file) === before, `échec mal annulé : ${failure}`)
  bundle[bundle.length - 1] = { name: '9002_orphans', sql: 'DELETE FROM "Business";' }
  const orphaned = await migrateSqlite(file).then(() => '', error => error.message)
  assert(orphaned.includes('9002_orphans') && counts(file) === before, `références orphelines acceptées : ${orphaned}`)
  ok('migration en échec ou incohérente entièrement annulée')
}
finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
