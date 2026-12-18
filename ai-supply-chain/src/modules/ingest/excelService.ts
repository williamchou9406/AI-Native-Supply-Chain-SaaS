import type { ImportBatch } from '../../contracts'
import { formMeta, mapHeaders, schemas, validateRows, type RecordType, type ValidatedResult } from './schema'

export interface ParseResult extends ValidatedResult {
  batch: ImportBatch
  headers: string[]
}

function buildBatch(
  batchId: string,
  sourceType: 'manual_form' | 'excel',
  rowCount: number,
  accepted: number,
  rejected: number,
  errors: { row: number; field: string; reason: string }[],
): ImportBatch {
  return {
    batchId,
    sourceType,
    importedAt: new Date().toISOString(),
    rowCount,
    accepted,
    rejected,
    mappingVersion: 'ingest-v2.4',
    errors,
  }
}

/** 解析 电子表格/表格文件 文件为统一记录，经字段映射与校验后返回批次回执（离线/本地校验路径）。 */
export function parseExcelFile(file: File, type: RecordType): Promise<ParseResult> {
  return new Promise((resolve) => {
    const batchId = `IMP-${Date.now()}`
    const reader = new FileReader()

    reader.onload = async (event) => {
      const data = event.target?.result
      const XLSX = await import('xlsx')
      let workbook: import('xlsx').WorkBook
      try {
        workbook = XLSX.read(data, { type: 'array' })
      } catch (e) {
        console.error('电子表格解析失败', e)
        const errs = [{ row: 1, field: '文件', reason: '无法解析文件格式' }]
        resolve({ accepted: [], errors: errs, headers: [], batch: buildBatch(batchId, 'excel', 0, 0, 1, errs) })
        return
      }

      const meta = formMeta[type]
      const sheet = workbook.Sheets[meta.sheetName] || workbook.Sheets[workbook.SheetNames[0]]
      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
      const fieldTypes = schemas[type].map((field) => field.type)
      const pad = (n: number) => String(n).padStart(2, '0')
      const normalizeCell = (cell: unknown, index: number): unknown => {
        const fieldType = fieldTypes[index]
        if (!fieldType || (fieldType !== 'date' && fieldType !== 'datetime')) return cell
        if (typeof cell === 'number' && Number.isFinite(cell)) {
          const parsed = XLSX.SSF.parse_date_code(cell)
          if (parsed && parsed.y) {
            const date = `${parsed.y}-${pad(parsed.m)}-${pad(parsed.d)}`
            return fieldType === 'datetime' ? `${date} ${pad(parsed.H)}:${pad(parsed.M)}` : date
          }
        }
        if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
          const date = `${cell.getFullYear()}-${pad(cell.getMonth() + 1)}-${pad(cell.getDate())}`
          return fieldType === 'datetime' ? `${date} ${pad(cell.getHours())}:${pad(cell.getMinutes())}` : date
        }
        return cell
      }
      const normalizedRows = rawRows.map((row) => (Array.isArray(row) ? row.map((cell, index) => normalizeCell(cell, index)) : row))

      if (rawRows.length < 2) {
        const errs = [{ row: 1, field: '文件', reason: '文件无数据行' }]
        resolve({ accepted: [], errors: errs, headers: [], batch: buildBatch(batchId, 'excel', 0, 0, 0, errs) })
        return
      }

      const headers = (normalizedRows[0] as unknown[]).map((h) => String(h ?? '').trim())
      if (headers.length !== meta.headers.length || headers.some((h, i) => h !== meta.headers[i])) {
        const errs = [{ row: 1, field: '文件', reason: `表头不匹配：${meta.label} 模板列顺序应为「${meta.headers.join(' / ')}」` }]
        resolve({ accepted: [], errors: errs, headers, batch: buildBatch(batchId, 'excel', 0, 0, 0, errs) })
        return
      }
      const headerMap = mapHeaders(type, headers)
      const dataRows = (normalizedRows.slice(1) as unknown[][]).filter((cells) => cells.some((c) => String(c ?? '').trim() !== ''))

      const mapped = dataRows.map((cells) => {
        const obj: Record<string, unknown> = {}
        cells.forEach((cell, i) => {
          const key = headerMap[i]
          if (key) obj[key] = cell
        })
        return obj
      })

      const result = validateRows(type, mapped)
      resolve({
        ...result,
        headers,
        batch: buildBatch(batchId, 'excel', mapped.length, result.accepted.length, result.errors.length, result.errors),
      })
    }

    reader.onerror = () => {
      const errs = [{ row: 1, field: '文件', reason: '读取文件失败' }]
      resolve({ accepted: [], errors: errs, headers: [], batch: buildBatch(batchId, 'excel', 0, 0, 1, errs) })
    }

    reader.readAsArrayBuffer(file)
  })
}

/** 手动表单单条录入，经同一校验管线。 */
export function validateManualRow(type: RecordType, values: Record<string, unknown>): ValidatedResult {
  return validateRows(type, [values])
}
