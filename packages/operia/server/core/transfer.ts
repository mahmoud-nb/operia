import fs from 'node:fs'
import type { PrismaClient } from '../generated/prisma/client'
import {
  DatabaseError,
  clearData,
  copyData,
  countRows,
  createClient,
  databaseConfig,
  databaseSize,
  explain,
  inspect,
  inspectSqliteFile,
  locationOf,
  maskUrl,
  migrateDatabase,
  migrationState,
  parseDatabaseUrl,
  reachable,
  saveDatabaseUrl,
  serverVersion,
  type CopyProgress,
  type DatabaseConfig,
  type Inspection,
} from './database'
import { activeDatabase, db, useClient } from './db'
import { fail } from './i18n'
import { dbFile } from './paths'

// Changement de base depuis l'interface : test de connexion, copie des données,
// bascule sans redémarrage. La base d'origine n'est jamais modifiée : elle reste
// une sauvegarde et permet de revenir en arrière.

export interface TransferStatus {
  state: 'idle' | 'running' | 'done' | 'failed'
  step: 'connect' | 'migrate' | 'copy' | 'verify' | 'switch' | ''
  progress?: CopyProgress
  target?: string
  error?: string
  startedAt?: string
  finishedAt?: string
}

let status: TransferStatus = { state: 'idle', step: '' }

export const transferStatus = (): TransferStatus => status

/** Pendant un transfert, l'API et les tâches de fond sont suspendues. */
export const maintenance = (): boolean => status.state === 'running'

function sameDatabase(a: DatabaseConfig, b: DatabaseConfig): boolean {
  if (a.dialect !== b.dialect) return false
  if (a.dialect === 'sqlite') return a.url.toLowerCase() === b.url.toLowerCase()
  const x = locationOf(a)
  const y = locationOf(b)
  return x.host === y.host && x.port === y.port && x.database === y.database && x.schema === y.schema
}

/** Description de la base en cours d'utilisation. */
export async function describeDatabase() {
  const config = activeDatabase()
  const client = db()
  const [version, counts, size, migrations] = await Promise.all([
    serverVersion(client, config.dialect).catch(() => ''),
    countRows(client),
    databaseSize(client, config),
    migrationState(client, config),
  ])
  return {
    dialect: config.dialect,
    source: config.source,
    url: maskUrl(config),
    location: locationOf(config),
    version,
    size,
    rows: Object.values(counts).reduce((a, b) => a + b, 0),
    businesses: counts.business ?? 0,
    migrations,
    // La variable d'environnement prime : le changement se fait alors hors de l'interface.
    locked: config.source === 'env',
    defaultFile: dbFile(),
  }
}

export interface TestResult {
  ok: boolean
  dialect: DatabaseConfig['dialect']
  url: string
  version?: string
  state?: Inspection['state']
  businesses?: number
  rows?: number
  latest?: string
  same?: boolean
  error?: { code: string, params: Record<string, string | number>, detail: string }
}

function errorView(error: unknown, config?: DatabaseConfig): TestResult['error'] {
  const explained = explain(error, config)
  return { code: explained.code, params: explained.params, detail: explained.detail }
}

async function open(config: DatabaseConfig): Promise<{ client: PrismaClient, inspection: Inspection }> {
  if (config.dialect === 'sqlite') {
    // Un fichier absent n'est pas créé par le test.
    const file = inspectSqliteFile(config.url)
    const client = await createClient(config)
    if (!fs.existsSync(config.url)) return { client, inspection: { version: 'SQLite', ...file } }
    const inspection = await inspect(client, 'sqlite').catch(() => ({ version: 'SQLite', ...file }))
    return { client, inspection }
  }
  await reachable(config)
  const client = await createClient(config)
  try {
    return { client, inspection: await inspect(client, config.dialect) }
  }
  catch (error) {
    await client.$disconnect().catch(() => {})
    throw error
  }
}

/** Teste une base sans rien y écrire. */
export async function testDatabase(url: string): Promise<TestResult> {
  let config: DatabaseConfig
  try {
    config = parseDatabaseUrl(url, 'workspace')
  }
  catch (error) {
    return { ok: false, dialect: 'sqlite', url: '', error: errorView(error) }
  }
  const view = { dialect: config.dialect, url: maskUrl(config), same: sameDatabase(config, activeDatabase()) }
  try {
    const { client, inspection } = await open(config)
    await client.$disconnect().catch(() => {})
    return { ok: true, ...view, version: inspection.version, state: inspection.state, businesses: inspection.businesses, rows: inspection.rows, latest: inspection.latest }
  }
  catch (error) {
    return { ok: false, ...view, error: errorView(error, config) }
  }
}

/**
 * Bascule vers une autre base.
 * - mode « copy » : la base cible est vide ; les données actuelles y sont copiées.
 * - mode « use » : la base cible contient déjà des données Operia ; elle est utilisée telle quelle.
 */
export async function switchDatabase(url: string, mode: 'copy' | 'use', after: () => Promise<void>): Promise<TransferStatus> {
  if (maintenance()) fail('database.busy')
  const current = activeDatabase()
  if (current.source === 'env' || databaseConfig().source === 'env') fail('database.locked')
  const config = parseDatabaseUrl(url, 'workspace')
  if (sameDatabase(config, current)) fail('database.same')
  const running = await db().run.count({ where: { status: 'running' } })
  const missions = await db().mission.count({ where: { status: 'running' } })
  if (running || missions) fail('database.runsInProgress', { count: running + missions })

  const { client, inspection } = await open(config).catch((error) => {
    throw explain(error, config)
  })
  if (inspection.state === 'other') {
    await client.$disconnect().catch(() => {})
    fail('database.notEmpty')
  }
  if (mode === 'copy' && inspection.state !== 'empty') {
    await client.$disconnect().catch(() => {})
    fail('database.hasData')
  }
  if (mode === 'use' && inspection.state !== 'operia') {
    await client.$disconnect().catch(() => {})
    fail('database.noData')
  }

  // Le transfert se poursuit en arrière-plan ; l'interface suit son avancement.
  status = { state: 'running', step: 'migrate', target: maskUrl(config), startedAt: new Date().toISOString() }
  void run(client, config, url, mode, after)
  return status
}

async function run(client: PrismaClient, config: DatabaseConfig, url: string, mode: 'copy' | 'use', after: () => Promise<void>): Promise<void> {
  let copied = false
  try {
    await migrateDatabase(client, config)
    if (mode === 'copy') {
      status = { ...status, step: 'copy' }
      copied = true
      await copyData(db(), client, (progress) => {
        status = { ...status, progress }
      })
      status = { ...status, step: 'verify' }
    }
    status = { ...status, step: 'switch' }
    saveDatabaseUrl(config.dialect === 'sqlite' && config.url === dbFile() ? '' : url)
    await useClient(client, { ...config, source: databaseConfig().source })
  }
  catch (error) {
    // La base cible est vidée pour pouvoir recommencer ; la base actuelle n'a pas bougé.
    if (copied) await clearData(client).catch(() => {})
    await client.$disconnect().catch(() => {})
    const explained = error instanceof DatabaseError ? error : explain(error, config)
    console.error('[database] transfert interrompu :', explained.detail || explained.message)
    status = { ...status, state: 'failed', error: explained.detail || explained.message, finishedAt: new Date().toISOString() }
    return
  }
  // La bascule est faite : les données de référence sont complétées si besoin.
  await after().catch(error => console.error('[database] après la bascule :', error))
  console.log(`[database] base utilisée : ${maskUrl(config)}`)
  status = { ...status, state: 'done', step: '', finishedAt: new Date().toISOString() }
}
