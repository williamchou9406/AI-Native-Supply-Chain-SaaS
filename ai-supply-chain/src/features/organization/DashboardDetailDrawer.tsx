import { useState, type ReactNode } from 'react'
import { trackBehavior } from '../../api/client'
import { useDialogA11y } from '../../hooks/useDialogA11y'

export type DashboardCardKey = 'members' | 'authorizers' | 'issues' | 'tasks'

export interface DetailItem {
  title: string
  lines: string[]
  /** 点击该明细项要跳转的配置页面；缺省表示仅展示。 */
  screen?: string
  /** 跳转目标的可读名称，用于二次确认提示。 */
  targetLabel?: string
}

/** 权限运行看板明细抽屉：点击某条明细 → 二次确认 → 跳转对应配置页，并记录操作习惯。 */
export default function DashboardDetailDrawer({
  active, onClose, items, onNavigate,
}: {
  active: DashboardCardKey | null
  onClose: () => void
  items: Record<DashboardCardKey, DetailItem>
  onNavigate: (screen: string) => void
}) {
  const [pending, setPending] = useState<{ line: string; item: DetailItem } | null>(null)
  const drawerRef = useDialogA11y(!!active, onClose)
  const confirmRef = useDialogA11y(!!pending, () => setPending(null))
  if (!active) return null
  const item = items[active]

  const askNavigate = (line: string) => {
    if (!item.screen) return
    setPending({ line, item })
  }

  const confirmNavigate = () => {
    if (!pending) return
    const { item: target, line } = pending
    //智能助理记录跳转操作习惯，用于学习用户从看板到配置页的偏好路径。
    void trackBehavior('dashboard.detail.navigate', target.screen, {
      summary: `从权限看板「${item.title}」跳转到${target.targetLabel || '配置页'}`,
      card: active,
      targetLabel: target.targetLabel,
      detail: line,
    })
    setPending(null)
    onNavigate(target.screen!)
    onClose()
  }

  return (
    <div className="org-drawer-overlay" onClick={onClose}>
      <aside ref={drawerRef} className="org-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`权限运行看板明细 ${item.title}`}>
        <div className="org-drawer-head">
          <div>
            <div className="kicker">权限运行看板 · 明细</div>
            <h3>{item.title}</h3>
          </div>
          <button className="org-drawer-close" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="org-drawer-body">
          {item.lines.length ? item.lines.map((line, i) => (
            <div
              className={`org-detail-line ${item.screen ? 'clickable' : ''}`}
              key={i}
              onClick={() => askNavigate(line)}
              role={item.screen ? 'button' : undefined}
              tabIndex={item.screen ? 0 : undefined}
              onKeyDown={(e) => { if (item.screen && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); askNavigate(line) } }}
            >
              <span className="dot" />{line}
              {item.screen && <span className="org-detail-go">跳转 →</span>}
            </div>
          )) : <div className="side-note">当前权限范围内暂无明细。</div>}
        </div>
        <div className="side-note org-drawer-hint">点击明细项可跳转到对应配置页面（跳转前会二次确认，避免误触）。</div>
      </aside>

      {pending && (
        <div className="org-confirm-overlay" onClick={() => setPending(null)}>
          <div ref={confirmRef} className="org-confirm" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true" aria-label="确认跳转">
            <div className="org-confirm-icon">↗</div>
            <h4>确认跳转？</h4>
            <p>即将从「{item.title}」跳转到 <b>{pending.item.targetLabel || '对应配置页'}</b>。若为误触，请取消。</p>
            <div className="org-confirm-detail">{pending.line}</div>
            <div className="org-confirm-actions">
              <button className="org-btn" onClick={() => setPending(null)}>取消</button>
              <button className="org-btn primary" onClick={confirmNavigate}>确认跳转</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function DashboardCard({
  label, value, desc, color, onClick,
}: {
  label: string; value: string; desc: string; color?: string; onClick: () => void
}) {
  return (
    <div className="kpi org-kpi" onClick={onClick} role="button" tabIndex={0}
      onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } }}>
      <div className="kl">{label}</div>
      <div className="kv" style={color ? { color } : undefined}>{value}</div>
      <div className="kd">{desc}</div>
      <div className="spark">✦</div>
    </div>
  )
}

export function SectionBlock({ title, icon, children, extra }: { title: string; icon: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="card org-section">
      <h3><span className="tag ren-bg">{icon}</span>{title}<span className="spacer" />{extra}</h3>
      {children}
    </div>
  )
}
