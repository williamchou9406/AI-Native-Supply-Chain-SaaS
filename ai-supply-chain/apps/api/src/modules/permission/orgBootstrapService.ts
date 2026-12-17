import { db } from '../../db'
import { recordEvent } from '../memory/behaviorEventService'
import type { AuthUser } from '../../middleware/auth'
import type { DataScope, OrgNodeKind } from './permissionTypes'

/** 依据现有场地与账号初始化一棵轻量组织树（仅首次、空树时调用）。 */
export async function bootstrapOrgTree(actor: AuthUser, locations: Array<{ id: string; name: string; type: string }>) {
  const now = new Date().toISOString()
  const users = await db.query<{ id: string; username: string; name: string }>('SELECT id,username,name FROM users WHERE tenant_id=?', [actor.tenantId])
  // 兼容历史库：早期账号 username 为空，按姓名兜底匹配
  const findUser = (key: string) => users.find((u) => u.username === key || u.name === key)?.id
  const findLoc = (name: string) => locations.find((l) => l.name === name)?.id || ''
  const ALL = ['region.view', 'region.manage', 'store.view', 'store.manage', 'people.view', 'people.manage', 'goods.view', 'goods.manage', 'metric.view', 'metric.manage']
  const OPS = ['region.view', 'store.view', 'people.view', 'goods.view', 'metric.view']
  const DEPT = ['store.view', 'people.view', 'goods.view', 'metric.view']
  const REGION = ['store.view', 'people.view', 'goods.view']
  const CITY = ['store.view', 'people.view']
  const STORE = ['store.view', 'goods.view']

  interface Spec {
    key: string; parent?: string; kind: OrgNodeKind; name: string; loc?: string
    primary?: string; deputy?: string; role: string; scope: DataScope; codes: string[]
  }
  // 演示环境：为决策层、部门、大区、城市、门店都预置负责人，便于直接看到组织关系
  const spec: Spec[] = [
    { key: 'top', kind: 'decision', name: '决策层', primary: 'admin', role: '系统管理员', scope: 'all', codes: ALL },
    { key: 'ops', parent: 'top', kind: 'department', name: '运营中心', primary: '张敏', role: '城市经理', scope: 'all', codes: ALL.filter((c) => !c.endsWith('.manage')) },
    { key: 'east', parent: 'ops', kind: 'region', name: '华东大区', primary: '李伟', role: '店长', scope: 'city', codes: OPS },
    { key: 'hz', parent: 'east', kind: 'city', name: '杭州市', primary: '张敏', role: '城市经理', scope: 'city', codes: REGION },
    { key: 'lxq', parent: 'hz', kind: 'store', name: '杭州龙翔桥店', loc: '杭州龙翔桥店', primary: '李伟', role: '店长', scope: 'store', codes: STORE },
    { key: 'front', parent: 'hz', kind: 'store', name: '前置仓·城东', loc: '前置仓·城东', scope: 'store', role: '店长', codes: STORE },
    { key: 'nb', parent: 'east', kind: 'city', name: '宁波市', scope: 'city', role: '城市经理', codes: CITY },
    { key: 'gl', parent: 'nb', kind: 'store', name: '宁波鼓楼店', loc: '宁波鼓楼店', scope: 'store', role: '店长', codes: STORE },
    { key: 'south', parent: 'ops', kind: 'region', name: '华南大区', primary: '陈刚', role: '仓库主管', scope: 'city', codes: OPS },
    { key: 'sz', parent: 'south', kind: 'city', name: '深圳市', primary: '王芳', role: '供应链计划', scope: 'city', codes: DEPT },
    { key: 'ns', parent: 'sz', kind: 'store', name: '深圳南山店', loc: '深圳南山店', scope: 'store', role: '店长', codes: STORE },
    { key: 'supply', parent: 'top', kind: 'department', name: '供应链中心', primary: '王芳', role: '供应链计划', scope: 'all', codes: ALL.filter((c) => !c.endsWith('manage')) },
    { key: 'hba', parent: 'supply', kind: 'store', name: '杭州仓A', loc: '杭州仓A', primary: '陈刚', role: '仓库主管', scope: 'store', codes: STORE },
  ]
  const idByKey = new Map<string, string>()
  await db.transaction(async (tx) => {
    for (const [index, item] of spec.entries()) {
      const id = crypto.randomUUID()
      idByKey.set(item.key, id)
      await tx.execute(
        `INSERT INTO org_nodes(id,tenant_id,parent_id,kind,name,sort_order,source,external_id,location_id,created_at,updated_at)
         VALUES(?,?,?,?,?,?, 'standard','',?,?,?)`,
        [id, actor.tenantId, item.parent ? idByKey.get(item.parent) || null : null, item.kind, item.name, index, findLoc(item.loc || ''), now, now],
      )
      for (const [role, username] of [['primary', item.primary], ['deputy', item.deputy]] as const) {
        const uid = findUser(username || '')
        if (!uid) continue
        await tx.execute(
          `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,permission_codes,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          [crypto.randomUUID(), actor.tenantId, id, uid, role === 'primary' ? 1 : 0, item.role, item.scope, '[]', JSON.stringify(item.codes), now, now],
        )
      }
    }
  })
  void recordEvent(actor, 'org.tree.bootstrap', 'root', { summary: '初始化分层组织树并预置演示负责人' })
}
