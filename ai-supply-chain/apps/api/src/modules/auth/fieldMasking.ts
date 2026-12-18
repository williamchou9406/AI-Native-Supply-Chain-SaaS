import { SENSITIVE_FIELDS } from '../permission/permissionTypes'

export const SENSITIVE_FIELD_KEYS: string[] = SENSITIVE_FIELDS.map((field) => field.key)

/**
 * 字段级权限裁剪：递归遍历响应对象，未授权角色的敏感字段直接移除（不下发），
 * 并返回本次被裁剪的字段名用于审计/调试。所有返回敏感字段的接口与导出都必须经过此函数。
 */
export function maskSensitiveFields<T>(payload: T, allowedFields: string[]): { data: T; masked: string[] } {
  const allowed = new Set(allowedFields)
  const masked = new Set<string>()
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk)
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      const out: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (SENSITIVE_FIELD_KEYS.includes(key) && !allowed.has(key)) {
          masked.add(key)
          continue
        }
        out[key] = walk(item)
      }
      return out
    }
    return value
  }
  return { data: walk(payload) as T, masked: [...masked] }
}

export function maskForScope<T>(scope: { sensitiveFields: string[] }, payload: T): T {
  return maskSensitiveFields(payload, scope.sensitiveFields).data
}
