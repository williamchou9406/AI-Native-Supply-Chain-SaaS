import { db } from '../../db'

export async function humanFieldGoods(tenantId: string, allowedLocationIds?: string[]) {
  const scopeSql = allowedLocationIds
    ? (allowedLocationIds.length ? ` AND location_id IN (${allowedLocationIds.map(() => '?').join(',')})` : ' AND 1=0')
    : ''
  const [locations, snapshots, issues] = await Promise.all([
    db.query(`SELECT id,name,type FROM locations WHERE tenant_id=?${allowedLocationIds ? (allowedLocationIds.length ? ` AND id IN (${allowedLocationIds.map(() => '?').join(',')})` : ' AND 1=0') : ''} LIMIT 20`,
    [tenantId, ...(allowedLocationIds || [])]),
    allowedLocationIds
      ? db.query(`SELECT sku_id,location_id,quantity,available,in_transit FROM snapshots WHERE 1=1${scopeSql} LIMIT 100`, allowedLocationIds)
      : db.query('SELECT sku_id,location_id,quantity,available,in_transit FROM snapshots WHERE sku_id IN (SELECT id FROM skus WHERE tenant_id=?) LIMIT 100', [tenantId]),
    db.query(`SELECT id,title,status,level,detected_at FROM issues WHERE tenant_id=?${scopeSql} ORDER BY detected_at DESC LIMIT 20`,
      [tenantId, ...(allowedLocationIds || [])]),
  ])
  return {
    people: { activeUsers: 1, roleScope: '当前用户权限范围' },
    fields: locations,
    goods: snapshots,
    changes: issues,
    synthetic: true,
  }
}
