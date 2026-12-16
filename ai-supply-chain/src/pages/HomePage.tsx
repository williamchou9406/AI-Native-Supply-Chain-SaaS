import { useEffect, useState } from 'react'
import { useUIStore } from '../store/ui'
import Win from '../components/Win'
import AgentChatPanel from '../features/home/AgentChatPanel'
import IdentityLayer from '../features/home/IdentityLayer'
import InsightDeck from '../features/home/InsightDeck'
import Guide from '../features/home/Guide'
import { useAgentStore } from '../store/agent'
import { Bot } from 'lucide-react'

export default function HomePage() {
  const [showGuide, setShowGuide] = useState(false)
  const currentUser = useUIStore((s) => s.currentUser)
  const bootstrapAgent = useAgentStore((s) => s.bootstrap)

  useEffect(() => {
    if (!currentUser) return
    bootstrapAgent(currentUser.id, currentUser.name)
  }, [bootstrapAgent, currentUser])

  return (
    <>
      <div className="section-head">
        <div>
          <div className="kicker">Home · 工作台</div>
          <div className="h1">你好，<span className="grad">今天从一句话开始</span></div>
        </div>
        <div className="home-toolbar">
          <button className="chip ai" onClick={() => setShowGuide(true)} style={{ cursor: 'pointer', border: 0 }}>▶ 重播使用引导</button>
        </div>
      </div>

      <Win url="app.supply-ai.cn / home · AI Native 工作台">
        <div className="home-body">
          <div className="home-content home-layers">
            <IdentityLayer user={currentUser} />

            <section className="home-layer agent-layer" aria-label="Agent 贴身助理层">
              <div className="layer-head">
                <span className="layer-index">02</span>
                <div className="layer-title">
                  <h3><Bot size={15} aria-hidden="true" /> Agent 贴身助理</h3>
                  <p>拟人化问候 · 任务卡清单 · 文字 / 语音输入</p>
                </div>
              </div>
              <AgentChatPanel />
            </section>

            <InsightDeck />
          </div>
          <Guide show={showGuide} onClose={() => setShowGuide(false)} />
        </div>
      </Win>
      <div className="foot">Agent 仅在权限范围内分析与执行；所有写操作均需授权人员确认后才会发生。数据来源与规则版本可在各卡片详情中查看。</div>
    </>
  )
}
