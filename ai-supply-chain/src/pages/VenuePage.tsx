import { useState } from 'react'
import Win, { SectionHead, Kpi } from '../components/Win'
import { venueData, batchRows } from '../mock/venue'
import { useUIStore } from '../store/ui'

const venueNames = ['杭州龙翔桥店','杭州仓 A','前置仓 · 城东']

export default function VenuePage() {
  const [venue, setVenue] = useState('杭州龙翔桥店')
  const [drillIdx, setDrillIdx] = useState(0)
  const setScreen = useUIStore((s) => s.setScreen)
  const d = venueData[venue]

  const drill = (i: number) => {
    const q = d.shelf[i] ?? 0
    return [
      { n: '货架可售量', b: `${q} 件`, s: `账面 ${Math.round(q*.96)} · AI 视觉 ${q}`, p: 100 },
      { n: 'SKU · 常温乳品', b: `${Math.round(q*.35)} 件`, s: '批次 B2388 · 先出 · 到期 3 天', p: 35 },
      { n: 'SKU · 包装零食', b: `${Math.round(q*.42)} 件`, s: '批次 B2401 · 在途 200 件待上架', p: 42 },
      { n: 'SKU · 称重生鲜', b: `${Math.round(q*.23)} 件`, s: '批次 B5510 · 临期 FEFO 优先', p: 23 },
    ]
  }
  const drillItems = drill(drillIdx)
  const zone = d.zones[Math.floor(drillIdx / 4)]
  const shelfNo = (drillIdx % 4) + 1

  return (
    <>
      <SectionHead kicker="Function · 场 / Venue" title={<>场地管理 <span className="grad">· 空间、批次与先进先出</span></>} desc="门店 / 仓库 / 前置仓三维库位、批次效期、FIFO 先进先出与物流系统对接" swatches active="chang" extra="✦ 物流系统已对接" />
      <Win url="app.supply-ai.cn / venues/杭州龙翔桥店">
        <div style={{ padding: 22 }}>
          <div className="peak-bar"><b>⚡ 承载与库位预警</b><span>客流占用 87% · A 区拣货拥堵 · 跨区调货在途 3 单 · 月台排队 2 车</span><span className="spacer" /><span>FIFO 合规率 96%</span><span className="lv">L4</span></div>
          <div className="seg2">
            {venueNames.map((v) => <button key={v} className={venue === v ? 'active' : ''} onClick={() => { setVenue(v); setDrillIdx(0) }}>{v.startsWith('前置仓') ? v : `${v.includes('仓') ? '仓库' : '门店'} · ${v}`}</button>)}
          </div>
          <div className="kpi-band">
            <Kpi label="库位占用率" value={d.occ} desc="峰值阈值 90% · 临近告警" color="var(--chang)" />
            <Kpi label="在库批次" value={d.batches} desc="临期批次 6 · 已锁定 2" />
            <Kpi label="待上架 / 待拣货" value={d.pending} desc="AI 优先指令已下发" color="var(--warn)" />
            <Kpi label="今日到货车次" value={`${d.trucks} 车`} desc="月台排队 2 · 平均卸货 22min" />
          </div>
          <div className="floor-wrap">
            <div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                <span className="chip" style={{ background: 'var(--chang)', color: '#fff' }}>{venue}</span>
                <span className="chip">常温区</span><span className="chip">冷藏区</span><span className="chip">冷冻区</span>
                <span className="chip ai">✦ AI 视觉实时 + 批次叠加</span>
              </div>
              <div className="floor"><div className="floor-grid">
                {d.shelf.map((quan, i) => <div key={i} className={`shelf ${quan < 25 ? 'bad' : quan < 60 ? 'warn' : ''}`} data-q={quan} style={{ outline: i === drillIdx ? '2px solid var(--text)' : 'none' }} onClick={() => setDrillIdx(i)} />)}
              </div></div>
              <div className="floor-legend">
                <span><i style={{ background: 'var(--chang)' }} />正常</span>
                <span><i style={{ background: 'var(--warn)' }} />低库存/临期</span>
                <span><i style={{ background: 'var(--bad)' }} />缺货</span>
                <span><i style={{ background: 'var(--accent)' }} />FIFO 优先出库位</span>
                <span>点击货架下钻 →</span>
              </div>
            </div>
            <div className="card">
              <h3><span className="tag chang-bg">▦</span>库位下钻（总-分-批次）</h3>
              <div className="crumb">{venue} / {zone} / 货架 0{shelfNo}</div>
              <div className="drill">
                {drillItems.map((x) => <div key={x.n} className="drill-item"><div className="n">{x.n} <b>{x.b}</b></div><div className="s">{x.s}</div><div className="bar"><i style={{ width: `${x.p}%` }} /></div></div>)}
              </div>
              <div className="vision" style={{ marginTop: 14 }}><b>✦ 批次与 FIFO</b>：按 <b>入库日期 + 效期</b> 双键排序，先入先出 / 临期先出；已与 WMS 库位、物流到货单实时对齐，置信度 94%，差异 2 项待确认。</div>
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3><span className="tag chang-bg">📦</span>批次管理 · 先进先出（FIFO / FEFO）</h3>
            <div className="scroll"><table className="tbl"><thead><tr><th>批次号</th><th>商品 / SKU</th><th>入库日期</th><th>数量</th><th>库位</th><th>效期</th><th>FIFO 状态</th><th>关联物流单</th></tr></thead><tbody>
              {batchRows.map((b) => <tr key={b.id} className="click"><td><b>{b.id}</b></td><td>{b.sku}</td><td>{b.date}</td><td>{b.qty}</td><td>{b.loc}</td><td>{b.exp}</td><td><span className={`fifo-tag ${b.cls}`}>{b.fifo}</span></td><td>{b.ship}</td></tr>)}
            </tbody></table></div>
            <div className="side-note">FIFO 由 WMS 上架时间与 AI 视觉库位点位双重校验；临期品自动切换 FEFO（效期优先），AI 只生成出库建议，实际出库由仓库主管确认后回写 WMS。</div>
          </div>
          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="card"><h3><span className="tag chang-bg">🔌</span>场地与物流系统对接</h3>
              {[['W','WMS 仓储系统','库位 / 批次 / 上架与出库指令双向同步'],['E','ERP','采购入库单 / 库存账实核对'],['L','物流系统 / TMS','到货预约 ASN / 月台排队 / ETA'],['AI','AI 视觉结构化','货架实拍 → 数量/库位/效期识别']].map((x) => <div key={x[0]} className="connector" style={{ marginBottom: 9 }}><div className="ci">{x[0]}</div><div><div className="cn">{x[1]}</div><div className="cd">{x[2]}</div></div><div className="spacer" /><span className="status on">已连接</span></div>)}
            </div>
            <div className="card"><h3><span className="tag chang-bg">🚚</span>月台与到货预约（今日）</h3>
              <div className="row"><span className="k">09:20 · 华东仓 → 本店</span><span className="v">200 件乳品 <span className="st ok">已签收</span></span></div>
              <div className="row"><span className="k">13:40 · 宁波鼓楼店 → 本店</span><span className="v">60 件支援 <span className="st info">在途 ETA 1.8h</span></span></div>
              <div className="row"><span className="k">15:10 · 供应商直送</span><span className="v">冷链 128 件 <span className="st warn">温控复核</span></span></div>
              <div className="row"><span className="k">16:30 · 区域仓补货</span><span className="v">礼盒 1,200 件 <span className="st mute">待到</span></span></div>
              <div className="side-note">月台排队与拣货热区拥堵由 AI 实时调度；点击「物流管理」查看完整在途与签收闭环。</div>
              <button className="chip ai" style={{ cursor: 'pointer', border: 0, marginTop: 12, width: '100%' }} onClick={() => setScreen('logi')}>🚚 查看物流管理与全链路闭环 →</button>
            </div>
          </div>
        </div>
      </Win>
    </>
  )
}
