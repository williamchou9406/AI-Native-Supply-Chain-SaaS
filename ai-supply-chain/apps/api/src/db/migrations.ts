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
  // 登录账号全局唯一：先清理历史重复（保留最早创建的），再建唯一索引，杜绝检查-再插入竞争。
  "DELETE FROM users WHERE username IS NOT NULL AND id NOT IN (SELECT MIN(id) FROM users WHERE username IS NOT NULL GROUP BY username)",
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username ON users(username)',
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
