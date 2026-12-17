import { db } from '../../db'
import { audit } from '../audit/auditService'
import { recordEvent } from '../memory/behaviorEventService'
import type { AuthUser } from '../../middleware/auth'
import type { RegionGroup } from './permissionTypes'
import { seedOnce } from './seedState'

/** 业务大区预设：热门城市覆盖，用户可自由修改或删除。 */
const PRESET_REGIONS: Array<{ name: string; description: string; cities: string[] }> = [
  { name: '华东', description: '江浙沪与安徽核心城市', cities: ['上海', '杭州', '南京', '苏州', '宁波', '合肥', '无锡', '常州'] },
  { name: '华南', description: '珠三角与海西核心城市', cities: ['广州', '深圳', '东莞', '佛山', '珠海', '中山', '厦门', '南宁'] },
  { name: '华北', description: '京津冀与山东核心城市', cities: ['北京', '天津', '石家庄', '青岛', '济南', '太原', '呼和浩特'] },
  { name: '华中', description: '长江中游核心城市', cities: ['武汉', '长沙', '郑州', '南昌', '宜昌', '洛阳'] },
  { name: '西南', description: '成渝与云贵核心城市', cities: ['成都', '重庆', '昆明', '贵阳', '绵阳', '大理'] },
  { name: '西北', description: '陕甘宁青新核心城市', cities: ['西安', '兰州', '银川', '西宁', '乌鲁木齐'] },
  { name: '东北', description: '辽吉黑核心城市', cities: ['沈阳', '大连', '长春', '哈尔滨', '鞍山'] },
]

interface GroupRow {
  id: string; tenant_id: string; name: string; description: string; sort_order: number
  hidden: number; created_at: string; updated_at: string
}
interface MemberRow { group_id: string; city_name: string }

function toGroup(row: GroupRow, cities: string[]): RegionGroup {
  return {
    id: row.id, tenantId: row.tenant_id, name: row.name, description: row.description,
    order: Number(row.sort_order) || 0, hidden: Number(row.hidden) === 1, cities,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

/** 列出大区，附带城市成员（两次查询）。首次访问时写入热门城市预设。 */
export async function listRegionGroups(tenantId: string): Promise<RegionGroup[]> {
  await seedOnce(tenantId, 'regions', async () => {
    const now = new Date().toISOString()
    await db.transaction(async (tx) => {
      for (const [index, preset] of PRESET_REGIONS.entries()) {
        const gid = crypto.randomUUID()
        await tx.execute(
          `INSERT OR IGNORE INTO region_groups(id,tenant_id,name,description,sort_order,hidden,created_at,updated_at)
           VALUES(?,?,?,?,?,0,?,?)`,
          [gid, tenantId, preset.name, preset.description, index, now, now],
        )
        const target = (await tx.query<{ id: string }>('SELECT id FROM region_groups WHERE tenant_id=? AND name=?', [tenantId, preset.name]))[0]
        if (!target) continue
        for (const city of preset.cities) {
          await tx.execute('INSERT OR IGNORE INTO region_members(id,tenant_id,group_id,city_name,created_at) VALUES(?,?,?,?,?)',
            [crypto.randomUUID(), tenantId, target.id, city, now])
        }
      }
    })
  })
  const rows = await db.query<GroupRow>('SELECT * FROM region_groups WHERE tenant_id=? ORDER BY sort_order,created_at', [tenantId])
  const members = await db.query<MemberRow>(
    `SELECT m.group_id,m.city_name FROM region_members m
     JOIN region_groups g ON g.id=m.group_id AND g.tenant_id=m.tenant_id
     WHERE m.tenant_id=? ORDER BY m.city_name`, [tenantId],
  )
  const byGroup = new Map<string, string[]>()
  for (const m of members) {
    const list = byGroup.get(m.group_id) || []
    list.push(m.city_name)
    byGroup.set(m.group_id, list)
  }
  return rows.map((row) => toGroup(row, byGroup.get(row.id) || []))
}

/** 新增或编辑自定义大区；名称在租户内唯一。 */
export async function saveRegionGroup(actor: AuthUser, input: {
  id?: string; name: string; description?: string; order?: number; hidden?: boolean; cities?: string[]
}): Promise<RegionGroup> {
  const now = new Date().toISOString()
  const dup = await db.query<{ id: string }>(
    'SELECT id FROM region_groups WHERE tenant_id=? AND name=? AND id<>?',
    [actor.tenantId, input.name, input.id || ''],
  )
  if (dup.length) throw new Error('大区名称已存在')
  let id = input.id || ''
  if (id) {
    const existing = (await db.query<{ id: string }>('SELECT id FROM region_groups WHERE id=? AND tenant_id=?', [id, actor.tenantId]))[0]
    if (!existing) throw new Error('大区不存在')
    await db.execute(
      'UPDATE region_groups SET name=?,description=?,sort_order=?,hidden=?,updated_at=? WHERE id=? AND tenant_id=?',
      [input.name, input.description ?? '', input.order ?? 0, input.hidden ? 1 : 0, now, id, actor.tenantId],
    )
  } else {
    id = crypto.randomUUID()
    await db.execute(
      `INSERT INTO region_groups(id,tenant_id,name,description,sort_order,hidden,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?)`,
      [id, actor.tenantId, input.name, input.description ?? '', input.order ?? 999, input.hidden ? 1 : 0, now, now],
    )
  }
  if (input.cities) await setRegionCities(actor, id, input.cities)
  await audit(actor, 'region.group.save', input.name)
  void recordEvent(actor, 'region.group.change', id, { summary: `维护业务大区「${input.name}」`, cities: input.cities?.length || 0 })
  return (await listRegionGroups(actor.tenantId)).find((g) => g.id === id)!
}

/** 全量替换某大区的城市成员（单事务，先删后插）。 */
export async function setRegionCities(actor: AuthUser, groupId: string, cities: string[]): Promise<RegionGroup> {
  const group = (await db.query<{ id: string; name: string }>('SELECT id,name FROM region_groups WHERE id=? AND tenant_id=?', [groupId, actor.tenantId]))[0]
  if (!group) throw new Error('大区不存在')
  const now = new Date().toISOString()
  const unique = [...new Set(cities.filter((c) => c.trim()))].slice(0, 500)
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM region_members WHERE tenant_id=? AND group_id=?', [actor.tenantId, groupId])
    for (const city of unique) {
      await tx.execute('INSERT INTO region_members(id,tenant_id,group_id,city_name,created_at) VALUES(?,?,?,?,?)',
        [crypto.randomUUID(), actor.tenantId, groupId, city, now])
    }
  })
  void recordEvent(actor, 'region.group.change', groupId, { summary: `调整大区「${group.name}」城市归类`, cities: unique.length })
  return (await listRegionGroups(actor.tenantId)).find((g) => g.id === groupId)!
}

export async function deleteRegionGroup(actor: AuthUser, id: string): Promise<void> {
  const group = (await db.query<{ name: string }>('SELECT name FROM region_groups WHERE id=? AND tenant_id=?', [id, actor.tenantId]))[0]
  if (!group) throw new Error('大区不存在')
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM region_members WHERE tenant_id=? AND group_id=?', [actor.tenantId, id])
    await tx.execute('DELETE FROM region_groups WHERE id=? AND tenant_id=?', [id, actor.tenantId])
  })
  await audit(actor, 'region.group.delete', group.name)
  void recordEvent(actor, 'region.group.change', id, { summary: `删除业务大区「${group.name}」` })
}

/** 批量设置大区排序与隐藏。 */
export async function reorderRegionGroups(actor: AuthUser, items: Array<{ id: string; order: number; hidden: boolean }>): Promise<RegionGroup[]> {
  await db.transaction(async (tx) => {
    for (const item of items) {
      await tx.execute('UPDATE region_groups SET sort_order=?,hidden=?,updated_at=? WHERE id=? AND tenant_id=?',
        [item.order, item.hidden ? 1 : 0, new Date().toISOString(), item.id, actor.tenantId])
    }
  })
  await audit(actor, 'region.group.reorder', `${items.length}`)
  return listRegionGroups(actor.tenantId)
}
