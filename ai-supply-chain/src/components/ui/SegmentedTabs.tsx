import type { ReactNode } from 'react'

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
  disabled?: boolean
}

/** 分段切换（沿用现有 .seg2 视觉样式，补充 tablist 语义）。 */
export function SegmentedTabs<T extends string>({ options, value, onChange, ariaLabel = '切换视图', className = '' }: {
  options: SegmentOption<T>[]
  value: T
  onChange: (next: T) => void
  ariaLabel?: string
  className?: string
}) {
  return (
    <div className={`seg2 ui-tabs ${className}`.trim()} role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? 'active' : ''}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
