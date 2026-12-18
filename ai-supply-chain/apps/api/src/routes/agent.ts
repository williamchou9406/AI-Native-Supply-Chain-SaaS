import { Router } from 'express'
import type { Response } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { handleConfirm, handleMessage } from '../modules/agent/agentOrchestrator'
import { styleAgentTurn } from '../modules/agent/personaStyle'
import { db } from '../db'
import { progressEmitter, replayProgress } from '../modules/agent/progressStream'
import { recordEvent } from '../modules/memory/behaviorEventService'

export const agentRouter = Router()
agentRouter.use(authMiddleware)

const messageSchema = z.object({
  message: z.string().min(1).max(1000), sessionId: z.string().optional(),
  source: z.enum(['home', 'digital_human']).default('home'),
})

agentRouter.post('/message', async (req, res) => {
  const parsed = messageSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  await recordEvent(req.user!, 'agent.message', undefined, {
    summary: `${parsed.data.source === 'home' ? '首页输入' : '数字人'}发起对话`,
    source: parsed.data.source, messageLength: parsed.data.message.length,
    command: parsed.data.message.startsWith('[') ? parsed.data.message.slice(1, parsed.data.message.indexOf(']')) : 'natural',
  })
  const result = await styleAgentTurn(
    req.user!.tenantId, req.user!.id,
    await handleMessage(req.user!, parsed.data.message, parsed.data.sessionId),
  )
  await recordEvent(req.user!, 'agent.response', result.sessionId, {
    summary: `Agent 完成响应：${result.humanState}；方案 ${result.plans.length} 套；确认事项 ${result.pendingConfirmation ? 1 : 0}`,
    source: parsed.data.source, humanState: result.humanState, planCount: result.plans.length,
    confirmationCreated: !!result.pendingConfirmation, toolCount: result.toolCalls.length,
  })
  ok(res, result)
})

agentRouter.post('/confirm', async (req, res) => {
  const parsed = z.object({
    confirmationId: z.string().min(1),
    acceptSuggestions: z.boolean().optional(),
    choices: z.record(z.string(), z.boolean()).optional(),
    values: z.record(z.string(), z.string().max(500)).optional(),
  }).safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  await recordEvent(req.user!, 'agent.confirm.started', parsed.data.confirmationId, {
    summary: `用户发起授权确认${parsed.data.values ? `，调整 ${Object.keys(parsed.data.values).length} 项参数` : ''}`,
    acceptSuggestions: !!parsed.data.acceptSuggestions, editedFields: Object.keys(parsed.data.values || {}),
  })
  const result = await styleAgentTurn(
    req.user!.tenantId, req.user!.id,
    await handleConfirm(req.user!, parsed.data.confirmationId, parsed.data),
  )
  await recordEvent(req.user!, 'agent.confirm.result', parsed.data.confirmationId, {
    summary: `授权结果：${result.humanState}${result.pendingConfirmation?.stage === 'execute' ? '，待执行前确认' : ''}`,
    humanState: result.humanState, stage: result.pendingConfirmation?.stage || 'execute',
    choices: parsed.data.choices || {}, acceptSuggestions: !!parsed.data.acceptSuggestions,
  })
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
  let closed = false
  // 心跳：每 20 秒发送注释行，避免 Nginx 默认 60s proxy_read_timeout 断开闲置连接。
  req.setTimeout(0)
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': keep-alive\n\n')
  }, 20_000)
  heartbeat.unref?.()
  const cleanup = () => {
    if (closed) return
    closed = true
    clearInterval(heartbeat)
    progressEmitter.off(event, listener)
  }
  // SSE 长连接以响应流关闭为准；req 的 close 在请求体读完即触发，会提前解绑导致丢事件。
  res.on('close', cleanup)
  res.on('error', cleanup)
})

agentRouter.get('/memories', async (req, res) => {
  const rows = await import('../db').then(({ db }) => db.query(
    'SELECT id,kind,content,status,hit_count,confidence,occurred_at FROM agent_memories WHERE tenant_id=? AND user_id=? ORDER BY hit_count DESC LIMIT 20',
    [req.user!.tenantId, req.user!.id],
  ))
  ok(res, rows)
})
