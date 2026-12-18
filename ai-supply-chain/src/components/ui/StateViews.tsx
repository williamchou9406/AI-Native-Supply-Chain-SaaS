import type { ReactNode } from 'react'

/** 共享加载骨架（支持 reduced motion，见 ui.css）。 */
export function Skeleton({ lines = 3, height = 14 }: { lines?: number; height?: number }) {
  return (
    <div className="ui-skeleton" aria-hidden="true">
      {Array.from({ length: Math.max(1, lines) }).map((_, index) => (
        <span key={index} style={{ height, width: index === lines - 1 ? '62%' : '100%' }} />
      ))}
    </div>
  )
}

export function LoadingState({ label = '正在加载…', lines = 4 }: { label?: string; lines?: number }) {
  return (
    <div className="ui-state ui-loading" role="status" aria-live="polite" aria-busy="true">
      <Skeleton lines={lines} />
      <span className="ui-state-text">{label}</span>
    </div>
  )
}

export function ErrorState({ message, onRetry, title = '数据加载失败' }: { message?: string; onRetry?: () => void; title?: string }) {
  return (
    <div className="ui-state ui-error" role="alert">
      <div className="ui-state-title">{title}</div>
      {message && <p>{message}</p>}
      {onRetry && (
        <button type="button" className="btn ghost" style={{ width: 'auto', padding: '0 18px', height: 36 }} onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  )
}

export function EmptyState({ title, desc, action }: { title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="ui-state ui-empty">
      <div className="ui-state-title">{title}</div>
      {desc && <p>{desc}</p>}
      {action}
    </div>
  )
}
