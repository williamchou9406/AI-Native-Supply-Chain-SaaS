import type { ReactNode } from 'react'
import { useDialogA11y } from '../../hooks/useDialogA11y'

/** 统一弹窗：焦点陷阱、Escape 关闭、背景点击关闭与焦点归还。 */
export function Dialog({ open, onClose, title, children, className = '' }: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  className?: string
}) {
  const dialogRef = useDialogA11y(open, onClose)
  if (!open) return null
  return (
    <div className="ui-modal-mask" onClick={onClose}>
      <div
        ref={dialogRef}
        className={`ui-modal glass ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}
