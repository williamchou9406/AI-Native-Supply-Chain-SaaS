import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { getFoundationSummary, regenerateInitialData, type FoundationSummary } from '../../api/foundation'
import { normalizeSummary } from './firstBatchSummary'
import { useUIStore } from '../../store/ui'
import { Notice, SectionCard } from '../../components/ui'

const ITEMS: Array<{ key: keyof FoundationSummary['counts']; label: string; unit: string }> = [
  { key: 'locations', label: '场地', unit: '个' },
  { key: 'skus', label: '商品', unit: '个' },
  { key: 'batches', label: '批次', unit: '个' },
  { key: 'snapshots', label: '库存快照', unit: '条' },
  { key: 'salesFacts', label: '销售事实', unit: '条' },
  { key: 'inboundOrders', label: '在途 / 采购单', unit: '条' },
  { key: 'receiptRecords', label: '收货记录', unit: '条' },
  { key: 'shipments', label: '运单', unit: '条' },
  { key: 'issues', label: '风险预警', unit: '条' },
  { key: 'connectors', label: '对接连接器', unit: '个' },
]

export default function FirstBatchCard() {
  const role = useUIStore((state) => state.currentUser?.role)
  const isAdmin = role === '系统管理员'
  const [summary, setSummary] = useState<FoundationSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn' | 'error'; text: string } | null>(null)

  const refresh = useCallback(async () => {
    try { setSummary(normalizeSummary(await getFoundationSummary())) } catch (error) {
      console.error('加载首批数据概况失败', error)
      setNotice({ kind: 'error', text: `加载首批数据概况失败：${error instanceof Error ? error.message : '未知错误'}` })
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const regenerate = async () => {
    if (confirmText.trim() !== '重新生成') {
      setNotice({ kind: 'warn', text: '请输入「重新生成」确认后再执行' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const next = normalizeSummary(await regenerateInitialData('重新生成'))
      if (!next) throw new Error('服务返回的数据概况格式无效')
      setSummary(next)
      setConfirmOpen(false)
      setConfirmText('')
      setNotice({ kind: 'ok', text: '✓ 首批全量数据已重新生成（账号、组织权限、门户配置与连接器配置已保留）' })
      window.dispatchEvent(new CustomEvent('connectors:updated'))
    } catch (error) {
      setNotice({ kind: 'error', text: `✗ 重新生成失败：${error instanceof Error ? error.message : '未知错误'}` })
    } finally { setBusy(false) }
  }

  return (
    <SectionCard
      id="settings-first-batch"
      title="首批全量数据"
      icon={<span aria-hidden="true">▤</span>}
      subtitle="仅限演示使用，正式环境请使用第三方对接方式。"
      actions={isAdmin ? (
        <button type="button" className="first-batch-regen-btn" onClick={() => setConfirmOpen((open) => !open)}>
          <RefreshCw size={13} aria-hidden="true" />
          重新生成初始数据
        </button>
      ) : <span className="chip">系统自动生成</span>}
    >
      <div className="first-batch-banner">
        <span className="first-batch-badge">✓ 已自动生成</span>
        <div>
          <b>{summary ? `${summary.source} · 共 ${Object.values(summary.counts).reduce((sum, value) => sum + value, 0)} 条业务数据` : loading ? '正在加载首批数据概况…' : '暂无数据概况'}</b>
          <small>{summary?.generatedAt ? `生成时间：${new Date(summary.generatedAt).toLocaleString('zh-CN', { hour12: false })}` : '首次启动时自动生成覆盖全部业态的初始数据'}</small>
        </div>
      </div>
      <div className="first-batch-grid">
        {ITEMS.map((item) => (
          <div key={item.key} className="first-batch-stat" data-stat={item.key}>
            <b>{summary ? Number(summary.counts[item.key] || 0).toLocaleString('zh-CN') : '—'}<small>{item.unit}</small></b>
            <span>{item.label}</span>
          </div>
        ))}
      </div>

      {confirmOpen && isAdmin && (
        <div className="first-batch-confirm" role="dialog" aria-label="确认重新生成初始数据">
          <div>
            <b>确认重新生成首批全量数据？</b>
            <p>将清空并重建当前租户的位置、商品、库存、销售、运单、预警等业务数据，并重置连接器游标；账号、组织权限、品牌门户与连接器配置会保留。请输入「重新生成」确认。</p>
          </div>
          <div className="first-batch-confirm-row">
            <input aria-label="重新生成确认输入" placeholder="请输入：重新生成" value={confirmText} onChange={(event) => setConfirmText(event.target.value)} />
            <button type="button" className="btn primary first-batch-confirm-btn" onClick={() => void regenerate()} disabled={busy}>
              {busy ? '生成中…' : '确认重新生成'}
            </button>
            <button type="button" className="btn ghost" onClick={() => { setConfirmOpen(false); setConfirmText('') }} disabled={busy}>取消</button>
          </div>
        </div>
      )}
      {notice && <div className="first-batch-notice"><Notice kind={notice.kind === 'ok' ? 'success' : notice.kind}>{notice.text}</Notice></div>}
    </SectionCard>
  )
}
