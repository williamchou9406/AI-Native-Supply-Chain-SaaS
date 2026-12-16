import { useState } from 'react'

export default function Toggle({ defaultOn = true }: { defaultOn?: boolean }) {
  const [on, setOn] = useState(defaultOn)
  return (
    <button
      type="button"
      className={`toggle ${on ? 'on' : ''}`}
      onClick={() => setOn(!on)}
      aria-pressed={on}
      aria-label="开关"
    />
  )
}
