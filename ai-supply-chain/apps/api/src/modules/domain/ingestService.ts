import type { AuthUser } from '../../middleware/auth'
import { ingestManual } from '../ingest/pipeline'
import { normalizeFormType } from '../ingest/schemas'

/**
 * Agent 人工录入入口：与表单 / Excel 共用同一条「映射 → 校验 → 标准对象」管线，
 * 不再直接写 snapshots 原始字符串。
 */
export async function manualIngest(user: AuthUser, type: string, values: Record<string, unknown>) {
  if (!normalizeFormType(type)) return { ok: false as const, code: 400, message: '未知的录入类型' }
  const result = await ingestManual(user, type, values)
  if (!result.ok || !result.batch) return { ok: false as const, code: 400, message: result.message || '录入失败' }
  if (result.batch.status === 'rejected') {
    const detail = result.batch.errors.map((e) => `${e.field}：${e.reason}`).join('；')
    return { ok: false as const, code: 400, message: `录入未通过校验（整批未入库）：${detail || '校验失败'}` }
  }
  return { ok: true as const, batchId: result.batch.batchId, accepted: result.batch.accepted, errors: [] as string[] }
}
