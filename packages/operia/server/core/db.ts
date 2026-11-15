import crypto from 'node:crypto'
import { PrismaClient } from '../generated/prisma/client'
import { dbFile } from './paths'
import { PrismaNodeSqlite, openDatabase } from './sqlite-adapter'

let client: PrismaClient | null = null

export function db(): PrismaClient {
  if (!client) client = new PrismaClient({ adapter: new PrismaNodeSqlite(dbFile()) })
  return client
}

/**
 * Applique les migrations SQL embarquées dans le paquet sur la base du workspace.
 * Le suivi utilise la table `_prisma_migrations`, au même format que Prisma.
 */
export async function migrate(): Promise<string[]> {
  const storage = useStorage('assets:migrations')
  const keys = (await storage.getKeys()).filter(k => k.endsWith('migration.sql')).sort()

  const sqlite = openDatabase(dbFile())
  const applied: string[] = []
  try {
    sqlite.exec(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "checksum" TEXT NOT NULL,
      "finished_at" DATETIME,
      "migration_name" TEXT NOT NULL,
      "logs" TEXT,
      "rolled_back_at" DATETIME,
      "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
      "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
    )`)
    const rows = sqlite.prepare('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL').all()
    const done = new Set(rows.map(row => String(row.migration_name)))

    for (const key of keys) {
      const name = key.split(':').at(-2) ?? key
      if (done.has(name)) continue
      const raw = await storage.getItemRaw(key)
      const sql = typeof raw === 'string' ? raw : Buffer.from(raw as Uint8Array).toString('utf8')
      const checksum = crypto.createHash('sha256').update(sql).digest('hex')
      // Tout ou rien : une migration qui échoue ne laisse pas la base à moitié modifiée.
      sqlite.exec('BEGIN')
      try {
        sqlite.exec(sql)
        sqlite
          .prepare('INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, applied_steps_count) VALUES (?, ?, ?, ?, 1)')
          .run(crypto.randomUUID(), checksum, Date.now(), name)
        sqlite.exec('COMMIT')
      }
      catch (error) {
        try {
          sqlite.exec('ROLLBACK')
        }
        catch { /* rien à annuler */ }
        throw new Error(`Migration ${name} en échec : ${(error as Error).message}`)
      }
      applied.push(name)
    }
  }
  finally {
    sqlite.close()
  }
  return applied
}

// ───────────── Réglages (clé / valeur JSON) ─────────────

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db().setting.findUnique({ where: { key } })
  return row ? (row.value as T) : fallback
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const json = value as never
  await db().setting.upsert({ where: { key }, create: { key, value: json }, update: { value: json } })
}
