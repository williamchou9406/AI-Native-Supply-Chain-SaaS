import type { PlanView } from './agentTypes'

export interface FestivalContext {
  festival: string
  locations: string[]
  categories: string[]
}

export function buildFestivalPlans(ctx: FestivalContext): PlanView[] {
  const categories = ctx.categories.length ? ctx.categories : ['常温乳品', '冷藏奶酪', '短保面包']
  const locations = ctx.locations.length ? ctx.locations : ['杭州龙翔桥店', '宁波鼓楼店', '深圳南山店']
  return [{
    planId: crypto.randomUUID(),
    scenario: `${ctx.festival}备战方案`,
    status: 'draft',
    items: categories.map((category, index) => ({
      id: crypto.randomUUID(),
      title: `${category} · ${locations[index % locations.length]}`,
      action: index === 0 ? 'confirm_issue' : 'advance_task',
      risk: (index === 0 ? 'write' : 'manual') as 'write' | 'manual',
      status: 'pending' as const,
      progress: 0,
      result: index === 0 ? '建议按历史峰值 180% 与行业基线追加备货；最晚下单时间为节前 7 天 18:00' : '需人工确认场地与陈列后执行',
    })),
  }, {
    planId: crypto.randomUUID(),
    scenario: `${ctx.festival}稳健方案`,
    status: 'draft',
    items: [{
      id: crypto.randomUUID(), title: '小批量滚动补货', action: 'manual', risk: 'manual' as const,
      status: 'pending' as const, progress: 0, result: '每 4 小时滚动补货，降低积压风险；需人工确认下单窗口',
    }],
  }]
}

export function buildExpiryPlan(items: { title: string; quantity: number; location: string; days: number }[]): PlanView[] {
  if (!items.length) return []
  return [{
    planId: crypto.randomUUID(), scenario: '临期处置方案', status: 'draft',
    items: items.map((item) => ({
      id: crypto.randomUUID(),
      title: `${item.title} · ${item.quantity} 件 · ${item.location}`,
      action: 'manual', risk: 'manual' as const, status: 'pending' as const, progress: 0,
      result: `距到期 ${item.days} 天，建议促销或与高周转品类捆绑销售；捆绑理由：互补品类可提升客单价并加快临期周转`,
    })),
  }]
}
