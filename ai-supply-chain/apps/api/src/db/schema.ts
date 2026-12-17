/** 统一 DDL：同时兼容 node:sqlite 与 PostgreSQL（用 TEXT 存 id/日期/JSON，INTEGER/REAL 数值）。 */
export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, username TEXT, name TEXT NOT NULL, role TEXT NOT NULL,
    scope TEXT NOT NULL, password TEXT NOT NULL, amount_permission INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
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
  `CREATE TABLE IF NOT EXISTS user_avatars (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL,
    preset_id TEXT NOT NULL, asset_type TEXT NOT NULL, primary_color TEXT NOT NULL, accent_color TEXT NOT NULL,
    hair_color TEXT NOT NULL, outfit_color TEXT NOT NULL, accessory TEXT NOT NULL,
    expression_set TEXT NOT NULL DEFAULT '[]', voice_enabled INTEGER NOT NULL DEFAULT 1,
    persona TEXT NOT NULL DEFAULT 'playful',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE (tenant_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_sessions (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, context TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agent_events (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, event_type TEXT NOT NULL,
    target_id TEXT, summary TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', occurred_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS playbook_scene_preferences (
    tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, scenes TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(tenant_id,user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_behavior_anomalies (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL,
    detail TEXT NOT NULL, status TEXT NOT NULL, occurrences INTEGER NOT NULL DEFAULT 1,
    confidence REAL NOT NULL DEFAULT 0.7, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS playbook_industry_preferences (
    tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, industry TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(tenant_id,user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_memories (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL,
    content TEXT NOT NULL, status TEXT NOT NULL, hit_count INTEGER NOT NULL DEFAULT 1,
    confidence REAL NOT NULL DEFAULT 0.5, source_event_ids TEXT NOT NULL DEFAULT '[]',
    occurred_at TEXT NOT NULL, expires_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS agent_confirmations (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, tool_name TEXT NOT NULL,
    args_digest TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'pending',
    expires_at TEXT NOT NULL, created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agent_plans (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, scenario TEXT NOT NULL,
    status TEXT NOT NULL, plan TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agent_drafts (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL,
    title TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agent_reports (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL,
    title TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS scheduled_job_runs (
    id TEXT PRIMARY KEY, job_name TEXT NOT NULL, status TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0,
    error TEXT, started_at TEXT NOT NULL, finished_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS job_locks (
    job_name TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sales_facts (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, sku_id TEXT NOT NULL,
    occurred_at TEXT NOT NULL, quantity INTEGER NOT NULL, amount REAL NOT NULL, synthetic INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS finance_metrics (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, period TEXT NOT NULL,
    period_key TEXT NOT NULL, quantity INTEGER NOT NULL, amount REAL NOT NULL, synthetic INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti TEXT PRIMARY KEY, expires_at TEXT NOT NULL, revoked_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS solution_evals (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, solution_id TEXT NOT NULL, score REAL NOT NULL,
    breakdown TEXT NOT NULL DEFAULT '{}', rule_version TEXT NOT NULL, created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_issues_tenant ON issues(tenant_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_tenant ON tasks(tenant_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_avatars_tenant_user ON user_avatars(tenant_id, user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_tenant_user ON agent_events(tenant_id, user_id, occurred_at)`,
  `CREATE INDEX IF NOT EXISTS idx_memories_tenant_user ON agent_memories(tenant_id, user_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_sales_tenant_time ON sales_facts(tenant_id, occurred_at)`,
  `CREATE INDEX IF NOT EXISTS idx_reports_tenant_user ON agent_reports(tenant_id, user_id, created_at)`,
]
