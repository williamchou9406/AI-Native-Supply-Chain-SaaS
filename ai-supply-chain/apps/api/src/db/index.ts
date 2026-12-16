import { createRequire } from 'node:module'
import pg from 'pg'
const require = createRequire(import.meta.url)
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')
import { config } from '../config'
import { SCHEMA_STATEMENTS } from './schema'

export type Row = Record<string, unknown>

export interface DbAdapter {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>
  execute(sql: string, params?: unknown[]): Promise<void>
  init(): Promise<void>
}

class SqliteAdapter implements DbAdapter {
  private db: DatabaseSync

  constructor(file: string) {
    const realPath = file.replace(/^file:/, '')
    this.db = new DatabaseSync(realPath)
  }

  async init() { SCHEMA_STATEMENTS.forEach((s) => this.db.exec(s)) }

  async query<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as (string | number | bigint | null)[])) as T[]
  }

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    this.db.prepare(sql).run(...(params as (string | number | bigint | null)[]))
  }
}

class PostgresAdapter implements DbAdapter {
  private pool: pg.Pool

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url })
  }

  async init() {
    SCHEMA_STATEMENTS.forEach((s) => this.pool.query(s))
  }

  private toPg(sql: string): string {
    let i = 1
    return sql.replace(/\?/g, () => `$${i++}`)
  }

  async query<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    const r = await this.pool.query(this.toPg(sql), params)
    return r.rows as T[]
  }

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    await this.pool.query(this.toPg(sql), params)
  }
}

export const db: DbAdapter = config.dbDriver === 'sqlite'
  ? new SqliteAdapter(config.databaseUrl)
  : new PostgresAdapter(config.databaseUrl)

export const dbDriver = config.dbDriver
