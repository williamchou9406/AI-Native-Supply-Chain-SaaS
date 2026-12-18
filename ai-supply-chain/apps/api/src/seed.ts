import { db } from './db'
import { config } from './config'
import { pathToFileURL } from 'node:url'
import { seedPlanningSimulation } from './modules/planning/simulationSeed'
import { seedSandboxConnectors } from './modules/connectors/seedConnectors'

function id() { return crypto.randomUUID() }

const SEED_PASSWORD_KEYS = [
  'SEED_ADMIN_PASSWORD', 'SEED_USER_PASSWORD', 'SEED_MANAGER_PASSWORD',
  'SEED_CITY_MANAGER_PASSWORD', 'SEED_PLANNER_PASSWORD', 'SEED_WAREHOUSE_PASSWORD',
] as const

const SEED_PASSWORD_DEFAULTS: Record<(typeof SEED_PASSWORD_KEYS)[number], string> = {
  SEED_ADMIN_PASSWORD: 'Admin@123456',
  SEED_USER_PASSWORD: 'User@123456',
  SEED_MANAGER_PASSWORD: 'demo1234',
  SEED_CITY_MANAGER_PASSWORD: 'demo1234',
  SEED_PLANNER_PASSWORD: 'demo1234',
  SEED_WAREHOUSE_PASSWORD: 'demo1234',
}

function resolveSeedPasswords(): string[] {
  if (config.isProduction) {
    const missing = SEED_PASSWORD_KEYS.filter((key) => !process.env[key])
    if (missing.length) {
      throw new Error(`生产环境必须设置全部 SEED_*_PASSWORD 环境变量才能初始化账号，缺少：${missing.join(', ')}`)
    }
  }
  return SEED_PASSWORD_KEYS.map((key) => process.env[key] || SEED_PASSWORD_DEFAULTS[key])
}

/** 惰性求值：仅在真正创建种子账号时才解析密码，避免生产用已有库启动时被强制要求配置 SEED_* 而崩溃。 */
function getSeedPasswords(): string[] {
  return resolveSeedPasswords()
}

export async function seed() {
  await migrateLegacyScopes()

  const existing = await db.query('SELECT id FROM tenants LIMIT 1')
  if (existing.length === 0) {
    await seedFullDatabase()
  } else {
    await ensureAccounts()
  }
  await seedFinanceFacts()
  await seedPlanningSimulation()
  const tenants = await db.query<{ id: string }>('SELECT id FROM tenants ORDER BY created_at LIMIT 1')
  if (tenants.length) {
    await markInitialData(tenants[0].id)
    await seedSandboxConnectors(tenants[0].id)
  }
}

export async function markInitialData(tenantId: string): Promise<void> {
  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO org_seed_state(tenant_id,kind,created_at) VALUES(?,?,?)
     ON CONFLICT(tenant_id,kind) DO UPDATE SET created_at=excluded.created_at`,
    [tenantId, 'initial-data', now],
  )
}

async function migrateLegacyScopes() {
  const rows = await db.query<{ id: string; scope: string }>(
    "SELECT id,scope FROM users WHERE role=? AND scope LIKE '本城%'", ['城市经理'],
  )
  for (const row of rows) {
    if (/[\u4e00-\u9fa5]{2}市/.test(row.scope)) continue
    const scope = `${config.defaultCity}市 · ${row.scope}`.replace(/\s+/g, ' ').trim()
    await db.execute('UPDATE users SET scope=? WHERE id=?', [scope, row.id])
  }
}

async function ensureAccounts(targetTenantId?: string) {
  const bcrypt = await import('bcryptjs')
  const tenantRows = await db.query('SELECT id FROM tenants LIMIT 1')
  const tenantId = targetTenantId || (tenantRows[0].id as string)
  const accounts = [
    ['admin', '系统管理员', '系统管理员', '全租户 · 连接器 / 映射 / 权限 / 审计', getSeedPasswords()[0]],
    ['user', '普通用户', '店长', '杭州龙翔桥店 · 只读分析 + 本店调货申请', getSeedPasswords()[1]],
  ]
  for (const [username, name, role, scope, pwd] of accounts) {
    const exists = await db.query('SELECT id FROM users WHERE username=?', [username])
    if (exists.length === 0) {
      await db.execute('INSERT INTO users(id,tenant_id,username,name,role,scope,password,created_at) VALUES(?,?,?,?,?,?,?,?)',
        [id(), tenantId, username, name, role, scope, bcrypt.default.hashSync(pwd, 10), new Date().toISOString()])
    }
  }
  console.log('演示账号已就绪：admin、user（密码由环境变量或演示默认值设置）')
}

async function seedFullDatabase() {
  const tenantId = id()
  await db.execute('INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)', [tenantId, 'AI Native 供应链演示租户', new Date().toISOString()])

  const users = [
    ['manager_li', '店长', '李伟', '杭州龙翔桥店 · 本店全量 + 相邻店库存摘要', getSeedPasswords()[2]],
    ['city_zhang', '城市经理', '张敏', '杭州市 · 本城门店 + 前置仓 + 区域仓 · 跨店直批', getSeedPasswords()[3]],
    ['planner_wang', '供应链计划', '王芳', '全市库存 + 在途 + 供应商可供', getSeedPasswords()[4]],
    ['warehouse_chen', '仓库主管', '陈刚', '杭州仓甲 · 库位 / 批次 / 月台', getSeedPasswords()[5]],
  ]
  const bcrypt = await import('bcryptjs')
  for (const [username, role, name, scope, pwd] of users) {
    await db.execute('INSERT INTO users(id,tenant_id,username,name,role,scope,password,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [id(), tenantId, username, name, role, scope, bcrypt.default.hashSync(pwd, 10), new Date().toISOString()])
  }

  await seedInitialBusinessData(tenantId)
  await ensureAccounts(tenantId)
  await db.execute("UPDATE users SET amount_permission=1 WHERE role IN ('城市经理','供应链计划','系统管理员')")
  console.log(`Seed 完成：租户 ${tenantId}，${users.length} 用户，6 场地，5 SKU，3 预警，3 运单`)
}

/** 为指定租户生成第一批全量初始业务数据（位置、商品、批次、库存、预警与运单）。 */
export async function seedInitialBusinessData(tenantId: string): Promise<{ locations: number; skus: number; issues: number; shipments: number }> {
  const locations = [
    ['杭州龙翔桥店', 'store'], ['宁波鼓楼店', 'store'], ['深圳南山店', 'store'],
    ['杭州仓甲', 'warehouse'], ['华东仓', 'warehouse'], ['前置仓·城东', 'front'],
  ]
  const locIds: Record<string, string> = {}
  for (const [name, type] of locations) {
    const lid = id()
    locIds[name] = lid
    await db.execute(
      `INSERT INTO locations(id,tenant_id,name,type,code,org_name,temp_zones,status,industry,staff_count) VALUES(?,?,?,?,?,?,?,?,?,?)`,
      [lid, tenantId, name, type, `SEED-${Object.keys(locIds).length}`, '华东大区', JSON.stringify(['常温', '冷藏']), '启用', 'supermarket', type === 'store' ? 8 : 12],
    )
  }

  const skus = [
    ['SKU-88213', '常温乳品', '常温乳品', '常温', 180],
    ['SKU-77120', '冷藏奶酪', '冷藏乳品', '冷藏', 45],
    ['SKU-66301', '冷冻牛肉', '冷冻食品', '冷冻', 120],
    ['SKU-55190', '短保面包', '烘焙/短保', '常温', 3],
    ['SKU-88301', '替代品乳品', '常温乳品', '常温', 180],
  ]
  const skuIds: Record<string, string> = {}
  for (const [index, [code, name, category, tempZone, shelfLife]] of skus.entries()) {
    const sid = id()
    skuIds[code] = sid
    await db.execute(
      `INSERT INTO skus(id,tenant_id,code,name,unit,category,temp_zone,shelf_life_days,purchase_cost,supplier_quote,contract_price,status,industry,
        purchase_unit,storage_unit,sales_unit,conversion,brand,supplier_name)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [sid, tenantId, code, name, '件', category, tempZone, shelfLife, 10 + index * 2.5, 11.5 + index * 2.5, 12.8 + index * 2.5, '启用', 'supermarket',
        '箱', '件', '件', '1 箱=1 件', '', ''],
    )
  }

  const snapshots = [
    ['SKU-88213', '杭州龙翔桥店', 46, 46, 0, 0, 180],
    ['SKU-77120', '杭州仓甲', 128, 128, 0, 0, 45],
    ['SKU-55190', '杭州龙翔桥店', 18, 18, 0, 0, 3],
    ['SKU-66301', '杭州仓甲', 82, 82, 0, 0, 120],
  ]
  for (const [code, loc, qty, avail, locked, transit, shelfLife] of snapshots) {
    const capturedAt = new Date().toISOString()
    const batchId = id()
    const batchCode = `SEED-${code}-B1`
    const expiryAt = new Date(Date.now() + Number(shelfLife) * 86_400_000).toISOString().slice(0, 10)
    await db.execute('INSERT INTO batches(id,sku_id,code,expiry_at,produced_at,status) VALUES(?,?,?,?,?,?)',
      [batchId, skuIds[code], batchCode, expiryAt, capturedAt.slice(0, 10), '启用'])
    await db.execute(`INSERT INTO snapshots(id,sku_id,location_id,batch_id,quantity,available,locked,in_transit,source,captured_at,synthetic,business_date,unit)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id(), skuIds[code], locIds[loc], batchId, qty, avail, locked, transit, 'mock-fixture', capturedAt, 1, capturedAt.slice(0, 10), '件'])
  }

  const issues = [
    {
      level: 'urgent', title: '杭州龙翔桥店乳品 4.2 小时后售罄', loc: '杭州龙翔桥店', sku: 'SKU-88213',
      desc: '该乳品消耗速率较平峰 +320%，预计 4.2 小时后售罄。',
      cause: '大促流量 +320%；补货单因承运商延误未到仓，安全库存水位未随 L4 上调。',
      confidence: 0.94,
      metrics: [['当前库存', '46 件'], ['预计售罄', '4.2 小时后'], ['缺口', '210 件']],
      solutions: [
        ['recommended', '就近仓调拨 200 件', '华东仓 → 杭州龙翔桥店，时效与成本最优', '2.5 小时到店', [{ skuId: 'SKU-88213', amount: 200, from: '华东仓', to: '杭州龙翔桥店' }]],
        ['alternative', '相邻店支援 60 件', '宁波鼓楼店可调出', '1.8 小时最快', [{ skuId: 'SKU-88213', amount: 60, from: '宁波鼓楼店', to: '杭州龙翔桥店' }]],
        ['alternative', '替代品上架', 'SKU-88301 同类乳品', '立即可执行', [{ skuId: 'SKU-88301', amount: 100, from: '杭州仓甲', to: '杭州龙翔桥店' }]],
      ],
    },
    {
      level: 'urgent', title: '杭州仓甲冷链温控超限 2.1℃', loc: '杭州仓甲', sku: 'SKU-77120',
      desc: '冷藏区连续 30 分钟高于设定温度，涉及冷藏奶酪共 128 件。',
      cause: '冷库门频繁开启 + 制冷机组效率下降，已触发冷链告警。',
      confidence: 0.91,
      metrics: [['当前温度', '8.2℃'], ['设定上限', '6.1℃'], ['持续', '30 分钟']],
      solutions: [
        ['recommended', '隔离待审', '该批次立即隔离，不作为可售', '立即', []],
        ['alternative', '就近转仓', '转至 C 仓冷藏区', '40 分钟', []],
      ],
    },
    {
      level: 'mid', title: '元旦礼盒备货缺口 18%', loc: '深圳南山店', sku: null,
      desc: '元旦礼盒在 6 家门店的平均备货缺口 18%，其中 2 家高于 25%。',
      cause: '去年元旦同期销量 +180%，今年关键商品安全库存按平峰设定。',
      confidence: 0.87,
      metrics: [['平均缺口', '18%'], ['高风险门店', '2 家'], ['建议追加', '1,200 件']],
      solutions: [
        ['recommended', '按等级上调', '礼盒安全库存 ×2.0', '需确认', []],
        ['alternative', '分批补货', '每 4 小时滚动补货', '降低积压', []],
      ],
    },
  ]

  for (const issue of issues) {
    const issueId = id()
    await db.execute(`INSERT INTO issues(id,tenant_id,location_id,sku_id,level,title,description,root_cause,confidence,metrics,rule_version,detected_at,status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, [issueId, tenantId, locIds[issue.loc], issue.sku ? skuIds[issue.sku] : null,
      issue.level, issue.title, issue.desc, issue.cause, issue.confidence, JSON.stringify(issue.metrics), 'v2.3', new Date().toISOString(), 'open'])
    for (const sol of issue.solutions) {
      await db.execute(`INSERT INTO solutions(id,issue_id,kind,title,description,eta,quantities,synthetic) VALUES(?,?,?,?,?,?,?,?)`,
        [id(), issueId, sol[0], sol[1], sol[2], sol[3], JSON.stringify(sol[4]), 1])
    }
  }

  const shipments = [
    ['TR-2401', '华东仓', '杭州龙翔桥店', 'SKU-88213 乳品', 200, 62, '2.5h', '在途', null],
    ['TR-2388', '宁波鼓楼店', '杭州龙翔桥店', 'SKU-88213 乳品', 60, 88, '1.8h', '即将到店', null],
    ['TR-7712', '供应商', '华东仓B区', '冷链商品', 128, 45, '—', '温控超限', 8.2],
  ]
  for (const s of shipments) {
    await db.execute(`INSERT INTO shipments(id,tenant_id,code,from_loc,to_loc,sku,quantity,progress,eta,status,temperature,checkpoints,synthetic,industry)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id(), tenantId, s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], JSON.stringify([
      { label: '调拨确认', time: '14:07', state: 'done' }, { label: '出库', time: '14:20', state: 'done' },
      { label: '承运', time: '14:35', state: 'active' }, { label: '到店', time: s[6], state: 'pending' },
    ]), 1, 'supermarket'])
  }

  return { locations: locations.length, skus: skus.length, issues: issues.length, shipments: shipments.length }
}

export async function seedFinanceFacts() {
  const tenants = await db.query('SELECT id FROM tenants')
  const base = Date.now()
  const day = 24 * 60 * 60 * 1000
  for (const tenant of tenants) {
    const tenantId = tenant.id as string
    const existing = await db.query('SELECT id FROM sales_facts WHERE tenant_id=? LIMIT 1', [tenantId])
    if (existing.length) continue
    const locations = await db.query('SELECT id FROM locations WHERE tenant_id=? LIMIT 3', [tenantId])
    const skus = await db.query('SELECT id FROM skus WHERE tenant_id=? LIMIT 3', [tenantId])
    if (!locations.length || !skus.length) continue
    for (let i = 0; i < 30; i++) {
      for (const [li, loc] of locations.entries()) {
        for (const [si, sku] of skus.entries()) {
          const quantity = 18 + ((i * 7 + li * 11 + si * 5) % 40)
          const amount = Math.round(quantity * (28 + si * 12 + li * 3))
          const occurredAt = new Date(base - i * day).toISOString()
          await db.execute(`INSERT INTO sales_facts(id,tenant_id,location_id,sku_id,occurred_at,quantity,amount,synthetic,business_date,record_type,unit)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [id(), tenantId, loc.id, sku.id, occurredAt, quantity, amount, 1, occurredAt.slice(0, 10), '销售', '件'])
        }
      }
    }
  }
}

// 仅当本文件作为 CLI 直接执行时才自动 init+seed；被 E2E/测试 import 时不产生副作用，
// 避免「import 即执行 + 调用方再次执行」导致 seed 跑两遍。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await db.init()
  await seed()
}
