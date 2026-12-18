import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { getPortalSettings, getPublicBranding, savePortalSettings, type PortalInput } from '../modules/portal/portalService'

export const portalRouter = Router()

/** 登录前公开读取租户品牌与专属入口信息。 */
portalRouter.get('/branding', async (req, res) => {
  const slug = typeof req.query.portal === 'string' ? req.query.portal.trim() : undefined
  const from = typeof req.query.from === 'string' ? req.query.from : undefined
  ok(res, await getPublicBranding(slug, from))
})

portalRouter.get('/settings', authMiddleware, requireRole('系统管理员'), async (req, res) => {
  ok(res, await getPortalSettings(req.user!.tenantId))
})

portalRouter.put('/settings', authMiddleware, requireRole('系统管理员'), async (req, res) => {
  try {
    ok(res, await savePortalSettings(req.user!, (req.body || {}) as PortalInput))
  } catch (error) {
    fail(res, 400, error instanceof Error ? error.message : '保存品牌门户设置失败')
  }
})
