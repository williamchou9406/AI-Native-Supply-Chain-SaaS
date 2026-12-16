import { useState } from 'react'
import Win, { SectionHead } from '../components/Win'
import { sceneInfo, plans } from '../mock/playbook'

const scenes = ['首开日','节假日','双十一','圣诞节','元旦','突发抢购']

export default function PlaybookPage() {
  const [scene, setScene] = useState('双十一')
  const [open, setOpen] = useState<number[]>([])
  const info = sceneInfo[scene]

  return (
    <>
      <SectionHead kicker="Playbook · 重大流量预案中心" title={<>重大流量，<span className="grad">有备而来</span></>} desc="4S店 / 餐饮连锁 / 洗衣店 / 商超等供应链+门店场景，在首开日、节假日、大促等峰值时段的六大预案" />
      <Win url="app.supply-ai.cn / playbooks">
        <div style={{ padding: 22 }}>
          <div className="scenario-bar">
            {scenes.map((s) => <button key={s} className={scene === s ? 'active' : ''} onClick={() => setScene(s)}>{s}</button>)}
          </div>
          <div className="scenario-hero">
            <div className="rowtop">
              <div><h3>{info[0]}</h3><p>{info[1]}</p></div>
              <span className="level">{info[2]}</span>
            </div>
            <div className="scenario-stats">
              <div><span>预警提前量</span><b>{info[3][0]}</b></div>
              <div><span>预计客流峰值</span><b>{info[3][1]}</b></div>
              <div><span>在途异常单</span><b>{info[3][2]}</b></div>
              <div><span>预案就绪</span><b>{info[3][3]}</b></div>
            </div>
          </div>
          <div className="grid-3">
            {plans.map((p, i) => (
              <div key={p[0]} className="card plan-card" onClick={() => setOpen((o) => o.includes(i) ? o.filter((x) => x !== i) : [...o, i])}>
                <div className="ptop"><div className="pid" style={{ background: p[2] }}>{p[0]}</div><h4>{p[1]}</h4></div>
                <div className="pd">{p[3]}</div>
                <div className="pstat"><span className="sla">SLA {p[4]}</span><span>{p[5]}</span><span>点击展开</span></div>
                <div className={`plan-detail ${open.includes(i) ? 'open' : ''}`}>{p[6].map((x) => <div key={x}>• {x}</div>)}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn" style={{ width: 'auto', padding: '0 24px' }}>✦ 让 AI 指挥执行预案</button>
            <button className="chip" style={{ cursor: 'pointer', border: 0, padding: '12px 18px' }} onClick={() => window.alert('已进入预案演练模式（演示）')}>▶ 预案演练</button>
            <button className="chip" style={{ cursor: 'pointer', border: 0, padding: '12px 18px' }} onClick={() => window.alert('已打开战时指挥大屏（演示）')}>▦ 战时指挥大屏</button>
          </div>
        </div>
      </Win>
    </>
  )
}
