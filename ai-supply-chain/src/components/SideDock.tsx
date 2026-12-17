import { useRef } from 'react'
import { useUIStore } from '../store/ui'
import type { ScreenId } from '../types'

const items: { id: ScreenId; label: string; icon: JSX.Element }[] = [
  { id: 'ren', label: '组织', icon: <><circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/></> },
  { id: 'chang', label: '场地', icon: <><path d="M12 3 3.5 7.5v9L12 21l8.5-4.5v-9L12 3Z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/></> },
  { id: 'huo', label: '商品', icon: <><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5v-9Z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9M7.7 5.3l8.5 4.5"/></> },
  { id: 'logi', label: '物流', icon: <><path d="M2.5 6.5h11v10h-11zM13.5 9.5h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></> },
  { id: 'settings', label: '设置', icon: <><circle cx="12" cy="8.5" r="3.2"/><path d="M5.5 20c0-3.4 2.9-5.6 6.5-5.6s6.5 2.2 6.5 5.6"/><circle cx="12" cy="12" r="10" strokeDasharray="2 2" opacity=".35"/></> },
]

export default function SideDock() {
  const screen = useUIStore((s) => s.screen)
  const setScreen = useUIStore((s) => s.setScreen)
  const dockFolded = useUIStore((s) => s.dockFolded)
  const toggleDock = useUIStore((s) => s.toggleDock)
  const dockRef = useRef<HTMLDivElement>(null)
  const drag = useRef(false)
  const offset = useRef({ x: 0, y: 0 })

  if (screen !== 'home') return null

  const onPointerDown = (e: React.PointerEvent) => {
    const dock = dockRef.current
    if (!dock) return
    drag.current = true
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    const r = dock.getBoundingClientRect()
    offset.current = { x: e.clientX - r.left, y: e.clientY - r.top }
    dock.style.right = 'auto'
    dock.style.top = `${r.top}px`
    dock.style.left = `${r.left}px`
    dock.style.transform = 'none'
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const dock = dockRef.current
    if (!drag.current || !dock) return
    const r = dock.getBoundingClientRect()
    const x = Math.max(4, Math.min(e.clientX - offset.current.x, window.innerWidth - r.width - 4))
    const y = Math.max(4, Math.min(e.clientY - offset.current.y, window.innerHeight - r.height - 4))
    dock.style.left = `${x}px`
    dock.style.top = `${y}px`
  }

  const stop = () => { drag.current = false }

  return (
    <>
      <div ref={dockRef} className={`dock ${dockFolded ? 'folded' : ''}`}>
        <div className="dock-head" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={stop} onPointerCancel={stop} title="按住拖动功能坞">
          <span className="grip">⠿</span><span>功能坞</span>
        </div>
        <div className="dock-items">
          {items.map((it) => (
            <button key={it.id} className={`dock-icon ${screen === it.id ? 'active' : ''}`} onClick={() => setScreen(it.id)} title={it.label} aria-label={it.label}>
              <span className="lb">{it.label}</span>
              <svg viewBox="0 0 24 24">{it.icon}</svg>
            </button>
          ))}
        </div>
        <button className="dock-fold" onClick={toggleDock} title="收起到页面侧边">收起 ‹</button>
      </div>
      <button className="dock-tab" onClick={toggleDock} title="展开功能坞">功能坞 ›</button>
    </>
  )
}
