import jwt from 'jsonwebtoken'
import { createHash } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import { config } from '../config'
import { db } from '../db'
import { AMOUNT_PERMISSION_CODES, ROLE_DEFAULT_GRANTS, SENSITIVE_FIELDS } from '../modules/permission/permissionTypes'

const ISSUER = 'supply-ai-api'
const AUDIENCE = 'supply-ai-web'

export interface AuthUser {
  id: string
  tenantId: string
  name: string
  role: string
  scope: string
  amountPermission: boolean
  /** 细粒度权限码；显式配置过时即使为空也不回退角色默认权限。 */
  permissionCodes?: string[]
  /** 是否已显式配置细粒度权限（区分「未配置」与「显式清空」）。 */
  permissionsConfigured?: boolean
  /** 允许查看的敏感字段 key（field_scope 聚合）；未配置时回退角色默认。 */
  fieldScope?: string[]
  /** 品类范围（category_scope 聚合）；空数组表示不限品类。 */
  categoryScope?: string[]
  /** 凭证版本：权限变更后递增，使旧 token 失效。 */
  tokenVersion?: number
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: AuthUser; tokenJti?: string }
  }
}

function hashVersion(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)
}

export function authVersion(user: Pick<AuthUser, 'tenantId' | 'role' | 'scope' | 'tokenVersion'>) {
  // 只哈希不可变身份与凭证版本；金额/细粒度权限可在版本不变时被服务端重算，
  // 避免因权限推导变化导致合法 token 误判为失效。真正的失效由 tokenVersion 负责。
  return hashVersion([user.tenantId, user.role, user.scope, user.tokenVersion || 0])
}

export function parseCodeList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value !== 'string') return []
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch { return [] }
}

export interface AuthContext {
  permissionCodes: string[]
  permissionsConfigured: boolean
  amountPermission: boolean
  fieldScope: string[]
  categoryScope: string[]
}

/** 聚合角色绑定、生效场景授权与节点赋权，产出鉴权上下文（权限码 + 字段范围 + 品类范围）。 */
export async function loadAuthContext(
  tenantId: string, role: string, userId: string, dbAmountPermission: boolean,
): Promise<AuthContext> {
  const [permRows, scenarioRows, nodeRows] = await Promise.all([
    db.query<{ permission_code: string; field_scope?: string; category_scope?: string }>(
      'SELECT permission_code,field_scope,category_scope FROM role_permissions WHERE tenant_id=? AND role=?', [tenantId, role],
    ),
    db.query<{ permission_codes: string }>(
      `SELECT permission_codes FROM scenario_grants
       WHERE tenant_id=? AND enabled=1 AND effective_from<=? AND effective_to>=?
         AND (role=? OR role='' OR role='*')`,
      [tenantId, new Date().toISOString(), new Date().toISOString(), role],
    ),
    db.query<{ permission_codes: string; field_scope?: string; category_scope?: string }>(
      'SELECT permission_codes,field_scope,category_scope FROM node_assignees WHERE tenant_id=? AND user_id=?', [tenantId, userId],
    ),
  ])
  const codes = new Set<string>()
  permRows.forEach((r) => codes.add(r.permission_code))
  scenarioRows.forEach((r) => parseCodeList(r.permission_codes).forEach((c) => codes.add(c)))
  nodeRows.forEach((r) => parseCodeList(r.permission_codes).forEach((c) => codes.add(c)))
  const permissionsConfigured = permRows.length > 0 || scenarioRows.length > 0 || nodeRows.length > 0

  const fieldSet = new Set<string>()
  for (const row of [...permRows, ...nodeRows]) parseCodeList(row.field_scope).forEach((key) => fieldSet.add(key))
  if (!permissionsConfigured) {
    for (const key of ROLE_DEFAULT_GRANTS[role]?.fieldScope || []) fieldSet.add(key)
  }
  if (role === '系统管理员') for (const field of SENSITIVE_FIELDS) fieldSet.add(field.key)

  const categorySet = new Set<string>()
  for (const row of [...permRows, ...nodeRows]) parseCodeList(row.category_scope).forEach((cat) => categorySet.add(cat))

  const roleConfigured = permRows.length > 0
  const amountFromCodes = (AMOUNT_PERMISSION_CODES as readonly string[]).some((c) => codes.has(c))
  const legacyAmount = ['城市经理', '供应链计划', '系统管理员'].includes(role) || dbAmountPermission
  return {
    permissionCodes: [...codes],
    permissionsConfigured,
    amountPermission: roleConfigured
      ? amountFromCodes || dbAmountPermission
      : legacyAmount || amountFromCodes,
    fieldScope: [...fieldSet],
    categoryScope: [...categorySet],
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    { ...user, iss: ISSUER, aud: AUDIENCE, ver: authVersion(user) },
    config.jwtSecret,
    { expiresIn: '8h', subject: user.id, jwtid: crypto.randomUUID() },
  )
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ code: 401, message: '未登录或凭证缺失' })
    return
  }
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret, {
      issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'],
    }) as jwt.JwtPayload
    const jti = typeof payload.jti === 'string' ? payload.jti : ''
    if (jti) {
      const revoked = await db.query('SELECT jti FROM revoked_tokens WHERE jti=?', [jti])
      if (revoked.length) {
        res.status(401).json({ code: 401, message: '凭证已撤销，请重新登录' }); return
      }
    }
    if (!payload.sub || typeof payload.tenantId !== 'string' || typeof payload.role !== 'string'
      || typeof payload.scope !== 'string' || typeof payload.amountPermission !== 'boolean') {
      res.status(401).json({ code: 401, message: '凭证声明无效' })
      return
    }
    const rows = await db.query('SELECT id,tenant_id,name,role,scope,amount_permission,token_version FROM users WHERE id=?', [payload.sub])
    const user = rows[0]
    if (!user || user.tenant_id !== payload.tenantId) {
      res.status(401).json({ code: 401, message: '账号不存在或已变更' })
      return
    }
    const authContext = await loadAuthContext(
      String(user.tenant_id), String(user.role), String(user.id), Number(user.amount_permission) === 1,
    )
    const current: AuthUser = {
      id: String(user.id), tenantId: String(user.tenant_id), name: String(user.name),
      role: String(user.role), scope: String(user.scope),
      amountPermission: authContext.amountPermission,
      permissionCodes: authContext.permissionCodes,
      permissionsConfigured: authContext.permissionsConfigured,
      fieldScope: authContext.fieldScope,
      categoryScope: authContext.categoryScope,
      tokenVersion: Number(user.token_version ?? 0),
    }
    if (payload.ver !== authVersion(current)) {
      res.status(401).json({ code: 401, message: '权限已变更，请重新登录' })
      return
    }
    req.user = current
    req.tokenJti = jti
    next()
  } catch (e) {
    console.error('Token 校验失败', e)
    res.status(401).json({ code: 401, message: '凭证无效或已过期' })
  }
}

/** RBAC + ABAC：角色白名单 + 数据范围（店长仅本店，跨店需城市经理及以上）。 */
export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) { res.status(401).json({ code: 401, message: '未登录' }); return }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ code: 403, message: `需要角色：${roles.join(' / ')}` })
      return
    }
    next()
  }
}

export function canConfirmCrossStore(user: AuthUser): boolean {
  return ['城市经理', '供应链计划', '系统管理员'].includes(user.role)
}

export async function cleanupRevokedTokens() {
  await db.execute('DELETE FROM revoked_tokens WHERE expires_at <= ?', [new Date().toISOString()])
}

export function permissionsFor(user: Pick<AuthUser, 'role' | 'amountPermission' | 'permissionCodes' | 'permissionsConfigured'>): string[] {
  // 已显式配置细粒度权限时以其为准（即使为空数组也不回退角色默认权限）。
  if (user.permissionsConfigured) {
    return [
      ...(user.permissionCodes || []),
      'read:scoped',
      user.amountPermission ? 'read:finance' : 'no:finance',
    ].filter((permission) => !permission.startsWith('no:'))
  }
  return [
    'read:scoped',
    user.amountPermission ? 'read:finance' : 'no:finance',
    user.role === '店长' ? 'write:own_store' : 'write:scoped',
  ].filter((permission) => !permission.startsWith('no:'))
}

/** 细粒度权限闸：显式配置过权限时严格按码校验；未配置过才按角色放行保持兼容。 */
export function requirePermission(code: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) { res.status(401).json({ code: 401, message: '未登录' }); return }
    if (req.user.permissionsConfigured && !(req.user.permissionCodes || []).includes(code)) {
      res.status(403).json({ code: 403, message: `需要权限：${code}` })
      return
    }
    next()
  }
}

/** 从数据库加载用户：只按唯一登录账号查找，避免姓名撞号造成跨租户混淆。 */
export async function findUserByName(identifier: string): Promise<(AuthUser & { password: string }) | null> {
  const rows = await db.query(
    'SELECT id,tenant_id,name,role,scope,password,amount_permission,token_version FROM users WHERE username=? LIMIT 1',
    [identifier],
  )
  if (rows.length === 0) return null
  const r = rows[0]
  const authContext = await loadAuthContext(
    String(r.tenant_id), String(r.role), String(r.id), Number(r.amount_permission ?? 0) === 1,
  )
  return {
    id: r.id as string, tenantId: r.tenant_id as string, name: r.name as string,
    role: r.role as string, scope: r.scope as string, password: r.password as string,
    amountPermission: authContext.amountPermission,
    permissionCodes: authContext.permissionCodes,
    permissionsConfigured: authContext.permissionsConfigured,
    fieldScope: authContext.fieldScope,
    categoryScope: authContext.categoryScope,
    tokenVersion: Number(r.token_version ?? 0),
  }
}
