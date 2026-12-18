import type { ConnectorView } from '../../api/connectors'

export const DOMAIN_LABEL: Record<string, string> = {
  pos: '收银系统', wms: '仓储系统', tms: '运输系统', erp: '企业资源系统', device: '场地与设备', payment: '支付结算系统', oa: '办公系统',
}
export const DOMAIN_DEFAULT_OBJECT: Record<string, string> = {
  wms: 'inventory', pos: 'sales', tms: 'inbound', erp: 'product', device: 'inventory', payment: 'sales',
}
export const PROTOCOL_LABEL: Record<string, string> = {
  mcp: '模型上下文协议（MCP）', api: '标准接口（API）', sdk: '开发包（SDK）', webhook: '回调通知', file: '批量文件',
}

export interface CatalogItem {
  key: string
  domain: string
  mark: string
  name: string
  desc: string
  protocols: string[]
}
export interface CatalogGroup { key: string; title: string; desc: string; items: CatalogItem[] }

export const INTERFACE_CATALOG: CatalogGroup[] = [
  {
    key: 'business', title: '业务经营系统', desc: '收银、仓储、运输、企业资源与支付结算等核心经营系统',
    items: [
      { key: 'pos', domain: 'pos', mark: '收', name: '收银系统', desc: '销售流水、退货明细与支付对账数据', protocols: ['api', 'sdk', 'mcp'] },
      { key: 'wms', domain: 'wms', mark: '仓', name: '仓储管理系统', desc: '库存快照、批次效期、库位与出入库指令', protocols: ['api', 'mcp', 'webhook'] },
      { key: 'tms', domain: 'tms', mark: '运', name: '运输管理系统', desc: '运单、轨迹节点、预计到达与温控数据', protocols: ['api', 'sdk', 'mcp'] },
      { key: 'erp', domain: 'erp', mark: '企', name: '企业资源系统', desc: '商品主数据、采购单、供应商与成本口径', protocols: ['api', 'mcp', 'sdk'] },
      { key: 'payment', domain: 'payment', mark: '付', name: '支付结算系统', desc: '交易流水、结算对账与退款记录', protocols: ['api', 'sdk'] },
    ],
  },
  {
    key: 'venue', title: '场地与设备', desc: '门店与仓库的智能硬件、视觉识别与物联设备，通过智能盒子、MCP / API / SDK 接入',
    items: [
      { key: 'vision', domain: 'device', mark: '视', name: '智能视觉识别', desc: '货架实拍识别数量、库位与效期，辅助账实核对', protocols: ['sdk', 'api', 'mcp'] },
      { key: 'temp', domain: 'device', mark: '温', name: '温控传感器', desc: '冷库与冷藏区温度、湿度实时回传与告警', protocols: ['mcp', 'api'] },
      { key: 'box', domain: 'device', mark: '盒', name: '智能盒子', desc: '部署在场所内的边缘智能盒子，统一控制与联动温控、照明、门禁等前端设备', protocols: ['mcp', 'api', 'sdk'] },
      { key: 'scale', domain: 'device', mark: '台', name: '月台 / 称重设备', desc: '到货预约、月台排队、称重与收货回执', protocols: ['sdk', 'api', 'webhook'] },
    ],
  },
]

export function connectorVerificationState(connector: ConnectorView): { label: string; tone: 'ok' | 'warn' | 'idle' } {
  const verification = (connector.config as { verification?: { passed?: boolean; checkedAt?: string } } | undefined)?.verification
  if (verification?.passed) return { label: '已验收', tone: 'ok' }
  if (verification && verification.passed === false) return { label: '验收未通过', tone: 'warn' }
  if (connector.lastError) return { label: '对接异常', tone: 'warn' }
  if (connector.environment === 'sandbox') return { label: '待验收', tone: 'idle' }
  return { label: '待验收', tone: 'idle' }
}
