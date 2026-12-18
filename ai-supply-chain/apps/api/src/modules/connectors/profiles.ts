/**
 * 沙箱连接器适配器与厂商配置。
 * 真实第三方系统（MCP/API/Webhook/SDK）未接入前，用可重复的沙箱事件驱动同一防腐层；
 * 厂商字段只出现在适配器与映射配置中，不进入标准对象与业务模块。
 */
import type { IngestFormType } from '../ingest/schemas'

export type ConnectorDomain = 'erp' | 'wms' | 'oa' | 'tms' | 'pos' | 'device' | 'payment'
export type ConnectorProtocol = 'mcp' | 'api' | 'webhook' | 'file' | 'sdk'
export type FieldTransform = 'direct' | 'number' | 'date' | 'constant'

export interface VendorProfile {
  vendor: string
  label: string
  domain: ConnectorDomain
  objectType: IngestFormType
  fields: { externalField: string; internalField: string; transform?: FieldTransform }[]
  values: { fieldName: string; externalValue: string; internalValue: string }[]
}

export const VENDOR_PROFILES: Record<string, VendorProfile> = {
  'wms-a': {
    vendor: 'wms-a', label: '模拟 WMS · 厂商 A', domain: 'wms', objectType: 'inventory',
    fields: [
      { externalField: 'snap_date', internalField: 'snapshotDate', transform: 'date' },
      { externalField: 'loc_code', internalField: 'locationCode' },
      { externalField: 'item_no', internalField: 'skuCode' },
      { externalField: 'lot', internalField: 'batchCode' },
      { externalField: 'mfg_date', internalField: 'producedAt', transform: 'date' },
      { externalField: 'exp_date', internalField: 'expiryAt', transform: 'date' },
      { externalField: 'qty_on_hand', internalField: 'qty', transform: 'number' },
      { externalField: 'uom', internalField: 'unit' },
      { externalField: 'state', internalField: 'stockStatus' },
      { externalField: 'bin', internalField: 'binLocation' },
    ],
    values: [
      { fieldName: 'stockStatus', externalValue: 'AVAILABLE', internalValue: '可售' },
      { fieldName: 'stockStatus', externalValue: 'LOCKED', internalValue: '锁定' },
      { fieldName: 'stockStatus', externalValue: 'NEAR_EXPIRY', internalValue: '临期隔离' },
      { fieldName: 'stockStatus', externalValue: 'EXPIRED', internalValue: '过期隔离' },
      { fieldName: 'unit', externalValue: 'BTL', internalValue: '瓶' },
      { fieldName: 'unit', externalValue: 'BOX', internalValue: '箱' },
      { fieldName: 'unit', externalValue: 'PCS', internalValue: '件' },
    ],
  },
  'wms-b': {
    vendor: 'wms-b', label: '模拟 WMS · 厂商 B', domain: 'wms', objectType: 'inventory',
    fields: [
      { externalField: 'snapshotDate', internalField: 'snapshotDate', transform: 'date' },
      { externalField: 'storeId', internalField: 'locationCode' },
      { externalField: 'skuId', internalField: 'skuCode' },
      { externalField: 'lotNo', internalField: 'batchCode' },
      { externalField: 'expiryDate', internalField: 'expiryAt', transform: 'date' },
      { externalField: 'onHand', internalField: 'qty', transform: 'number' },
      { externalField: 'statusCode', internalField: 'stockStatus' },
      { externalField: 'locationBin', internalField: 'binLocation' },
    ],
    values: [
      { fieldName: 'stockStatus', externalValue: 'ON_HAND', internalValue: '可售' },
      { fieldName: 'stockStatus', externalValue: 'HOLD', internalValue: '锁定' },
      { fieldName: 'stockStatus', externalValue: 'NEAR_EXPIRY', internalValue: '临期隔离' },
      { fieldName: 'stockStatus', externalValue: 'EXPIRED', internalValue: '过期隔离' },
    ],
  },
  'pos-a': {
    vendor: 'pos-a', label: '模拟 POS · 支付宝体系', domain: 'pos', objectType: 'sales',
    fields: [
      { externalField: 'biz_date', internalField: 'salesDate', transform: 'date' },
      { externalField: 'store_id', internalField: 'storeCode' },
      { externalField: 'sku_code', internalField: 'skuCode' },
      { externalField: 'sold_qty', internalField: 'qty', transform: 'number' },
      { externalField: 'sold_amount', internalField: 'amount', transform: 'number' },
      { externalField: 'doc_kind', internalField: 'recordType' },
      { externalField: 'uom', internalField: 'unit' },
    ],
    values: [
      { fieldName: 'recordType', externalValue: 'SALE', internalValue: '销售' },
      { fieldName: 'recordType', externalValue: 'RETURN', internalValue: '退货' },
      { fieldName: 'unit', externalValue: 'BTL', internalValue: '瓶' },
      { fieldName: 'unit', externalValue: 'PCS', internalValue: '件' },
      { fieldName: 'unit', externalValue: 'BOX', internalValue: '箱' },
    ],
  },
  'tms-a': {
    vendor: 'tms-a', label: '模拟 TMS · 跨越物流', domain: 'tms', objectType: 'inbound',
    fields: [
      { externalField: 'waybill_no', internalField: 'docNo' },
      { externalField: 'order_kind', internalField: 'docType' },
      { externalField: 'from_party', internalField: 'supplierOrSource' },
      { externalField: 'sku_code', internalField: 'skuCode' },
      { externalField: 'ordered_qty', internalField: 'qty', transform: 'number' },
      { externalField: 'order_date', internalField: 'orderedAt', transform: 'date' },
      { externalField: 'eta_date', internalField: 'expectedAt', transform: 'date' },
      { externalField: 'ship_status', internalField: 'status' },
    ],
    values: [
      { fieldName: 'docType', externalValue: 'PO', internalValue: '采购单' },
      { fieldName: 'docType', externalValue: 'TRANSFER', internalValue: '调拨单' },
      { fieldName: 'status', externalValue: 'IN_TRANSIT', internalValue: '在途' },
      { fieldName: 'status', externalValue: 'PARTIAL', internalValue: '部分到货' },
      { fieldName: 'status', externalValue: 'ARRIVED', internalValue: '已到货' },
      { fieldName: 'status', externalValue: 'CANCELLED', internalValue: '取消' },
    ],
  },
}

export const DOMAIN_DEFAULT_OBJECT: Record<ConnectorDomain, IngestFormType | ''> = {
  wms: 'inventory', pos: 'sales', tms: 'inbound', erp: 'product', device: 'inventory', oa: '', payment: '',
}

export interface ConnectorRecord {
  id: string
  tenant_id: string
  name: string
  domain: string
  vendor: string
  protocol: string
  direction: string
  environment: string
  status: string
  config_json: string
  credentials_ref: string
  cursor: string
  enabled: number
  last_sync_at: string | null
  last_full_sync_at: string | null
  last_error: string
  created_at: string
  updated_at: string
}

export interface AdapterEvent {
  eventId: string
  objectType: string
  externalId: string
  payload: Record<string, unknown>
  businessTime: string
}

export interface SourceAdapter {
  vendor: string
  protocol: string
  pullIncremental(connector: ConnectorRecord, cursor: string): Promise<{ records: AdapterEvent[]; nextCursor: string }>
  pullFull(connector: ConnectorRecord): Promise<{ records: AdapterEvent[]; nextCursor: string }>
}

/** 从 connector.config_json 读取沙箱事件（未配置事件时为空，不伪造业务数据）。 */
export function configEvents(connector: ConnectorRecord): AdapterEvent[] {
  let config: { events?: unknown[] } = {}
  try { config = JSON.parse(connector.config_json || '{}') as { events?: unknown[] } } catch { config = {} }
  const defaultObject = DOMAIN_DEFAULT_OBJECT[connector.domain as ConnectorDomain] || 'inventory'
  const raw = Array.isArray(config.events) ? config.events : []
  return raw.map((item, index) => {
    const event = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const payload = (event.payload && typeof event.payload === 'object' ? event.payload : event) as Record<string, unknown>
    return {
      eventId: String(event.eventId ?? event.event_id ?? `evt-${connector.id}-${index}`),
      objectType: String(event.objectType ?? event.object_type ?? defaultObject),
      externalId: String(event.externalId ?? event.external_id ?? `ext-${index}`),
      payload,
      businessTime: String(event.businessTime ?? event.business_time ?? new Date().toISOString()),
    }
  })
}

/** 当前为沙箱模拟适配器；真实系统接入时实现同一 SourceAdapter 接口（MCP 优先，API 回退）。 */
export function getAdapter(connector: ConnectorRecord): SourceAdapter {
  const events = configEvents(connector)
  return {
    vendor: connector.vendor,
    protocol: connector.protocol,
    async pullIncremental(_connector, cursor) {
      const start = Math.max(0, Number(cursor || '0') || 0)
      return { records: events.slice(start), nextCursor: String(events.length) }
    },
    async pullFull() {
      return { records: events, nextCursor: String(events.length) }
    },
  }
}

export function profileFieldsFor(vendor: string) {
  const profile = VENDOR_PROFILES[vendor]
  if (!profile) return null
  return profile
}
