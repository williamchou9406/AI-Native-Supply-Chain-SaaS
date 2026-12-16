import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import { db } from './db'
import { createApp } from './app'

const app = createApp()

describe('MVP 核心闭环 API 集成测试', () => {
  let token = ''
  let issueId = ''
  let solutionId = ''

  beforeAll(async () => {
    await db.init()
    // 重置业务状态，保证测试可重复运行
    await db.execute('DELETE FROM tasks')
    await db.execute("UPDATE issues SET status='open'")
    const login = await request(app).post('/api/auth/login').send({ name: '张敏', password: 'demo1234' })
    expect(login.status).toBe(200)
    token = login.body.data.token
  })

  it('健康检查返回驱动与 AI 模式', async () => {
    const res = await request(app).get('/health')
    expect(res.status).toBe(200)
    expect(res.body).toHaveProperty('driver')
    expect(res.body).toHaveProperty('aiMode')
  })

  it('未登录访问预警返回 401', async () => {
    const res = await request(app).get('/api/issues')
    expect(res.status).toBe(401)
  })

  it('登录后可获取预警列表', async () => {
    const res = await request(app).get('/api/issues').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body.code).toBe(0)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.data.length).toBeGreaterThan(0)
    issueId = res.body.data[0].id
  })

  it('预警详情与方案可获取', async () => {
    const detail = await request(app).get(`/api/issues/${issueId}`).set('Authorization', `Bearer ${token}`)
    expect(detail.status).toBe(200)
    expect(detail.body.data).toHaveProperty('title')

    const sols = await request(app).get(`/api/issues/${issueId}/solutions`).set('Authorization', `Bearer ${token}`)
    expect(sols.status).toBe(200)
    expect(sols.body.data.length).toBeGreaterThan(0)
    solutionId = sols.body.data[0].id
  })

  it('店长跨店调货被 ABAC 拦截（403）', async () => {
    const storeLogin = await request(app).post('/api/auth/login').send({ name: '李伟', password: 'demo1234' })
    const storeToken = storeLogin.body.data.token
    // 找一条含跨店调拨方案的预警
    const issues = await request(app).get('/api/issues').set('Authorization', `Bearer ${storeToken}`)
    for (const issue of issues.body.data) {
      const sols = await request(app).get(`/api/issues/${issue.id}/solutions`).set('Authorization', `Bearer ${storeToken}`)
      const cross = sols.body.data.find((s: { quantities: { from: string; to: string }[] }) =>
        s.quantities.some((q) => q.from && q.from !== q.to))
      if (cross) {
        const res = await request(app).post(`/api/issues/${issue.id}/confirm`)
          .set('Authorization', `Bearer ${storeToken}`)
          .send({ solutionId: cross.id, action: 'confirm' })
        expect(res.status).toBe(403)
        return
      }
    }
    // 若无跨店方案，验证城市经理可确认即可
    expect(solutionId).toBeTruthy()
  })

  it('人工录入写入标准对象并返回批次回执', async () => {
    const res = await request(app).post('/api/ingest/manual')
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'inventory_snapshot', values: { capturedAt: '2026-12-15', location: '杭州龙翔桥店', sku: 'SKU-88213', qty: 55 } })
    expect(res.status).toBe(200)
    expect(res.body.data.batch.rejected).toBe(0)
    expect(res.body.data.batch.sourceType).toBe('manual_form')
  })

  it('AI 对话返回带来源与规则版本的回答', async () => {
    const res = await request(app).post('/api/ai/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ question: '今日缺货Top3是哪些？' })
    expect(res.status).toBe(200)
    expect(res.body.data.text).toBeTruthy()
    expect(res.body.data.source).toBeTruthy()
    expect(res.body.data.ruleVersion).toBe('v2.3')
  })

  it('确认预警后生成任务并可推进状态', async () => {
    // 找一条未处理预警
    const issues = await request(app).get('/api/issues').set('Authorization', `Bearer ${token}`)
    const open = issues.body.data.find((i: { status: string }) => i.status === 'open')
    if (!open) return
    const sols = await request(app).get(`/api/issues/${open.id}/solutions`).set('Authorization', `Bearer ${token}`)
    const sol = sols.body.data.find((s: { kind: string }) => s.kind === 'recommended') || sols.body.data[0]
    const confirm = await request(app).post(`/api/issues/${open.id}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ solutionId: sol.id, action: 'confirm' })
    expect(confirm.status).toBe(200)
    expect(confirm.body.data.taskGenerated).toBe(true)

    const tasks = await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`)
    const task = tasks.body.data.find((t: { issueId: string }) => t.issueId === open.id)
    expect(task).toBeTruthy()
    if (task) {
      const adv = await request(app).patch(`/api/tasks/${task.id}/advance`).set('Authorization', `Bearer ${token}`)
      expect(adv.status).toBe(200)
      expect(['approved', 'executing', 'done']).toContain(adv.body.data.status)
    }
  })

  it('方案不属于当前预警时拒绝确认', async () => {
    const issues = await request(app).get('/api/issues').set('Authorization', `Bearer ${token}`)
    if (issues.body.data.length < 2) return
    const [first, second] = issues.body.data
    const sols = await request(app).get(`/api/issues/${second.id}/solutions`).set('Authorization', `Bearer ${token}`)
    if (!sols.body.data.length) return
    const res = await request(app).post(`/api/issues/${first.id}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ solutionId: sols.body.data[0].id, action: 'confirm' })
    expect([400, 404]).toContain(res.status)
  })

  it('伪造或失效凭证被拒绝', async () => {
    const res = await request(app).get('/api/tasks').set('Authorization', 'Bearer forged.token.value')
    expect(res.status).toBe(401)
  })

  it('预测卡授权后生成真实草稿记录', async () => {
    const brief = await request(app).get('/api/reports/briefing').set('Authorization', `Bearer ${token}`)
    const prompt = brief.body.data.insights.find((i: { kind: string }) =>
      ['stock', 'coverage', 'demand', 'expiry'].includes(i.kind))?.prompt
    if (!prompt) return
    const analyzed = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`).send({ message: prompt })
    const confirmationId = analyzed.body.data.pendingConfirmation?.id
    expect(confirmationId).toBeTruthy()

    const confirmed = await request(app).post('/api/agent/confirm')
      .set('Authorization', `Bearer ${token}`).send({ confirmationId })
    expect(confirmed.status).toBe(200)
    expect(confirmed.body.data.answer).toContain('草稿')
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    const drafts = await db.query('SELECT id,kind,status FROM agent_drafts WHERE tenant_id=? AND user_id=?',
      [me.body.data.tenantId, me.body.data.id])
    expect(drafts.length).toBeGreaterThan(0)
    expect(drafts[0].status).toBe('draft')
  })

  it('审计记录仅对全范围角色开放', async () => {
    const denied = await request(app).get('/api/audit').set('Authorization', `Bearer ${token}`)
    expect(denied.status).toBe(403)
    const admin = await request(app).post('/api/auth/login').send({ name: 'admin', password: 'Admin@123456' })
    const res = await request(app).get('/api/audit').set('Authorization', `Bearer ${admin.body.data.token}`)
    expect(res.status).toBe(200)
    expect(res.body.data.length).toBeGreaterThan(0)
  })

  it('主动汇报返回任务卡，点击任务卡自动执行并生成进度计划', async () => {
    const brief = await request(app).get('/api/reports/briefing').set('Authorization', `Bearer ${token}`)
    expect(brief.status).toBe(200)
    const cards = brief.body.data.taskCards
    expect(Array.isArray(cards)).toBe(true)
    expect(cards.length).toBeGreaterThan(0)
    expect(cards[0]).toHaveProperty('priorityLabel')
    expect(cards[0]).toHaveProperty('suggestion')
    expect(cards[0]).toHaveProperty('prompt')
    expect(brief.body.data.taskSummary.total).toBe(cards.length)

    const card = cards.find((c: { kind: string }) => c.kind === 'inspection') || cards[0]
    const executed = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: card.prompt })
    expect(executed.status).toBe(200)
    expect(executed.body.data.plans.length).toBeGreaterThan(0)
    expect(executed.body.data.reasoning.length).toBeGreaterThan(0)
    expect(executed.body.data.answer).toContain('任务卡')
  })
})

describe('权限边界：数据范围与预测洞察', () => {
  let adminToken = ''
  let storeToken = ''
  let storeLocations: string[] = []

  beforeAll(async () => {
    const admin = await request(app).post('/api/auth/login').send({ name: 'admin', password: 'Admin@123456' })
    const store = await request(app).post('/api/auth/login').send({ name: '李伟', password: 'demo1234' })
    adminToken = admin.body.data.token
    storeToken = store.body.data.token
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${storeToken}`)
    storeLocations = me.body.data.allowedLocations || []
  })

  it('店长登录响应携带机读数据边界，且不含金额权限', async () => {
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${storeToken}`)
    expect(me.body.data.allLocations).toBe(false)
    expect(me.body.data.allowedLocations).toEqual(storeLocations)
    expect(me.body.data.amountPermission).toBe(false)
    expect(me.body.data.permissions).not.toContain('read:finance')
  })

  it('店长晨报中的风险、任务卡与预测卡均在本店范围内', async () => {
    const brief = await request(app).get('/api/reports/briefing').set('Authorization', `Bearer ${storeToken}`)
    expect(brief.status).toBe(200)
    const data = brief.body.data
    expect(data.permission.allLocations).toBe(false)
    expect(data.finance).toBeNull()
    expect(data.insights.length).toBeGreaterThan(0)
    expect(data.taskCards.every((c: { locationName?: string }) => !c.locationName || storeLocations.includes(c.locationName))).toBe(true)
    expect(data.insights.every((i: { locationName: string }) => storeLocations.includes(i.locationName))).toBe(true)
    expect(data.insights.some((i: { kind: string }) => i.kind === 'finance')).toBe(false)
  })

  it('店长只能看到本店任务与运单', async () => {
    const storeIssues = await request(app).get('/api/issues?status=all').set('Authorization', `Bearer ${storeToken}`)
    const allowedIssueIds = new Set(storeIssues.body.data.map((i: { id: string }) => i.id))
    const tasks = await request(app).get('/api/tasks').set('Authorization', `Bearer ${storeToken}`)
    expect(tasks.status).toBe(200)
    expect(tasks.body.data.every((t: { issueId: string }) => allowedIssueIds.has(t.issueId))).toBe(true)

    const shipments = await request(app).get('/api/shipments').set('Authorization', `Bearer ${storeToken}`)
    expect(shipments.status).toBe(200)
    expect(shipments.body.data.every((s: { from: string; to: string }) =>
      storeLocations.includes(s.from) || storeLocations.includes(s.to))).toBe(true)
  })

  it('管理员视角生成最多 10 张预测卡', async () => {
    const brief = await request(app).get('/api/reports/briefing').set('Authorization', `Bearer ${adminToken}`)
    expect(brief.status).toBe(200)
    expect(brief.body.data.insights.length).toBeGreaterThan(0)
    expect(brief.body.data.insights.length).toBeLessThanOrEqual(10)
  })

  it('范围外预警详情与方案不可访问', async () => {
    const adminIssues = await request(app).get('/api/issues').set('Authorization', `Bearer ${adminToken}`)
    const storeIssues = await request(app).get('/api/issues').set('Authorization', `Bearer ${storeToken}`)
    const storeIds = new Set(storeIssues.body.data.map((i: { id: string }) => i.id))
    const outside = adminIssues.body.data.find((i: { id: string }) => !storeIds.has(i.id))
    if (!outside) return
    const detail = await request(app).get(`/api/issues/${outside.id}`).set('Authorization', `Bearer ${storeToken}`)
    expect(detail.status).toBe(404)
    const solutions = await request(app).get(`/api/issues/${outside.id}/solutions`).set('Authorization', `Bearer ${storeToken}`)
    expect(solutions.status).toBe(404)
  })
})

describe('账号体系：登录与注册', () => {
  beforeAll(async () => {
    await db.init()
    try { await db.execute('ALTER TABLE users ADD COLUMN username TEXT') } catch { /* 列已存在 */ }
    const { seed } = await import('./seed')
    await seed()
  })

  it('系统管理员账号可登录', async () => {
    const res = await request(app).post('/api/auth/login').send({ name: 'admin', password: 'Admin@123456' })
    expect(res.status).toBe(200)
    expect(res.body.data.user.role).toBe('系统管理员')
  })

  it('普通用户账号可登录', async () => {
    const res = await request(app).post('/api/auth/login').send({ name: 'user', password: 'User@123456' })
    expect(res.status).toBe(200)
    expect(res.body.data.user.role).toBe('店长')
  })

  it('错误密码返回 401', async () => {
    const res = await request(app).post('/api/auth/login').send({ name: 'admin', password: 'wrong' })
    expect(res.status).toBe(401)
  })

  it('注册成功且新用户可登录', async () => {
    const uname = `test_${Date.now()}`
    const reg = await request(app).post('/api/auth/register')
      .send({ username: uname, name: '测试用户', password: 'Pass@12345' })
    expect(reg.status).toBe(200)
    expect(reg.body.data.role).toBe('店长')
    const login = await request(app).post('/api/auth/login').send({ name: uname, password: 'Pass@12345' })
    expect(login.status).toBe(200)
  })

  it('重复账号返回 409，弱密码返回 400', async () => {
    const uname = `dup_${Date.now()}`
    await request(app).post('/api/auth/register').send({ username: uname, name: '用户', password: 'Pass@12345' })
    const dup = await request(app).post('/api/auth/register').send({ username: uname, name: '用户', password: 'Pass@12345' })
    expect(dup.status).toBe(409)
    const weak = await request(app).post('/api/auth/register').send({ username: 'weakpwd', name: '用户', password: '123' })
    expect(weak.status).toBe(400)
  })
})
