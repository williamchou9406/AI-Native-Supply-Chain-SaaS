/** 细粒度权限与组织架构领域类型。所有 id/日期以 TEXT 存储，兼容 SQLite/Postgres。 */

export type PermissionAction = 'read' | 'write' | 'approve' | 'export'
export type DataScope = 'own' | 'store' | 'city' | 'all'
/** ABAC 正交数据维度，不参与层级排序。 */
export type ScopeDimension = 'region' | 'city' | 'store' | 'warehouse' | 'category'
export type OaProvider = 'feishu' | 'dingtalk' | 'wecom' | 'oss'
export type ConnectorStatus = 'disconnected' | 'authorizing' | 'connected' | 'expired'

export interface PermissionPoint {
  id: string
  tenantId: string
  code: string
  module: string
  name: string
  action: PermissionAction
  dataScope: DataScope
  scopeDimensions: ScopeDimension[]
  fieldScope: string[]
  sensitive: boolean
  description: string
  isPreset: boolean
  sortOrder: number
  hidden: boolean
  createdAt: string
}

export interface RolePermission {
  role: string
  permissionCode: string
  dataScope: DataScope
  scopeNames: string[]
  scopeDimensions?: ScopeDimension[]
  fieldScope?: string[]
  /** 品类范围；空数组表示不限品类。 */
  categoryScope?: string[]
}

export interface ScenarioGrant {
  id: string
  tenantId: string
  name: string
  scene: string
  industry: string
  permissionCodes: string[]
  role: string
  effectiveFrom: string
  effectiveTo: string
  autoRevoke: boolean
  enabled: boolean
  createdBy: string
  createdAt: string
}

export interface OaConnector {
  id: string
  tenantId: string
  provider: OaProvider
  status: ConnectorStatus
  credentialsRef: string
  callbackPath: string
  lastSyncAt?: string
  error?: string
  updatedAt: string
}

export interface OrgNode {
  id: string
  tenantId: string
  provider: OaProvider
  kind: 'department' | 'role' | 'member'
  externalId: string
  externalName: string
  parentExternalId?: string
  syncedAt: string
}

export interface OrgMapping {
  id: string
  tenantId: string
  provider: OaProvider
  externalRole: string
  internalRole: string
  scope: string
  createdAt: string
}

/** 组织树节点类型（与 OA 快照 OrgNode 区分）。 */
export type OrgNodeKind = 'decision' | 'department' | 'region' | 'city' | 'store'
export type OrgNodeSource = 'standard' | 'oa'

export interface OrgTreeNode {
  id: string
  tenantId: string
  parentId: string | null
  kind: OrgNodeKind
  name: string
  order: number
  hidden: boolean
  source: OrgNodeSource
  externalId: string
  locationId: string
  createdAt: string
  updatedAt: string
}

export interface NodeAssignee {
  id: string
  tenantId: string
  nodeId: string
  userId: string
  userName: string
  primary: boolean
  role: string
  dataScope: DataScope
  scopeNames: string[]
  scopeDimensions?: ScopeDimension[]
  fieldScope?: string[]
  permissionCodes: string[]
  createdAt: string
  updatedAt: string
}

export interface RegionGroup {
  id: string
  tenantId: string
  name: string
  description: string
  order: number
  hidden: boolean
  cities: string[]
  createdAt: string
  updatedAt: string
}

export interface RoleConfig {
  id: string
  tenantId: string
  role: string
  isPreset: boolean
  order: number
  hidden: boolean
  description: string
  createdAt: string
  updatedAt: string
}

/** 层级权限约束校验结果。needsConfirm=true 表示权限等于上级，需上级授权确认。 */
export interface HierarchyCheck {
  allowed: boolean
  reason?: string
  needsConfirm: boolean
  confirmToken?: string
  superiorUserId?: string
  superiorName?: string
}

/** 用户在某时刻的有效权限集合，由 resolveScope 聚合。 */
export interface EffectivePermission {
  codes: string[]
  dataScope: DataScope
  locationIds: string[]
  allLocations: boolean
  amountPermission: boolean
  scenario?: string
  industry?: string
}

/** PRD 七类默认角色。新增四类通过独立 seed 补齐，已删除的不自动恢复。 */
export const PRESET_ROLES = [
  '系统管理员', '总部供应链/采购', '城市经理', '店长',
  '门店收货员', '仓库人员', '物流人员',
] as const

/** 允许在自由文本 scope 中使用「全租户/全市」关键词获得全局数据范围的角色。集中定义避免各处漂移。 */
export const FULL_SCOPE_ROLES = ['系统管理员', '供应链计划', '总部供应链/采购'] as const

/** 六类业务对象（含财务指标）× 查看/管理/导出/审批 = 24 项功能权限。 */
export const FUNCTION_MODULES = ['地区', '门店', '人员', '货品', '指标', '财务'] as const
export const FUNCTIONAL_PERMISSION_CODES = [
  'region.view', 'region.manage', 'region.export', 'region.approve',
  'store.view', 'store.manage', 'store.export', 'store.approve',
  'people.view', 'people.manage', 'people.export', 'people.approve',
  'goods.view', 'goods.manage', 'goods.export', 'goods.approve',
  'metric.view', 'metric.manage', 'metric.export', 'metric.approve',
  'finance.view', 'finance.manage', 'finance.export', 'finance.approve',
] as const

export const ACTION_LABEL: Record<PermissionAction, string> = { read: '查看', write: '管理', approve: '审批', export: '导出' }
export const SCOPE_DIMENSION_KEYS: ScopeDimension[] = ['region', 'city', 'store', 'warehouse', 'category']
export const SCOPE_DIMENSION_LABEL: Record<ScopeDimension, string> = {
  region: '区域', city: '城市', store: '门店', warehouse: '仓库', category: '品类',
}
/** 敏感字段仅存 key 与中文名，不存储字段值。 */
export const SENSITIVE_FIELDS = [
  { key: 'purchase_cost', label: '采购成本' }, { key: 'supplier_quote', label: '供应商报价' },
  { key: 'contract_price', label: '合同价' }, { key: 'metric_definition', label: '指标口径' },
  { key: 'driver_phone', label: '司机电话' },
] as const

/** 七类角色的默认权限授权，供拖拽赋权与 overview 使用。 */
export const ROLE_DEFAULT_GRANTS: Record<string, { codes: string[]; dataScope: DataScope; scopeDimensions: ScopeDimension[]; fieldScope: string[] }> = {
  '系统管理员': { codes: [...FUNCTIONAL_PERMISSION_CODES], dataScope: 'all', scopeDimensions: ['region', 'city', 'store', 'warehouse', 'category'], fieldScope: SENSITIVE_FIELDS.map((f) => f.key) },
  '总部供应链/采购': { codes: ['region.view', 'region.manage', 'region.export', 'region.approve', 'store.view', 'store.export', 'goods.view', 'goods.manage', 'goods.export', 'goods.approve', 'metric.view', 'metric.manage', 'metric.export', 'metric.approve', 'finance.view', 'finance.manage', 'finance.export', 'people.view'], dataScope: 'all', scopeDimensions: ['region', 'city', 'store', 'category'], fieldScope: ['purchase_cost', 'supplier_quote', 'contract_price'] },
  '城市经理': { codes: ['region.view', 'store.view', 'store.manage', 'store.export', 'store.approve', 'people.view', 'people.manage', 'people.approve', 'goods.view', 'goods.manage', 'goods.approve', 'metric.view', 'metric.manage', 'finance.view', 'finance.export'], dataScope: 'city', scopeDimensions: ['region', 'city', 'store', 'category'], fieldScope: ['purchase_cost'] },
  '店长': { codes: ['store.view', 'store.manage', 'people.view', 'people.manage', 'goods.view', 'goods.manage', 'metric.view'], dataScope: 'store', scopeDimensions: ['store', 'category'], fieldScope: [] },
  '门店收货员': { codes: ['store.view', 'goods.view', 'goods.manage', 'people.view'], dataScope: 'store', scopeDimensions: ['store', 'category'], fieldScope: [] },
  '仓库人员': { codes: ['store.view', 'store.manage', 'goods.view', 'goods.manage', 'goods.export', 'metric.view'], dataScope: 'store', scopeDimensions: ['warehouse', 'category'], fieldScope: [] },
  '物流人员': { codes: ['store.view', 'goods.view', 'goods.export', 'metric.view'], dataScope: 'store', scopeDimensions: ['warehouse', 'category'], fieldScope: [] },
}

/** 可推导出「金额权限」的权限码集合。集中定义，避免鉴权与权限展示两处口径漂移。
 *  注意：metric.view（查看指标）不等同于财务金额权限，故不包含。 */
export const AMOUNT_PERMISSION_CODES = [
  'metric.manage', 'metric.export', 'metric.approve',
  'finance.view', 'finance.manage', 'finance.export', 'finance.approve',
] as const

/** Agent 助理为所有账号标配，开通账号即自动配备，不纳入权限点配置。 */
export const AGENT_BASELINE_NOTE = '智能助理为所有账号标配，开通账号即拥有，无需配置权限。'

export type PermissionSeed = {
  code: string; module: string; name: string; action: PermissionAction; dataScope: DataScope
  scopeDimensions: ScopeDimension[]; fieldScope: string[]; sensitive: boolean; description: string; preset: boolean
}

const dims = (...d: ScopeDimension[]) => d
const fields = (...f: string[]) => f

/** 轻量化功能权限预设：按对象 × 查看/管理划分，共 10 项（旧批次，沿用原 seed 状态）。 */
export const DEFAULT_PERMISSION_POINTS: PermissionSeed[] = [
  { code: 'region.view', module: '地区', name: '查看地区', action: 'read', dataScope: 'city', scopeDimensions: dims('region', 'city'), fieldScope: fields(), sensitive: false, description: '查看所辖业务大区与区域数据', preset: true },
  { code: 'region.manage', module: '地区', name: '管理地区', action: 'write', dataScope: 'city', scopeDimensions: dims('region', 'city'), fieldScope: fields(), sensitive: false, description: '调整大区划分与区域归属', preset: true },
  { code: 'store.view', module: '门店', name: '查看门店', action: 'read', dataScope: 'store', scopeDimensions: dims('store', 'warehouse'), fieldScope: fields(), sensitive: false, description: '查看所辖门店、仓库与前置仓', preset: true },
  { code: 'store.manage', module: '门店', name: '管理门店', action: 'write', dataScope: 'store', scopeDimensions: dims('store', 'warehouse'), fieldScope: fields(), sensitive: false, description: '维护门店资料与场地配置', preset: true },
  { code: 'people.view', module: '人员', name: '查看人员', action: 'read', dataScope: 'store', scopeDimensions: dims('store'), fieldScope: fields(), sensitive: false, description: '查看所辖人员与负责人信息', preset: true },
  { code: 'people.manage', module: '人员', name: '管理人员', action: 'write', dataScope: 'store', scopeDimensions: dims('store'), fieldScope: fields(), sensitive: false, description: '分配人员角色、权限与管辖范围', preset: true },
  { code: 'goods.view', module: '货品', name: '查看货品', action: 'read', dataScope: 'store', scopeDimensions: dims('store', 'category'), fieldScope: fields(), sensitive: false, description: '查看所辖货品库存与批次', preset: true },
  { code: 'goods.manage', module: '货品', name: '管理货品', action: 'write', dataScope: 'store', scopeDimensions: dims('store', 'category'), fieldScope: fields('purchase_cost'), sensitive: true, description: '维护货品库存、调拨与在途', preset: true },
  { code: 'metric.view', module: '指标', name: '查看指标', action: 'read', dataScope: 'city', scopeDimensions: dims('region', 'city', 'store'), fieldScope: fields(), sensitive: false, description: '查看所辖经营指标与报表', preset: true },
  { code: 'metric.manage', module: '指标', name: '管理指标', action: 'write', dataScope: 'city', scopeDimensions: dims('region', 'city', 'store'), fieldScope: fields('metric_definition'), sensitive: true, description: '配置指标口径与目标值', preset: true },
]

/** 扩展批次：对象 × 导出/审批，共 10 项；通过新 seed kind 初始化，不恢复已删除项。 */
export const EXTENDED_PERMISSION_POINTS: PermissionSeed[] = [
  { code: 'region.export', module: '地区', name: '导出地区', action: 'export', dataScope: 'city', scopeDimensions: dims('region', 'city'), fieldScope: fields(), sensitive: false, description: '导出所辖区域清单与归属表', preset: true },
  { code: 'region.approve', module: '地区', name: '审批地区变更', action: 'approve', dataScope: 'city', scopeDimensions: dims('region', 'city'), fieldScope: fields(), sensitive: false, description: '审批跨区归属变更', preset: true },
  { code: 'store.export', module: '门店', name: '导出门店', action: 'export', dataScope: 'store', scopeDimensions: dims('store', 'warehouse'), fieldScope: fields(), sensitive: false, description: '导出门店清单与场地台账', preset: true },
  { code: 'store.approve', module: '门店', name: '审批门店变更', action: 'approve', dataScope: 'city', scopeDimensions: dims('store'), fieldScope: fields(), sensitive: false, description: '审批门店信息变更与开关店', preset: true },
  { code: 'people.export', module: '人员', name: '导出人员名册', action: 'export', dataScope: 'store', scopeDimensions: dims('store'), fieldScope: fields('driver_phone'), sensitive: true, description: '导出人员名册与授权清单，手机号脱敏', preset: true },
  { code: 'people.approve', module: '人员', name: '审批人员授权', action: 'approve', dataScope: 'city', scopeDimensions: dims('store'), fieldScope: fields(), sensitive: false, description: '审批人员角色与授权变更', preset: true },
  { code: 'goods.export', module: '货品', name: '导出货品', action: 'export', dataScope: 'store', scopeDimensions: dims('store', 'category'), fieldScope: fields('purchase_cost', 'supplier_quote'), sensitive: true, description: '导出库存与批次明细，成本报价脱敏', preset: true },
  { code: 'goods.approve', module: '货品', name: '审批调拨', action: 'approve', dataScope: 'city', scopeDimensions: dims('store', 'category'), fieldScope: fields(), sensitive: false, description: '审批跨店跨区调拨', preset: true },
  { code: 'metric.export', module: '指标', name: '导出指标', action: 'export', dataScope: 'city', scopeDimensions: dims('region', 'city', 'store'), fieldScope: fields('metric_definition'), sensitive: true, description: '导出指标报表与经营明细', preset: true },
  { code: 'metric.approve', module: '指标', name: '审批指标口径', action: 'approve', dataScope: 'all', scopeDimensions: dims('region', 'city', 'store'), fieldScope: fields(), sensitive: false, description: '审批指标口径变更与目标调整', preset: true },
]

/** 财务指标权限批次：独立成组，便于按角色最小化授予毛利/营收/成本口径。 */
export const FINANCE_PERMISSION_POINTS: PermissionSeed[] = [
  { code: 'finance.view', module: '财务', name: '查看财务指标', action: 'read', dataScope: 'city', scopeDimensions: dims('region', 'city', 'store', 'category'), fieldScope: fields(), sensitive: true, description: '查看营收、毛利、库存金额等财务指标', preset: true },
  { code: 'finance.manage', module: '财务', name: '管理财务口径', action: 'write', dataScope: 'city', scopeDimensions: dims('region', 'city', 'store', 'category'), fieldScope: fields('metric_definition', 'purchase_cost'), sensitive: true, description: '维护财务指标口径、目标与成本参数', preset: true },
  { code: 'finance.export', module: '财务', name: '导出财务数据', action: 'export', dataScope: 'city', scopeDimensions: dims('region', 'city', 'store', 'category'), fieldScope: fields('purchase_cost', 'supplier_quote', 'contract_price'), sensitive: true, description: '导出财务指标与经营明细，敏感字段脱敏', preset: true },
  { code: 'finance.approve', module: '财务', name: '审批财务调整', action: 'approve', dataScope: 'all', scopeDimensions: dims('region', 'city', 'store'), fieldScope: fields(), sensitive: false, description: '审批财务口径变更、预算与金额调整', preset: true },
]

export const DATA_SCOPE_RANK: Record<DataScope, number> = { own: 0, store: 1, city: 2, all: 3 }

