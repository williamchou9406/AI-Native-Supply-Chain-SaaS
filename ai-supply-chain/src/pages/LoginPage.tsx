import { useState } from 'react'
import { useUIStore, type UserRole } from '../store/ui'
import { api, setToken } from '../api/client'
import { usePortalBranding } from '../features/settings/usePortalBranding'
import { resolveBrandColors } from '../features/settings/brandPalettes'

interface LoginResponse { token: string; user: {
  id: string; name: string; role: string; scope: string; tenantId?: string; amountPermission: boolean
  allLocations?: boolean; allowedLocations?: string[]; allowedLocationIds?: string[]; permissions?: string[]
} }
type Tab = 'login' | 'register'

// 生产环境不内置演示口令；仅开发环境展示可一键填充的演示账号。
const demoAccounts = import.meta.env.DEV ? [
  { label: '系统管理员', username: 'admin', password: 'Admin@123456', desc: '全租户 · 连接器 / 权限 / 审计' },
  { label: '普通用户', username: 'user', password: 'User@123456', desc: '本店数据范围 · 只读分析 + 调货申请' },
] : []

const oaProviders = [
  { key: 'feishu', label: '飞书', mark: '飞' },
  { key: 'wecom', label: '企业微信', mark: '企' },
  { key: 'dingtalk', label: '钉钉', mark: '钉' },
]

export default function LoginPage() {
  const [tab, setTab] = useState<Tab>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(false)
  const [ssoHint, setSsoHint] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const showDemoAccounts = !import.meta.env.PROD
  const login = useUIStore((s) => s.login)
  const branding = usePortalBranding()

  const doLogin = () => {
    if (loading) return
    if (!username.trim() || !password) { setError('请输入账号和密码'); return }
    setLoading(true); setError('')
    api<LoginResponse>('/api/auth/login', {
      method: 'POST', body: { username: username.trim(), password }, auth: false,
    }).then((res) => {
      setToken(res.token)
      login({
        id: res.user.id, name: res.user.name, role: res.user.role as UserRole,
        scope: res.user.scope, tenantId: res.user.tenantId,
        amountPermission: !!res.user.amountPermission,
        allLocations: !!res.user.allLocations,
        allowedLocations: res.user.allowedLocations || [],
        allowedLocationIds: res.user.allowedLocationIds || [],
        permissions: res.user.permissions || [],
      })
    }).catch((e) => {
      console.error('登录失败', e)
      setError(e instanceof Error ? e.message : '登录失败')
    }).finally(() => setLoading(false))
  }

  const doRegister = () => {
    if (loading) return
    if (!username.trim() || !name.trim() || !password) { setError('请填写账号、姓名和密码'); return }
    if (password !== confirmPwd) { setError('两次输入的密码不一致'); return }
    setLoading(true); setError('')
    api<{ username: string; name: string; role: string }>('/api/auth/register', {
      method: 'POST', body: { username: username.trim(), name: name.trim(), password, inviteCode: inviteCode.trim() || undefined }, auth: false,
    }).then((res) => {
      setSuccess(`账号 ${res.username} 创建成功（角色：${res.role}），请使用账号密码登录`)
      setTab('login'); setPassword(''); setConfirmPwd(''); setError('')
    }).catch((e) => {
      console.error('注册失败', e)
      setError(e instanceof Error ? e.message : '注册失败')
    }).finally(() => setLoading(false))
  }

  const fillDemo = (u: string, p: string) => {
    setTab('login'); setUsername(u); setPassword(p); setError(''); setSuccess(''); setSsoHint('')
  }

  const handleSso = (provider: string) => {
    setSsoHint(`${provider} 企业身份登录需管理员完成 办公系统 / 对象存储 对接配置后启用。当前演示环境请使用下方账号密码登录。`)
  }

  const brandColor = /^#[0-9a-fA-F]{6}$/.test(branding.brandColor || '') ? branding.brandColor : '#6A5BD8'
  const palette = resolveBrandColors(branding.brandPalette, branding.customPalette)
  const customTone = branding.loginStyle === 'custom' ? ` tone-${branding.customStyle?.tone || 'dark'}` : ''
  const customAngle = `${branding.customStyle?.angle ?? 150}deg`
  const logoMark = branding.logoMark || branding.brandName.slice(0, 1) || '链'
  const tagline = branding.tagline || '供应链的事，智能先想到，你来决定。'
  return (
    <div
      className={`login-page style-${branding.loginStyle || 'classic'}${customTone}`}
      style={{ ['--brand-accent' as string]: brandColor, ['--brand-accent2' as string]: palette.colors[1], ['--brand-accent3' as string]: palette.colors[2], ['--brand-angle' as string]: customAngle } as React.CSSProperties}
    >
      <div className="login-left">
        <span className="orb a" /><span className="orb b" />
        <div className="login-brand">
          <span className="tag">{branding.brandName} · 供应链与门店操作系统</span>
          {branding.tagline && branding.tagline !== '供应链的事，智能先想到，你来决定。' ? (
            <h1>{tagline}</h1>
          ) : (
            <h1>供应链的事，<br /><em>智能先想到，</em><br />你来决定。</h1>
          )}
          <p>商超、汽车门店、餐饮连锁、洗衣店、便利店、药店、生鲜店……凡有「供应链 + 门店」的场景皆可使用。以人为核心、以场为空间、以货为对象，智能主动巡检、提前预警、带好方案，让每一次调货都有据可依、有人负责、有迹可循。</p>
          <div className="values">
            <div className="value"><b>看得见</b><span>人场货全景可视</span></div>
            <div className="value"><b>问得清</b><span>智能对话理解</span></div>
            <div className="value"><b>调得动</b><span>自然语言即操作</span></div>
          </div>
        </div>
      </div>

      <div className="login-right">
        <div className="login-card">
          <div className={`logo ${branding.logoImage ? 'has-image' : ''}`} style={{ background: branding.logoImage ? 'transparent' : brandColor }}>
            {branding.logoImage ? <img src={branding.logoImage} alt={`${branding.brandName} Logo`} /> : <span>{logoMark}</span>}
          </div>
          {branding.fromOss && (
            <div className="login-portal-entry" role="status">由企业门户 / 对象存储入口进入 · {branding.brandName}</div>
          )}
          <div className="login-brand-name">{branding.brandName}</div>
          <h2>{tab === 'login' ? '欢迎回来' : '创建账号'}</h2>
          <div className="sub">{tab === 'login' ? '登录以继续你的供应链工作台' : '注册普通用户账号，开始使用系统'}</div>
          <div className="tabs" role="tablist" aria-label="登录或注册">
            <button type="button" role="tab" aria-selected={tab === 'login'} className={tab === 'login' ? 'active' : ''} onClick={() => { setTab('login'); setError(''); setSuccess('') }}>登录</button>
            <button type="button" role="tab" aria-selected={tab === 'register'} className={tab === 'register' ? 'active' : ''} onClick={() => { setTab('register'); setError(''); setSuccess('') }}>注册</button>
          </div>

          {tab === 'login' ? (
            <div>
              <div className="field"><label htmlFor="login-username">账号</label><input id="login-username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="请输入登录账号" onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && doLogin()} /></div>
              <div className="field"><label htmlFor="login-password">密码</label><input id="login-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入密码" onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && doLogin()} /></div>
              <button type="button" className="btn" onClick={doLogin} disabled={loading} aria-busy={loading}>{loading ? '登录中…' : '登录'}</button>
              {error && <p className="form-msg error" role="alert">{error}</p>}
              {success && <p className="form-msg success" role="status">{success}</p>}

              {showDemoAccounts && (
                <>
                  <div className="divider">演示账号（点击自动填充）</div>
                  <div className="demo-accounts">
                    {demoAccounts.map((a) => (
                      <button type="button" key={a.username} className="demo-account" onClick={() => fillDemo(a.username, a.password)}>
                        <span className="da-label">{a.label}</span>
                        <code>{a.username} / {a.password}</code>
                        <small>{a.desc}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="divider">企业身份登录（办公系统 / 对象存储）</div>
              <div className="sso-grid">
                {oaProviders.map((p) => (
                  <button type="button" key={p.key} className="sso-btn" onClick={() => handleSso(p.label)}>
                    <span className="sso-mark">{p.mark}</span>{p.label}
                  </button>
                ))}
                <button type="button" className="sso-btn oss" onClick={() => handleSso('统一身份认证')}>
                  <span className="sso-mark">统</span>统一身份认证
                </button>
              </div>
              <p className="sso-note">支持飞书 / 企业微信 / 钉钉等 办公系统单点登录，以及企业对象存储（标准授权 / 单点登录）统一身份认证，登录后自动同步组织架构与权限。</p>
              {ssoHint && <p className="form-msg hint" role="status">{ssoHint}</p>}
            </div>
          ) : (
            <div>
              <div className="field"><label htmlFor="reg-username">登录账号</label><input id="reg-username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="字母/数字/下划线，至少 3 位" /></div>
              <div className="field"><label htmlFor="reg-name">姓名</label><input id="reg-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="请输入真实姓名" /></div>
              <div className="field"><label htmlFor="reg-password">密码</label><input id="reg-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 8 位" /></div>
              <div className="field"><label htmlFor="reg-confirm">确认密码</label><input id="reg-confirm" type="password" autoComplete="new-password" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} placeholder="再次输入密码" /></div>
              <div className="field"><label htmlFor="reg-invite">邀请码（如管理员已启用）</label><input id="reg-invite" value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} placeholder="选填，由管理员提供" /></div>
              <button type="button" className="btn" onClick={doRegister} disabled={loading} aria-busy={loading}>{loading ? '创建中…' : '创建账号'}</button>
              {error && <p className="form-msg error" role="alert">{error}</p>}
              <p className="note">注册账号默认为普通用户角色，仅可访问本店数据范围。管理员账号由系统预置。</p>
            </div>
          )}
        </div>
      </div>

      <div className="login-copyright">© 2026 {branding.brandName} · 企业版权所有</div>
    </div>
  )
}
