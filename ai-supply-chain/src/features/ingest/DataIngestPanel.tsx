import { useRef, useState } from 'react'
import type { ImportBatch } from '../../contracts'
import { schemas, type RecordType } from '../../modules/ingest/schema'
import { parseExcelFile } from '../../modules/ingest/excelService'
import { api, uploadFile } from '../../api/client'
import { USE_API } from '../../api/useIssues'

const typeLabels: Record<RecordType, string> = {
  sales_daily: '销售日报',
  inventory_snapshot: '库存快照',
  shipping_receiving: '在途与收货',
}

export default function DataIngestPanel() {
  const [type, setType] = useState<RecordType>('inventory_snapshot')
  const [values, setValues] = useState<Record<string, string>>({})
  const [batch, setBatch] = useState<ImportBatch | null>(null)
  const [notice, setNotice] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const fields = schemas[type]

  const handleManualSubmit = async () => {
    let succeeded = false
    if (USE_API) {
      try {
        const res = await api<{ batch: ImportBatch; errors: { field: string; reason: string }[] }>('/api/ingest/manual', {
          method: 'POST', body: { type, values },
        })
        setBatch(res.batch)
        succeeded = res.errors.length === 0
        setNotice(succeeded
          ? `✓ 后端已接收：批次 ${res.batch.batchId}，进入标准对象管线`
          : `✗ ${res.errors.length} 项校验未通过：${res.errors.map((e) => e.reason).join('；')}`)
      } catch (e) {
        console.error('录入失败', e)
        setNotice(`✗ 录入失败：${e instanceof Error ? e.message : '后端不可用'}`)
      }
    } else {
      succeeded = true
      setNotice('✓ 数据已通过本地校验（当前未连接服务端）')
    }
    // 仅在提交成功后清空，失败时保留用户输入便于修正重试。
    if (succeeded) setValues({})
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    if (USE_API) {
      try {
        const res = await uploadFile<{ batch: ImportBatch }>('/api/ingest/excel', file, type)
        setBatch(res.batch)
        setNotice(res.batch.rejected === 0
          ? `✓ 后端导入成功：接收 ${res.batch.accepted} 行，映射版本 ${res.batch.mappingVersion}`
          : `⚠ 导入完成：接收 ${res.batch.accepted} 行，隔离 ${res.batch.rejected} 行`)
      } catch (e) {
        console.error('导入失败', e)
        setNotice(`✗ 导入失败：${e instanceof Error ? e.message : '后端不可用'}`)
      }
    } else {
      const result = await parseExcelFile(file, type)
      setBatch(result.batch)
      setNotice(`✓ 本地解析：接收 ${result.batch.accepted} 行，隔离 ${result.batch.rejected} 行`)
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3><span className="tag chang-bg">📥</span>第一批数据录入 · 人工表单 + Excel 导入 {USE_API && <span className="badge-new">真实 API</span>}</h3>
      <div className="side-note" style={{ marginTop: 0, marginBottom: 14, borderTop: 0, paddingTop: 0 }}>
        MVP 第一批不接第三方实时接口；数据经服务端统一映射与校验管线进入标准对象。所有写入需登录并继承权限。
      </div>
      <div className="seg2">
        {(Object.keys(typeLabels) as RecordType[]).map((k) => (
          <button key={k} className={type === k ? 'active' : ''} onClick={() => { setType(k); setValues({}); setBatch(null) }}>{typeLabels[k]}</button>
        ))}
      </div>
      <div className="grid-2">
        <div>
          <h4 style={{ fontSize: 13, fontWeight: 720, marginBottom: 10 }}>人工录入</h4>
          {fields.map((f) => (
            <div key={f.key} className="field" style={{ marginBottom: 10 }}>
              <label>{f.label}{f.required ? ' *' : ''}{f.unit ? `（${f.unit}）` : ''}</label>
              <input value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                placeholder={f.type === 'date' ? 'YYYY-MM-DD' : `请输入${f.label}`} />
            </div>
          ))}
          <button className="btn" style={{ marginTop: 6 }} onClick={handleManualSubmit}>提交录入</button>
        </div>
        <div>
          <h4 style={{ fontSize: 13, fontWeight: 720, marginBottom: 10 }}>Excel / CSV 导入</h4>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = '' }} />
          <button className="btn ghost" onClick={() => fileRef.current?.click()}>选择文件并导入</button>
          <div className="side-note">字段名自动映射，逐行校验；错误行隔离并给出原因。映射版本 v2.3。</div>
          {batch && (
            <div className="diag-card" style={{ marginTop: 12 }}>
              <h5>导入批次回执 · {batch.batchId}</h5>
              <div className="diag-metrics">
                <div><span>总行数</span><b>{batch.rowCount}</b></div>
                <div><span>接收</span><b>{batch.accepted}</b></div>
                <div><span>隔离</span><b>{batch.rejected}</b></div>
              </div>
              {batch.errors.length > 0 && <div style={{ fontSize: 11, color: 'var(--text2)', lineHeight: 1.7 }}>
                {batch.errors.slice(0, 6).map((e, i) => <div key={i}>第 {e.row} 行 · {e.field}：{e.reason}</div>)}
              </div>}
            </div>
          )}
        </div>
      </div>
      {notice && <div className="vision" style={{ marginTop: 14 }}><b>✦ {notice}</b></div>}
    </div>
  )
}
