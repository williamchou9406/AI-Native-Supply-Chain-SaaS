import { useCallback } from 'react'
import { useAgentStore } from '../../store/agent'
import { useDialogA11y } from '../../hooks/useDialogA11y'
import { useAvatarStore } from '../../store/avatar'
import { AvatarCanvas } from '../avatar/AvatarCanvas'
import AgentChatPanel from './AgentChatPanel'

const stateLabel: Record<string, string> = {
  idle: '待命', listening: '聆听中', thinking: '思考中', speaking: '正在回答', executing: '执行中', error: '异常',
}

export default function AgentDrawer() {
  const drawerOpen = useAgentStore((s) => s.drawerOpen)
  const closeDrawer = useAgentStore((s) => s.closeDrawer)
  const activeTask = useAgentStore((s) => s.activeTask)
  const authority = useAgentStore((s) => s.authority)
  const humanState = useAgentStore((s) => s.humanState)
  const config = useAvatarStore((s) => s.config)

  const close = useCallback(() => closeDrawer('manual'), [closeDrawer])
  const dialogRef = useDialogA11y(drawerOpen, close)

  if (!drawerOpen) return null
  return (
    <div className="agent-drawer-wrap" onClick={(event) => { if (event.target === event.currentTarget) closeDrawer('outside') }}>
      <div ref={dialogRef} className="agent-drawer glass" role="dialog" aria-modal="true" aria-label="数字人助理对话">
        <div className="agent-drawer-head">
          <div className="agent-drawer-identity">
            <AvatarCanvas config={config} state={humanState} height={56} />
            <div><span className="kicker">智能体 · 全局入口</span><b>{config.name}</b><small>状态：{stateLabel[humanState] || '待命'}</small></div>
          </div>
          <button className="chip" onClick={() => closeDrawer('manual')}>收起</button>
        </div>
        {authority && (
          <div className="agent-authority" title={authority.scope}>
            <b>{authority.level}</b>
            <span>{authority.allLocations ? '全租户数据' : (authority.allowedLocations.join('、') || authority.scope || '当前权限范围')}</span>
          </div>
        )}
        {activeTask && (
          <div className={`agent-active-task ${activeTask.status}`}>
            <span>当前进程</span>
            <b>{activeTask.label}</b>
            <em>{activeTask.status === 'running' ? '处理中' : activeTask.status === 'error' ? '异常' : '已完成'}</em>
            <small>{new Date(activeTask.startedAt).toLocaleTimeString('zh-CN')}</small>
          </div>
        )}
        <AgentChatPanel compact />
      </div>
    </div>
  )
}
