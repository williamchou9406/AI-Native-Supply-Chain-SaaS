import { useState } from 'react'

interface ToggleProps {
  defaultOn?: boolean
  checked?: boolean
  onChange?: (checked: boolean) => void
  disabled?: boolean
  label?: string
}

export default function Toggle({ defaultOn = true, checked, onChange, disabled, label }: ToggleProps) {
  const [internal, setInternal] = useState(defaultOn)
  const on = checked ?? internal
  return (
    <button
      type="button"
      className={`toggle ${on ? 'on' : ''}`}
      onClick={() => {
        if (disabled) return
        if (checked === undefined) setInternal(!on)
        onChange?.(!on)
      }}
      disabled={disabled}
      aria-pressed={on}
      aria-label={label || '开关'}
    />
  )
}
