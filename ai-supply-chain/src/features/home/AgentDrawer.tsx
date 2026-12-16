import { useCallback } from 'react'
import { useAgentStore } from '../../store/agent'
import { useDialogA11y } from '../../hooks/useDialogA11y'
import { useAvatarStore } from '../../store/avatar'
import { AvatarCanvas } from '../avatar/AvatarCanvas'
import AgentChatPanel from './AgentChatPanel'

const stateLabel: Record<string, string> = {
  idle: '待命', listening: '聆听中', thinking: '思考中', executing: '执行中', error: '异常',
}

export default function AgentDrawer() {
  const drawerOpen = useAgentStore((s) => s.drawerOpen)
  const setDrawerOpen = useAgentStore((s) => s.setDrawerOpen)
  const humanState = useAgentStore((s) => s.humanState)
  const config = useAvatarStore((s) => s.config)

  const close = useCallback(() => setDrawerOpen(false), [setDrawerOpen])
  const dialogRef = useDialogA11y(drawerOpen, close)

  if (!drawerOpen) return null
  return (
    <div className="agent-drawer-wrap">
      <div ref={dialogRef} className="agent-drawer glass" role="dialog" aria-modal="true" aria-label="Agent 对话">
        <div className="agent-drawer-head">
          <div className="agent-drawer-identity">
            <AvatarCanvas config={config} state={humanState} height={56} />
            <div><span className="kicker">智能体 · 全局入口</span><b>{config.name}</b><small>状态：{stateLabel[humanState] || '待命'}</small></div>
          </div>
          <button className="chip" onClick={() => setDrawerOpen(false)}>收起</button>
        </div>
        <AgentChatPanel compact />
      </div>
    </div>
  )
}
