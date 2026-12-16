import { describe, expect, it, vi } from 'vitest'
import type { NextFunction, Request, Response } from 'express'
import { rateLimit } from './rateLimit'

function fakeRequest(ip: string) {
  return { headers: { 'x-forwarded-for': ip }, ip, user: undefined } as unknown as Request
}

function fakeResponse() {
  const status = vi.fn()
  const json = vi.fn()
  const res = { setHeader: vi.fn(), status: status.mockReturnValue({ json }), json } as unknown as Response
  return { res, status, json }
}

describe('限流中间件', () => {
  it('超过阈值后返回 429', () => {
    const middleware = rateLimit('test-limit', 2, 60_000)
    const next = vi.fn() as NextFunction
    middleware(fakeRequest('10.0.0.1'), fakeResponse().res, next)
    middleware(fakeRequest('10.0.0.1'), fakeResponse().res, next)
    const third = fakeResponse()
    middleware(fakeRequest('10.0.0.1'), third.res, next)
    expect(third.status).toHaveBeenCalledWith(429)
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('不同来源独立计数', () => {
    const middleware = rateLimit('test-limit-ip', 1, 60_000)
    const next = vi.fn() as NextFunction
    middleware(fakeRequest('10.0.0.2'), fakeResponse().res, next)
    middleware(fakeRequest('10.0.0.3'), fakeResponse().res, next)
    expect(next).toHaveBeenCalledTimes(2)
  })
})
