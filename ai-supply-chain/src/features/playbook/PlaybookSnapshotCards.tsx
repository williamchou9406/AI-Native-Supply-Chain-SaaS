import type { CatalogBundle, IndustryTemplate } from '../../api/catalog'
import { useAgentStore } from '../../store/agent'
import { useAvatarStore } from '../../store/avatar'
import { localCardReply } from '../../utils/personaCopy'

interface SnapshotMetric {
  label: string
  value: string
  detail: string
}

interface Card {
  code: string
  title: string
  value: string
  valueDetail: string
  metrics: SnapshotMetric[]
  focus: string
  tone: string
}

function summarize<T>(items: T[], render: (item: T) => string, limit = 2) {
  return items.slice(0, limit).map(render).join('、') || '暂无'
}

export default function PlaybookSnapshotCards({
  data, industry, scene,
}: {
  data: CatalogBundle
  industry: IndustryTemplate
  scene: string
}) {
  const askFromCard = useAgentStore((s) => s.askFromCard)
  const avatar = useAvatarStore((s) => s.config)
  const users = data.users || []
  const goods = data.goods || []
  const shipments = data.shipments || []
  const locations = data.locations || []
  const venues = data.venues || []
  const issues = data.issues || []
  const tasks = data.tasks || []

  const authorizerUsers = users.filter((user) => ['城市经理', '供应链计划', '系统管理员'].includes(user.role))
  const roles = [...new Set(users.map((user) => user.role))]
  const totalQty = goods.reduce((sum, item) => sum + item.quantity, 0)
  const availableQty = goods.reduce((sum, item) => sum + item.available, 0)
  const lowStockGoods = goods.filter((item) => item.available <= Math.max(5, item.quantity * 0.3))
  const exceptionShipments = shipments.filter((item) => /温控|延误/.test(item.status))
  const shipmentProgress = shipments.map((item) => item.progress)
  const avgProgress = shipmentProgress.length
    ? Math.round(shipmentProgress.reduce((sum, value) => sum + value, 0) / shipmentProgress.length)
    : 0
  const openIssues = issues.filter((item) => item.status === 'open')
  const urgentIssues = openIssues.filter((item) => ['urgent', 'high', 'L4', 'L5'].includes(item.level))
  const openTasks = tasks.filter((item) => item.status !== 'done')
  const peakVenue = venues.reduce<{ name: string; value: number } | null>((max, item) => {
    const value = Number(String(item.occupancy).replace('%', '')) || 0
    return !max || value > max.value ? { name: item.name, value } : max
  }, null)
  const peakOccupancy = peakOccupancyValue(venues)
  const sceneInfo = data.sceneInfo?.[scene]
  const readiness = sceneInfo?.[3]?.[3] || '待配置'

  const cards: Card[] = [
    {
      code: '人', title: '人员保障', value: `${users.length} 人`,
      valueDetail: summarize(users, (user) => `${user.name}（${user.role}·${user.scope}）`, 3),
      metrics: [
        {
          label: '授权者', value: `${authorizerUsers.length} 人`,
          detail: summarize(authorizerUsers, (user) => `${user.name}（${user.role}）`, 3),
        },
        {
          label: '可用角色', value: `${roles.length} 类角色`,
          detail: roles.join('、') || '暂无角色',
        },
      ],
      focus: industry.people, tone: 'var(--ren)',
    },
    {
      code: '场', title: '场地准备', value: `${locations.length} 个`,
      valueDetail: summarize(locations, (item) => `${item.name}（${item.type}）`, 3),
      metrics: [
        {
          label: '最高占用', value: `${peakOccupancy}%`,
          detail: peakVenue ? `${peakVenue.name} ${peakVenue.value}%` : '暂无场地占用快照',
        },
        {
          label: '在场快照', value: `${venues.length} 条`,
          detail: summarize(venues, (item) => `${item.name}（批次 ${item.batches}，待处理 ${item.pending}）`, 3),
        },
      ],
      focus: industry.field, tone: 'var(--chang)',
    },
    {
      code: '货', title: '库存快照', value: `${totalQty} 件`,
      valueDetail: summarize(goods, (item) => `${item.skuName} ${item.available}/${item.quantity}${item.unit}@${item.locationName}`, 3),
      metrics: [
        {
          label: '可售', value: `${availableQty} 件`,
          detail: summarize(goods.slice(0, 3), (item) => `${item.skuName} 可售 ${item.available}${item.unit}`, 3),
        },
        {
          label: '低库存', value: `${lowStockGoods.length} 条`,
          detail: summarize(lowStockGoods, (item) => `${item.skuName} ${item.available}/${item.quantity}${item.unit}@${item.locationName}`, 3),
        },
      ],
      focus: industry.goods, tone: 'var(--huo)',
    },
    {
      code: '运', title: '在途物流', value: `${shipments.length} 单`,
      valueDetail: summarize(shipments, (item) => `${item.code} ${item.from}→${item.to} ${item.sku} ${item.quantity}件`, 3),
      metrics: [
        {
          label: '异常', value: `${exceptionShipments.length} 单`,
          detail: summarize(exceptionShipments, (item) => `${item.code} ${item.status}`, 3),
        },
        {
          label: '平均进度', value: `${avgProgress}%`,
          detail: shipmentProgress.length
            ? `${Math.min(...shipmentProgress)}%–${Math.max(...shipmentProgress)}%，基于 ${shipmentProgress.length} 单实时运单`
            : '暂无实时运单',
        },
      ],
      focus: industry.logistics, tone: 'var(--accent)',
    },
    {
      code: '险', title: '风险预警', value: `${openIssues.length} 项`,
      valueDetail: summarize(openIssues, (item) => `${item.level}·${item.location_id}`, 3),
      metrics: [
        {
          label: '高等级', value: `${urgentIssues.length} 项`,
          detail: summarize(urgentIssues, (item) => `${item.level}·${item.location_id}`, 3),
        },
        {
          label: '未完成任务', value: `${openTasks.length} 项`,
          detail: summarize(openTasks, (item) => `任务状态 ${item.status}`, 3),
        },
      ],
      focus: industry.risk, tone: 'var(--bad)',
    },
    {
      code: '案', title: '预案准备', value: readiness,
      valueDetail: `${industry.name} × ${scene}；模板重点：${industry.focus}`,
      metrics: [
        { label: '模板维度', value: '6 类', detail: '人、场、货、物流、风险、执行闭环' },
        { label: '业态匹配', value: '已匹配', detail: `${industry.name}：${industry.desc}` },
      ],
      focus: industry.execution, tone: 'var(--good)',
    },
  ]

  const askAgent = (card: Card, info: string, value: string, detail: string) => {
    const prompt = `[snapshot-check] 场景=${scene}；业态=${industry.name}；卡片=${card.title}；信息=${info}；当前值=${value}；依据=${detail}；用户点击即确认该信息，请直接回复核对结果`
    const label = `确认「${card.title}·${info}」`
    const reply = localCardReply(avatar.persona || 'playful', avatar.name || '你的数字人', card.title, info, value, detail, scene)
    askFromCard(prompt, label, `点击${label}：${value}；依据：${detail}`, reply)
  }

  return (
    <section className="playbook-snapshot" aria-label="权限内人场货实时情况">
      <div className="snapshot-head">
        <div>
          <b>备战「{scene}」· 权限内人场货实时态势</b>
          <span>数据截至 {new Date(data.generatedAt).toLocaleString('zh-CN')} · 当前业态：{industry.name} · 重点：{industry.focus}</span>
        </div>
        <span className="snapshot-note">先研判，再授权执行</span>
      </div>
      <div className="snapshot-grid">
        {cards.map((card) => (
          <div key={card.title} className="snapshot-card" style={{ borderTopColor: card.tone }}>
            <div className="snapshot-top"><span className="snapshot-code" style={{ background: card.tone }}>{card.code}</span><b>{card.title}</b><span>权限内</span></div>
            <button type="button" className="snapshot-value snapshot-check" style={{ color: card.tone }}
              onClick={() => askAgent(card, '主指标', card.value, card.valueDetail)}
              aria-label={`唤起数字人核对${card.title} ${card.value}`}>
              {card.value}
            </button>
            <div className="snapshot-metrics">
              {card.metrics.map((metric) => (
                <button key={metric.label} type="button" className="snapshot-metric"
                  onClick={() => askAgent(card, metric.label, metric.value, metric.detail)}
                  aria-label={`唤起数字人核对${card.title}${metric.label} ${metric.value}`}>
                  <span>{metric.label}</span><b>{metric.value}</b>
                </button>
              ))}
            </div>
            <button type="button" className="snapshot-focus" onClick={() => askAgent(card, '研判建议', card.focus, card.focus)}>
              {card.focus}
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

function peakOccupancyValue(venues: { occupancy: string }[]) {
  return venues.length
    ? venues.reduce((max, item) => Math.max(max, Number(String(item.occupancy).replace('%', '')) || 0), 0)
    : 0
}
