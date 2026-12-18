import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_BRANDING, getPortalBranding, getPortalSettings, savePortalSettings,
  type CustomStyleTone, type LoginStyle, type PortalSettings,
} from '../../api/portal'
import { useUIStore } from '../../store/ui'
import { Notice, SectionCard } from '../../components/ui'
import { invalidatePortalBranding } from './usePortalBranding'
import { BRAND_PALETTES, resolveBrandColors } from './brandPalettes'

const STYLE_OPTIONS: Array<{ value: LoginStyle; label: string; desc: string }> = [
  { value: 'classic', label: '经典发布会', desc: '经典渐变封面与玻璃质感' },
  { value: 'minimal', label: '极简清爽', desc: '浅色留白，适合企业门户' },
  { value: 'dark', label: '深色沉浸', desc: '深色封面与高对比卡片' },
  { value: 'vibrant', label: '活力渐变', desc: '高亮品牌渐变，适合营销' },
  { value: 'glass', label: '玻璃拟态', desc: '半透明玻璃卡片与柔光' },
  { value: 'tech', label: '科技网格', desc: '深色网格纹理与科技光感' },
  { value: 'neon', label: '霓虹夜色', desc: '深色底与霓虹光晕' },
  { value: 'custom', label: '自定义', desc: '自定义角度与色调' },
]

const TONE_OPTIONS: Array<{ value: CustomStyleTone; label: string }> = [
  { value: 'dark', label: '深色' },
  { value: 'light', label: '明亮' },
  { value: 'brand', label: '品牌色' },
]

const HEX = /^#[0-9a-fA-F]{6}$/

function toForm(settings: Partial<PortalSettings>): PortalSettings {
  const customPalette = Array.isArray(settings.customPalette)
    && settings.customPalette.length === 3
    && settings.customPalette.every((color) => HEX.test(String(color)))
    ? settings.customPalette.map((color) => String(color).toUpperCase())
    : [...DEFAULT_BRANDING.customPalette]
  const styleAngle = Number(settings.customStyle?.angle)
  return {
    brandName: settings.brandName ?? DEFAULT_BRANDING.brandName,
    moduleTitle: settings.moduleTitle ?? DEFAULT_BRANDING.moduleTitle,
    logoMark: settings.logoMark ?? '',
    logoImage: settings.logoImage ?? '',
    brandColor: settings.brandColor ?? DEFAULT_BRANDING.brandColor,
    brandPalette: settings.brandPalette ?? DEFAULT_BRANDING.brandPalette,
    customPalette,
    customStyle: {
      angle: Number.isFinite(styleAngle) ? Math.max(0, Math.min(360, Math.round(styleAngle))) : DEFAULT_BRANDING.customStyle.angle,
      tone: TONE_OPTIONS.some((item) => item.value === settings.customStyle?.tone) ? settings.customStyle!.tone! : DEFAULT_BRANDING.customStyle.tone,
    },
    tagline: settings.tagline ?? DEFAULT_BRANDING.tagline,
    loginStyle: settings.loginStyle ?? DEFAULT_BRANDING.loginStyle,
    portalDomain: settings.portalDomain ?? '',
    portalSlug: settings.portalSlug ?? DEFAULT_BRANDING.portalSlug,
    ossEntryUrl: settings.ossEntryUrl ?? '',
    allowedOrigins: settings.allowedOrigins ?? [],
    updatedBy: settings.updatedBy ?? '',
    updatedAt: settings.updatedAt ?? '',
  }
}

export default function BrandPortalPanel() {
  const role = useUIStore((state) => state.currentUser?.role)
  const isAdmin = role === '系统管理员'
  const [form, setForm] = useState<PortalSettings>(() => toForm({}))
  const [paletteDraft, setPaletteDraft] = useState<string[]>(() => [...DEFAULT_BRANDING.customPalette])
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    const load = async () => {
      setLoading(true)
      try {
        const data = isAdmin ? await getPortalSettings() : await getPortalBranding()
        if (!alive) return
        const next = toForm(data)
        setForm(next)
        setPaletteDraft(next.customPalette)
      } catch (error) {
        if (alive) setNotice({ kind: 'error', text: `加载品牌设置失败：${error instanceof Error ? error.message : '未知错误'}` })
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => { alive = false }
  }, [isAdmin])

  const setField = <K extends keyof PortalSettings>(key: K, value: PortalSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const palette = resolveBrandColors(form.brandPalette, form.customPalette)
  const colors = palette.colors
  const lightCover = form.loginStyle === 'minimal' || (form.loginStyle === 'custom' && form.customStyle.tone === 'light')

  const entryLink = useMemo(() => {
    const slug = form.portalSlug.trim() || 'default'
    let base = form.portalDomain.trim()
    if (base && !/^https?:\/\//i.test(base)) base = `https://${base}`
    if (!base) base = typeof window !== 'undefined' ? window.location.origin : 'https://supply.example.com'
    return `${base.replace(/\/+$/, '')}/?portal=${encodeURIComponent(slug)}&from=oss`
  }, [form.portalDomain, form.portalSlug])

  const previewCoverStyle: React.CSSProperties = useMemo(() => {
    const [c0, c1, c2] = colors
    if (form.loginStyle === 'minimal') return { background: `linear-gradient(160deg, ${c2}14 0%, ${c1}30 100%)` }
    if (form.loginStyle === 'glass') return { background: `linear-gradient(135deg, color-mix(in srgb, ${c0} 48%, #171334) 0%, color-mix(in srgb, ${c1} 36%, #171334) 55%, color-mix(in srgb, ${c2} 42%, #171334) 100%)` }
    if (form.loginStyle === 'tech') return { background: `linear-gradient(135deg, ${c0} 0%, #0b0d20 55%, ${c2} 100%), repeating-linear-gradient(0deg, rgba(255,255,255,.06) 0 1px, transparent 1px 26px)` }
    if (form.loginStyle === 'neon') return { background: `radial-gradient(60% 55% at 78% 18%, ${c1}cc, transparent 65%), radial-gradient(50% 50% at 15% 85%, ${c2}99, transparent 62%), #08070f` }
    if (form.loginStyle === 'dark') return { background: `linear-gradient(155deg, #0c0a18 0%, ${c0} 120%)` }
    if (form.loginStyle === 'vibrant') return { background: `linear-gradient(135deg, ${c0} 0%, ${c1} 55%, ${c2} 100%)` }
    if (form.loginStyle === 'custom') {
      const angle = form.customStyle.angle
      if (form.customStyle.tone === 'light') return { background: `linear-gradient(${angle}deg, #fbfaff 0%, color-mix(in srgb, ${c1} 22%, #ffffff) 55%, color-mix(in srgb, ${c2} 24%, #ffffff) 100%)` }
      if (form.customStyle.tone === 'brand') return { background: `linear-gradient(${angle}deg, ${c0} 0%, ${c1} 55%, ${c2} 100%)` }
      return { background: `linear-gradient(${angle}deg, color-mix(in srgb, ${c0} 62%, #14112b) 0%, ${c0} 52%, color-mix(in srgb, ${c2} 58%, #14112b) 100%)` }
    }
    return { background: `linear-gradient(145deg, #14112b 0%, ${c0} 58%, ${c2} 115%)` }
  }, [colors, form.loginStyle, form.customStyle])

  const uploadLogo = (file: File | undefined) => {
    if (!file) return
    if (!/^image\/(png|jpeg|jpg|webp|svg\+xml)$/i.test(file.type)) {
      setNotice({ kind: 'error', text: 'Logo 仅支持 PNG / JPG / WebP / SVG 图片文件' })
      return
    }
    if (file.size > 300 * 1024) {
      setNotice({ kind: 'error', text: 'Logo 图片不能超过 300KB，请压缩后再上传' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setField('logoImage', String(reader.result || ''))
      setNotice({ kind: 'ok', text: '已选择 Logo 图片，保存后将在登录页与顶栏生效' })
    }
    reader.onerror = () => setNotice({ kind: 'error', text: '读取 Logo 图片失败，请重试' })
    reader.readAsDataURL(file)
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(entryLink)
      setNotice({ kind: 'ok', text: '专属入口链接已复制到剪贴板' })
    } catch {
      setNotice({ kind: 'warn', text: `复制失败，请手动复制：${entryLink}` })
    }
  }

  const save = async () => {
    if (!isAdmin) return
    setBusy(true)
    setNotice(null)
    try {
      const next = await savePortalSettings({ ...form })
      const normalized = toForm(next)
      setForm(normalized)
      setPaletteDraft(normalized.customPalette)
      invalidatePortalBranding()
      setNotice({ kind: 'ok', text: '✓ 品牌与专属门户设置已保存，登录页与顶栏已同步更新' })
    } catch (error) {
      setNotice({ kind: 'error', text: `✗ 保存失败：${error instanceof Error ? error.message : '未知错误'}` })
    } finally {
      setBusy(false)
    }
  }

  const selectPalette = (id: PortalSettings['brandPalette']) => {
    if (id === 'custom') {
      const next = [...colors] as [string, string, string]
      setForm((prev) => ({ ...prev, brandPalette: 'custom', customPalette: next, brandColor: next[0] }))
      setPaletteDraft(next)
      return
    }
    const preset = BRAND_PALETTES.find((item) => item.id === id)
    if (!preset) return
    setForm((prev) => ({ ...prev, brandPalette: id, brandColor: preset.colors[0] }))
  }

  const commitCustomColor = (index: number, value: string) => {
    const hex = value.toUpperCase()
    if (!HEX.test(hex)) return false
    setPaletteDraft((prev) => prev.map((item, i) => (i === index ? hex : item)))
    setForm((prev) => {
      const next = [...colors] as [string, string, string]
      next[index] = hex
      return { ...prev, customPalette: next, brandColor: index === 0 ? hex : prev.brandColor }
    })
    return true
  }

  const setCustomColor = (index: number, value: string) => {
    if (commitCustomColor(index, value)) return
    // 允许逐键输入：先保留草稿文本，失焦时再回退/规整为合法色值。
    if (value.length <= 7) setPaletteDraft((prev) => prev.map((item, i) => (i === index ? value : item)))
  }

  const setBrandColor = (value: string) => {
    const hex = value.toUpperCase()
    setForm((prev) => ({
      ...prev,
      brandColor: value,
      customPalette: prev.brandPalette === 'custom' && HEX.test(hex)
        ? [hex, prev.customPalette[1], prev.customPalette[2]]
        : prev.customPalette,
    }))
  }

  const logoText = form.logoMark.trim() || (form.brandName.trim().slice(0, 1) || '链')

  return (
    <div className="brand-portal-panel">
      <SectionCard
        title="品牌识别与专属页面"
        icon={<span aria-hidden="true">✦</span>}
        subtitle="私有化部署或专属云租户可配置自己的品牌、Logo 与页面风格；保存后立即应用到登录页与企业专属入口"
        actions={isAdmin ? (
          <button type="button" className="btn primary brand-save-btn" onClick={() => void save()} disabled={busy || loading}>
            {busy ? '保存中…' : '保存品牌与门户设置'}
          </button>
        ) : <span className="chip">只读 · 管理员可编辑</span>}
      >
        {!isAdmin && <Notice kind="info">当前账号仅可查看品牌门户配置，修改需由系统管理员操作。</Notice>}

        <div className="brand-grid">
          <div className="brand-form">
            <div className="brand-form-row">
              <label>
                <span>模块名称</span>
                <input aria-label="模块名称" value={form.moduleTitle} maxLength={30} disabled={!isAdmin}
                  onChange={(event) => setField('moduleTitle', event.target.value)} />
                <small>显示在系统设置中的模块标题，默认「品牌与专属门户」</small>
              </label>
              <label>
                <span>品牌 / 企业名称</span>
                <input aria-label="品牌名称" value={form.brandName} maxLength={40} disabled={!isAdmin}
                  onChange={(event) => setField('brandName', event.target.value)} />
              </label>
            </div>
            <div className="brand-form-row">
              <label>
                <span>Logo 文字徽标（1–4 字）</span>
                <input aria-label="Logo 文字徽标" value={form.logoMark} maxLength={4} disabled={!isAdmin}
                  placeholder="例如：华 / 智链" onChange={(event) => setField('logoMark', event.target.value)} />
              </label>
              <label>
                <span>品牌主色</span>
                <div className="brand-color-row">
                  <input type="color" aria-label="品牌主色选择器" value={HEX.test(form.brandColor) ? form.brandColor : '#6A5BD8'}
                    disabled={!isAdmin} onChange={(event) => setBrandColor(event.target.value)} />
                  <input aria-label="品牌主色" value={form.brandColor} maxLength={7} disabled={!isAdmin}
                    onChange={(event) => setBrandColor(event.target.value)} />
                </div>
              </label>
            </div>
            <label className="brand-block">
              <span>品牌标语</span>
              <textarea aria-label="品牌标语" rows={2} maxLength={120} value={form.tagline} disabled={!isAdmin}
                placeholder="显示在登录页封面与企业专属入口" onChange={(event) => setField('tagline', event.target.value)} />
            </label>
            <div className="brand-logo-block">
              <div className="brand-logo-preview" style={{ background: form.logoImage ? 'transparent' : form.brandColor }}>
                {form.logoImage ? <img src={form.logoImage} alt="企业 Logo 预览" /> : <span>{logoText}</span>}
              </div>
              <div className="brand-logo-actions">
                <b>企业 Logo</b>
                <small>支持 PNG / JPG / WebP / SVG，最大 300KB；不上传时使用文字徽标</small>
                {isAdmin && (
                  <div>
                    <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>上传 Logo 图片</button>
                    {form.logoImage && <button type="button" className="btn ghost" onClick={() => setField('logoImage', '')}>移除图片</button>}
                    <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="上传 Logo 图片文件"
                      onChange={(event) => { uploadLogo(event.target.files?.[0]); event.target.value = '' }} />
                  </div>
                )}
              </div>
            </div>
          </div>

          <aside className="brand-preview-wrap" aria-label="专属门户预览">
            <div className="brand-preview-label">实时预览 · 登录页品牌</div>
            <div className={`brand-preview-card style-${form.loginStyle}${form.loginStyle === 'custom' ? ` tone-${form.customStyle.tone}` : ''}`}>
              <div className="brand-preview-cover" style={previewCoverStyle}>
                <span className="brand-preview-tag" style={{ borderColor: colors[0], color: lightCover ? colors[0] : '#fff' }}>{form.brandName}</span>
                <b style={{ color: lightCover ? '#1f1a3d' : '#fff' }}>{form.tagline || '供应链的事，智能先想到，你来决定。'}</b>
                <small style={{ color: lightCover ? '#6b6485' : 'rgba(255,255,255,.78)' }}>企业专属门户 · 由企业官网 / 对象存储入口跳转进入</small>
              </div>
              <div className="brand-preview-form">
                <span className="brand-preview-logo" style={{ background: form.logoImage ? 'transparent' : form.brandColor }}>
                  {form.logoImage ? <img src={form.logoImage} alt="" /> : logoText}
                </span>
                <b>{form.brandName}</b>
                <span className="brand-preview-line" />
                <span className="brand-preview-line short" />
                <span className="brand-preview-btn" style={{ background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})` }}>登录</span>
              </div>
            </div>
            <div className="brand-preview-meta">
              <span>专属调色板：{palette.label} · {palette.desc}</span>
            </div>
          </aside>
        </div>

        <div className="brand-appearance-full">
          <div className="brand-style-block">
            <b>页面风格</b>
            <div
              className="brand-style-options" role="radiogroup" aria-label="页面风格"
              style={{
                ['--thumb-c0' as string]: colors[0], ['--thumb-c1' as string]: colors[1],
                ['--thumb-c2' as string]: colors[2], ['--thumb-angle' as string]: `${form.customStyle.angle}deg`,
              } as React.CSSProperties}
            >
              {STYLE_OPTIONS.map((option) => (
                <button
                  key={option.value} type="button" role="radio" aria-checked={form.loginStyle === option.value}
                  disabled={!isAdmin}
                  className={`brand-style-option ${form.loginStyle === option.value ? 'active' : ''} style-${option.value}`}
                  onClick={() => setField('loginStyle', option.value)}
                >
                  <span className="brand-style-thumb">
                    <i />
                  </span>
                  <b>{option.label}</b>
                  <small>{option.desc}</small>
                </button>
              ))}
            </div>
            {form.loginStyle === 'custom' && (
              <div className="brand-custom-panel" aria-label="自定义页面风格">
                <label className="brand-custom-angle">
                  <span>渐变角度 <em>{form.customStyle.angle}°</em></span>
                  <input
                    type="range" min={0} max={360} step={5} aria-label="自定义渐变角度"
                    disabled={!isAdmin} value={form.customStyle.angle}
                    onChange={(event) => setField('customStyle', { ...form.customStyle, angle: Number(event.target.value) })}
                  />
                </label>
                <div className="brand-tone-options" role="radiogroup" aria-label="自定义封面色调">
                  {TONE_OPTIONS.map((tone) => (
                    <button
                      key={tone.value} type="button" role="radio" aria-checked={form.customStyle.tone === tone.value}
                      disabled={!isAdmin}
                      className={`brand-tone-option ${form.customStyle.tone === tone.value ? 'active' : ''}`}
                      onClick={() => setField('customStyle', { ...form.customStyle, tone: tone.value })}
                    >{tone.label}</button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="brand-palette-block">
            <b>页面调色板</b>
            <div className="brand-palette-options" role="radiogroup" aria-label="页面调色板">
              {BRAND_PALETTES.map((item) => (
                <button
                  key={item.id} type="button" role="radio" aria-checked={form.brandPalette === item.id}
                  disabled={!isAdmin}
                  className={`brand-palette-option ${form.brandPalette === item.id ? 'active' : ''}`}
                  onClick={() => selectPalette(item.id)}
                >
                  <span className="brand-palette-swatches" aria-hidden="true">
                    {item.colors.map((color) => <i key={color} style={{ background: color }} />)}
                  </span>
                  <b>{item.label}</b>
                  <small>{item.desc}</small>
                </button>
              ))}
              <button
                type="button" role="radio" aria-checked={form.brandPalette === 'custom'}
                disabled={!isAdmin}
                className={`brand-palette-option brand-palette-custom ${form.brandPalette === 'custom' ? 'active' : ''}`}
                onClick={() => selectPalette('custom')}
              >
                <span className="brand-palette-swatches" aria-hidden="true">
                  {colors.map((color) => <i key={color} style={{ background: color }} />)}
                </span>
                <b>自定义</b>
                <small>自选三色组成专属配色</small>
              </button>
            </div>
            {form.brandPalette === 'custom' && (
              <div className="brand-custom-palette" aria-label="自定义调色板">
                {['主色', '辅助色', '点缀色'].map((label, index) => (
                  <label key={label}>
                    <span>{label}</span>
                    <div className="brand-color-row">
                      <input
                        type="color" aria-label={`自定义${label}`} disabled={!isAdmin}
                        value={HEX.test(colors[index]) ? colors[index] : '#6A5BD8'}
                        onChange={(event) => setCustomColor(index, event.target.value)}
                      />
                      <input
                        aria-label={`自定义${label}色值`} value={paletteDraft[index] ?? colors[index]} maxLength={7} disabled={!isAdmin}
                        onChange={(event) => setCustomColor(index, event.target.value)}
                        onBlur={(event) => { if (!commitCustomColor(index, event.target.value.trim())) setPaletteDraft((prev) => prev.map((item, i) => (i === index ? colors[index] : item))) }}
                      />
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        {notice && <div className="brand-notice"><Notice kind={notice.kind === 'ok' ? 'success' : notice.kind}>{notice.text}</Notice></div>}
      </SectionCard>

      <SectionCard
        title="专属网址与企业 OSS / 门户跳转"
        icon={<span aria-hidden="true">🌐</span>}
        actions={isAdmin ? (
          <button type="button" className="btn primary" onClick={() => void save()} disabled={busy || loading}>{busy ? '保存中…' : '保存设置'}</button>
        ) : <span className="chip">只读</span>}
      >
        <div className="portal-simple-grid">
          <label>
            <span>专属域名</span>
            <input aria-label="专属域名" value={form.portalDomain} disabled={!isAdmin}
              placeholder="https://supply.your-company.com"
              onChange={(event) => setField('portalDomain', event.target.value)} />
          </label>
          <div className="portal-entry-field">
            <b>专属入口链接</b>
            <div className="portal-entry-input-row">
              <input aria-label="专属入口链接" readOnly value={entryLink} onFocus={(event) => event.target.select()} />
              <button type="button" className="btn ghost" onClick={() => void copyLink()}>复制链接</button>
              <button type="button" className="btn ghost" onClick={() => window.open(entryLink, '_blank', 'noopener')}>预览登录页</button>
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  )
}
