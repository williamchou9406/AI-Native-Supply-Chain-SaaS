import type { ReactNode } from 'react'

interface SectionCardProps {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  icon?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
  id?: string
  nested?: boolean
}

/** 内容页统一卡片：所有业务卡片共用同一圆角、边框、阴影、标题与间距体系。 */
export function SectionCard({ title, subtitle, actions, icon, children, footer, className = '', id, nested = false }: SectionCardProps) {
  return (
    <section id={id} className={`ui-card ${nested ? 'ui-card-nested' : ''} ${className}`.trim()}>
      {(title || actions) && (
        <header className="ui-card-head">
          <div className="ui-card-heading">
            {icon && <span className="ui-card-icon" aria-hidden="true">{icon}</span>}
            <div>
              {title && <h3 className="ui-card-title">{title}</h3>}
              {subtitle && <p className="ui-card-subtitle">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="ui-card-actions">{actions}</div>}
        </header>
      )}
      <div className="ui-card-body">{children}</div>
      {footer && <footer className="ui-card-foot">{footer}</footer>}
    </section>
  )
}
