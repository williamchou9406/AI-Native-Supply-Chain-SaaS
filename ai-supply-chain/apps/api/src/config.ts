import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../../.env') })

const isProduction = process.env.NODE_ENV === 'production'
const jwtSecret = process.env.JWT_SECRET || (isProduction ? '' : 'dev-secret-change-in-production')
if (!jwtSecret || jwtSecret.length < 24) {
  throw new Error('JWT_SECRET 缺失或过短：生产环境必须配置至少 24 字符的随机密钥')
}

/** 读取正整数环境变量，非法值启动时直接失败，避免 NaN 穿透到端口/限流/超时导致静默失效。 */
function readPositiveInt(name: string, fallback: number, min = 1): number {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${name} 必须是不小于 ${min} 的整数，当前值：${raw}`)
  }
  return value
}

export const config = {
  isProduction,
  trustProxy: (process.env.TRUST_PROXY || 'false') === 'true',
  dbDriver: (process.env.DB_DRIVER || 'sqlite') as 'sqlite' | 'postgres',
  databaseUrl: process.env.DATABASE_URL || 'file:./dev.db',
  jwtSecret,
  aiMode: (process.env.AI_MODE || 'mock') as 'mock' | 'real',
  aiEndpoint: process.env.AI_ENDPOINT || '',
  aiApiKey: process.env.AI_API_KEY || '',
  apiPort: readPositiveInt('API_PORT', 3001),
  rateLimit: {
    globalMax: readPositiveInt('RATE_LIMIT_GLOBAL_MAX', 300),
    loginMax: readPositiveInt('RATE_LIMIT_LOGIN_MAX', 10),
    registerMax: readPositiveInt('RATE_LIMIT_REGISTER_MAX', 5),
    agentMax: readPositiveInt('RATE_LIMIT_AGENT_MAX', 60),
    aiMax: readPositiveInt('RATE_LIMIT_AI_MAX', 30),
  },
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  registrationInviteCode: process.env.REGISTRATION_INVITE_CODE || '',
  agentEnabled: (process.env.AGENT_ENABLED || 'true') !== 'false',
  defaultCity: process.env.DEFAULT_CITY || '杭州',
  agentTimezone: process.env.AGENT_TIMEZONE || 'Asia/Shanghai',
  agentConfirmationTtlMinutes: readPositiveInt('AGENT_CONFIRMATION_TTL', 1440),
  agentMaxTools: readPositiveInt('AGENT_MAX_TOOLS', 3),
  agentMemoryCron: process.env.AGENT_MEMORY_CRON || '0 1 * * *',
  agentScanCron: process.env.AGENT_SCAN_CRON || '30 1 * * *',
  behaviorReviewCron: process.env.BEHAVIOR_REVIEW_CRON || '0 0 * * *',
  /** 数据底座：每分钟增量同步 + 每日 01:00 全量同步/复核。 */
  syncIncrementalCron: process.env.SYNC_INCREMENTAL_CRON || '* * * * *',
  fullRecheckCron: process.env.FULL_RECHECK_CRON || '0 1 * * *',
  auditRetentionCron: process.env.AUDIT_RETENTION_CRON || '0 2 * * *',
  auditRetentionDays: readPositiveInt('AUDIT_RETENTION_DAYS', 90),
  schedulerEnabled: (process.env.SCHEDULER_ENABLED || 'true') !== 'false',
  jobLockTtlMinutes: readPositiveInt('JOB_LOCK_TTL_MINUTES', 30),
  aiTimeoutMs: readPositiveInt('AI_TIMEOUT_MS', 8000),
}
