import { Router } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { askAi } from '../modules/ai/aiClient'

export const aiRouter = Router()
aiRouter.use(authMiddleware)

const chatSchema = z.object({ question: z.string().min(1).max(500) })

aiRouter.post('/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  const answer = await askAi({
    question: parsed.data.question,
    tenantId: req.user!.tenantId,
    userId: req.user!.id,
    scope: req.user!.scope,
    role: req.user!.role,
  })
  ok(res, answer)
})

aiRouter.post('/explain', async (req, res) => {
  const issueTitle = typeof req.body.issueTitle === 'string' ? req.body.issueTitle : ''
  const question = typeof req.body.question === 'string' ? req.body.question : ''
  const parsed = chatSchema.safeParse({ question: `解释：${issueTitle} ${question}` })
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  const answer = await askAi({
    question: parsed.data.question,
    tenantId: req.user!.tenantId,
    userId: req.user!.id,
    scope: req.user!.scope,
    role: req.user!.role,
  })
  ok(res, answer)
})
