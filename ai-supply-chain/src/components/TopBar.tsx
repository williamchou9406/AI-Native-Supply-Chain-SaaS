import { useUIStore } from '../store/ui'
import type { ScreenId } from '../types'

const screens: { id: ScreenId; label: string }[] = [
  { id: 'home', label: '首页' },
  { id: 'plan', label: '场景预案' },
  { id: 'ren', label: '组织架构' },
  { id: 'chang', label: '场地管理' },
  { id: 'huo', label: '商品管理' },
  { id: 'logi', label: '物流管理' },
  { id: 'settings', label: '系统设置' },
]

export default function TopBar() {
  const theme = useUIStore((s) => s.theme)
  const palette = useUIStore((s) => s.palette)
  const screen = useUIStore((s) => s.screen)
  const setScreen = useUIStore((s) => s.setScreen)
  const toggleTheme = useUIStore((s) => s.toggleTheme)
  const setPalette = useUIStore((s) => s.setPalette)
  const currentUser = useUIStore((s) => s.currentUser)
  const logout = useUIStore((s) => s.logout)

  return (
    <header className="topbar">
      <div className="brand">
        <span className="dot" />
        <span>AI Native 供应链 <small>智能管理系统</small></span>
      </div>
      <nav className="nav">
        {screens.map((s) => (
          <button
            key={s.id}
            className={screen === s.id ? 'active' : ''}
            onClick={() => setScreen(s.id)}
            style={s.id === 'plan' ? { color: 'var(--huo)' } : s.id === 'logi' ? { color: 'var(--accent)' } : undefined}
          >
            {s.label}
          </button>
        ))}
      </nav>
      <div className="spacer" />
      {currentUser && (
        <div className="chip ai" title={currentUser.scope} style={{ cursor: 'default' }}>
          {currentUser.name} · {currentUser.role}
          <button onClick={logout} style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11, fontWeight: 700, padding: 0, marginLeft: 4 }}>退出</button>
        </div>
      )}
      <div className="ctrl">
        <select className="palette" value={palette} onChange={(e) => setPalette(e.target.value as typeof palette)} title="人场货调色板">
          <option value="classic">调色板 · 发布会经典</option>
          <option value="soft">调色板 · 柔和</option>
          <option value="contrast">调色板 · 高对比</option>
          <option value="accessible">调色板 · 色弱友好</option>
        </select>
        <button className="theme-toggle" onClick={toggleTheme} title="切换浅色/深色" aria-label="切换主题">
          <span className="lbl l-l">浅</span>
          <span className="lbl l-d">深</span>
          <span className="knob">{theme === 'dark' ? '☾' : '☀'}</span>
        </button>
      </div>
    </header>
  )
}
