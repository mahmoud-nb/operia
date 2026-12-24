import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SqlQuery } from '@prisma/driver-adapter-utils'
import type { PrismaClient } from '../generated/prisma/client'
import { MODELS } from '../generated/models'
import { decrypt, encrypt } from './crypto'
import { dataDir, dbFile } from './paths'

// Bases prises en charge : SQLite (intégrée, par défaut), PostgreSQL, MySQL / MariaDB.
// Un client Prisma est généré pour chacune à partir du même schéma (scripts/prisma-variants.mjs) ;
// le code applicatif ne voit qu'un seul type de client.
//
// Choix de la base, par ordre de priorité :
//   1. la variable d'environnement OPERIA_DATABASE_URL ;
//   2. le réglage du workspace (data/database.json, adresse chiffrée avec la clé du workspace) ;
//   3. SQLite dans data/operia.db.

export type Dialect = 'sqlite' | 'postgresql' | 'mysql'

export interface DatabaseConfig {
  dialect: Dialect
  /** Adresse complète (mot de passe compris) ; chemin du fichier pour SQLite. */
  url: string
  source: 'env' | 'workspace' | 'default'
}

export type TargetState = 'empty' | 'operia' | 'other'

const configFile = () => path.join(dataDir(), 'database.json')

/** Base désignée par une adresse : postgresql://, mysql:// ou mariadb://, file: (SQLite). */
export function dialectOf(url: string): Dialect | null {
  const scheme = url.trim().match(/^([a-z0-9+]+):/i)?.[1]?.toLowerCase()
  if (scheme === 'postgres' || scheme === 'postgresql') return 'postgresql'
  if (scheme === 'mysql' || scheme === 'mariadb') return 'mysql'
  if (scheme === 'file' || scheme === 'sqlite') return 'sqlite'
  return null
}

/** Fichier SQLite d'une adresse file: (chemin relatif au dossier data du workspace). */
export function sqliteFile(url: string): string {
  const raw = url.replace(/^(file|sqlite):(\/\/)?/i, '').split('?')[0] ?? ''
  if (!raw) return dbFile()
  return path.isAbsolute(raw) ? raw : path.resolve(dataDir(), raw)
}

export function parseDatabaseUrl(url: string, source: DatabaseConfig['source']): DatabaseConfig {
  const value = url.trim()
  const dialect = dialectOf(value)
  if (!dialect) throw new DatabaseError('unsupported', { scheme: value.split(':')[0] ?? '' })
  if (dialect === 'sqlite') return { dialect, url: sqliteFile(value), source }
  let parsed: URL
  try {
    parsed = new URL(value)
  }
  catch {
    throw new DatabaseError('invalidUrl')
  }
  if (!parsed.hostname) throw new DatabaseError('invalidUrl')
  if (!parsed.pathname.replace(/^\//, '')) throw new DatabaseError('databaseRequired')
  return { dialect, url: value, source }
}

let cached: DatabaseConfig | null = null

/** Base utilisée par ce workspace. */
export function databaseConfig(): DatabaseConfig {
  if (cached) return cached
  const env = process.env.OPERIA_DATABASE_URL?.trim()
  if (env) return (cached = parseDatabaseUrl(env, 'env'))
  const file = configFile()
  if (fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { url?: string }
    const stored = saved.url ?? ''
    // `operia init --db` écrit l'adresse en clair : elle est chiffrée à la première lecture.
    const url = stored.startsWith('v1:') ? decrypt(stored) : stored
    if (stored && !url) throw new DatabaseError('unreadable')
    if (url) {
      const config = parseDatabaseUrl(url, 'workspace')
      if (!stored.startsWith('v1:')) saveDatabaseUrl(url)
      return (cached = config)
    }
  }
  return (cached = { dialect: 'sqlite', url: dbFile(), source: 'default' })
}

/** Enregistre la base du workspace ; une adresse vide revient à SQLite par défaut. */
export function saveDatabaseUrl(url: string): void {
  const file = configFile()
  if (!url || (dialectOf(url) === 'sqlite' && sqliteFile(url) === dbFile())) fs.rmSync(file, { force: true })
  else fs.writeFileSync(file, `${JSON.stringify({ url: encrypt(url), savedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 })
  cached = null
}

/** Adresse affichable : jamais de mot de passe. */
export function maskUrl(config: DatabaseConfig): string {
  if (config.dialect === 'sqlite') return config.url
  try {
    const url = new URL(config.url)
    if (url.password) url.password = '••••'
    return decodeURIComponent(url.toString())
  }
  catch {
    return config.url.replace(/:[^:@/]*@/, ':••••@')
  }
}

export interface Location { file?: string, host?: string, port?: number, database?: string, user?: string, schema?: string }

export function locationOf(config: DatabaseConfig): Location {
  if (config.dialect === 'sqlite') return { file: config.url }
  const url = new URL(config.url)
  return {
    host: url.hostname,
    port: Number(url.port) || (config.dialect === 'postgresql' ? 5432 : 3306),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    user: decodeURIComponent(url.username),
    schema: url.searchParams.get('schema') ?? undefined,
  }
}

// ───────────── Erreurs ─────────────

export type DatabaseErrorCode =
  | 'unsupported' | 'invalidUrl' | 'databaseRequired' | 'unreadable'
  | 'refused' | 'notFound' | 'auth' | 'denied' | 'unknownDatabase' | 'timeout' | 'tls' | 'failed'

/** Erreur expliquée à l'utilisateur ; la clé de traduction est `database.errors.<code>`. */
export class DatabaseError extends Error {
  constructor(readonly code: DatabaseErrorCode, readonly params: Record<string, string | number> = {}, readonly detail = '') {
    super(detail || code)
  }
}

function causes(error: unknown): any[] {
  const list: any[] = []
  let current: any = error
  for (let i = 0; current && i < 6; i++) {
    list.push(current)
    current = current.cause ?? current.meta?.driverAdapterError?.cause ?? current.originalError
  }
  return list
}

/** Traduit une erreur de connexion en cause compréhensible. */
export function explain(error: unknown, config?: DatabaseConfig): DatabaseError {
  if (error instanceof DatabaseError) return error
  const chain = causes(error)
  const text = chain.map(e => `${e?.code ?? ''} ${e?.originalCode ?? ''} ${e?.kind ?? ''} ${e?.message ?? ''}`).join(' | ')
  const where = config && config.dialect !== 'sqlite' ? locationOf(config) : undefined
  const params: Record<string, string | number> = where ? { host: where.host ?? '', port: where.port ?? '', database: where.database ?? '', user: where.user ?? '' } : {}
  const detail = chain.map(e => e?.message).filter(Boolean).at(-1) ?? String(error)
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(text)) return new DatabaseError('notFound', params, detail)
  if (/ECONNREFUSED|DatabaseNotReachable|Can't reach database server/i.test(text)) return new DatabaseError('refused', params, detail)
  if (/28P01|ER_ACCESS_DENIED_ERROR|\b1045\b|password authentication failed|AuthenticationFailed/i.test(text)) return new DatabaseError('auth', params, detail)
  if (/42501|ER_DBACCESS_DENIED_ERROR|\b1044\b|DatabaseAccessDenied|permission denied/i.test(text)) return new DatabaseError('denied', params, detail)
  if (/3D000|ER_BAD_DB_ERROR|\b1049\b|DatabaseDoesNotExist|Unknown database|database .* does not exist/i.test(text)) return new DatabaseError('unknownDatabase', params, detail)
  if (/ETIMEDOUT|SocketTimeout|timeout|timed out/i.test(text)) return new DatabaseError('timeout', params, detail)
  if (/SSL|TLS|certificate/i.test(text)) return new DatabaseError('tls', params, detail)
  return new DatabaseError('failed', params, detail)
}

/**
 * Le serveur répond-il et accepte-t-il la connexion ? Distingue serveur arrêté,
 * introuvable ou injoignable, puis (MySQL / MariaDB) identifiants ou droits refusés :
 * le pool du pilote masquerait sinon la cause derrière un délai d'attente.
 */
export async function reachable(config: DatabaseConfig, timeout = 5000): Promise<void> {
  if (config.dialect === 'sqlite') return
  const { host = 'localhost', port = 0 } = locationOf(config)
  await new Promise<void>((resolve, reject) => {
    const socket = net.connect({ host, port })
    const done = (error?: Error) => {
      socket.destroy()
      if (error) reject(explain(error, config))
      else resolve()
    }
    socket.setTimeout(timeout, () => done(Object.assign(new Error(`connect ETIMEDOUT ${host}:${port}`), { code: 'ETIMEDOUT' })))
    socket.once('connect', () => done())
    socket.once('error', done)
  })
  if (config.dialect !== 'mysql') return
  const mariadb = await import('mariadb')
  try {
    const connection = await mariadb.createConnection({ ...mariadbOptions(config.url), connectTimeout: timeout } as never)
    await connection.end().catch(() => {})
  }
  catch (error) {
    throw explain(error, config)
  }
}

// ───────────── Connexion ─────────────

/** PostgreSQL refuse le caractère nul dans un texte ou un JSON : on le retire. */
function withoutNul(query: SqlQuery): SqlQuery {
  let changed = false
  const args = query.args.map((arg, index) => {
    if (typeof arg !== 'string') return arg
    const json = query.argTypes[index]?.scalarType === 'json'
    if (!arg.includes('\u0000') && !(json && arg.includes('\\u0000'))) return arg
    changed = true
    const clean = arg.replaceAll('\u0000', '')
    return json ? clean.replaceAll('\\u0000', '') : clean
  })
  return changed ? { ...query, args } : query
}

function sanitized<T extends object>(target: T): T {
  return new Proxy(target, {
    get(object, property) {
      const value = Reflect.get(object, property, object)
      if (typeof value !== 'function') return value
      if (property === 'queryRaw' || property === 'executeRaw') return (query: SqlQuery) => value.call(object, withoutNul(query))
      if (property === 'startTransaction' || property === 'connect') return async (...args: unknown[]) => sanitized(await value.apply(object, args))
      return value.bind(object)
    },
  })
}

/** Client Prisma pour une base ; la connexion s'établit à la première requête. */
export async function createClient(config: DatabaseConfig): Promise<PrismaClient> {
  if (config.dialect === 'sqlite') {
    const [{ PrismaClient }, { PrismaNodeSqlite }] = await Promise.all([import('../generated/prisma/client'), import('./sqlite-adapter')])
    return new PrismaClient({ adapter: new PrismaNodeSqlite(config.url) })
  }
  if (config.dialect === 'postgresql') {
    const [{ PrismaClient }, { PrismaPg }] = await Promise.all([import('../generated/prisma-postgresql/client'), import('@prisma/adapter-pg')])
    const url = new URL(config.url)
    const schema = url.searchParams.get('schema') ?? undefined
    url.searchParams.delete('schema')
    const adapter = new PrismaPg({ connectionString: url.toString(), connectionTimeoutMillis: 10_000, max: 10 }, {
      schema,
      onPoolError: error => console.error('[database] PostgreSQL :', error.message),
    })
    return new PrismaClient({ adapter: sanitized(adapter) }) as unknown as PrismaClient
  }
  const [{ PrismaClient }, { PrismaMariaDb }] = await Promise.all([import('../generated/prisma-mysql/client'), import('@prisma/adapter-mariadb')])
  return new PrismaClient({ adapter: new PrismaMariaDb(mariadbOptions(config.url) as never) }) as unknown as PrismaClient
}

/** Réglages du pilote MySQL / MariaDB ; les options de l'adresse (?ssl=true…) priment. */
function mariadbOptions(raw: string): Record<string, unknown> {
  const url = new URL(raw)
  const options: Record<string, unknown> = {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    connectTimeout: 10_000,
    connectionLimit: 10,
    // MySQL 8 : l'authentification par défaut demande la clé publique du serveur hors TLS.
    allowPublicKeyRetrieval: true,
    // Même comportement que PostgreSQL : une écriture concurrente attend au lieu d'échouer
    // (MariaDB 11.6+ refuse sinon la transaction : « Record has changed since last read »).
    initSql: 'SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED',
  }
  for (const pair of url.search.slice(1).split('&').filter(Boolean)) {
    const at = pair.indexOf('=')
    const key = at < 0 ? pair : pair.slice(0, at)
    const value = at < 0 ? 'true' : decodeURIComponent(pair.slice(at + 1))
    options[key] = value === 'true' ? true : value === 'false' ? false : /^\d+$/.test(value) ? Number(value) : value
  }
  return options
}

const quote = (dialect: Dialect, name: string) => dialect === 'mysql' ? `\`${name}\`` : `"${name}"`

/** Version du serveur, ex. « PostgreSQL 17.2 », « MariaDB 11.4.3 », « MySQL 8.4.0 ». */
export async function serverVersion(client: PrismaClient, dialect: Dialect): Promise<string> {
  if (dialect === 'sqlite') {
    const rows = await client.$queryRawUnsafe<{ v: string }[]>('SELECT sqlite_version() AS v')
    return `SQLite ${rows[0]?.v ?? ''}`.trim()
  }
  if (dialect === 'postgresql') {
    const rows = await client.$queryRawUnsafe<{ v: string }[]>('SHOW server_version')
    const raw = Object.values(rows[0] ?? {})[0]
    return `PostgreSQL ${String(raw ?? '').split(' ')[0]}`.trim()
  }
  const rows = await client.$queryRawUnsafe<{ v: string }[]>('SELECT VERSION() AS v')
  const raw = String(rows[0]?.v ?? '')
  return /mariadb/i.test(raw) ? `MariaDB ${raw.split('-')[0]}` : `MySQL ${raw.split('-')[0]}`
}

/** Tables présentes dans la base (schéma courant). */
async function tablesOf(client: PrismaClient, dialect: Dialect): Promise<string[]> {
  const sql = dialect === 'sqlite'
    ? `SELECT name AS t FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
    : dialect === 'postgresql'
      ? `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`
      : `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`
  const rows = await client.$queryRawUnsafe<Record<string, unknown>[]>(sql)
  return rows.map(row => String(Object.values(row)[0]))
}

async function appliedMigrations(client: PrismaClient, dialect: Dialect): Promise<string[]> {
  const q = (name: string) => quote(dialect, name)
  const rows = await client.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${q('migration_name')} AS name FROM ${q('_prisma_migrations')} WHERE ${q('finished_at')} IS NOT NULL ORDER BY ${q('migration_name')}`)
  return rows.map(row => String(row.name))
}

/** Nombre de lignes par table d'Operia. */
export async function countRows(client: PrismaClient): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const { delegate } of MODELS) counts[delegate] = await (client as any)[delegate].count()
  return counts
}

export interface Inspection {
  version: string
  state: TargetState
  tables: number
  businesses?: number
  rows?: number
  latest?: string
}

/** Examine une base : vide, déjà utilisée par Operia, ou occupée par autre chose. */
export async function inspect(client: PrismaClient, dialect: Dialect): Promise<Inspection> {
  const version = await serverVersion(client, dialect)
  const tables = await tablesOf(client, dialect)
  if (!tables.length) return { version, state: 'empty', tables: 0 }
  const known = new Set<string>([...MODELS.map(m => m.model), '_prisma_migrations'])
  if (!tables.includes('_prisma_migrations') || !tables.includes('Business') || tables.some(t => !known.has(t))) return { version, state: 'other', tables: tables.length }
  const applied = await appliedMigrations(client, dialect)
  const counts = await countRows(client)
  const rows = Object.values(counts).reduce((a, b) => a + b, 0)
  return { version, state: rows ? 'operia' : 'empty', tables: tables.length, businesses: counts.business ?? 0, rows, latest: applied.at(-1) }
}

/** Examine un fichier SQLite sans le créer. */
export function inspectSqliteFile(file: string): Pick<Inspection, 'state' | 'tables'> {
  if (!fs.existsSync(file)) return { state: 'empty', tables: 0 }
  const sqlite = new DatabaseSync(file, { readOnly: true })
  try {
    const tables = sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all().map(r => String(r.name))
    if (!tables.length) return { state: 'empty', tables: 0 }
    if (!tables.includes('Business') || !tables.includes('_prisma_migrations')) return { state: 'other', tables: tables.length }
    const businesses = Number((sqlite.prepare('SELECT COUNT(*) AS n FROM "Business"').get() as { n: number }).n)
    return { state: businesses ? 'operia' : 'empty', tables: tables.length }
  }
  finally {
    sqlite.close()
  }
}

/** Taille occupée par les données, en octets (indicative). */
export async function databaseSize(client: PrismaClient, config: DatabaseConfig): Promise<number | null> {
  try {
    if (config.dialect === 'sqlite') return fs.statSync(config.url).size
    if (config.dialect === 'postgresql') {
      const rows = await client.$queryRawUnsafe<Record<string, unknown>[]>('SELECT pg_database_size(current_database()) AS size')
      return Number(rows[0]?.size ?? 0)
    }
    const rows = await client.$queryRawUnsafe<Record<string, unknown>[]>('SELECT SUM(data_length + index_length) AS size FROM information_schema.tables WHERE table_schema = DATABASE()')
    return Number(rows[0]?.size ?? 0)
  }
  catch {
    return null
  }
}

// ───────────── Migrations ─────────────

const MIGRATIONS_TABLE: Record<Exclude<Dialect, 'sqlite'>, string> = {
  postgresql: `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id" VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum" VARCHAR(64) NOT NULL,
    "finished_at" TIMESTAMPTZ,
    "migration_name" VARCHAR(255) NOT NULL,
    "logs" TEXT,
    "rolled_back_at" TIMESTAMPTZ,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count" INTEGER NOT NULL DEFAULT 0
  )`,
  mysql: `CREATE TABLE IF NOT EXISTS \`_prisma_migrations\` (
    \`id\` VARCHAR(36) PRIMARY KEY NOT NULL,
    \`checksum\` VARCHAR(64) NOT NULL,
    \`finished_at\` DATETIME(3) NULL,
    \`migration_name\` VARCHAR(255) NOT NULL,
    \`logs\` TEXT NULL,
    \`rolled_back_at\` DATETIME(3) NULL,
    \`started_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`applied_steps_count\` INTEGER UNSIGNED NOT NULL DEFAULT 0
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
}

/** Découpe un script en instructions (les migrations générées en terminent une par ligne). */
export function statements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map(part => part.split(/\r?\n/).filter(line => !/^\s*--/.test(line)).join('\n').trim())
    .filter(Boolean)
}

export interface Migration { name: string, sql: string }

/** Migrations embarquées pour une base, dans l'ordre. */
export async function bundledMigrations(dialect: Dialect): Promise<Migration[]> {
  const storage = useStorage(dialect === 'sqlite' ? 'assets:migrations' : `assets:migrations-${dialect}`)
  const keys = (await storage.getKeys()).filter(k => k.endsWith('migration.sql')).sort()
  const list: Migration[] = []
  for (const key of keys) {
    const raw = await storage.getItemRaw(key)
    list.push({ name: key.split(':').at(-2) ?? key, sql: typeof raw === 'string' ? raw : Buffer.from(raw as Uint8Array).toString('utf8') })
  }
  return list
}

const BACKUPS_KEPT = 5
let lastBackup = ''

/** Copie de la base faite avant les dernières migrations (une seule lecture). */
export function takeBackup(): string {
  const file = lastBackup
  lastBackup = ''
  return file
}

/**
 * Copie cohérente d'une base SQLite (VACUUM INTO) dans data/backups, avant de la migrer :
 * en cas de problème avec une nouvelle version, on peut revenir à la précédente avec ses données.
 * Seules les copies les plus récentes sont gardées.
 */
function backupSqlite(sqlite: DatabaseSync, file: string, before: string): string {
  const dir = path.join(path.dirname(file), 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const base = path.basename(file, path.extname(file))
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')
  const target = path.join(dir, `${base}-${stamp}-before-${before}.db`)
  sqlite.exec(`VACUUM INTO '${target.replaceAll('\'', '\'\'')}'`)
  const older = fs.readdirSync(dir).filter(name => name.startsWith(`${base}-`) && name.endsWith('.db')).sort().reverse()
  for (const name of older.slice(BACKUPS_KEPT)) fs.rmSync(path.join(dir, name), { force: true })
  return target
}

/** Applique les migrations manquantes sur un fichier SQLite. */
export async function migrateSqlite(file: string): Promise<string[]> {
  const sqlite = new DatabaseSync(file)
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
    const migrations = await bundledMigrations('sqlite')
    const pending = migrations.filter(m => !done.has(m.name))
    // Base existante qui va changer de structure (nouvelle version d'Operia) : copie de sécurité.
    if (pending.length && done.size) lastBackup = backupSqlite(sqlite, file, pending[0]!.name)
    // Recréer une table (seule façon de modifier certaines colonnes en SQLite) la supprime
    // d'abord : clés étrangères actives, tout ce qui en dépend partirait en cascade. Ce réglage
    // est sans effet dans une transaction : il se fait ici, avant, et se vérifie à la fin.
    sqlite.exec('PRAGMA foreign_keys = OFF')
    const orphans = () => sqlite.prepare('PRAGMA foreign_key_check').all().length
    const before = pending.length ? orphans() : 0
    for (const { name, sql } of migrations) {
      if (done.has(name)) continue
      const checksum = crypto.createHash('sha256').update(sql).digest('hex')
      // Tout ou rien : une migration qui échoue ne laisse pas la base à moitié modifiée.
      sqlite.exec('BEGIN')
      try {
        sqlite.exec(sql)
        if (orphans() > before) throw new Error('foreign key check failed')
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
        throw new Error(`Migration ${name} failed: ${(error as Error).message}`)
      }
      applied.push(name)
    }
  }
  finally {
    sqlite.close()
  }
  return applied
}

/** Applique les migrations manquantes sur PostgreSQL ou MySQL / MariaDB. */
export async function migrateServer(client: PrismaClient, dialect: Exclude<Dialect, 'sqlite'>): Promise<string[]> {
  const q = (name: string) => quote(dialect, name)
  await client.$executeRawUnsafe(MIGRATIONS_TABLE[dialect])
  const done = new Set(await appliedMigrations(client, dialect))
  const [id, sum, label] = dialect === 'postgresql' ? ['$1', '$2', '$3'] : ['?', '?', '?']
  const record = `INSERT INTO ${q('_prisma_migrations')} (${q('id')}, ${q('checksum')}, ${q('finished_at')}, ${q('migration_name')}, ${q('applied_steps_count')}) VALUES (${id}, ${sum}, CURRENT_TIMESTAMP, ${label}, 1)`
  const applied: string[] = []
  for (const { name, sql } of await bundledMigrations(dialect)) {
    if (done.has(name)) continue
    const checksum = crypto.createHash('sha256').update(sql).digest('hex')
    const steps = statements(sql)
    if (dialect === 'postgresql') {
      // PostgreSQL : les changements de structure sont transactionnels, tout ou rien.
      await client.$transaction(async (tx) => {
        for (const step of steps) await tx.$executeRawUnsafe(step)
        await tx.$executeRawUnsafe(record, crypto.randomUUID(), checksum, name)
      }, { timeout: 120_000, maxWait: 20_000 })
    }
    else {
      // MySQL / MariaDB valident chaque changement de structure : pas de retour arrière possible.
      for (const [index, step] of steps.entries()) {
        try {
          await client.$executeRawUnsafe(step)
        }
        catch (error) {
          throw new Error(`Migration ${name} failed at step ${index + 1}/${steps.length}: ${(error as Error).message}`)
        }
      }
      await client.$executeRawUnsafe(record, crypto.randomUUID(), checksum, name)
    }
    applied.push(name)
  }
  return applied
}

export async function migrateDatabase(client: PrismaClient, config: DatabaseConfig): Promise<string[]> {
  return config.dialect === 'sqlite' ? migrateSqlite(config.url) : migrateServer(client, config.dialect)
}

export async function migrationState(client: PrismaClient, config: DatabaseConfig) {
  const bundled = (await bundledMigrations(config.dialect)).map(m => m.name)
  const applied = await appliedMigrations(client, config.dialect).catch(() => [] as string[])
  return { applied: applied.length, latest: applied.at(-1) ?? '', pending: bundled.filter(name => !applied.includes(name)).length }
}

// ───────────── Copie des données ─────────────

/** Taille approximative d'un lot inséré en une fois (paquets MySQL, paramètres PostgreSQL). */
const BATCH_ROWS = 200
const BATCH_BYTES = 2_000_000

export interface CopyProgress { model: string, copied: number, total: number, tables: number, table: number }

/** Copie toutes les données d'Operia d'une base vers une autre (vide, migrée). */
export async function copyData(from: PrismaClient, to: PrismaClient, onProgress?: (progress: CopyProgress) => void): Promise<Record<string, number>> {
  const expected = await countRows(from)
  const total = Object.values(expected).reduce((a, b) => a + b, 0)
  const copied: Record<string, number> = {}
  let done = 0
  for (const [table, { delegate, id }] of MODELS.entries()) {
    copied[delegate] = 0
    const orderBy = id.map(field => ({ [field]: 'asc' }))
    for (let skip = 0; ; skip += BATCH_ROWS) {
      const rows: Record<string, unknown>[] = await (from as any)[delegate].findMany({ orderBy, skip, take: BATCH_ROWS })
      if (!rows.length) break
      let chunk: Record<string, unknown>[] = []
      let bytes = 0
      const flush = async () => {
        if (!chunk.length) return
        await (to as any)[delegate].createMany({ data: chunk })
        copied[delegate]! += chunk.length
        done += chunk.length
        chunk = []
        bytes = 0
      }
      for (const row of rows) {
        const size = JSON.stringify(row).length
        if (chunk.length && bytes + size > BATCH_BYTES) await flush()
        chunk.push(row)
        bytes += size
      }
      await flush()
      onProgress?.({ model: delegate, copied: done, total, tables: MODELS.length, table: table + 1 })
      if (rows.length < BATCH_ROWS) break
    }
  }
  // Données modifiées pendant la copie : le transfert est à refaire.
  const after = await countRows(from)
  const target = await countRows(to)
  for (const { delegate } of MODELS) {
    if (after[delegate] !== copied[delegate] || target[delegate] !== copied[delegate]) {
      throw new Error(`Copy mismatch on ${delegate}: source ${after[delegate]}, copied ${copied[delegate]}, target ${target[delegate]}`)
    }
  }
  return copied
}

/** Vide les tables d'Operia (après un transfert interrompu), dans l'ordre inverse. */
export async function clearData(client: PrismaClient): Promise<void> {
  for (const { delegate } of [...MODELS].reverse()) await (client as any)[delegate].deleteMany({})
}
