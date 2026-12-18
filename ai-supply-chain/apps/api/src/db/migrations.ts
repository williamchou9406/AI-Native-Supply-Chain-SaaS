import type { DbAdapter } from './index'

/** 演示组织树重置语句的标记：仅演示环境默认执行；生产默认保留，需显式 RESET_DEMO_ORG_TREE=1 才清空。 */
const DEMO_RESET_TAG = '-- demo-reset:'
const shouldResetDemoTree = () => {
  if (process.env.PRESERVE_ORG_TREE_ON_MIGRATE === '1') return false
  if (process.env.RESET_DEMO_ORG_TREE === '1') return true
  return process.env.NODE_ENV !== 'production'
}

/** 按版本顺序执行的小步迁移；DDL 新增表仍由 schema.ts 负责。 */
const MIGRATIONS: string[] = [
  'ALTER TABLE users ADD COLUMN username TEXT',
  'ALTER TABLE users ADD COLUMN amount_permission INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE user_avatars ADD COLUMN persona TEXT NOT NULL DEFAULT 'playful'",
  'DELETE FROM user_avatars WHERE id NOT IN (SELECT MAX(id) FROM user_avatars GROUP BY tenant_id, user_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_user_avatars_tenant_user ON user_avatars(tenant_id, user_id)',
  'ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE permission_points ADD COLUMN name TEXT NOT NULL DEFAULT ''",
  // Agent 助手为所有账号标配，不再作为可配置权限点
  "DELETE FROM role_permissions WHERE permission_code='agent.execute'",
  "DELETE FROM permission_points WHERE code='agent.execute'",
  "ALTER TABLE role_permissions ADD COLUMN scope_names TEXT NOT NULL DEFAULT '[]'",
  // 分层组织权限：角色/权限配置的可排序、隐藏与预设标记
  'ALTER TABLE permission_points ADD COLUMN is_preset INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE permission_points ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE permission_points ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0',
  // 权限按业务对象重构：地区/门店/人员/货品/指标 × 查看/管理；重置种子标记以写入新功能点
  "DELETE FROM role_permissions WHERE permission_code IN ('catalog.read','catalog.write','issues.read','issues.confirm','tasks.read','tasks.advance','shipment.read','reports.finance','admin.permissions','admin.connectors','playbook.read')",
  "DELETE FROM permission_points WHERE code IN ('catalog.read','catalog.write','issues.read','issues.confirm','tasks.read','tasks.advance','shipment.read','reports.finance','admin.permissions','admin.connectors','playbook.read')",
  "DELETE FROM org_seed_state WHERE kind='points'",
  // 负责人旧权限码映射到功能权限码（JSON 文本整串替换）
  "UPDATE node_assignees SET permission_codes=REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(permission_codes,'catalog.read','store.view'),'catalog.write','store.manage'),'issues.read','goods.view'),'issues.confirm','goods.manage'),'tasks.read','people.view') WHERE permission_codes LIKE '%catalog.%' OR permission_codes LIKE '%issues.%' OR permission_codes LIKE '%tasks.%'",
  // 演示环境：重建组织树以预置各部门负责人（下次加载时自动 bootstrap）
  `${DEMO_RESET_TAG} DELETE FROM node_assignees`,
  `${DEMO_RESET_TAG} DELETE FROM org_nodes`,
  // 权限矩阵中度增强：新增 ABAC 维度与敏感字段列（schema 已建列时重复执行会被忽略）
  'ALTER TABLE permission_points ADD COLUMN scope_dimensions TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE permission_points ADD COLUMN field_scope TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE role_permissions ADD COLUMN scope_dimensions TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE role_permissions ADD COLUMN field_scope TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE node_assignees ADD COLUMN scope_dimensions TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE node_assignees ADD COLUMN field_scope TEXT NOT NULL DEFAULT \'[]\'',
  // 新批次 seed：只补缺失的导出/审批权限与 PRD 四类新角色，不恢复用户已删除项
  "DELETE FROM org_seed_state WHERE kind='points-extended'",
  "DELETE FROM org_seed_state WHERE kind='roles-prd'",
  // 登录账号全局唯一：先清理历史重复（按 created_at 保留最早创建的真实账号，而非字典序最小的 UUID），
  // 再建唯一索引，杜绝检查-再插入竞争。
  "DELETE FROM users WHERE username IS NOT NULL AND id NOT IN (SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY username ORDER BY created_at ASC) AS rn FROM users WHERE username IS NOT NULL) WHERE rn=1)",
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username ON users(username)',

  // ---- P1-A 数据底座：F0 位置档案 ----
  'ALTER TABLE locations ADD COLUMN code TEXT',
  "ALTER TABLE locations ADD COLUMN org_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE locations ADD COLUMN temp_zones TEXT NOT NULL DEFAULT '[]'",
  'ALTER TABLE locations ADD COLUMN area REAL',
  "ALTER TABLE locations ADD COLUMN status TEXT NOT NULL DEFAULT '启用'",
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_tenant_code ON locations(tenant_id, code)',
  // ---- P1-A 数据底座：F1 商品主数据 ----
  'ALTER TABLE skus ADD COLUMN barcode TEXT',
  "ALTER TABLE skus ADD COLUMN category TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE skus ADD COLUMN brand TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE skus ADD COLUMN purchase_unit TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE skus ADD COLUMN storage_unit TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE skus ADD COLUMN sales_unit TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE skus ADD COLUMN conversion TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE skus ADD COLUMN shelf_life_days INTEGER',
  "ALTER TABLE skus ADD COLUMN temp_zone TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE skus ADD COLUMN supplier_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE skus ADD COLUMN status TEXT NOT NULL DEFAULT '启用'",
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_skus_tenant_code ON skus(tenant_id, code)',
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_skus_tenant_barcode ON skus(tenant_id, barcode)',
  // ---- P1-A 数据底座：批次 / 库存快照 / 销售事实 ----
  'ALTER TABLE batches ADD COLUMN produced_at TEXT',
  "ALTER TABLE batches ADD COLUMN status TEXT NOT NULL DEFAULT '启用'",
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_batches_sku_code ON batches(sku_id, code)',
  "ALTER TABLE snapshots ADD COLUMN stock_status TEXT NOT NULL DEFAULT '可售'",
  "ALTER TABLE snapshots ADD COLUMN bin_location TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE snapshots ADD COLUMN unit TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE snapshots ADD COLUMN import_batch_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE snapshots ADD COLUMN business_date TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE snapshots ADD COLUMN version INTEGER NOT NULL DEFAULT 1',
  'CREATE INDEX IF NOT EXISTS idx_snapshots_biz ON snapshots(location_id, sku_id, business_date)',
  "ALTER TABLE sales_facts ADD COLUMN record_type TEXT NOT NULL DEFAULT '销售'",
  "ALTER TABLE sales_facts ADD COLUMN unit TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE sales_facts ADD COLUMN version INTEGER NOT NULL DEFAULT 1',
  "ALTER TABLE sales_facts ADD COLUMN import_batch_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE sales_facts ADD COLUMN business_date TEXT NOT NULL DEFAULT ''",
  'CREATE INDEX IF NOT EXISTS idx_sales_facts_biz ON sales_facts(tenant_id, location_id, sku_id, business_date, record_type)',
  // ---- P1-A 数据底座：导入批次溯源字段 ----
  "ALTER TABLE import_batches ADD COLUMN template_type TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE import_batches ADD COLUMN operator_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE import_batches ADD COLUMN operator_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE import_batches ADD COLUMN file_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE import_batches ADD COLUMN file_hash TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE import_batches ADD COLUMN status TEXT NOT NULL DEFAULT 'accepted'",
  "ALTER TABLE import_batches ADD COLUMN notice TEXT NOT NULL DEFAULT ''",

  // ---- P2 用户权限：品类范围与字段级敏感数据 ----
  "ALTER TABLE role_permissions ADD COLUMN category_scope TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE node_assignees ADD COLUMN category_scope TEXT NOT NULL DEFAULT '[]'",
  'ALTER TABLE skus ADD COLUMN purchase_cost REAL',
  'ALTER TABLE skus ADD COLUMN supplier_quote REAL',
  'ALTER TABLE skus ADD COLUMN contract_price REAL',
  // 演示数据：为既有种子 SKU 补齐合成成本/报价/合同价，用于字段级权限验证（synthetic 演示值）
  'UPDATE skus SET purchase_cost=COALESCE(purchase_cost, 12.5), supplier_quote=COALESCE(supplier_quote, 14.0), contract_price=COALESCE(contract_price, 15.0)',

  // ---- P4 人-场-货：业态、人员编制与节日时段模拟数据 ----
  "ALTER TABLE locations ADD COLUMN industry TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE locations ADD COLUMN staff_count INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE skus ADD COLUMN industry TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE shipments ADD COLUMN industry TEXT NOT NULL DEFAULT ''",
  "UPDATE locations SET industry='supermarket', staff_count=CASE WHEN type='store' THEN 8 ELSE 12 END WHERE industry=''",
  "UPDATE skus SET industry='supermarket' WHERE industry=''",
  "UPDATE shipments SET industry='supermarket' WHERE industry=''",
  // P4 依据泛化为通用节假日时段：清理模拟数据中的具体节日名称（仅作用于 SIM- 模拟记录）
  "UPDATE skus SET name=REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(name,'圣诞',''),'跨年',''),'元旦',''),'节日',''),'热红酒','热饮') WHERE code LIKE 'SIM-%'",
  "UPDATE skus SET category='时段套餐' WHERE code LIKE 'SIM-%' AND category='节日套餐'",
  "UPDATE shipments SET sku=REPLACE(REPLACE(REPLACE(sku,'圣诞',''),'跨年',''),'元旦','') WHERE code LIKE 'SIM-%'",
  // 内容页改版：多商品运单 items JSON（兼容旧运单自动回退单商品）
  "ALTER TABLE shipments ADD COLUMN items TEXT NOT NULL DEFAULT '[]'",
  // 数据一致性修复：历史业务日期回填、仓库范围文案迁移与旧种子商品主数据补全（保证标准导出可直接回导）
  "UPDATE snapshots SET business_date=substr(captured_at,1,10) WHERE (business_date IS NULL OR business_date='') AND captured_at IS NOT NULL AND captured_at<>''",
  "UPDATE sales_facts SET business_date=substr(occurred_at,1,10) WHERE (business_date IS NULL OR business_date='') AND occurred_at IS NOT NULL AND occurred_at<>''",
  "UPDATE users SET scope=REPLACE(scope,'杭州仓 A','杭州仓甲') WHERE scope LIKE '%杭州仓 A%'",
  "UPDATE skus SET category='其他' WHERE category IS NULL OR category=''",
  "UPDATE skus SET temp_zone='常温' WHERE temp_zone IS NULL OR temp_zone=''",
  "UPDATE skus SET purchase_unit=COALESCE(NULLIF(unit,''),'件') WHERE purchase_unit IS NULL OR purchase_unit=''",
  "UPDATE skus SET storage_unit=COALESCE(NULLIF(unit,''),'件') WHERE storage_unit IS NULL OR storage_unit=''",
  "UPDATE skus SET sales_unit=COALESCE(NULLIF(unit,''),'件') WHERE sales_unit IS NULL OR sales_unit=''",
  "UPDATE skus SET conversion='1 ' || COALESCE(NULLIF(purchase_unit,''),'件') || '=1 ' || COALESCE(NULLIF(sales_unit,''),'件') WHERE conversion IS NULL OR conversion=''",
  // 品牌门户：页面调色板
  "ALTER TABLE tenant_portals ADD COLUMN brand_palette TEXT NOT NULL DEFAULT 'classic'",
  // 品牌门户：自定义调色板与自定义页面风格
  "ALTER TABLE tenant_portals ADD COLUMN custom_palette TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE tenant_portals ADD COLUMN custom_style TEXT NOT NULL DEFAULT '{}'",
  // 高频查询索引：撤销令牌按过期时间清理、审计按租户+时间查询、任务按租户+状态查询。
  'CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expires_at)',
  'CREATE INDEX IF NOT EXISTS idx_audit_records_tenant_time ON audit_records(tenant_id, occurred_at)',
  'CREATE INDEX IF NOT EXISTS idx_tasks_tenant_status ON tasks(tenant_id, status)',
]

function isAlreadyApplied(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /duplicate column|already exists/i.test(message)
}

/** 演示树重置语句在生产可跳过；其余语句正常执行。 */
function shouldRun(statement: string) {
  return !statement.startsWith(DEMO_RESET_TAG) || shouldResetDemoTree()
}

function stripTag(statement: string) {
  return statement.startsWith(DEMO_RESET_TAG) ? statement.slice(DEMO_RESET_TAG.length).trim() : statement
}

export async function runMigrations(db: DbAdapter) {
  if (db.driver === 'sqlite') {
    const rows = await db.query<{ user_version: number }>('PRAGMA user_version')
    const current = Number(rows[0]?.user_version || 0)
    for (let index = current; index < MIGRATIONS.length; index += 1) {
      if (!shouldRun(MIGRATIONS[index])) continue
      try {
        await db.execute(stripTag(MIGRATIONS[index]))
      } catch (error) {
        if (!isAlreadyApplied(error)) throw error
      }
    }
    if (current < MIGRATIONS.length) {
      await db.execute(`PRAGMA user_version = ${MIGRATIONS.length}`)
    }
    return
  }

  await db.execute('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)')
  const rows = await db.query<{ version: number }>('SELECT MAX(version) AS version FROM schema_migrations')
  const current = Number(rows[0]?.version || 0)
  for (let index = current; index < MIGRATIONS.length; index += 1) {
    if (shouldRun(MIGRATIONS[index])) {
      try {
        await db.execute(stripTag(MIGRATIONS[index]))
      } catch (error) {
        if (!isAlreadyApplied(error)) throw error
      }
    }
    await db.execute('INSERT INTO schema_migrations(version) VALUES(?)', [index + 1])
  }
}
