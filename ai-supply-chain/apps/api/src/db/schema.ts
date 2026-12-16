/** 统一 DDL：同时兼容 node:sqlite 与 PostgreSQL（用 TEXT 存 id/日期/JSON，INTEGER/REAL 数值）。 */
export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, username TEXT, name TEXT NOT NULL, role TEXT NOT NULL,
    scope TEXT NOT NULL, password TEXT NOT NULL, created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS locations (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS skus (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS batches (
    id TEXT PRIMARY KEY, sku_id TEXT NOT NULL, code TEXT NOT NULL, expiry_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS snapshots (
    id TEXT PRIMARY KEY, sku_id TEXT NOT NULL, location_id TEXT NOT NULL, batch_id TEXT,
    quantity INTEGER NOT NULL, available INTEGER NOT NULL, locked INTEGER NOT NULL DEFAULT 0,
    in_transit INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL, captured_at TEXT NOT NULL, synthetic INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS issues (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, sku_id TEXT,
    level TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, root_cause TEXT NOT NULL,
    confidence REAL NOT NULL, metrics TEXT NOT NULL, rule_version TEXT NOT NULL,
    detected_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open'
  )`,
  `CREATE TABLE IF NOT EXISTS solutions (
    id TEXT PRIMARY KEY, issue_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
    description TEXT NOT NULL, eta TEXT NOT NULL, quantities TEXT NOT NULL, synthetic INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, issue_id TEXT NOT NULL UNIQUE, solution_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', approver_id TEXT, approver_name TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, receipt_refs TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS shipments (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL, from_loc TEXT NOT NULL, to_loc TEXT NOT NULL,
    sku TEXT NOT NULL, quantity INTEGER NOT NULL, progress INTEGER NOT NULL DEFAULT 0,
    eta TEXT NOT NULL, status TEXT NOT NULL, temperature REAL, checkpoints TEXT NOT NULL DEFAULT '[]', synthetic INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS import_batches (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, batch_no TEXT NOT NULL, source_type TEXT NOT NULL,
    row_count INTEGER NOT NULL, accepted INTEGER NOT NULL, rejected INTEGER NOT NULL,
    mapping_version TEXT NOT NULL, errors TEXT NOT NULL DEFAULT '[]', imported_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS audit_records (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, actor_id TEXT, actor TEXT NOT NULL,
    action TEXT NOT NULL, target TEXT NOT NULL, occurred_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_issues_tenant ON issues(tenant_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_tenant ON tasks(tenant_id, status)`,
]
