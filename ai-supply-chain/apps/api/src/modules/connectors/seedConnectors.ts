/**
 * 预置沙箱连接器与示例接口文档，让「第三方系统对接 / 对接验收」开箱可演示：
 * - 仓储连接器：映射与样本完整，可直接验收通过；
 * - 收银连接器：映射完整但缺少沙箱样本，需要 Agent 自动补齐；
 * - 运输连接器：缺少「预计到货日」映射且无样本，需要补全映射并由 Agent 补齐样本。
 */
import { db } from '../../db'
import { buildDocFromVendor, saveConnectorDoc } from './assistService'
import { ensureDefaultMappings } from './mappingService'
import type { ConnectorRecord } from './profiles'
import { buildSandboxSampleEvents } from './verifyService'

interface SeedSpec {
  name: string
  vendor: string
  domain: string
  protocol: string
  events: 'auto' | 'none'
  dropMapping?: string
  docTitle?: string
}

const SPECS: SeedSpec[] = [
  { name: '仓储管理系统（沙箱）', vendor: 'wms-a', domain: 'wms', protocol: 'mcp', events: 'auto', docTitle: '仓储管理系统接口文档（沙箱）' },
  { name: '收银系统（沙箱）', vendor: 'pos-a', domain: 'pos', protocol: 'api', events: 'none', docTitle: '收银系统接口文档（沙箱）' },
  { name: '运输管理系统（沙箱）', vendor: 'tms-a', domain: 'tms', protocol: 'sdk', events: 'none', dropMapping: 'eta_date', docTitle: '运输管理系统接口文档（沙箱）' },
]

export async function seedSandboxConnectors(tenantId: string): Promise<void> {
  const marker = await db.query("SELECT tenant_id FROM org_seed_state WHERE tenant_id=? AND kind='connector-sandbox-v1'", [tenantId])
  if (marker.length) return
  const existing = await db.query<{ c: number }>('SELECT COUNT(*) AS c FROM connectors WHERE tenant_id=?', [tenantId])
  if (Number(existing[0]?.c || 0) > 0) {
    await db.execute("INSERT INTO org_seed_state(tenant_id,kind,created_at) VALUES(?,?,?) ON CONFLICT(tenant_id,kind) DO NOTHING",
      [tenantId, 'connector-sandbox-v1', new Date().toISOString()])
    return
  }
  for (const spec of SPECS) {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await db.execute(
      `INSERT INTO connectors(id,tenant_id,name,domain,vendor,protocol,direction,environment,status,config_json,credentials_ref,enabled,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, tenantId, spec.name, spec.domain, spec.vendor, spec.protocol, 'read', 'sandbox', 'connected', '{}', '', 1, now, now],
    )
    const rows = await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=?', [id])
    if (!rows.length) continue
    const connector = rows[0]
    await ensureDefaultMappings(connector)
    if (spec.dropMapping) {
      await db.execute('DELETE FROM field_mappings WHERE tenant_id=? AND connector_id=? AND external_field=?',
        [tenantId, connector.id, spec.dropMapping])
    }
    const doc = buildDocFromVendor(spec.vendor)
    if (doc) {
      if (spec.docTitle) doc.title = spec.docTitle
      const saved = await saveConnectorDoc(tenantId, connector.id, doc, '系统预置沙箱文档')
      // 同步标记字段与标准对象供后续验收使用
      if (saved.fields.length && spec.dropMapping) {
        // 文档保留完整字段：验收时会提示缺失映射，Agent 可自动对齐
      }
    }
    if (spec.events === 'auto') {
      const refreshed = (await db.query<ConnectorRecord>('SELECT * FROM connectors WHERE id=?', [id]))[0]
      const events = refreshed ? await buildSandboxSampleEvents(tenantId, refreshed, 'inventory') : []
      if (events.length) {
        await db.execute('UPDATE connectors SET config_json=?,updated_at=? WHERE id=?', [JSON.stringify({ events }), new Date().toISOString(), id])
      }
    }
  }
  await db.execute("INSERT INTO org_seed_state(tenant_id,kind,created_at) VALUES(?,?,?) ON CONFLICT(tenant_id,kind) DO NOTHING",
    [tenantId, 'connector-sandbox-v1', new Date().toISOString()])
}
