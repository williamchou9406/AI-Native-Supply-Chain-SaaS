import { createRequire } from 'node:module'
import pg from 'pg'
const require = createRequire(import.meta.url)
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')
import { config } from '../config'
import { SCHEMA_STATEMENTS } from './schema'
import { runMigrations } from './migrations'

export type Row = Record<string, unknown>

export interface DbAdapter {
  readonly driver: 'sqlite' | 'postgres'
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>
  execute(sql: string, params?: unknown[]): Promise<void>
  init(): Promise<void>
  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T>
}

class SqliteAdapter implements DbAdapter {
  readonly driver = 'sqlite' as const
  private db: InstanceType<typeof DatabaseSync>
  private txQueue: Promise<unknown> = Promise.resolve()

  constructor(file: string) {
    const realPath = file.replace(/^file:/, '')
    this.db = new DatabaseSync(realPath)
  }

  async init() {
    SCHEMA_STATEMENTS.forEach((s) => this.db.exec(s))
    await runMigrations(this)
  }

  async query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as (string | number | bigint | null)[])) as T[]
  }

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    this.db.prepare(sql).run(...(params as (string | number | bigint | null)[]))
  }

  async transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    const run = this.txQueue.then(async () => {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        const result = await fn(this)
        this.db.exec('COMMIT')
        return result
      } catch (e) {
        this.db.exec('ROLLBACK')
        throw e
      }
    })
    this.txQueue = run.catch(() => undefined)
    return run
  }
}

class PostgresAdapter implements DbAdapter {
  readonly driver = 'postgres' as const
  private pool: pg.Pool

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url })
  }

  async init() {
    for (const statement of SCHEMA_STATEMENTS) await this.pool.query(statement)
    await runMigrations(this)
  }

  private toPg(sql: string): string {
    let i = 1
    return sql.replace(/\?/g, () => `$${i++}`)
  }

  async query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    const r = await this.pool.query(this.toPg(sql), params)
    return r.rows as T[]
  }

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    await this.pool.query(this.toPg(sql), params)
  }

  async transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    const tx: DbAdapter = {
      driver: 'postgres',
      init: async () => undefined,
      transaction: (nested) => nested(tx),
      query: async <R = Row>(sql: string, params: unknown[] = []) => {
        const r = await client.query(this.toPg(sql), params)
        return r.rows as R[]
      },
      execute: async (sql: string, params: unknown[] = []) => { await client.query(this.toPg(sql), params) },
    }
    try {
      await client.query('BEGIN')
      const result = await fn(tx)
      await client.query('COMMIT')
      return result
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally {
      client.release()
    }
  }
}

export const db: DbAdapter = config.dbDriver === 'sqlite'
  ? new SqliteAdapter(config.databaseUrl)
  : new PostgresAdapter(config.databaseUrl)

export const dbDriver = config.dbDriver
