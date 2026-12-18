import * as XLSX from 'xlsx'
import { FORM_SCHEMAS, type IngestFormType } from './schemas'

/** 生成 T0–T5 标准导入模板（首个 Sheet 名与列顺序与 PRD V2.0 §14.4 一致）。 */
export function buildTemplateWorkbook(type: IngestFormType): Buffer {
  const schema = FORM_SCHEMAS[type]
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([schema.headers])
  sheet['!cols'] = schema.headers.map((h) => ({ wch: Math.max(12, h.length * 2 + 4) }))
  XLSX.utils.book_append_sheet(workbook, sheet, schema.sheetName)
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

const TEMPLATE_INDEX: Record<IngestFormType, string> = {
  location: 'T0', product: 'T1', inventory: 'T2', sales: 'T3', inbound: 'T4', receipt: 'T5',
}

export function templateFileName(type: IngestFormType): string {
  return `${TEMPLATE_INDEX[type]}_${FORM_SCHEMAS[type].sheetName}_template.xlsx`
}
