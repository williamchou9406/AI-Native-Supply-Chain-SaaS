import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'
import { FULL_SCOPE_ROLES, ROLE_DEFAULT_GRANTS, SENSITIVE_FIELDS } from '../permission/permissionTypes'

export interface ScopeInfo {
  allLocations: boolean
  locationIds: string[]
  locationNames: string[]
  /** 允许访问的品类；null 表示不限品类。 */
  categories: string[] | null
  /** 允许查看的敏感字段 key（fieldScope）。 */
  sensitiveFields: string[]
}

interface LocationRow { id: string; name: string; type: string }

function resolveDimensions(user: Pick<AuthUser, 'role' | 'fieldScope' | 'categoryScope'>): Pick<ScopeInfo, 'categories' | 'sensitiveFields'> {
  const defaults = ROLE_DEFAULT_GRANTS[user.role]
  const sensitiveFields = user.role === '系统管理员'
    ? SENSITIVE_FIELDS.map((field) => field.key)
    : (user.fieldScope ?? defaults?.fieldScope ?? [])
  const categories = user.categoryScope && user.categoryScope.length ? user.categoryScope : null
  return { categories, sensitiveFields }
}

/** 将自由文本 scope 解析为可机读的数据边界；所有业务展示与执行都必须经此收口。 */
export async function resolveScope(user: AuthUser): Promise<ScopeInfo> {
  const rows = await db.query<LocationRow>('SELECT id,name,type FROM locations WHERE tenant_id=?', [user.tenantId])
  const dims = resolveDimensions(user)
  const pick = (matched: LocationRow[]): ScopeInfo => ({
    allLocations: false,
    locationIds: matched.map((r) => r.id),
    locationNames: matched.map((r) => r.name),
    ...dims,
  })
  const all = (matched: LocationRow[]): ScopeInfo => ({
    allLocations: true,
    locationIds: matched.map((r) => r.id),
    locationNames: matched.map((r) => r.name),
    ...dims,
  })

  // 外部 OA 组织映射补充的数据范围并入文本 scope（映射规则由管理员配置）。
  const mapped = await db.query<{ scope: string }>(
    "SELECT scope FROM org_mappings WHERE tenant_id=? AND internal_role=? AND scope<>''",
    [user.tenantId, user.role],
  )
  const scope = [user.scope || '', ...mapped.map((m) => m.scope)].join(' · ')

  // 只有特权角色允许「全租户/全市」关键词，避免店长/仓库主管在自由文本中夹带获得全局范围。
  const privileged = (FULL_SCOPE_ROLES as readonly string[]).includes(user.role)
  if (privileged && /全租户|全市/.test(scope)) return all(rows)

  if (user.role === '城市经理') {
    const cities = [...scope.matchAll(/([一-龥]{2,4})市/g)].map((m) => m[1])
    // 城市边界必须显式声明；无法解析时返回空边界，绝不退化为全部场地。
    if (!cities.length) return pick([])
    const includesCity = (row: LocationRow) => cities.some((city) => row.name.includes(city))
    const matched = rows.filter((row) =>
      includesCity(row)
      || (scope.includes('前置仓') && row.type === 'front' && includesCity(row))
      || (scope.includes('区域仓') && row.type === 'warehouse' && includesCity(row)),
    )
    return pick(matched)
  }

  const normalize = (value: string) => value.replace(/\s+/g, '')

  if (user.role === '仓库主管') {
    const named = normalize(scope.split('·')[0].trim())
    const matched = rows.filter((r) => named && normalize(r.name).includes(named) && r.type !== 'store')
    return pick(matched)
  }

  // 店长：仅本店；未明确分配店名时返回空边界，绝不默认落到任意门店。
  const named = normalize(scope.split('·')[0].replace('本店数据范围', '').trim())
  const matched = rows.filter((r) => named && normalize(r.name).includes(named))
  return pick(matched)
}

export function withinScope(scope: ScopeInfo, locationId?: string | null): boolean {
  if (!locationId) return false
  return scope.allLocations || scope.locationIds.includes(String(locationId))
}

/** 品类范围判定：未配置品类范围（null）时放行；配置后记录必须命中且空品类视为越权。 */
export function withinCategoryScope(scope: ScopeInfo, category?: string | null): boolean {
  if (!scope.categories) return true
  if (!category) return false
  return scope.categories.includes(String(category))
}

export function canSeeSensitiveField(scope: ScopeInfo, fieldKey: string): boolean {
  return scope.sensitiveFields.includes(fieldKey)
}

export function inClause(values: string[]): { sql: string; params: string[] } {
  if (!values.length) return { sql: ' AND 1=0', params: [] }
  return { sql: ` AND location_id IN (${values.map(() => '?').join(',')})`, params: values }
}
