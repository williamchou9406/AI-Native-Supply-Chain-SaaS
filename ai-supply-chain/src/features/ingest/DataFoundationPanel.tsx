import { useCallback, useEffect, useState } from 'react'
import { api } from '../../api/client'
import { USE_API } from '../../api/useIssues'
import { useUIStore } from '../../store/ui'
import { Notice } from '../../components/ui'

interface ConnectorView {
  id: string; name: string; domain: string; vendor: string; protocol: string; environment: string
  status: string; cursor: string; enabled: boolean; lastSyncAt: string; lastFullSyncAt: string; lastError: string
  rawCount: number; pendingCount: number; rejectedCount: number
}
interface FieldMapping { id: string; objectType: string; externalField: string; internalField: string; transform: string }
interface ValueMapping { id: string; objectType: string; fieldName: string; externalValue: string; internalValue: string }
interface Binding { id: string; entityType: string; externalId: string; internalId: string }
interface MappingVersion { id: string; objectType: string; version: string; operatorName: string; note: string; createdAt: string }
interface Mappings { fieldMappings: FieldMapping[]; valueMappings: ValueMapping[]; bindings: Binding[]; versions: MappingVersion[] }
interface RawRecord { id: string; objectType: string; externalId: string; eventId: string; status: string; error: string; receivedAt: string; payload: string }
interface RecheckDiff {
  id: string; objectType: string; objectKey: string; diffType: string; status: string
  before: Record<string, unknown> | null; after: Record<string, unknown> | null
  createdAt: string; resolvedBy: string
}

const inputStyle: React.CSSProperties = {
  border: '1px solid var(--line)', borderRadius: 8, padding: '5px 8px', background: 'var(--surface-solid)',
  color: 'var(--text)', fontSize: 11.5, fontFamily: 'inherit', minWidth: 90,
}
const VENDORS = ['wms-a', 'wms-b', 'pos-a', 'tms-a', 'custom-x']
const DOMAINS = ['wms', 'pos', 'tms', 'erp', 'device', 'payment', 'oa']
const PROTOCOLS = ['mcp', 'api', 'webhook', 'file', 'sdk']
const DIFF_LABEL: Record<string, string> = { added: '新增', changed: '变更', missing: '遗漏' }
const DOMAIN_LABEL: Record<string, string> = { wms: '仓储系统', pos: '收银系统', tms: '运输系统', erp: '企业资源系统', device: '物联设备', payment: '支付系统', oa: '办公系统' }
const VENDOR_LABEL: Record<string, string> = { 'wms-a': '仓储连接器甲', 'wms-b': '仓储连接器乙', 'pos-a': '收银连接器甲', 'tms-a': '运输连接器甲', 'custom-x': '自定义连接器' }
const PROTOCOL_LABEL: Record<string, string> = { mcp: '模型上下文协议', api: '标准接口', webhook: '回调通知', file: '批量文件', sdk: '开发包' }
const ENV_LABEL: Record<string, string> = { sandbox: '沙箱', production: '生产', prod: '生产', test: '测试' }
const ENTITY_LABEL: Record<string, string> = { location: '位置', sku: '商品', inbound: '入库单', supplier: '供应商' }
const OBJECT_LABEL: Record<string, string> = { inventory: '库存', sales: '销售', inbound: '入库单', product: '商品', location: '位置', receipt: '收货' }
const TRANSFORM_LABEL: Record<string, string> = { direct: '直接映射', trim: '去除空格', uppercase: '转为大写', lowercase: '转为小写', unit_convert: '单位换算', date_format: '日期格式化' }
const RAW_STATUS_LABEL: Record<string, string> = { processed: '已处理', rejected: '已拒绝', failed: '失败', pending: '待处理' }
const labelOf = (map: Record<string, string>, value: string) => map[value] || '其他'

export default function DataFoundationPanel() {
  const role = useUIStore((s) => s.currentUser?.role)
  const isAdmin = role === '系统管理员'
  const canRecheck = isAdmin || role === '城市经理' || role === '供应链计划'
  const [connectors, setConnectors] = useState<ConnectorView[]>([])
  const [diffs, setDiffs] = useState<RecheckDiff[]>([])
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({ name: '', domain: 'wms', vendor: 'wms-a', protocol: 'mcp', environment: 'sandbox' })
  const [selected, setSelected] = useState('')
  const [mappings, setMappings] = useState<Mappings | null>(null)
  const [raw, setRaw] = useState<RawRecord[]>([])
  const [binding, setBinding] = useState({ entityType: 'location', externalId: '', internalId: '' })
  const [versionType, setVersionType] = useState('inventory')

  const refreshConnectors = useCallback(async () => {
    if (!USE_API || !isAdmin) return
    try { setConnectors(await api<ConnectorView[]>('/api/connectors')) } catch (e) { console.error('加载连接器失败', e) }
  }, [isAdmin])

  const refreshDiffs = useCallback(async () => {
    if (!USE_API || !canRecheck) return
    try { setDiffs(await api<RecheckDiff[]>('/api/recheck/diffs?status=pending')) } catch (e) { console.error('加载复核差异失败', e) }
  }, [canRecheck])

  useEffect(() => { void refreshConnectors(); void refreshDiffs() }, [refreshConnectors, refreshDiffs])

  const say = (text: string) => setNotice(text)

  const createConnector = async () => {
    try {
      await api('/api/connectors', { method: 'POST', body: form })
      say(`✓ 已创建沙箱连接器 ${form.name}（${labelOf(VENDOR_LABEL, form.vendor)}）`)
      setForm({ ...form, name: '' })
      void refreshConnectors()
    } catch (e) { say(`✗ 创建失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const syncConnector = async (id: string, mode: 'incremental' | 'full') => {
    try {
      const res = await api<{ fetched: number; accepted: number; rejected: number; skipped: number; cursor: string }>(
        `/api/connectors/${encodeURIComponent(id)}/sync`, { method: 'POST', body: { mode } },
      )
      say(`✓ ${mode === 'full' ? '全量' : '增量'}同步完成：拉取 ${res.fetched}，入库 ${res.accepted}，拒绝 ${res.rejected}，幂等跳过 ${res.skipped}，游标 ${res.cursor || '—'}`)
      void refreshConnectors()
    } catch (e) { say(`✗ 同步失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const removeConnector = async (id: string) => {
    try {
      await api(`/api/connectors/${encodeURIComponent(id)}`, { method: 'DELETE' })
      say('✓ 连接器已删除')
      if (selected === id) { setSelected(''); setMappings(null); setRaw([]) }
      void refreshConnectors()
    } catch (e) { say(`✗ 删除失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const openMappings = async (id: string) => {
    try {
      setSelected(id)
      setMappings(await api<Mappings>(`/api/connectors/${encodeURIComponent(id)}/mappings`))
      setRaw([])
    } catch (e) { say(`✗ 加载映射失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const loadRaw = async (id: string) => {
    try {
      setRaw(await api<RawRecord[]>(`/api/connectors/${encodeURIComponent(id)}/raw`))
      setSelected(id)
    } catch (e) { say(`✗ 加载原始记录失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const saveVersion = async (id: string) => {
    try {
      const res = await api<{ version: string }>(`/api/connectors/${encodeURIComponent(id)}/mapping-versions`, {
        method: 'POST', body: { objectType: versionType, note: '' },
      })
      say(`✓ 已保存映射版本 ${res.version}`)
      void openMappings(id)
    } catch (e) { say(`✗ 保存版本失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const rollbackVersion = async (id: string, versionId: string) => {
    try {
      const res = await api<{ version: string }>(`/api/connectors/${encodeURIComponent(id)}/mapping-versions/${encodeURIComponent(versionId)}/rollback`, {
        method: 'POST', body: {},
      })
      say(`✓ 已回滚到映射版本 ${res.version}`)
      void openMappings(id)
    } catch (e) { say(`✗ 回滚失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const addBinding = async (id: string) => {
    try {
      await api(`/api/connectors/${encodeURIComponent(id)}/bindings`, { method: 'POST', body: binding })
      say(`✓ 已绑定 ${labelOf(ENTITY_LABEL, binding.entityType)}：${binding.externalId} → ${binding.internalId}`)
      setBinding({ ...binding, externalId: '', internalId: '' })
      void openMappings(id)
    } catch (e) { say(`✗ 绑定失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const runRecheck = async () => {
    try {
      const res = await api<{ created: number; added: number; changed: number; missing: number; baseline: boolean }>('/api/recheck/run', { method: 'POST', body: {} })
      say(res.baseline ? '✓ 已建立全量复核基线' : `✓ 全量复核完成：新增 ${res.added}，变更 ${res.changed}，遗漏 ${res.missing}`)
      void refreshDiffs()
    } catch (e) { say(`✗ 全量复核失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  const resolveDiff = async (id: string, decision: 'confirm' | 'reject') => {
    try {
      const res = await api<{ status: string }>(`/api/recheck/diffs/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { decision, note: '' } })
      say(`✓ 差异已处理：${res.status}`)
      void refreshDiffs()
    } catch (e) { say(`✗ 处理失败：${e instanceof Error ? e.message : '未知错误'}`) }
  }

  if (!USE_API || !canRecheck) return null

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3><span className="tag ren-bg">🔗</span>数据底座 · 沙箱连接器与全量复核</h3>
      <div className="side-note" style={{ marginTop: 0 }}>
        第三方字段只存在原始区与映射层；同步规则：每分钟增量（游标 + 事件 编号幂等）、每日 01:00 全量同步/复核；差异只进入人工确认队列，不自动覆盖。
      </div>

      {isAdmin && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
            <input style={inputStyle} aria-label="连接器名称" placeholder="连接器名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select style={inputStyle} aria-label="连接器领域" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })}>
              {DOMAINS.map((d) => <option key={d} value={d}>{labelOf(DOMAIN_LABEL, d)}</option>)}
            </select>
            <select style={inputStyle} aria-label="连接器厂商" value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })}>
              {VENDORS.map((v) => <option key={v} value={v}>{labelOf(VENDOR_LABEL, v)}</option>)}
            </select>
            <select style={inputStyle} aria-label="连接器协议" value={form.protocol} onChange={(e) => setForm({ ...form, protocol: e.target.value })}>
              {PROTOCOLS.map((p) => <option key={p} value={p}>{labelOf(PROTOCOL_LABEL, p)}</option>)}
            </select>
            <button type="button" className="btn ghost" style={{ padding: '4px 10px', fontSize: 12 }} onClick={createConnector}>新增沙箱连接器</button>
          </div>

          {connectors.length > 0 && (
            <div style={{ marginTop: 12, fontSize: 11.5, color: 'var(--text2)' }}>
              {connectors.map((c) => (
                <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px dashed var(--line)' }}>
                  <b style={{ color: 'var(--text)' }}>{c.name}</b>
                  <span>{labelOf(VENDOR_LABEL, c.vendor)} · {labelOf(DOMAIN_LABEL, c.domain)} · {labelOf(PROTOCOL_LABEL, c.protocol)} · {labelOf(ENV_LABEL, c.environment)}</span>
                  <span>原始 {c.rawCount} / 拒绝 {c.rejectedCount}</span>
                  <span>{c.enabled ? '启用' : '停用'}</span>
                  <span>最近同步：{c.lastSyncAt ? new Date(c.lastSyncAt).toLocaleString('zh-CN', { hour12: false }) : '—'}</span>
                  {c.lastError && <span style={{ color: 'var(--bad)' }}>错误：{c.lastError}</span>}
                  <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => syncConnector(c.id, 'incremental')}>增量同步</button>
                  <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => syncConnector(c.id, 'full')}>全量同步</button>
                  <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => openMappings(c.id)}>映射</button>
                  <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => loadRaw(c.id)}>原始记录</button>
                  <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => removeConnector(c.id)}>删除</button>
                </div>
              ))}
            </div>
          )}

          {selected && mappings && (
            <details className="diag-card" open style={{ marginTop: 12 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 720, fontSize: 12 }}>映射与桥连 · 当前连接器</summary>
              <div style={{ fontSize: 11, color: 'var(--text2)', lineHeight: 1.8 }}>
                <div><b>字段映射（{mappings.fieldMappings.length}）</b></div>
                {mappings.fieldMappings.slice(0, 30).map((f) => (
                  <div key={f.id}>{labelOf(OBJECT_LABEL, f.objectType)}：{f.externalField} → {f.internalField}（{labelOf(TRANSFORM_LABEL, f.transform)}）</div>
                ))}
                <div style={{ marginTop: 6 }}><b>值映射（{mappings.valueMappings.length}）</b></div>
                {mappings.valueMappings.slice(0, 20).map((v) => (
                  <div key={v.id}>{labelOf(OBJECT_LABEL, v.objectType)} · {v.fieldName}：{v.externalValue} → {v.internalValue}</div>
                ))}
                <div style={{ marginTop: 6 }}><b>内外编号绑定（{mappings.bindings.length}）</b></div>
                {mappings.bindings.map((b) => (
                  <div key={b.id}>{labelOf(ENTITY_LABEL, b.entityType)}：{b.externalId} → {b.internalId}</div>
                ))}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                  <select style={inputStyle} aria-label="绑定对象类型" value={binding.entityType} onChange={(e) => setBinding({ ...binding, entityType: e.target.value })}>
                    {['location', 'sku', 'inbound', 'supplier'].map((t) => <option key={t} value={t}>{labelOf(ENTITY_LABEL, t)}</option>)}
                  </select>
                  <input style={inputStyle} aria-label="外部编号" placeholder="外部编号" value={binding.externalId} onChange={(e) => setBinding({ ...binding, externalId: e.target.value })} />
                  <input style={inputStyle} aria-label="内部编号 或编码" placeholder="内部编号 / 编码" value={binding.internalId} onChange={(e) => setBinding({ ...binding, internalId: e.target.value })} />
                  <button type="button" className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => addBinding(selected)}>新增绑定</button>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
                  <select style={inputStyle} aria-label="映射版本对象类型" value={versionType} onChange={(e) => setVersionType(e.target.value)}>
                    {['inventory', 'sales', 'inbound', 'product', 'location', 'receipt'].map((t) => <option key={t} value={t}>{labelOf(OBJECT_LABEL, t)}</option>)}
                  </select>
                  <button type="button" className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => saveVersion(selected)}>保存映射版本</button>
                  {mappings.versions.slice(0, 5).map((v) => (
                    <span key={v.id}>{labelOf(OBJECT_LABEL, v.objectType)} / {v.version}（{v.operatorName}）
                      <button type="button" className="btn ghost" style={{ padding: '1px 6px', fontSize: 10, marginLeft: 4 }} onClick={() => rollbackVersion(selected, v.id)}>回滚</button>
                    </span>
                  ))}
                </div>
              </div>
            </details>
          )}

          {raw.length > 0 && (
            <details className="diag-card" open style={{ marginTop: 12 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 720, fontSize: 12 }}>原始记录（{raw.length}）· 厂商字段仅存在于此</summary>
              <div style={{ fontSize: 11, lineHeight: 1.7, maxHeight: 200, overflow: 'auto' }}>
                {raw.slice(0, 30).map((r) => (
                  <div key={r.id} style={{ borderBottom: '1px dashed var(--line)', padding: '3px 0' }}>
                    <b>{labelOf(OBJECT_LABEL, r.objectType)}</b> · {r.eventId} · {RAW_STATUS_LABEL[r.status] || '待处理'}
                    {r.error && <span style={{ color: 'var(--bad)' }}> · {r.error}</span>}
                    <div style={{ color: 'var(--text2)' }}>{r.payload}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}

      <div style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <h4 style={{ fontSize: 13, fontWeight: 720 }}>每日全量复核 · 待确认差异（{diffs.length}）</h4>
          {isAdmin && <button className="btn ghost" style={{ padding: '3px 10px', fontSize: 11.5 }} onClick={runRecheck}>立即运行全量复核</button>}
        </div>
        {diffs.length === 0 && <div className="side-note">暂无待确认差异。每日 01:00 自动执行全量同步/复核，差异进入此处等待人工确认。</div>}
        {diffs.length > 0 && (
          <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 6 }}>
            {diffs.slice(0, 30).map((d) => (
              <div key={d.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '5px 0', borderBottom: '1px dashed var(--line)' }}>
                <span>{labelOf(OBJECT_LABEL, d.objectType)}</span>
                <span style={{ fontFamily: 'monospace' }}>{d.objectKey}</span>
                <b>{DIFF_LABEL[d.diffType] || d.diffType}</b>
                <span style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {JSON.stringify(d.after ?? d.before ?? {})}
                </span>
                <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => resolveDiff(d.id, 'confirm')}>确认</button>
                <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => resolveDiff(d.id, 'reject')}>驳回</button>
              </div>
            ))}
          </div>
        )}
      </div>

      {notice && <div style={{ marginTop: 12 }}><Notice kind="info">{notice}</Notice></div>}
    </div>
  )
}
