import type { ReactNode } from 'react'

interface WinProps {
  url: string
  children: ReactNode
}

/** 正式产品的内容容器，无原型窗口装饰。 */
export default function Win({ children }: WinProps) {
  return <section className="panel">{children}</section>
}

interface SectionHeadProps {
  kicker: string
  title: ReactNode
  desc?: string
  swatches?: boolean
  active?: 'ren' | 'chang' | 'huo'
  extra?: string
}

export function SectionHead({ kicker, title, desc, swatches, active, extra }: SectionHeadProps) {
  return (
    <div className="section-head">
      <div>
        <div className="kicker">{kicker}</div>
        <div className="h1">{title}</div>
        {desc && <p className="muted" style={{ marginTop: 8 }}>{desc}</p>}
      </div>
      {swatches && (
        <div className="swatches">
          <span style={{ background: 'var(--ren)' }} className={active === 'ren' ? 'on' : ''} />
          <span style={{ background: 'var(--chang)' }} className={active === 'chang' ? 'on' : ''} />
          <span style={{ background: 'var(--huo)' }} className={active === 'huo' ? 'on' : ''} />
          {extra && <span className="chip ai">{extra}</span>}
        </div>
      )}
    </div>
  )
}

export function Kpi({ label, value, desc, color, onClick, hint }: {
  label: string; value: string; desc: string; color?: string; onClick?: () => void; hint?: string
}) {
  const content = (
    <>
      <div className="kl">{label}</div>
      <div className="kv" style={color ? { color } : undefined}>{value}</div>
      <div className="kd">{desc}</div>
      <div className="spark">✦</div>
    </>
  )
  return onClick ? (
    <button type="button" className="kpi kpi-clickable" onClick={onClick} title={hint} aria-label={`${label}：${value}，${desc}${hint ? `，${hint}` : ''}`}>
      {content}
    </button>
  ) : <div className="kpi" title={hint}>{content}</div>
}
