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
  /** 所有数据库操作共用一个串行队列：保证事务 BEGIN..COMMIT 之间不会插入其他请求的操作。 */
  private opQueue: Promise<unknown> = Promise.resolve()

  constructor(file: string) {
    const realPath = file.replace(/^file:/, '')
    this.db = new DatabaseSync(realPath)
    // 外键约束默认关闭，显式开启以维护引用完整性。
    this.db.exec('PRAGMA foreign_keys = ON')
  }

  private enqueue<T>(task: () => Promise<T> | T): Promise<T> {
    const run = this.opQueue.then(task, task)
    this.opQueue = run.then(() => undefined, () => undefined)
    return run
  }

  /** 直接同步执行，不排队——仅在事务已持有队列锁时通过 tx 适配器调用。 */
  private querySync<T>(sql: string, params: unknown[]): T[] {
    return this.db.prepare(sql).all(...(params as (string | number | bigint | null)[])) as T[]
  }
  private executeSync(sql: string, params: unknown[]): void {
    this.db.prepare(sql).run(...(params as (string | number | bigint | null)[]))
  }

  async init() {
    SCHEMA_STATEMENTS.forEach((s) => this.db.exec(s))
    await runMigrations(this)
  }

  async query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.enqueue(() => this.querySync<T>(sql, params))
  }

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    return this.enqueue(() => this.executeSync(sql, params))
  }

  async transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      this.db.exec('BEGIN IMMEDIATE')
      // tx 直接同步执行（队列已被本事务占用），确保 fn 内所有语句都在本事务连接上、
      // 且期间不会有其他请求的操作插入。
      const tx: DbAdapter = {
        driver: 'sqlite',
        init: async () => undefined,
        // 嵌套事务复用当前事务（SAVEPOINT 语义由调用方避免；这里直接透传以保持原子性）。
        transaction: (nested) => nested(tx),
        query: async <R = Row>(sql: string, params: unknown[] = []) => this.querySync<R>(sql, params),
        execute: async (sql: string, params: unknown[] = []) => { this.executeSync(sql, params) },
      }
      try {
        const result = await fn(tx)
        this.db.exec('COMMIT')
        return result
      } catch (e) {
        this.db.exec('ROLLBACK')
        throw e
      }
    })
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

  /** 将 ? 占位符转换为 $n，跳过单引号/双引号字符串与 SQL 注释内的 ?，避免误替换字面量。 */
  private toPg(sql: string): string {
    let i = 1
    let out = ''
    let pos = 0
    while (pos < sql.length) {
      const ch = sql[pos]
      if (ch === "'" || ch === '"') {
        const quote = ch
        const end = sql.indexOf(quote, pos + 1)
        const stop = end === -1 ? sql.length : end + 1
        out += sql.slice(pos, stop)
        pos = stop
        continue
      }
      if (ch === '-' && sql[pos + 1] === '-') {
        const end = sql.indexOf('\n', pos)
        const stop = end === -1 ? sql.length : end
        out += sql.slice(pos, stop)
        pos = stop
        continue
      }
      if (ch === '?') { out += `$${i++}`; pos += 1; continue }
      out += ch
      pos += 1
    }
    return out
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
