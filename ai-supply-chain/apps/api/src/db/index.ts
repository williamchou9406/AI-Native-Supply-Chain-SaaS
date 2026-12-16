import { createRequire } from 'node:module'
import pg from 'pg'
const require = createRequire(import.meta.url)
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')
import { config } from '../config'
import { SCHEMA_STATEMENTS } from './schema'

export type Row = Record<string, unknown>

export interface DbAdapter {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>
  execute(sql: string, params?: unknown[]): Promise<void>
  init(): Promise<void>
  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T>
}

class SqliteAdapter implements DbAdapter {
  private db: InstanceType<typeof DatabaseSync>

  constructor(file: string) {
    const realPath = file.replace(/^file:/, '')
    this.db = new DatabaseSync(realPath)
  }

  async init() { SCHEMA_STATEMENTS.forEach((s) => this.db.exec(s)) }

  async query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as (string | number | bigint | null)[])) as T[]
  }

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    this.db.prepare(sql).run(...(params as (string | number | bigint | null)[]))
  }

  async transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    this.db.exec('BEGIN')
    try {
      const result = await fn(this)
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
}

class PostgresAdapter implements DbAdapter {
  private pool: pg.Pool

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url })
  }

  async init() {
    await Promise.all(SCHEMA_STATEMENTS.map((s) => this.pool.query(s)))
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
