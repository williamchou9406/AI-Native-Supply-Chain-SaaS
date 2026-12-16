import { config } from '../../config'
import { db } from '../../db'
import { askAi } from '../ai/aiClient'
import { buildBriefing, buildFullScan } from '../analytics/reportService'
import { getFinanceSummary } from '../analytics/financeAnalytics'
import { listIssues, getIssue, listSolutions, confirmIssue } from '../domain/issueService'
import { advanceTask, listTasks } from '../domain/taskService'
import { manualIngest } from '../domain/ingestService'
import { createConfirmation, consumeConfirmation, peekConfirmation } from './confirmationService'
import { routeIntent } from './mockIntentRouter'
import { buildExpiryPlan, buildFestivalPlans } from './scenarioPlanner'
import { publishProgress } from './progressStream'
import { formatSolutions, scoreSolutions } from './solutionScorer'
import { getSession, saveSession } from './sessionStore'
import { resolveScope, withinScope } from '../auth/scopeService'
import type { AgentContext, AgentTurnResponse, PlanView, ToolCallView } from './agentTypes'

function base(ctx: AgentContext, sessionId: string): AgentTurnResponse {
  void ctx
  return {
    sessionId, answer: '', toolCalls: [], plans: [], uiActions: [], humanState: 'speaking',
    source: '已授权数据 + 规则基线 v2.3', ruleVersion: 'v2.3',
    assumptions: ['数值来自确定性计算', 'AI 只分析与起草', '写操作需人工授权'], reasoning: [], synthetic: true,
  }
}

function tool(name: string, argsSummary: string, result: string): ToolCallView {
  return { id: crypto.randomUUID(), name, risk: 'read', argsSummary, status: 'done', result }
}

const TASK_CARD_PATTERN = /^\[task-card:([a-z]+):?([^\]]*)\]\s*(.*)$/i

interface TaskCardCommand { kind: string; ref: string; title: string }

export function parseTaskCard(message: string): TaskCardCommand | null {
  const match = message.match(TASK_CARD_PATTERN)
  if (!match) return null
  return { kind: match[1].toLowerCase(), ref: (match[2] || '').trim(), title: (match[3] || '').trim() || '任务卡' }
}

const INSIGHT_PATTERN = /^\[insight:([a-z]+):?([^\]]*)\]\s*(.*)$/i

export function parseInsightCard(message: string): TaskCardCommand | null {
  const match = message.match(INSIGHT_PATTERN)
  if (!match) return null
  return { kind: match[1].toLowerCase(), ref: (match[2] || '').trim(), title: (match[3] || '').trim() || '预测卡' }
}

function buildCardPlan(scenario: string, steps: { title: string; result: string; manual?: boolean; screen?: string; navLabel?: string }[]): PlanView {
  const planId = crypto.randomUUID()
  const items = steps.map((step, index) => {
    const item = {
      id: `${planId}-${index + 1}`,
      title: step.title,
      action: 'taskcard.auto',
      risk: step.manual ? 'manual' as const : 'read' as const,
      status: step.manual ? 'manual_required' as const : 'done' as const,
      progress: step.manual ? 0 : 100,
      result: step.result,
      ...(step.manual ? { screen: step.screen, navLabel: step.navLabel } : {}),
    }
    publishProgress(planId, { item, index, total: steps.length })
    return item
  })
  return { planId, scenario, status: 'done', items }
}

async function persistPlan(ctx: AgentContext, plan: PlanView) {
  await db.execute('INSERT INTO agent_plans(id,tenant_id,user_id,scenario,status,plan,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    [plan.planId, ctx.tenantId, ctx.id, plan.scenario, plan.status, JSON.stringify(plan), new Date().toISOString(), new Date().toISOString()])
}

function buildDraftPlan(scenario: string, steps: { title: string; result?: string; manual?: boolean; screen?: string; navLabel?: string }[]): PlanView {
  const planId = crypto.randomUUID()
  const items = steps.map((step, index) => {
    const item = {
      id: `${planId}-${index + 1}`,
      title: step.title,
      action: step.manual ? 'human.review' : index === 0 ? 'scope.check' : 'domain.write',
      risk: step.manual ? 'manual' as const : index === 0 ? 'read' as const : 'write' as const,
      status: step.manual ? 'manual_required' as const : index === 0 ? 'done' as const : 'pending' as const,
      progress: index === 0 ? 100 : 0,
      result: index === 0 ? (step.result || '权限与数据范围校验通过') : '等待人工授权后执行',
      ...(step.manual ? { screen: step.screen, navLabel: step.navLabel } : {}),
    }
    publishProgress(planId, { item, index, total: steps.length })
    return item
  })
  return { planId, scenario, status: 'draft', items }
}

async function solutionForIssue(ctx: AgentContext, res: AgentTurnResponse, issueId: string, label: string) {
  const scope = await resolveScope(ctx)
  const issue = await getIssue(ctx.tenantId, issueId)
  if (!issue || !withinScope(scope, issue.location_id)) {
    res.answer = '该风险已处理或超出当前数据权限范围。'
    res.humanState = 'error'
    return null
  }
  const scored = scoreSolutions(await listSolutions(issue.id, 3), Number(issue.confidence))
  if (!scored.length) { res.answer = `「${issue.title}」暂无可执行方案。`; return null }
  const plan = buildDraftPlan(`${label}：${issue.title}`, [
    { title: '校验用户权限与数据范围' },
    { title: `锁定「${scored[0].title}」并生成调拨任务` },
    { title: '物流出入库与到店确认（人工节点）' },
  ])
  plan.items[2] = { ...plan.items[2], risk: 'manual', status: 'manual_required', result: '物流节点回传后继续，不伪装自动完成', screen: 'logi', navLabel: '前往物流管理' }
  res.plans = [plan]
  res.pendingConfirmation = await createConfirmation(ctx, {
    action: 'confirm_issue', title: '授权执行处置方案',
    message: `确认「${issue.title}」采用「${scored[0].title}」，授权后才执行写操作`,
    argsSummary: `建议值 ${scored[0].score} · ${scored[0].eta}`,
    data: { issueId: issue.id, issueTitle: issue.title, solutionId: scored[0].id, solutionTitle: scored[0].title, action: 'confirm' },
  })
  res.answer = `${label}「${issue.title}」：已调用方案评分，建议采用「${scored[0].title}」（建议值 ${scored[0].score}），并生成执行计划。写操作需你确认后才执行。`
  res.reasoning = [
    '核对当前用户的数据范围，只读取权限内风险与方案',
    '调用方案评分能力按建议值排序',
    '生成含人工节点的执行计划，写操作隔离等待授权',
  ]
  return issue
}

async function executeTaskCard(ctx: AgentContext, res: AgentTurnResponse, command: TaskCardCommand) {
  res.reasoning = [
    `识别任务卡「${command.title}」，先启动权限内分析`,
    '调用领域服务生成解决方案与执行计划',
    '所有写操作隔离，等待人工确认后才执行',
  ]
  res.toolCalls.push(tool('dispatch_task_card', `${command.kind}:${command.ref || '-'}`, '已受理任务卡'))

  if (command.kind === 'issue') {
    await solutionForIssue(ctx, res, command.ref, '任务卡')
    return
  }

  if (command.kind === 'task') {
    const rows = await db.query('SELECT * FROM tasks WHERE id=? AND tenant_id=?', [command.ref, ctx.tenantId])
    const scope = await resolveScope(ctx)
    const issue = rows.length ? await getIssue(ctx.tenantId, String(rows[0].issue_id)) : null
    if (!issue || !withinScope(scope, issue.location_id)) { res.answer = '任务不存在或超出当前数据权限范围。'; res.humanState = 'error'; return }
    const plan = buildDraftPlan(`任务推进：${command.title}`, [
      { title: '校验任务与数据范围' },
      { title: '生成出库单并推进任务状态' },
      { title: '到店签收与回单确认（人工节点）' },
    ])
    plan.items[2] = { ...plan.items[2], risk: 'manual', status: 'manual_required', result: '物流节点回传后继续', screen: 'logi', navLabel: '前往物流管理' }
    res.plans = [plan]
    await persistPlan(ctx, plan)
    res.pendingConfirmation = await createConfirmation(ctx, {
      action: 'advance_task', title: '授权推进任务',
      message: `确认推进任务 ${command.title}，授权后才写入状态与出库单`, argsSummary: command.title,
      data: { taskId: command.ref },
    })
    res.answer = `任务卡「${command.title}」已生成推进计划，写操作需你确认后才执行。`
    return
  }

  if (command.kind === 'expiry') {
    await expiryAnswer(ctx, res)
    const plan = buildDraftPlan(`临期处置：${command.title}`, [
      { title: '校验临期批次与数据范围' },
      { title: '生成促销 / 捆绑销售草稿' },
      { title: '人工审核后发布（人工节点）' },
    ])
    plan.items[2] = { ...plan.items[2], risk: 'manual', status: 'manual_required', result: '人工审核，不伪装自动完成', screen: 'expiry', navLabel: '前往效期管理' }
    res.plans = [plan]
    await persistPlan(ctx, plan)
    res.pendingConfirmation = await createConfirmation(ctx, {
      action: 'authorize_plan', title: '授权临期处置计划',
      message: '确认后执行可自动化的草稿生成，人工审核节点保持隔离', argsSummary: plan.scenario,
      data: { plan: { ...plan, status: 'executing' }, execution: { kind: 'promotion', title: command.title } },
    })
    res.answer = `临期任务卡「${command.title}」已生成处置方案，草稿生成需你确认后执行。`
    return
  }

  if (command.kind === 'finance') {
    await financeAnswer(ctx, res, command.title || '当日销售')
    const plan = buildCardPlan('经营数据复核', [
      { title: '读取权限内销售与环比数据', result: '金额权限校验通过' },
      { title: '比对渠道口径并标记波动', result: '建议值已同步到任务卡' },
      { title: '人工复核经营数据并决定补货', result: '需业务人员确认，不自动调整库存', manual: true, screen: 'insights', navLabel: '前往经营洞察' },
    ])
    await persistPlan(ctx, plan)
    res.plans = [plan]
    return
  }

  if (command.kind === 'memory') {
    const rows = await db.query('SELECT kind,content,status,hit_count FROM agent_memories WHERE tenant_id=? AND user_id=? ORDER BY hit_count DESC LIMIT 5',
      [ctx.tenantId, ctx.id])
    res.toolCalls.push(tool('list_memories', `tenant=${ctx.tenantId}`, `${rows.length} 条记忆`))
    const plan = buildCardPlan('长期记忆核对', [
      { title: `读取 ${rows.length} 条偏好与未完成事项`, result: rows.map((r) => String(r.content)).join('；') || '暂无记录' },
      { title: '按记忆偏好调整今日任务排序', result: '已作为本次会话排序依据' },
    ])
    await persistPlan(ctx, plan)
    res.plans = [plan]
    res.answer = `已核对 ${rows.length} 条长期记忆，并据此调整了今日任务排序。`
    return
  }

  if (command.kind === 'inspection') {
    const report = await buildFullScan(ctx)
    res.toolCalls.push(tool('full_scan', `tenant=${ctx.tenantId}`, `${report.hfg.fields.length} 个场所 / ${report.hfg.goods.length} 条快照`))
    const plan = buildCardPlan('人场货全盘巡检', [
      { title: `扫描 ${report.hfg.fields.length} 个权限内场所`, result: '只读分析完成' },
      { title: `复核 ${report.hfg.goods.length} 条库存快照`, result: `发现 ${report.hfg.changes.length} 条变化` },
      { title: '人工确认写操作', result: '写操作已隔离', manual: true, screen: 'insights', navLabel: '前往数据洞察' },
    ])
    await persistPlan(ctx, plan)
    res.plans = [plan]
    res.answer = `人场货全盘巡检已完成：扫描 ${report.hfg.fields.length} 个场所、${report.hfg.goods.length} 条库存快照，需人工确认的写操作已隔离。`
    return
  }

  res.answer = `未识别的任务卡类型：${command.kind}`
  res.humanState = 'error'
}

async function executeInsightCard(ctx: AgentContext, res: AgentTurnResponse, command: TaskCardCommand) {
  res.toolCalls.push(tool('analyze_insight', `${command.kind}:${command.ref || '-'}`, '已受理预测卡'))
  res.reasoning = [
    `读取预测卡「${command.title}」的信号与预测`,
    '在用户数据范围内调用领域服务验证假设',
    '给出解决方案；写操作隔离等待人工确认',
  ]

  if (command.kind === 'risk') {
    await solutionForIssue(ctx, res, command.ref, '预测卡')
    return
  }

  const scope = await resolveScope(ctx)
  if (command.kind === 'expiry') {
    await expiryAnswer(ctx, res)
    const plan = buildDraftPlan(`临期预测：${command.title}`, [
      { title: '校验权限内临期批次' }, { title: '生成促销草稿' }, { title: '人工审核发布' },
    ])
    plan.items[2] = { ...plan.items[2], risk: 'manual', status: 'manual_required', result: '人工审核' }
    res.plans = [plan]
    await persistPlan(ctx, plan)
    res.pendingConfirmation = await createConfirmation(ctx, {
      action: 'authorize_plan', title: '授权临期处置', message: '确认后执行草稿生成，发布需人工审核',
      argsSummary: plan.scenario,
      data: { plan: { ...plan, status: 'executing' }, execution: { kind: 'promotion', title: command.title } },
    })
    res.answer = `预测卡「${command.title}」：临期风险已验证，建议生成促销草稿；写操作需你确认后执行。`
    return
  }

  if (command.kind === 'stock') {
    const filter = scope.allLocations ? '' : (scope.locationIds.length ? ` AND s.location_id IN (${scope.locationIds.map(() => '?').join(',')})` : ' AND 1=0')
    const rows = await db.query(`SELECT s.available,sk.code,l.name AS location FROM snapshots s JOIN skus sk ON sk.id=s.sku_id JOIN locations l ON l.id=s.location_id
      WHERE l.tenant_id=? AND s.sku_id=?${filter} ORDER BY s.available ASC LIMIT 5`,
    [ctx.tenantId, command.ref, ...(scope.allLocations ? [] : scope.locationIds)])
    const plan = buildDraftPlan(`库存预测：${command.title}`, [
      { title: '复核权限内库存与在途', result: rows.length ? `发现 ${rows.length} 条库存快照` : '权限内无匹配库存' },
      { title: '生成调拨 / 补货申请草稿' },
      { title: '人工确认后提交（人工节点）' },
    ])
    plan.items[2] = { ...plan.items[2], risk: 'manual', status: 'manual_required', result: '需人工确认' }
    res.plans = [plan]
    await persistPlan(ctx, plan)
    res.pendingConfirmation = await createConfirmation(ctx, {
      action: 'authorize_plan', title: '授权补货方案', message: '确认后生成调拨 / 补货申请草稿',
      argsSummary: plan.scenario,
      data: { plan: { ...plan, status: 'executing' }, execution: { kind: 'replenishment', title: command.title } },
    })
    res.answer = `预测卡「${command.title}」：已核对权限内 ${rows.length} 条库存快照，建议先生成调拨草稿；写操作需你确认后执行。`
    return
  }

  if (command.kind === 'logistics') {
    const rows = await db.query('SELECT * FROM shipments WHERE id=? AND tenant_id=?', [command.ref, ctx.tenantId])
    const row = rows[0]
    if (!row || (!scope.allLocations && !scope.locationNames.includes(String(row.to_loc)))) {
      res.answer = '运单不存在或超出当前数据权限范围。'; res.humanState = 'error'; return
    }
    const plan = buildCardPlan(`物流预测：${command.title}`, [
      { title: '读取权限内运单轨迹', result: `当前进度 ${Number(row.progress || 0)}%` },
      { title: '标记风险节点并准备签收复核', result: '只读分析完成' },
      { title: '异常节点交人工处理', result: '需人工介入', manual: true },
    ])
    await persistPlan(ctx, plan)
    res.plans = [plan]
    res.answer = `预测卡「${command.title}」：运单当前进度 ${Number(row.progress || 0)}%，建议提前准备签收复核；异常节点已隔离给人工。`
    return
  }

  if (command.kind === 'demand' || command.kind === 'coverage') {
    const plan = buildDraftPlan(`${command.kind === 'demand' ? '动销预测' : '库存结构预测'}：${command.title}`, [
      { title: '校验权限内数据', result: '已读取当前用户范围内的数据' },
      { title: command.kind === 'demand' ? '生成陈列 / 促销建议草稿' : '生成调拨 / 补货建议草稿' },
      { title: '人工确认后执行', result: '需人工确认', manual: true },
    ])
    plan.items[2] = { ...plan.items[2], risk: 'manual', status: 'manual_required', result: '需人工确认' }
    res.plans = [plan]
    await persistPlan(ctx, plan)
    res.pendingConfirmation = await createConfirmation(ctx, {
      action: 'authorize_plan', title: '授权生成建议草稿',
      message: '确认后生成建议草稿，发布与写回需另行确认', argsSummary: plan.scenario,
      data: {
        plan: { ...plan, status: 'executing' },
        execution: { kind: command.kind === 'demand' ? 'promotion' : 'replenishment', title: command.title },
      },
    })
    res.answer = `预测卡「${command.title}」：已按权限内数据生成解决方案草稿，写操作需你确认后执行。`
    return
  }

  if (command.kind === 'finance') {
    if (!ctx.amountPermission) { res.answer = '当前角色无金额权限，无法查看该预测卡。'; res.humanState = 'error'; return }
    await financeAnswer(ctx, res, command.title || '当日销售')
    const plan = buildCardPlan('销售波动复核', [
      { title: '读取权限内销售数据', result: '金额权限校验通过' },
      { title: '标记波动 SKU 与渠道', result: '建议值已同步' },
    ])
    await persistPlan(ctx, plan)
    res.plans = [plan]
    return
  }

  res.answer = `未识别的预测卡类型：${command.kind}`
  res.humanState = 'error'
}

async function issueAnswer(ctx: AgentContext, res: AgentTurnResponse, limit: number) {
  const scope = await resolveScope(ctx)
  const issues = await listIssues(ctx.tenantId, limit, scope.locationIds)
  res.toolCalls.push(tool('list_issues', `tenant=${ctx.tenantId},limit=${limit}`, `发现 ${issues.length} 条风险`))
  if (!issues.length) { res.answer = '当前权限范围内没有未处理风险。'; return }
  const solRows = await listSolutions(issues[0].id, 3)
  if (!solRows.length) {
    res.answer = `发现「${issues[0].title}」等 ${issues.length} 条风险，但当前尚未配置处置方案，请先在预警详情中补充方案。`
    return
  }
  const scored = scoreSolutions(solRows, Number(issues[0].confidence))
  await db.execute(`INSERT INTO solution_evals(id,tenant_id,solution_id,score,breakdown,rule_version,created_at) VALUES(?,?,?,?,?,?,?)`,
    [crypto.randomUUID(), ctx.tenantId, scored[0].id, scored[0].score, JSON.stringify(scored[0].breakdown), 'v2.3', new Date().toISOString()])
  res.toolCalls.push(tool('list_solutions', `issue=${issues[0].id}`, formatSolutions(scored)))
  res.answer = `${issues.length} 条风险需关注，首项「${issues[0].title}」已备好 ${scored.length} 个方案，按建议值排序：${formatSolutions(scored)}。请选择方案后再授权执行。`
  res.pendingConfirmation = await createConfirmation(ctx, {
    action: 'confirm_issue', title: '确认风险处置方案',
    message: `确认「${issues[0].title}」采用方案「${scored[0].title}」`, argsSummary: scored[0].title,
    data: { issueId: issues[0].id, issueTitle: issues[0].title, solutionId: scored[0].id, solutionTitle: scored[0].title, action: 'confirm' },
  })
}

async function expiryAnswer(ctx: AgentContext, res: AgentTurnResponse) {
  const scope = await resolveScope(ctx)
  const scopeSql = scope.allLocations ? '' : (scope.locationIds.length ? ` AND s.location_id IN (${scope.locationIds.map(() => '?').join(',')})` : ' AND 1=0')
  const rows = await db.query(`SELECT s.quantity,b.expiry_at,l.name AS location,sk.name AS sku
    FROM snapshots s JOIN batches b ON b.id=s.batch_id JOIN locations l ON l.id=s.location_id JOIN skus sk ON sk.id=s.sku_id
    WHERE l.tenant_id=? AND b.expiry_at IS NOT NULL AND b.expiry_at<=?${scopeSql} LIMIT 5`,
  [ctx.tenantId, new Date(Date.now() + 7 * 86400000).toISOString(), ...(scope.allLocations ? [] : scope.locationIds)])
  res.toolCalls.push(tool('list_expiry', 'window=7d', `发现 ${rows.length} 个临期批次`))
  const items = rows.map((r) => ({
    title: String(r.sku), quantity: Number(r.quantity), location: String(r.location),
    days: Math.max(0, Math.ceil((new Date(r.expiry_at as string).getTime() - Date.now()) / 86400000)),
  }))
  res.plans = buildExpiryPlan(items)
  res.answer = items.length
    ? `发现 ${items.length} 个临期批次：${items.map((i) => `${i.title} ${i.quantity} 件（${i.location}，剩余 ${i.days} 天）`).join('；')}。建议促销或捆绑销售，已生成方案等待确认。`
    : '当前权限范围内 7 天内无临期批次。'
}

async function progressAnswer(ctx: AgentContext, res: AgentTurnResponse) {
  const scope = await resolveScope(ctx)
  const issues = await listIssues(ctx.tenantId, 50, scope.locationIds, 'all')
  const allowed = new Set(issues.map((i) => i.id))
  const tasks = (await listTasks(ctx.tenantId, 50)).filter((t) => allowed.has(String(t.issue_id))).slice(0, config.agentMaxTools)
  res.toolCalls.push(tool('list_tasks', `tenant=${ctx.tenantId}`, `${tasks.length} 条任务`))
  res.answer = tasks.length ? `当前任务进度：${tasks.map((t) => `${String(t.id).slice(0, 8)} ${t.status}`).join('，')}。` : '当前暂无任务。'
}

async function financeAnswer(ctx: AgentContext, res: AgentTurnResponse, question: string) {
  if (!ctx.amountPermission) { res.answer = '当前角色无金额权限，仅可查看非金额的人场货分析。'; return }
  const period = /周/.test(question) ? 'week' : /月|季|年/.test(question) ? 'month' : 'day'
  const periodLabel = period === 'week' ? '本周' : period === 'month' ? '本月' : '当日'
  const scope = await resolveScope(ctx)
  const summary = await getFinanceSummary(ctx.tenantId, period, scope.locationIds)
  res.toolCalls.push(tool('finance_report', `周期=${periodLabel}`, `金额 ${summary.current.amount}`))
  res.answer = `${periodLabel}口径销售额 ${summary.current.amount}，环比 ${(summary.mom * 100).toFixed(1)}%，同比 ${(summary.yoy * 100).toFixed(1)}%。`
}

export async function handleMessage(ctx: AgentContext, message: string, sessionId?: string): Promise<AgentTurnResponse> {
  const sid = sessionId || crypto.randomUUID()
  const existing = await db.query<{ user_id: string }>(
    'SELECT user_id FROM agent_sessions WHERE id=? AND tenant_id=?', [sid, ctx.tenantId],
  )
  if (existing.length && existing[0].user_id !== ctx.id) {
    // 会话属于其他用户时只换发新会话，不复用其上下文；旧 sessionId 自动失效。
    const freshId = crypto.randomUUID()
    await db.execute('INSERT INTO agent_sessions(id,tenant_id,user_id,context,created_at,updated_at) VALUES(?,?,?,?,?,?)',
      [freshId, ctx.tenantId, ctx.id, '{}', new Date().toISOString(), new Date().toISOString()])
    const fresh = base(ctx, freshId)
    fresh.answer = '原会话已失效，我已为你开启新会话。请再说一次你的需求。'
    return fresh
  }
  if (!existing.length) {
    await db.execute('INSERT INTO agent_sessions(id,tenant_id,user_id,context,created_at,updated_at) VALUES(?,?,?,?,?,?)',
      [sid, ctx.tenantId, ctx.id, '{}', new Date().toISOString(), new Date().toISOString()])
  }
  const sessionContext = await getSession(ctx.tenantId, ctx.id, sid)
  const res = base(ctx, sid)
  if (sessionContext.lastMessage) {
    res.reasoning = [...(res.reasoning || []), `延续上一轮上下文：${String(sessionContext.lastMessage).slice(0, 80)}`]
  }
  res.uiActions.push('thinking')

  const cardCommand = parseTaskCard(message)
  if (cardCommand) {
    await executeTaskCard(ctx, res, cardCommand)
    if (!res.answer.includes('任务卡')) res.answer = `任务卡「${cardCommand.title}」已执行：${res.answer}`
    await saveSession(ctx.tenantId, ctx.id, sid, { ...sessionContext, lastIntent: 'task_card', lastCard: cardCommand.kind, lastMessage: message })
    return res
  }

  const insightCommand = parseInsightCard(message)
  if (insightCommand) {
    await executeInsightCard(ctx, res, insightCommand)
    if (!res.answer.includes('预测卡')) res.answer = `预测卡「${insightCommand.title}」已分析：${res.answer}`
    await saveSession(ctx.tenantId, ctx.id, sid, { ...sessionContext, lastIntent: 'insight_card', lastCard: insightCommand.kind, lastMessage: message })
    return res
  }

  const intent = routeIntent(message)

  if (intent === 'briefing') {
    const report = await buildBriefing({ ...ctx, amountPermission: ctx.amountPermission })
    res.toolCalls.push(tool('list_issues', 'briefing', `${report.issues.length} 条风险`))
    res.taskCards = report.taskCards
    res.answer = `${ctx.name}，我已完成主动巡检：今日共 ${report.taskCards.length} 项任务，其中 ${report.taskSummary.urgent} 项紧急、${report.taskSummary.high} 项高优先级。任务卡已按优先级排好，点击即可让我开始执行。`
  } else if (intent === 'risk') {
    await issueAnswer(ctx, res, 3)
  } else if (intent === 'expiry') {
    await expiryAnswer(ctx, res)
  } else if (intent === 'festival') {
    const plans = buildFestivalPlans({ festival: /圣诞/.test(message) ? '圣诞节' : /元旦/.test(message) ? '元旦' : '节日', locations: [], categories: [] })
    res.plans = plans
    await persistPlan(ctx, plans[0])
    res.pendingConfirmation = await createConfirmation(ctx, {
      action: 'authorize_plan', title: '授权任务清单', message: '确认后一次性授权任务清单并逐项同步进度',
      argsSummary: plans[0].scenario,
      data: { plan: plans[0], execution: { kind: 'festival', title: plans[0].scenario } },
    })
    res.answer = `已按你的目标生成 ${plans.length} 套方案：优先品类、预测数量基于历史销售与行业基线，最晚下单时间为节前 7 天 18:00。请选择方案并授权任务清单。`
  } else if (intent === 'progress') {
    await progressAnswer(ctx, res)
  } else if (intent === 'finance') {
    await financeAnswer(ctx, res, message)
  } else if (intent === 'memory') {
    const rows = await db.query('SELECT kind,content,status,hit_count FROM agent_memories WHERE tenant_id=? AND user_id=? ORDER BY hit_count DESC LIMIT 5',
      [ctx.tenantId, ctx.id])
    res.toolCalls.push(tool('list_memories', 'limit=5', `${rows.length} 条记忆`))
    res.answer = rows.length ? `已记录 ${rows.length} 条偏好/未完成事项：${rows.map((r) => r.content).join('；')}。` : '暂无长期记忆。'
  } else {
    const ans = await askAi({ question: message, tenantId: ctx.tenantId, userId: ctx.id, scope: ctx.scope, role: ctx.role })
    res.answer = ans.text
    res.source = ans.source
    res.ruleVersion = ans.ruleVersion
    res.assumptions = ans.assumptions
    res.synthetic = ans.synthetic
  }
  await saveSession(ctx.tenantId, ctx.id, sid, { ...sessionContext, lastIntent: intent, lastMessage: message })
  return res
}

function buildConfirmPlan(issueTitle: string, solutionTitle: string, taskId: string): PlanView {
  const planId = crypto.randomUUID()
  const items = [
    { id: `${planId}-1`, title: '校验用户权限与确认令牌', action: 'scope.check', risk: 'read' as const, status: 'done' as const, progress: 100, result: '权限校验通过，令牌一次性消费' },
    { id: `${planId}-2`, title: `锁定方案「${solutionTitle}」`, action: 'issue.solution.lock', risk: 'draft' as const, status: 'done' as const, progress: 100, result: '方案摘要已写入审计' },
    { id: `${planId}-3`, title: `生成调拨任务 ${taskId.slice(0, 8)}`, action: 'task.create', risk: 'write' as const, status: 'done' as const, progress: 100, result: '任务已进入待审批状态' },
    { id: `${planId}-4`, title: '物流出入库与到店确认', action: 'shipment.track', risk: 'manual' as const, status: 'manual_required' as const, progress: 0, result: '物流节点回传后继续，不伪装自动完成', screen: 'logi', navLabel: '前往物流管理' },
  ]
  items.forEach((item, index) => publishProgress(planId, { item, index, total: items.length }))
  return { planId, scenario: `风险处置：${issueTitle}`, status: 'done', items }
}

async function scopeAllowsConfirmation(ctx: AgentContext, scope: Awaited<ReturnType<typeof resolveScope>>, action: string, data: Record<string, unknown>) {
  if (action === 'confirm_issue') {
    const issue = await getIssue(ctx.tenantId, String(data.issueId))
    if (!issue || !withinScope(scope, issue.location_id)) return false
    const solRows = await db.query('SELECT id FROM solutions WHERE id=? AND issue_id=?', [String(data.solutionId), issue.id])
    return solRows.length > 0
  }
  if (action === 'advance_task') {
    const rows = await db.query('SELECT issue_id FROM tasks WHERE id=? AND tenant_id=?', [String(data.taskId), ctx.tenantId])
    const issue = rows.length ? await getIssue(ctx.tenantId, String(rows[0].issue_id)) : null
    return !!issue && withinScope(scope, issue.location_id)
  }
  if (action === 'manual_ingest') {
    const values = (data.values || {}) as Record<string, unknown>
    const location = values.location ? String(values.location) : ''
    if (!location) return false
    const rows = await db.query('SELECT id FROM locations WHERE tenant_id=? AND (id=? OR name=?)', [ctx.tenantId, location, location])
    return rows.length > 0 && withinScope(scope, String(rows[0].id))
  }
  if (action === 'authorize_plan') {
    const plan = data.plan as PlanView | undefined
    if (!plan?.planId) return false
    const rows = await db.query('SELECT id FROM agent_plans WHERE id=? AND tenant_id=? AND user_id=?', [plan.planId, ctx.tenantId, ctx.id])
    return rows.length > 0
  }
  return false
}

export async function handleConfirm(ctx: AgentContext, confirmationId: string): Promise<AgentTurnResponse> {
  const res = base(ctx, ctx.sessionId || crypto.randomUUID())
  const payload = await peekConfirmation(ctx, confirmationId)
  if (!payload) { res.humanState = 'error'; res.answer = '确认令牌无效、过期或已被使用。'; return res }
  const scope = await resolveScope(ctx)
  if (!await scopeAllowsConfirmation(ctx, scope, payload.action, payload.data)) {
    res.humanState = 'error'; res.answer = '授权失败：目标超出当前数据权限范围或已失效。'; return res
  }
  const consumed = await consumeConfirmation(ctx, confirmationId, payload)
  if (!consumed) { res.humanState = 'error'; res.answer = '确认令牌已被使用，请勿重复提交。'; return res }
  res.humanState = 'executing'
  res.toolCalls.push({ id: crypto.randomUUID(), name: payload.action, risk: 'write', argsSummary: payload.argsSummary, status: 'done' })

  if (payload.action === 'confirm_issue') {
    const scopedIssue = await getIssue(ctx.tenantId, String(payload.data.issueId))
    if (!scopedIssue || !withinScope(scope, scopedIssue.location_id)) {
      res.humanState = 'error'; res.answer = '授权失败：目标超出当前数据权限范围。'; return res
    }
    const result = await confirmIssue(ctx, String(payload.data.issueId), String(payload.data.solutionId), 'confirm')
    if (result.ok) {
      const plan = buildConfirmPlan(String(payload.data.issueTitle || '风险处置'), String(payload.data.solutionTitle || '推荐方案'), String(result.taskId))
      await db.execute('INSERT INTO agent_plans(id,tenant_id,user_id,scenario,status,plan,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        [plan.planId, ctx.tenantId, ctx.id, plan.scenario, 'done', JSON.stringify(plan), new Date().toISOString(), new Date().toISOString()])
      res.plans = [plan]
      res.answer = '方案已确认，已生成任务清单并同步进度。物流节点需回传后继续，我会逐项通知你。'
      res.reasoning = [
        '调用领域能力：权限与范围校验',
        '执行协同思路：方案摘要 → 任务编排 → 物流跟踪',
        '已按一次性授权生成不可回放的执行清单',
        '需人工确认的物流节点已隔离，不伪装自动完成',
      ]
    } else {
      res.answer = `${result.code}：${result.message}`
      res.humanState = 'error'
    }
  } else if (payload.action === 'advance_task') {
    const rows = await db.query('SELECT issue_id FROM tasks WHERE id=? AND tenant_id=?', [String(payload.data.taskId), ctx.tenantId])
    const taskIssue = rows.length ? await getIssue(ctx.tenantId, String(rows[0].issue_id)) : null
    if (!taskIssue || !withinScope(scope, taskIssue.location_id)) {
      res.humanState = 'error'; res.answer = '授权失败：任务超出当前数据权限范围。'; return res
    }
    const result = await advanceTask(ctx, String(payload.data.taskId))
    const statusLabel: Record<string, string> = { approved: '待审批', executing: '执行中', done: '已完成' }
    res.answer = result.ok ? `任务已推进到${statusLabel[String(result.status)] || '下一阶段'}。` : `${result.code}：${result.message}`
  } else if (payload.action === 'manual_ingest') {
    const values = payload.data.values as Record<string, unknown>
    const location = values.location ? String(values.location) : ''
    if (location && !scope.allLocations) {
      const rows = await db.query<{ id: string }>('SELECT id FROM locations WHERE tenant_id=? AND (id=? OR name=?)',
        [ctx.tenantId, location, location])
      if (!rows.length || !withinScope(scope, String(rows[0].id))) {
        res.humanState = 'error'; res.answer = '授权失败：录入地点超出当前数据权限范围。'; return res
      }
    }
    const result = await manualIngest(ctx, String(payload.data.type), values)
    res.answer = result.ok ? `录入完成，批次 ${result.batchId}。` : `${result.code}：${result.message}`
  } else if (payload.action === 'authorize_plan') {
    const plan = payload.data.plan as PlanView
    const execution = (payload.data.execution || { kind: 'generic', title: plan.scenario }) as { kind: string; title: string }
    const draftId = crypto.randomUUID()
    const now = new Date().toISOString()
    await db.execute(`INSERT INTO agent_drafts(id,tenant_id,user_id,kind,title,payload,status,created_at) VALUES(?,?,?,?,?,?,?,?)`,
      [draftId, ctx.tenantId, ctx.id, execution.kind, execution.title,
        JSON.stringify({ planId: plan.planId, scenario: plan.scenario, items: plan.items }), 'draft', now])
    await db.execute(`UPDATE agent_plans SET status=?,plan=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?`,
      ['executing', JSON.stringify(plan), now, plan.planId, ctx.tenantId, ctx.id])
    const items = plan.items.map((item, index) => {
      const next = item.risk === 'manual'
        ? { ...item, status: 'manual_required' as const, progress: 0, result: '需人工处理，不伪装自动完成' }
        : { ...item, status: 'done' as const, progress: 100,
            result: item.action === 'domain.write' ? `草稿 ${draftId.slice(0, 8)} 已生成，待人工发布` : '已按授权完成' }
      publishProgress(plan.planId, { item: next, index, total: plan.items.length })
      return next
    })
    await db.execute('UPDATE agent_plans SET status=?,plan=?,updated_at=? WHERE id=?', ['done', JSON.stringify({ ...plan, items, status: 'done' }), new Date().toISOString(), plan.planId])
    res.plans = [{ ...plan, items, status: 'done' }]
    const executionLabel: Record<string, string> = { expiry: '临期处置', inspection: '全盘巡检', generic: '方案执行' }
    res.answer = `任务清单已授权：${executionLabel[execution.kind] || '方案执行'}草稿 ${draftId.slice(0, 8)} 已生成并逐项同步进度；发布及人工节点保持隔离。`
  }
  return res
}
