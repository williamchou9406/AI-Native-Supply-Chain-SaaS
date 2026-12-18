import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'

export function SearchInput({ value, onChange, placeholder = '搜索…', ariaLabel }: {
  value: string; onChange: (value: string) => void; placeholder?: string; ariaLabel?: string
}) {
  return (
    <label className="ui-search">
      <Search size={13} aria-hidden="true" />
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={ariaLabel || placeholder} />
      {value && <button type="button" onClick={() => onChange('')} aria-label="清空搜索"><X size={12} /></button>}
    </label>
  )
}

export function MultiSelect({ label, options, selected, onChange, allLabel = '全部' }: {
  label: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
  allLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])
  const toggle = (option: string) => onChange(selected.includes(option) ? selected.filter((item) => item !== option) : [...selected, option])
  return (
    <div className="ui-multiselect" ref={ref}>
      <button type="button" className="ui-tool-btn" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {label}{selected.length ? ` · ${selected.length}` : ` · ${allLabel}`} <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div className="ui-multiselect-panel" role="group" aria-label={label}>
          <div className="ui-multiselect-actions">
            <button type="button" onClick={() => onChange([])}>清空 · {allLabel}</button>
            <button type="button" onClick={() => onChange([...options])}>全选</button>
          </div>
          <div className="ui-multiselect-list">
            {options.length === 0 && <span className="ui-multiselect-empty">暂无可选项</span>}
            {options.map((option) => {
              const on = selected.includes(option)
              return (
                <button type="button" key={option} className={`ui-multiselect-option ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(option)}>
                  <span className="ui-multiselect-box">{on && <Check size={11} aria-hidden="true" />}</span>
                  <span>{option}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function Toolbar({ children, right, className = '' }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={`ui-toolbar ${className}`.trim()}>
      <div className="ui-toolbar-main">{children}</div>
      {right && <div className="ui-toolbar-right">{right}</div>}
    </div>
  )
}
