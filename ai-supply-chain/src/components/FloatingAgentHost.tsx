import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import { useAgentStore } from '../store/agent'
import { useAvatarStore } from '../store/avatar'
import { useUIStore } from '../store/ui'
import { AvatarFallback } from '../features/avatar/AvatarFallback'
import { api } from '../api/client'

// 3D 数字人（three/R3F/drei）按需懒加载，避免进入首屏主包；首帧先展示轻量降级形象。
const AvatarCanvas = lazy(() => import('../features/avatar/AvatarCanvas').then((m) => ({ default: m.AvatarCanvas })))
const AvatarConfigPanel = lazy(() => import('../features/avatar/AvatarConfigPanel'))
const AgentDrawer = lazy(() => import('../features/home/AgentDrawer'))

interface Position { x: number; y: number }
const POS_KEY = 'supply_agent_float_pos'
const WIDTH = 88
const HEIGHT = 124

function ProactiveReminderWatcher() {
  const pending = useAgentStore((s) => s.pendingConfirmation)
  const pushReminder = useAgentStore((s) => s.pushReminder)

  useEffect(() => {
    if (!pending) return
    const delays = [120_000, 180_000, 300_000, 600_000, 1_800_000]
    const delay = delays[Math.min(pending.reminders, delays.length - 1)]
    const timer = window.setInterval(() => {
      const anchor = pending.lastReminderAt || pending.createdAt
      if (Date.now() - anchor >= delay) pushReminder()
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [pending, pushReminder])

  return null
}

function defaultPosition(): Position {
  if (typeof window === 'undefined') return { x: 0, y: 0 }
  return { x: Math.max(8, window.innerWidth - 200), y: Math.max(96, window.innerHeight - 180) }
}

function clampPosition(value: Position): Position {
  if (typeof window === 'undefined') return value
  const maxX = Math.max(8, window.innerWidth - WIDTH - 8)
  const maxY = Math.max(8, window.innerHeight - HEIGHT - 8)
  const x = Number.isFinite(value.x) ? value.x : defaultPosition().x
  const y = Number.isFinite(value.y) ? value.y : defaultPosition().y
  return { x: Math.min(maxX, Math.max(8, x)), y: Math.min(maxY, Math.max(8, y)) }
}

function loadPosition(): Position {
  if (typeof window === 'undefined') return defaultPosition()
  try {
    const raw = window.localStorage?.getItem(POS_KEY)
    const parsed = raw ? JSON.parse(raw) as Position : null
    return clampPosition(parsed || defaultPosition())
  } catch (e) {
    console.error('读取悬浮数字人位置失败', e)
    return defaultPosition()
  }
}

export default function FloatingAgentHost() {
  const config = useAvatarStore((s) => s.config)
  const loadFromServer = useAvatarStore((s) => s.loadFromServer)
  const humanState = useAgentStore((s) => s.humanState)
  const drawerOpen = useAgentStore((s) => s.drawerOpen)
  const configOpen = useAgentStore((s) => s.configOpen)
  const setDrawerOpen = useAgentStore((s) => s.setDrawerOpen)
  const setConfigOpen = useAgentStore((s) => s.setConfigOpen)
  const screen = useUIStore((s) => s.screen)
  const [configured, setConfigured] = useState(() => typeof window !== 'undefined' && window.localStorage?.getItem('supply_agent_configured') === '1')
  const [position, setPosition] = useState<Position>(loadPosition)
  const [dragging, setDragging] = useState(false)
  const [ready3d, setReady3d] = useState(false)
  const positionRef = useRef<Position>(position)
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, originX: 0, originY: 0 })

  useEffect(() => { loadFromServer() }, [loadFromServer])
  useEffect(() => {
    // 延迟挂载 3D 场景：先完成首屏绘制，再按需拉取 three 相关代码块与模型
    const timer = window.setTimeout(() => setReady3d(true), 1200)
    return () => window.clearTimeout(timer)
  }, [])
  useEffect(() => {
    const handler = () => setConfigured(true)
    window.addEventListener('agent-configured', handler)
    return () => window.removeEventListener('agent-configured', handler)
  }, [])
  useEffect(() => {
    const handler = () => {
      const next = clampPosition(positionRef.current)
      positionRef.current = next
      setPosition(next)
      window.localStorage?.setItem(POS_KEY, JSON.stringify(next))
    }
    window.addEventListener('resize', handler)
    return () => window.removeEventListener('resize', handler)
  }, [])
  useEffect(() => {
    if (screen === 'login') return
    api('/api/events', { method: 'POST', body: { events: [{ eventType: 'page_view', targetId: screen, payload: {} }] } })
      .catch((e) => console.error('页面事件上报失败', e))
  }, [screen])

  const applyPosition = (next: Position) => {
    const clamped = clampPosition(next)
    positionRef.current = clamped
    setPosition(clamped)
  }

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    const current = positionRef.current
    dragRef.current = { active: true, moved: false, startX: e.clientX, startY: e.clientY, originX: current.x, originY: current.y }
    setDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag.active) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true
    applyPosition({ x: drag.originX + dx, y: drag.originY + dy })
  }

  const finishDrag = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag.active) return
    drag.active = false
    setDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (drag.moved) {
      const next = positionRef.current
      window.localStorage?.setItem(POS_KEY, JSON.stringify(next))
      return
    }
    if (!configured) setConfigOpen(true)
    else setDrawerOpen(!drawerOpen)
  }

  const style: CSSProperties = { left: position.x, top: position.y }

  return (
    <>
      <ProactiveReminderWatcher />
      {!drawerOpen && !configOpen && (
        <div className={`floating-agent state-${humanState}`} style={style} data-testid="floating-agent">
          <button className={`floating-agent-btn ${dragging ? 'dragging' : ''}`} data-testid="floating-agent-button"
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={finishDrag} onPointerCancel={finishDrag}
            aria-label={`拖动或点击唤起 ${config.name} 智能助理`}>
            <span className="avatar-slot">
              {ready3d ? (
                <Suspense fallback={<AvatarFallback config={config} state={humanState} height={78} />}>
                  <AvatarCanvas config={config} state={humanState} height={78} interactive />
                </Suspense>
              ) : <AvatarFallback config={config} state={humanState} height={78} />}
            </span>
            <span className="floating-agent-name">{config.name}</span>
          </button>
          <span className="floating-agent-hint">拖动 / 点击对话</span>
        </div>
      )}
      {drawerOpen && (
        <Suspense fallback={null}>
          <AgentDrawer />
        </Suspense>
      )}
      {configOpen && (
        <Suspense fallback={null}>
          <AvatarConfigPanel />
        </Suspense>
      )}
    </>
  )
}
