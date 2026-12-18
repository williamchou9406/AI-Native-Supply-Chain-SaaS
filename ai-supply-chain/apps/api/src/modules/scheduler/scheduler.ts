import { config } from '../../config'
import { db } from '../../db'
import { extractMemories } from '../memory/memoryExtractionService'
import { promoteMemories } from '../memory/memoryPromotionService'
import { analyzeBehaviorPatterns } from '../memory/behaviorAnalysisService'
import { buildFullScan, saveReport } from '../analytics/reportService'
import { runFullSyncAndRecheckAll, runIncrementalSyncAll } from '../connectors/syncService'
import { cleanupAuditRecords } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'

interface Job { name: string; cron: string; run: () => Promise<number> }

const jobs: Job[] = [
  { name: 'memory', cron: config.agentMemoryCron, run: async () => (await extractMemories()) + (await promoteMemories()) + (await analyzeBehaviorPatterns(7)) },
  { name: 'behaviorReview', cron: config.behaviorReviewCron, run: () => analyzeBehaviorPatterns(1) },
  { name: 'fullScan', cron: config.agentScanCron, run: async () => {
    const tenant = await db.query('SELECT id FROM tenants LIMIT 1')
    const user = await db.query('SELECT id,tenant_id,name,role,scope,amount_permission FROM users WHERE role=? LIMIT 1', ['系统管理员'])
    if (!tenant.length || !user.length) return 0
    const actor: AuthUser = {
      id: String(user[0].id), tenantId: String(user[0].tenant_id), name: String(user[0].name),
      role: String(user[0].role), scope: String(user[0].scope), amountPermission: Number(user[0].amount_permission) === 1,
    }
    const report = await buildFullScan(actor)
    await saveReport(actor, 'fullScan', report as unknown as Record<string, unknown>)
    return 1
  } },
  // P1-C 数据底座：每分钟增量同步（游标 + 事件 ID 幂等）与每日 01:00 全量同步/复核（差异入人工确认队列）
  { name: 'syncIncremental', cron: config.syncIncrementalCron, run: async () => runIncrementalSyncAll() },
  { name: 'fullRecheck', cron: config.fullRecheckCron, run: async () => runFullSyncAndRecheckAll() },
  // 审计留存 90 天：每日清理过期审计记录
  { name: 'auditRetention', cron: config.auditRetentionCron, run: async () => {
    await cleanupAuditRecords(config.auditRetentionDays)
    return 1
  } },
]

function fieldMatches(expression: string, value: number) {
  return expression.split(',').some((part) => {
    const [range, stepText] = part.split('/')
    const step = stepText ? Number(stepText) : 1
    if (!Number.isFinite(step) || step <= 0) return false
    if (range === '*') return value % step === 0
    const [startText, endText] = range.split('-')
    const start = Number(startText)
    const end = endText === undefined ? start : Number(endText)
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false
    return value >= start && value <= end && (value - start) % step === 0
  })
}

export function matches(cron: string, date: Date) {
  const fields = cron.trim().split(/\s+/)
  if (fields.length < 5) return false
  const domRestricted = fields[2] !== '*'
  const dowRestricted = fields[4] !== '*'
  const domMatches = fieldMatches(fields[2], date.getDate())
  const dowMatches = fieldMatches(fields[4], date.getDay())
  const dayMatches = domRestricted && dowRestricted ? (domMatches || dowMatches) : (domMatches && dowMatches)
  return fieldMatches(fields[0], date.getMinutes())
    && fieldMatches(fields[1], date.getHours())
    && dayMatches
    && fieldMatches(fields[3], date.getMonth() + 1)
}

const lastRun = new Map<string, string>()

export async function acquireLock(jobName: string, owner: string) {
  const now = Date.now()
  await db.execute(
    `INSERT INTO job_locks(job_name,owner,expires_at) VALUES(?,?,?)
     ON CONFLICT(job_name) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at
     WHERE job_locks.expires_at <= ?`,
    [jobName, owner, new Date(now + config.jobLockTtlMinutes * 60_000).toISOString(), new Date(now).toISOString()],
  )
  const rows = await db.query<{ owner: string }>('SELECT owner FROM job_locks WHERE job_name=?', [jobName])
  return rows[0]?.owner === owner
}

export async function releaseLock(jobName: string, owner: string) {
  await db.execute('DELETE FROM job_locks WHERE job_name=? AND owner=?', [jobName, owner])
}

async function runJob(job: Job) {
  const owner = crypto.randomUUID()
  if (!await acquireLock(job.name, owner)) return 0
  const startedAt = new Date().toISOString()
  const runId = crypto.randomUUID()
  try {
    await db.execute('INSERT INTO scheduled_job_runs(id,job_name,status,processed,started_at) VALUES(?,?,?,?,?)',
      [runId, job.name, 'running', 0, startedAt])
    const processed = await job.run()
    await db.execute('UPDATE scheduled_job_runs SET status=?,processed=?,finished_at=? WHERE id=?', ['done', processed, new Date().toISOString(), runId])
    return processed
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`任务 ${job.name} 执行失败`, message)
    await db.execute('UPDATE scheduled_job_runs SET status=?,error=?,finished_at=? WHERE id=?', ['failed', message, new Date().toISOString(), runId])
    return 0
  } finally {
    try {
      await releaseLock(job.name, owner)
    } catch (error) {
      console.error(`任务 ${job.name} 释放锁失败`, error)
    }
  }
}

export function startScheduler() {
  if (!config.schedulerEnabled) return
  setInterval(() => {
    const now = new Date()
    const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`
    for (const job of jobs) {
      if (matches(job.cron, now) && lastRun.get(job.name) !== key) {
        lastRun.set(job.name, key)
        void runJob(job).catch((error) => console.error(`任务 ${job.name} 调度异常`, error))
      }
    }
  }, 30000)
}

export async function triggerJob(name: string) {
  const job = jobs.find((j) => j.name === name)
  if (!job) return null
  return runJob(job)
}

export async function listJobRuns() {
  return db.query('SELECT * FROM scheduled_job_runs ORDER BY started_at DESC LIMIT 20')
}
