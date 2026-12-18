import { db } from '../../db'
import { getFinanceSummary } from './financeAnalytics'
import { humanFieldGoods } from './humanFieldGoods'
import { listIssues, listSolutions } from '../domain/issueService'
import { listTasks } from '../domain/taskService'
import { scoreSolutions } from '../agent/solutionScorer'
import { resolveScope, type ScopeInfo } from '../auth/scopeService'
import { buildInsights } from './insightService'
import type { AuthUser } from '../../middleware/auth'

export interface BriefingTaskCard {
  id: string
  kind: 'issue' | 'task' | 'expiry' | 'finance' | 'memory' | 'inspection'
  priority: 'urgent' | 'high' | 'mid' | 'low'
  priorityLabel: string
  title: string
  summary: string
  suggestion: string
  impact?: string
  locationId?: string
  locationName?: string
  source: string
  prompt: string
  status: 'pending'
}

const PRIORITY = {
  urgent: { priority: 'urgent' as const, priorityLabel: 'P0 紧急' },
  high: { priority: 'high' as const, priorityLabel: 'P1 高' },
  mid: { priority: 'mid' as const, priorityLabel: 'P2 关注' },
  low: { priority: 'low' as const, priorityLabel: 'P3 常规' },
}
const PRIORITY_ORDER = { urgent: 0, high: 1, mid: 2, low: 3 }

export async function buildTaskCards(issues: Awaited<ReturnType<typeof listIssues>>, tasks: Record<string, unknown>[], finance: Awaited<ReturnType<typeof getFinanceSummary>> | null, hfg: Awaited<ReturnType<typeof humanFieldGoods>>, memories: Record<string, unknown>[], scope: ScopeInfo): Promise<BriefingTaskCard[]> {
  const cards: BriefingTaskCard[] = []
  const locationNameOf = (locationId: string) => scope.locationNames[scope.locationIds.indexOf(locationId)] || '当前权限范围'
  const scopedLocation = { locationId: scope.locationIds[0] || '', locationName: scope.locationNames[0] || '当前权限范围' }

  for (const issue of issues) {
    const scored = scoreSolutions(await listSolutions(issue.id, 3), Number(issue.confidence))
    const best = scored[0]
    const level = PRIORITY[String(issue.level) in PRIORITY ? String(issue.level) as keyof typeof PRIORITY : 'mid']
    cards.push({
      id: `issue:${issue.id}`,
      kind: 'issue',
      ...level,
      title: issue.title,
      summary: issue.description || issue.root_cause || '主动巡检发现的风险，建议尽快处置',
      suggestion: best ? `方案「${best.title}」· 建议值 ${best.score} · ${best.eta}` : '先分析风险，再确定处置方案',
      impact: `置信度 ${Math.round(Number(issue.confidence || 0) * 100)}% · ${locationNameOf(String(issue.location_id))}`,
      locationId: String(issue.location_id),
      locationName: locationNameOf(String(issue.location_id)),
      source: '风险巡检',
      prompt: `[task-card:issue:${issue.id}] ${issue.title}`,
      status: 'pending',
    })
  }

  for (const task of tasks.filter((t) => t.status !== 'done').slice(0, 4)) {
    const current = String(task.status || 'pending')
    const next = ({ pending: 'approved', approved: 'executing', executing: 'done' } as Record<string, string>)[current] || 'executing'
    const statusLabel: Record<string, string> = { pending: '待处理', approved: '待审批', executing: '执行中', done: '已完成' }
    cards.push({
      id: `task:${String(task.id)}`,
      kind: 'task',
      ...(current === 'executing' ? PRIORITY.high : PRIORITY.mid),
      title: String(task.title || '调拨任务'),
      summary: `任务当前状态为${statusLabel[current] || '待处理'}，需要继续推进到${statusLabel[next] || '执行中'}。`,
      suggestion: `推进至${statusLabel[next] || '执行中'}，复核回单与到店确认`,
      impact: `负责人 ${String(task.approver_name || '未指派')}`,
      ...(() => {
        const related = issues.find((i) => i.id === task.issue_id)
        const locationId = String(related?.location_id || scopedLocation.locationId)
        return { locationId, locationName: locationNameOf(locationId) }
      })(),
      source: '任务台账',
      prompt: `[task-card:task:${String(task.id)}] 推进任务 ${String(task.id).slice(0, 8)}`,
      status: 'pending',
    })
  }

  if (finance?.current?.amount !== undefined) {
    cards.push({
      id: 'finance:day',
      kind: 'finance',
      ...PRIORITY.low,
      title: '当日经营数据复核',
      summary: `当日销售 ￥${finance.current.amount}，需确认金额与渠道口径是否一致。`,
      suggestion: `环比 ${((finance.mom || 0) * 100).toFixed(1)}%，按建议值复核异常波动`,
      impact: '金额权限已校验',
      ...scopedLocation,
      source: '财务分析',
      prompt: '[task-card:finance:day] 复核当日经营数据',
      status: 'pending',
    })
  }

  if (memories.length) {
    const memory = memories[0]
    cards.push({
      id: `memory:${String(memory.kind || 'preference')}`,
      kind: 'memory',
      ...PRIORITY.low,
      title: '长期记忆核对',
      summary: String(memory.content || '存在未核对的长期偏好'),
      suggestion: '按记忆中的偏好调整今日任务排序',
      impact: `记录类型 ${String(memory.kind || 'preference') === 'preference' ? '偏好' : '事项'}`,
      ...scopedLocation,
      source: '长期记忆',
      prompt: '[task-card:memory] 核对长期记忆并调整今日排序',
      status: 'pending',
    })
  }

  cards.push({
    id: 'inspection:human-field-goods',
    kind: 'inspection',
    ...PRIORITY.low,
    title: '人场货全盘巡检',
    summary: `已扫描 ${hfg.fields.length} 个场所、${hfg.goods.length} 条库存快照，发现 ${hfg.changes.length} 条变化。`,
    suggestion: '按人场货维度复核变化，锁定需人工介入的节点',
    impact: '只读分析，不触发写操作',
    ...scopedLocation,
    source: '全盘巡检',
    prompt: '[task-card:inspection] 执行人场货全盘巡检',
    status: 'pending',
  })

  return cards.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority])
}

export async function buildBriefing(user: AuthUser) {
  const scope = await resolveScope(user)
  const [issues, allTasks, finance, hfg, insights] = await Promise.all([
    listIssues(user.tenantId, 10, scope.locationIds), listTasks(user.tenantId, 20),
    user.amountPermission ? getFinanceSummary(user.tenantId, 'day', scope.locationIds, scope.categories) : Promise.resolve(null),
    humanFieldGoods(user.tenantId, scope.locationIds),
    buildInsights(user, 10),
  ])
  const allowedIssueIds = new Set(issues.map((i) => i.id))
  const tasks = allTasks.filter((t) => allowedIssueIds.has(String(t.issue_id))).slice(0, 8)
  const memories = await db.query('SELECT kind,content,status FROM agent_memories WHERE tenant_id=? AND user_id=? AND status=? ORDER BY hit_count DESC LIMIT 5',
    [user.tenantId, user.id, 'active'])
  const unfinished = tasks.filter((t) => t.status !== 'done')
  const taskCards = await buildTaskCards(issues, tasks, finance, hfg, memories, scope)
  return {
    title: `${user.name} 的今日晨报`,
    issues, tasks, finance, hfg, memories,
    unfinished, taskCards, insights,
    permission: {
      scope: user.scope,
      allLocations: scope.allLocations,
      allowedLocations: scope.locationNames,
      allowedLocationIds: scope.locationIds,
      amountPermission: !!user.amountPermission,
    },
    taskSummary: {
      total: taskCards.length,
      urgent: taskCards.filter((c) => c.priority === 'urgent').length,
      high: taskCards.filter((c) => c.priority === 'high').length,
    },
    synthetic: true,
  }
}

export async function buildFullScan(user: AuthUser) {
  const scope = await resolveScope(user)
  return {
    title: '1:30 全盘分析报告',
    hfg: await humanFieldGoods(user.tenantId, scope.locationIds),
    finance: user.amountPermission ? await getFinanceSummary(user.tenantId, 'month', scope.locationIds, scope.categories) : null,
    isolated: '需人工确认的写操作已隔离，不自动执行',
    synthetic: true,
  }
}

export async function saveReport(user: AuthUser, kind: string, payload: Record<string, unknown>) {
  const id = crypto.randomUUID()
  await db.execute(`INSERT INTO agent_reports(id,tenant_id,user_id,kind,title,payload,created_at) VALUES(?,?,?,?,?,?,?)`,
    [id, user.tenantId, user.id, kind, String(payload.title || kind), JSON.stringify(payload), new Date().toISOString()])
  return id
}
