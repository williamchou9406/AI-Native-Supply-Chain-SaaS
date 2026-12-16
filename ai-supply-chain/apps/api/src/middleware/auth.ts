import jwt from 'jsonwebtoken'
import { createHash } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import { config } from '../config'
import { db } from '../db'

const ISSUER = 'supply-ai-api'
const AUDIENCE = 'supply-ai-web'

export interface AuthUser {
  id: string
  tenantId: string
  name: string
  role: string
  scope: string
  amountPermission: boolean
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

export function authVersion(user: Pick<AuthUser, 'tenantId' | 'role' | 'scope' | 'amountPermission'>) {
  return hashVersion([user.tenantId, user.role, user.scope, user.amountPermission])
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
    const payload = jwt.verify(header.slice(7), config.jwtSecret, { issuer: ISSUER, audience: AUDIENCE }) as jwt.JwtPayload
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
    const rows = await db.query('SELECT id,tenant_id,name,role,scope,amount_permission FROM users WHERE id=?', [payload.sub])
    const user = rows[0]
    if (!user || user.tenant_id !== payload.tenantId) {
      res.status(401).json({ code: 401, message: '账号不存在或已变更' })
      return
    }
    const current: AuthUser = {
      id: String(user.id), tenantId: String(user.tenant_id), name: String(user.name),
      role: String(user.role), scope: String(user.scope),
      amountPermission: ['城市经理', '供应链计划', '系统管理员'].includes(String(user.role)) || Number(user.amount_permission) === 1,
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

export function permissionsFor(user: Pick<AuthUser, 'role' | 'amountPermission'>): string[] {
  return [
    'read:scoped',
    user.amountPermission ? 'read:finance' : 'no:finance',
    user.role === '店长' ? 'write:own_store' : 'write:scoped',
  ].filter((permission) => !permission.startsWith('no:'))
}

/** 从数据库加载用户：只按唯一登录账号查找，避免姓名撞号造成跨租户混淆。 */
export async function findUserByName(identifier: string): Promise<(AuthUser & { password: string }) | null> {
  const rows = await db.query(
    'SELECT id,tenant_id,name,role,scope,password,amount_permission FROM users WHERE username=? LIMIT 1',
    [identifier],
  )
  if (rows.length === 0) return null
  const r = rows[0]
  return {
    id: r.id as string, tenantId: r.tenant_id as string, name: r.name as string,
    role: r.role as string, scope: r.scope as string, password: r.password as string,
    amountPermission: Number(r.amount_permission ?? 0) === 1 || ['城市经理', '供应链计划', '系统管理员'].includes(String(r.role)),
  }
}
