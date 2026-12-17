import * as XLSX from 'xlsx'

export interface PermissionExportRow {
  角色: string
  数据范围: string
  可见场地: string
  权限点: string
}

/** 导出角色权限矩阵为通用 Excel（.xlsx）。 */
export function exportPermissionExcel(rows: PermissionExportRow[], filename = '角色权限矩阵.xlsx') {
  const sheet = XLSX.utils.json_to_sheet(rows)
  sheet['!cols'] = [{ wch: 14 }, { wch: 12 }, { wch: 40 }, { wch: 46 }]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, '权限矩阵')
  XLSX.writeFile(workbook, filename)
}

/** 从 Excel 导入角色权限矩阵，容错解析列名。 */
export function importPermissionExcel(file: File): Promise<PermissionExportRow[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const data = reader.result
        const workbook = XLSX.read(data, { type: 'array' })
        const first = workbook.Sheets[workbook.SheetNames[0]]
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(first, { defval: '' })
        const normalized = rows.map((row) => ({
          角色: String(row['角色'] ?? '').trim(),
          数据范围: String(row['数据范围'] ?? '').trim(),
          可见场地: String(row['可见场地'] ?? '').trim(),
          权限点: String(row['权限点'] ?? '').trim(),
        })).filter((row) => row.角色)
        resolve(normalized)
      } catch (error) {
        reject(error instanceof Error ? error : new Error('表格解析失败'))
      }
    }
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsArrayBuffer(file)
  })
}
