import { PrismaClient } from '../generated/prisma/client'
import { createClient, databaseConfig, explain, migrateDatabase, reachable, type DatabaseConfig } from './database'
import { PrismaNodeSqlite } from './sqlite-adapter'

// Accès à la base du workspace. Le client est du type SQLite (schéma de référence) ;
// pour PostgreSQL et MySQL / MariaDB, un client généré à partir du même schéma prend
// sa place (voir database.ts).

let client: PrismaClient | null = null
let active: DatabaseConfig | null = null

export function db(): PrismaClient {
  if (client) return client
  // Avant la connexion du démarrage, seule une base SQLite peut s'ouvrir directement.
  const config = databaseConfig()
  if (config.dialect !== 'sqlite') throw new Error('Database not connected yet.')
  active = config
  client = new PrismaClient({ adapter: new PrismaNodeSqlite(config.url) })
  return client
}

/** Base en cours d'utilisation. */
export function activeDatabase(): DatabaseConfig {
  return active ?? databaseConfig()
}

/** Remplace le client (changement de base) ; l'ancien est fermé. */
export async function useClient(next: PrismaClient, config: DatabaseConfig): Promise<void> {
  const previous = client
  client = next
  active = config
  if (previous && previous !== next) await previous.$disconnect().catch(() => {})
}

/**
 * Connexion à la base du workspace et application des migrations embarquées
 * (suivi dans `_prisma_migrations`, au même format que Prisma).
 */
export async function migrate(): Promise<string[]> {
  const config = databaseConfig()
  const reuse = client && active?.dialect === config.dialect && active.url === config.url
  // Serveur arrêté ou introuvable : message précis, sans attendre le délai du pilote.
  if (!reuse) await reachable(config)
  const next = reuse ? client! : await createClient(config)
  try {
    const applied = await migrateDatabase(next, config)
    await useClient(next, config)
    return applied
  }
  catch (error) {
    if (!reuse) await next.$disconnect().catch(() => {})
    throw explain(error, config)
  }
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
