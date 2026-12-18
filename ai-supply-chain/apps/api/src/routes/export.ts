import { Router } from 'express'
import { authMiddleware } from '../middleware/auth'
import { fail } from '../http'
import { buildStandardExportWorkbook } from '../modules/export/excelExport'

export const exportRouter = Router()
exportRouter.use(authMiddleware)

/** 导出当前权限内标准对象（F0–F5），Sheet 名与列顺序与导入模板一致，可直接回导。 */
exportRouter.get('/standard', async (req, res) => {
  const types = typeof req.query.types === 'string'
    ? req.query.types.split(',').map((item) => item.trim()).filter(Boolean)
    : undefined
  if (types?.includes('sales') && !req.user!.amountPermission) {
    fail(res, 403, '当前角色无金额权限，无法导出销售数据')
    return
  }
  const buffer = await buildStandardExportWorkbook(req.user!, types)
  const filename = `standard_data_${new Date().toISOString().slice(0, 10)}.xlsx`
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.setHeader('Content-Length', String(buffer.length))
  res.send(buffer)
})
