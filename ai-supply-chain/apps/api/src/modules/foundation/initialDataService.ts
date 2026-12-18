/**
 * 第一批全量数据由系统直接生成：首次启动自动生成，管理员可在系统设置中确认后重新生成。
 * 重新生成仅重建业务数据，保留账号、组织权限、门户配置与连接器配置。
 */
import { db } from '../../db'
import { audit } from '../audit/auditService'
import type { AuthUser } from '../../middleware/auth'
import { markInitialData, seedFinanceFacts, seedInitialBusinessData } from '../../seed'
import { seedPlanningSimulation } from '../planning/simulationSeed'

export interface FoundationSummary {
  generatedAt: string
  source: string
  counts: {
    locations: number; skus: number; batches: number; snapshots: number
    salesFacts: number; inboundOrders: number; receiptRecords: number; shipments: number
    issues: number; connectors: number
  }
}

export async function getFoundationSummary(tenantId: string): Promise<FoundationSummary> {
  const [locations, skus, batches, snapshots, salesFacts, inboundOrders, receiptRecords, shipments, issues, connectors, marker] = await Promise.all([
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM locations WHERE tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM skus WHERE tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM batches b JOIN skus s ON s.id=b.sku_id WHERE s.tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM snapshots sn JOIN locations l ON l.id=sn.location_id WHERE l.tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM sales_facts WHERE tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM inbound_orders WHERE tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM receipt_records WHERE tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM shipments WHERE tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM issues WHERE tenant_id=?', [tenantId]),
    db.query<{ c: number }>('SELECT COUNT(*) AS c FROM connectors WHERE tenant_id=?', [tenantId]),
    db.query<{ created_at: string }>("SELECT created_at FROM org_seed_state WHERE tenant_id=? AND kind='initial-data'", [tenantId]),
  ])
  const n = (rows: Array<{ c: number }>) => Number(rows[0]?.c || 0)
  return {
    generatedAt: marker.length ? String(marker[0].created_at) : '',
    source: '系统自动生成',
    counts: {
      locations: n(locations), skus: n(skus), batches: n(batches), snapshots: n(snapshots),
      salesFacts: n(salesFacts), inboundOrders: n(inboundOrders), receiptRecords: n(receiptRecords),
      shipments: n(shipments), issues: n(issues), connectors: n(connectors),
    },
  }
}

export async function regenerateInitialData(actor: AuthUser): Promise<FoundationSummary> {
  const tenantId = actor.tenantId
  const [oldLocations, oldSkus] = await Promise.all([
    db.query<{ id: string; code: string | null; name: string }>('SELECT id,code,name FROM locations WHERE tenant_id=?', [tenantId]),
    db.query<{ id: string; code: string }>('SELECT id,code FROM skus WHERE tenant_id=?', [tenantId]),
  ])
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM import_files WHERE batch_id IN (SELECT id FROM import_batches WHERE tenant_id=?)', [tenantId])
    await tx.execute('DELETE FROM import_rows WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM import_batches WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM receipt_exceptions WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM receipt_records WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM inbound_orders WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM sales_facts WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM finance_metrics WHERE tenant_id=?', [tenantId])
    await tx.execute(`DELETE FROM snapshots WHERE location_id IN (SELECT id FROM locations WHERE tenant_id=?)
      OR sku_id IN (SELECT id FROM skus WHERE tenant_id=?)`, [tenantId, tenantId])
    await tx.execute('DELETE FROM batches WHERE sku_id IN (SELECT id FROM skus WHERE tenant_id=?)', [tenantId])
    await tx.execute('DELETE FROM tasks WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM solutions WHERE issue_id IN (SELECT id FROM issues WHERE tenant_id=?)', [tenantId])
    await tx.execute('DELETE FROM issues WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM shipments WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM data_recheck_diffs WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM recheck_snapshots WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM locations WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM skus WHERE tenant_id=?', [tenantId])
    await tx.execute("DELETE FROM org_seed_state WHERE tenant_id=? AND kind='p4-sim-v2'", [tenantId])
    await tx.execute('DELETE FROM raw_records WHERE tenant_id=?', [tenantId])
    await tx.execute('DELETE FROM connector_sync_runs WHERE tenant_id=?', [tenantId])
    await tx.execute("UPDATE connectors SET cursor='',last_sync_at=NULL,last_full_sync_at=NULL,last_error='' WHERE tenant_id=?", [tenantId])
  })
  await seedInitialBusinessData(tenantId)
  await seedFinanceFacts()
  await seedPlanningSimulation({ force: true, tenantId })
  // 重建 locations/skus 会产生新的内部 ID：同步修复内外编号绑定与组织节点引用，避免后续同步/组织树悬空。
  const [newLocations, newSkus, bindings, orgNodes] = await Promise.all([
    db.query<{ id: string; code: string | null; name: string }>('SELECT id,code,name FROM locations WHERE tenant_id=?', [tenantId]),
    db.query<{ id: string; code: string }>('SELECT id,code FROM skus WHERE tenant_id=?', [tenantId]),
    db.query<{ id: string; entity_type: string; internal_id: string }>('SELECT id,entity_type,internal_id FROM external_id_bindings WHERE tenant_id=?', [tenantId]),
    db.query<{ id: string; location_id: string }>("SELECT id,location_id FROM org_nodes WHERE tenant_id=? AND location_id<>''", [tenantId]),
  ])
  const oldLocById = new Map(oldLocations.map((loc) => [loc.id, loc]))
  const oldSkuById = new Map(oldSkus.map((sku) => [sku.id, sku]))
  const resolveLocation = (value: string): string | null => {
    if (newLocations.some((loc) => loc.id === value || (loc.code && loc.code === value) || loc.name === value)) return value
    const old = oldLocById.get(value)
    if (old) {
      const match = newLocations.find((loc) => (old.code && loc.code === old.code) || loc.name === old.name)
      if (match) return match.id
    }
    return null
  }
  const resolveSku = (value: string): string | null => {
    if (newSkus.some((sku) => sku.id === value || sku.code === value)) return value
    const old = oldSkuById.get(value)
    if (old) {
      const match = newSkus.find((sku) => sku.code === old.code)
      if (match) return match.id
    }
    return null
  }
  await db.transaction(async (tx) => {
    for (const binding of bindings) {
      if (binding.entity_type === 'location') {
        const next = resolveLocation(binding.internal_id)
        if (next && next !== binding.internal_id) await tx.execute('UPDATE external_id_bindings SET internal_id=?,updated_at=? WHERE id=?', [next, new Date().toISOString(), binding.id])
        else if (!next) await tx.execute('DELETE FROM external_id_bindings WHERE id=?', [binding.id])
      } else if (binding.entity_type === 'sku') {
        const next = resolveSku(binding.internal_id)
        if (next && next !== binding.internal_id) await tx.execute('UPDATE external_id_bindings SET internal_id=?,updated_at=? WHERE id=?', [next, new Date().toISOString(), binding.id])
        else if (!next) await tx.execute('DELETE FROM external_id_bindings WHERE id=?', [binding.id])
      }
    }
    for (const node of orgNodes) {
      const next = resolveLocation(node.location_id)
      if (next !== node.location_id) await tx.execute('UPDATE org_nodes SET location_id=?,updated_at=? WHERE id=?', [next || '', new Date().toISOString(), node.id])
    }
  })
  await markInitialData(tenantId)
  await audit(actor, 'foundation.initial_data.regenerate', `tenant/${tenantId}`)
  return getFoundationSummary(tenantId)
}
