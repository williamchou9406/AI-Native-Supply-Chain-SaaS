import { useState } from 'react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { goodsSides, goodsFlow } from '../mock/goods'
import { useUIStore } from '../store/ui'

const sideKeys = ['store','warehouse','logistics'] as const

export default function GoodsPage() {
  const [side, setSide] = useState<typeof sideKeys[number]>('store')
  const [flowIdx, setFlowIdx] = useState(0)
  const setScreen = useUIStore((s) => s.setScreen)
  const d = goodsSides[side]
  const flow = goodsFlow[flowIdx]

  return (
    <>
      <SectionHead kicker="Function · 货 / Goods" title={<>商品管理 <span className="grad">· 门店 / 仓库 / 物流三侧动态</span></>} desc="同一 SKU 在三侧的数量、批次、在途与销售实时联动；AI 视觉结构化驱动动态变化" swatches active="huo" extra="✦ 每分钟增量" />
      <Win url={`app.supply-ai.cn / goods · ${d.url}`}>
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 动态安全库存 L4 已生效</b><span>关键物资 18 项 · 低于水位 3 项 · 售罄提前 48h 预警</span><span className="spacer" /><span><span className="live-dot" />每分钟增量 · 01:00 全量</span><span className="lv">L4</span></div>
          <div className="seg2">
            {sideKeys.map((k) => <button key={k} className={side === k ? 'active' : ''} onClick={() => setSide(k)}>{goodsSides[k].url}</button>)}
          </div>
          <div className="kpi-band">
            {d.kpi.map((k) => <Kpi key={k[0]} label={k[0]} value={k[1]} desc={k[2]} color={k[3]} />)}
          </div>
          <div className="grid-3">
            {d.items.map((g) => (
              <div key={g.sku} className="card goods-card" onClick={() => setScreen('logi')}>
                <div className="goods-top"><div className="goods-img">{g.icon}</div><div><div className="goods-name">{g.name}</div><div className="goods-sku">{g.sku}</div></div><div className="spacer" /><span className={`st ${g.cl}`}>{g.stat}</span></div>
                <div className="metric"><span className="k">{side === 'store' ? '货架 / 后仓' : side === 'warehouse' ? '在库 / 库位' : '在途 / 进度'}</span><span className="v huo">{g.a} · {g.b}</span></div>
                <div className="metric"><span className="k">{side === 'logistics' ? '温控 / ETA' : '温湿度 / 效期'}</span><span className={`v ${g.cl}`}>{g.c}</span></div>
                <div className="vision"><b>✦ 实时口径：{g.d}</b><br />每分钟增量更新 · 与 ERP / WMS / TMS 对齐 · 点击查看全链路</div>
              </div>
            ))}
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3><span className="tag huo-bg">🔄</span>全链路库存口径（同一 SKU 三侧如何动态变化）</h3>
            <div className="flowline">
              {goodsFlow.map((f, i) => <div key={f[1]} className={`step ${f[4]}`} onClick={() => setFlowIdx(i)}><span className="arrow">→</span><div className="si">{f[0]}</div><div className="sn">{f[1]}</div><div className="sd">{f[2]}</div></div>)}
            </div>
            <div className="step-detail"><b>{flow[1]}</b> · {flow[2]}<br />系统动作：{flow[3]}。AI 在该环节负责感知、诊断与起草，不自动写回业务系统。</div>
            <div className="side-note">门店侧 = 货架可售 + 后仓；仓库侧 = 在库批次 + 锁定；物流侧 = 在途 + 已签收未上架。三侧合计 = 全网可用量，销售出库后由 ERP 回写，AI 视觉负责门店侧实时纠偏。</div>
          </div>
        </div>
      </Win>
    </>
  )
}
