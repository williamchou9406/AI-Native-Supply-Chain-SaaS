import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'

export type LoginStyle = 'classic' | 'minimal' | 'dark' | 'vibrant' | 'glass' | 'tech' | 'neon' | 'custom'
export const BRAND_PALETTES = ['classic', 'ocean', 'emerald', 'sunset', 'rose', 'graphite', 'violet', 'mint', 'amber', 'custom'] as const
export type BrandPalette = typeof BRAND_PALETTES[number]
export type CustomStyleTone = 'dark' | 'light' | 'brand'
export interface CustomStyle { angle: number; tone: CustomStyleTone }

export interface PortalSettings {
  brandName: string
  moduleTitle: string
  logoMark: string
  logoImage: string
  brandColor: string
  brandPalette: BrandPalette
  customPalette: string[]
  customStyle: CustomStyle
  tagline: string
  loginStyle: LoginStyle
  portalDomain: string
  portalSlug: string
  ossEntryUrl: string
  allowedOrigins: string[]
  updatedBy: string
  updatedAt: string
}

export interface PortalPublicBranding {
  brandName: string
  moduleTitle: string
  logoMark: string
  logoImage: string
  brandColor: string
  brandPalette: BrandPalette
  customPalette: string[]
  customStyle: CustomStyle
  tagline: string
  loginStyle: LoginStyle
  portalDomain: string
  portalSlug: string
  ossEntryUrl: string
  matchedBySlug: boolean
  fromOss: boolean
}

const DEFAULT_BRANDING: Omit<PortalSettings, 'updatedBy' | 'updatedAt'> = {
  brandName: '原生智能供应链',
  moduleTitle: '品牌与专属门户',
  logoMark: '',
  logoImage: '',
  brandColor: '#6A5BD8',
  brandPalette: 'classic',
  customPalette: ['#6A5BD8', '#8A7BFF', '#22C1C3'],
  customStyle: { angle: 150, tone: 'dark' },
  tagline: '供应链的事，智能先想到，你来决定。',
  loginStyle: 'classic',
  portalDomain: '',
  portalSlug: 'default',
  ossEntryUrl: '',
  allowedOrigins: [],
}

function parseOrigins(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean)
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean)
    } catch { /* 非 JSON，按逗号拆分 */ }
    return value.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
  }
  return []
}

const HEX = /^#[0-9a-fA-F]{6}$/
const TONES: CustomStyleTone[] = ['dark', 'light', 'brand']

function parseCustomPalette(value: unknown): string[] {
  try {
    const parsed = JSON.parse(String(value || '[]'))
    if (Array.isArray(parsed) && parsed.length === 3 && parsed.every((color) => HEX.test(String(color)))) return parsed.map(String)
  } catch { /* ignore */ }
  return [...DEFAULT_BRANDING.customPalette]
}

function parseCustomStyle(value: unknown): CustomStyle {
  try {
    const parsed = JSON.parse(String(value || '{}')) as { angle?: unknown; tone?: unknown }
    const angle = Number(parsed.angle)
    return {
      angle: Number.isFinite(angle) ? Math.max(0, Math.min(360, Math.round(angle))) : DEFAULT_BRANDING.customStyle.angle,
      tone: TONES.includes(parsed.tone as CustomStyleTone) ? parsed.tone as CustomStyleTone : DEFAULT_BRANDING.customStyle.tone,
    }
  } catch { return { ...DEFAULT_BRANDING.customStyle } }
}

function mapRow(row: Record<string, unknown>): PortalSettings {
  return {
    brandName: String(row.brand_name || DEFAULT_BRANDING.brandName),
    moduleTitle: String(row.module_title || DEFAULT_BRANDING.moduleTitle),
    logoMark: String(row.logo_mark || ''),
    logoImage: String(row.logo_image || ''),
    brandColor: String(row.brand_color || DEFAULT_BRANDING.brandColor),
    tagline: String(row.tagline ?? DEFAULT_BRANDING.tagline),
    brandPalette: (BRAND_PALETTES.includes(String(row.brand_palette) as BrandPalette) ? String(row.brand_palette) : 'classic') as BrandPalette,
    customPalette: parseCustomPalette(row.custom_palette),
    customStyle: parseCustomStyle(row.custom_style),
    loginStyle: (['classic', 'minimal', 'dark', 'vibrant', 'glass', 'tech', 'neon', 'custom'].includes(String(row.login_style)) ? String(row.login_style) : 'classic') as LoginStyle,
    portalDomain: String(row.portal_domain || ''),
    portalSlug: String(row.portal_slug || DEFAULT_BRANDING.portalSlug),
    ossEntryUrl: String(row.oss_entry_url || ''),
    allowedOrigins: parseOrigins(row.allowed_origins),
    updatedBy: String(row.updated_by || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

export async function getPortalSettings(tenantId: string): Promise<PortalSettings> {
  const rows = await db.query('SELECT * FROM tenant_portals WHERE tenant_id=?', [tenantId])
  if (!rows.length) return { ...DEFAULT_BRANDING, allowedOrigins: [], updatedBy: '', updatedAt: '' }
  return mapRow(rows[0])
}

/** 公开品牌：按专属 slug 或默认租户解析；不暴露允许来源域名等内部配置。 */
export async function getPublicBranding(slug?: string, from?: string): Promise<PortalPublicBranding> {
  let tenantId = ''
  let matchedBySlug = false
  if (slug) {
    const bySlug = await db.query<{ tenant_id: string }>('SELECT tenant_id FROM tenant_portals WHERE portal_slug=? LIMIT 1', [slug])
    if (bySlug.length) { tenantId = String(bySlug[0].tenant_id); matchedBySlug = true }
  }
  if (!tenantId) {
    const tenants = await db.query<{ id: string }>('SELECT id FROM tenants ORDER BY created_at LIMIT 1')
    tenantId = tenants.length ? String(tenants[0].id) : ''
  }
  const settings = tenantId ? await getPortalSettings(tenantId) : { ...DEFAULT_BRANDING, allowedOrigins: [], updatedBy: '', updatedAt: '' }
  const fromOss = String(from || '').toLowerCase() === 'oss'
  return {
    brandName: settings.brandName, moduleTitle: settings.moduleTitle,
    logoMark: settings.logoMark, logoImage: settings.logoImage, brandColor: settings.brandColor,
    brandPalette: settings.brandPalette, customPalette: settings.customPalette, customStyle: settings.customStyle,
    tagline: settings.tagline, loginStyle: settings.loginStyle, portalDomain: settings.portalDomain,
    portalSlug: settings.portalSlug, ossEntryUrl: settings.ossEntryUrl, matchedBySlug, fromOss,
  }
}

export interface PortalInput {
  brandName?: unknown
  moduleTitle?: unknown
  logoMark?: unknown
  logoImage?: unknown
  brandColor?: unknown
  brandPalette?: unknown
  customPalette?: unknown
  customStyle?: unknown
  tagline?: unknown
  loginStyle?: unknown
  portalDomain?: unknown
  portalSlug?: unknown
  ossEntryUrl?: unknown
  allowedOrigins?: unknown
}

const MAX_LOGO_LENGTH = 400_000
const DATA_IMAGE = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i

function clean(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max)
}

function normalizeHttpUrl(value: string, label: string): string {
  const text = value.trim()
  if (!text) return ''
  let candidate = text
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`
  let url: URL
  try { url = new URL(candidate) } catch { throw new Error(`${label}格式无效，请输入完整网址（如 https://supply.example.com）`) }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`${label}仅支持 http/https 地址`)
  return url.origin + (url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, ''))
}

export function validatePortalInput(input: PortalInput): Omit<PortalSettings, 'updatedBy' | 'updatedAt'> {
  const brandName = clean(input.brandName, 40) || DEFAULT_BRANDING.brandName
  const moduleTitle = clean(input.moduleTitle, 30) || DEFAULT_BRANDING.moduleTitle
  const logoMark = clean(input.logoMark, 4)
  const logoImage = String(input.logoImage ?? '').trim()
  if (logoImage) {
    if (logoImage.length > MAX_LOGO_LENGTH) throw new Error('Logo 图片过大，请压缩到 300KB 以内')
    if (!DATA_IMAGE.test(logoImage)) throw new Error('Logo 仅支持 PNG / JPG / WebP / SVG 图片文件')
  }
  const brandColor = String(input.brandColor ?? DEFAULT_BRANDING.brandColor).trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(brandColor)) throw new Error('品牌主色应为 #RRGGBB 格式')
  const brandPaletteRaw = String(input.brandPalette ?? 'classic').trim()
  if (!BRAND_PALETTES.includes(brandPaletteRaw as BrandPalette)) throw new Error('品牌调色板不在可选范围内')
  const brandPalette = brandPaletteRaw as BrandPalette
  const rawCustomPalette = Array.isArray(input.customPalette) ? input.customPalette.map(String) : []
  const customPalette = rawCustomPalette.length === 3 && rawCustomPalette.every((color) => HEX.test(color))
    ? rawCustomPalette.map((color) => color.toUpperCase())
    : [...DEFAULT_BRANDING.customPalette]
  const rawCustomStyle = (input.customStyle && typeof input.customStyle === 'object' ? input.customStyle : {}) as { angle?: unknown; tone?: unknown }
  const customAngle = Number(rawCustomStyle.angle)
  if (input.customStyle !== undefined && (!Number.isFinite(customAngle) || customAngle < 0 || customAngle > 360)) {
    throw new Error('自定义风格渐变角度应在 0–360 之间')
  }
  const customTone = TONES.includes(rawCustomStyle.tone as CustomStyleTone) ? rawCustomStyle.tone as CustomStyleTone : 'dark'
  if (input.customStyle !== undefined && rawCustomStyle.tone !== undefined && !TONES.includes(rawCustomStyle.tone as CustomStyleTone)) {
    throw new Error('自定义风格色调允许值：深色 / 明亮 / 品牌色')
  }
  const customStyle: CustomStyle = {
    angle: input.customStyle !== undefined ? Math.round(customAngle) : DEFAULT_BRANDING.customStyle.angle,
    tone: customTone,
  }
  if (brandPalette === 'custom' && input.customPalette !== undefined && rawCustomPalette.length !== 3) {
    throw new Error('自定义调色板需要提供 3 个颜色')
  }
  const tagline = clean(input.tagline, 120)
  const loginStyleRaw = String(input.loginStyle ?? 'classic').trim()
  if (!['classic', 'minimal', 'dark', 'vibrant', 'glass', 'tech', 'neon', 'custom'].includes(loginStyleRaw)) throw new Error('页面风格允许值：经典 / 极简 / 深色 / 活力渐变 / 玻璃拟态 / 科技网格 / 霓虹夜色 / 自定义')
  const portalDomain = normalizeHttpUrl(clean(input.portalDomain, 200), '专属域名')
  const portalSlug = clean(input.portalSlug, 31).toLowerCase() || 'default'
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(portalSlug)) throw new Error('专属路径仅支持 2–31 位小写字母、数字与短横线')
  const ossEntryUrl = normalizeHttpUrl(clean(input.ossEntryUrl, 300), '企业门户/对象存储地址')
  const rawOrigins = parseOrigins(input.allowedOrigins)
  if (rawOrigins.length > 20) throw new Error('允许来源域名最多填写 20 个')
  const allowedOrigins = rawOrigins.map((origin) => normalizeHttpUrl(origin, '允许来源域名'))
  return {
    brandName, moduleTitle, logoMark, logoImage, brandColor, brandPalette, customPalette, customStyle, tagline,
    loginStyle: loginStyleRaw as LoginStyle, portalDomain, portalSlug, ossEntryUrl,
    allowedOrigins: [...new Set(allowedOrigins)],
  }
}

export async function savePortalSettings(actor: AuthUser, input: PortalInput): Promise<PortalSettings> {
  const next = validatePortalInput(input)
  const now = new Date().toISOString()
  const existing = await db.query('SELECT tenant_id FROM tenant_portals WHERE tenant_id=?', [actor.tenantId])
  const values = [
    next.brandName, next.moduleTitle, next.logoMark, next.logoImage, next.brandColor, next.brandPalette,
    JSON.stringify(next.customPalette), JSON.stringify(next.customStyle), next.tagline, next.loginStyle,
    next.portalDomain, next.portalSlug, next.ossEntryUrl, JSON.stringify(next.allowedOrigins), actor.name, now,
  ]
  const duplicateSlug = await db.query<{ tenant_id: string }>(
    'SELECT tenant_id FROM tenant_portals WHERE portal_slug=? AND tenant_id<>? LIMIT 1', [next.portalSlug, actor.tenantId],
  )
  if (duplicateSlug.length) throw new Error('该专属路径已被其他租户使用，请更换')
  if (existing.length) {
    await db.execute(
      `UPDATE tenant_portals SET brand_name=?,module_title=?,logo_mark=?,logo_image=?,brand_color=?,brand_palette=?,custom_palette=?,custom_style=?,tagline=?,login_style=?,
       portal_domain=?,portal_slug=?,oss_entry_url=?,allowed_origins=?,updated_by=?,updated_at=? WHERE tenant_id=?`,
      [...values, actor.tenantId],
    )
  } else {
    await db.execute(
      `INSERT INTO tenant_portals(tenant_id,brand_name,module_title,logo_mark,logo_image,brand_color,brand_palette,custom_palette,custom_style,tagline,login_style,
       portal_domain,portal_slug,oss_entry_url,allowed_origins,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [actor.tenantId, ...values],
    )
  }
  await audit(actor, 'portal.settings.update', `${next.brandName}/${next.portalSlug}`)
  return getPortalSettings(actor.tenantId)
}
