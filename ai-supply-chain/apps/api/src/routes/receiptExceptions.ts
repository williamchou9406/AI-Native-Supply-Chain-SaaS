import { Router } from 'express'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { listReceiptExceptions, reviewReceiptException } from '../modules/ingest/pipeline'

export const receiptExceptionsRouter = Router()
receiptExceptionsRouter.use(authMiddleware)

receiptExceptionsRouter.get('/', async (req, res) => {
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
  ok(res, await listReceiptExceptions(req.user!, status))
})

receiptExceptionsRouter.post('/:id/review', async (req, res) => {
  const decision = req.body?.decision === 'reject' ? 'reject' : 'confirm'
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 500) : ''
  const result = await reviewReceiptException(req.user!, String(req.params.id), decision, note)
  if (!result.ok) { fail(res, result.code, result.message); return }
  ok(res, { status: result.status })
})
