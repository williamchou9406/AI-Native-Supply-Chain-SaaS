import { useState } from 'react'
import type { ChatMessage } from '../../types'
import { chatAnswers } from '../../mock/issues'
import { api } from '../../api/client'
import { USE_API } from '../../api/useIssues'

const quickQuestions = ['今日缺货 Top3 是哪些？', 'A 区冷柜温度异常解释一下', '把功能坞收起到侧边', '临期批次有哪些？']

interface AiAnswer { text: string; source: string; ruleVersion: string; synthetic: boolean }

export default function AiChatPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 1, from: 'ai', text: '早上好！今天有 <b>2 个缺货风险</b> 和 <b>1 个临期批次</b> 需要你关注。需要我展开说明，或调整首页的 Top3 展示吗？', source: '来源：库存快照 · 规则版本 v2.3' },
  ])
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)

  const sendQuestion = (q: string) => {
    if (!q.trim() || thinking) return
    setMessages((m) => [...m, { id: Date.now(), from: 'me', text: q }])
    setInput('')
    setThinking(true)

    const pushAnswer = (text: string, source: string) => {
      setMessages((m) => [...m, { id: Date.now() + 1, from: 'ai', text, source }])
      setThinking(false)
    }

    if (USE_API) {
      api<AiAnswer>('/api/ai/chat', { method: 'POST', body: { question: q } })
        .then((ans) => pushAnswer(ans.text, `来源：${ans.source} · 规则版本 ${ans.ruleVersion}${ans.synthetic ? ' · Mock' : ''}`))
        .catch((e) => {
          console.error('AI 调用失败，回退本地答案', e)
          pushAnswer(chatAnswers[q] || `已理解「${q}」，AI 只做分析与起草。`, '来源：本地演示数据')
        })
    } else {
      pushAnswer(chatAnswers[q] || `已理解「${q}」。`, '来源：本地演示数据')
    }
  }

  return (
    <>
      <div className="dialog">
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.from === 'me' ? 'me' : 'ai'}`}>
            <div className={`ava ${m.from === 'me' ? 'u' : 'ai'}`}>{m.from === 'me' ? '我' : '✦'}</div>
            <div className="bubble" dangerouslySetInnerHTML={{ __html: m.text + (m.source ? `<span class="src">${m.source}</span>` : '') }} />
          </div>
        ))}
        {thinking && <div className="msg ai"><div className="ava ai">✦</div><div className="bubble">正在基于已授权数据分析…</div></div>}
      </div>
      <div className="quick">
        {quickQuestions.map((q) => <button key={q} onClick={() => sendQuestion(q)}>{q}</button>)}
      </div>
      <div className="composer">
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendQuestion(input)} placeholder="输入自然语言，例如「今日缺货 Top3 是哪些？」…" />
        <button onClick={() => sendQuestion(input)} aria-label="发送">➤</button>
      </div>
    </>
  )
}
