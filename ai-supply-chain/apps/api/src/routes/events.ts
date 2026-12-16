import { Router } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { listEvents, recordEvent } from '../modules/memory/behaviorEventService'

export const eventsRouter = Router()
eventsRouter.use(authMiddleware)

const eventSchema = z.object({
  eventType: z.string().min(1).max(60),
  targetId: z.string().optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
})

eventsRouter.post('/', async (req, res) => {
  const parsed = z.object({ events: z.array(eventSchema).max(50) }).safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  for (const event of parsed.data.events) await recordEvent(req.user!, event.eventType, event.targetId, event.payload)
  ok(res, { accepted: parsed.data.events.length })
})

eventsRouter.get('/', async (req, res) => {
  ok(res, await listEvents(req.user!, 20))
})
