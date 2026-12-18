import { Router } from 'express'
import multer from 'multer'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import {
  getBatchDetail, ingestExcel, ingestManual, listBatchReceipts, listReceiptExceptions, reviewReceiptException,
} from '../modules/ingest/pipeline'
import { buildTemplateWorkbook, templateFileName } from '../modules/ingest/templates'
import { FORM_SCHEMAS, INGEST_FORM_TYPES, normalizeFormType } from '../modules/ingest/schemas'

export const ingestRouter = Router()
ingestRouter.use(authMiddleware)

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })

ingestRouter.post('/manual', async (req, res) => {
  const { type, values, overwrite } = (req.body || {}) as { type?: string; values?: Record<string, unknown>; overwrite?: boolean }
  if (!normalizeFormType(type)) { fail(res, 400, '未知的录入类型'); return }
  const result = await ingestManual(req.user!, type, values || {}, { overwrite: !!overwrite })
  if (!result.ok || !result.batch) { fail(res, 400, result.message || '录入失败'); return }
  ok(res, {
    batch: result.batch, errors: result.batch.errors,
    duplicate: !!result.duplicate, originalBatchId: result.originalBatchId, message: result.message,
  })
})

ingestRouter.post('/excel', upload.single('file'), async (req, res) => {
  if (!req.file) { fail(res, 400, '请上传文件'); return }
  const fileName = req.file.originalname || 'upload.xlsx'
  if (!/\.(xlsx|xls|csv)$/i.test(fileName)) { fail(res, 400, '仅支持 .xlsx / .xls / .csv 文件'); return }
  const type = typeof req.body?.type === 'string' && req.body.type ? req.body.type : 'inventory'
  if (!normalizeFormType(type)) { fail(res, 400, '未知的录入类型'); return }
  const overwrite = String(req.body?.overwrite ?? '') === 'true' || req.body?.overwrite === true
  const result = await ingestExcel(req.user!, type, req.file.buffer, fileName, { overwrite, mime: req.file.mimetype })
  if (!result.ok || !result.batch) { fail(res, 400, result.message || '导入失败'); return }
  ok(res, {
    batch: result.batch, errors: result.batch.errors,
    duplicate: !!result.duplicate, originalBatchId: result.originalBatchId, message: result.message,
  })
})

ingestRouter.get('/batches', async (req, res) => {
  ok(res, await listBatchReceipts(req.user!))
})

ingestRouter.get('/batches/:id', async (req, res) => {
  const detail = await getBatchDetail(req.user!, String(req.params.id))
  if (!detail) { fail(res, 404, '导入批次不存在'); return }
  ok(res, detail)
})

ingestRouter.get('/schema', (_req, res) => {
  ok(res, INGEST_FORM_TYPES.map((type) => FORM_SCHEMAS[type]))
})

ingestRouter.get('/template/:type', (req, res) => {
  const type = normalizeFormType(req.params.type)
  if (!type) { fail(res, 400, '未知的模板类型'); return }
  const buffer = buildTemplateWorkbook(type)
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename="${templateFileName(type)}"`)
  res.setHeader('Content-Length', String(buffer.length))
  res.send(buffer)
})

ingestRouter.get('/exceptions', async (req, res) => {
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
  ok(res, await listReceiptExceptions(req.user!, status))
})

ingestRouter.post('/exceptions/:id/review', async (req, res) => {
  const decision = req.body?.decision === 'reject' ? 'reject' : 'confirm'
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 500) : ''
  const result = await reviewReceiptException(req.user!, String(req.params.id), decision, note)
  if (!result.ok) { fail(res, result.code, result.message); return }
  ok(res, { status: result.status })
})
