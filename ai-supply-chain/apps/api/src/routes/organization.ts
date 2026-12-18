import { Router } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { db } from '../db'
import { audit } from '../modules/audit/auditService'
import { OA_GUIDES, OA_PROVIDER_ORDER, nextConnectorStatus } from '../modules/permission/oaAdapter'
import {
  ensurePermissionPoints, listRolePermissions, setRolePermissions,
  listScenarioGrants, createScenarioGrant, setScenarioGrantEnabled,
} from '../modules/permission/permissionService'
import { listRoleConfigs } from '../modules/permission/orgConfigService'
import {
  syncOrganization, listOrgNodes, listOrgMappings, setOrgMapping,
} from '../modules/permission/orgSyncService'
import {
  ACTION_LABEL, SCOPE_DIMENSION_LABEL, SENSITIVE_FIELDS, FUNCTION_MODULES,
  type OaProvider, type OaConnector, type ConnectorStatus, type DataScope,
} from '../modules/permission/permissionTypes'

export const organizationRouter = Router()
organizationRouter.use(authMiddleware)
const ADMIN = requireRole('系统管理员')
const MANAGER = requireRole('系统管理员', '供应链计划', '城市经理')

interface ConnectorRow {
  id: string; tenant_id: string; provider: string; status: string; credentials_ref: string
  callback_path: string; last_sync_at: string | null; error: string | null; updated_at: string
}

function toConnector(row: ConnectorRow): OaConnector {
  return {
    id: row.id, tenantId: row.tenant_id, provider: row.provider as OaProvider,
    status: row.status as ConnectorStatus, credentialsRef: row.credentials_ref,
    callbackPath: row.callback_path, lastSyncAt: row.last_sync_at || undefined,
    error: row.error || undefined, updatedAt: row.updated_at,
  }
}

/** 连接器列表：首次为四个 provider 建行，状态默认 disconnected。 */
async function ensureConnectors(tenantId: string): Promise<OaConnector[]> {
  const now = new Date().toISOString()
  for (const provider of OA_PROVIDER_ORDER) {
    await db.execute(
      `INSERT INTO oa_connectors(id,tenant_id,provider,status,credentials_ref,callback_path,updated_at)
       VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant_id,provider) DO NOTHING`,
      [crypto.randomUUID(), tenantId, provider, 'disconnected', '', OA_GUIDES[provider].callback, now],
    )
  }
  const rows = await db.query<ConnectorRow>('SELECT * FROM oa_connectors WHERE tenant_id=?', [tenantId])
  return rows.map(toConnector).sort((a, b) => OA_PROVIDER_ORDER.indexOf(a.provider) - OA_PROVIDER_ORDER.indexOf(b.provider))
}

organizationRouter.get('/overview', MANAGER, async (req, res) => {
  const tenantId = req.user!.tenantId
  const [connectors, points, rolePerms, roleConfigs, grants, nodes, mappings, grantsRaw, locations] = await Promise.all([
    ensureConnectors(tenantId),
    ensurePermissionPoints(tenantId),
    listRolePermissions(tenantId),
    listRoleConfigs(tenantId),
    listScenarioGrants(tenantId),
    listOrgNodes(tenantId),
    listOrgMappings(tenantId),
    db.query<{ id: string }>('SELECT id FROM scenario_grants WHERE tenant_id=?', [tenantId]),
    db.query<{ id: string; name: string; type: string }>('SELECT id,name,type FROM locations WHERE tenant_id=? ORDER BY type,name', [tenantId]),
  ])
  const now = Date.now()
  const activeGrants = grants.filter((g) => g.enabled && new Date(g.effectiveTo).getTime() >= now)
  ok(res, {
    connectors, permissionPoints: points, rolePermissions: rolePerms, roleConfigs,
    scenarioGrants: grants, activeGrantCount: activeGrants.length,
    orgNodes: nodes, orgMappings: mappings, locations,
    guides: OA_GUIDES,
    grantCount: grantsRaw.length,
    permissionMeta: {
      modules: FUNCTION_MODULES, actions: ACTION_LABEL,
      scopeDimensions: SCOPE_DIMENSION_LABEL, sensitiveFields: SENSITIVE_FIELDS,
    },
  })
})

organizationRouter.get('/connectors', ADMIN, async (req, res) => {
  ok(res, await ensureConnectors(req.user!.tenantId))
})

const connectorSchema = z.object({
  provider: z.enum(['feishu', 'dingtalk', 'wecom', 'oss']),
})

/** 演示级授权：发起 → authorizing。真实环境此处应跳转 provider 授权页。 */
organizationRouter.post('/connectors/authorize', ADMIN, async (req, res) => {
  const parsed = connectorSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '未知的 OA 来源'); return }
  const provider = parsed.data.provider
  await ensureConnectors(req.user!.tenantId)
  const status = nextConnectorStatus('disconnected', 'start')
  await db.execute('UPDATE oa_connectors SET status=?,error=NULL,updated_at=? WHERE tenant_id=? AND provider=?',
    [status, new Date().toISOString(), req.user!.tenantId, provider])
  await audit(req.user!, 'connector.authorize.start', provider)
  ok(res, {
    provider, status, authorizeUrl: OA_GUIDES[provider].authUrl,
    steps: OA_GUIDES[provider].steps, credentials: OA_GUIDES[provider].credentials,
    callback: OA_GUIDES[provider].callback, note: OA_GUIDES[provider].note,
  })
})

const callbackSchema = z.object({
  provider: z.enum(['feishu', 'dingtalk', 'wecom', 'oss']),
  simulateError: z.boolean().optional(),
})

/** 演示级回调：模拟 code 交换。失败时停在 authorizing 并允许重试。 */
organizationRouter.post('/connectors/callback', ADMIN, async (req, res) => {
  const parsed = callbackSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '回调参数无效'); return }
  const { provider, simulateError } = parsed.data
  if (simulateError) {
    await db.execute('UPDATE oa_connectors SET error=?,updated_at=? WHERE tenant_id=? AND provider=?',
      ['授权回调模拟失败，请重试', new Date().toISOString(), req.user!.tenantId, provider])
    ok(res, { provider, status: 'authorizing', connected: false })
    return
  }
  const status = nextConnectorStatus('authorizing', 'callback')
  await db.execute('UPDATE oa_connectors SET status=?,error=NULL,updated_at=? WHERE tenant_id=? AND provider=?',
    [status, new Date().toISOString(), req.user!.tenantId, provider])
  await audit(req.user!, 'connector.authorize.done', provider)
  ok(res, { provider, status, connected: true })
})

organizationRouter.post('/connectors/reset', ADMIN, async (req, res) => {
  const parsed = connectorSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '未知的 OA 来源'); return }
  const status = nextConnectorStatus('disconnected', 'reset')
  await db.execute('UPDATE oa_connectors SET status=?,error=NULL,updated_at=? WHERE tenant_id=? AND provider=?',
    [status, new Date().toISOString(), req.user!.tenantId, parsed.data.provider])
  ok(res, { provider: parsed.data.provider, status })
})

/** 组织同步（手动）需要管理员或供应链计划权限。 */
organizationRouter.post('/org/sync', requireRole('系统管理员', '供应链计划'), async (req, res) => {
  const parsed = connectorSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '未知的 OA 来源'); return }
  const connector = (await ensureConnectors(req.user!.tenantId)).find((c) => c.provider === parsed.data.provider)
  if (!connector || connector.status !== 'connected') { fail(res, 409, '请先完成该 OA 的授权'); return }
  const result = await syncOrganization(req.user!, parsed.data.provider)
  ok(res, result)
})

const mappingSchema = z.object({
  provider: z.enum(['feishu', 'dingtalk', 'wecom', 'oss']),
  externalRole: z.string().min(1).max(60),
  internalRole: z.enum(['系统管理员', '总部供应链/采购', '城市经理', '店长', '门店收货员', '仓库人员', '物流人员', '供应链计划', '仓库主管']),
  scope: z.string().max(120).default(''),
})

organizationRouter.post('/org/mappings', requireRole('系统管理员'), async (req, res) => {
  const parsed = mappingSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  ok(res, await setOrgMapping(req.user!, parsed.data.provider, parsed.data.externalRole, parsed.data.internalRole, parsed.data.scope))
})

const rolePermSchema = z.object({
  role: z.enum(['系统管理员', '总部供应链/采购', '城市经理', '店长', '门店收货员', '仓库人员', '物流人员', '供应链计划', '仓库主管']),
  codes: z.array(z.string()).default([]),
  dataScope: z.enum(['own', 'store', 'city', 'all']).default('store'),
  scopeNames: z.array(z.string()).max(200).default([]),
  scopeDimensions: z.array(z.enum(['region', 'city', 'store', 'warehouse', 'category'])).max(5).default([]),
  fieldScope: z.array(z.string()).max(20).default([]),
  categoryScope: z.array(z.string()).max(50).default([]),
})

organizationRouter.put('/permissions/role', requireRole('系统管理员'), async (req, res) => {
  const parsed = rolePermSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  ok(res, await setRolePermissions(req.user!, parsed.data.role, parsed.data.codes,
    parsed.data.dataScope as DataScope, parsed.data.scopeNames,
    parsed.data.scopeDimensions, parsed.data.fieldScope, parsed.data.categoryScope))
})

const grantSchema = z.object({
  name: z.string().min(1, '请填写授权名称').max(60),
  scene: z.string().min(1).max(60),
  industry: z.string().min(1).max(60),
  permissionCodes: z.array(z.string()).default([]),
  role: z.string().default(''),
  effectiveFrom: z.string().min(1),
  effectiveTo: z.string().min(1),
  autoRevoke: z.boolean().default(true),
})

// 场景授权会把权限码叠加到指定角色的所有用户，属于高权限操作，仅系统管理员可创建。
organizationRouter.post('/permissions/scenario', requireRole('系统管理员'), async (req, res) => {
  const parsed = grantSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  if (new Date(parsed.data.effectiveTo).getTime() < new Date(parsed.data.effectiveFrom).getTime()) {
    fail(res, 400, '生效截止时间不能早于开始时间'); return
  }
  ok(res, await createScenarioGrant(req.user!, parsed.data))
})

organizationRouter.patch('/permissions/scenario/:id/enabled', requireRole('系统管理员'), async (req, res) => {
  const enabled = z.boolean().safeParse(req.body?.enabled)
  if (!enabled.success) { fail(res, 400, '参数无效'); return }
  await setScenarioGrantEnabled(req.user!, req.params.id, enabled.data)
  ok(res, { id: req.params.id, enabled: enabled.data })
})
