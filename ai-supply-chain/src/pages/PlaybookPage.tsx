import { useEffect, useState } from 'react'
import Win, { SectionHead } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import type { IndustryTemplate } from '../api/catalog'
import { useAgentStore } from '../store/agent'
import {
  getPlaybookIndustry, getPlaybookScenes, savePlaybookIndustry,
  type PlaybookScenePreference,
} from '../api/client'
import SceneTagBar from '../features/playbook/SceneTagBar'
import PlaybookSnapshotCards from '../features/playbook/PlaybookSnapshotCards'

const industryCategories: Record<string, string[]> = {
  automotive: ['热门车型', '快修备件', '试驾车辆'],
  restaurant: ['招牌菜', '冷链食材', '节日套餐'],
  laundry: ['大件洗护', '洗涤耗材', '包装袋'],
  supermarket: ['民生商品', '礼盒', '生鲜'],
  apparel: ['爆款服饰', '尺码补货', '搭配套装'],
  beauty: ['礼盒套装', '爆品小样', '会员礼遇'],
  digital: ['爆款机型', '配件', '以旧换新'],
  mompet: ['刚需复购品', '寄养洗护', '节日礼盒'],
  home: ['热销款', '安装配件', '安装档期'],
  health: ['季节性 OTC', '慢病用药', '冷链品'],
}

function scenarioSubtitle(raw: string, industry: IndustryTemplate) {
  const categories = (industryCategories[industry.id] || [industry.focus]).join(' / ')
  if (/历史/.test(raw)) {
    return `按${categories}与场地容量冷启动首配。已自动加载${industry.name}预案模板。`
  }
  let text = raw.replace(/重点品类：[^。]+。/, `重点品类：${categories}。`)
  if (/已自动加载对应预案模板/.test(text)) {
    text = text.replace('已自动加载对应预案模板', `已自动加载${industry.name}预案模板`)
  } else if (!text.includes(industry.name) || !/重点品类/.test(text)) {
    const base = text.replace(/。$/, '')
    text = `${base}；${industry.name}重点品类：${categories}。`
  }
  return text
}

export default function PlaybookPage() {
  const { data, error, loading } = useCatalog()
  const [scene, setScene] = useState('双十一')
  const [scenes, setScenes] = useState<PlaybookScenePreference[]>([])
  const [industryId, setIndustryId] = useState('automotive')
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)

  useEffect(() => {
    getPlaybookScenes()
      .then((res) => {
        const list = Array.isArray(res.scenes) ? res.scenes : []
        setScenes(list)
        setScene((current) => list.some((item) => item.name === current && !item.hidden)
          ? current
          : (list.find((item) => !item.hidden)?.name || ''))
      })
      .catch(() => undefined)
    getPlaybookIndustry()
      .then((res) => setIndustryId(res?.industry || 'automotive'))
      .catch(() => undefined)
  }, [])

  if (loading) return <div className="card">正在加载预案数据…</div>
  if (error || !data) return <div className="card">预案数据加载失败：{error || '未知错误'}</div>

  const industries = data.industries || []
  const industry = industries.find((item) => item.id === industryId) || industries[0] || {
    id: 'generic', name: '通用连锁', focus: '人场货协同', people: '按客流曲线排班', field: '场地分区与动线检查',
    goods: '核心品类前置备货', logistics: '锁定运力与备用承运', risk: '缺货、延误、客流过载',
    execution: '研判 → 授权 → 执行', sla: '15 分钟', desc: '',
  }

  const info = data.sceneInfo[scene] || [
    `${scene || '自定义场景'} · 待配置预案`,
    '该场景来自你的自定义标签，系统尚未配置固定预案模板。可让 Agent 按业态与权限内实时态势即时生成执行方案。',
    'L2 常规',
    ['待配置', '待评估', '0 单', '0/6'],
  ] as [string, string, string, string[]]

  const goods = data.goods || []
  const shipments = data.shipments || []
  const totalQty = goods.reduce((sum, item) => sum + item.quantity, 0)
  const exceptionCount = shipments.filter((item) => /温控|延误/.test(item.status)).length
  const subtitle = scenarioSubtitle(info[1], industry)

  const chooseIndustry = (id: string) => {
    setIndustryId(id)
    void savePlaybookIndustry(id).catch(() => undefined)
  }

  const generatePlan = () => {
    openWithPrompt(`[playbook-plan] 业态=${industry.name}；节日=${scene}；请依据权限内人场货实时态势生成六类执行方案，写操作先给我确认。`, '生成预案执行方案')
  }

  return (
    <>
      <SectionHead kicker="预案 · 重大流量中心" title={<>重大流量，<span className="grad">有备而来</span></>} />
      <Win url="app.supply-ai.cn / playbooks">
        <div style={{ padding: 22 }}>
          <SceneTagBar
            scenes={scenes.length ? scenes : (data.sceneOrder || []).map((name) => ({ name, hidden: false, custom: false }))}
            active={scene}
            defaultScenes={data.sceneOrder || []}
            onSelect={(name) => setScene(name)}
            onSaved={(next) => setScenes(next)}
          />
          <div className="industry-bar">
            <span>业态</span>
            {industries.map((item) => (
              <button key={item.id} type="button" className={industry.id === item.id ? 'active' : ''} onClick={() => chooseIndustry(item.id)}>
                {item.name}
              </button>
            ))}
          </div>
          <div className="scenario-hero">
            <div className="rowtop">
              <div><h3>{info[0]}</h3><p>{subtitle}</p></div>
              <span className="level">{info[2]}</span>
            </div>
            <div className="scenario-stats">
              <div><span>响应要求</span><b>{industry.sla}</b></div>
              <div><span>权限内库存</span><b>{totalQty} 件</b></div>
              <div><span>在途异常</span><b>{exceptionCount} 单</b></div>
              <div><span>预案就绪</span><b>{info[3][3] || '6/6'}</b></div>
            </div>
          </div>

          <PlaybookSnapshotCards data={data} industry={industry} scene={scene} />

          <div style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn" style={{ width: 'auto', padding: '0 24px' }} onClick={generatePlan}>✦ 让 AI 生成执行方案</button>
          </div>
        </div>
      </Win>
    </>
  )
}
