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

  // ---- 细粒度权限与组织架构 ----
  `CREATE TABLE IF NOT EXISTS permission_points (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL, module TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL, data_scope TEXT NOT NULL DEFAULT 'own', sensitive INTEGER NOT NULL DEFAULT 0,
    scope_dimensions TEXT NOT NULL DEFAULT '[]', field_scope TEXT NOT NULL DEFAULT '[]',
    description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
    UNIQUE (tenant_id, code)
  )`,
  `CREATE TABLE IF NOT EXISTS role_permissions (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, role TEXT NOT NULL, permission_code TEXT NOT NULL,
    data_scope TEXT NOT NULL DEFAULT 'own', scope_names TEXT NOT NULL DEFAULT '[]',
    scope_dimensions TEXT NOT NULL DEFAULT '[]', field_scope TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL,
    UNIQUE (tenant_id, role, permission_code)
  )`,
  `CREATE TABLE IF NOT EXISTS scenario_grants (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, scene TEXT NOT NULL,
    industry TEXT NOT NULL, permission_codes TEXT NOT NULL DEFAULT '[]', role TEXT NOT NULL DEFAULT '',
    effective_from TEXT NOT NULL, effective_to TEXT NOT NULL, auto_revoke INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS oa_connectors (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, provider TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'disconnected', credentials_ref TEXT NOT NULL DEFAULT '',
    callback_path TEXT NOT NULL DEFAULT '', last_sync_at TEXT, error TEXT, updated_at TEXT NOT NULL,
    UNIQUE (tenant_id, provider)
  )`,
  `CREATE TABLE IF NOT EXISTS org_snapshots (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, provider TEXT NOT NULL, kind TEXT NOT NULL,
    external_id TEXT NOT NULL, external_name TEXT NOT NULL, parent_external_id TEXT,
    synced_at TEXT NOT NULL, raw TEXT NOT NULL DEFAULT '{}',
    UNIQUE (tenant_id, provider, external_id)
  )`,
  `CREATE TABLE IF NOT EXISTS org_mappings (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, provider TEXT NOT NULL,
    external_role TEXT NOT NULL, internal_role TEXT NOT NULL, scope TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (tenant_id, provider, external_role)
  )`,

  // ---- 分层组织权限体系 ----
  `CREATE TABLE IF NOT EXISTS org_nodes (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL,
    parent_id TEXT, kind TEXT NOT NULL, name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'standard', external_id TEXT NOT NULL DEFAULT '',
    location_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS node_assignees (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, node_id TEXT NOT NULL, user_id TEXT NOT NULL,
    is_primary INTEGER NOT NULL DEFAULT 0, role TEXT NOT NULL,
    data_scope TEXT NOT NULL DEFAULT 'own', scope_names TEXT NOT NULL DEFAULT '[]',
    scope_dimensions TEXT NOT NULL DEFAULT '[]', field_scope TEXT NOT NULL DEFAULT '[]',
    permission_codes TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE (tenant_id, node_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS region_groups (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE (tenant_id, name)
  )`,
  `CREATE TABLE IF NOT EXISTS region_members (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, group_id TEXT NOT NULL,
    city_name TEXT NOT NULL, created_at TEXT NOT NULL,
    UNIQUE (tenant_id, group_id, city_name)
  )`,
  `CREATE TABLE IF NOT EXISTS org_role_configs (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, role TEXT NOT NULL,
    is_preset INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE (tenant_id, role)
  )`,
  `CREATE TABLE IF NOT EXISTS org_seed_state (
    tenant_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id, kind)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_role_perms_tenant_role ON role_permissions(tenant_id, role)`,
  `CREATE INDEX IF NOT EXISTS idx_scenario_grants_tenant ON scenario_grants(tenant_id, enabled)`,
  `CREATE INDEX IF NOT EXISTS idx_org_snapshots_tenant_provider ON org_snapshots(tenant_id, provider)`,
  `CREATE INDEX IF NOT EXISTS idx_org_nodes_tenant_parent ON org_nodes(tenant_id, parent_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_assignees_tenant_node ON node_assignees(tenant_id, node_id)`,
  `CREATE INDEX IF NOT EXISTS idx_assignees_tenant_user ON node_assignees(tenant_id, user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_region_members_tenant_group ON region_members(tenant_id, group_id)`,
]
