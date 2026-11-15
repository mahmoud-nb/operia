import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import {
  ColumnTypeEnum,
  DriverAdapterError,
  type ArgType,
  type ColumnType,
  type IsolationLevel,
  type SqlDriverAdapter,
  type SqlDriverAdapterFactory,
  type SqlQuery,
  type SqlResultSet,
  type Transaction,
} from '@prisma/driver-adapter-utils'

// Adaptateur Prisma pour le SQLite intégré à Node (`node:sqlite`).
//
// Pourquoi ne pas utiliser un pilote du registre npm : Operia se lance avec `npx`,
// et les pilotes natifs demandent soit un script d'installation (bloqué par défaut
// par les gestionnaires de paquets récents), soit un module qui supporte mal le
// rechargement à chaud du serveur. Le moteur intégré n'a ni l'un ni l'autre
// défaut : aucune dépendance, aucun binaire à télécharger.
//
// La conversion des types reprend la logique des adaptateurs SQLite officiels de
// Prisma (Apache-2.0).

const ADAPTER_NAME = 'operia-node-sqlite'

function mapDeclType(declared: string): ColumnType | null {
  switch (declared.toUpperCase()) {
    case '': return null
    case 'DECIMAL': return ColumnTypeEnum.Numeric
    case 'FLOAT': return ColumnTypeEnum.Float
    case 'DOUBLE':
    case 'DOUBLE PRECISION':
    case 'NUMERIC':
    case 'REAL': return ColumnTypeEnum.Double
    case 'TINYINT':
    case 'SMALLINT':
    case 'MEDIUMINT':
    case 'INT':
    case 'INTEGER':
    case 'SERIAL':
    case 'INT2': return ColumnTypeEnum.Int32
    case 'BIGINT':
    case 'UNSIGNED BIG INT':
    case 'INT8': return ColumnTypeEnum.Int64
    case 'DATETIME':
    case 'TIMESTAMP': return ColumnTypeEnum.DateTime
    case 'TIME': return ColumnTypeEnum.Time
    case 'DATE': return ColumnTypeEnum.Date
    case 'TEXT':
    case 'CLOB':
    case 'CHARACTER':
    case 'VARCHAR':
    case 'VARYING CHARACTER':
    case 'NCHAR':
    case 'NATIVE CHARACTER':
    case 'NVARCHAR': return ColumnTypeEnum.Text
    case 'BLOB': return ColumnTypeEnum.Bytes
    case 'BOOLEAN': return ColumnTypeEnum.Boolean
    case 'JSONB':
    case 'JSON': return ColumnTypeEnum.Json
    default: return null
  }
}

function inferColumnType(value: unknown): ColumnType {
  switch (typeof value) {
    case 'string': return ColumnTypeEnum.Text
    case 'bigint': return ColumnTypeEnum.Int64
    case 'boolean': return ColumnTypeEnum.Boolean
    case 'number': return ColumnTypeEnum.UnknownNumber
    default:
      if (value instanceof Uint8Array) return ColumnTypeEnum.Bytes
      throw new Error(`Valeur SQLite de type inattendu : ${typeof value}`)
  }
}

/** Types des colonnes : type déclaré quand il existe, sinon déduit de la première valeur non nulle. */
function columnTypesOf(declared: (string | null)[], rows: unknown[][]): ColumnType[] {
  return declared.map((type, index) => {
    const mapped = mapDeclType(type ?? '')
    if (mapped !== null) return mapped
    for (const row of rows) if (row[index] !== null) return inferColumnType(row[index])
    return ColumnTypeEnum.Int32
  })
}

function mapRow(row: unknown[], types: ColumnType[]): unknown[] {
  return row.map((value, i) => {
    if (typeof value === 'number' && (types[i] === ColumnTypeEnum.Int32 || types[i] === ColumnTypeEnum.Int64) && !Number.isInteger(value)) return Math.trunc(value)
    if ((typeof value === 'number' || typeof value === 'bigint') && types[i] === ColumnTypeEnum.DateTime) return new Date(Number(value)).toISOString()
    if (typeof value === 'bigint') return value.toString()
    return value
  })
}

function mapArg(arg: unknown, type: ArgType | undefined): SQLInputValue {
  if (arg === null || arg === undefined) return null
  if (typeof arg === 'boolean') return arg ? 1 : 0
  if (typeof arg === 'string' && type?.scalarType === 'bigint') return BigInt(arg)
  if (typeof arg === 'string' && type?.scalarType === 'decimal') return Number.parseFloat(arg)
  if (typeof arg === 'string' && type?.scalarType === 'datetime') arg = new Date(arg)
  if (arg instanceof Date) return arg.toISOString().replace('Z', '+00:00')
  if (typeof arg === 'string' && type?.scalarType === 'bytes') return Buffer.from(arg, 'base64')
  if (typeof arg === 'object' && !(arg instanceof Uint8Array)) return JSON.stringify(arg)
  return arg as SQLInputValue
}

function convertError(error: any): never {
  const message: string = error?.message ?? String(error)
  const rawCode: number = typeof error?.errcode === 'number' ? error.errcode : 1
  const fieldsOf = () => message.split('constraint failed: ').at(1)?.split(', ').map(field => field.split('.').pop()!)
  let mapped: Record<string, any>

  if (rawCode === 2067 || rawCode === 1555) {
    const columns = message.split('constraint failed: ').at(1)?.split(', ')
    mapped = {
      kind: 'UniqueConstraintViolation',
      constraint: columns ? { fields: columns.map(c => c.split('.').pop()!) } : undefined,
      table: columns?.at(0)?.split('.').slice(0, -1).join('.') || undefined,
    }
  }
  else if (rawCode === 1299) mapped = { kind: 'NullConstraintViolation', constraint: fieldsOf() ? { fields: fieldsOf() } : undefined }
  else if (rawCode === 787 || rawCode === 1811) mapped = { kind: 'ForeignKeyConstraintViolation', constraint: { foreignKey: {} } }
  else if ((rawCode & 255) === 5) mapped = { kind: 'SocketTimeout' }
  else if (message.startsWith('no such table')) mapped = { kind: 'TableDoesNotExist', table: message.split(': ').at(1) }
  else if (message.startsWith('no such column')) mapped = { kind: 'ColumnNotFound', column: message.split(': ').at(1) }
  else if (message.includes('has no column named ')) mapped = { kind: 'ColumnNotFound', column: message.split('has no column named ').at(1) }
  else mapped = { kind: 'sqlite', extendedCode: rawCode, message }

  throw new DriverAdapterError({ originalCode: String(rawCode), originalMessage: message, ...mapped } as ConstructorParameters<typeof DriverAdapterError>[0])
}

/** Verrou minimal : une seule opération à la fois sur la connexion. */
class Lock {
  private tail: Promise<void> = Promise.resolve()

  acquire(): Promise<() => void> {
    let release!: () => void
    const next = new Promise<void>((resolve) => { release = resolve })
    const ready = this.tail.then(() => release)
    this.tail = this.tail.then(() => next)
    return ready
  }
}

class Queryable {
  readonly provider = 'sqlite' as const
  readonly adapterName = ADAPTER_NAME
  protected readonly lock = new Lock()

  constructor(protected readonly database: DatabaseSync) {}

  async queryRaw(query: SqlQuery): Promise<SqlResultSet> {
    const release = await this.lock.acquire()
    try {
      const statement = this.database.prepare(query.sql)
      statement.setReturnArrays(true)
      const columns = statement.columns()
      const rows = statement.all(...query.args.map((arg, i) => mapArg(arg, query.argTypes[i]))) as unknown as unknown[][]
      const columnTypes = columnTypesOf(columns.map(column => column.type), rows)
      return { columnNames: columns.map(column => column.name), columnTypes, rows: rows.map(row => mapRow(row, columnTypes)) }
    }
    catch (error) {
      convertError(error)
    }
    finally {
      release()
    }
  }

  async executeRaw(query: SqlQuery): Promise<number> {
    const release = await this.lock.acquire()
    try {
      const result = this.database.prepare(query.sql).run(...query.args.map((arg, i) => mapArg(arg, query.argTypes[i])))
      return Number(result.changes)
    }
    catch (error) {
      convertError(error)
    }
    finally {
      release()
    }
  }
}

class SqliteTransaction extends Queryable implements Transaction {
  readonly options = { usePhantomQuery: true }

  constructor(database: DatabaseSync, private readonly unlockParent: () => void) {
    super(database)
  }

  async commit(): Promise<void> {
    try {
      this.database.exec('COMMIT')
    }
    finally {
      this.unlockParent()
    }
  }

  async rollback(): Promise<void> {
    try {
      this.database.exec('ROLLBACK')
    }
    catch { /* la transaction est déjà close */ }
    finally {
      this.unlockParent()
    }
  }

  async createSavepoint(name: string): Promise<void> {
    await this.executeRaw({ sql: `SAVEPOINT ${name}`, args: [], argTypes: [] })
  }

  async rollbackToSavepoint(name: string): Promise<void> {
    await this.executeRaw({ sql: `ROLLBACK TO ${name}`, args: [], argTypes: [] })
  }

  async releaseSavepoint(name: string): Promise<void> {
    await this.executeRaw({ sql: `RELEASE SAVEPOINT ${name}`, args: [], argTypes: [] })
  }
}

class SqliteAdapter extends Queryable implements SqlDriverAdapter {
  async executeScript(script: string): Promise<void> {
    const release = await this.lock.acquire()
    try {
      this.database.exec(script)
    }
    catch (error) {
      convertError(error)
    }
    finally {
      release()
    }
  }

  async startTransaction(isolationLevel?: IsolationLevel): Promise<Transaction> {
    if (isolationLevel && isolationLevel !== 'SERIALIZABLE') {
      throw new DriverAdapterError({ kind: 'InvalidIsolationLevel', level: isolationLevel })
    }
    // Le verrou de la connexion est tenu jusqu'au commit ou au rollback.
    const release = await this.lock.acquire()
    try {
      this.database.exec('BEGIN')
      return new SqliteTransaction(this.database, release)
    }
    catch (error) {
      release()
      convertError(error)
    }
  }

  async dispose(): Promise<void> {
    if (this.database.isOpen) this.database.close()
  }
}

/** Ouvre une base SQLite avec les réglages attendus par Operia. */
export function openDatabase(file: string): DatabaseSync {
  const database = new DatabaseSync(file, { timeout: 5000 })
  database.exec('PRAGMA journal_mode = WAL')
  database.exec('PRAGMA foreign_keys = ON')
  return database
}

export class PrismaNodeSqlite implements SqlDriverAdapterFactory {
  readonly provider = 'sqlite' as const
  readonly adapterName = ADAPTER_NAME

  constructor(private readonly file: string) {}

  async connect(): Promise<SqlDriverAdapter> {
    return new SqliteAdapter(openDatabase(this.file))
  }

  async connectToShadowDb(): Promise<SqlDriverAdapter> {
    return new SqliteAdapter(openDatabase(':memory:'))
  }
}
