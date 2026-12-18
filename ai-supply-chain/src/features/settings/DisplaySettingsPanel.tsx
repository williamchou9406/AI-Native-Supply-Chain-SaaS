import { useState } from 'react'
import { Palette } from 'lucide-react'
import { useUIStore, type Appearance, type Density, type MotionPreference } from '../../store/ui'
import Toggle from '../../components/common/Toggle'

type SectionKey = 'appearance' | 'accent' | 'density' | 'motion' | 'dock'

const SECTIONS: Array<{ key: SectionKey; label: string; icon: string }> = [
  { key: 'appearance', label: '外观', icon: '◐' },
  { key: 'accent', label: '强调色', icon: '◉' },
  { key: 'density', label: '文字与密度', icon: 'Aa' },
  { key: 'motion', label: '动态效果', icon: '≈' },
  { key: 'dock', label: '功能坞', icon: '▤' },
]

const APPEARANCE_OPTIONS: Array<{ value: Appearance; label: string; desc: string }> = [
  { value: 'light', label: '浅色', desc: '明亮清爽的浅色界面' },
  { value: 'dark', label: '深色', desc: '适合夜间与大屏展示' },
  { value: 'system', label: '自动', desc: '跟随系统外观自动切换' },
]

const PALETTES: Array<{ value: 'classic' | 'soft' | 'contrast' | 'accessible'; label: string; desc: string; swatch: string[] }> = [
  { value: 'classic', label: '发布会经典', desc: '人场货紫青配色', swatch: ['#6A5BD8', '#22C1C3', '#F59E0B'] },
  { value: 'soft', label: '柔和', desc: '低饱和柔和配色', swatch: ['#8B7FD8', '#7CC8C8', '#E8B57A'] },
  { value: 'contrast', label: '高对比', desc: '更清晰的前景对比', swatch: ['#2B1FA8', '#006B6B', '#9A4A00'] },
  { value: 'accessible', label: '色弱友好', desc: '避免红绿混淆', swatch: ['#3346C4', '#0F766E', '#B45309'] },
]

const DENSITY_OPTIONS: Array<{ value: Density; label: string; desc: string }> = [
  { value: 'comfortable', label: '标准', desc: '当前舒适间距，适合大多数屏幕' },
  { value: 'compact', label: '紧凑', desc: '缩小卡片内边距与间距，一屏查看更多信息' },
]

const MOTION_OPTIONS: Array<{ value: MotionPreference; label: string; desc: string }> = [
  { value: 'normal', label: '标准', desc: '保留页面切换与卡片过渡动效' },
  { value: 'reduced', label: '减弱', desc: '关闭装饰性动画与长过渡，操作更干脆' },
]

export default function DisplaySettingsPanel() {
  const [section, setSection] = useState<SectionKey>('appearance')
  const appearance = useUIStore((state) => state.appearance)
  const density = useUIStore((state) => state.density)
  const motion = useUIStore((state) => state.motion)
  const palette = useUIStore((state) => state.palette)
  const dockFolded = useUIStore((state) => state.dockFolded)
  const setAppearance = useUIStore((state) => state.setAppearance)
  const setDensity = useUIStore((state) => state.setDensity)
  const setMotion = useUIStore((state) => state.setMotion)
  const setPalette = useUIStore((state) => state.setPalette)
  const toggleDock = useUIStore((state) => state.toggleDock)

  const active = SECTIONS.find((item) => item.key === section)!

  return (
    <div className="mac-settings" role="region" aria-label="页面展示参数">
      <div className="mac-settings-titlebar">
        <span className="ui-card-icon" aria-hidden="true"><Palette size={15} /></span>
        <b>页面展示</b>
        <small>外观、强调色、文字密度与动态效果 · 自动保存到当前浏览器</small>
      </div>
      <div className="mac-settings-body">
        <nav className="mac-settings-sidebar" aria-label="页面展示分类">
          {SECTIONS.map((item) => (
            <button
              key={item.key} type="button"
              className={`mac-side-item ${section === item.key ? 'active' : ''}`}
              aria-current={section === item.key ? 'true' : undefined}
              onClick={() => setSection(item.key)}
            >
              <span className="mac-side-icon" aria-hidden="true">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mac-settings-detail">
          <div className="mac-detail-head">
            <h3>{active.label}</h3>
          </div>

          {section === 'appearance' && (
            <div className="mac-option-grid appearance-grid" role="radiogroup" aria-label="外观模式">
              {APPEARANCE_OPTIONS.map((option) => (
                <button
                  key={option.value} type="button" role="radio" aria-checked={appearance === option.value}
                  className={`mac-appearance-option ${appearance === option.value ? 'active' : ''}`}
                  onClick={() => setAppearance(option.value)}
                >
                  <span className={`mac-appearance-preview theme-${option.value}`} aria-hidden="true">
                    <i className="mac-pv-side" /><i className="mac-pv-card" /><i className="mac-pv-bar" />
                  </span>
                  <b>{option.label}</b>
                  <small>{option.desc}</small>
                </button>
              ))}
            </div>
          )}

          {section === 'accent' && (
            <div className="mac-option-list" role="radiogroup" aria-label="强调色">
              {PALETTES.map((item) => (
                <button
                  key={item.value} type="button" role="radio" aria-checked={palette === item.value}
                  className={`mac-row-option ${palette === item.value ? 'active' : ''}`}
                  onClick={() => setPalette(item.value)}
                >
                  <span className="mac-swatches" aria-hidden="true">
                    {item.swatch.map((color) => <i key={color} style={{ background: color }} />)}
                  </span>
                  <span className="mac-row-copy"><b>{item.label}</b><small>{item.desc}</small></span>
                  <span className="mac-radio-dot" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          {section === 'density' && (
            <div className="mac-option-list" role="radiogroup" aria-label="文字与密度">
              {DENSITY_OPTIONS.map((option) => (
                <button
                  key={option.value} type="button" role="radio" aria-checked={density === option.value}
                  className={`mac-row-option ${density === option.value ? 'active' : ''}`}
                  onClick={() => setDensity(option.value)}
                >
                  <span className={`mac-density-thumb density-${option.value}`} aria-hidden="true"><i /><i /><i /></span>
                  <span className="mac-row-copy"><b>{option.label}</b><small>{option.desc}</small></span>
                  <span className="mac-radio-dot" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          {section === 'motion' && (
            <div className="mac-option-list" role="radiogroup" aria-label="动态效果">
              {MOTION_OPTIONS.map((option) => (
                <button
                  key={option.value} type="button" role="radio" aria-checked={motion === option.value}
                  className={`mac-row-option ${motion === option.value ? 'active' : ''}`}
                  onClick={() => setMotion(option.value)}
                >
                  <span className={`mac-motion-thumb motion-${option.value}`} aria-hidden="true">→</span>
                  <span className="mac-row-copy"><b>{option.label}</b><small>{option.desc}</small></span>
                  <span className="mac-radio-dot" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          {section === 'dock' && (
            <div className="mac-option-list">
              <div className="mac-row-option static">
                <span className="mac-row-copy"><b>显示悬浮功能坞</b><small>可拖动位置、可收起到页面侧边；图标点击进入对应功能页</small></span>
                <Toggle label="显示悬浮功能坞" checked={!dockFolded} onChange={toggleDock} />
              </div>
              <div className="mac-row-option static">
                <span className="mac-row-copy"><b>当前生效设置</b><small>外观：{appearance === 'light' ? '浅色' : appearance === 'dark' ? '深色' : '自动'} · 强调色：{PALETTES.find((item) => item.value === palette)?.label} · 密度：{density === 'compact' ? '紧凑' : '标准'} · 动效：{motion === 'reduced' ? '减弱' : '标准'}</small></span>
                <span className="chip">已自动保存</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
