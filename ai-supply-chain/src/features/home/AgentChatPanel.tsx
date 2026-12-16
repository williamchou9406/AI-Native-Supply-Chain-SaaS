import { useState } from 'react'
import { useAgentStore } from '../../store/agent'
import type { AgentMessage } from '../../types'
import { AgentActionCard } from './AgentActionCard'
import TaskCardList from './TaskCardList'
import VoiceController from './VoiceController'

const quickQuestions = ['今日晨报', '分析当前风险', '临期批次有哪些', '元旦备战方案', '查看任务进度']

export default function AgentChatPanel({ compact = false }: { compact?: boolean }) {
  const { messages, thinking, send, confirm } = useAgentStore()
  const [input, setInput] = useState('')

  const submit = (text: string) => { if (!text.trim()) return; send(text); setInput('') }

  return (
    <div className={`agent-chat ${compact ? 'compact' : ''}`}>
      <div className="agent-quick">
        {quickQuestions.map((q) => <button key={q} className="chip" onClick={() => submit(q)}>{q}</button>)}
      </div>
      <div className="agent-messages">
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
              <AgentActionCard message={m} onConfirm={confirm} confirming={thinking} />
              {m.source && <small>{m.source}</small>}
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
