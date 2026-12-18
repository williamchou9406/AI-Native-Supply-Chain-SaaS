/**
 * Excel 导出（开发阶段不接第三方系统，统一使用 Excel 表格导入/导出）：
 * - 标准数据导出：列顺序与 F0–F5（T0–T5）导入模板完全一致，导出文件可直接回导；
 * - P4 作战计划导出：时段策略 / 人 / 场 / 货 / 风险预警 / 建议方案。
 */
import * as XLSX from 'xlsx'
import { db } from '../../db'
import type { AuthUser } from '../../middleware/auth'
import { resolveScope, withinCategoryScope } from '../auth/scopeService'
import { FORM_SCHEMAS, INGEST_FORM_TYPES, type IngestFormType } from '../ingest/schemas'
import type { PlanningOverview } from '../planning/planningService'

const STOCK_STATUS_LABELS: Record<string, string> = { store: '门店', warehouse: '仓库', front: '门店' }

function worksheet(headers: string[], rows: unknown[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  ws['!cols'] = headers.map((header) => ({ wch: Math.max(12, Math.min(30, header.length * 2 + 4)) }))
  return ws
}

function workbookBuffer(sheets: Array<{ name: string; headers: string[]; rows: unknown[][] }>): Buffer {
  const workbook = XLSX.utils.book_new()
  for (const sheet of sheets) XLSX.utils.book_append_sheet(workbook, worksheet(sheet.headers, sheet.rows), sheet.name)
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

function headersOf(type: IngestFormType): string[] {
  return FORM_SCHEMAS[type].headers
}

/** 导出当前权限内（数据范围 + 品类范围）标准对象，Sheet 名与列顺序与导入模板一致。 */
export async function buildStandardExportWorkbook(user: AuthUser, typesInput?: string[]): Promise<Buffer> {
  const scope = await resolveScope(user)
  const requested = (typesInput && typesInput.length ? typesInput : INGEST_FORM_TYPES)
    .map((type) => (INGEST_FORM_TYPES as string[]).includes(type) ? type as IngestFormType : null)
    .filter((type): type is IngestFormType => !!type)
    // 无金额权限时，即使默认导出全量类型也剔除销售表，避免金额泄露。
    .filter((type) => type !== 'sales' || user.amountPermission)
  const tenantId = user.tenantId

  const needsInventory = requested.includes('inventory') || requested.includes('sales') || requested.includes('receipt')
  const [locRows, skuRows] = await Promise.all([
    db.query<{ id: string; name: string; type: string; code: string | null; org_name: string; temp_zones: string; area: number | null; status: string }>(
      'SELECT * FROM locations WHERE tenant_id=? ORDER BY name', [tenantId]),
    db.query<{ id: string; code: string; name: string; unit: string; barcode: string | null; category: string; brand: string; purchase_unit: string; storage_unit: string; sales_unit: string; conversion: string; shelf_life_days: number | null; temp_zone: string; supplier_name: string }>(
      'SELECT * FROM skus WHERE tenant_id=? ORDER BY code', [tenantId]),
  ])
  const locations = locRows.filter((loc) => scope.allLocations || scope.locationIds.includes(loc.id))
  const skus = skuRows.filter((sku) => withinCategoryScope(scope, sku.category))
  const locById = new Map(locations.map((loc) => [loc.id, loc]))
  const skuById = new Map(skus.map((sku) => [sku.id, sku]))
  const locCode = (id: string) => {
    const loc = locById.get(id)
    return loc ? (loc.code || loc.name) : ''
  }

  const sheets: Array<{ name: string; headers: string[]; rows: unknown[][] }> = []

  if (requested.includes('location')) {
    sheets.push({
      name: FORM_SCHEMAS.location.sheetName, headers: headersOf('location'),
      rows: locations.map((loc) => [
        loc.code || loc.name, loc.name, STOCK_STATUS_LABELS[loc.type] || '门店', loc.org_name || '',
        (() => { try { return (JSON.parse(loc.temp_zones || '[]') as string[]).join(',') } catch { return '' } })(),
        loc.area ?? '', loc.status || '启用',
      ]),
    })
  }
  if (requested.includes('product')) {
    sheets.push({
      name: FORM_SCHEMAS.product.sheetName, headers: headersOf('product'),
      rows: skus.map((sku) => [
        sku.code, sku.name, sku.barcode || '', sku.category, sku.brand || '',
        sku.purchase_unit || '', sku.storage_unit || '', sku.sales_unit || '',
        sku.conversion || '', sku.shelf_life_days ?? '', sku.temp_zone || '', sku.supplier_name || '',
      ]),
    })
  }
  if (requested.includes('inventory') && needsInventory) {
    const rows = await db.query<{
      location_id: string; sku_id: string; quantity: number; unit: string; stock_status: string; bin_location: string
      business_date: string; captured_at: string; batch_code: string | null; expiry_at: string | null; produced_at: string | null
    }>(`SELECT sn.location_id,sn.sku_id,sn.quantity,sn.unit,sn.stock_status,sn.bin_location,sn.business_date,sn.captured_at,
          b.code AS batch_code,b.expiry_at,b.produced_at
        FROM snapshots sn LEFT JOIN batches b ON b.id=sn.batch_id
        JOIN locations l ON l.id=sn.location_id WHERE l.tenant_id=? ORDER BY l.name`, [tenantId])
    sheets.push({
      name: FORM_SCHEMAS.inventory.sheetName, headers: headersOf('inventory'),
      rows: rows
        .filter((row) => locById.has(row.location_id) && skuById.has(row.sku_id))
        .map((row) => [
          row.business_date || String(row.captured_at || '').slice(0, 10), locCode(row.location_id), skuById.get(row.sku_id)!.code,
          row.batch_code || '', row.produced_at || '', row.expiry_at || '', Number(row.quantity), row.unit || skuById.get(row.sku_id)!.unit,
          row.stock_status || '可售', row.bin_location || '',
        ]),
    })
  }
  if (requested.includes('sales')) {
    const rows = await db.query<{
      location_id: string; sku_id: string; quantity: number; amount: number; unit: string; record_type: string
      business_date: string; occurred_at: string
    }>('SELECT location_id,sku_id,quantity,amount,unit,record_type,business_date,occurred_at FROM sales_facts WHERE tenant_id=? ORDER BY occurred_at DESC LIMIT 5000', [tenantId])
    sheets.push({
      name: FORM_SCHEMAS.sales.sheetName, headers: headersOf('sales'),
      rows: rows
        .filter((row) => locById.has(row.location_id) && skuById.has(row.sku_id))
        .map((row) => [
          row.business_date || String(row.occurred_at || '').slice(0, 10), locCode(row.location_id), skuById.get(row.sku_id)!.code,
          Number(row.quantity), row.unit || skuById.get(row.sku_id)!.unit, Number(row.amount), row.record_type || '销售',
        ]),
    })
  }
  if (requested.includes('inbound')) {
    const rows = await db.query<{
      doc_no: string; doc_type: string; supplier_or_source: string; sku_id: string; order_qty: number; unit: string
      ordered_at: string; expected_at: string; status: string
    }>('SELECT * FROM inbound_orders WHERE tenant_id=? ORDER BY created_at DESC LIMIT 5000', [tenantId])
    sheets.push({
      name: FORM_SCHEMAS.inbound.sheetName, headers: headersOf('inbound'),
      rows: rows.filter((row) => skuById.has(row.sku_id)).map((row) => [
        row.doc_no, row.doc_type, row.supplier_or_source, skuById.get(row.sku_id)!.code, Number(row.order_qty),
        row.unit || skuById.get(row.sku_id)!.unit, row.ordered_at, row.expected_at, row.status,
      ]),
    })
  }
  if (requested.includes('receipt')) {
    const rows = await db.query<{
      receipt_no: string; related_doc_no: string; location_id: string; sku_id: string; batch_code: string; expiry_at: string
      expected_qty: number; received_qty: number; unit: string; diff_type: string; received_at: string; receiver: string; status: string
    }>('SELECT * FROM receipt_records WHERE tenant_id=? ORDER BY created_at DESC LIMIT 5000', [tenantId])
    sheets.push({
      name: FORM_SCHEMAS.receipt.sheetName, headers: headersOf('receipt'),
      rows: rows.filter((row) => locById.has(row.location_id) && skuById.has(row.sku_id)).map((row) => [
        row.receipt_no, row.related_doc_no || '', locCode(row.location_id), skuById.get(row.sku_id)!.code, row.batch_code || '',
        row.expiry_at || '', Number(row.expected_qty), Number(row.received_qty), row.unit || skuById.get(row.sku_id)!.unit,
        row.diff_type || '无', row.received_at, row.receiver, row.status,
      ]),
    })
  }
  return workbookBuffer(sheets)
}

/** 导出 P4 人-场-货作战计划（通用节假日时段：节前备货期 / 节假日高峰 / 节后回归期）。 */
export function buildPlanningExportWorkbook(overview: PlanningOverview): Buffer {
  const phase = overview.context.phase
  const strategyRows: unknown[][] = overview.context.phases.map((item) => [
    overview.date, overview.context.time, item.label, item.name, item.trafficLevel, item.demandMultiplier, item.horizonDays,
    item.preparation, item.focus, item.marketingThemes.join('；'),
    item.id === phase.id ? overview.marketing.industryActions.join('；') : '',
    overview.scene?.name || '通用节假日', overview.sceneProbability.score, overview.sceneProbability.label,
    overview.parameterSources.userHistory ? '行业标准+用户历史' : '行业标准',
  ])
  const sheets: Array<{ name: string; headers: string[]; rows: unknown[][] }> = [
    {
      name: '时段策略',
      headers: ['日期', '时间', '节假日时段', '节假日阶段', '流量等级', '需求系数', '预测天数', '备货准备', '阶段重点', '营销主题', '当前业态动作', '节假日场景', '场景概率', '把握度', '参数来源'],
      rows: strategyRows,
    },
    {
      name: '人',
      headers: ['场地', '基础编制', '峰值建议人数', '营业窗口', '时间段', '流量倍数', '建议人数', '岗位角色'],
      rows: overview.people.flatMap((person) => person.slots.map((slot) => [
        person.locationName, person.baseStaff, person.peakRecommended, slot.label, slot.hours, slot.traffic,
        slot.recommendedStaff, slot.roles.join('/'),
      ])),
    },
    {
      name: '场',
      headers: ['场地', '类型', '面积㎡', '负载率%', '快照数', '可售总量', '峰值时段', '场地建议'],
      rows: overview.venues.map((venue) => [
        venue.locationName, STOCK_STATUS_LABELS[venue.type] || venue.type, venue.area, venue.occupancyPct,
        venue.snapshotRows, venue.totalAvailable, venue.peakSlot, venue.suggestions.join('；'),
      ]),
    },
    {
      name: '货',
      headers: ['场地', 'SKU', '品名', '品类', '单位', '数量', '可用', '锁定', '在途', '近7天日均', '节日系数', '预计日均', '预测天数', '节日预测需求', '缺口', '覆盖天数', '到期日', '剩余天数', '状态', '数据说明'],
      rows: overview.goods.map((item) => [
        item.locationName, item.skuCode, item.skuName, item.category, item.unit, item.quantity, item.available,
        item.locked, item.inTransit, item.avgDailySales ?? '冷启动', item.demandMultiplier, item.projectedDaily,
        item.horizonDays, item.projectedDemand, item.gap, item.daysOfCover ?? '', item.expiryAt || '', item.expiryDays ?? '',
        item.status, `${item.source}${item.coldStart ? ' · 冷启动规则基线' : ''}`,
      ]),
    },
    {
      name: '风险预警',
      headers: ['ID', '级别', '类型', '标题', '场地', 'SKU', '观测信号', '趋势预测', '建议', '依据', '置信度'],
      rows: overview.risks.map((risk) => [
        risk.id, risk.severityLabel, risk.typeLabel, risk.title, risk.locationName, risk.skuCode || '',
        risk.signal, risk.prediction, risk.suggestion, risk.basis, risk.confidence,
      ]),
    },
    {
      name: '人场货调配',
      headers: ['维度', '当前', '目标', '缺口', '调配与准备', '解决步骤'],
      rows: overview.battlePlan.pillars.map((pillar) => [
        pillar.title, pillar.current, pillar.target, pillar.gap, pillar.allocation.join('；'), pillar.steps.join('；'),
      ]),
    },
    {
      name: '作战计划',
      headers: ['方案ID', '类型', '方案标题', '置信度', '可行度', '可行度等级', '关键参数', '风险', '预期影响', '步骤', '依据'],
      rows: overview.battlePlan.plans.map((plan, index) => [
        plan.planId, index === 0 ? '最佳方案' : '备选方案', plan.title, plan.confidence ?? '', plan.feasibility ?? '', plan.feasibilityLabel || '',
        (plan.editableParams || []).map((item) => `${item.label}=${item.value}${item.unit}(${item.source})`).join('；'),
        (plan.risks || []).map((item) => `${item.label}:${item.description}`).join('；'),
        plan.expectedImpact, plan.steps.join('；'), plan.basis,
      ]),
    },
    {
      name: '任务清单',
      headers: ['方案ID', '任务ID', '优先级', '维度', '任务', '责任角色', 'SLA', '关键参数', '说明'],
      rows: overview.battlePlan.plans.flatMap((plan) => (plan.tasks || []).map((task) => [
        plan.planId, task.id, task.priority, task.pillar, task.title, task.ownerRole, task.sla,
        task.qtyParam ? `${task.qtyParam}${task.qtyUnit || ''}` : '', task.detail || '',
      ])),
    },
    {
      name: '建议方案',
      headers: ['方案ID', '对应风险', '类型', '方案标题', '步骤', '预期影响', '责任角色', 'SLA', '数量建议'],
      rows: overview.plans.map((plan) => [
        plan.planId, plan.forRisk, plan.kind === 'recommended' ? '推荐' : '备选', plan.title, plan.steps.join('；'),
        plan.expectedImpact, plan.ownerRole, plan.sla,
        plan.quantities.map((item) => `${item.skuCode || ''} ${item.qty}${item.unit}`.trim()).join('；'),
      ]),
    },
  ]
  return workbookBuffer(sheets)
}
