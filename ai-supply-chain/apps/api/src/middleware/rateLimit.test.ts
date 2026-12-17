import { describe, expect, it, vi } from 'vitest'
import type { NextFunction, Request, Response } from 'express'
import { rateLimit } from './rateLimit'

function fakeRequest(ip: string, forwardedFor = ip) {
  // 限流键取传输层 socket 地址：伪造的 X-Forwarded-For 不应影响分桶。
  return {
    headers: { 'x-forwarded-for': forwardedFor }, ip, user: undefined,
    socket: { remoteAddress: ip },
  } as unknown as Request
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

  it('伪造 X-Forwarded-For 不能绕过同一 socket 的限流', () => {
    const middleware = rateLimit('test-limit-spoof', 1, 60_000)
    const next = vi.fn() as NextFunction
    middleware(fakeRequest('10.0.0.9', '1.1.1.1'), fakeResponse().res, next)
    const second = fakeResponse()
    middleware(fakeRequest('10.0.0.9', '2.2.2.2'), second.res, next)
    expect(second.status).toHaveBeenCalledWith(429)
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('不同来源独立计数', () => {
    const middleware = rateLimit('test-limit-ip', 1, 60_000)
    const next = vi.fn() as NextFunction
    middleware(fakeRequest('10.0.0.2'), fakeResponse().res, next)
    middleware(fakeRequest('10.0.0.3'), fakeResponse().res, next)
    expect(next).toHaveBeenCalledTimes(2)
  })
})
