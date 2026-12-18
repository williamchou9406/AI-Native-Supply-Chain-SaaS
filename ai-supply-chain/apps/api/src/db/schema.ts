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
    eta TEXT NOT NULL, status TEXT NOT NULL, temperature REAL, checkpoints TEXT NOT NULL DEFAULT '[]',
    items TEXT NOT NULL DEFAULT '[]', synthetic INTEGER NOT NULL DEFAULT 1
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
  `CREATE TABLE IF NOT EXISTS planning_param_profiles (
    tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, industry TEXT NOT NULL,
    params_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL,
    PRIMARY KEY(tenant_id,user_id,industry)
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

  // ---- P1-A 数据底座：第一批 F0–F5 标准对象与录入溯源 ----
  `CREATE TABLE IF NOT EXISTS inbound_orders (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, doc_no TEXT NOT NULL, doc_type TEXT NOT NULL,
    supplier_or_source TEXT NOT NULL, sku_id TEXT NOT NULL, order_qty REAL NOT NULL,
    unit TEXT NOT NULL DEFAULT '', ordered_at TEXT NOT NULL, expected_at TEXT NOT NULL,
    status TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'manual_form', import_batch_id TEXT NOT NULL DEFAULT '',
    synthetic INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_inbound_orders_tenant_doc ON inbound_orders(tenant_id, doc_no)`,
  `CREATE TABLE IF NOT EXISTS receipt_records (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, receipt_no TEXT NOT NULL, related_doc_no TEXT NOT NULL DEFAULT '',
    location_id TEXT NOT NULL, sku_id TEXT NOT NULL, batch_code TEXT NOT NULL DEFAULT '', expiry_at TEXT NOT NULL DEFAULT '',
    expected_qty REAL NOT NULL, received_qty REAL NOT NULL, unit TEXT NOT NULL DEFAULT '',
    diff_type TEXT NOT NULL DEFAULT '无', received_at TEXT NOT NULL, receiver TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '待复核', reviewed_by TEXT NOT NULL DEFAULT '', reviewed_at TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'manual_form',
    import_batch_id TEXT NOT NULL DEFAULT '', synthetic INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_records_tenant_no ON receipt_records(tenant_id, receipt_no)`,
  `CREATE TABLE IF NOT EXISTS receipt_exceptions (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, receipt_id TEXT NOT NULL, receipt_no TEXT NOT NULL,
    location_id TEXT NOT NULL, sku_id TEXT NOT NULL, diff_type TEXT NOT NULL,
    expected_qty REAL NOT NULL, received_qty REAL NOT NULL, status TEXT NOT NULL DEFAULT '待复核',
    resolved_by TEXT NOT NULL DEFAULT '', resolved_at TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS import_rows (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, batch_id TEXT NOT NULL, row_no INTEGER NOT NULL,
    raw_payload TEXT NOT NULL DEFAULT '{}', normalized TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL, errors TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS import_files (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, batch_id TEXT NOT NULL, file_name TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0, sha256 TEXT NOT NULL,
    content_base64 TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS data_recheck_diffs (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, job_run_id TEXT NOT NULL DEFAULT '',
    object_type TEXT NOT NULL, object_key TEXT NOT NULL, diff_type TEXT NOT NULL,
    before_json TEXT NOT NULL DEFAULT 'null', after_json TEXT NOT NULL DEFAULT 'null',
    status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL,
    resolved_by TEXT NOT NULL DEFAULT '', resolved_at TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_receipt_records_tenant_loc ON receipt_records(tenant_id, location_id)`,
  `CREATE INDEX IF NOT EXISTS idx_receipt_exc_tenant_status ON receipt_exceptions(tenant_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_import_rows_batch ON import_rows(batch_id)`,
  `CREATE INDEX IF NOT EXISTS idx_import_files_batch ON import_files(batch_id)`,
  `CREATE INDEX IF NOT EXISTS idx_recheck_tenant_status ON data_recheck_diffs(tenant_id, status)`,

  // ---- P1-B/C 沙箱映射层、连接器与同步/复核 ----
  `CREATE TABLE IF NOT EXISTS connectors (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, domain TEXT NOT NULL,
    vendor TEXT NOT NULL, protocol TEXT NOT NULL DEFAULT 'api', direction TEXT NOT NULL DEFAULT 'read',
    environment TEXT NOT NULL DEFAULT 'sandbox', status TEXT NOT NULL DEFAULT 'connected',
    config_json TEXT NOT NULL DEFAULT '{}', credentials_ref TEXT NOT NULL DEFAULT '',
    cursor TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
    last_sync_at TEXT, last_full_sync_at TEXT, last_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS raw_records (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, connector_id TEXT NOT NULL,
    source_system TEXT NOT NULL, object_type TEXT NOT NULL, external_id TEXT NOT NULL DEFAULT '',
    event_id TEXT NOT NULL DEFAULT '', payload TEXT NOT NULL DEFAULT '{}',
    business_time TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL,
    environment TEXT NOT NULL DEFAULT 'sandbox', synthetic INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending', error TEXT NOT NULL DEFAULT '',
    import_batch_id TEXT NOT NULL DEFAULT '', processed_at TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_raw_records_event ON raw_records(tenant_id, connector_id, event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_raw_records_connector_status ON raw_records(connector_id, status)`,
  `CREATE TABLE IF NOT EXISTS field_mappings (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, connector_id TEXT NOT NULL, object_type TEXT NOT NULL,
    external_field TEXT NOT NULL, internal_field TEXT NOT NULL,
    transform TEXT NOT NULL DEFAULT 'direct', transform_config TEXT NOT NULL DEFAULT '{}',
    sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE (tenant_id, connector_id, object_type, external_field)
  )`,
  `CREATE TABLE IF NOT EXISTS value_mappings (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, connector_id TEXT NOT NULL, object_type TEXT NOT NULL,
    field_name TEXT NOT NULL, external_value TEXT NOT NULL, internal_value TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (tenant_id, connector_id, object_type, field_name, external_value)
  )`,
  `CREATE TABLE IF NOT EXISTS external_id_bindings (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, connector_id TEXT NOT NULL,
    entity_type TEXT NOT NULL, external_id TEXT NOT NULL, internal_id TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE (tenant_id, connector_id, entity_type, external_id)
  )`,
  `CREATE TABLE IF NOT EXISTS mapping_versions (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, connector_id TEXT NOT NULL, object_type TEXT NOT NULL,
    version TEXT NOT NULL, snapshot TEXT NOT NULL DEFAULT '{}', operator_name TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS connector_sync_runs (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, connector_id TEXT NOT NULL, mode TEXT NOT NULL,
    status TEXT NOT NULL, fetched INTEGER NOT NULL DEFAULT 0, accepted INTEGER NOT NULL DEFAULT 0,
    rejected INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '', started_at TEXT NOT NULL, finished_at TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS recheck_snapshots (
    id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, object_type TEXT NOT NULL,
    snapshot_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_field_mappings_connector ON field_mappings(connector_id, object_type)`,
  `CREATE INDEX IF NOT EXISTS idx_value_mappings_connector ON value_mappings(connector_id, object_type)`,
  `CREATE INDEX IF NOT EXISTS idx_bindings_connector ON external_id_bindings(connector_id, entity_type)`,
  `CREATE INDEX IF NOT EXISTS idx_mapping_versions_connector ON mapping_versions(connector_id, object_type)`,
  `CREATE INDEX IF NOT EXISTS idx_sync_runs_connector ON connector_sync_runs(connector_id, started_at)`,
  `CREATE INDEX IF NOT EXISTS idx_recheck_snapshots_tenant ON recheck_snapshots(tenant_id, created_at)`,

  // ---- 系统设置：品牌与专属门户、连接器接口文档 ----
  `CREATE TABLE IF NOT EXISTS tenant_portals (
    tenant_id TEXT PRIMARY KEY, brand_name TEXT NOT NULL DEFAULT '', module_title TEXT NOT NULL DEFAULT '品牌与专属门户',
    logo_mark TEXT NOT NULL DEFAULT '', logo_image TEXT NOT NULL DEFAULT '', brand_color TEXT NOT NULL DEFAULT '#6A5BD8',
    brand_palette TEXT NOT NULL DEFAULT 'classic', custom_palette TEXT NOT NULL DEFAULT '[]', custom_style TEXT NOT NULL DEFAULT '{}',
    tagline TEXT NOT NULL DEFAULT '', login_style TEXT NOT NULL DEFAULT 'classic',
    portal_domain TEXT NOT NULL DEFAULT '', portal_slug TEXT NOT NULL DEFAULT 'default',
    oss_entry_url TEXT NOT NULL DEFAULT '', allowed_origins TEXT NOT NULL DEFAULT '[]',
    updated_by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS connector_docs (
    connector_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
    source_name TEXT NOT NULL DEFAULT '', raw_text TEXT NOT NULL DEFAULT '',
    parsed_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL
  )`,
]
