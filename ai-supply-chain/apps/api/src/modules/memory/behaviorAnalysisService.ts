import { db } from '../../db'

interface BehaviorRow {
  tenant_id: string
  user_id: string
  event_type: string
  target_id?: string
  payload: string
  occurred_at: string
}

interface Stats {
  messages: number
  homeMessages: number
  digitalMessages: number
  responses: number
  plans: number
  confirmStarts: number
  executed: number
  dismissed: number
  reminders: number
  immediate: number
  minutes: number
  later: number
  offHours: number
  suggestionAuth: number
  planRevisions: number
  planConfirms: number
  revisionPlans: string[]
  revisionFields: string[]
}

function parsePayload(raw: unknown): Record<string, unknown> {
  try { return JSON.parse(String(raw || '{}')) as Record<string, unknown> } catch { return {} }
}

function emptyStats(): Stats {
  return {
    messages: 0, homeMessages: 0, digitalMessages: 0, responses: 0, plans: 0,
    confirmStarts: 0, executed: 0, dismissed: 0, reminders: 0,
    immediate: 0, minutes: 0, later: 0, offHours: 0, suggestionAuth: 0,
    planRevisions: 0, planConfirms: 0, revisionPlans: [], revisionFields: [],
  }
}

function collectStats(rows: BehaviorRow[]): Stats {
  const stats = emptyStats()
  for (const row of rows) {
    if (row.event_type === 'page_view') continue
    const payload = parsePayload(row.payload)
    const hour = new Date(row.occurred_at).getHours()
    if (hour < 7 || hour >= 22) stats.offHours += 1
    if (row.event_type === 'agent.message') {
      stats.messages += 1
      if (payload.source === 'digital_human') stats.digitalMessages += 1
      else stats.homeMessages += 1
    } else if (row.event_type === 'agent.response') {
      stats.responses += 1
      stats.plans += Number(payload.planCount || 0)
    } else if (row.event_type === 'agent.confirm.started') {
      stats.confirmStarts += 1
      if (payload.acceptSuggestions) stats.suggestionAuth += 1
    } else if (row.event_type === 'confirmation.executed') {
      stats.executed += 1
      const bucket = String(payload.latencyBucket || 'later')
      if (bucket === 'immediate') stats.immediate += 1
      else if (bucket === 'minutes') stats.minutes += 1
      else stats.later += 1
    } else if (row.event_type === 'confirmation.dismissed') {
      stats.dismissed += 1
    } else if (row.event_type === 'confirmation.reminder_shown') {
      stats.reminders += 1
    } else if (row.event_type === 'plan.revised') {
      stats.planRevisions += 1
      const planId = String(payload.planId || row.target_id || '')
      if (planId && !stats.revisionPlans.includes(planId)) stats.revisionPlans.push(planId)
      const field = String(payload.field || '')
      if (field && !stats.revisionFields.includes(field)) stats.revisionFields.push(field)
    } else if (row.event_type === 'agent.confirm.result' && payload.stage === 'execute') {
      stats.planConfirms += 1
    }
  }
  return stats
}

function buildProfile(stats: Stats) {
  const total = Math.max(stats.executed + stats.dismissed, 1)
  const habitualEdits = stats.revisionPlans.length >= 2
    || (stats.planConfirms >= 2 && stats.planRevisions / stats.planConfirms >= 0.5)
  if (habitualEdits) {
    return {
      label: '习惯调整型',
      advice: `定稿前主动复核历史高频字段（${stats.revisionFields.slice(0, 4).join('、') || '人场货参数'}），先问清业务变化或考虑盲区再给建议值。`,
    }
  }
  if (stats.planRevisions === 1) {
    return { label: '偶发调整型', advice: '记录本次调整原因，按一次性变更观察，不据此改变默认建议值。' }
  }
  if (stats.dismissed > stats.executed && stats.reminders >= 2) {
    return { label: '需要先解释价值再提醒', advice: '提醒时补充收益与风险说明，减少直接关闭。' }
  }
  if (stats.later >= Math.max(3, stats.executed * 0.5) && stats.reminders >= 3) {
    return { label: '频繁晚执行型', advice: '保留持续提醒，但拉长间隔并在高峰期前提前提醒。' }
  }
  if (stats.immediate >= Math.max(1, stats.executed * 0.6)) {
    return { label: '即时响应型', advice: '方案确认后尽快执行，减少不必要提醒。' }
  }
  if (stats.minutes >= Math.max(1, stats.executed * 0.5)) {
    return { label: '短时处理型', advice: '在提醒后 5–10 分钟再做一次轻提醒。' }
  }
  if (stats.later / total >= 0.4) {
    return { label: '延迟决策型', advice: '提前给出决策依据与影响，允许稍后处理但保留追踪。' }
  }
  return { label: '稳定均衡型', advice: '维持当前提醒节奏。' }
}

function detectAnomalies(current: Stats, previous: Stats) {
  const findings: { kind: string; detail: string; confidence: number }[] = []
  if (current.dismissed >= 2 && current.dismissed > current.executed) {
    findings.push({ kind: 'confirmation_avoidance', detail: `关闭 ${current.dismissed} 次高于授权 ${current.executed} 次`, confidence: 0.82 })
  }
  if (current.later >= 3 || (current.executed >= 3 && current.later / current.executed >= 0.6)) {
    findings.push({ kind: 'late_decision_cluster', detail: `较久后执行 ${current.later} 次，占比偏高`, confidence: 0.76 })
  }
  if (current.confirmStarts >= 3 && current.executed === 0) {
    findings.push({ kind: 'low_confirmation_rate', detail: '多次发起授权但未完成', confidence: 0.86 })
  }
  const currentSource = current.digitalMessages >= current.homeMessages ? '数字人' : '首页'
  const previousSource = previous.digitalMessages >= previous.homeMessages ? '数字人' : '首页'
  if (current.messages >= 3 && previous.messages >= 3 && currentSource !== previousSource) {
    findings.push({ kind: 'entry_preference_shift', detail: `入口习惯从「${previousSource}」变为「${currentSource}」`, confidence: 0.7 })
  }
  if (current.messages > Math.max(8, previous.messages * 2)) {
    findings.push({ kind: 'interaction_spike', detail: `交互量 ${current.messages} 次，较前一周显著增加`, confidence: 0.72 })
  }
  if (current.offHours >= 3) {
    findings.push({ kind: 'off_hours_activity', detail: `非工作时段交互 ${current.offHours} 次`, confidence: 0.68 })
  }
  if (current.planRevisions >= 3 || (current.planConfirms >= 2 && current.planRevisions / current.planConfirms >= 0.8)) {
    findings.push({
      kind: 'plan_revision_cluster',
      detail: `方案调整 ${current.planRevisions} 次，涉及 ${current.revisionPlans.length} 套方案；高频字段：${current.revisionFields.slice(0, 4).join('、') || '未归类'}`,
      confidence: 0.74,
    })
  }
  return findings
}

async function upsertAnomaly(tenantId: string, userId: string, finding: { kind: string; detail: string; confidence: number }) {
  const now = new Date().toISOString()
  const existing = await db.query<{ id: string; occurrences: number }>(
    'SELECT id,occurrences FROM agent_behavior_anomalies WHERE tenant_id=? AND user_id=? AND kind=? AND status=?',
    [tenantId, userId, finding.kind, 'observing'],
  )
  if (existing.length) {
    await db.execute('UPDATE agent_behavior_anomalies SET detail=?,occurrences=?,confidence=?,last_seen=? WHERE id=?',
      [finding.detail, Number(existing[0].occurrences) + 1, finding.confidence, now, existing[0].id])
  } else {
    await db.execute(`INSERT INTO agent_behavior_anomalies(id,tenant_id,user_id,kind,detail,status,occurrences,confidence,first_seen,last_seen)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), tenantId, userId, finding.kind, finding.detail, 'observing', 1, finding.confidence, now, now])
  }
}

/** 从所有交互事件归纳用户习惯，识别异常并写入长期记忆；days=1 时作为每日复盘。 */
export async function analyzeBehaviorPatterns(days = 7): Promise<number> {
  const since = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString()
  const previousSince = new Date(Date.now() - days * 2 * 24 * 3600 * 1000).toISOString()
  const rows = await db.query<BehaviorRow>(
    'SELECT tenant_id,user_id,event_type,target_id,payload,occurred_at FROM agent_events WHERE occurred_at>=? LIMIT 2000', [since],
  )
  const previousRows = await db.query<BehaviorRow>(
    'SELECT tenant_id,user_id,event_type,target_id,payload,occurred_at FROM agent_events WHERE occurred_at>=? AND occurred_at<? LIMIT 2000',
    [previousSince, since],
  )
  const groupByUser = (list: BehaviorRow[]) => {
    const groups = new Map<string, BehaviorRow[]>()
    for (const row of list) {
      const key = `${row.tenant_id}|${row.user_id}`
      groups.set(key, [...(groups.get(key) || []), row])
    }
    return groups
  }
  const groups = groupByUser(rows)
  const previous = groupByUser(previousRows)

  const now = new Date().toISOString()
  let processed = 0
  for (const [key, events] of groups) {
    const [tenantId, userId] = key.split('|')
    const stats = collectStats(events)
    const baseline = collectStats(previous.get(key) || [])
    if (!events.some((event) => event.event_type !== 'page_view')) continue

    const profile = buildProfile(stats)
    const prefix = days === 1 ? `每日复盘 ${new Date().toISOString().slice(0, 10)}` : '行为画像'
    const content = `${prefix}：${profile.label}；对话 ${stats.messages} 次（首页 ${stats.homeMessages}、数字人 ${stats.digitalMessages}），方案 ${stats.plans} 套，授权 ${stats.executed} 次（立即 ${stats.immediate}、数分钟 ${stats.minutes}、较久 ${stats.later}），关闭 ${stats.dismissed} 次，提醒 ${stats.reminders} 次，按建议值授权 ${stats.suggestionAuth} 次，方案调整 ${stats.planRevisions} 次（涉及 ${stats.revisionPlans.length} 套；字段：${stats.revisionFields.slice(0, 5).join('、') || '无'}）。建议：${profile.advice}`
    const existing = await db.query<{ id: string; hit_count: number }>(
      'SELECT id,hit_count FROM agent_memories WHERE tenant_id=? AND user_id=? AND kind=? AND content LIKE ?',
      [tenantId, userId, 'insight', `${prefix}%`],
    )
    if (existing.length) {
      await db.execute('UPDATE agent_memories SET content=?,hit_count=?,confidence=?,occurred_at=?,status=? WHERE id=?',
        [content, Number(existing[0].hit_count) + 1, 0.88, now, 'active', existing[0].id])
    } else {
      await db.execute(`INSERT INTO agent_memories(id,tenant_id,user_id,kind,content,status,hit_count,confidence,source_event_ids,occurred_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), tenantId, userId, 'insight', content, 'active', 1, 0.88, '[]', now])
    }

    for (const finding of detectAnomalies(stats, baseline)) await upsertAnomaly(tenantId, userId, finding)
    processed += 1
  }
  return processed
}
