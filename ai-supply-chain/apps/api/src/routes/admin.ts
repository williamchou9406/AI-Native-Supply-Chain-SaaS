import { Router } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware, requireRole, permissionsFor, loadAuthContext, type AuthUser } from '../middleware/auth'
import { resolveScope } from '../modules/auth/scopeService'
import { db } from '../db'
import { listJobRuns, triggerJob } from '../modules/scheduler/scheduler'
import { audit } from '../modules/audit/auditService'

export const adminRouter = Router()
adminRouter.use(authMiddleware, requireRole('系统管理员'))

const roles = ['系统管理员', '总部供应链/采购', '城市经理', '店长', '门店收货员', '仓库人员', '物流人员', '供应链计划', '仓库主管'] as const

interface UserRow {
  id: string; username: string | null; name: string; role: string; scope: string; amount_permission: number
}

async function toAuthUser(row: UserRow, tenantId: string): Promise<AuthUser> {
  const ctx = await loadAuthContext(tenantId, String(row.role), String(row.id), Number(row.amount_permission) === 1)
  return {
    id: String(row.id), tenantId, name: String(row.name), role: String(row.role), scope: String(row.scope),
    amountPermission: ctx.amountPermission,
    permissionCodes: ctx.permissionCodes,
    permissionsConfigured: ctx.permissionsConfigured,
    fieldScope: ctx.fieldScope,
    categoryScope: ctx.categoryScope,
  }
}

adminRouter.get('/users', async (req, res) => {
  const rows = await db.query<UserRow>(
    'SELECT id,username,name,role,scope,amount_permission FROM users WHERE tenant_id=? ORDER BY role,name',
    [req.user!.tenantId],
  )
  const users = await Promise.all(rows.map(async (row) => {
    const authUser = await toAuthUser(row, req.user!.tenantId)
    const scope = await resolveScope(authUser)
    return {
      id: row.id, username: row.username, name: row.name, role: row.role, scope: row.scope,
      amountPermission: authUser.amountPermission,
      permissions: permissionsFor(authUser),
      allLocations: scope.allLocations,
      allowedLocations: scope.locationNames,
    }
  }))
  ok(res, users)
})

const updateSchema = z.object({
  role: z.enum(roles),
  scope: z.string().min(1, '请填写数据范围').max(120, '数据范围过长'),
  amountPermission: z.boolean(),
})

adminRouter.patch('/users/:id/permissions', async (req, res) => {
  const parsed = updateSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }

  if (req.params.id === req.user!.id && parsed.data.role !== '系统管理员') {
    fail(res, 400, '不能降级当前登录管理员'); return
  }

  const rows = await db.query<UserRow>(
    'SELECT id,username,name,role,scope,amount_permission FROM users WHERE id=? AND tenant_id=?',
    [req.params.id, req.user!.tenantId],
  )
  if (!rows.length) { fail(res, 404, '用户不存在'); return }

  const locations = await db.query<{ id: string; name: string }>(
    'SELECT id,name FROM locations WHERE tenant_id=?', [req.user!.tenantId],
  )
  const privileged = ['系统管理员', '供应链计划', '总部供应链/采购'].includes(parsed.data.role)
  const scopeMatched = privileged
    ? /全租户|全市/.test(parsed.data.scope)
    : locations.some((location) => parsed.data.scope.includes(location.name) || parsed.data.scope.includes(location.id))
  if (!scopeMatched) {
    fail(res, 400, '数据范围必须匹配现有场地；管理员 / 供应链计划可填「全租户数据」'); return
  }

  const amountPermission = privileged || parsed.data.amountPermission
  await db.execute('UPDATE users SET role=?,scope=?,amount_permission=?,token_version=token_version+1 WHERE id=? AND tenant_id=?',
    [parsed.data.role, parsed.data.scope, amountPermission ? 1 : 0, req.params.id, req.user!.tenantId])
  await audit(req.user!, 'user.authorize', `${req.params.id}/${parsed.data.role}/${parsed.data.scope}`)

  const authUser: AuthUser = {
    id: String(rows[0].id), tenantId: req.user!.tenantId, name: String(rows[0].name),
    role: parsed.data.role, scope: parsed.data.scope, amountPermission,
  }
  const scope = await resolveScope(authUser)
  ok(res, {
    id: authUser.id, username: rows[0].username, name: authUser.name, role: authUser.role,
    scope: authUser.scope, amountPermission, permissions: permissionsFor(authUser),
    allLocations: scope.allLocations, allowedLocations: scope.locationNames,
  })
})

adminRouter.post('/agent/jobs/:name/trigger', async (req, res) => {
  const processed = await triggerJob(req.params.name)
  if (processed === null) { fail(res, 404, '任务不存在'); return }
  ok(res, { jobName: req.params.name, processed })
})

adminRouter.get('/agent/jobs', async (_req, res) => {
  ok(res, await listJobRuns())
})
