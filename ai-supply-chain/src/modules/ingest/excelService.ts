import type { ImportBatch } from '../../contracts'
import { mapHeaders, validateRows, type RecordType, type ValidatedResult } from './schema'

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
    mappingVersion: 'v2.3',
    errors,
  }
}

/** 解析 Excel/CSV 文件为统一记录，经字段映射与校验后返回批次回执。 */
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
        console.error('Excel 解析失败', e)
        resolve({
          accepted: [],
          errors: [{ row: 1, field: '文件', reason: '无法解析文件格式' }],
          headers: [],
          batch: buildBatch(batchId, 'excel', 0, 0, 1, [{ row: 1, field: '文件', reason: '无法解析文件格式' }]),
        })
        return
      }

      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })

      if (rawRows.length < 2) {
        const errs = [{ row: 1, field: '文件', reason: '文件无数据行' }]
        resolve({ accepted: [], errors: errs, headers: [], batch: buildBatch(batchId, 'excel', 0, 0, 0, errs) })
        return
      }

      const headers = (rawRows[0] as unknown[]).map(String)
      const headerMap = mapHeaders(type, headers)
      const dataRows = rawRows.slice(1) as unknown[][]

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
