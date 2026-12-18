import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, Sparkles } from 'lucide-react'
import Win, { SectionHead } from '../components/Win'
import { useCatalog } from '../api/useCatalog'
import type { IndustryTemplate } from '../api/catalog'
import { useAgentStore } from '../store/agent'
import {
  getPlaybookIndustry, getPlaybookScenes, savePlaybookIndustry, getPlaybookCalendar,
  type PlaybookScenePreference, type SceneCalendar,
} from '../api/client'
import SceneTagBar from '../features/playbook/SceneTagBar'
import PlanningPanel from '../features/planning/PlanningPanel'
import { ErrorState, LoadingState } from '../components/ui'
import type { PlanningSceneProbability } from '../api/planning'
import { sceneLevelLabel } from '../utils/labels'

const industryCategories: Record<string, string[]> = {
  automotive: ['热门车型', '快修备件', '试驾车辆'],
  restaurant: ['招牌菜', '冷链食材', '时段套餐'],
  laundry: ['大件洗护', '洗涤耗材', '包装袋'],
  supermarket: ['民生商品', '礼盒', '生鲜'],
  apparel: ['爆款服饰', '尺码补货', '搭配套装'],
  beauty: ['礼盒套装', '爆品小样', '会员礼遇'],
  digital: ['爆款机型', '配件', '以旧换新'],
  mompet: ['刚需复购品', '寄养洗护', '节日礼盒'],
  home: ['热销款', '安装配件', '安装档期'],
  health: ['季节性非处方药', '慢病用药', '冷链品'],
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
  const { data, error, loading, refetch } = useCatalog()
  const [scene, setScene] = useState('')
  const [scenes, setScenes] = useState<PlaybookScenePreference[]>([])
  const [calendar, setCalendar] = useState<SceneCalendar | null>(null)
  const [industryId, setIndustryId] = useState('supermarket')
  const [probability, setProbability] = useState<Pick<PlanningSceneProbability, 'score' | 'level'> | null>(null)
  const handleProbability = useCallback((next: Pick<PlanningSceneProbability, 'score' | 'level'>) => setProbability(next), [])
  const openWithPrompt = useAgentStore((s) => s.openWithPrompt)

  useEffect(() => {
    let active = true
    Promise.all([
      getPlaybookScenes().catch(() => ({ scenes: [] as PlaybookScenePreference[], available: [] as string[], groups: undefined })),
      getPlaybookCalendar().catch(() => null),
    ]).then(([sceneRes, calendarRes]) => {
      if (!active) return
      const list = Array.isArray(sceneRes.scenes) ? sceneRes.scenes : []
      setScenes(list)
      setCalendar(calendarRes)
      setScene((current) => {
        const visible = list.filter((item) => !item.hidden).map((item) => item.name)
        if (current && visible.includes(current)) return current
        const nextName = calendarRes?.nextHoliday?.name
        if (nextName && visible.includes(nextName)) return nextName
        const currentMonth = calendarRes?.currentMonth || new Date().getMonth() + 1
        const inMonth = (calendarRes?.months.find((item) => item.month === currentMonth)?.holidays || [])
          .map((item) => item.name).find((name) => visible.includes(name))
        return inMonth || visible[0] || ''
      })
    })
    getPlaybookIndustry()
      .then((res) => { if (active && res?.industry) setIndustryId(res.industry) })
      .catch(() => undefined)
    return () => { active = false }
  }, [])

  if (loading) return <div className="page-state"><LoadingState label="正在加载预案数据…" /></div>
  if (error || !data) return <div className="page-state"><ErrorState message={error || '未知错误'} onRetry={refetch} /></div>

  const selectableIndustries = data.industries || []
  const industry = selectableIndustries.find((item) => item.id === industryId) || selectableIndustries[0] || {
    id: 'generic', name: '通用连锁', focus: '人场货协同', people: '按客流曲线排班', field: '场地分区与动线检查',
    goods: '核心品类前置备货', logistics: '锁定运力与备用承运', risk: '缺货、延误、客流过载',
    execution: '研判 → 授权 → 执行', sla: '15 分钟', desc: '',
  }

  const groups = data.sceneGroups || []
  const fallbackScenes: PlaybookScenePreference[] = scenes.length
    ? scenes
    : (data.sceneOrder || []).map((name) => ({ name, hidden: false, custom: false }))
  const activeScene = scene || fallbackScenes.find((item) => !item.hidden)?.name || ''
  const info = data.sceneInfo[activeScene] || [
    `${activeScene || '自定义场景'} · 待配置预案`,
    '该场景来自你的自定义标签，系统尚未配置固定预案模板。可让智能助理按业态与权限内实时态势即时生成执行方案。',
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
    setProbability(null)
    void savePlaybookIndustry(id).catch(() => undefined)
  }

  const generatePlan = () => {
    openWithPrompt(`[playbook-plan] 业态=${industry.name}；节日=${activeScene}；请依据权限内人场货实时态势生成六类执行方案，写操作先给我确认。`, '生成预案执行方案')
  }

  const jumpTo = (id: string) => {
    if (typeof document === 'undefined') return
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <>
      <SectionHead kicker="预案 · 重大流量中心" title={<>重大流量，<span className="grad">有备而来</span></>} />
      <Win url="app.supply-ai.cn / playbooks">
        <div className="playbook-page">
          <SceneTagBar
            scenes={fallbackScenes}
            active={activeScene}
            defaultScenes={data.sceneOrder || []}
            groups={groups}
            calendar={calendar}
            onSelect={(name) => { setScene(name); setProbability(null) }}
            onSaved={(next) => setScenes(next)}
          />
          <div className="industry-bar">
            <span>业态</span>
            {selectableIndustries.map((item) => (
              <button key={item.id} type="button" className={industry.id === item.id ? 'active' : ''} onClick={() => chooseIndustry(item.id)}>
                {item.name}
              </button>
            ))}
          </div>

          <section className="scenario-hero" id="scenario-hero" aria-label="场景概览">
            <div className="rowtop">
              <div>
                <div className="hero-kicker">场景概览 · {industry.name}</div>
                <h3>{info[0]}</h3>
                <p>{subtitle}</p>
              </div>
              <span className="level">{sceneLevelLabel(info[2])}</span>
            </div>
            <div className="scenario-stats">
              <div><span>响应要求</span><b>{industry.sla}</b></div>
              <div><span>权限内库存</span><b>{totalQty} 件</b></div>
              <div><span>在途异常</span><b>{exceptionCount} 单</b></div>
              <div><span>场景概率</span><b>{probability ? `${probability.score}% · ${probability.level}` : '计算中…'}</b></div>
            </div>
            <div className="hero-actions">
              <button type="button" className="hero-cta" onClick={generatePlan}>
                <Sparkles size={14} aria-hidden="true" /> 让智能助理生成执行方案
              </button>
              <button type="button" className="hero-link" onClick={() => jumpTo('planning-section')}>
                查看作战计划 <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
          </section>

          <div id="planning-section"><PlanningPanel industry={industry.id} scene={activeScene} onProbabilityChange={handleProbability} /></div>
        </div>
      </Win>
    </>
  )
}
