import type { ReactNode } from 'react'

export type NoticeKind = 'success' | 'warn' | 'error' | 'info'

/** 统一提示条：异步结果通过 aria-live 通知辅助技术。 */
export function Notice({ kind = 'info', children, className = '' }: { kind?: NoticeKind; children: ReactNode; className?: string }) {
  return (
    <div
      className={`ui-notice ui-notice-${kind} ${className}`.trim()}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live={kind === 'error' ? 'assertive' : 'polite'}
    >
      {children}
    </div>
  )
}
