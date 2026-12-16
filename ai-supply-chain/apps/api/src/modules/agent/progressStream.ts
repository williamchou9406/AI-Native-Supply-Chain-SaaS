import { EventEmitter } from 'node:events'

export const progressEmitter = new EventEmitter()
progressEmitter.setMaxListeners(100)

interface ProgressEvent extends Record<string, unknown> {
  planId: string
  seq: number
  at: string
}

const history = new Map<string, ProgressEvent[]>()

export function publishProgress(planId: string, payload: Record<string, unknown>) {
  const events = history.get(planId) || []
  const event: ProgressEvent = {
    planId, ...payload, seq: events.length + 1, at: new Date().toISOString(),
  }
  events.push(event)
  if (events.length > 100) events.shift()
  history.set(planId, events)
  progressEmitter.emit(`plan:${planId}`, event)
}

export function replayProgress(planId: string, onEvent: (event: ProgressEvent) => void) {
  for (const event of history.get(planId) || []) onEvent(event)
}
