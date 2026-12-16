import { Router } from 'express'
import type { Response } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { handleConfirm, handleMessage } from '../modules/agent/agentOrchestrator'
import { db } from '../db'
import { progressEmitter, replayProgress } from '../modules/agent/progressStream'
import { recordEvent } from '../modules/memory/behaviorEventService'

export const agentRouter = Router()
agentRouter.use(authMiddleware)

const messageSchema = z.object({ message: z.string().min(1).max(1000), sessionId: z.string().optional() })

agentRouter.post('/message', async (req, res) => {
  const parsed = messageSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  await recordEvent(req.user!, 'agent.message', undefined, { message: parsed.data.message.slice(0, 80) })
  const result = await handleMessage(req.user!, parsed.data.message, parsed.data.sessionId)
  ok(res, result)
})

agentRouter.post('/confirm', async (req, res) => {
  const parsed = z.object({ confirmationId: z.string().min(1) }).safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  await recordEvent(req.user!, 'agent.confirm', parsed.data.confirmationId)
  const result = await handleConfirm(req.user!, parsed.data.confirmationId)
  ok(res, result)
})

agentRouter.get('/plans/:id/stream', async (req, res: Response) => {
  const owned = await db.query('SELECT id FROM agent_plans WHERE id=? AND tenant_id=? AND user_id=?',
    [req.params.id, req.user!.tenantId, req.user!.id])
  if (!owned.length) { fail(res, 404, '计划不存在或无权访问'); return }

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()
  const event = `plan:${req.params.id}`
  let lastSeq = 0
  const listener = (payload: unknown) => {
    const data = payload as { seq?: number }
    if (typeof data.seq === 'number') {
      if (data.seq <= lastSeq) return
      lastSeq = data.seq
    }
    res.write(`data: ${JSON.stringify(payload)}\n\n`)
  }
  progressEmitter.on(event, listener)
  replayProgress(req.params.id, listener)
  req.on('close', () => progressEmitter.off(event, listener))
})

agentRouter.get('/memories', async (req, res) => {
  const rows = await import('../db').then(({ db }) => db.query(
    'SELECT id,kind,content,status,hit_count,confidence,occurred_at FROM agent_memories WHERE tenant_id=? AND user_id=? ORDER BY hit_count DESC LIMIT 20',
    [req.user!.tenantId, req.user!.id],
  ))
  ok(res, rows)
})
