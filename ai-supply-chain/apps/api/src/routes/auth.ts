import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { ok, fail } from '../http'
import { rateLimit } from '../middleware/rateLimit'
import { config } from '../config'
import { findUserByName, signToken, authMiddleware, permissionsFor, type AuthUser } from '../middleware/auth'
import { db } from '../db'
import { resolveScope } from '../modules/auth/scopeService'

export const authRouter = Router()

const loginSchema = z.object({
  username: z.string().min(1, '请输入账号'),
  password: z.string().min(1, '请输入密码'),
})

const registerSchema = z.object({
  username: z.string().min(3, '账号至少 3 个字符').max(30, '账号最多 30 个字符').regex(/^[a-zA-Z0-9_]+$/, '账号仅支持字母、数字、下划线'),
  password: z.string().min(8, '密码至少 8 位'),
  name: z.string().min(1, '请输入姓名').max(20),
  inviteCode: z.string().optional(),
})

authRouter.post('/login', rateLimit('login', config.rateLimit.loginMax, 15 * 60_000), async (req, res) => {
  const parsed = loginSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }

  const user = await findUserByName(parsed.data.username)
  // 异步比较，避免 bcrypt 同步计算阻塞 Node 事件循环（并发登录/爆破场景会拖垮全体请求）。
  if (!user || !(await bcrypt.compare(parsed.data.password, user.password))) {
    fail(res, 401, '用户名或密码错误'); return
  }

  const authUser: AuthUser = {
    id: user.id, tenantId: user.tenantId, name: user.name, role: user.role, scope: user.scope,
    amountPermission: user.amountPermission, tokenVersion: user.tokenVersion,
    permissionCodes: user.permissionCodes, permissionsConfigured: user.permissionsConfigured,
    fieldScope: user.fieldScope, categoryScope: user.categoryScope,
  }
  const scope = await resolveScope(authUser)
  ok(res, {
    token: signToken(authUser),
    user: {
      ...authUser,
      allLocations: scope.allLocations,
      allowedLocations: scope.locationNames,
      allowedLocationIds: scope.locationIds,
      permissions: permissionsFor(authUser),
    },
  })
})

authRouter.post('/logout', authMiddleware, async (req, res) => {
  if (req.tokenJti) {
    const now = Date.now()
    await db.execute('INSERT INTO revoked_tokens(jti,expires_at,revoked_at) VALUES(?,?,?) ON CONFLICT(jti) DO NOTHING',
      [req.tokenJti, new Date(now + 8 * 60 * 60_000).toISOString(), new Date(now).toISOString()])
  }
  ok(res, { loggedOut: true })
})

authRouter.post('/register', rateLimit('register', config.rateLimit.registerMax, 60 * 60_000), async (req, res) => {
  const parsed = registerSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }

  if (process.env.NODE_ENV === 'production' || config.registrationInviteCode) {
    if (!config.registrationInviteCode || parsed.data.inviteCode !== config.registrationInviteCode) {
      fail(res, 403, '注册需要有效的邀请码'); return
    }
  }

  const { username, password, name } = parsed.data
  const exists = await db.query('SELECT id FROM users WHERE username=?', [username])
  if (exists.length > 0) { fail(res, 409, '该账号已被注册'); return }

  const tenantRows = await db.query('SELECT id FROM tenants ORDER BY created_at LIMIT 1')
  if (tenantRows.length === 0) { fail(res, 500, '系统尚未初始化租户'); return }
  const tenantId = tenantRows[0].id as string

  // 注册用户一律为普通用户（店长），不能自助注册管理员。
  // 唯一索引兜底并发同名竞争，冲突时返回 409 而非 500。
  try {
    await db.execute(
      'INSERT INTO users(id,tenant_id,username,name,role,scope,password,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [crypto.randomUUID(), tenantId, username, name, '店长', '待管理员分配 · 暂无可见数据范围',
        await bcrypt.hash(password, 10), new Date().toISOString()],
    )
  } catch (error) {
    if (/unique|constraint/i.test(error instanceof Error ? error.message : String(error))) {
      fail(res, 409, '该账号已被注册'); return
    }
    throw error
  }
  ok(res, { username, name, role: '店长' })
})

authRouter.get('/me', authMiddleware, async (req, res) => {
  const scope = await resolveScope(req.user!)
  ok(res, {
    ...req.user!,
    allLocations: scope.allLocations,
    allowedLocations: scope.locationNames,
    allowedLocationIds: scope.locationIds,
    permissions: permissionsFor(req.user!),
  })
})
