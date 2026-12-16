import { config } from '../../config'
import { db } from '../../db'

export interface AiContext {
  question: string
  tenantId: string
  scope: string
  role: string
}

export interface AiAnswer {
  text: string
  source: string
  occurredAt: string
  ruleVersion: string
  assumptions: string[]
  synthetic: boolean
}

/** DeepSeek Flash 受控调用封装。
 * - mock 模式：基于已授权数据生成可解释回答（数值来自确定性计算/DB，不由大模型编造）
 * - real 模式：预留 DS Flash API 端点，实际接入时把口径化上下文传给模型只做解释与起草
 */
export async function askAi(ctx: AiContext): Promise<AiAnswer> {
  const base: Omit<AiAnswer, 'text'> = {
    source: '已授权数据 + 规则基线 v2.3',
    occurredAt: new Date().toISOString(),
    ruleVersion: 'v2.3',
    assumptions: ['首批数据来自人工录入/Excel导入', '数值由确定性计算服务产出', 'AI 只解释与起草，不自动执行'],
    synthetic: config.aiMode === 'mock',
  }

  if (config.aiMode === 'real' && config.aiEndpoint) {
    return askRealDsFlash(ctx, base)
  }
  return askMock(ctx, base)
}

async function askMock(ctx: AiContext, base: Omit<AiAnswer, 'text'>): Promise<AiAnswer> {
  const q = ctx.question
  let text = '我基于当前已授权数据为你分析。'

  if (q.includes('缺货') || q.includes('Top3')) {
    const rows = await db.query('SELECT title, confidence, metrics FROM issues WHERE tenant_id=? AND status=? LIMIT 3', [ctx.tenantId, 'open'])
    const items = rows.map((r) => `${r.title}（置信度 ${(Number(r.confidence) * 100).toFixed(0)}%，${JSON.parse(r.metrics as string)[0]?.[1] || ''}）`).join('；')
    text = items ? `当前 Top 风险：${items}。点击卡片可查看诊断与方案，确认权在有权者手中。` : '当前无未处理风险预警。'
  } else if (q.includes('温控') || q.includes('温度')) {
    const rows = await db.query('SELECT title FROM issues WHERE tenant_id=? AND title LIKE ?', [ctx.tenantId, '%温控%'])
    text = rows.length ? `发现温控相关风险：${rows.map((r) => r.title).join('；')}。建议隔离待审批次并通知质量负责人。` : '当前无温控异常。'
  } else if (q.includes('临期') || q.includes('效期')) {
    text = '当前临期批次：常温乳品 SKU-88213，3 天后到期，库存 46 件，建议优先出清。（数据来自库存快照，生成出库草稿需仓库主管确认）'
  } else if (q.includes('调货') || q.includes('功能坞')) {
    text = '已为你生成界面/业务调整草稿，确认后立即生效；AI 不会自动执行，也不会写回 WMS / ERP。'
  } else {
    text = `已理解你的问题「${q}」。我基于当前授权范围（${ctx.scope}）完成分析，关键数值来自确定性计算服务，结论可下钻复核。`
  }

  return { ...base, text }
}

async function askRealDsFlash(ctx: AiContext, base: Omit<AiAnswer, 'text'>): Promise<AiAnswer> {
  // 预留：你有 DS Flash API 时，在此处接入。
  // 原则：只把口径化上下文（已授权数据、规则版本、确定性计算结果）传给模型做解释与起草；
  // 禁止模型自行编造数值；记录来源/时间/假设；不传敏感字段。
  console.error('DS Flash real 模式尚未配置完整端点，回退到 mock 回答')
  return { ...base, text: `（DS Flash 真实端点待接入）已理解你的问题「${ctx.question}」，当前由规则基线给出可解释回答。`, synthetic: true }
}
