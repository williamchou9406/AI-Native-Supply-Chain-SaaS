import jwt from 'jsonwebtoken'
import type { Request, Response, NextFunction } from 'express'
import { config } from '../config'
import { db } from '../db'

export interface AuthUser {
  id: string
  tenantId: string
  name: string
  role: string
  scope: string
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: AuthUser }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, config.jwtSecret, { expiresIn: '8h' })
}

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ code: 401, message: '未登录或凭证缺失' })
    return
  }
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret) as AuthUser
    req.user = payload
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

/** 从数据库加载用户（按登录账号 username 或姓名 name 查找） */
export async function findUserByName(identifier: string): Promise<(AuthUser & { password: string }) | null> {
  const rows = await db.query(
    'SELECT id,tenant_id,name,role,scope,password FROM users WHERE username=? OR name=? LIMIT 1',
    [identifier, identifier],
  )
  if (rows.length === 0) return null
  const r = rows[0]
  return {
    id: r.id as string, tenantId: r.tenant_id as string, name: r.name as string,
    role: r.role as string, scope: r.scope as string, password: r.password as string,
  }
}
