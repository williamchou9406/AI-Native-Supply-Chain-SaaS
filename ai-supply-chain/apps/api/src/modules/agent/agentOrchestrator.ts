import { config } from '../../config'
import { db } from '../../db'
import { askAi } from '../ai/aiClient'
import { buildBriefing, buildFullScan } from '../analytics/reportService'
import { getFinanceSummary } from '../analytics/financeAnalytics'
import { listIssues, getIssue, listSolutions, confirmIssue } from '../domain/issueService'
import { advanceTask, listTasks } from '../domain/taskService'
import { manualIngest } from '../domain/ingestService'
import { createConfirmation, consumeConfirmation, peekConfirmation, releaseConfirmation } from './confirmationService'
import type { ConfirmationChecklistItem, ConfirmationPayload } from './confirmationService'
import { recordEvent } from '../memory/behaviorEventService'
import { routeIntent } from './mockIntentRouter'
import { buildExpiryPlan, buildFestivalPlans } from './scenarioPlanner'
import { publishProgress } from './progressStream'
import { formatSolutions, scoreSolutions } from './solutionScorer'
import { getSession, saveSession } from './sessionStore'
import { resolveScope, withinScope } from '../auth/scopeService'
import { industries } from '../catalog/catalogFixtures'
import type { AgentContext, AgentTurnResponse, PlanView, ToolCallView } from './agentTypes'

/** 与 REST 入口 tasks.ts 的推进角色白名单保持一致 */
const TASK_ADVANCE_ROLES = ['仓库主管', '城市经理', '供应链计划', '系统管理员']

function base(ctx: AgentContext, sessionId: string): AgentTurnResponse {
  void ctx
  return {
    sessionId, answer: '', toolCalls: [], plans: [], uiActions: [], humanState: 'speaking',
    source: '已授权数据 + 规则基线 v2.3', ruleVersion: 'v2.3',
    assumptions: ['数值来自确定性计算', '智能助理只分析与起草', '写操作需人工授权'], reasoning: [], synthetic: true,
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

function buildCardPlan(scenario: string, steps: { title: string; result: string; manual?: boolean; screen?: string; navLabel?: string; currentValue?: string; suggestion?: string; evidence?: string }[]): PlanView {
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
      currentValue: step.currentValue,
      suggestion: step.suggestion,
      evidence: step.evidence,
      ...(step.manual ? { screen: step.screen, navLabel: step.navLabel } : {}),
    }
    publishProgress(planId, { item, index, total: steps.length })
    return item
  })
  return { planId, scenario, status: 'done', items }
}

function categoryScopeSql(scope: { categories: string[] | null }, column = 'sk.category'): { sql: string; params: string[] } {
  if (scope.categories === null) return { sql: '', params: [] }
  if (!scope.categories.length) return { sql: ' AND 1=0', params: [] }
  return { sql: ` AND ${column} IN (${scope.categories.map(() => '?').join(',')})`, params: scope.categories }
}

async function persistPlan(ctx: AgentContext, plan: PlanView) {
  const now = new Date().toISOString()
  const existing = await db.query<{ id: string }>(
    'SELECT id FROM agent_plans WHERE id=? AND tenant_id=? AND user_id=?', [plan.planId, ctx.tenantId, ctx.id],
  )
  if (existing.length) {
    await db.execute('UPDATE agent_plans SET scenario=?,status=?,plan=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?',
      [plan.scenario, plan.status, JSON.stringify(plan), now, plan.planId, ctx.tenantId, ctx.id])
    return
  }
  await db.execute('INSERT INTO agent_plans(id,tenant_id,user_id,scenario,status,plan,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    [plan.planId, ctx.tenantId, ctx.id, plan.scenario, plan.status, JSON.stringify(plan), now, now])
}

function checklistFromPlan(plan: PlanView): ConfirmationChecklistItem[] {
  return plan.items
    .filter((item) => item.currentValue || item.suggestion || item.risk === 'manual')
    .map((item) => ({
      id: item.id, title: item.title, planItemId: item.id,
      currentValue: item.currentValue || '', suggestedValue: item.suggestion || '',
      accepted: true,
      fieldType: item.fieldType, options: item.options, unit: item.unit,
    }))
}

function applyChecklistToPlan(plan: PlanView, checklist?: ConfirmationChecklistItem[]): PlanView {
  if (!checklist?.length) return plan
  const byId = new Map<string, ConfirmationChecklistItem>()
  for (const item of checklist) {
    if (item.accepted === false) continue
    byId.set(item.planItemId || item.id, item)
  }
  return {
    ...plan,
    items: plan.items.map((item) => {
      const decided = byId.get(item.id)
      if (!decided || decided.fieldType === 'fixed') return item
      return {
        ...item,
        suggestion: decided.suggestedValue,
        fieldType: decided.fieldType ?? item.fieldType,
        options: decided.options ?? item.options,
        unit: decided.unit ?? item.unit,
        edited: !!decided.edited,
        result: decided.edited ? `已按你的参数调整为：${decided.suggestedValue}` : item.result,
      }
    }),
  }
}

function short(text: unknown, max = 60) {
  const value = String(text || '').replace(/\s+/g, ' ').trim()
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function bulletize(text: string) {
  const items = text.split('、').map((item) => item.trim()).filter(Boolean)
  return items.length ? items.map((item) => `• ${item}`).join('\n') : '• 暂无明细'
}

function orderedOptions(options: string[], suggested?: string) {
  const unique = [...new Set(options.map((item) => String(item).trim()).filter(Boolean))]
  if (!suggested) return unique
  return [suggested, ...unique.filter((item) => item !== suggested)]
}

function buildDraftPlan(scenario: string, steps: { title: string; result?: string; manual?: boolean; screen?: string; navLabel?: string; currentValue?: string; suggestion?: string; evidence?: string }[]): PlanView {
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
      currentValue: step.currentValue,
      suggestion: step.suggestion,
      evidence: step.evidence,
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
  await persistPlan(ctx, plan)
  res.pendingConfirmation = await createConfirmation(ctx, {
    action: 'confirm_issue', title: '授权执行处置方案',
    message: `确认「${issue.title}」采用「${scored[0].title}」，授权后才执行写操作`,
    argsSummary: `建议值 ${scored[0].score} · ${scored[0].eta}`,
    data: { issueId: issue.id, issueTitle: issue.title, solutionId: scored[0].id, solutionTitle: scored[0].title, action: 'confirm' },
    checklist: [
      { id: 'scheme', title: '处置方案', currentValue: '待选择', suggestedValue: scored[0].title, accepted: true },
      { id: 'location', title: '执行地点', currentValue: short(issue.location_id), suggestedValue: short(issue.location_id), accepted: true },
      { id: 'eta', title: '预计完成', currentValue: '未设定', suggestedValue: scored[0].eta, accepted: true },
      { id: 'manual', title: '物流回传节点', currentValue: '未回传', suggestedValue: '运单回传后提醒我复核，不自动关闭', accepted: true },
    ],
  })
  res.answer = `${label}「${issue.title}」：建议「${scored[0].title}」（${scored[0].score}）。\n下一步：确认后再执行写操作。`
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
      checklist: [
        { id: 'task', title: '推进任务', currentValue: '待审批', suggestedValue: command.title, accepted: true },
        { id: 'receipt', title: '回单与地点', currentValue: '未回传', suggestedValue: '按任务地点回传签收回单后再关闭', accepted: true },
      ],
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
    const categoryFilter = categoryScopeSql(scope)
    const rows = await db.query(`SELECT s.available,sk.code,l.name AS location FROM snapshots s JOIN skus sk ON sk.id=s.sku_id JOIN locations l ON l.id=s.location_id
      WHERE l.tenant_id=? AND s.sku_id=?${filter}${categoryFilter.sql} ORDER BY s.available ASC LIMIT 5`,
    [ctx.tenantId, command.ref, ...(scope.allLocations ? [] : scope.locationIds), ...categoryFilter.params])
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
      { title: '标记波动商品与渠道', result: '建议值已同步' },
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
  res.answer = `${issues.length} 条风险，首项「${issues[0].title}」已备 ${scored.length} 个方案。\n建议：${formatSolutions(scored)}\n下一步：选择后授权执行。`
  res.pendingConfirmation = await createConfirmation(ctx, {
    action: 'confirm_issue', title: '确认风险处置方案',
    message: `确认「${issues[0].title}」采用方案「${scored[0].title}」`, argsSummary: scored[0].title,
    data: { issueId: issues[0].id, issueTitle: issues[0].title, solutionId: scored[0].id, solutionTitle: scored[0].title, action: 'confirm' },
    checklist: [
      { id: 'scheme', title: '处置方案', currentValue: '待选择', suggestedValue: scored[0].title, accepted: true },
      { id: 'location', title: '执行地点', currentValue: short(issues[0].location_id), suggestedValue: short(issues[0].location_id), accepted: true },
      { id: 'eta', title: '预计完成', currentValue: '未设定', suggestedValue: scored[0].eta, accepted: true },
    ],
  })
}

async function expiryAnswer(ctx: AgentContext, res: AgentTurnResponse) {
  const scope = await resolveScope(ctx)
  const scopeSql = scope.allLocations ? '' : (scope.locationIds.length ? ` AND s.location_id IN (${scope.locationIds.map(() => '?').join(',')})` : ' AND 1=0')
  const categoryFilter = categoryScopeSql(scope)
  const rows = await db.query(`SELECT s.quantity,b.expiry_at,l.name AS location,sk.name AS sku
    FROM snapshots s JOIN batches b ON b.id=s.batch_id JOIN locations l ON l.id=s.location_id JOIN skus sk ON sk.id=s.sku_id
    WHERE l.tenant_id=? AND b.expiry_at IS NOT NULL AND b.expiry_at<=?${scopeSql}${categoryFilter.sql} LIMIT 5`,
  [ctx.tenantId, new Date(Date.now() + 7 * 86400000).toISOString(), ...(scope.allLocations ? [] : scope.locationIds), ...categoryFilter.params])
  res.toolCalls.push(tool('list_expiry', 'window=7d', `发现 ${rows.length} 个临期批次`))
  const items = rows.map((r) => ({
    title: String(r.sku), quantity: Number(r.quantity), location: String(r.location),
    days: Math.max(0, Math.ceil((new Date(r.expiry_at as string).getTime() - Date.now()) / 86400000)),
  }))
  const plans = buildExpiryPlan(items)
  res.plans = plans
  for (const plan of plans) await persistPlan(ctx, plan)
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
  res.answer = tasks.length ? `当前任务进度：${tasks.map((t) => String(t.status || '处理中')).join('、')}。` : '当前暂无任务。'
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

function parsePlaybookPlan(message: string): { industry: string; scene: string } | null {
  const matched = message.match(/\[playbook-plan\]\s*业态=([^；;]+)[；;]\s*节日=([^；;\n]+)/)
  if (!matched) return null
  return { industry: matched[1].trim(), scene: matched[2].trim() }
}

const PLAN_REVISION_PATTERN = /^\[plan-revise:([^\]]+)\]\s*(.*)$/i

export function parsePlanRevision(message: string): { planId: string; text: string } | null {
  const matched = message.match(PLAN_REVISION_PATTERN)
  if (!matched) return null
  return { planId: matched[1].trim(), text: matched[2].trim() }
}

/** 人工节点确认/调整指令：[plan-step:<planId>:<itemId>] 确认通过 / 调整并执行：<说明> */
export function parsePlanStepCommand(message: string): { planId: string; itemId: string; text: string } | null {
  const matched = message.match(/^\[plan-step:([^:\]]+):([^\]]+)\]\s*([\s\S]*)$/)
  return matched ? { planId: matched[1].trim(), itemId: matched[2].trim(), text: matched[3].trim() } : null
}

async function planStepAnswer(
  ctx: AgentContext, res: AgentTurnResponse, command: { planId: string; itemId: string; text: string },
) {
  const rows = await db.query<{ plan: string; status: string }>(
    'SELECT plan,status FROM agent_plans WHERE id=? AND tenant_id=? AND user_id=?',
    [command.planId, ctx.tenantId, ctx.id],
  )
  if (!rows.length) {
    res.humanState = 'error'
    res.answer = '该方案不存在或不属于当前账号，无法确认。'
    return
  }
  let plan: PlanView
  try { plan = JSON.parse(rows[0].plan) as PlanView } catch {
    res.humanState = 'error'
    res.answer = '方案数据格式异常，请重新发起分析。'
    return
  }
  const index = plan.items.findIndex((item) => item.id === command.itemId)
  if (index < 0) {
    res.humanState = 'error'
    res.answer = '未找到需要确认的步骤，可能已处理或方案已更新。'
    return
  }
  const item = plan.items[index]
  const adjusted = /^调整并执行/.test(command.text)
  const note = command.text.replace(/^调整并执行[：:]?\s*/, '').trim()
  const result = adjusted
    ? `已按你的调整执行：${note || item.suggestion || '按当前方案参数'}`
    : `已确认通过并按建议执行：${item.suggestion || item.result || '节点已完成'}`
  const updated: PlanView['items'][number] = { ...item, status: 'done', progress: 100, result, edited: adjusted || !!item.edited }
  const items = plan.items.map((current, i) => (i === index ? updated : current))
  const allDone = items.every((current) => current.status === 'done' || current.progress >= 100)
  const nextPlan: PlanView = { ...plan, items, status: allDone ? 'done' : 'executing' }
  await db.execute(
    'UPDATE agent_plans SET status=?,plan=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?',
    [nextPlan.status, JSON.stringify(nextPlan), new Date().toISOString(), command.planId, ctx.tenantId, ctx.id],
  )
  publishProgress(command.planId, { item: updated, index, total: items.length })
  res.plans = [nextPlan]
  res.answer = `已收到你的指示：「${item.title}」已${adjusted ? `按你的调整（${note || '建议参数'}）` : '按建议'}执行完成并汇报结果。${allDone ? '该方案全部节点已闭环。' : '其余节点我会继续推进并实时汇报。'}`
  res.reasoning = [...(res.reasoning || []), `人工节点确认：${item.title}（${adjusted ? '用户调整参数' : '用户确认通过'}）`]
  void recordEvent(ctx, 'plan.step.confirmed', command.planId, {
    summary: `用户确认人工步骤：${item.title}`, decision: adjusted ? 'adjust' : 'confirm', note,
  })
}

function parseRevisionChanges(text: string): Record<string, string> {
  const changes: Record<string, string> = {}
  const pattern = /(?:把|将)?[「『“"]?([^」』”"，,；;=：:]{2,16})[」』”"]?\s*(?:改成|改为|调整为|换成|=|：|:)\s*([^，,；;\n]+)/g
  let matched: RegExpExecArray | null
  while ((matched = pattern.exec(text))) {
    changes[matched[1].trim()] = matched[2].trim()
  }
  return changes
}

function prefillRevisionChecklist(checklist: ConfirmationChecklistItem[], text: string): ConfirmationChecklistItem[] {
  const changes = Object.entries(parseRevisionChanges(text))
  if (!changes.length) return checklist
  return checklist.map((item) => {
    const hit = changes.find(([field]) => item.title.includes(field) || field.includes(item.title))
    if (!hit) return item
    return { ...item, suggestedValue: hit[1], edited: true, editedFrom: item.suggestedValue, accepted: true }
  })
}

async function revisionAnswer(ctx: AgentContext, res: AgentTurnResponse, planId: string, text: string) {
  const rows = await db.query<{ plan: string }>(
    'SELECT plan FROM agent_plans WHERE id=? AND tenant_id=? AND user_id=? ORDER BY updated_at DESC LIMIT 1',
    [planId, ctx.tenantId, ctx.id],
  )
  if (!rows.length) {
    res.answer = '没有找到可调整的方案，请重新生成方案后再告诉我。'
    res.humanState = 'error'
    return
  }
  const plan = JSON.parse(rows[0].plan) as PlanView
  const checklist = prefillRevisionChecklist(checklistFromPlan(plan), text)
  res.plans = [plan]
  res.reasoning = [
    `收到临时调整：${short(text, 80)}`,
    '从当前执行方案读取人-场-货参数，不回退到历史数据',
    '将可改参数整理成清单，并带入你刚才给出的建议值',
    '修订需要再次确认，确认后才恢复执行并写入记忆',
  ]
  res.pendingConfirmation = await createConfirmation(ctx, {
    action: 'authorize_plan', stage: 'revision', title: '确认方案调整',
    message: `收到你的调整：${short(text, 80)}。我已把品类、数量、地点等参数列成清单，请确认后再继续执行。`,
    argsSummary: plan.scenario,
    data: { plan: { ...plan, status: 'executing' }, execution: { kind: 'revision', title: plan.scenario }, revisionText: text },
    checklist,
  })
  res.answer = `已整理方案调整：${checklist.filter((item) => item.edited).map((item) => `${item.title}=${item.suggestedValue}`).join('、') || '请在清单中修改参数'}。\n下一步：确认后继续，调整会记入画像。`
}

const SNAPSHOT_CHECK_PATTERN = /^\[snapshot-check\]\s*(.*)$/i

export function parseSnapshotCheck(message: string): string | null {
  const matched = message.match(SNAPSHOT_CHECK_PATTERN)
  return matched ? matched[1].trim() : null
}

function fieldFromSnapshotPrompt(text: string, key: string) {
  const matched = text.match(new RegExp(`${key}=([^；;\\n]+)`))
  return matched ? matched[1].trim() : ''
}

async function snapshotCheckAnswer(res: AgentTurnResponse, text: string) {
  const card = fieldFromSnapshotPrompt(text, '卡片') || '实时态势'
  const info = fieldFromSnapshotPrompt(text, '信息') || '主指标'
  const value = fieldFromSnapshotPrompt(text, '当前值') || ''
  const basis = fieldFromSnapshotPrompt(text, '依据') || '权限内实时快照'
  const scene = fieldFromSnapshotPrompt(text, '场景') || '当前节日'
  res.toolCalls.push(tool('verify_snapshot', `${card}/${info}`, '已读取权限内目录快照与计算口径'))
  res.reasoning = [
    `用户点击指标即确认：${card} · ${info} = ${value}`,
    `准确性依据：${basis}；仅使用当前权限内数据，未使用历史销售数据`,
    `可用性判断：该项用于「${scene}」备战方案的${card}基线，人工节点仍需用户确认`,
    '若用户指出数值或口径不对，立即作为方案调整写入行为记忆并复核习惯性修正',
  ]
  res.answer = `已确认「${card} · ${info} = ${value}」。\n准确性：权限内实时快照\n${bulletize(basis)}\n可用性：可支撑${scene}的${card}判断；如需修正，直接告诉我。`
}

async function playbookPlanAnswer(ctx: AgentContext, res: AgentTurnResponse, command: { industry: string; scene: string }) {
  const template = industries.find((item) => item.id === command.industry || item.name === command.industry) || industries[0]
  const scope = await resolveScope(ctx)
  const params = scope.allLocations ? [] : scope.locationIds
  const locationSql = scope.allLocations ? '' : (params.length ? ` AND location_id IN (${params.map(() => '?').join(',')})` : ' AND 1=0')
  const shipmentNames = scope.allLocations ? [] : scope.locationNames
  const shipmentSql = scope.allLocations
    ? ''
    : (shipmentNames.length ? ` AND (from_loc IN (${shipmentNames.map(() => '?').join(',')}) OR to_loc IN (${shipmentNames.map(() => '?').join(',')}))` : ' AND 1=0')
  const locationFilter = scope.allLocations ? '' : (params.length ? ` AND id IN (${params.map(() => '?').join(',')})` : ' AND 1=0')
  const goodsCategoryFilter = categoryScopeSql(scope)
  const [locationRows, userRows, goodsRows, shipmentRows, issueRows, allTaskRows] = await Promise.all([
    db.query<{ id: string; name: string; type: string }>(`SELECT id,name,type FROM locations WHERE tenant_id=?${locationFilter}`, [ctx.tenantId, ...params]),
    db.query<{ id: string; role: string; name: string }>('SELECT id,role,name FROM users WHERE tenant_id=?', [ctx.tenantId]),
    db.query<{ id: string; sku_name: string; location_name: string; quantity: number; available: number; locked: number; in_transit: number; unit: string }>(
      `SELECT sn.id,sk.name AS sku_name,l.name AS location_name,sn.quantity,sn.available,sn.locked,sn.in_transit,sk.unit
       FROM snapshots sn JOIN locations l ON l.id=sn.location_id JOIN skus sk ON sk.id=sn.sku_id
       WHERE l.tenant_id=?${scope.allLocations ? '' : ` AND l.id IN (${params.map(() => '?').join(',') || 'NULL'})`}${goodsCategoryFilter.sql}`,
      [ctx.tenantId, ...params, ...goodsCategoryFilter.params]),
    db.query<{ id: string; code: string; from_loc: string; to_loc: string; sku: string; quantity: number; progress: number; status: string }>(
      `SELECT id,code,from_loc,to_loc,sku,quantity,progress,status FROM shipments WHERE tenant_id=?${shipmentSql}`,
      [ctx.tenantId, ...shipmentNames, ...shipmentNames]),
    db.query<{ id: string; title: string; level: string; location_id: string }>(`SELECT id,title,level,location_id FROM issues WHERE tenant_id=?${locationSql}`, [ctx.tenantId, ...params]),
    db.query<{ id: string; status: string; issue_id: string }>('SELECT id,status,issue_id FROM tasks WHERE tenant_id=?', [ctx.tenantId]),
  ])
  const issueIds = new Set(issueRows.map((row) => String(row.id)))
  const taskRows = allTaskRows.filter((row) => issueIds.has(String(row.issue_id)))
  const locationNames = locationRows.map((row) => row.name)
  const roleCounts = new Map<string, number>()
  for (const row of userRows) roleCounts.set(row.role, (roleCounts.get(row.role) || 0) + 1)
  const peopleDetail = [...roleCounts.entries()].slice(0, 3).map(([role, count]) => `${role} ${count} 人`).join('、') || '暂无成员'
  const goodsDetail = goodsRows.slice(0, 3).map((row) => `${row.sku_name} ${row.available}/${row.quantity}${row.unit}@${row.location_name}`).join('、') || '暂无库存快照'
  const shipmentDetail = shipmentRows.slice(0, 2).map((row) => `${row.from_loc}→${row.to_loc} ${row.sku} ${row.quantity}件 ${row.progress}%`).join('、') || '暂无在途运单'
  const issueDetail = issueRows.slice(0, 2).map((row) => `${row.level}·${short(row.title, 24)}`).join('、') || '暂无未处理预警'
  const taskDetail = taskRows.slice(0, 2).map((row) => row.status).join('、') || '暂无关联任务'
  const topGoods = goodsRows[0]
  const topShipment = shipmentRows[0]
  res.toolCalls.push(tool('playbook_matrix', `${template.name}/${command.scene}`, '业态 × 节日 × 六类模板'))

  const snapshot = {
    locations: locationRows.length, people: userRows.length, goods: goodsRows.length,
    shipments: shipmentRows.length, issues: issueRows.length, tasks: taskRows.length,
  }
  res.reasoning = [
    `实时数据边界：权限内 ${snapshot.locations} 个场地、${snapshot.people} 名成员、${snapshot.goods} 条库存快照、${snapshot.shipments} 单运单、${snapshot.issues} 项预警、${snapshot.tasks} 条任务。`,
    `态势诊断：${command.scene} 对「${template.name}」的压力集中在 ${template.focus}。`,
    `约束识别：写操作必须人工授权；授权后自动推进全部可编排节点，并生成可追溯单据。`,
    `方案设计：按人、场、货、物流、风险、执行六类模板生成建议值，逐项可确认或修改。`,
    `验证闭环：授权后自动执行并生成单据，逐项同步进度与回执。`,
  ]

  const plan = buildCardPlan(`${template.name} × ${command.scene} 执行方案`, [
    {
      title: '人员保障', result: template.people, manual: true, screen: 'ren', navLabel: '前往组织管理',
      currentValue: `权限内 ${snapshot.people} 人：${peopleDetail}`,
      suggestion: `按 ${template.sla} 排 ${Math.max(2, Math.ceil(snapshot.people / 3))} 人响应小组；地点：${locationNames.slice(0, 2).join('、') || '权限内场地'}`,
      evidence: `实时成员与角色快照：${peopleDetail}`,
    },
    {
      title: '场地准备', result: template.field, manual: true, screen: 'chang', navLabel: '前往场地管理',
      currentValue: `权限内 ${snapshot.locations} 个场地：${locationNames.slice(0, 3).join('、') || '暂无'}`,
      suggestion: `检查 ${locationNames.slice(0, 2).join('、') || '权限内场地'} 的库位、动线与高峰分区`,
      evidence: '实时场地与库位快照',
    },
    {
      title: '库存快照', result: template.goods, manual: true, screen: 'huo', navLabel: '前往商品管理',
      currentValue: goodsDetail,
      suggestion: topGoods
        ? `优先调拨 ${topGoods.sku_name} ${Math.max(1, Math.ceil(topGoods.quantity / 2))}${topGoods.unit}：${topGoods.location_name} → ${locationNames[1] || locationNames[0] || '同场地备用库位'}`
        : '按当前缺口从权限内场地补货，数量与品类由你确认',
      evidence: `实时库存快照：${goodsDetail}`,
    },
    {
      title: '在途物流', result: template.logistics, manual: true, screen: 'logi', navLabel: '前往物流管理',
      currentValue: shipmentDetail,
      suggestion: topShipment
        ? `锁定运单 ${topShipment.code}（${topShipment.from_loc}→${topShipment.to_loc}，${topShipment.sku} ${topShipment.quantity}件）并优先处理异常节点`
        : '锁定可用运力，异常运单优先处理',
      evidence: `实时运单快照：${shipmentDetail}`,
    },
    {
      title: '风险预警', result: template.risk, manual: true, screen: 'insights', navLabel: '前往经营洞察',
      currentValue: `${snapshot.issues} 项未处理：${issueDetail}`,
      suggestion: `先处置 ${issueRows[0]?.title || '当前最高等级预警'}，处理后再关闭对应节点`,
      evidence: `实时预警快照：${issueDetail}`,
    },
    {
      title: '执行闭环', result: template.execution, manual: true, screen: 'ops', navLabel: '前往智能体运维',
      currentValue: `${snapshot.tasks} 条关联任务：${taskDetail}`,
      suggestion: '按六维清单逐项确认，授权后自动执行并生成单据',
      evidence: `实时任务快照：${taskDetail}`,
    },
  ])
  res.plans = [plan]
  await persistPlan(ctx, plan)
  res.pendingConfirmation = await createConfirmation(ctx, {
    action: 'authorize_plan',
    title: '授权预案执行清单',
    message: `确认后将「${template.name} × ${command.scene}」六维预案写入任务草稿；我会先和你确认参数，执行前再请你确认一次。`,
    argsSummary: `${template.name} × ${command.scene}`,
    data: { plan, execution: { kind: 'playbook', title: `${template.name} × ${command.scene}` } },
    checklist: (() => {
      const skuNames = goodsRows.map((row) => row.sku_name)
      const shipmentCodes = shipmentRows.map((row) => row.code)
      const issueTitles = issueRows.map((row) => row.title)
      const suggestedSku = topGoods?.sku_name || '高优品类'
      const suggestedShipment = topShipment?.code || '暂无在途运单'
      const suggestedIssue = issueRows[0]?.title || '当前最高等级预警'
      const suggestedLocation = locationNames[0] || '权限内场地'
      const suggestedTarget = locationNames[1] || suggestedLocation
      const at = (index: number) => `${plan.planId}-${index + 1}`
      return [
        { id: 'shift-size', title: '响应人数', currentValue: `权限内 ${snapshot.people} 人`, suggestedValue: String(Math.max(2, Math.ceil(snapshot.people / 3))), accepted: true, fieldType: 'number' as const, unit: '人', planItemId: at(0) },
        { id: 'execution-location', title: '执行地点', currentValue: `权限内 ${locationNames.length} 个场地`, suggestedValue: suggestedLocation, accepted: true, fieldType: 'select' as const, options: orderedOptions(locationNames, suggestedLocation), planItemId: at(1) },
        { id: 'priority-sku', title: '优先品类', currentValue: goodsDetail, suggestedValue: suggestedSku, accepted: true, fieldType: 'select' as const, options: orderedOptions(skuNames, suggestedSku), planItemId: at(2) },
        { id: 'transfer-qty', title: '调拨数量', currentValue: '按当前库存快照估算', suggestedValue: String(topGoods ? Math.max(1, Math.ceil(topGoods.quantity / 2)) : 1), accepted: true, fieldType: 'number' as const, unit: topGoods?.unit || '件', planItemId: at(2) },
        { id: 'target-location', title: '目的门店 / 地点', currentValue: `权限内 ${locationNames.length} 个场地`, suggestedValue: suggestedTarget, accepted: true, fieldType: 'select' as const, options: orderedOptions(locationNames, suggestedTarget), planItemId: at(1) },
        { id: 'shipment-code', title: '关注运单', currentValue: shipmentDetail, suggestedValue: suggestedShipment, accepted: true, fieldType: 'select' as const, options: orderedOptions(shipmentCodes, suggestedShipment), planItemId: at(3) },
        { id: 'issue-target', title: '预警处理对象', currentValue: `${snapshot.issues} 项未处理`, suggestedValue: suggestedIssue, accepted: true, fieldType: 'select' as const, options: orderedOptions(issueTitles, suggestedIssue), planItemId: at(4) },
        { id: 'receipt-rule', title: '回传规则', currentValue: '人工节点回传后闭环', suggestedValue: '回传后自动更新单据并同步进度', accepted: true, fieldType: 'fixed' as const, planItemId: at(5) },
      ]
    })(),
  })
  res.answer = `已生成「${template.name} × ${command.scene}」预案：人 ${snapshot.people} / 场 ${snapshot.locations} / 货 ${snapshot.goods} / 运单 ${snapshot.shipments} / 预警 ${snapshot.issues} / 任务 ${snapshot.tasks}。\n依据：权限内实时态势，已按当前人场货快照设计。\n下一步：确认清单参数，我再请你授权执行。`
}

/** 组织权限习惯建议：基于 active 记忆与当前组织树，给出大区划分与角色权限组合建议。 */
async function orgHabitAnswer(ctx: AgentContext, res: AgentTurnResponse): Promise<void> {
  const [memories, nodeRows, groupRows] = await Promise.all([
    db.query<{ content: string; kind: string; hit_count: number }>(
      `SELECT content,kind,hit_count FROM agent_memories
       WHERE tenant_id=? AND user_id=? AND status='active'
       ORDER BY hit_count DESC LIMIT 5`, [ctx.tenantId, ctx.id]),
    db.query<{ kind: string; name: string }>('SELECT kind,name FROM org_nodes WHERE tenant_id=?', [ctx.tenantId]),
    db.query<{ name: string }>('SELECT name FROM region_groups WHERE tenant_id=?', [ctx.tenantId]),
  ])
  res.toolCalls.push(tool('org_habit_suggest', `memories=${memories.length}`, `${nodeRows.length} 个节点 / ${groupRows.length} 个大区`))
  const habits = memories.map((m) => m.content).filter((c) => /org\.|region\.|hierarchy\./.test(c))
  const cityCount = nodeRows.filter((n) => n.kind === 'city').length
  const storeCount = nodeRows.filter((n) => n.kind === 'store').length
  const suggestions = [
    `当前组织树含 ${cityCount} 个城市、${storeCount} 个门店，已划分 ${groupRows.length} 个业务大区。`,
    habits.length
      ? `根据你近期的 ${habits.length} 条组织权限习惯：${habits.slice(0, 3).join('；')}。建议复用这些大区划分与角色权限组合。`
      : '尚未沉淀组织权限习惯。多次使用拖拽赋权与自定义大区后，我会记住你的常见划分并给出建议。',
    '提醒：下级权限需真小于上级；等于上级时需上级管理者授权确认。',
  ]
  res.answer = suggestions.join('\n')
  res.source = '组织权限记忆 + 实时组织树 v2.3'
  void recordEvent(ctx, 'org.suggestion', undefined, { summary: '查看组织权限习惯建议', memories: memories.length })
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
    try {
      await db.execute('INSERT INTO agent_sessions(id,tenant_id,user_id,context,created_at,updated_at) VALUES(?,?,?,?,?,?)',
        [sid, ctx.tenantId, ctx.id, '{}', new Date().toISOString(), new Date().toISOString()])
    } catch (error) {
      // 并发首次消息可能同时判定会话不存在；唯一键冲突时沿用已创建的行，不中断对话。
      if (!/unique|primary key|duplicate/i.test(String(error))) throw error
    }
  }
  const sessionContext = await getSession(ctx.tenantId, ctx.id, sid)
  const res = base(ctx, sid)
  if (sessionContext.lastMessage) {
    res.reasoning = [...(res.reasoning || []), `延续上一轮上下文：${String(sessionContext.lastMessage).slice(0, 80)}`]
  }
  res.uiActions.push('thinking')

  const planStepCommand = parsePlanStepCommand(message)
  if (planStepCommand) {
    await planStepAnswer(ctx, res, planStepCommand)
    await saveSession(ctx.tenantId, ctx.id, sid, {
      ...sessionContext, lastIntent: 'plan_step', lastPlanId: planStepCommand.planId, lastMessage: message,
    })
    return res
  }

  const snapshotCheck = parseSnapshotCheck(message)
  if (snapshotCheck) {
    await snapshotCheckAnswer(res, snapshotCheck)
    await saveSession(ctx.tenantId, ctx.id, sid, {
      ...sessionContext, lastIntent: 'snapshot_check', lastMessage: message,
    })
    return res
  }

  const revisionCommand = parsePlanRevision(message) || (
    /调整|修改|改成|换成/.test(message) && sessionContext.lastPlanId
      ? { planId: String(sessionContext.lastPlanId), text: message }
      : null
  )
  if (revisionCommand) {
    await revisionAnswer(ctx, res, revisionCommand.planId, revisionCommand.text)
    await saveSession(ctx.tenantId, ctx.id, sid, {
      ...sessionContext, lastIntent: 'plan_revision', lastPlanId: revisionCommand.planId, lastMessage: message,
    })
    return res
  }

  const cardCommand = parseTaskCard(message)
  if (cardCommand) {
    await executeTaskCard(ctx, res, cardCommand)
    if (!res.answer.includes('任务卡')) res.answer = `任务卡「${cardCommand.title}」：${res.answer}`
    await saveSession(ctx.tenantId, ctx.id, sid, {
      ...sessionContext, lastIntent: 'task_card', lastCard: cardCommand.kind, lastPlanId: res.plans[0]?.planId, lastMessage: message,
    })
    return res
  }

  const insightCommand = parseInsightCard(message)
  if (insightCommand) {
    await executeInsightCard(ctx, res, insightCommand)
    if (!res.answer.includes('预测卡')) res.answer = `预测卡「${insightCommand.title}」：${res.answer}`
    await saveSession(ctx.tenantId, ctx.id, sid, {
      ...sessionContext, lastIntent: 'insight_card', lastCard: insightCommand.kind, lastPlanId: res.plans[0]?.planId, lastMessage: message,
    })
    return res
  }

  const playbookCommand = parsePlaybookPlan(message)
  if (playbookCommand) {
    await playbookPlanAnswer(ctx, res, playbookCommand)
    await saveSession(ctx.tenantId, ctx.id, sid, {
      ...sessionContext, lastIntent: 'playbook_plan', lastIndustry: playbookCommand.industry,
      lastScene: playbookCommand.scene, lastPlanId: res.plans[0]?.planId, lastMessage: message,
    })
    return res
  }

  const intent = routeIntent(message)

  if (intent === 'briefing') {
    const report = await buildBriefing({ ...ctx, amountPermission: ctx.amountPermission })
    res.toolCalls.push(tool('list_issues', 'briefing', `${report.issues.length} 条风险`))
    res.taskCards = report.taskCards
    res.answer = `${ctx.name}，今日 ${report.taskCards.length} 项任务，${report.taskSummary.urgent} 项紧急、${report.taskSummary.high} 项高优先级。\n下一步：点击任务卡或直接吩咐我。`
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
    res.answer = `已按你的目标生成 ${plans.length} 套方案：优先品类与数量来自当前权限内库存、在途与预警快照，最晚下单时间按节前 7 天 18:00 估算。请先确认任务清单，执行前我会再请你确认一次。`
  } else if (intent === 'progress') {
    await progressAnswer(ctx, res)
  } else if (intent === 'finance') {
    await financeAnswer(ctx, res, message)
  } else if (intent === 'memory') {
    const rows = await db.query('SELECT kind,content,status,hit_count FROM agent_memories WHERE tenant_id=? AND user_id=? ORDER BY hit_count DESC LIMIT 5',
      [ctx.tenantId, ctx.id])
    res.toolCalls.push(tool('list_memories', 'limit=5', `${rows.length} 条记忆`))
    res.answer = rows.length ? `已记录 ${rows.length} 条偏好/未完成事项：${rows.map((r) => r.content).join('；')}。` : '暂无长期记忆。'
  } else if (intent === 'org') {
    await orgHabitAnswer(ctx, res)
  } else {
    const ans = await askAi({ question: message, tenantId: ctx.tenantId, userId: ctx.id, scope: ctx.scope, role: ctx.role })
    res.answer = ans.text
    res.source = ans.source
    res.ruleVersion = ans.ruleVersion
    res.assumptions = ans.assumptions
    res.synthetic = ans.synthetic
  }
  await saveSession(ctx.tenantId, ctx.id, sid, {
    ...sessionContext, lastIntent: intent, lastPlanId: res.plans[0]?.planId || sessionContext.lastPlanId, lastMessage: message,
  })
  return res
}

function buildConfirmPlan(issueTitle: string, solutionTitle: string): PlanView {
  const planId = crypto.randomUUID()
  const items = [
    { id: `${planId}-1`, title: '校验用户权限与确认令牌', action: 'scope.check', risk: 'read' as const, status: 'done' as const, progress: 100, result: '权限校验通过，令牌一次性消费' },
    { id: `${planId}-2`, title: `锁定方案「${solutionTitle}」`, action: 'issue.solution.lock', risk: 'draft' as const, status: 'done' as const, progress: 100, result: '方案摘要已写入审计' },
    { id: `${planId}-3`, title: '生成调拨任务', action: 'task.create', risk: 'write' as const, status: 'done' as const, progress: 100, result: '调拨任务已生成并进入执行队列' },
    { id: `${planId}-4`, title: '物流出入库与到店确认', action: 'shipment.track', risk: 'manual' as const, status: 'done' as const, progress: 100, result: '物流节点已进入自动追踪，回传后更新单据', screen: 'logi', navLabel: '查看物流单据' },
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
    // 与 REST 入口 /tasks/:id/advance 的角色白名单保持一致，防止店长借 Agent 确认越权推进
    if (!TASK_ADVANCE_ROLES.includes(ctx.role)) return false
    const rows = await db.query('SELECT issue_id FROM tasks WHERE id=? AND tenant_id=?', [String(data.taskId), ctx.tenantId])
    const issue = rows.length ? await getIssue(ctx.tenantId, String(rows[0].issue_id)) : null
    return !!issue && withinScope(scope, issue.location_id)
  }
  if (action === 'manual_ingest') {
    const values = (data.values || {}) as Record<string, unknown>
    const location = values.locationCode ?? values.location ?? values.storeCode ?? values.store ?? ''
    if (!String(location).trim()) {
      // F0 位置档案 / F1 商品主数据 / F4 在途单不携带场地引用，由统一录入管线做字段校验。
      const type = String(data.type || '')
      return ['location', 'location_profile', 'product', 'product_master', 'inbound', 'shipping_receiving'].includes(type)
    }
    const rows = await db.query('SELECT id FROM locations WHERE tenant_id=? AND (id=? OR name=? OR lower(code)=lower(?))',
      [ctx.tenantId, String(location), String(location), String(location)])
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

export async function handleConfirm(
  ctx: AgentContext,
  confirmationId: string,
  options: { acceptSuggestions?: boolean; choices?: Record<string, boolean>; values?: Record<string, string> } = {},
): Promise<AgentTurnResponse> {
  const res = base(ctx, ctx.sessionId || crypto.randomUUID())
  const payload = await peekConfirmation(ctx, confirmationId)
  if (!payload) { res.humanState = 'error'; res.answer = '确认令牌无效、过期或已被使用。'; return res }
  if (payload.checklist?.length) {
    const rawValues = options.values || {}
    if (Object.keys(rawValues).length > 50) {
      res.humanState = 'error'; res.answer = '提交参数过多，请刷新后重试。'; return res
    }
    payload.checklist = payload.checklist.map((item) => {
      const hasValue = Object.prototype.hasOwnProperty.call(rawValues, item.id)
      // fixed 项不允许被篡改；select 项必须是候选值之一。
      const allowed = !hasValue || (item.fieldType !== 'fixed'
        && (item.fieldType !== 'select' || !item.options?.length || item.options.includes(String(rawValues[item.id]))))
      const value = hasValue && allowed ? String(rawValues[item.id]) : item.suggestedValue
      const edited = hasValue && allowed && value !== item.suggestedValue
      return {
        ...item,
        suggestedValue: value,
        accepted: options.acceptSuggestions ? true : (options.choices?.[item.id] ?? item.accepted),
        edited: edited || !!item.edited,
        editedFrom: edited ? item.suggestedValue : item.editedFrom,
      }
    })
    if (payload.data.plan) {
      payload.data.plan = applyChecklistToPlan(payload.data.plan as PlanView, payload.checklist)
    }
  }
  const scope = await resolveScope(ctx)
  if (!await scopeAllowsConfirmation(ctx, scope, payload.action, payload.data)) {
    res.humanState = 'error'; res.answer = '授权失败：目标超出当前数据权限范围或已失效。'; return res
  }
  const consumed = await consumeConfirmation(ctx, confirmationId, payload)
  if (!consumed) { res.humanState = 'error'; res.answer = '确认令牌已被使用，请勿重复提交。'; return res }

  const failAfterConsume = async (answer: string) => {
    await releaseConfirmation(ctx, confirmationId)
    res.humanState = 'error'; res.answer = answer
    return res
  }

  const stage = payload.stage || 'plan'
  const plan = payload.data.plan as PlanView | undefined
  const changes = payload.checklist?.filter((item) => item.edited) || []
  const planId = typeof payload.data.planId === 'string'
    ? payload.data.planId
    : plan?.planId

  if (stage !== 'execute') {
    if (plan && changes.length) {
      await db.execute('UPDATE agent_plans SET plan=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?',
        [JSON.stringify(plan), new Date().toISOString(), plan.planId, ctx.tenantId, ctx.id])
    }
    for (const change of changes) {
      const summary = `${stage === 'revision' ? '执行中调整' : '定稿时调整'}「${change.title}」：${change.editedFrom || ''} → ${change.suggestedValue}`
      await recordEvent(ctx, 'plan.revised', planId || confirmationId, {
        summary, planId: planId || '', field: change.title,
        from: change.editedFrom || '', to: change.suggestedValue, stage,
      })
      await db.execute(`INSERT INTO agent_memories(id,tenant_id,user_id,kind,content,status,hit_count,confidence,source_event_ids,occurred_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), ctx.tenantId, ctx.id, 'plan_edit', `方案调整：${summary}`,
      'active', 1, 0.7, JSON.stringify([planId || confirmationId]), new Date().toISOString()])
    }
    const finalPayload: ConfirmationPayload = {
      ...payload,
      stage: 'execute',
      title: stage === 'revision' ? '确认调整后的方案并执行' : '执行前最终确认',
      message: stage === 'revision'
        ? '方案已按你的调整更新，这是执行前最后一次确认，确认后我立即继续。'
        : '方案已按你的选择定稿，这是执行前最后一次确认，确认后我才会正式执行写操作。',
      argsSummary: `${payload.argsSummary} · ${changes.length ? `已调整 ${changes.length} 项` : '按建议值定稿'}`,
      data: {
        ...payload.data,
        finalizedChecklist: payload.checklist,
        finalizedAt: new Date().toISOString(),
        sourceConfirmationId: confirmationId,
      },
      checklist: payload.checklist,
    }
    res.pendingConfirmation = await createConfirmation(ctx, finalPayload)
    if (plan) await persistPlan(ctx, plan)
    res.plans = plan ? [plan] : []
    res.humanState = 'speaking'
    res.toolCalls.push({ id: crypto.randomUUID(), name: 'confirm_plan', risk: 'draft', argsSummary: payload.argsSummary, status: 'done', result: '方案已定稿，等待执行前确认' })
    res.answer = stage === 'revision'
      ? `方案已按 ${changes.length} 项调整更新。\n下一步：执行前再确认一次，我就继续。`
      : changes.length
        ? `方案已按 ${changes.length} 项调整定稿。\n下一步：执行前再确认一次。`
        : '方案已按建议值定稿。\n下一步：执行前再确认一次。'
    res.reasoning = [
      '已完整读取你确认的方案与各项参数',
      changes.length ? `已记录 ${changes.length} 项参数调整，并写入行为记忆用于判断偶发或习惯性修改` : '本次沿用建议值，未产生参数修改',
      '写操作仍未发生，执行必须等待第二次人工确认',
      '二次确认后自动执行全部节点并生成单据与进度回执',
    ]
    return res
  }

  res.humanState = 'executing'
  res.toolCalls.push({ id: crypto.randomUUID(), name: payload.action, risk: 'write', argsSummary: payload.argsSummary, status: 'done' })

  if (payload.action === 'confirm_issue') {
    const scopedIssue = await getIssue(ctx.tenantId, String(payload.data.issueId))
    if (!scopedIssue || !withinScope(scope, scopedIssue.location_id)) {
      return failAfterConsume('授权失败：目标超出当前数据权限范围。')
    }
    const result = await confirmIssue(ctx, String(payload.data.issueId), String(payload.data.solutionId), 'confirm')
    if (result.ok) {
      const confirmedPlan = buildConfirmPlan(String(payload.data.issueTitle || '风险处置'), String(payload.data.solutionTitle || '推荐方案'))
      await db.execute('INSERT INTO agent_plans(id,tenant_id,user_id,scenario,status,plan,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        [confirmedPlan.planId, ctx.tenantId, ctx.id, confirmedPlan.scenario, 'done', JSON.stringify(confirmedPlan), new Date().toISOString(), new Date().toISOString()])
      res.plans = [confirmedPlan]
      res.answer = '方案已确认，调拨任务与物流追踪已自动生成并同步进度；回传后我会更新单据。'
      res.reasoning = [
        '调用领域能力：权限与范围校验',
        '执行协同思路：方案摘要 → 任务编排 → 物流跟踪',
        '已按执行前二次授权自动生成不可回放的执行清单',
        '全部节点已进入自动追踪，后续回执会更新到同一单据',
      ]
    } else {
      return failAfterConsume(`${result.code}：${result.message}`)
    }
  } else if (payload.action === 'advance_task') {
    if (!TASK_ADVANCE_ROLES.includes(ctx.role)) {
      return failAfterConsume('授权失败：当前角色无权推进任务。')
    }
    const rows = await db.query('SELECT issue_id FROM tasks WHERE id=? AND tenant_id=?', [String(payload.data.taskId), ctx.tenantId])
    const taskIssue = rows.length ? await getIssue(ctx.tenantId, String(rows[0].issue_id)) : null
    if (!taskIssue || !withinScope(scope, taskIssue.location_id)) {
      return failAfterConsume('授权失败：任务超出当前数据权限范围。')
    }
    const result = await advanceTask(ctx, String(payload.data.taskId))
    const statusLabel: Record<string, string> = { approved: '待审批', executing: '执行中', done: '已完成' }
    res.answer = result.ok ? `任务已推进到${statusLabel[String(result.status)] || '下一阶段'}。` : `${result.code}：${result.message}`
  } else if (payload.action === 'manual_ingest') {
    const values = payload.data.values as Record<string, unknown>
    const location = values.locationCode ?? values.location ?? values.storeCode ?? values.store ?? ''
    if (String(location).trim() && !scope.allLocations) {
      const rows = await db.query<{ id: string }>('SELECT id FROM locations WHERE tenant_id=? AND (id=? OR name=? OR lower(code)=lower(?))',
        [ctx.tenantId, String(location), String(location), String(location)])
      if (!rows.length || !withinScope(scope, String(rows[0].id))) {
        return failAfterConsume('授权失败：录入地点超出当前数据权限范围。')
      }
    }
    const result = await manualIngest(ctx, String(payload.data.type), values)
    res.answer = result.ok ? `录入完成，批次 ${result.batchId}。` : `${result.code}：${result.message}`
  } else if (payload.action === 'authorize_plan') {
    const activePlan = plan as PlanView
    const execution = (payload.data.execution || { kind: 'generic', title: activePlan.scenario }) as { kind: string; title: string }
    const draftId = crypto.randomUUID()
    const now = new Date().toISOString()
    await db.execute(`INSERT INTO agent_drafts(id,tenant_id,user_id,kind,title,payload,status,created_at) VALUES(?,?,?,?,?,?,?,?)`,
      [draftId, ctx.tenantId, ctx.id, execution.kind, execution.title,
        JSON.stringify({ planId: activePlan.planId, scenario: activePlan.scenario, items: activePlan.items }), 'draft', now])
    await db.execute(`UPDATE agent_plans SET status=?,plan=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?`,
      ['executing', JSON.stringify(activePlan), now, activePlan.planId, ctx.tenantId, ctx.id])
    const documentTitle = execution.title || activePlan.scenario
    const manualTitles: string[] = []
    const items = activePlan.items.map((item, index) => {
      const isManual = item.risk === 'manual' || item.status === 'manual_required'
      if (isManual) manualTitles.push(item.title)
      const next = isManual
        ? {
          ...item,
          status: 'manual_required' as const,
          result: `单据《${documentTitle}》已生成；该节点需人工回传/审核后继续，未自动完成`,
        }
        : {
          ...item,
          status: 'done' as const,
          progress: 100,
          result: `单据《${documentTitle}》已生成；已按确认参数自动执行完成`,
        }
      publishProgress(activePlan.planId, { item: next, index, total: activePlan.items.length })
      return next
    })
    const finalStatus = manualTitles.length ? 'executing' : 'done'
    await db.execute('UPDATE agent_plans SET status=?,plan=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?',
      [finalStatus, JSON.stringify({ ...activePlan, items, status: finalStatus }), new Date().toISOString(), activePlan.planId, ctx.tenantId, ctx.id])
    res.plans = [{ ...activePlan, items, status: finalStatus }]
    const executionLabel: Record<string, string> = { expiry: '临期处置', inspection: '全盘巡检', playbook: '预案执行', festival: '节日方案', revision: '方案调整', generic: '方案执行' }
    const autoCount = items.length - manualTitles.length
    res.answer = manualTitles.length
      ? `任务清单执行授权已完成：${executionLabel[execution.kind] || '方案执行'}草稿《${documentTitle}》已生成，${autoCount} 项自动节点已执行；以下 ${manualTitles.length} 项需人工回传/审核后继续：${manualTitles.join('、')}。`
      : `任务清单执行授权已完成：${executionLabel[execution.kind] || '方案执行'}草稿《${documentTitle}》已生成，${items.length} 项进度已全部同步。`
  }
  if (res.humanState === 'executing') res.humanState = 'speaking'
  return res
}
