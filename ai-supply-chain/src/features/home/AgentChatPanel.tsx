import { useEffect, useRef, useState } from 'react'
import { useAgentStore } from '../../store/agent'
import type { AgentMessage } from '../../types'
import { AgentActionCard } from './AgentActionCard'
import TaskCardList from './TaskCardList'
import VoiceController from './VoiceController'

const quickQuestions = ['今日晨报', '分析当前风险', '临期批次有哪些', '元旦备战方案', '查看任务进度']

export default function AgentChatPanel({ compact = false }: { compact?: boolean }) {
  const messages = useAgentStore((s) => s.messages)
  const thinking = useAgentStore((s) => s.thinking)
  const drawerOpen = useAgentStore((s) => s.drawerOpen)
  const send = useAgentStore((s) => s.send)
  const confirm = useAgentStore((s) => s.confirm)
  const revisePlan = useAgentStore((s) => s.revisePlan)
  const prefill = useAgentStore((s) => s.prefill)
  const setPrefill = useAgentStore((s) => s.setPrefill)
  const [input, setInput] = useState('')
  const messagesRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!prefill) return
    setInput(prefill)
    setPrefill('')
  }, [prefill, setPrefill])

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const container = messagesRef.current
      if (container) container.scrollTop = container.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [messages.length, thinking, drawerOpen])

  const submit = (text: string) => {
    if (!text.trim()) return
    send(text, undefined, false, compact ? 'digital_human' : 'home')
    setInput('')
  }

  return (
    <div className={`agent-chat ${compact ? 'compact' : ''}`}>
      <div className="agent-quick">
        {quickQuestions.map((q) => <button key={q} className="chip" onClick={() => submit(q)}>{q}</button>)}
      </div>
      <div className="agent-messages" ref={messagesRef}>
        {messages.map((m: AgentMessage) => (
          <div key={m.id} className={`agent-msg ${m.from}`}>
            <div className="agent-avatar">{m.from === 'me' ? '我' : '✦'}</div>
            <div className={`agent-bubble ${m.taskCards?.length ? 'with-task-deck' : ''}`}>
              {m.taskCards?.length ? (
                <>
                  <p className="task-deck-lead">{m.text}</p>
                  <TaskCardList cards={m.taskCards} />
                </>
              ) : <p>{m.text}</p>}
              <AgentActionCard message={m} onConfirm={confirm} confirming={thinking} onAdjust={revisePlan} />
            </div>
          </div>
        ))}
        {thinking && <div className="agent-msg ai"><div className="agent-avatar">✦</div><div className="agent-bubble">正在基于已授权数据分析…</div></div>}
      </div>
      <div className="agent-composer">
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && submit(input)}
          placeholder="输入自然语言，例如「元旦备战方案」" aria-label="Agent 输入" />
        <VoiceController onTranscript={submit} />
        <button className="chip ai" onClick={() => submit(input)} aria-label="发送">发送</button>
      </div>
    </div>
  )
}
