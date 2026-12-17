import { useState } from 'react'
import Win from '../components/Win'
import { SectionHead } from '../components/Win'
import { useAgentStore } from '../store/agent'

export default function ExpiryPage() {
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)
  const [filter, setFilter] = useState('7')
  return (
    <>
      <SectionHead kicker="Agent · 效期与库位" title={<>临期货品<span className="grad">先处置</span></>} desc="基于批次效期、库存快照与场地信息，生成促销与捆绑销售建议。" />
      <Win url="app.supply-ai.cn / expiry">
        <div className="agent-page-stack">
          <div className="card filter-row">
            <label>到期窗口</label>
            <input value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="到期窗口天数" />
            <button className="chip ai" onClick={() => openWithPrompt(`分析 ${filter} 天内临期批次并给出方案`, '生成效期方案')}>让 Agent 分析</button>
          </div>
          <div className="card">
            <h3>效期处置建议</h3>
            <p>点击右下角数字人或此处按钮，Agent 会按你的权限范围列出临期品、数量、场地与促销/捆绑建议，并等待确认。</p>
            <button className="btn primary" onClick={() => openWithPrompt('临期批次有哪些', '查看临期批次')}>生成效期方案</button>
          </div>
        </div>
      </Win>
    </>
  )
}
