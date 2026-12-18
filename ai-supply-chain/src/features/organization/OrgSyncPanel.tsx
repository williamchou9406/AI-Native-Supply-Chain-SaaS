import { useState } from 'react'
import { Info, RefreshCw } from 'lucide-react'
import type { OrgNode, OaConnector, OaProvider } from './orgTypes'
import { syncOrg } from '../../api/organization'
import { SectionBlock } from './DashboardDetailDrawer'
import { Notice } from '../../components/ui'

const PROVIDER_ORDER: OaProvider[] = ['feishu', 'dingtalk', 'wecom', 'oss']
const PROVIDER_LABEL: Record<OaProvider, string> = { feishu: '飞书', dingtalk: '钉钉', wecom: '企业微信', oss: '其他办公系统' }
const KIND_LABEL: Record<string, string> = { department: '部门', role: '角色', member: '成员' }

export default function OrgSyncPanel({
  nodes, connectors, onChanged,
}: {
  nodes: OrgNode[]
  connectors: OaConnector[]
  onChanged: () => void
}) {
  const [provider, setProvider] = useState<OaProvider>('feishu')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; kind: 'success' | 'error' | 'info' } | null>(null)

  const connector = connectors.find((c) => c.provider === provider)
  const connected = connectors.filter((c) => c.status === 'connected')
  const visibleNodes = nodes.filter((n) => n.provider === provider)
  const counts = {
    department: visibleNodes.filter((n) => n.kind === 'department').length,
    role: visibleNodes.filter((n) => n.kind === 'role').length,
    member: visibleNodes.filter((n) => n.kind === 'member').length,
  }

  const doSync = async () => {
    if (!connector || connector.status !== 'connected') {
      setNote({ kind: 'error', text: `${PROVIDER_LABEL[provider]}尚未完成授权：请先在本页上方「办公系统授权中心」点击「发起授权」并完成回调，再回来同步。` })
      return
    }
    setBusy(true); setNote(null)
    try {
      const result = await syncOrg(provider)
      setNote({ kind: 'success', text: `同步完成：已获取 ${result.nodes.length} 个组织节点（部门 ${result.nodes.filter((n) => n.kind === 'department').length} / 角色 ${result.nodes.filter((n) => n.kind === 'role').length} / 成员 ${result.nodes.filter((n) => n.kind === 'member').length}）。` })
      onChanged()
    } catch (e) {
      console.error('组织同步失败', e)
      setNote({ kind: 'error', text: '同步失败，已保留上次组织快照，请稍后重试。' })
    } finally { setBusy(false) }
  }

  return (
    <SectionBlock title="组织同步（外部办公系统）" icon="🌳"
      extra={<span className="st mute">开发阶段：不对接真实第三方办公系统</span>}>
      <div className="org-sync-intro">
        <Info size={14} aria-hidden="true" />
        <div>
          <b>组织同步怎么用</b>
          <p>① 在「办公系统授权中心」完成某来源的演示授权；② 回到这里选择同一来源并点击「手动同步」，生成外部组织快照。若使用标准组织架构，请直接在组织架构图编辑节点，或使用下方「批量导入导出」（角色权限统一在权限矩阵配置，原「外部角色 → 本系统权限映射」已下线，避免两套映射冲突）。</p>
        </div>
      </div>

      <div className="org-sync-bar">
        <label>办公系统来源
          <select value={provider} onChange={(e) => { setProvider(e.target.value as OaProvider); setNote(null) }}>
            {PROVIDER_ORDER.map((p) => {
              const c = connectors.find((item) => item.provider === p)
              return <option key={p} value={p}>{PROVIDER_LABEL[p]}（{c?.status === 'connected' ? '已连接' : c?.status === 'authorizing' ? '授权中' : '未授权'}）</option>
            })}
          </select>
        </label>
        <button type="button" className="org-btn primary" disabled={busy} onClick={() => void doSync()}>
          <RefreshCw size={13} aria-hidden="true" /> {busy ? '同步中…' : '手动同步'}
        </button>
        <span className={`st ${connector?.status === 'connected' ? 'ok' : 'warn'}`}>
          {connector?.status === 'connected' ? `${PROVIDER_LABEL[provider]} 已授权 · 可同步` : `${PROVIDER_LABEL[provider]} 未授权 · 请先到 办公系统授权中心完成授权`}
        </span>
        {connected.length === 0 && <span className="st mute">当前尚无已连接办公系统</span>}
      </div>

      {note && <Notice kind={note.kind}>{note.text}</Notice>}

      {visibleNodes.length > 0 && (
        <div className="org-sync-summary">
          <span>快照节点 {visibleNodes.length} 个</span>
          <span>部门 {counts.department}</span>
          <span>角色 {counts.role}</span>
          <span>成员 {counts.member}</span>
        </div>
      )}
      <div className="tree org-tree-external">
        {visibleNodes.length === 0 && <div className="side-note">暂无该来源的组织快照。完成上方授权后点击「手动同步」即可生成。</div>}
        {visibleNodes.map((n) => (
          <div key={n.id} className={`node ${n.kind === 'member' ? 'l3' : n.kind === 'role' ? 'l2' : ''}`}>
            {n.kind === 'department' ? '🏢' : n.kind === 'role' ? '🎭' : '👤'} {n.externalName}
            <span className="st mute">{KIND_LABEL[n.kind] || n.kind}</span>
          </div>
        ))}
      </div>
      <div className="side-note">外部组织快照仅作参考，不会直接改变本系统角色权限；赋权请通过组织树拖拽、权限矩阵或批量导入完成。</div>
    </SectionBlock>
  )
}
