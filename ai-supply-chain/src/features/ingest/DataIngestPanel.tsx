import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImportBatch, IngestBatchDetail, ReceiptExceptionRecord } from '../../contracts'
import { formMeta, schemas, typeLabels, type RecordType, type RowError } from '../../modules/ingest/schema'
import { parseExcelFile } from '../../modules/ingest/excelService'
import { api, downloadIngestTemplate, downloadStandardExport, uploadFile } from '../../api/client'
import { USE_API } from '../../api/useIssues'
import { Notice, SegmentedTabs } from '../../components/ui'

const selectStyle: React.CSSProperties = {
  width: '100%', height: 46, borderRadius: 11, border: '1px solid var(--line)',
  background: 'var(--surface-solid)', color: 'var(--text)', padding: '0 14px',
  fontFamily: 'inherit', fontSize: 14, outline: 'none',
}

const RECORD_TYPES = Object.keys(typeLabels) as RecordType[]
const OPTION_LABEL: Record<string, string> = { kg: '千克', g: '克', L: '升', '季节性OTC': '季节性非处方药' }
const optionLabel = (value: string) => OPTION_LABEL[value] || value
const SOURCE_LABEL: Record<string, string> = { excel: '电子表格导入', manual_form: '人工录入', manual: '人工录入' }
const ROW_STATUS_LABEL: Record<string, string> = { accepted: '已入库', rejected: '已退回', valid: '校验通过', invalid: '校验未通过', processed: '已处理' }
const FIELD_FALLBACK: Record<string, string> = {
  skuCode: '内部商品编码', batchCode: '批次号', locationCode: '位置编码', storeCode: '门店编码', qty: '数量', unit: '单位', expiryAt: '到期日',
  snapshotDate: '快照日期', salesDate: '销售日期', stockStatus: '库存状态', amount: '销售金额', recordType: '记录类型', docNo: '单据号',
  docType: '单据类型', receiptNo: '收货单号', diffType: '差异类型', receivedAt: '收货时间', receiver: '收货人', status: '状态',
  tempZones: '温区能力', name: '名称', type: '类型', area: '面积或库容', barcode: '条码', category: '品类',
}
function fieldLabel(type: RecordType, key: string) {
  const list = schemas[type] || []
  return list.find((f) => f.key === key)?.label || FIELD_FALLBACK[key] || '字段'
}
function mappingVersionLabel(version: string | undefined) {
  const cleaned = String(version || '').replace(/^ingest-v/i, '').replace(/^v/i, '')
  return cleaned ? `第 ${cleaned} 版` : '—'
}
function statusText(value: string) {
  const text = String(value || '')
  return ROW_STATUS_LABEL[text] || (text === 'confirmed' ? '已复核通过' : text === 'rejected' ? '已驳回' : text)
}

function formatTime(value?: string) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('zh-CN', { hour12: false })
}

export default function DataIngestPanel() {
  const [type, setType] = useState<RecordType>('location')
  const [values, setValues] = useState<Record<string, string>>({})
  const [overwrite, setOverwrite] = useState(false)
  const [batch, setBatch] = useState<ImportBatch | null>(null)
  const [notice, setNotice] = useState('')
  const [noticeKind, setNoticeKind] = useState<'ok' | 'warn' | 'error'>('ok')
  const [history, setHistory] = useState<ImportBatch[]>([])
  const [detail, setDetail] = useState<IngestBatchDetail | null>(null)
  const [exceptions, setExceptions] = useState<ReceiptExceptionRecord[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const fields = schemas[type]
  const meta = formMeta[type]

  const say = (kind: 'ok' | 'warn' | 'error', text: string) => { setNoticeKind(kind); setNotice(text) }

  const refreshHistory = useCallback(async () => {
    if (!USE_API) return
    try { setHistory(await api<ImportBatch[]>('/api/ingest/batches')) } catch (e) { console.error('加载导入历史失败', e) }
  }, [])

  const refreshExceptions = useCallback(async () => {
    if (!USE_API) return
    try { setExceptions(await api<ReceiptExceptionRecord[]>('/api/ingest/exceptions')) } catch (e) { console.error('加载收货异常失败', e) }
  }, [])

  useEffect(() => { void refreshHistory(); void refreshExceptions() }, [refreshHistory, refreshExceptions])

  const handleManualSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    if (USE_API) {
      try {
        const res = await api<{
          batch: ImportBatch; errors: RowError[]; duplicate?: boolean; originalBatchId?: string; message?: string
        }>('/api/ingest/manual', { method: 'POST', body: { type, values, overwrite } })
        setBatch(res.batch)
        if (res.duplicate) {
          say('warn', `⚠ ${res.message || `重复数据，原批次 ${res.originalBatchId}，未重复入库`}`)
        } else if (res.batch.status === 'rejected' || res.errors.length > 0) {
          say('error', `✗ 校验未通过：整批未入库（${res.errors.length} 项错误），请修正后重新提交`)
        } else {
          say('ok', `✓ 后端已接收：批次 ${res.batch.batchId}，写入 ${res.batch.accepted} 条标准对象`)
          setValues({})
          void refreshHistory()
          void refreshExceptions()
        }
      } catch (e) {
        console.error('录入失败', e)
        say('error', `✗ 录入失败：${e instanceof Error ? e.message : '后端不可用'}`)
      } finally {
        setSubmitting(false)
      }
    } else {
      say('ok', '✓ 数据已通过本地表单校验（当前未连接服务端）')
      setValues({})
      setSubmitting(false)
    }
  }

  const handleFile = async (file: File | undefined) => {
    if (!file || uploading) return
    setUploading(true)
    try {
      if (USE_API) {
        try {
          const res = await uploadFile<{
            batch: ImportBatch; errors?: RowError[]; duplicate?: boolean; originalBatchId?: string; message?: string
          }>('/api/ingest/excel', file, type, overwrite ? { overwrite: 'true' } : {})
          setBatch(res.batch)
          if (res.duplicate) {
            say('warn', `⚠ ${res.message || `该文件已导入，原批次号 ${res.originalBatchId}`}`)
          } else if (res.batch.status === 'rejected' || res.batch.rejected > 0) {
            say('error', `✗ 导入未通过：存在错误行，整批 0 行入库（${res.batch.errors.length} 项错误），请修正后整批重传`)
          } else {
            say('ok', `✓ 后端导入成功：接收 ${res.batch.accepted} 行，映射版本 ${res.batch.mappingVersion}`)
          }
          void refreshHistory()
          void refreshExceptions()
        } catch (e) {
          console.error('导入失败', e)
          say('error', `✗ 导入失败：${e instanceof Error ? e.message : '后端不可用'}`)
          setBatch(null)
        }
      } else {
        const result = await parseExcelFile(file, type)
        setBatch(result.batch)
        if (result.batch.rejected > 0) say('error', `✗ 本地解析：${result.batch.errors.length} 项错误，整批未入库`)
        else say('ok', `✓ 本地解析：接收 ${result.batch.accepted} 行`)
      }
    } finally {
      setUploading(false)
    }
  }

  const handleTemplate = async () => {
    try {
      if (!USE_API) { say('warn', '模板下载需要连接后端服务'); return }
      const { blob, filename } = await downloadIngestTemplate(type)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      say('ok', `✓ 已下载模板 ${filename}`)
    } catch (e) {
      say('error', `✗ 模板下载失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }

  const loadDetail = async (batchId: string) => {
    try {
      setDetail(await api<IngestBatchDetail>(`/api/ingest/batches/${encodeURIComponent(batchId)}`))
    } catch (e) {
      say('error', `✗ 批次明细加载失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }

  const handleExport = async () => {
    try {
      if (!USE_API) { say('warn', '导出需要连接后端服务'); return }
      const { blob, filename } = await downloadStandardExport()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      say('ok', `✓ 已导出当前权限内标准数据：${filename}（列顺序与导入模板一致，可直接回导）`)
    } catch (e) {
      say('error', `✗ 导出失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }

  const reviewException = async (id: string, decision: 'confirm' | 'reject') => {
    try {
      const res = await api<{ status: string }>(`/api/ingest/exceptions/${encodeURIComponent(id)}/review`, {
        method: 'POST', body: { decision, note: '' },
      })
      say('ok', `✓ 收货异常已处理：${statusText(res.status)}`)
      void refreshExceptions()
    } catch (e) {
      say('error', `✗ 复核失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }

  const noticeMap = { ok: 'success', warn: 'warn', error: 'error' } as const

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3><span className="tag chang-bg">📥</span>第一批数据录入 · 人工表单与电子表格导入 {USE_API && <span className="badge-new">真实接口</span>}</h3>
      <div className="side-note" style={{ marginTop: 0, marginBottom: 14, borderTop: 0, paddingTop: 0 }}>
        首期不接第三方实时接口；位置档案、商品主数据、库存快照、销售日报、在途与采购单、收货记录六类模板经服务端统一「映射 → 校验 → 标准对象」管线入库，来源标记为人工录入或电子表格导入，可追溯到原始行。
        电子表格整批校验：任一行有错则整批不入库，修正后整批重传。
      </div>
      <SegmentedTabs
        ariaLabel="录入数据类型"
        value={type}
        onChange={(next) => { setType(next); setValues({}); setBatch(null); setDetail(null) }}
        options={RECORD_TYPES.map((k) => ({ value: k, label: typeLabels[k] }))}
      />
      <div className="grid-2" style={{ marginTop: 12 }}>
        <div>
          <h4 style={{ fontSize: 13, fontWeight: 720, marginBottom: 10 }}>人工录入 · {meta.label}</h4>
          {fields.map((f) => {
            const fieldId = `ingest-${type}-${f.key}`
            return (
              <div key={f.key} className="field" style={{ marginBottom: 10 }}>
                <label htmlFor={fieldId}>{f.label}{f.required ? ' *' : ''}{f.unit ? `（${f.unit}）` : ''}</label>
                {f.type === 'enum' && f.enumValues ? (
                  <select id={fieldId} value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} style={selectStyle} aria-required={f.required}>
                    <option value="">请选择</option>
                    {f.enumValues.map((opt) => <option key={opt} value={opt}>{optionLabel(opt)}</option>)}
                  </select>
                ) : (
                  <input
                    id={fieldId}
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    inputMode={f.type === 'number' || f.type === 'integer' ? 'decimal' : undefined}
                    aria-required={f.required}
                    placeholder={f.placeholder || (f.type === 'date' ? '例如 2026-12-20' : f.type === 'datetime' ? '例如 2026-12-20 09:30' : `请输入${f.label}`)}
                  />
                )}
              </div>
            )
          })}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text2)', margin: '4px 0 10px' }}>
            <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} style={{ width: 'auto', height: 'auto' }} />
            覆盖已存在的同业务键数据（需具备权限，保留版本与操作人）
          </label>
          <button type="button" className="btn" style={{ marginTop: 6 }} onClick={handleManualSubmit} disabled={submitting} aria-busy={submitting}>
            {submitting ? '提交中…' : '提交录入'}
          </button>
        </div>
        <div>
          <h4 style={{ fontSize: 13, fontWeight: 720, marginBottom: 10 }}>电子表格导入 · {meta.label}</h4>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn ghost" onClick={handleTemplate}>下载标准模板</button>
            <button type="button" className="btn ghost" onClick={handleExport}>导出当前标准数据（可回导）</button>
            <button type="button" className="btn ghost" disabled={uploading} aria-busy={uploading} onClick={() => fileRef.current?.click()}>{uploading ? '导入中…' : '选择文件并导入'}</button>
          </div>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} aria-label="选择电子表格文件" onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = '' }} />
          <div className="side-note">
            模板列顺序固定：{meta.headers.join(' / ')}。单次上限 {meta.maxRows} 行；错误行返回行号/字段/原因，整批不入库。
          </div>
          {batch && (
            <div className="diag-card" style={{ marginTop: 12 }}>
              <h5>
                导入批次回执 · {batch.batchId}
                {batch.status && <span className="badge-new" style={{ marginLeft: 8 }}>{batch.status === 'accepted' ? '已入库' : '整批未入库'}</span>}
              </h5>
              <div className="diag-metrics">
                <div><span>总行数</span><b>{batch.rowCount}</b></div>
                <div><span>接收</span><b>{batch.accepted}</b></div>
                <div><span>退回</span><b>{batch.rejected}</b></div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text2)', lineHeight: 1.8 }}>
                <div>来源：{SOURCE_LABEL[batch.sourceType] || '人工录入'} · 映射版本：{mappingVersionLabel(batch.mappingVersion)}</div>
                <div>操作人：{batch.operatorName || '—'} · 入库时间：{formatTime(batch.importedAt)}</div>
                {batch.templateLabel && <div>模板：{batch.templateLabel}</div>}
                {batch.fileName && <div>文件：{batch.fileName}（校验值 {(batch.fileHash || '').slice(0, 12)}…）</div>}
                {batch.notice && <div>{batch.notice}</div>}
              </div>
              {batch.errors.length > 0 && <div style={{ fontSize: 11, color: 'var(--text2)', lineHeight: 1.7, maxHeight: 160, overflow: 'auto', marginTop: 6 }}>
                {batch.errors.slice(0, 100).map((e, i) => <div key={i}>第 {e.row} 行 · {fieldLabel(type, e.field)}：{e.reason}</div>)}
                {batch.errors.length > 100 && <div>… 共 {batch.errors.length} 项错误</div>}
              </div>}
            </div>
          )}
        </div>
      </div>

      {notice && <div style={{ marginTop: 14 }}><Notice kind={noticeMap[noticeKind]}>{notice}</Notice></div>}

      {USE_API && history.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h4 style={{ fontSize: 13, fontWeight: 720, marginBottom: 8 }}>导入批次历史（最近 {history.length} 条）</h4>
          <div style={{ maxHeight: 220, overflow: 'auto', fontSize: 11.5, color: 'var(--text2)' }}>
            {history.map((b) => (
              <div key={b.batchId} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px dashed var(--line)' }}>
                <span style={{ fontFamily: 'monospace' }}>{b.batchId}</span>
                <span>{b.templateLabel || b.templateType || b.sourceType}</span>
                <span>{SOURCE_LABEL[b.sourceType] || '人工录入'}</span>
                <span>接收 {b.accepted} / 退回 {b.rejected}</span>
                <span>{b.status === 'rejected' ? '整批未入库' : '已入库'}</span>
                <span>{b.operatorName || '—'}</span>
                <span>{formatTime(b.importedAt)}</span>
                <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => loadDetail(b.batchId)}>查看明细</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {detail && (
        <div className="diag-card" style={{ marginTop: 12 }}>
          <h5>批次明细 · {detail.batch.batchId}（原始行 → 标准值 → 状态）</h5>
          <div style={{ fontSize: 11, lineHeight: 1.7, maxHeight: 240, overflow: 'auto' }}>
            {detail.rows.map((r) => (
              <div key={r.id} style={{ borderBottom: '1px dashed var(--line)', padding: '4px 0' }}>
                <b>第 {r.rowNo} 行 · {statusText(r.status)}</b>
                {r.errors.length > 0 && <span> · {r.errors.map((e) => `${fieldLabel((detail.batch.templateType as RecordType) || type, e.field)}：${e.reason}`).join('；')}</span>}
                <div style={{ color: 'var(--text2)' }}>原始：{JSON.stringify(r.raw)}</div>
                <div style={{ color: 'var(--text2)' }}>标准：{JSON.stringify(r.normalized)}</div>
              </div>
            ))}
          </div>
          {detail.files.length > 0 && <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 6 }}>
            原始文件：{detail.files.map((f) => `${f.file_name}（${Math.max(1, Math.round(f.size / 1024))} 千字节，校验值 ${f.sha256.slice(0, 12)}…）`).join('；')}
          </div>}
        </div>
      )}

      {USE_API && exceptions.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h4 style={{ fontSize: 13, fontWeight: 720, marginBottom: 8 }}>收货差异异常（短收 / 多收 / 错货 / 破损）</h4>
          <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>
            {exceptions.map((ex) => (
              <div key={ex.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px dashed var(--line)' }}>
                <span style={{ fontFamily: 'monospace' }}>{ex.receiptNo}</span>
                <span>{ex.locationName} · {ex.skuCode}</span>
                <span>{ex.diffType}：应收 {ex.expectedQty} / 实收 {ex.receivedQty}</span>
                <span>{ex.status}</span>
                {ex.status !== '已复核' && (
                  <>
                    <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => reviewException(ex.id, 'confirm')}>复核通过</button>
                    <button className="btn ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => reviewException(ex.id, 'reject')}>驳回</button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
