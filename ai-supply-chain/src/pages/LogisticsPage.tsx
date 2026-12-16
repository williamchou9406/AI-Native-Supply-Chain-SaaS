import { useState } from 'react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { chain, shipData, shipList, reconRows } from '../mock/logistics'

export default function LogisticsPage() {
  const [chainIdx, setChainIdx] = useState(4)
  const [ship, setShip] = useState('TR-2401')
  const c = chain[chainIdx]
  const sd = shipData[ship]

  return (
    <>
      <SectionHead kicker="Logistics · 全链路闭环" title={<>从<span className="grad">入库到销售</span>，一单到底</>} desc="ERP 采购 → WMS 入库 → 批次 FIFO → 物流在途 → 门店签收 → 上架销售 → AI 纠偏复盘" extra="✦ 实时 ETA · 温控追踪" />
      <Win url="app.supply-ai.cn / logistics">
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 双十一物流峰值</b><span>在途 12 单 · 延误预警 2 单 · 温控超限 1 单 · 跨区调货 3 单</span><span className="spacer" /><span>到店及时率 96.4%</span><span className="lv">L4</span></div>
          <div className="kpi-band">
            <Kpi label="在途运单" value="12" desc="跨区调货 3 · 紧急 1" color="var(--accent)" />
            <Kpi label="今日签收 / 上架" value="14 / 12" desc="2 车待上架（AI 已派优先级）" color="var(--good)" />
            <Kpi label="平均 ETA 偏差" value="−8 min" desc="重算 6 次 · 备用线路 1 条" />
            <Kpi label="冷链温控达标" value="98.2%" desc="1 单超限已触发隔离待审" color="var(--warn)" />
          </div>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3><span className="tag chang-bg">🔗</span>货的全链路闭环（点击环节看数据口径）</h3>
            <div className="flowline">
              {chain.map((item, i) => <div key={item[0]} className={`step ${i < 5 ? 'done' : i === 5 ? 'active' : ''}`} onClick={() => setChainIdx(i)}><span className="arrow">→</span><div className="si">{item[0]}</div><div className="sn">{item[1]}</div><div className="sd">{item[2]}</div></div>)}
            </div>
            <div className="step-detail"><b>第 {c[0]} 环 · {c[1]}</b>：{c[2]}<br />回执系统：{c[3]}。每一环都有系统回执，AI 只做感知、诊断与建议，关键动作由有权者确认后写回。</div>
          </div>
          <div className="grid-2">
            <div className="card"><h3><span className="tag chang-bg">🚚</span>在途运单（点击追踪）</h3>
              <div className="scroll"><table className="tbl"><thead><tr><th>运单</th><th>线路</th><th>货品 / 数量</th><th>ETA</th><th>状态</th></tr></thead><tbody>
                {shipList.map((s) => <tr key={s.id} className="click" onClick={() => setShip(s.id)}><td><b>{s.id}</b></td><td><div className="route">{s.route[0]} <i>→</i> {s.route[1]}</div></td><td>{s.goods}</td><td>{s.eta}</td><td><span className={`st ${s.cls}`}>{s.stat}</span><div className="track"><i style={{ width: `${s.progress}%` }} /></div></td></tr>)}
              </tbody></table></div>
            </div>
            <div className="card"><h3><span className="tag huo-bg">📍</span>运单追踪详情 <span className="pill">{ship}</span></h3>
              <div className="drill"><div className="crumb">{sd.name}</div>
                {sd.rows.map((r) => <div key={r[0]} className="drill-item"><div className="n">{r[0]} <span className={`st ${r[2]}`}>{r[2]}</span></div><div className="s">{r[1]}</div></div>)}
              </div>
              <div className="vision" style={{ marginTop: 14 }}><b>✦ AI 物流调度</b>：{sd.note}</div>
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3><span className="tag ren-bg">🧾</span>闭环对账（账实一致与回执）</h3>
            <div className="scroll"><table className="tbl"><thead><tr><th>环节</th><th>系统</th><th>关键回执</th><th>数量校验</th><th>状态</th></tr></thead><tbody>
              {reconRows.map((r) => <tr key={r[0]}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td><td><span className={`st ${r[5]}`}>{r[4]}</span></td></tr>)}
            </tbody></table></div>
          </div>
        </div>
      </Win>
    </>
  )
}
