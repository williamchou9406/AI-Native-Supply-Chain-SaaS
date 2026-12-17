import { useState } from 'react'
import type { OrgNode, OrgMapping, OaConnector, OaProvider } from './orgTypes'
import { syncOrg, saveOrgMapping } from '../../api/organization'
import { SectionBlock } from './DashboardDetailDrawer'
import { ASSIGNABLE_ROLES } from './roleOptions'

const ROLES = ASSIGNABLE_ROLES

export default function OrgSyncPanel({
  nodes, mappings, connectors, onChanged,
}: {
  nodes: OrgNode[]
  mappings: OrgMapping[]
  connectors: OaConnector[]
  onChanged: () => void
}) {
  const [provider, setProvider] = useState<OaProvider>('feishu')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [mapRole, setMapRole] = useState('')
  const [mapInternal, setMapInternal] = useState(ROLES[0])
  const [mapScope, setMapScope] = useState('')

  const connected = connectors.filter((c) => c.status === 'connected')
  const visibleNodes = nodes.filter((n) => n.provider === provider)

  const doSync = async () => {
    const connector = connectors.find((c) => c.provider === provider)
    if (!connector || connector.status !== 'connected') { setNote('该 OA 尚未完成授权，请先在授权中心连接。'); return }
    setBusy(true); setNote('')
    try {
      const result = await syncOrg(provider)
      setNote(`同步完成：${result.nodes.length} 个组织节点。`)
      onChanged()
    } catch (e) { console.error('组织同步失败', e); setNote('同步失败，已保留上次组织快照。') }
    finally { setBusy(false) }
  }

  const doMap = async () => {
    if (!mapRole.trim()) { setNote('请填写外部角色名称。'); return }
    setBusy(true)
    try {
      await saveOrgMapping({ provider, externalRole: mapRole.trim(), internalRole: mapInternal, scope: mapScope.trim() })
      setNote(`已保存映射：${mapRole} → ${mapInternal}。`)
      setMapRole(''); setMapScope(''); onChanged()
    } catch (e) { console.error('保存映射失败', e); setNote('保存映射失败，请重试。') }
    finally { setBusy(false) }
  }

  return (
    <SectionBlock title="组织架构（外部同步）" icon="🌳"
      extra={<span className="st mute">标准架构请在组织架构图手动编辑或 Excel 导入</span>}>
      <div className="org-sync-bar">
        <label>OA 来源
          <select value={provider} onChange={(e) => setProvider(e.target.value as OaProvider)}>
            {(['feishu', 'dingtalk', 'wecom', 'oss'] as OaProvider[]).map((p) => (
              <option key={p} value={p}>{p === 'feishu' ? '飞书' : p === 'dingtalk' ? '钉钉' : p === 'wecom' ? '企业微信' : '其他 OA / OSS'}</option>
            ))}
          </select>
        </label>
        <button className="org-btn primary" disabled={busy} onClick={doSync}>手动同步</button>
        <span className="st mute">仅授权后可同步 · 保留外部组织原规则</span>
        {connected.length === 0 && <span className="st warn">尚无已连接 OA</span>}
      </div>
      {note && <div className="org-guide-note">{note}</div>}
      <div className="tree org-tree-external">
        {visibleNodes.length === 0 && <div className="side-note">暂无该来源的组织快照，请先授权并手动同步。</div>}
        {visibleNodes.map((n) => (
          <div key={n.id} className={`node ${n.kind === 'member' ? 'l3' : n.kind === 'role' ? 'l2' : ''}`}>
            {n.kind === 'department' ? '🏢' : n.kind === 'role' ? '🎭' : '👤'} {n.externalName}
            <span className="st mute">{n.kind === 'department' ? '部门' : n.kind === 'role' ? '角色' : '成员'}</span>
          </div>
        ))}
      </div>
      <div className="org-map-form">
        <div className="org-guide-title">外部角色 → 本系统权限映射（参与数据范围判定）</div>
        <input value={mapRole} onChange={(e) => setMapRole(e.target.value)} placeholder="外部角色名称，如 华东区经理" aria-label="外部角色名称" />
        <select value={mapInternal} onChange={(e) => setMapInternal(e.target.value)} aria-label="本系统角色">
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <input value={mapScope} onChange={(e) => setMapScope(e.target.value)} placeholder="数据范围，如 杭州市 / 全租户数据" aria-label="数据范围" />
        <button className="org-btn primary" disabled={busy} onClick={doMap}>保存映射</button>
      </div>
      <div className="org-map-list">
        {mappings.filter((m) => m.provider === provider).map((m) => (
          <div className="org-map-row" key={m.id}>
            <span>{m.externalRole}</span><span>→</span><b>{m.internalRole}</b><span className="st info">{m.scope || '默认范围'}</span>
          </div>
        ))}
      </div>
    </SectionBlock>
  )
}
