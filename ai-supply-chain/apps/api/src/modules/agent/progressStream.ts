import { EventEmitter } from 'node:events'

export const progressEmitter = new EventEmitter()
progressEmitter.setMaxListeners(100)

interface ProgressEvent extends Record<string, unknown> {
  planId: string
  seq: number
  at: string
}

const history = new Map<string, ProgressEvent[]>()
const lastSeq = new Map<string, number>()
const MAX_PLANS = 1000

/** 容量淘汰最旧的 planId，避免长期运行时按随机 planId 无限累积内存。 */
function trimHistory() {
  while (history.size > MAX_PLANS) {
    const oldest = history.keys().next().value
    if (oldest === undefined) break
    history.delete(oldest)
    lastSeq.delete(oldest)
  }
}

export function publishProgress(planId: string, payload: Record<string, unknown>) {
  const events = history.get(planId) || []
  const seq = (lastSeq.get(planId) || 0) + 1
  lastSeq.set(planId, seq)
  const event: ProgressEvent = {
    planId, ...payload, seq, at: new Date().toISOString(),
  }
  events.push(event)
  if (events.length > 100) events.shift()
  if (!history.has(planId)) history.set(planId, events)
  trimHistory()
  progressEmitter.emit(`plan:${planId}`, event)
}

export function replayProgress(planId: string, onEvent: (event: ProgressEvent) => void) {
  for (const event of history.get(planId) || []) onEvent(event)
}
