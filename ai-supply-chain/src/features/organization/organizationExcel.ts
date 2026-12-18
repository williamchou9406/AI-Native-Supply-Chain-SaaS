import type { PermissionImportRow } from '../../api/organization'

export interface PermissionExportRow {
  角色: string
  数据范围?: string
  可见场地?: string
  品类范围?: string
  数据维度?: string
  敏感字段?: string
  权限点?: string
}

export const ORG_EXPORT_HEADERS = ['上级节点', '节点名称', '节点类型', '用户账号', '角色', '主副', '数据范围', '可见场地', '权限点'] as const
export const PERMISSION_EXPORT_HEADERS = ['角色', '数据范围', '可见场地', '品类范围', '数据维度', '敏感字段', '权限点'] as const

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function saveBlobAsFile(blob: Blob, filename: string) {
  triggerDownload(blob, filename)
}

async function exportSheets(sheets: Array<{ name: string; headers: readonly string[]; rows: Array<Record<string, unknown>>; widths?: number[] }>, filename: string) {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  for (const sheetDef of sheets) {
    const aoa = [
      [...sheetDef.headers],
      ...sheetDef.rows.map((row) => sheetDef.headers.map((key) => String(row[key] ?? ''))),
    ]
    const sheet = XLSX.utils.aoa_to_sheet(aoa)
    sheet['!cols'] = (sheetDef.widths || sheetDef.headers.map(() => 18)).map((wch) => ({ wch }))
    XLSX.utils.book_append_sheet(workbook, sheet, sheetDef.name)
  }
  XLSX.writeFile(workbook, filename)
}

/** 导出角色权限矩阵为通用 电子表格（.xlsx）。按需动态加载 xlsx，避免进入首屏包体。 */
export async function exportPermissionExcel(rows: PermissionExportRow[], filename = '角色权限矩阵.xlsx') {
  await exportSheets([{
    name: '角色权限矩阵', headers: PERMISSION_EXPORT_HEADERS, rows: rows as unknown as Array<Record<string, unknown>>,
    widths: [18, 10, 26, 22, 24, 26, 70],
  }], filename)
}

/** 导出组织与人员清单，列顺序与导入模板完全一致，可直接回传导入。 */
export async function exportOrgRowsExcel(rows: Array<Record<string, string>>, filename = '组织与人员清单.xlsx') {
  await exportSheets([{
    name: '组织与人员', headers: ORG_EXPORT_HEADERS, rows,
    widths: [14, 26, 10, 14, 14, 8, 10, 26, 44],
  }], filename)
}

/** 从 电子表格导入角色权限矩阵，容错解析列名；缺失的列保持 undefined，以便后端保留原配置。 */
export function importPermissionExcel(file: File): Promise<PermissionImportRow[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        const XLSX = await import('xlsx')
        const data = reader.result
        const workbook = XLSX.read(data, { type: 'array' })
        const first = workbook.Sheets[workbook.SheetNames[0]]
        if (!first) { reject(new Error('表格内容为空')); return }
        const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(first, { defval: '' })
        const normalized: PermissionImportRow[] = rawRows.map((raw) => {
          const cleaned: Record<string, string> = {}
          for (const [key, value] of Object.entries(raw)) cleaned[key.trim()] = String(value ?? '').trim()
          const row: PermissionImportRow = { 角色: cleaned['角色'] ?? cleaned['role'] ?? '' }
          const mappings: Array<[keyof PermissionImportRow, string]> = [
            ['数据范围', '数据范围'], ['可见场地', '可见场地'], ['品类范围', '品类范围'],
            ['数据维度', '数据维度'], ['敏感字段', '敏感字段'], ['权限点', '权限点'],
          ]
          for (const [field, header] of mappings) {
            if (!(header in cleaned)) continue
            const value = cleaned[header]
            // 可选列留空代表“未修改”，不能当作显式清空（否则回导会清掉品类范围/维度/敏感字段）。
            if (['可见场地', '品类范围', '数据维度', '敏感字段'].includes(field) && !value) continue
            row[field] = value
          }
          return row
        }).filter((row) => row.角色)
        resolve(normalized)
      } catch (error) {
        reject(error instanceof Error ? error : new Error('表格解析失败'))
      }
    }
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsArrayBuffer(file)
  })
}
