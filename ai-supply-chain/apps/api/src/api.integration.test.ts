import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import bcrypt from 'bcryptjs'
import * as XLSX from 'xlsx'
import { db } from './db'
import { createApp } from './app'
import { signToken } from './middleware/auth'
import { cleanupAuditRecords } from './modules/audit/auditService'
import { FORM_SCHEMAS } from './modules/ingest/schemas'

const app = createApp()

async function tokenFor(username: string) {
  const rows = await db.query<{ id: string; tenant_id: string; name: string; role: string; scope: string; amount_permission: number; token_version: number }>(
    'SELECT id,tenant_id,name,role,scope,amount_permission,token_version FROM users WHERE username=?', [username],
  )
  return signToken({
    id: String(rows[0].id), tenantId: String(rows[0].tenant_id), name: String(rows[0].name),
    role: String(rows[0].role), scope: String(rows[0].scope),
    amountPermission: ['城市经理', '供应链计划', '系统管理员'].includes(String(rows[0].role)) || Number(rows[0].amount_permission) === 1,
    tokenVersion: Number(rows[0].token_version ?? 0),
  })
}

describe('MVP 核心闭环 API 集成测试', () => {
  let token = ''
  let issueId = ''

  beforeAll(async () => {
    await db.init()
    // 重置业务状态，保证测试可重复运行
    await db.execute('DELETE FROM tasks')
    await db.execute("UPDATE issues SET status='open'")
    const login = await request(app).post('/api/auth/login').send({ username: 'city_zhang', password: 'demo1234' })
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

  it('失效 sessionId 自动换发新会话而不是报错', async () => {
    const stale = crypto.randomUUID()
    const res = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: '今日晨报', sessionId: stale })
    expect(res.status).toBe(200)
    expect(res.body.data.sessionId).toBeTruthy()
    expect(res.body.data.answer).not.toContain('会话不存在')
  })

  it('登录后可获取预警列表', async () => {
    const res = await request(app).get('/api/issues').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body.code).toBe(0)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.data.length).toBeGreaterThan(0)
    issueId = res.body.data[0].id
  })

  it('数字人四种人设可配置且 Agent 回复随之变化', async () => {
    const config = {
      name: '暖暖', presetId: 'amberManager', assetType: 'glb',
      primaryColor: '#F59E0B', accentColor: '#FDE68A', hairColor: '#92400E', outfitColor: '#D97706',
      accessory: 'headset', expressionSet: ['idle', 'speaking'], voiceEnabled: true, persona: 'warm',
    }
    const saved = await request(app).put('/api/avatar/config').set('Authorization', `Bearer ${token}`).send(config)
    expect(saved.status).toBe(200)
    expect(saved.body.data.config.persona).toBe('warm')

    const loaded = await request(app).get('/api/avatar/config').set('Authorization', `Bearer ${token}`)
    expect(loaded.body.data.config.persona).toBe('warm')

    const reply = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`).send({ message: '今日概览' })
    expect(reply.status).toBe(200)
    expect(reply.body.data.answer).toContain('暖暖跟你说：')
  })

  it('预警详情与方案可获取', async () => {
    const detail = await request(app).get(`/api/issues/${issueId}`).set('Authorization', `Bearer ${token}`)
    expect(detail.status).toBe(200)
    expect(detail.body.data).toHaveProperty('title')

    const sols = await request(app).get(`/api/issues/${issueId}/solutions`).set('Authorization', `Bearer ${token}`)
    expect(sols.status).toBe(200)
    expect(sols.body.data.length).toBeGreaterThan(0)
  })

  it('店长跨店调货被 ABAC 拦截（403）', async () => {
    const storeLogin = await request(app).post('/api/auth/login').send({ username: 'manager_li', password: 'demo1234' })
    const storeToken = storeLogin.body.data.token
    const issues = await request(app).get('/api/issues').set('Authorization', `Bearer ${storeToken}`)
    let crossCase: { issueId: string; solutionId: string } | null = null
    for (const issue of issues.body.data) {
      const sols = await request(app).get(`/api/issues/${issue.id}/solutions`).set('Authorization', `Bearer ${storeToken}`)
      const cross = sols.body.data.find((s: { quantities: { from: string; to: string }[] }) =>
        s.quantities.some((q) => q.from && q.from !== q.to))
      if (cross) { crossCase = { issueId: String(issue.id), solutionId: String(cross.id) }; break }
    }
    expect(crossCase).toBeTruthy()
    if (!crossCase) return
    const res = await request(app).post(`/api/issues/${crossCase.issueId}/confirm`)
      .set('Authorization', `Bearer ${storeToken}`)
      .send({ solutionId: crossCase.solutionId, action: 'confirm' })
    expect(res.status).toBe(403)
  })

  it('人工录入写入标准对象并返回批次回执', async () => {
    const res = await request(app).post('/api/ingest/manual')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'inventory',
        values: {
          snapshotDate: '2026-12-15', locationCode: '杭州龙翔桥店', skuCode: 'SKU-88213', batchCode: 'B-TEST-1215',
          expiryAt: dateOffset(60), qty: 55, stockStatus: '可售', unit: '件', binLocation: 'A-01',
        },
      })
    expect(res.status).toBe(200)
    expect(res.body.data.batch.rejected).toBe(0)
    expect(res.body.data.batch.status).toBe('accepted')
    expect(res.body.data.batch.sourceType).toBe('manual_form')
    expect(res.body.data.batch.templateType).toBe('inventory')
    expect(res.body.data.batch.operatorName).toBeTruthy()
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

  it('点击实时态势指标可让 Agent 核对准确性和可用性', async () => {
    const res = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`)
      .send({
        message: '[snapshot-check] 场景=春节；业态=餐饮连锁；卡片=人员保障；信息=授权者；当前值=4 人；依据=城市经理 2 人、供应链计划 2 人；请确认该权限内实时信息的准确性和可用性',
      })
    expect(res.status).toBe(200)
    expect(res.body.data.answer).toContain('已确认「')
    expect(res.body.data.answer).toContain('准确性：')
    expect(res.body.data.answer).toContain('可用性：')
    expect(res.body.data.reasoning.some((step: string) => step.includes('未使用历史销售数据'))).toBe(true)
    expect(res.body.data.pendingConfirmation).toBeUndefined()
  })

  it('确认预警后生成任务并可推进状态', async () => {
    // 找一条未处理预警
    const issues = await request(app).get('/api/issues').set('Authorization', `Bearer ${token}`)
    const open = issues.body.data.find((i: { status: string }) => i.status === 'open')
    expect(open).toBeTruthy()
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
      const repeated = await request(app).post(`/api/issues/${open.id}/confirm`)
        .set('Authorization', `Bearer ${token}`)
        .send({ solutionId: sol.id, action: 'confirm' })
      expect(repeated.status).toBe(200)
      expect(repeated.body.data.taskGenerated).toBe(false)
      expect(repeated.body.data.taskId).toBe(task.id)

      const adv = await request(app).patch(`/api/tasks/${task.id}/advance`).set('Authorization', `Bearer ${token}`)
      expect(adv.status).toBe(200)
      expect(['approved', 'executing', 'done']).toContain(adv.body.data.status)
    }
  })

  it('已驳回的预警不得再次确认生成任务（状态机防护）', async () => {
    const ref = await db.query<{ tenant_id: string; location_id: string }>('SELECT tenant_id,location_id FROM issues LIMIT 1')
    expect(ref.length).toBeGreaterThan(0)
    const issueId = crypto.randomUUID()
    const solutionId = crypto.randomUUID()
    await db.execute(`INSERT INTO issues(id,tenant_id,location_id,level,title,description,root_cause,confidence,metrics,rule_version,detected_at,status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, [issueId, ref[0].tenant_id, ref[0].location_id, 'mid', '驳回夹具预警', '描述', '原因', 0.6, '{}', 'v2.3', new Date().toISOString(), 'open'])
    await db.execute(`INSERT INTO solutions(id,issue_id,kind,title,description,eta,quantities,synthetic) VALUES(?,?,?,?,?,?,?,?)`,
      [solutionId, issueId, 'recommended', '驳回夹具方案', '描述', '10 分钟', JSON.stringify([{ from: 'A', to: 'A' }]), 1])
    try {
      const rejected = await request(app).post(`/api/issues/${issueId}/confirm`)
        .set('Authorization', `Bearer ${token}`).send({ solutionId, action: 'reject' })
      expect(rejected.status).toBe(200)
      expect(rejected.body.data.status).toBe('rejected')
      const reconfirm = await request(app).post(`/api/issues/${issueId}/confirm`)
        .set('Authorization', `Bearer ${token}`).send({ solutionId, action: 'confirm' })
      expect([400, 409]).toContain(reconfirm.status)
    } finally {
      await db.execute('DELETE FROM solutions WHERE id=?', [solutionId])
      await db.execute('DELETE FROM issues WHERE id=?', [issueId])
    }
  })

  it('方案不属于当前预警时拒绝确认', async () => {
    const ref = await db.query<{ tenant_id: string; location_id: string }>('SELECT tenant_id,location_id FROM issues LIMIT 1')
    expect(ref.length).toBeGreaterThan(0)
    const issues = await request(app).get('/api/issues').set('Authorization', `Bearer ${token}`)
    expect(issues.body.data.length).toBeGreaterThan(0)
    const first = issues.body.data[0]
    const extraIssueId = crypto.randomUUID()
    const extraSolutionId = crypto.randomUUID()
    await db.execute(`INSERT INTO issues(id,tenant_id,location_id,level,title,description,root_cause,confidence,metrics,rule_version,detected_at,status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, [extraIssueId, ref[0].tenant_id, ref[0].location_id, 'high', '夹具预警', '夹具描述', '夹具原因', 0.7, '{}', 'v2.3', new Date().toISOString(), 'open'])
    await db.execute(`INSERT INTO solutions(id,issue_id,kind,title,description,eta,quantities,synthetic) VALUES(?,?,?,?,?,?,?,?)`,
      [extraSolutionId, extraIssueId, 'recommended', '夹具方案', '夹具描述', '10 分钟', JSON.stringify([{ from: 'A', to: 'A' }]), 1])
    try {
      const res = await request(app).post(`/api/issues/${first.id}/confirm`)
        .set('Authorization', `Bearer ${token}`)
        .send({ solutionId: extraSolutionId, action: 'confirm' })
      expect([400, 404]).toContain(res.status)
    } finally {
      await db.execute('DELETE FROM solutions WHERE id=?', [extraSolutionId])
      await db.execute('DELETE FROM issues WHERE id=?', [extraIssueId])
    }
  })

  it('伪造或失效凭证被拒绝', async () => {
    const res = await request(app).get('/api/tasks').set('Authorization', 'Bearer forged.token.value')
    expect(res.status).toBe(401)
  })

  it('预测卡授权后生成真实草稿记录', async () => {
    const brief = await request(app).get('/api/reports/briefing').set('Authorization', `Bearer ${token}`)
    const prompt = brief.body.data.insights.find((i: { kind: string }) =>
      ['stock', 'coverage', 'demand', 'expiry'].includes(i.kind))?.prompt
    expect(prompt).toBeTruthy()
    if (!prompt) return
    const analyzed = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`).send({ message: prompt })
    const confirmationId = analyzed.body.data.pendingConfirmation?.id
    expect(confirmationId).toBeTruthy()

    const finalized = await request(app).post('/api/agent/confirm')
      .set('Authorization', `Bearer ${token}`).send({ confirmationId })
    expect(finalized.status).toBe(200)
    expect(finalized.body.data.humanState).toBe('speaking')
    expect(finalized.body.data.pendingConfirmation?.stage).toBe('execute')

    const confirmed = await request(app).post('/api/agent/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: finalized.body.data.pendingConfirmation.id })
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
    const admin = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123456' })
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
    const admin = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123456' })
    const store = await request(app).post('/api/auth/login').send({ username: 'manager_li', password: 'demo1234' })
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

  it('城市经理未声明城市时返回空数据边界，不退化为全量', async () => {
    const tenant = await db.query<{ id: string }>('SELECT id FROM tenants LIMIT 1')
    const userId = crypto.randomUUID()
    const username = `city_no_scope_${Date.now()}`
    await db.execute('INSERT INTO users(id,tenant_id,username,name,role,scope,password,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [userId, tenant[0].id, username, '无边界城市经理', '城市经理', '未知区域 · 测试', bcrypt.hashSync('Pass@12345', 10), new Date().toISOString()])
    try {
      const login = await request(app).post('/api/auth/login').send({ username, password: 'Pass@12345' })
      expect(login.status).toBe(200)
      const issues = await request(app).get('/api/issues')
        .set('Authorization', `Bearer ${login.body.data.token}`)
      expect(issues.status).toBe(200)
      expect(issues.body.data).toHaveLength(0)
    } finally {
      await db.execute('DELETE FROM users WHERE id=?', [userId])
    }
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
    expect(JSON.stringify(data.insights)).not.toContain('￥')
    expect(data.insights.every((i: { signal: string; prediction: string; suggestion: string }) =>
      i.signal.length <= 60 && i.prediction.length <= 60 && i.suggestion.length <= 60)).toBe(true)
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

  it('统一目录数据源按权限返回场地、库存与运单', async () => {
    const res = await request(app).get('/api/catalog').set('Authorization', `Bearer ${storeToken}`)
    expect(res.status).toBe(200)
    expect(res.body.data.source).toBe('权限内数据库')
    expect(res.body.data.locations.every((l: { name: string }) => storeLocations.includes(l.name))).toBe(true)
    expect(res.body.data.goods.every((g: { locationName: string }) => storeLocations.includes(g.locationName))).toBe(true)
    expect(res.body.data.shipments.every((s: { from: string; to: string }) =>
      storeLocations.includes(s.from) || storeLocations.includes(s.to))).toBe(true)
    expect(res.body.data.sceneInfo['双十一']).toBeTruthy()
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
    expect(outside).toBeTruthy()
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
    const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123456' })
    expect(res.status).toBe(200)
    expect(res.body.data.user.role).toBe('系统管理员')
  })

  it('普通用户账号可登录', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'user', password: 'User@123456' })
    expect(res.status).toBe(200)
    expect(res.body.data.user.role).toBe('店长')
  })

  it('错误密码返回 401', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'wrong' })
    expect(res.status).toBe(401)
  })

  it('注册成功且新用户可登录', async () => {
    const uname = `test_${Date.now()}`
    const reg = await request(app).post('/api/auth/register')
      .send({ username: uname, name: '测试用户', password: 'Pass@12345' })
    expect(reg.status).toBe(200)
    expect(reg.body.data.role).toBe('店长')
    const login = await request(app).post('/api/auth/login').send({ username: uname, password: 'Pass@12345' })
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

  it('管理员授权后旧凭证失效，新凭证获得角色/范围/金额权限', async () => {
    const uname = `auth_${Date.now()}`
    await request(app).post('/api/auth/register').send({ username: uname, name: '待授权用户', password: 'Pass@12345' })
    const targetRows = await db.query<{ id: string; tenant_id: string; name: string; role: string; scope: string; amount_permission: number }>(
      'SELECT id,tenant_id,name,role,scope,amount_permission FROM users WHERE username=?', [uname],
    )
    const adminRows = await db.query<{ id: string; tenant_id: string; name: string; role: string; scope: string; amount_permission: number }>(
      "SELECT id,tenant_id,name,role,scope,amount_permission FROM users WHERE username='admin'",
    )
    const beforeToken = signToken({
      id: String(targetRows[0].id), tenantId: String(targetRows[0].tenant_id), name: String(targetRows[0].name),
      role: String(targetRows[0].role), scope: String(targetRows[0].scope), amountPermission: false,
    })
    const adminToken = signToken({
      id: String(adminRows[0].id), tenantId: String(adminRows[0].tenant_id), name: String(adminRows[0].name),
      role: '系统管理员', scope: String(adminRows[0].scope), amountPermission: true,
    })

    const users = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${adminToken}`)
    expect(users.status).toBe(200)
    const target = users.body.data.find((u: { username: string }) => u.username === uname)
    expect(target).toBeTruthy()
    expect(target.permissions).not.toContain('read:finance')

    const forbidden = await request(app).patch(`/api/admin/users/${target.id}/permissions`)
      .set('Authorization', `Bearer ${beforeToken}`)
      .send({ role: '店长', scope: '杭州龙翔桥店', amountPermission: true })
    expect(forbidden.status).toBe(403)

    const patched = await request(app).patch(`/api/admin/users/${target.id}/permissions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: '店长', scope: '杭州龙翔桥店', amountPermission: true })
    expect(patched.status).toBe(200)
    expect(patched.body.data.permissions).toContain('read:finance')

    const stale = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${beforeToken}`)
    expect(stale.status).toBe(401)

    const updatedRows = await db.query<{ id: string; tenant_id: string; name: string; role: string; scope: string; amount_permission: number; token_version: number }>(
      'SELECT id,tenant_id,name,role,scope,amount_permission,token_version FROM users WHERE username=?', [uname],
    )
    const freshToken = signToken({
      id: String(updatedRows[0].id), tenantId: String(updatedRows[0].tenant_id), name: String(updatedRows[0].name),
      role: String(updatedRows[0].role), scope: String(updatedRows[0].scope), amountPermission: true,
      tokenVersion: Number(updatedRows[0].token_version ?? 0),
    })
    const after = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${freshToken}`)
    expect(after.status).toBe(200)
    expect(after.body.data.amountPermission).toBe(true)
    expect(after.body.data.allowedLocations).toContain('杭州龙翔桥店')
  })
})

describe('安全与会话加固', () => {
  it('登出后令牌立即失效', async () => {
    const token = await tokenFor('city_zhang')
    const before = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    expect(before.status).toBe(200)
    const logout = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`)
    expect(logout.status).toBe(200)
    const after = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    expect(after.status).toBe(401)
    expect(after.body.message).toContain('撤销')
  })

  it('会话上下文跨请求持久化', async () => {
    const token = await tokenFor('city_zhang')
    const first = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`).send({ message: '今天有哪些风险' })
    expect(first.status).toBe(200)
    const sessionId = first.body.data.sessionId
    const second = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`).send({ message: '继续分析', sessionId })
    expect(second.status).toBe(200)
    expect(second.body.data.reasoning.some((step: string) => step.includes('延续上一轮上下文'))).toBe(true)
  })

  it('已生成任务的预警不得直接驳回', async () => {
    const token = await tokenFor('admin')
    const rows = await db.query<{ issue_id: string }>('SELECT issue_id FROM tasks LIMIT 1')
    expect(rows.length).toBeGreaterThan(0)
    if (!rows.length) return
    const sols = await request(app).get(`/api/issues/${rows[0].issue_id}/solutions`).set('Authorization', `Bearer ${token}`)
    expect(sols.body.data.length).toBeGreaterThan(0)
    const res = await request(app).post(`/api/issues/${rows[0].issue_id}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ solutionId: sols.body.data[0].id, action: 'reject' })
    expect(res.status).toBe(400)
  })
})

describe('场景预案标签偏好', () => {
  it('标签可隐藏、排序并写入 Agent 记忆', async () => {
    const token = await tokenFor('city_zhang')
    const scenes = [
      { name: '春节', hidden: false, custom: false },
      { name: '双十一', hidden: true, custom: false },
      { name: '会员日', hidden: false, custom: true },
    ]
    const saved = await request(app).put('/api/playbook/scenes')
      .set('Authorization', `Bearer ${token}`).send({ scenes })
    expect(saved.status).toBe(200)
    expect(saved.body.data.scenes.map((s: { name: string }) => s.name)).toEqual(['春节', '双十一', '会员日'])
    expect(saved.body.data.memory).toContain('双十一')

    const loaded = await request(app).get('/api/playbook/scenes').set('Authorization', `Bearer ${token}`)
    expect(loaded.status).toBe(200)
    expect(loaded.body.data.scenes[0].name).toBe('春节')
    expect(loaded.body.data.scenes.find((s: { name: string }) => s.name === '双十一').hidden).toBe(true)

    const memories = await request(app).get('/api/agent/memories').set('Authorization', `Bearer ${token}`)
    expect(memories.body.data.some((m: { content: string }) => m.content.includes('预案标签偏好'))).toBe(true)
  })

  it('业态偏好可保存并生成业态×节日授权方案', async () => {
    const token = await tokenFor('city_zhang')
    const industry = await request(app).put('/api/playbook/industry')
      .set('Authorization', `Bearer ${token}`).send({ industry: 'restaurant' })
    expect(industry.status).toBe(200)

    const planned = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: '[playbook-plan] 业态=餐饮连锁；节日=春节；请生成执行方案' })
    expect(planned.status).toBe(200)
    expect(planned.body.data.plans[0].items).toHaveLength(6)
    expect(planned.body.data.pendingConfirmation.id).toBeTruthy()
    expect(planned.body.data.plans[0].items.every((item: { screen?: string }) => !!item.screen)).toBe(true)
    expect(planned.body.data.pendingConfirmation.checklist).toHaveLength(8)
    expect(planned.body.data.pendingConfirmation.checklist.find((item: { id: string }) => item.id === 'execution-location')?.options[0])
      .toBe(planned.body.data.pendingConfirmation.checklist.find((item: { id: string }) => item.id === 'execution-location')?.suggestedValue)
    expect(planned.body.data.pendingConfirmation.checklist.find((item: { id: string }) => item.id === 'transfer-qty')?.fieldType).toBe('number')
    expect(planned.body.data.pendingConfirmation.checklist.every((item: { planItemId?: string }) => !!item.planItemId)).toBe(true)
    expect(planned.body.data.reasoning.some((step: string) => step.includes('实时数据边界'))).toBe(true)
    expect(planned.body.data.answer).toContain('权限内实时态势')

    const firstId = planned.body.data.pendingConfirmation.id
    const editedId = planned.body.data.pendingConfirmation.checklist[0].id as string
    const finalized = await request(app).post('/api/agent/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: firstId, values: { [editedId]: '按我的排班：早班 6 人，晚班 4 人' } })
    expect(finalized.status).toBe(200)
    expect(finalized.body.data.humanState).toBe('speaking')
    expect(finalized.body.data.pendingConfirmation?.stage).toBe('execute')
    expect(finalized.body.data.answer).toContain('方案已按 1 项调整定稿')
    // H3: 用户编辑值必须写回对应 plan item 的 suggestion
    expect(finalized.body.data.plans[0].items[0].suggestion).toBe('按我的排班：早班 6 人，晚班 4 人')
    expect(finalized.body.data.plans[0].items[0].edited).toBe(true)

    const editedMemory = await request(app).get('/api/agent/memories').set('Authorization', `Bearer ${token}`)
    expect(editedMemory.body.data.some((m: { content: string }) => m.content.includes('方案调整'))).toBe(true)

    const confirmed = await request(app).post('/api/agent/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: finalized.body.data.pendingConfirmation.id })
    expect(confirmed.status).toBe(200)
    expect(confirmed.body.data.humanState).toBe('speaking')
    expect(confirmed.body.data.answer).toContain('执行授权')
    expect(confirmed.body.data.answer).not.toMatch(/\b[0-9a-f]{8}\b/)
    // 自动节点 done/100%；人工节点保留 manual_required，不伪装自动完成。
    expect(confirmed.body.data.plans[0].items.every((item: { status: string; progress: number; risk: string }) =>
      item.risk === 'manual' || item.status === 'manual_required'
        ? item.status === 'manual_required'
        : item.status === 'done' && item.progress === 100)).toBe(true)
    // 令牌一次性消费：重复提交应被拒绝
    const replay = await request(app).post('/api/agent/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: finalized.body.data.pendingConfirmation.id })
    expect(replay.body.data.humanState).toBe('error')
    expect(replay.body.data.answer).toContain('已被使用')

    // H2: 修订流程保留控件元数据（fieldType/options/unit）
    const planId = confirmed.body.data.plans[0].planId as string
    const revised = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: `[plan-revise:${planId}] 把响应人数改为 8 人` })
    expect(revised.status).toBe(200)
    const revisionChecklist = revised.body.data.pendingConfirmation?.checklist || []
    expect(revisionChecklist.some((item: { fieldType?: string }) => !!item.fieldType)).toBe(true)
  })
})

describe('数字人行为学习与每日复盘', () => {
  it('记录确认响应行为并生成行为画像记忆', async () => {
    const token = await tokenFor('city_zhang')
    const target = crypto.randomUUID()
    const event = await request(app).post('/api/events')
      .set('Authorization', `Bearer ${token}`)
      .send({ events: [
        {
          eventType: 'confirmation.executed', targetId: target,
          payload: { summary: '用户完成授权，较久后执行', latencyMs: 1_800_000, latencyBucket: 'later', reminders: 4 },
        },
        {
          eventType: 'confirmation.dismissed', targetId: target,
          payload: { summary: '用户关闭确认窗口未执行', latencyMs: 20_000, latencyBucket: 'immediate', reminders: 1 },
        },
        {
          eventType: 'confirmation.dismissed', targetId: target,
          payload: { summary: '用户再次关闭确认窗口未执行', latencyMs: 30_000, latencyBucket: 'immediate', reminders: 2 },
        },
      ] })
    expect(event.status).toBe(200)

    const adminToken = await tokenFor('admin')
    const job = await request(app).post('/api/admin/agent/jobs/behaviorReview/trigger')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(job.status).toBe(200)

    const memories = await request(app).get('/api/agent/memories').set('Authorization', `Bearer ${token}`)
    expect(memories.body.data.some((m: { content: string }) => m.content.includes('行为画像') || m.content.includes('每日复盘'))).toBe(true)

    const anomalies = await request(app).get('/api/events/anomalies').set('Authorization', `Bearer ${token}`)
    expect(anomalies.status).toBe(200)
    expect(anomalies.body.data.some((a: { kind: string }) => a.kind === 'confirmation_avoidance')).toBe(true)
  })

  it('习惯性方案调整会进入画像与异常观察', async () => {
    const token = await tokenFor('admin')
    const planA = crypto.randomUUID()
    const planB = crypto.randomUUID()
    const recorded = await request(app).post('/api/events')
      .set('Authorization', `Bearer ${token}`)
      .send({ events: [
        { eventType: 'plan.revised', targetId: planA, payload: { planId: planA, field: '库存快照', from: '20 件', to: '35 件', summary: '调整库存数量' } },
        { eventType: 'plan.revised', targetId: planA, payload: { planId: planA, field: '执行地点', from: '龙翔桥店', to: '湖滨店', summary: '调整执行地点' } },
        { eventType: 'plan.revised', targetId: planB, payload: { planId: planB, field: '库存快照', from: '10 件', to: '18 件', summary: '再次调整库存数量' } },
        { eventType: 'agent.confirm.result', payload: { stage: 'execute', summary: '执行前确认完成' } },
        { eventType: 'agent.confirm.result', payload: { stage: 'execute', summary: '执行前确认完成' } },
      ] })
    expect(recorded.status).toBe(200)

    const job = await request(app).post('/api/admin/agent/jobs/behaviorReview/trigger')
      .set('Authorization', `Bearer ${token}`)
    expect(job.status).toBe(200)

    const memories = await request(app).get('/api/agent/memories').set('Authorization', `Bearer ${token}`)
    expect(memories.body.data.some((m: { content: string }) => m.content.includes('习惯调整型'))).toBe(true)
    expect(memories.body.data.some((m: { content: string }) => m.content.includes('库存快照'))).toBe(true)

    const anomalies = await request(app).get('/api/events/anomalies').set('Authorization', `Bearer ${token}`)
    expect(anomalies.body.data.some((a: { kind: string }) => a.kind === 'plan_revision_cluster')).toBe(true)
  })
})

describe('组织架构与细粒度权限', () => {
  let adminToken = ''
  let managerToken = ''

  beforeAll(async () => {
    // 直接用 signToken 签发，避免短时间多次登录触发全局限流（429）。
    adminToken = await tokenFor('admin')
    managerToken = await tokenFor('manager_li')
  })

  it('总览返回四类连接器、权限点与官方授权说明，且不泄露凭据', async () => {
    const res = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    expect(res.body.data.connectors).toHaveLength(4)
    expect(res.body.data.permissionPoints.length).toBeGreaterThanOrEqual(10)
    expect(res.body.data.guides.feishu.steps.length).toBeGreaterThan(0)
    // Agent 助手为所有账号标配，不作为可配置权限点；权限点均带中文名称
    expect(res.body.data.permissionPoints.some((p: { code: string }) => p.code === 'agent.execute')).toBe(false)
    expect(res.body.data.permissionPoints.every((p: { name: string }) => !!p.name && !/^[a-z]+\.[a-z]+$/.test(p.name))).toBe(true)
    expect(res.body.data.locations.length).toBeGreaterThan(0)
    // 凭据引用必须为空（仅服务端引用位），不下发任何真实密钥值
    expect(res.body.data.connectors.every((c: { credentialsRef: string }) => c.credentialsRef === '')).toBe(true)
  })

  it('权限矩阵返回五对象四动作、范围维度与七类角色默认授权', async () => {
    const res = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    const data = res.body.data
    const codes = new Set<string>(data.permissionPoints.map((p: { code: string }) => p.code))
    for (const mod of ['region', 'store', 'people', 'goods', 'metric']) {
      for (const action of ['view', 'manage', 'export', 'approve']) {
        expect(codes.has(`${mod}.${action}`)).toBe(true)
      }
    }
    expect(data.permissionPoints.length).toBeGreaterThanOrEqual(20)
    expect(data.permissionMeta?.actions).toEqual({ read: '查看', write: '管理', approve: '审批', export: '导出' })
    expect(Object.keys(data.permissionMeta?.scopeDimensions || {})).toEqual(['region', 'city', 'store', 'warehouse', 'category'])
    expect(data.permissionMeta?.sensitiveFields.some((f: { key: string }) => f.key === 'purchase_cost')).toBe(true)
    const exportPoint = data.permissionPoints.find((p: { code: string }) => p.code === 'goods.export')
    expect(exportPoint.action).toBe('export')
    expect(exportPoint.scopeDimensions).toContain('category')
    expect(exportPoint.fieldScope).toContain('supplier_quote')
    const roles = new Set<string>(data.rolePermissions.map((r: { role: string }) => r.role))
    for (const role of ['系统管理员', '总部供应链/采购', '城市经理', '店长', '门店收货员', '仓库人员', '物流人员']) {
      expect(roles.has(role)).toBe(true)
    }
  })

  it('非管理员不能组织同步与权限分配', async () => {
    const sync = await request(app).post('/api/org/org/sync')
      .set('Authorization', `Bearer ${managerToken}`).send({ provider: 'feishu' })
    expect(sync.status).toBe(403)
    const grant = await request(app).put('/api/org/permissions/role')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ role: '店长', codes: ['store.view'], dataScope: 'store' })
    expect(grant.status).toBe(403)
  })

  it('管理员配置角色权限时支持导出动作、范围维度与敏感字段', async () => {
    const grant = await request(app).put('/api/org/permissions/role')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: '物流人员', codes: ['store.view', 'goods.export'], dataScope: 'store',
        scopeNames: ['华东配送仓'], scopeDimensions: ['warehouse', 'category'], fieldScope: ['driver_phone'] })
    expect(grant.status).toBe(200)
    const row = grant.body.data.find((r: { role: string; permissionCode: string }) => r.role === '物流人员' && r.permissionCode === 'goods.export')
    expect(row).toBeDefined()
    expect(row.scopeDimensions).toContain('warehouse')
    expect(row.fieldScope).toContain('driver_phone')
  })

  it('OA 授权状态机：发起 → 回调成功 → 手动同步生成组织快照', async () => {
    const start = await request(app).post('/api/org/connectors/authorize')
      .set('Authorization', `Bearer ${adminToken}`).send({ provider: 'feishu' })
    expect(start.status).toBe(200)
    expect(start.body.data.status).toBe('authorizing')
    expect(start.body.data.steps.length).toBeGreaterThan(0)

    const callback = await request(app).post('/api/org/connectors/callback')
      .set('Authorization', `Bearer ${adminToken}`).send({ provider: 'feishu' })
    expect(callback.status).toBe(200)
    expect(callback.body.data.status).toBe('connected')

    const synced = await request(app).post('/api/org/org/sync')
      .set('Authorization', `Bearer ${adminToken}`).send({ provider: 'feishu' })
    expect(synced.status).toBe(200)
    expect(synced.body.data.nodes.length).toBeGreaterThan(0)
    expect(synced.body.data.nodes.some((n: { kind: string }) => n.kind === 'role')).toBe(true)
  })

  it('回调失败停留在授权中并允许重试', async () => {
    await request(app).post('/api/org/connectors/authorize')
      .set('Authorization', `Bearer ${adminToken}`).send({ provider: 'oss' })
    const fail = await request(app).post('/api/org/connectors/callback')
      .set('Authorization', `Bearer ${adminToken}`).send({ provider: 'oss', simulateError: true })
    expect(fail.status).toBe(200)
    expect(fail.body.data.connected).toBe(false)
    expect(fail.body.data.status).toBe('authorizing')
    const retry = await request(app).post('/api/org/connectors/callback')
      .set('Authorization', `Bearer ${adminToken}`).send({ provider: 'oss' })
    expect(retry.body.data.status).toBe('connected')
  })

  it('外部角色映射可保存并参与数据范围补充', async () => {
    const mapping = await request(app).post('/api/org/org/mappings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ provider: 'feishu', externalRole: '华东区经理', internalRole: '城市经理', scope: '杭州市' })
    expect(mapping.status).toBe(200)
    expect(mapping.body.data.internalRole).toBe('城市经理')
    const overview = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    expect(overview.body.data.orgMappings.some((m: { externalRole: string }) => m.externalRole === '华东区经理')).toBe(true)
  })

  it('角色权限分配后旧凭证失效（token_version 递增）', async () => {
    // 先为仓库主管签发凭证（此时 token_version 基准为当前值）
    const oldToken = await tokenFor('warehouse_chen')
    const saved = await request(app).put('/api/org/permissions/role')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: '仓库主管', codes: ['store.view', 'store.manage'], dataScope: 'store', scopeNames: ['杭州龙翔桥店'] })
    expect(saved.status).toBe(200)
    expect(saved.body.data.some((p: { permissionCode: string }) => p.permissionCode === 'store.manage')).toBe(true)
    expect(saved.body.data[0].scopeNames).toContain('杭州龙翔桥店')
    // 权限分配递增 token_version，旧凭证的 ver 失配 → 401
    const stale = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`)
    expect(stale.status).toBe(401)
  })

  it('场景临时授权创建、列表展示与到期收紧开关', async () => {
    const now = new Date()
    const to = new Date(now.getTime() + 3 * 86400000)
    const created = await request(app).post('/api/org/permissions/scenario')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '春节餐饮大促临时提权', scene: '春节', industry: '餐饮连锁',
        role: '店长', permissionCodes: ['goods.approve', 'people.approve'],
        effectiveFrom: now.toISOString(), effectiveTo: to.toISOString(), autoRevoke: true,
      })
    expect(created.status).toBe(200)
    expect(created.body.data.permissionCodes).toContain('goods.approve')
    const id = created.body.data.id as string
    const overview = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    expect(overview.body.data.activeGrantCount).toBeGreaterThan(0)
    const toggled = await request(app).patch(`/api/org/permissions/scenario/${id}/enabled`)
      .set('Authorization', `Bearer ${adminToken}`).send({ enabled: false })
    expect(toggled.status).toBe(200)
    expect(toggled.body.data.enabled).toBe(false)
  })
})

describe('分层组织权限体系', () => {
  let adminToken = ''
  let cityToken = ''

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
    cityToken = await tokenFor('city_zhang')
  })

  it('组织树一次加载：含决策层/部门/大区/城市/门店与负责人', async () => {
    const res = await request(app).get('/api/org/tree').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    const { nodes, assignees, locations } = res.body.data
    expect(nodes.length).toBeGreaterThan(5)
    expect(nodes.some((n: { kind: string }) => n.kind === 'decision')).toBe(true)
    expect(nodes.some((n: { kind: string }) => n.kind === 'store')).toBe(true)
    expect(assignees.some((a: { primary: boolean }) => a.primary === true)).toBe(true)
    expect(locations.length).toBeGreaterThan(0)
    // 一主：同节点最多一个主负责人
    const primaryByNode = new Map<string, number>()
    assignees.forEach((a: { nodeId: string; primary: boolean }) => {
      if (a.primary) primaryByNode.set(a.nodeId, (primaryByNode.get(a.nodeId) || 0) + 1)
    })
    expect([...primaryByNode.values()].every((count) => count === 1)).toBe(true)
  })

  it('层级约束：下级权限超出上级被拒绝', async () => {
    const tree = await request(app).get('/api/org/tree').set('Authorization', `Bearer ${adminToken}`)
    const store = tree.body.data.nodes.find((n: { kind: string; name: string }) => n.kind === 'store' && n.name === '杭州龙翔桥店')
    // 子节点上级为城市经理（city scope / 3 项权限），提交全部权限 + all 范围应越权
    const denied = await request(app).post('/api/org/tree/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nodeId: store.id, items: [{
        userId: (await db.query<{ id: string }>('SELECT id FROM users WHERE username=?', ['manager_li']))[0].id,
        primary: true, role: '店长', dataScope: 'all',
        scopeNames: ['杭州龙翔桥店'], permissionCodes: ['store.view', 'goods.view', 'people.view', 'metric.view', 'people.manage'],
      }] })
    expect(denied.status).toBe(400)
    expect(denied.body.message).toContain('不得超出上级')
  })

  it('层级约束：严格小于上级的权限直接通过', async () => {
    const tree = await request(app).get('/api/org/tree').set('Authorization', `Bearer ${adminToken}`)
    const store = tree.body.data.nodes.find((n: { kind: string; name: string }) => n.kind === 'store' && n.name === '宁波鼓楼店')
    const liId = (await db.query<{ id: string }>('SELECT id FROM users WHERE username=?', ['manager_li']))[0].id
    const okRes = await request(app).post('/api/org/tree/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nodeId: store.id, items: [{
        userId: liId, primary: true, role: '店长', dataScope: 'store',
        scopeNames: ['宁波鼓楼店'], permissionCodes: ['store.view'],
      }] })
    expect(okRes.status).toBe(200)
    expect(okRes.body.data.applied).toBe(1)
    expect(okRes.body.data.needsConfirm).toHaveLength(0)
  })

  it('层级约束：权限等于上级生成确认令牌，上级确认后写入，令牌不可重复消费', async () => {
    const tree = await request(app).get('/api/org/tree').set('Authorization', `Bearer ${adminToken}`)
    const store = tree.body.data.nodes.find((n: { kind: string; name: string }) => n.kind === 'store' && n.name === '深圳南山店')
    const chenId = (await db.query<{ id: string }>('SELECT id FROM users WHERE username=?', ['warehouse_chen']))[0].id
    // 深圳市主负责人 planner_wang：city 范围 + 4 项功能权限；构造完全相同 → 需要确认令牌
    const equal = await request(app).post('/api/org/tree/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nodeId: store.id, items: [{
        userId: chenId, primary: false, role: '供应链计划', dataScope: 'city',
        scopeNames: [], permissionCodes: ['store.view', 'people.view', 'goods.view', 'metric.view'],
      }] })
    expect(equal.status).toBe(200)
    expect(equal.body.data.applied).toBe(0)
    expect(equal.body.data.needsConfirm.length).toBe(1)
    const token = equal.body.data.needsConfirm[0].token as string
    // 上级深圳市主负责人 planner_wang 消费令牌
    const superiorToken = await tokenFor('planner_wang')
    const confirmed = await request(app).post('/api/org/tree/confirm')
      .set('Authorization', `Bearer ${superiorToken}`).send({ token })
    expect(confirmed.status).toBe(200)
    expect(confirmed.body.data.applied).toBe(1)
    // 令牌一次性消费，再次使用应失败
    const reused = await request(app).post('/api/org/tree/confirm')
      .set('Authorization', `Bearer ${superiorToken}`).send({ token })
    expect(reused.status).toBe(400)
  })

  it('批量赋权在单事务内完成，失败回滚（含不存在节点）', async () => {
    const liId = (await db.query<{ id: string }>('SELECT id FROM users WHERE username=?', ['manager_li']))[0].id
    const res = await request(app).post('/api/org/tree/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nodeId: 'not-exist-node', items: [{
        userId: liId, primary: true, role: '店长', dataScope: 'store', scopeNames: [], permissionCodes: ['store.view'],
      }] })
    expect(res.status).toBe(400)
    expect(res.body.message).toContain('节点不存在')
  })

  it('角色与权限（含预设）均可删除，且删除后不再自动恢复', async () => {
    // 重置种子标记后重新触发预设写入，保证测试可重复运行
    const tenant = (await db.query<{ tenant_id: string }>('SELECT tenant_id FROM users WHERE username=?', ['admin']))[0].tenant_id
    await db.execute('DELETE FROM org_seed_state WHERE tenant_id=? AND kind IN (?,?)', [tenant, 'roles', 'points'])
    const overview = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    const presetRole = overview.body.data.roleConfigs.find((r: { isPreset: boolean }) => r.isPreset)
    const presetPoint = overview.body.data.permissionPoints.find((p: { isPreset?: boolean }) => p.isPreset)
    expect(presetRole).toBeTruthy()
    expect(presetPoint).toBeTruthy()
    const delRole = await request(app).delete(`/api/org/config/roles/${presetRole.id}`).set('Authorization', `Bearer ${adminToken}`)
    expect(delRole.status).toBe(200)
    const delPoint = await request(app).delete(`/api/org/config/points/${presetPoint.id}`).set('Authorization', `Bearer ${adminToken}`)
    expect(delPoint.status).toBe(200)
    const after = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    expect(after.body.data.roleConfigs.some((r: { id: string }) => r.id === presetRole.id)).toBe(false)
    expect(after.body.data.permissionPoints.some((p: { id: string }) => p.id === presetPoint.id)).toBe(false)
  })

  it('地区首次加载带热门城市预设大区', async () => {
    const res = await request(app).get('/api/org/regions').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    expect(res.body.data.length).toBeGreaterThanOrEqual(5)
    expect(res.body.data.some((r: { name: string }) => r.name === '华东')).toBe(true)
    const east = res.body.data.find((r: { name: string }) => r.name === '华东')
    expect(east.cities).toContain('上海')
    expect(east.cities).toContain('杭州')
  })

  it('自定义大区增删改与城市归类', async () => {
    const name = `测试大区-${Date.now()}`
    const created = await request(app).post('/api/org/regions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name, description: '集成测试大区', cities: ['杭州市', '宁波市'] })
    expect(created.status).toBe(200)
    expect(created.body.data.cities).toContain('杭州市')
    const id = created.body.data.id as string
    const updated = await request(app).post(`/api/org/regions/${id}/cities`)
      .set('Authorization', `Bearer ${adminToken}`).send({ cities: ['深圳市'] })
    expect(updated.body.data.cities).toEqual(['深圳市'])
    const removed = await request(app).delete(`/api/org/regions/${id}`).set('Authorization', `Bearer ${adminToken}`)
    expect(removed.status).toBe(200)
  })

  it('点击人员汇总其角色、权限与管辖范围', async () => {
    const liId = (await db.query<{ id: string }>('SELECT id FROM users WHERE username=?', ['manager_li']))[0].id
    const res = await request(app).get(`/api/org/tree/person/${liId}`).set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    expect(res.body.data.userId).toBe(liId)
    expect(Array.isArray(res.body.data.nodes)).toBe(true)
    expect(res.body.data.nodes.length).toBeGreaterThan(0)
  })

  it('无编辑权限者不能改动组织树，管理者可增删改部门', async () => {
    const storeToken = await tokenFor('user')
    const denied = await request(app).post('/api/org/tree/node')
      .set('Authorization', `Bearer ${storeToken}`)
      .send({ kind: 'store', name: '越权节点' })
    expect(denied.status).toBe(403)
    const allowed = await request(app).post('/api/org/tree/node')
      .set('Authorization', `Bearer ${cityToken}`)
      .send({ kind: 'department', name: '测试编辑部门' })
    expect(allowed.status).toBe(200)
    await request(app).delete(`/api/org/tree/node/${allowed.body.data.id}`).set('Authorization', `Bearer ${cityToken}`)
  })

  it('组织权限操作写入 Agent 事件记忆', async () => {
    const events = await db.query<{ event_type: string }>(
      "SELECT event_type FROM agent_events WHERE tenant_id=? AND event_type LIKE 'org.%' ORDER BY occurred_at DESC LIMIT 10",
      [(await db.query<{ tenant_id: string }>('SELECT tenant_id FROM users WHERE username=?', ['admin']))[0].tenant_id],
    )
    expect(events.length).toBeGreaterThan(0)
    expect(events.some((e) => e.event_type === 'org.assignee.set' || e.event_type === 'org.node.create')).toBe(true)
  })

  it('Agent 组织习惯建议返回组织树概览与层级提醒', async () => {
    const res = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ message: '帮我看看组织架构和权限分配习惯' })
    expect(res.status).toBe(200)
    expect(res.body.data.answer).toContain('组织树')
    expect(res.body.data.answer).toContain('真小于上级')
  })
})

describe('组织接口与 Agent 写操作的角色越权防护', () => {
  let adminToken = ''
  let cityToken = ''
  let storeToken = ''

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
    cityToken = await tokenFor('city_zhang')
    storeToken = await tokenFor('user')
  })

  it('店长不能读取组织总览/组织树/导出，管理者可以', async () => {
    for (const path of ['/api/org/overview', '/api/org/tree', '/api/org/export']) {
      const denied = await request(app).get(path).set('Authorization', `Bearer ${storeToken}`)
      expect(denied.status, `${path} 应拒绝店长`).toBe(403)
    }
    const allowed = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${cityToken}`)
    expect(allowed.status).toBe(200)
  })

  it('城市经理不能操作管理员级连接器配置', async () => {
    for (const [method, path] of [['post', '/api/org/connectors/reset'], ['get', '/api/org/connectors']] as const) {
      const denied = await request(app)[method](path).set('Authorization', `Bearer ${cityToken}`)
      expect(denied.status, `${path} 应拒绝城市经理`).toBe(403)
    }
    const allowed = await request(app).get('/api/org/connectors').set('Authorization', `Bearer ${adminToken}`)
    expect(allowed.status).toBe(200)
  })

  it('未登录访问组织接口返回 401', async () => {
    const res = await request(app).get('/api/org/overview')
    expect(res.status).toBe(401)
  })

  it('店长不能通过 REST 接口推进任务，管理者可以', async () => {
    const tasks = await db.query<{ id: string }>('SELECT id FROM tasks LIMIT 1')
    if (!tasks.length) return
    const denied = await request(app).patch(`/api/tasks/${tasks[0].id}/advance`)
      .set('Authorization', `Bearer ${storeToken}`).send({})
    expect(denied.status).toBe(403)
    const allowed = await request(app).patch(`/api/tasks/${tasks[0].id}/advance`)
      .set('Authorization', `Bearer ${adminToken}`).send({})
    expect(allowed.status).toBe(200)
  })
})

function dateOffset(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function workbookBuffer(sheetName: string, rows: unknown[][]): Buffer {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName)
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

describe('P1-A 数据底座：F0–F5 统一录入管线', () => {
  let adminToken = ''
  let storeToken = ''
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`.toUpperCase()
  const locCode = `ST-${suffix}`.slice(0, 20)
  const locName = `测试门店${suffix}`
  const skuCode = `SKU-${suffix}`.slice(0, 32)
  const batchCode = `B${suffix}`.slice(0, 40)
  const docNo = `PO-${suffix}`.slice(0, 40)
  const receiptNo = `RCV-${suffix}`.slice(0, 40)
  const today = dateOffset(0)
  const expiry = dateOffset(60)
  const produced = dateOffset(-30)
  const orderedAt = dateOffset(-2)
  const expectedAt = dateOffset(3)

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
    storeToken = await tokenFor('manager_li')
  })

  it('F0→F5 参考数据链路：标准对象落库、批次回执可追溯、F5 短收生成待复核异常', async () => {
    const locRes = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'location',
      values: { code: locCode, name: locName, type: '门店', org: '华东大区', tempZones: '常温,冷藏', area: 5000, status: '启用' },
    })
    expect(locRes.status).toBe(200)
    expect(locRes.body.data.batch.status).toBe('accepted')
    expect(locRes.body.data.batch.accepted).toBe(1)
    const locRows = await db.query<{ id: string; type: string; temp_zones: string; org_name: string }>('SELECT * FROM locations WHERE code=?', [locCode])
    expect(locRows).toHaveLength(1)
    expect(locRows[0].type).toBe('store')
    expect(JSON.parse(locRows[0].temp_zones)).toEqual(['常温', '冷藏'])
    expect(locRows[0].org_name).toBe('华东大区')

    const barcode = String(60_000_000 + (Date.now() % 9_999_999)).slice(0, 8)
    const skuRes = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'product',
      values: {
        skuCode, name: '农夫山泉饮用天然水 550ml', barcode, category: '饮料/包装水', brand: '农夫山泉',
        purchaseUnit: '箱', storageUnit: '瓶', salesUnit: '瓶', conversion: '1 箱=24 瓶',
        shelfLifeDays: 730, tempZone: '常温', supplier: '华东食品供应商A',
      },
    })
    expect(skuRes.status).toBe(200)
    expect(skuRes.body.data.batch.status).toBe('accepted')
    const skuRows = await db.query<{ id: string; unit: string; barcode: string; conversion: string; shelf_life_days: number }>(
      'SELECT * FROM skus WHERE code=?', [skuCode])
    expect(skuRows).toHaveLength(1)
    expect(skuRows[0].unit).toBe('瓶')
    expect(skuRows[0].barcode).toBe(barcode)
    expect(Number(skuRows[0].shelf_life_days)).toBe(730)

    const invRes = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'inventory',
      values: {
        snapshotDate: today, locationCode: locCode, skuCode, batchCode, producedAt: produced, expiryAt: expiry,
        qty: 480, unit: '瓶', stockStatus: '可售', binLocation: 'A-03-02',
      },
    })
    expect(invRes.status).toBe(200)
    expect(invRes.body.data.batch.status).toBe('accepted')
    const snapRows = await db.query<{ id: string; quantity: number; available: number; source: string; synthetic: number; stock_status: string; business_date: string; batch_id: string }>(
      'SELECT * FROM snapshots WHERE location_id=? AND sku_id=? AND business_date=?', [locRows[0].id, skuRows[0].id, today])
    expect(snapRows).toHaveLength(1)
    expect(Number(snapRows[0].quantity)).toBe(480)
    expect(Number(snapRows[0].available)).toBe(480)
    expect(snapRows[0].source).toBe('manual_form')
    expect(Number(snapRows[0].synthetic)).toBe(0)
    expect(snapRows[0].stock_status).toBe('可售')
    expect(snapRows[0].batch_id).toBeTruthy()
    const batchRows = await db.query<{ expiry_at: string; produced_at: string }>('SELECT * FROM batches WHERE id=?', [snapRows[0].batch_id])
    expect(batchRows[0].expiry_at).toBe(expiry)
    expect(batchRows[0].produced_at).toBe(produced)

    // 幂等：同业务键同内容重复提交不新增快照
    const invAgain = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'inventory',
      values: {
        snapshotDate: today, locationCode: locCode, skuCode, batchCode, producedAt: produced, expiryAt: expiry,
        qty: 480, unit: '瓶', stockStatus: '可售', binLocation: 'A-03-02',
      },
    })
    expect(invAgain.status).toBe(200)
    expect(invAgain.body.data.batch.status).toBe('accepted')
    const snapCount = await db.query('SELECT id FROM snapshots WHERE location_id=? AND sku_id=? AND business_date=?', [locRows[0].id, skuRows[0].id, today])
    expect(snapCount).toHaveLength(1)

    const salesRes = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'sales',
      values: { salesDate: today, storeCode: locCode, skuCode, qty: 36, unit: '瓶', amount: 64.8, recordType: '销售' },
    })
    expect(salesRes.status).toBe(200)
    expect(salesRes.body.data.batch.status).toBe('accepted')
    const salesRows = await db.query<{ quantity: number; amount: number; record_type: string; synthetic: number; unit: string }>(
      'SELECT * FROM sales_facts WHERE location_id=? AND sku_id=? AND business_date=? AND record_type=?', [locRows[0].id, skuRows[0].id, today, '销售'])
    expect(salesRows).toHaveLength(1)
    expect(Number(salesRows[0].quantity)).toBe(36)
    expect(Number(salesRows[0].amount)).toBeCloseTo(64.8)
    expect(Number(salesRows[0].synthetic)).toBe(0)

    const inboundRes = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'inbound',
      values: {
        docNo, docType: '采购单', supplierOrSource: '华东食品供应商A', skuCode, qty: 240, unit: '瓶',
        orderedAt, expectedAt, status: '在途',
      },
    })
    expect(inboundRes.status).toBe(200)
    expect(inboundRes.body.data.batch.status).toBe('accepted')
    const orderRows = await db.query<{ order_qty: number; status: string; synthetic: number }>('SELECT * FROM inbound_orders WHERE doc_no=?', [docNo])
    expect(orderRows).toHaveLength(1)
    expect(Number(orderRows[0].order_qty)).toBe(240)
    expect(orderRows[0].status).toBe('在途')

    // 同业务键不同内容默认拒绝；显式覆盖后更新为版本 2（保留导入批次）
    const conflict = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'inbound',
      values: {
        docNo, docType: '采购单', supplierOrSource: '华东食品供应商A', skuCode, qty: 250, unit: '瓶',
        orderedAt, expectedAt, status: '在途',
      },
    })
    expect(conflict.status).toBe(200)
    expect(conflict.body.data.batch.status).toBe('rejected')
    expect(conflict.body.data.errors.some((e: { reason: string }) => e.reason.includes('显式选择覆盖'))).toBe(true)
    const overwriteRes = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'inbound', overwrite: true,
      values: {
        docNo, docType: '采购单', supplierOrSource: '华东食品供应商A', skuCode, qty: 250, unit: '瓶',
        orderedAt, expectedAt, status: '在途',
      },
    })
    expect(overwriteRes.status).toBe(200)
    expect(overwriteRes.body.data.batch.status).toBe('accepted')
    const updatedOrder = await db.query<{ order_qty: number; import_batch_id: string }>('SELECT * FROM inbound_orders WHERE doc_no=?', [docNo])
    expect(Number(updatedOrder[0].order_qty)).toBe(250)
    expect(updatedOrder[0].import_batch_id).toBe(overwriteRes.body.data.batch.batchId)

    const receiptRes = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'receipt',
      values: {
        receiptNo, relatedDocNo: docNo, locationCode: locCode, skuCode, batchCode, expiryAt: expiry,
        expectedQty: 240, receivedQty: 236, unit: '瓶', diffType: '短收', receivedAt: `${today} 09:30`,
        receiver: '店员A', status: '待复核',
      },
    })
    expect(receiptRes.status).toBe(200)
    expect(receiptRes.body.data.batch.status).toBe('accepted')
    const receiptRows = await db.query<{ id: string; status: string; diff_type: string }>('SELECT * FROM receipt_records WHERE receipt_no=?', [receiptNo])
    expect(receiptRows).toHaveLength(1)
    expect(receiptRows[0].diff_type).toBe('短收')
    expect(receiptRows[0].status).toBe('待复核')
    const excRows = await db.query<{ id: string; status: string }>('SELECT * FROM receipt_exceptions WHERE receipt_no=?', [receiptNo])
    expect(excRows).toHaveLength(1)
    expect(excRows[0].status).toBe('待复核')

    // 店长无权复核收货异常；有权限角色复核后才可关单
    const deniedReview = await request(app).post(`/api/ingest/exceptions/${excRows[0].id}/review`)
      .set('Authorization', `Bearer ${storeToken}`).send({ decision: 'confirm' })
    expect(deniedReview.status).toBe(403)
    const approvedReview = await request(app).post(`/api/ingest/exceptions/${excRows[0].id}/review`)
      .set('Authorization', `Bearer ${adminToken}`).send({ decision: 'confirm', note: '核对无误' })
    expect(approvedReview.status).toBe(200)
    expect(approvedReview.body.data.status).toBe('已复核')
    const reviewedReceipt = await db.query<{ status: string; reviewed_by: string }>('SELECT * FROM receipt_records WHERE receipt_no=?', [receiptNo])
    expect(reviewedReceipt[0].status).toBe('已复核')
    expect(reviewedReceipt[0].reviewed_by).toBeTruthy()

    // 批次回执与明细可查，原始行可下钻
    const batches = await request(app).get('/api/ingest/batches').set('Authorization', `Bearer ${adminToken}`)
    expect(batches.status).toBe(200)
    expect(batches.body.data.some((b: { batchId: string }) => b.batchId === receiptRes.body.data.batch.batchId)).toBe(true)
    const detail = await request(app).get(`/api/ingest/batches/${receiptRes.body.data.batch.batchId}`).set('Authorization', `Bearer ${adminToken}`)
    expect(detail.status).toBe(200)
    expect(detail.body.data.rows).toHaveLength(1)
    expect(detail.body.data.rows[0].raw.receiptNo).toBe(receiptNo)
  })

  it('Excel 导入：模板列序校验、成功入库、重复文件幂等、错误行整批回滚', async () => {
    const headers = ['内部商品编码', '商品名称', '条码', '品类', '品牌', '采购单位', '仓储单位', '销售单位', '包装换算', '保质期天', '温区', '供应商']
    const excelSku = `SKU-X${suffix}`.slice(0, 32)
    const fileBuffer = workbookBuffer('product', [headers, [excelSku, 'Excel 导入商品', '', '其他', '', '箱', '件', '件', '1 箱=12 件', 365, '常温', '']])
    const uploaded = await request(app).post('/api/ingest/excel').set('Authorization', `Bearer ${adminToken}`)
      .field('type', 'product').attach('file', fileBuffer, 'product.xlsx')
    expect(uploaded.status).toBe(200)
    expect(uploaded.body.data.batch.status).toBe('accepted')
    expect(uploaded.body.data.batch.accepted).toBe(1)
    expect(uploaded.body.data.batch.sourceType).toBe('excel')
    expect(uploaded.body.data.batch.fileName).toBe('product.xlsx')
    expect(uploaded.body.data.batch.fileHash).toMatch(/^[a-f0-9]{64}$/)
    expect(uploaded.body.data.batch.operatorName).toBeTruthy()

    // 相同文件重复上传：提示原批次号，不新增标准对象
    const duplicate = await request(app).post('/api/ingest/excel').set('Authorization', `Bearer ${adminToken}`)
      .field('type', 'product').attach('file', fileBuffer, 'product.xlsx')
    expect(duplicate.status).toBe(200)
    expect(duplicate.body.data.duplicate).toBe(true)
    expect(duplicate.body.data.originalBatchId).toBe(uploaded.body.data.batch.batchId)
    const skuCount = await db.query('SELECT id FROM skus WHERE code=?', [excelSku])
    expect(skuCount).toHaveLength(1)

    // 含错误行：整批 0 行入库，返回行号/字段/原因
    const locHeaders = ['位置编码', '位置名称', '位置类型', '所属组织', '温区能力', '面积或库容', '状态']
    const goodCode = `EA-${suffix}`.slice(0, 20)
    const badCode = `EB-${suffix}`.slice(0, 20)
    const badBuffer = workbookBuffer('location', [
      locHeaders,
      [goodCode, '有效门店', '门店', '华东大区', '常温', 100, '启用'],
      [badCode, '', '门店', '华东大区', '常温', 100, '启用'],
    ])
    const rejected = await request(app).post('/api/ingest/excel').set('Authorization', `Bearer ${adminToken}`)
      .field('type', 'location').attach('file', badBuffer, 'location.xlsx')
    expect(rejected.status).toBe(200)
    expect(rejected.body.data.batch.status).toBe('rejected')
    expect(rejected.body.data.batch.accepted).toBe(0)
    expect(rejected.body.data.batch.rejected).toBe(2)
    expect(rejected.body.data.errors.some((e: { row: number; field: string }) => e.row === 3 && e.field === '位置名称')).toBe(true)
    expect((await db.query('SELECT id FROM locations WHERE code=?', [goodCode])).length).toBe(0)
    expect((await db.query('SELECT id FROM locations WHERE code=?', [badCode])).length).toBe(0)

    // 表头/列顺序不匹配：直接拒绝
    const wrongHeader = workbookBuffer('location', [['位置名称', '位置编码'], ['x', 'y']])
    const headerRejected = await request(app).post('/api/ingest/excel').set('Authorization', `Bearer ${adminToken}`)
      .field('type', 'location').attach('file', wrongHeader, 'location.xlsx')
    expect(headerRejected.status).toBe(400)
    expect(headerRejected.body.message).toContain('表头不匹配')

    // 模板下载：Sheet 名与列顺序与 PRD 一致
    const templateRes = await request(app).get('/api/ingest/template/product').set('Authorization', `Bearer ${adminToken}`)
      .buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
        res.on('end', () => cb(null, Buffer.concat(chunks)))
      })
    expect(templateRes.status).toBe(200)
    expect(templateRes.headers['content-type']).toContain('spreadsheetml')
    const wb = XLSX.read(templateRes.body as Buffer, { type: 'buffer' })
    expect(wb.SheetNames).toContain('product')
    const templateRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.product, { header: 1 })
    expect(templateRows[0]).toEqual(headers)
  })

  it('数据权限边界：店长不能向无权门店录入或导入库存', async () => {
    const res = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${storeToken}`).send({
      type: 'inventory',
      values: { snapshotDate: today, locationCode: '深圳南山店', skuCode: 'SKU-88213', qty: 10, stockStatus: '可售' },
    })
    expect(res.status).toBe(200)
    expect(res.body.data.batch.status).toBe('rejected')
    expect(res.body.data.errors.some((e: { reason: string }) => e.reason.includes('超出当前数据权限范围'))).toBe(true)
  })

  it('旧版类型别名与字段别名仍走同一管线，不再直接写原始字符串', async () => {
    const res = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'inventory_snapshot',
      values: { capturedAt: today, location: '杭州龙翔桥店', sku: 'SKU-88213', batchCode: 'B-LEGACY-1', expiryAt: dateOffset(60), qty: 66, stockStatus: '可售' },
    })
    expect(res.status).toBe(200)
    expect(res.body.data.batch.status).toBe('accepted')
    expect(res.body.data.batch.templateType).toBe('inventory')
  })
})

describe('P1-B/C 沙箱映射层、连接器同步与全量复核', () => {
  let adminToken = ''
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`.toUpperCase()
  const today = dateOffset(0)
  const expiry = dateOffset(60)
  const produced = dateOffset(-10)

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
  })

  it('沙箱连接器 wms-a：字段/值映射进入标准对象，事件 ID 幂等与游标推进', async () => {
    const lot1 = `LOTA-${suffix}`.slice(0, 40)
    const lot2 = `LOTA2-${suffix}`.slice(0, 40)
    const events = [
      {
        eventId: `evt-a1-${suffix}`, objectType: 'inventory',
        payload: {
          snap_date: today.replace(/-/g, '/'), loc_code: '杭州龙翔桥店', item_no: 'SKU-88213', lot: lot1,
          mfg_date: produced.replace(/-/g, '/'), exp_date: expiry.replace(/-/g, '/'), qty_on_hand: 30,
          uom: 'BTL', state: 'AVAILABLE', bin: 'B-01',
        },
      },
      {
        eventId: `evt-a2-${suffix}`, objectType: 'inventory',
        payload: {
          snap_date: today, loc_code: '杭州龙翔桥店', item_no: 'SKU-88213', lot: lot2,
          exp_date: expiry, qty_on_hand: 8, uom: 'BTL', state: 'LOCKED', bin: 'B-02',
        },
      },
      {
        eventId: `evt-a3-${suffix}`, objectType: 'inventory',
        payload: {
          snap_date: today, loc_code: '杭州龙翔桥店', item_no: 'SKU-88213', lot: `LOTBAD-${suffix}`.slice(0, 40),
          qty_on_hand: 4, uom: 'BTL', state: 'UNKNOWN', bin: 'B-03',
        },
      },
    ]
    const created = await request(app).post('/api/connectors').set('Authorization', `Bearer ${adminToken}`).send({
      name: '测试 WMS-A', domain: 'wms', vendor: 'wms-a', protocol: 'mcp', environment: 'sandbox', config: { events },
    })
    expect(created.status).toBe(200)
    const connectorId = created.body.data.id as string
    expect(connectorId).toBeTruthy()

    const mappings = await request(app).get(`/api/connectors/${connectorId}/mappings`).set('Authorization', `Bearer ${adminToken}`)
    expect(mappings.status).toBe(200)
    expect(mappings.body.data.fieldMappings.length).toBeGreaterThan(0)
    expect(mappings.body.data.valueMappings.length).toBeGreaterThan(0)

    const sync = await request(app).post(`/api/connectors/${connectorId}/sync`)
      .set('Authorization', `Bearer ${adminToken}`).send({ mode: 'incremental' })
    expect(sync.status).toBe(200)
    expect(sync.body.data).toMatchObject({ fetched: 3, accepted: 2, rejected: 1, skipped: 0, cursor: '3' })

    const snaps = await db.query<{
      quantity: number; available: number; stock_status: string; bin_location: string; unit: string; synthetic: number; source: string
    }>(`SELECT sn.* FROM snapshots sn JOIN batches b ON b.id=sn.batch_id WHERE b.code=? AND sn.business_date=?`, [lot1, today])
    expect(snaps).toHaveLength(1)
    expect(Number(snaps[0].quantity)).toBe(30)
    expect(snaps[0].stock_status).toBe('可售')
    expect(snaps[0].bin_location).toBe('B-01')
    expect(snaps[0].unit).toBe('瓶')
    expect(Number(snaps[0].synthetic)).toBe(1)
    expect(snaps[0].source).toBe('connector')
    const locked = await db.query<{ stock_status: string; locked: number; available: number }>(
      `SELECT sn.* FROM snapshots sn JOIN batches b ON b.id=sn.batch_id WHERE b.code=? AND sn.business_date=?`, [lot2, today])
    expect(locked).toHaveLength(1)
    expect(locked[0].stock_status).toBe('锁定')
    expect(Number(locked[0].available)).toBe(0)
    expect(Number(locked[0].locked)).toBe(8)

    const raw = await request(app).get(`/api/connectors/${connectorId}/raw`).set('Authorization', `Bearer ${adminToken}`)
    expect(raw.body.data).toHaveLength(3)
    const bad = raw.body.data.find((r: { eventId: string }) => r.eventId === `evt-a3-${suffix}`)
    expect(bad.status).toBe('rejected')
    expect(bad.error).toContain('允许值')

    const again = await request(app).post(`/api/connectors/${connectorId}/sync`)
      .set('Authorization', `Bearer ${adminToken}`).send({ mode: 'incremental' })
    expect(again.body.data).toMatchObject({ fetched: 0, accepted: 0, skipped: 0 })
    const full = await request(app).post(`/api/connectors/${connectorId}/sync`)
      .set('Authorization', `Bearer ${adminToken}`).send({ mode: 'full' })
    expect(full.body.data).toMatchObject({ fetched: 3, accepted: 0, skipped: 3 })
    await request(app).delete(`/api/connectors/${connectorId}`).set('Authorization', `Bearer ${adminToken}`)
  })

  it('更换厂商 wms-b：仅新增映射配置与内外 ID 绑定，核心管线不改', async () => {
    const lot = `LOTB-${suffix}`.slice(0, 40)
    const events = [{
      eventId: `evt-b1-${suffix}`, objectType: 'inventory',
      payload: {
        snapshotDate: today, storeId: 'EXT-STORE-1', skuId: 'EXT-SKU-1', lotNo: lot,
        expiryDate: expiry.replace(/-/g, '/'), onHand: 12, statusCode: 'ON_HAND', locationBin: 'C-02',
      },
    }]
    const created = await request(app).post('/api/connectors').set('Authorization', `Bearer ${adminToken}`).send({
      name: '测试 WMS-B', domain: 'wms', vendor: 'wms-b', protocol: 'api', environment: 'sandbox', config: { events },
    })
    expect(created.status).toBe(200)
    const connectorId = created.body.data.id as string
    for (const binding of [
      { entityType: 'location', externalId: 'EXT-STORE-1', internalId: '杭州龙翔桥店' },
      { entityType: 'sku', externalId: 'EXT-SKU-1', internalId: 'SKU-88213' },
    ]) {
      const res = await request(app).post(`/api/connectors/${connectorId}/bindings`)
        .set('Authorization', `Bearer ${adminToken}`).send(binding)
      expect(res.status).toBe(200)
    }
    const sync = await request(app).post(`/api/connectors/${connectorId}/sync`)
      .set('Authorization', `Bearer ${adminToken}`).send({ mode: 'incremental' })
    expect(sync.status).toBe(200)
    expect(sync.body.data).toMatchObject({ fetched: 1, accepted: 1, rejected: 0 })
    const snaps = await db.query<{ quantity: number; stock_status: string; bin_location: string }>(
      `SELECT sn.* FROM snapshots sn JOIN batches b ON b.id=sn.batch_id WHERE b.code=? AND sn.business_date=?`, [lot, today])
    expect(snaps).toHaveLength(1)
    expect(Number(snaps[0].quantity)).toBe(12)
    expect(snaps[0].stock_status).toBe('可售')
    expect(snaps[0].bin_location).toBe('C-02')
    await request(app).delete(`/api/connectors/${connectorId}`).set('Authorization', `Bearer ${adminToken}`)
  })

  it('自定义厂商：映射可重新定义，映射版本可保存与回滚', async () => {
    const lot = `LOTC-${suffix}`.slice(0, 40)
    const events = [{
      eventId: `evt-c1-${suffix}`, objectType: 'inventory',
      payload: { q: 7, d: today, l: '杭州龙翔桥店', s: 'SKU-88213', lot, p: produced, exp: expiry, st: 'OK', bin: 'D-01' },
    }]
    const created = await request(app).post('/api/connectors').set('Authorization', `Bearer ${adminToken}`).send({
      name: '自定义厂商', domain: 'wms', vendor: 'custom-x', protocol: 'webhook', environment: 'sandbox', config: { events },
    })
    expect(created.status).toBe(200)
    const connectorId = created.body.data.id as string
    const fieldMappings = [
      { externalField: 'q', internalField: 'qty', transform: 'number' },
      { externalField: 'd', internalField: 'snapshotDate', transform: 'date' },
      { externalField: 'l', internalField: 'locationCode' },
      { externalField: 's', internalField: 'skuCode' },
      { externalField: 'lot', internalField: 'batchCode' },
      { externalField: 'p', internalField: 'producedAt', transform: 'date' },
      { externalField: 'exp', internalField: 'expiryAt', transform: 'date' },
      { externalField: 'st', internalField: 'stockStatus' },
      { externalField: 'bin', internalField: 'binLocation' },
    ]
    const valueMappings = [{ fieldName: 'stockStatus', externalValue: 'OK', internalValue: '可售' }]
    const put = await request(app).put(`/api/connectors/${connectorId}/mappings`).set('Authorization', `Bearer ${adminToken}`)
      .send({ objectType: 'inventory', fieldMappings, valueMappings })
    expect(put.status).toBe(200)
    const saved = await request(app).post(`/api/connectors/${connectorId}/mapping-versions`)
      .set('Authorization', `Bearer ${adminToken}`).send({ objectType: 'inventory', note: '初始映射' })
    expect(saved.status).toBe(200)
    expect(saved.body.data.version).toBe('v1')
    const broken = await request(app).put(`/api/connectors/${connectorId}/mappings`).set('Authorization', `Bearer ${adminToken}`)
      .send({ objectType: 'inventory', fieldMappings: [{ externalField: 'q', internalField: 'skuCode' }] })
    expect(broken.status).toBe(200)
    const rollback = await request(app).post(`/api/connectors/${connectorId}/mapping-versions/${saved.body.data.id}/rollback`)
      .set('Authorization', `Bearer ${adminToken}`).send({})
    expect(rollback.status).toBe(200)
    const sync = await request(app).post(`/api/connectors/${connectorId}/sync`)
      .set('Authorization', `Bearer ${adminToken}`).send({ mode: 'incremental' })
    expect(sync.status).toBe(200)
    expect(sync.body.data).toMatchObject({ fetched: 1, accepted: 1, rejected: 0 })
    const snaps = await db.query<{ quantity: number; stock_status: string }>(
      `SELECT sn.* FROM snapshots sn JOIN batches b ON b.id=sn.batch_id WHERE b.code=? AND sn.business_date=?`, [lot, today])
    expect(snaps).toHaveLength(1)
    expect(Number(snaps[0].quantity)).toBe(7)
    expect(snaps[0].stock_status).toBe('可售')
    await request(app).delete(`/api/connectors/${connectorId}`).set('Authorization', `Bearer ${adminToken}`)
  })

  it('每日全量复核：差异只入人工确认队列，不自动覆盖，确认/驳回均留痕', async () => {
    const first = await request(app).post('/api/recheck/run').set('Authorization', `Bearer ${adminToken}`).send({})
    expect(first.status).toBe(200)
    expect(first.body.data.baseline).toBe(true)

    const locCode = `RV-${suffix}`.slice(0, 20)
    const created = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
      type: 'location', values: { code: locCode, name: '复核门店', type: '门店', org: '华东大区', status: '启用' },
    })
    expect(created.status).toBe(200)
    expect(created.body.data.batch.status).toBe('accepted')

    const second = await request(app).post('/api/recheck/run').set('Authorization', `Bearer ${adminToken}`).send({})
    expect(second.status).toBe(200)
    expect(second.body.data.added).toBeGreaterThanOrEqual(1)
    const diffs = await request(app).get('/api/recheck/diffs?status=pending').set('Authorization', `Bearer ${adminToken}`)
    const added = diffs.body.data.find((d: { objectType: string; objectKey: string; diffType: string }) =>
      d.objectType === 'location' && d.objectKey === locCode && d.diffType === 'added')
    expect(added).toBeTruthy()
    expect(added.after.name).toBe('复核门店')

    const confirm = await request(app).post(`/api/recheck/diffs/${added.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`).send({ decision: 'confirm', note: '已核对' })
    expect(confirm.status).toBe(200)
    expect(confirm.body.data.status).toBe('confirmed')
    const repeated = await request(app).post(`/api/recheck/diffs/${added.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`).send({ decision: 'confirm' })
    expect(repeated.status).toBe(409)

    // 标准对象变化后复核生成 changed 差异；驳回差异不修改标准对象
    await db.execute('UPDATE locations SET name=? WHERE code=?', ['复核门店改名', locCode])
    const third = await request(app).post('/api/recheck/run').set('Authorization', `Bearer ${adminToken}`).send({})
    expect(third.status).toBe(200)
    expect(third.body.data.changed).toBeGreaterThanOrEqual(1)
    const pending = await request(app).get('/api/recheck/diffs?status=pending&objectType=location').set('Authorization', `Bearer ${adminToken}`)
    const changed = pending.body.data.find((d: { objectKey: string; diffType: string }) => d.objectKey === locCode && d.diffType === 'changed')
    expect(changed).toBeTruthy()
    expect(changed.before.name).toBe('复核门店')
    expect(changed.after.name).toBe('复核门店改名')
    const reject = await request(app).post(`/api/recheck/diffs/${changed.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`).send({ decision: 'reject', note: '不采纳' })
    expect(reject.status).toBe(200)
    expect(reject.body.data.status).toBe('rejected')
    const locRow = await db.query<{ name: string }>('SELECT name FROM locations WHERE code=?', [locCode])
    expect(locRow[0].name).toBe('复核门店改名')
    await db.execute('DELETE FROM locations WHERE code=?', [locCode])
  })
})

describe('P2 权限收口：字段级脱敏、品类范围与审计保留', () => {
  let adminToken = ''
  let cityToken = ''
  let storeToken = ''

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
    cityToken = await tokenFor('city_zhang')
    storeToken = await tokenFor('manager_li')
  })

  it('字段级权限：店长看不到成本/报价/合同价，城市经理可见成本，管理员可见全部', async () => {
    const store = await request(app).get('/api/catalog').set('Authorization', `Bearer ${storeToken}`)
    expect(store.status).toBe(200)
    expect(store.body.data.goods.length).toBeGreaterThan(0)
    expect(store.body.data.goods.every((g: Record<string, unknown>) =>
      !('purchase_cost' in g) && !('supplier_quote' in g) && !('contract_price' in g))).toBe(true)

    const city = await request(app).get('/api/catalog').set('Authorization', `Bearer ${cityToken}`)
    expect(city.status).toBe(200)
    expect(city.body.data.goods.length).toBeGreaterThan(0)
    expect(city.body.data.goods.every((g: Record<string, unknown>) => 'purchase_cost' in g)).toBe(true)
    expect(city.body.data.goods.every((g: Record<string, unknown>) =>
      !('supplier_quote' in g) && !('contract_price' in g))).toBe(true)

    const admin = await request(app).get('/api/catalog').set('Authorization', `Bearer ${adminToken}`)
    expect(admin.status).toBe(200)
    expect(admin.body.data.goods.length).toBeGreaterThan(0)
    expect(admin.body.data.goods.every((g: Record<string, unknown>) =>
      'purchase_cost' in g && 'supplier_quote' in g && 'contract_price' in g)).toBe(true)
  })

  it('品类范围：配置后仅返回品类范围内的货品，越权品类不下发', async () => {
    const tenant = await db.query<{ id: string }>('SELECT id FROM tenants LIMIT 1')
    const userId = crypto.randomUUID()
    const username = `cat_tester_${Date.now()}`
    const now = new Date().toISOString()
    await db.execute('INSERT INTO users(id,tenant_id,username,name,role,scope,password,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [userId, tenant[0].id, username, '品类测试员', '供应链计划', '全市', bcrypt.hashSync('Pass@12345', 10), now])
    await db.execute(
      `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,scope_dimensions,field_scope,category_scope,permission_codes,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [crypto.randomUUID(), tenant[0].id, crypto.randomUUID(), userId, 0, '供应链计划', 'all', '[]',
        '["category"]', '[]', '["常温乳品"]', '["goods.view"]', now, now],
    )
    try {
      const token = await tokenFor(username)
      const res = await request(app).get('/api/catalog').set('Authorization', `Bearer ${token}`)
      expect(res.status).toBe(200)
      expect(res.body.data.goods.length).toBeGreaterThan(0)
      expect(res.body.data.goods.every((g: { category: string }) => g.category === '常温乳品')).toBe(true)
      expect(res.body.data.goods.some((g: { skuCode: string }) => g.skuCode === 'SKU-77120')).toBe(false)
    } finally {
      await db.execute('DELETE FROM node_assignees WHERE user_id=?', [userId])
      await db.execute('DELETE FROM users WHERE id=?', [userId])
    }
  })

  it('角色权限配置支持品类范围并持久化', async () => {
    await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    const res = await request(app).put('/api/org/permissions/role')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        role: '仓库人员', codes: ['goods.view'], dataScope: 'store',
        scopeDimensions: ['category'], categoryScope: ['冷冻食品'],
      })
    expect(res.status).toBe(200)
    expect(res.body.data.some((r: { role: string; categoryScope?: string[] }) =>
      r.role === '仓库人员' && (r.categoryScope || []).includes('冷冻食品'))).toBe(true)
  })

  it('审计保留策略：90 天以前记录被清理，90 天内保留', async () => {
    const tenant = await db.query<{ id: string }>('SELECT id FROM tenants LIMIT 1')
    const oldId = crypto.randomUUID()
    const recentId = crypto.randomUUID()
    const oldDate = new Date(Date.now() - 91 * 86_400_000).toISOString()
    const recentDate = new Date(Date.now() - 10 * 86_400_000).toISOString()
    await db.execute('INSERT INTO audit_records(id,tenant_id,actor_id,actor,action,target,occurred_at) VALUES(?,?,?,?,?,?,?)',
      [oldId, tenant[0].id, 'test', 'test', 'audit.old', 'x', oldDate])
    await db.execute('INSERT INTO audit_records(id,tenant_id,actor_id,actor,action,target,occurred_at) VALUES(?,?,?,?,?,?,?)',
      [recentId, tenant[0].id, 'test', 'test', 'audit.recent', 'x', recentDate])
    try {
      await cleanupAuditRecords(90)
      expect((await db.query('SELECT id FROM audit_records WHERE id=?', [oldId])).length).toBe(0)
      expect((await db.query('SELECT id FROM audit_records WHERE id=?', [recentId])).length).toBe(1)
    } finally {
      await db.execute('DELETE FROM audit_records WHERE id=?', [recentId])
    }
  })
})

describe('P4 人-场-货：三业态模拟数据、节假日时段依据与 Excel 导入导出', () => {
  let adminToken = ''
  let storeToken = ''
  const SIM_DATE = '2026-12-18'

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
    storeToken = await tokenFor('manager_li')
  })

  it('模拟数据覆盖 3 个业态（商超便利 / 餐饮连锁 / 医药健康）且数量充足', async () => {
    for (const industry of ['supermarket', 'restaurant', 'health']) {
      const locs = await db.query('SELECT id FROM locations WHERE industry=?', [industry])
      const skus = await db.query<{ name: string }>('SELECT name FROM skus WHERE industry=?', [industry])
      const snaps = await db.query(
        'SELECT sn.id FROM snapshots sn JOIN locations l ON l.id=sn.location_id WHERE l.industry=? AND sn.business_date<>\'\'', [industry])
      const sales = await db.query('SELECT f.id FROM sales_facts f JOIN locations l ON l.id=f.location_id WHERE l.industry=?', [industry])
      const ships = await db.query('SELECT id FROM shipments WHERE industry=?', [industry])
      expect(locs.length, `${industry} locations`).toBeGreaterThanOrEqual(3)
      expect(skus.length, `${industry} skus`).toBeGreaterThanOrEqual(6)
      expect(skus.every((sku) => !/圣诞|元旦/.test(sku.name)), `${industry} 无具体节日名称`).toBe(true)
      expect(snaps.length, `${industry} snapshots`).toBeGreaterThanOrEqual(18)
      expect(sales.length, `${industry} sales`).toBeGreaterThanOrEqual(100)
      expect(ships.length, `${industry} shipments`).toBeGreaterThanOrEqual(4)
    }
  })

  it('节假日时段上下文：节前备货期 / 节假日高峰 / 节后回归期，不绑定具体节日', async () => {
    const res = await request(app).get('/api/planning/context').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data.phases.map((p: { name: string }) => p.name)).toEqual(['节前备货期', '节假日高峰', '节后回归期'])
    expect(data.phase.name).toBe('节假日高峰')
    expect(data.phases.every((p: { label: string }) => p.label.includes('节假日时段'))).toBe(true)
    expect(data.shiftWindows.length).toBeGreaterThanOrEqual(4)
    expect(data.shiftWindows.some((s: { label: string }) => s.label.includes('晚高峰'))).toBe(true)
    expect(data.industries.map((i: { id: string }) => i.id)).toEqual([
      'supermarket', 'restaurant', 'health', 'automotive', 'laundry', 'apparel', 'beauty', 'digital', 'mompet', 'home',
    ])
    expect(JSON.stringify(data)).not.toMatch(/圣诞|元旦/)
    const pre = await request(app).get('/api/planning/context?phase=pre').set('Authorization', `Bearer ${adminToken}`)
    expect(pre.body.data.phase.name).toBe('节前备货期')
  })

  it('人-场-货概览：三个业态均产出实时数据驱动的预警与多套方案', async () => {
    for (const industry of ['supermarket', 'restaurant', 'health']) {
      const res = await request(app).get(`/api/planning/overview?industry=${industry}&date=${SIM_DATE}&phase=peak&time=19:00`)
        .set('Authorization', `Bearer ${adminToken}`)
      expect(res.status, industry).toBe(200)
      const data = res.body.data
      expect(data.industry.id).toBe(industry)
      expect(data.synthetic).toBe(true)
      expect(data.context.phase.name).toBe('节假日高峰')
      expect(data.context.phases).toHaveLength(3)
      expect(data.people.length).toBeGreaterThanOrEqual(3)
      expect(data.venues.length).toBeGreaterThanOrEqual(3)
      expect(data.goods.length).toBeGreaterThanOrEqual(12)
      expect(data.risks.length).toBeGreaterThan(0)
      expect(data.risks.every((r: { signal: string; prediction: string; suggestion: string; synthetic: boolean }) =>
        !!r.signal && !!r.prediction && !!r.suggestion && r.synthetic === true)).toBe(true)
      expect(data.plans.length).toBeGreaterThanOrEqual(2)
      expect(data.plans.some((p: { kind: string }) => p.kind === 'recommended')).toBe(true)
      expect(data.plans.some((p: { kind: string }) => p.kind === 'alternative')).toBe(true)
      expect(data.plans.every((p: { basis: string }) => p.basis.includes('业务需求') && p.basis.includes('节假日时段'))).toBe(true)
      expect(data.marketing.phase).toBe('节假日高峰')
      expect(data.marketing.themes.length).toBeGreaterThan(0)
      expect(data.marketing.industryActions.length).toBeGreaterThan(0)
      expect(data.shifts.length).toBeGreaterThanOrEqual(4)
      expect(data.people[0].slots.length).toBeGreaterThanOrEqual(4)
      expect(JSON.stringify(data)).not.toMatch(/圣诞|元旦/)
    }
    const pre = await request(app).get(`/api/planning/overview?industry=restaurant&date=${SIM_DATE}&phase=pre`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(pre.status).toBe(200)
    expect(pre.body.data.marketing.phase).toBe('节前备货期')
    expect(pre.body.data.context.phase.demandMultiplier).toBeLessThan(2.1)
  })

  it('规划数据继承权限边界：店长仅能看到本店；品类范围限制货品', async () => {
    const restaurant = await request(app).get(`/api/planning/overview?industry=restaurant&date=${SIM_DATE}`)
      .set('Authorization', `Bearer ${storeToken}`)
    expect(restaurant.status).toBe(200)
    expect(restaurant.body.data.venues).toHaveLength(0)
    expect(restaurant.body.data.people).toHaveLength(0)

    const supermarket = await request(app).get(`/api/planning/overview?industry=supermarket&date=${SIM_DATE}`)
      .set('Authorization', `Bearer ${storeToken}`)
    expect(supermarket.status).toBe(200)
    expect(supermarket.body.data.venues.length).toBeGreaterThan(0)
    expect(supermarket.body.data.venues.every((v: { locationName: string }) => v.locationName === '杭州龙翔桥店')).toBe(true)

    const tenant = await db.query<{ id: string }>('SELECT id FROM tenants LIMIT 1')
    const userId = crypto.randomUUID()
    const username = `plan_cat_${Date.now()}`
    const now = new Date().toISOString()
    await db.execute('INSERT INTO users(id,tenant_id,username,name,role,scope,password,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [userId, tenant[0].id, username, '品类规划员', '供应链计划', '全市', bcrypt.hashSync('Pass@12345', 10), now])
    await db.execute(
      `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,scope_dimensions,field_scope,category_scope,permission_codes,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [crypto.randomUUID(), tenant[0].id, crypto.randomUUID(), userId, 0, '供应链计划', 'all', '[]',
        '["category"]', '[]', '["招牌菜"]', '["goods.view"]', now, now],
    )
    try {
      const token = await tokenFor(username)
      const res = await request(app).get(`/api/planning/overview?industry=restaurant&date=${SIM_DATE}`)
        .set('Authorization', `Bearer ${token}`)
      expect(res.status).toBe(200)
      expect(res.body.data.goods.length).toBeGreaterThan(0)
      expect(res.body.data.goods.every((g: { category: string }) => g.category === '招牌菜')).toBe(true)
    } finally {
      await db.execute('DELETE FROM node_assignees WHERE user_id=?', [userId])
      await db.execute('DELETE FROM users WHERE id=?', [userId])
    }
  })

  it('Excel 导出：标准数据列顺序与导入模板一致，作战计划包含时段/人/场/货/风险/方案', async () => {
    const parseBinary = (res: { on: (event: string, cb: (chunk: Buffer) => void) => void }, cb: (err: null, body: Buffer) => void) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
      res.on('end', () => cb(null, Buffer.concat(chunks)))
    }
    const std = await request(app).get('/api/export/standard?types=location,product,inventory')
      .set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(parseBinary)
    expect(std.status).toBe(200)
    expect(std.headers['content-type']).toContain('spreadsheetml')
    const wb = XLSX.read(std.body as Buffer, { type: 'buffer' })
    expect(wb.SheetNames).toEqual(['location', 'product', 'inventory'])
    const locRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.location, { header: 1 })
    expect(locRows[0]).toEqual(FORM_SCHEMAS.location.headers)
    expect(locRows.length).toBeGreaterThan(1)
    const invRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.inventory, { header: 1 })
    expect(invRows[0]).toEqual(FORM_SCHEMAS.inventory.headers)
    expect(invRows.length).toBeGreaterThan(1)

    // 店长导出仅包含本店数据
    const storeStd = await request(app).get('/api/export/standard?types=location,inventory')
      .set('Authorization', `Bearer ${storeToken}`).buffer(true).parse(parseBinary)
    expect(storeStd.status).toBe(200)
    const swb = XLSX.read(storeStd.body as Buffer, { type: 'buffer' })
    const storeLocRows = XLSX.utils.sheet_to_json<unknown[]>(swb.Sheets.location, { header: 1 })
    expect(storeLocRows).toHaveLength(2)
    expect(storeLocRows[1][1]).toBe('杭州龙翔桥店')

    const plan = await request(app).get(`/api/planning/export?industry=restaurant&date=${SIM_DATE}`)
      .set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(parseBinary)
    expect(plan.status).toBe(200)
    expect(plan.headers['content-type']).toContain('spreadsheetml')
    const pwb = XLSX.read(plan.body as Buffer, { type: 'buffer' })
    expect(pwb.SheetNames).toEqual(['时段策略', '人', '场', '货', '风险预警', '人场货调配', '作战计划', '任务清单', '建议方案'])
    const strategy = XLSX.utils.sheet_to_json<unknown[]>(pwb.Sheets['时段策略'], { header: 1 })
    expect(strategy[0]).toContain('节假日时段')
    expect(strategy.length).toBeGreaterThan(1)
  })
})

describe('P4 扩展：12 月场景日历、10 业态、场景概率、作战计划与结构化场地/多商品运单', () => {
  let adminToken = ''

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
  })

  it('场景日历返回 12 个月、当前月与临近下一个节假日', async () => {
    const res = await request(app).get('/api/playbook/calendar?date=2026-12-18').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data.months).toHaveLength(12)
    expect(data.currentMonth).toBe(12)
    expect(data.nextHoliday?.name).toBe('圣诞节')
    expect(data.nextHoliday?.date).toBe('2026-12-25')
    expect(data.nextHoliday?.daysLeft).toBe(7)
    expect(data.months.every((m: { holidays: unknown[] }) => Array.isArray(m.holidays))).toBe(true)
    expect(Object.keys(data.sceneMonths).length).toBeGreaterThanOrEqual(10)
    const july = await request(app).get('/api/playbook/calendar?date=2026-12-18&month=7').set('Authorization', `Bearer ${adminToken}`)
    expect(july.body.data.monthHolidays.some((h: { name: string }) => h.name === '暑期档')).toBe(true)
  })

  it('场景概率与作战计划：业态 × 节假日时段 × 场景生成最佳方案、备选、人场货调配与任务清单', async () => {
    const res = await request(app).get('/api/planning/overview?industry=supermarket&date=2026-12-18&phase=peak&scene=圣诞节')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data.scene?.name).toBe('圣诞节')
    expect(data.sceneProbability.score).toBeGreaterThanOrEqual(0)
    expect(data.sceneProbability.score).toBeLessThanOrEqual(100)
    expect(['高', '中', '低']).toContain(data.sceneProbability.level)
    expect(data.sceneProbability.factors.length).toBeGreaterThanOrEqual(3)
    expect(data.parameterSources.standardKeys.length).toBeGreaterThan(0)
    expect(data.parameterSources.realtimeKeys.length).toBeGreaterThan(0)
    const bp = data.battlePlan
    expect(bp.plans).toHaveLength(3)
    expect(bp.bestPlan.planId).toBe(bp.plans[0].planId)
    expect(bp.alternatives).toHaveLength(2)
    expect(bp.pillars.map((p: { key: string }) => p.key)).toEqual(['ren', 'chang', 'huo'])
    expect(bp.pillars.every((p: { gap: string; allocation: string[]; steps: string[] }) => !!p.gap && p.allocation.length > 0 && p.steps.length > 0)).toBe(true)
    expect(bp.tasks.length).toBeGreaterThanOrEqual(4)
    expect(bp.tasks.every((t: { title: string; ownerRole: string; sla: string; priority: string }) => !!t.title && !!t.ownerRole && !!t.sla && !!t.priority)).toBe(true)
    const best = bp.bestPlan
    expect(best.confidence).toBeGreaterThan(0)
    expect(best.feasibility).toBeGreaterThan(0)
    expect(best.feasibilityLabel).toBeTruthy()
    expect(best.risks.length).toBeGreaterThan(0)
    expect(best.editableParams.length).toBeGreaterThanOrEqual(4)
    expect(best.editableParams.every((p: { key: string; label: string; min: number; max: number; step: number; source: string }) => !!p.key && !!p.label && p.max > p.min && p.step > 0 && !!p.source)).toBe(true)
    expect(best.tasks.length).toBeGreaterThanOrEqual(4)
    // 置信度按冒泡顺序降序
    for (let i = 0; i < bp.plans.length - 1; i += 1) {
      expect(bp.plans[i].confidence).toBeGreaterThanOrEqual(bp.plans[i + 1].confidence)
    }
  })

  it('用户历史参数可保存并在后续规划中优先采用', async () => {
    const before = await request(app).get('/api/planning/params?industry=restaurant').set('Authorization', `Bearer ${adminToken}`)
    expect(before.status).toBe(200)
    expect(before.body.data.merged.safetyStockDays).toBeGreaterThan(0)
    expect(before.body.data.sources.safetyStockDays).toBe('行业标准')
    const saved = await request(app).put('/api/planning/params').set('Authorization', `Bearer ${adminToken}`)
      .send({ industry: 'restaurant', params: { safetyStockDays: 6, venueBufferPct: 18, leadTimeHours: 10, serviceLevel: 93 } })
    expect(saved.status).toBe(200)
    expect(saved.body.data.user.safetyStockDays).toBe(6)
    expect(saved.body.data.merged.safetyStockDays).toBe(6)
    expect(saved.body.data.sources.safetyStockDays).toBe('用户历史')
    const after = await request(app).get('/api/planning/params?industry=restaurant').set('Authorization', `Bearer ${adminToken}`)
    expect(after.body.data.merged.safetyStockDays).toBe(6)
    expect(after.body.data.sources.safetyStockDays).toBe('用户历史')
    const overview = await request(app).get('/api/planning/overview?industry=restaurant&date=2026-12-18&scene=元旦')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(overview.status).toBe(200)
    expect(overview.body.data.parameterSources.userHistory).toBe(true)
    expect(overview.body.data.parameterSources.userOverrideKeys).toContain('safetyStockDays')
  })

  it('场地结构化布局：分区/货架/商品数量汇总一致，指标口径可计算', async () => {
    const res = await request(app).get('/api/catalog').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data.venues.length).toBeGreaterThan(0)
    for (const venue of data.venues) {
      expect(Array.isArray(venue.zones)).toBe(true)
      expect(venue.zones.length).toBeGreaterThan(0)
      const zoneTotal = venue.zones.reduce((sum: number, zone: { quantity: number }) => sum + zone.quantity, 0)
      const shelfTotal = venue.zones.reduce((sum: number, zone: { shelves: Array<{ quantity: number }> }) =>
        sum + zone.shelves.reduce((sub: number, shelf) => sub + shelf.quantity, 0), 0)
      expect(shelfTotal).toBe(venue.total)
      expect(zoneTotal).toBe(venue.total)
      expect(venue.capacity).toBeGreaterThanOrEqual(venue.total)
      expect(venue.occupancyPct).toBe(Math.min(100, Math.round((venue.total / venue.capacity) * 100)))
      expect(venue.snapshotCount).toBeGreaterThanOrEqual(0)
      expect(venue.pendingRows).toBeLessThanOrEqual(venue.snapshotCount)
      expect(venue.zones.every((zone: { name: string; shelves: Array<{ code: string; capacity: number; skus: unknown[] }> }) =>
        zone.name.endsWith('区') && zone.shelves.every((shelf) => !!shelf.code && shelf.capacity > 0 && Array.isArray(shelf.skus)))).toBe(true)
    }
  })

  it('运单支持多商品明细与聚合数量，含一条 20+ 种商品演示运单', async () => {
    const res = await request(app).get('/api/catalog').set('Authorization', `Bearer ${adminToken}`)
    const shipments = res.body.data.shipments as Array<{ code: string; items: Array<{ skuName: string; quantity: number }>; itemCount: number; totalQuantity: number; quantity: number }>
    expect(shipments.length).toBeGreaterThan(0)
    for (const shipment of shipments) {
      expect(Array.isArray(shipment.items)).toBe(true)
      expect(shipment.items.length).toBeGreaterThan(0)
      expect(shipment.itemCount).toBe(shipment.items.length)
      expect(shipment.totalQuantity).toBe(shipment.items.reduce((sum, item) => sum + item.quantity, 0))
      expect(shipment.quantity).toBe(shipment.totalQuantity)
    }
    expect(shipments.some((shipment) => shipment.itemCount >= 20)).toBe(true)
  })
})

describe('P4 效期接口（前端效期页数据源）', () => {
  it('临期批次按窗口与权限返回', async () => {
    const adminToken = await tokenFor('admin')
    const res = await request(app).get('/api/reports/expiry?days=30').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data.items)).toBe(true)
    expect(res.body.data.items.length).toBeGreaterThan(0)
    expect(res.body.data.items.every((item: { daysLeft: number }) => item.daysLeft <= 30)).toBe(true)
    expect(res.body.data.items.some((item: { synthetic: boolean }) => item.synthetic)).toBe(true)
    const storeToken = await tokenFor('manager_li')
    const scoped = await request(app).get('/api/reports/expiry?days=90').set('Authorization', `Bearer ${storeToken}`)
    expect(scoped.status).toBe(200)
    expect(scoped.body.data.items.every((item: { locationName: string }) => item.locationName === '杭州龙翔桥店')).toBe(true)
  })
})

describe('已知问题修复回归：场景分组、财务权限、组织导入导出与人工节点确认', () => {
  let adminToken = ''

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
  })

  function binaryParser(res: { on: (event: string, cb: (chunk: Buffer) => void) => void }, cb: (err: null, body: Buffer) => void) {
    const chunks: Buffer[] = []
    res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
    res.on('end', () => cb(null, Buffer.concat(chunks)))
  }

  it('场景标签按月分组、去重，移除「跨年 / 节假日」重复项', async () => {
    const catalog = await request(app).get('/api/catalog').set('Authorization', `Bearer ${adminToken}`)
    expect(catalog.status).toBe(200)
    const data = catalog.body.data
    expect(data.sceneOrder).not.toContain('跨年')
    expect(data.sceneOrder).not.toContain('节假日')
    expect(data.sceneOrder).not.toContain('圣诞节'.repeat(0) + '跨年')
    expect(data.sceneInfo['跨年']).toBeUndefined()
    expect(data.sceneInfo['节假日']).toBeUndefined()
    expect(new Set(data.sceneOrder).size).toBe(data.sceneOrder.length)
    const groups = data.sceneGroups as Array<{ month: number; label: string; scenes: string[] }>
    expect(groups[0].month).toBe(1)
    expect(groups[groups.length - 1].label).toBe('常年')
    const months = groups.filter((g) => g.month > 0).map((g) => g.month)
    expect([...months].sort((a, b) => a - b)).toEqual(months)
    const flat = groups.flatMap((g) => g.scenes)
    expect(flat).toEqual(data.sceneOrder)
    expect(new Set(flat).size).toBe(flat.length)

    const scenes = await request(app).get('/api/playbook/scenes').set('Authorization', `Bearer ${adminToken}`)
    expect(scenes.body.data.available).not.toContain('跨年')
    expect(scenes.body.data.groups[0].label).toBe('1 月')
    // 旧偏好中如含已合并场景，会被自动过滤
    const tenant = await db.query<{ tenant_id: string }>("SELECT tenant_id FROM users WHERE username='admin'")
    const admin = await db.query<{ id: string }>("SELECT id FROM users WHERE username='admin'")
    await db.execute(
      'INSERT INTO playbook_scene_preferences(tenant_id,user_id,scenes,updated_at) VALUES(?,?,?,?) ON CONFLICT(tenant_id,user_id) DO UPDATE SET scenes=excluded.scenes,updated_at=excluded.updated_at',
      [tenant[0].tenant_id, admin[0].id, JSON.stringify([
        { name: '跨年', hidden: false, custom: false }, { name: '春节', hidden: false, custom: false },
        { name: '春节', hidden: false, custom: false },
      ]), new Date().toISOString()],
    )
    const cleaned = await request(app).get('/api/playbook/scenes').set('Authorization', `Bearer ${adminToken}`)
    const names = cleaned.body.data.scenes.map((s: { name: string }) => s.name)
    expect(names).not.toContain('跨年')
    expect(names.filter((n: string) => n === '春节')).toHaveLength(1)
  })

  it('权限矩阵包含财务指标权限（六模块 × 四动作），且凭据不下发', async () => {
    const res = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data.permissionMeta.modules).toContain('财务')
    for (const action of ['view', 'manage', 'export', 'approve']) {
      const point = data.permissionPoints.find((p: { code: string }) => p.code === `finance.${action}`)
      expect(point, `finance.${action}`).toBeTruthy()
      expect(point.module).toBe('财务')
    }
    const financeView = data.permissionPoints.find((p: { code: string }) => p.code === 'finance.view')
    expect(financeView.sensitive).toBe(true)
    expect(financeView.name).toBe('查看财务指标')
    // OA 连接器统一顺序：飞书 → 钉钉 → 企业微信 → 其他 OA / OSS
    expect(data.connectors.map((c: { provider: string }) => c.provider)).toEqual(['feishu', 'dingtalk', 'wecom', 'oss'])
  })

  it('角色权限矩阵模板可下载、可预览差异、可校验并批量应用', async () => {
    const tpl = await request(app).get('/api/org/config/permissions/template')
      .set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(binaryParser)
    expect(tpl.status).toBe(200)
    const wb = XLSX.read(tpl.body as Buffer, { type: 'buffer' })
    expect(wb.SheetNames).toEqual(['角色权限矩阵', '填写说明'])
    const header = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['角色权限矩阵'], { header: 1 })[0]
    expect(header).toEqual(['角色', '数据范围', '可见场地', '品类范围', '数据维度', '敏感字段', '权限点'])

    const rows = [{
      角色: '仓库主管', 数据范围: '本店', 可见场地: '杭州龙翔桥店', 品类范围: '冷链食品',
      数据维度: '门店，品类', 敏感字段: '采购成本', 权限点: '查看货品，查看财务指标',
    }]
    const preview = await request(app).post('/api/org/permissions/import/preview')
      .set('Authorization', `Bearer ${adminToken}`).send({ rows })
    expect(preview.status).toBe(200)
    expect(preview.body.data.errors).toEqual([])
    expect(preview.body.data.rows[0].codes.sort()).toEqual(['finance.view', 'goods.view'])
    expect(preview.body.data.rows[0].scopeDimensions.sort()).toEqual(['category', 'store'])

    const bad = await request(app).post('/api/org/permissions/import/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rows: [{ 角色: '仓库主管', 数据范围: '本店', 权限点: '不存在的权限' }] })
    expect(bad.status).toBe(200)
    expect(bad.body.data.errors).toHaveLength(1)
    expect(bad.body.data.errors[0].reason).toContain('未知权限点')

    const rejected = await request(app).post('/api/org/permissions/import/apply')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rows: [{ 角色: '仓库主管', 数据范围: '本店', 权限点: '不存在的权限' }] })
    expect(rejected.body.data.applied).toBe(false)
    expect(rejected.body.data.appliedRoles).toBe(0)

    const applied = await request(app).post('/api/org/permissions/import/apply')
      .set('Authorization', `Bearer ${adminToken}`).send({ rows })
    expect(applied.status).toBe(200)
    expect(applied.body.data.applied).toBe(true)
    expect(applied.body.data.appliedRoles).toBe(1)
    const overview = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    const bound = overview.body.data.rolePermissions.filter((r: { role: string }) => r.role === '仓库主管')
    expect(bound.some((r: { permissionCode: string }) => r.permissionCode === 'finance.view')).toBe(true)
    expect(bound[0].categoryScope).toContain('冷链食品')
  })

  it('组织与人员清单：模板可下载；预览校验拦截错误行；确认后原子写入并按名称解析权限', async () => {
    const tpl = await request(app).get('/api/org/import/template')
      .set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(binaryParser)
    expect(tpl.status).toBe(200)
    const twb = XLSX.read(tpl.body as Buffer, { type: 'buffer' })
    expect(twb.SheetNames).toEqual(['组织与人员', '填写说明'])
    const templateHeader = XLSX.utils.sheet_to_json<unknown[]>(twb.Sheets['组织与人员'], { header: 1 })[0]
    expect(templateHeader).toEqual(['上级节点', '节点名称', '节点类型', '用户账号', '角色', '主副', '数据范围', '可见场地', '权限点'])

    const nodeName = `导入测试门店_${Date.now()}`
    const headers = templateHeader
    const goodBuffer = workbookBuffer('组织与人员', [
      headers,
      ['', nodeName, '门店', 'city_zhang', '城市经理', '主', '本市', '杭州龙翔桥店', '查看门店，查看货品'],
    ])
    const badBuffer = workbookBuffer('组织与人员', [
      headers,
      ['', nodeName, '门店', 'no_such_account', '城市经理', '主', '本市', '杭州龙翔桥店', '查看门店'],
    ])

    const badPreview = await request(app).post('/api/org/import/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', badBuffer, 'org-bad.xlsx')
    expect(badPreview.status).toBe(200)
    expect(badPreview.body.data.validRows).toBe(0)
    expect(badPreview.body.data.errors[0].reason).toContain('用户账号不存在')

    const badApply = await request(app).post('/api/org/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', badBuffer, 'org-bad.xlsx')
    expect(badApply.status).toBe(200)
    expect(badApply.body.data.applied).toBe(false)
    expect(badApply.body.data.accepted).toBe(0)
    const untouched = await db.query<{ id: string }>('SELECT id FROM org_nodes WHERE name=?', [nodeName])
    expect(untouched).toHaveLength(0)

    const goodPreview = await request(app).post('/api/org/import/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', goodBuffer, 'org-good.xlsx')
    expect(goodPreview.status).toBe(200)
    expect(goodPreview.body.data.validRows).toBe(1)
    expect(goodPreview.body.data.errors).toEqual([])
    expect(goodPreview.body.data.newNodes).toContain(nodeName)
    expect(goodPreview.body.data.rows[0].permissionCodes.sort()).toEqual(['goods.view', 'store.view'])

    const goodApply = await request(app).post('/api/org/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', goodBuffer, 'org-good.xlsx')
    expect(goodApply.status).toBe(200)
    expect(goodApply.body.data.applied).toBe(true)
    expect(goodApply.body.data.accepted).toBe(1)
    const created = await db.query<{ id: string }>('SELECT id FROM org_nodes WHERE name=?', [nodeName])
    expect(created).toHaveLength(1)
    const assignee = await db.query<{ permission_codes: string; data_scope: string }>(
      'SELECT permission_codes,data_scope FROM node_assignees WHERE node_id=?', [created[0].id])
    expect(assignee).toHaveLength(1)
    expect(JSON.parse(assignee[0].permission_codes).sort()).toEqual(['goods.view', 'store.view'])
    expect(assignee[0].data_scope).toBe('city')
    // 清理：删除测试节点及负责人，避免污染后续测试
    await db.execute('DELETE FROM node_assignees WHERE node_id=?', [created[0].id])
    await db.execute('DELETE FROM org_nodes WHERE id=?', [created[0].id])
  })

  it('导出组织清单可按原列顺序重新导入', async () => {
    const exported = await request(app).get('/api/org/export').set('Authorization', `Bearer ${adminToken}`)
    expect(exported.status).toBe(200)
    const rows = exported.body.data as Array<Record<string, string>>
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0]).toHaveProperty('节点名称')
    expect(rows[0]).toHaveProperty('权限点')
    const buffer = workbookBuffer('组织与人员', [
      ['上级节点', '节点名称', '节点类型', '用户账号', '角色', '主副', '数据范围', '可见场地', '权限点'],
      ['', '导出回导测试节点', '门店', 'city_zhang', '城市经理', '主', '本市', '杭州龙翔桥店', '查看门店'],
    ])
    const res = await request(app).post('/api/org/import')
      .set('Authorization', `Bearer ${adminToken}`).attach('file', buffer, 'roundtrip.xlsx')
    expect(res.body.data.applied).toBe(true)
    const node = await db.query<{ id: string }>("SELECT id FROM org_nodes WHERE name='导出回导测试节点'")
    if (node.length) {
      await db.execute('DELETE FROM node_assignees WHERE node_id=?', [node[0].id])
      await db.execute('DELETE FROM org_nodes WHERE id=?', [node[0].id])
    }
  })

  it('首页 Agent 人工节点：内联确认或调整后执行并汇报，不再要求跳转页面', async () => {
    const created = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ message: '[playbook-plan] 业态=餐饮连锁；节日=春节；请生成执行方案' })
    expect(created.status).toBe(200)
    const plan = created.body.data.plans[0]
    expect(plan).toBeTruthy()
    const manualItems = plan.items.filter((item: { status: string }) => item.status === 'manual_required')
    expect(manualItems.length).toBeGreaterThanOrEqual(2)

    const confirmCmd = `[plan-step:${plan.planId}:${manualItems[0].id}] 确认通过，请按建议继续执行并汇报结果`
    const confirmed = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${adminToken}`).send({ message: confirmCmd })
    expect(confirmed.status).toBe(200)
    const nextPlan = confirmed.body.data.plans[0]
    const confirmedItem = nextPlan.items.find((item: { id: string }) => item.id === manualItems[0].id)
    expect(confirmedItem.status).toBe('done')
    expect(confirmedItem.progress).toBe(100)
    expect(nextPlan.status).toBe('executing')
    expect(confirmed.body.data.answer).toContain('执行完成并汇报结果')

    const adjustCmd = `[plan-step:${plan.planId}:${manualItems[1].id}] 调整并执行：数量减半，优先处理临期商品`
    const adjusted = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${adminToken}`).send({ message: adjustCmd })
    expect(adjusted.status).toBe(200)
    const adjustedPlan = adjusted.body.data.plans[0]
    const adjustedItem = adjustedPlan.items.find((item: { id: string }) => item.id === manualItems[1].id)
    expect(adjustedItem.status).toBe('done')
    expect(adjustedItem.result).toContain('数量减半')

    const invalid = await request(app).post('/api/agent/message')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ message: '[plan-step:not-exist:item-1] 确认通过' })
    expect(invalid.status).toBe(200)
    expect(invalid.body.data.answer).toContain('不存在')

    // 残留的待确认步骤确认完毕后方案闭环
    let latestPlan = adjustedPlan
    for (const item of manualItems.slice(2)) {
      const res = await request(app).post('/api/agent/message')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ message: `[plan-step:${plan.planId}:${item.id}] 确认通过` })
      latestPlan = res.body.data.plans[0]
    }
    if (manualItems.length <= 2) {
      // 剩余非人工节点可能仍为 pending，此处仅验证人工节点均已处理
      expect(latestPlan.items.every((item: { status: string; risk: string }) => item.status === 'done' || (item.status === 'pending' && item.risk !== 'manual'))).toBe(true)
    } else {
      expect(latestPlan.items.filter((item: { risk: string; status: string }) => item.risk === 'manual').every((item: { status: string }) => item.status === 'done')).toBe(true)
    }
  })
})

describe('代码审查修复回归：权限边界、导出导入与数据一致性', () => {
  let adminToken = ''
  let tenantId = ''
  const createdUsers: string[] = []
  const createdBatchIds: string[] = []

  beforeAll(async () => {
    adminToken = await tokenFor('admin')
    const rows = await db.query<{ tenant_id: string }>("SELECT tenant_id FROM users WHERE username='admin'")
    tenantId = rows[0].tenant_id
  })

  function binaryParser(res: { on: (event: string, cb: (chunk: Buffer) => void) => void }, cb: (err: null, body: Buffer) => void) {
    const chunks: Buffer[] = []
    res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
    res.on('end', () => cb(null, Buffer.concat(chunks)))
  }

  async function tokenForCode(username: string) {
    return tokenFor(username)
  }

  async function createScopedUser(prefix: string, categoryScope: string[]): Promise<{ username: string; token: string; userId: string }> {
    const username = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const userId = crypto.randomUUID()
    const now = new Date().toISOString()
    await db.execute('INSERT INTO users(id,tenant_id,username,name,role,scope,password,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [userId, tenantId, username, '范围测试员', '供应链计划', '全市', bcrypt.hashSync('Pass@12345', 10), now])
    await db.execute(
      `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,scope_dimensions,field_scope,category_scope,permission_codes,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [crypto.randomUUID(), tenantId, crypto.randomUUID(), userId, 0, '供应链计划', 'all', '[]',
        '["category"]', '[]', JSON.stringify(categoryScope), '["goods.view"]', now, now],
    )
    createdUsers.push(userId)
    return { username, token: await tokenForCode(username), userId }
  }

  async function cleanupUser(userId: string) {
    await db.execute('DELETE FROM node_assignees WHERE user_id=?', [userId])
    await db.execute('DELETE FROM users WHERE id=?', [userId])
  }

  it('导入批次列表与详情按位置/品类范围隔离，越权批次返回 404', async () => {
    const suffix = Date.now().toString(36)
    const sku = (await db.query<{ id: string }>("SELECT id FROM skus WHERE code='SKU-88213'"))[0]
    const locOut = (await db.query<{ id: string }>("SELECT id FROM locations WHERE name='宁波鼓楼店'"))[0]
    const locIn = (await db.query<{ id: string }>("SELECT id FROM locations WHERE name='杭州龙翔桥店'"))[0]
    const codeOut = `RVB-${suffix}-OUT`
    const codeIn = `RVB-${suffix}-IN`
    const ingest = async (locationCode: string, batchCode: string) => {
      const res = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`).send({
        type: 'inventory',
        values: {
          snapshotDate: '2021-03-01', locationCode, skuCode: 'SKU-88213', batchCode,
          expiryAt: '2030-12-31', qty: 5, unit: '件', stockStatus: '可售', binLocation: 'R-01',
        },
      })
      expect(res.status).toBe(200)
      expect(res.body.data.batch.status).toBe('accepted')
      return String(res.body.data.batch.batchId)
    }
    let outBatchId = ''
    let inBatchId = ''
    try {
      outBatchId = await ingest('宁波鼓楼店', codeOut)
      inBatchId = await ingest('杭州龙翔桥店', codeIn)
      createdBatchIds.push(outBatchId, inBatchId)
      const managerToken = await tokenFor('manager_li')
      const list = await request(app).get('/api/ingest/batches').set('Authorization', `Bearer ${managerToken}`)
      expect(list.status).toBe(200)
      const ids = (list.body.data as Array<{ batchId: string }>).map((b) => b.batchId)
      expect(ids).toContain(inBatchId)
      expect(ids).not.toContain(outBatchId)
      const denied = await request(app).get(`/api/ingest/batches/${outBatchId}`).set('Authorization', `Bearer ${managerToken}`)
      expect(denied.status).toBe(404)
      const allowed = await request(app).get(`/api/ingest/batches/${inBatchId}`).set('Authorization', `Bearer ${managerToken}`)
      expect(allowed.status).toBe(200)
      expect(allowed.body.data.batch.batchId).toBe(inBatchId)
      const adminList = await request(app).get('/api/ingest/batches').set('Authorization', `Bearer ${adminToken}`)
      const adminIds = (adminList.body.data as Array<{ batchId: string }>).map((b) => b.batchId)
      expect(adminIds).toContain(outBatchId)
      expect(adminIds).toContain(inBatchId)
    } finally {
      await db.execute('DELETE FROM snapshots WHERE location_id=? AND sku_id=? AND batch_id IN (SELECT id FROM batches WHERE code IN (?,?))', [locOut.id, sku.id, codeOut, codeIn])
      await db.execute('DELETE FROM snapshots WHERE location_id=? AND sku_id=? AND batch_id IN (SELECT id FROM batches WHERE code IN (?,?))', [locIn.id, sku.id, codeOut, codeIn])
      await db.execute('DELETE FROM batches WHERE code IN (?,?)', [codeOut, codeIn])
      for (const id of [outBatchId, inBatchId]) await removeImportBatch(id)
    }
  })

  async function removeImportBatch(batchId: string) {
    if (!batchId) return
    await db.execute('DELETE FROM import_files WHERE batch_id=?', [batchId])
    await db.execute('DELETE FROM import_rows WHERE batch_id=?', [batchId])
    await db.execute('DELETE FROM import_batches WHERE id=?', [batchId])
  }

  it('复核差异列表与确认按位置/品类范围隔离，越权确认返回 403', async () => {
    const cityToken = await tokenFor('city_zhang')
    const scoped = await createScopedUser('recheck', ['常温乳品'])
    const ids: string[] = []
    try {
      const insertDiff = async (objectType: string, objectKey: string) => {
        const id = crypto.randomUUID()
        ids.push(id)
        await db.execute(
          `INSERT INTO data_recheck_diffs(id,tenant_id,job_run_id,object_type,object_key,diff_type,before_json,after_json,status,created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?)`,
          [id, tenantId, 'review-test', objectType, objectKey, 'changed', '{"quantity":1}', '{"quantity":2}', 'pending', new Date().toISOString()],
        )
        return id
      }
      const outLoc = await insertDiff('inventory', '宁波鼓楼店::SKU-88213::B1::2025-01-01')
      const inLoc = await insertDiff('inventory', '杭州龙翔桥店::SKU-88213::B2::2025-01-01')
      const cityList = await request(app).get('/api/recheck/diffs?status=pending').set('Authorization', `Bearer ${cityToken}`)
      expect(cityList.status).toBe(200)
      const cityIds = (cityList.body.data as Array<{ id: string }>).map((d) => d.id)
      expect(cityIds).toContain(inLoc)
      expect(cityIds).not.toContain(outLoc)
      const denied = await request(app).post(`/api/recheck/diffs/${outLoc}/resolve`)
        .set('Authorization', `Bearer ${cityToken}`).send({ decision: 'confirm' })
      expect(denied.status).toBe(403)
      const allowed = await request(app).post(`/api/recheck/diffs/${inLoc}/resolve`)
        .set('Authorization', `Bearer ${cityToken}`).send({ decision: 'confirm' })
      expect(allowed.status).toBe(200)
      expect(allowed.body.data.status).toBe('confirmed')

      const allowedCat = await insertDiff('product', 'SKU-88213')
      const deniedCat = await insertDiff('product', 'SKU-77120')
      const scopedList = await request(app).get('/api/recheck/diffs?objectType=product').set('Authorization', `Bearer ${scoped.token}`)
      expect(scopedList.status).toBe(200)
      const scopedIds = (scopedList.body.data as Array<{ id: string }>).map((d) => d.id)
      expect(scopedIds).toContain(allowedCat)
      expect(scopedIds).not.toContain(deniedCat)
      const scopedDenied = await request(app).post(`/api/recheck/diffs/${deniedCat}/resolve`)
        .set('Authorization', `Bearer ${scoped.token}`).send({ decision: 'confirm' })
      expect(scopedDenied.status).toBe(403)
    } finally {
      for (const id of ids) await db.execute('DELETE FROM data_recheck_diffs WHERE id=?', [id])
      await cleanupUser(scoped.userId)
    }
  })

  it('录入管线拒绝超出品类范围的商品/库存/销售/在途数据', async () => {
    const scoped = await createScopedUser('cats', ['常温乳品'])
    const suffix = Date.now().toString(36)
    const skuCode = `CATSKU${suffix}`.slice(0, 30)
    try {
      const rejected = async (body: Record<string, unknown>) => {
        const res = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${scoped.token}`).send(body)
        expect(res.status).toBe(200)
        expect(res.body.data.batch.status).toBe('rejected')
        expect(JSON.stringify(res.body.data.errors)).toContain('商品品类超出当前数据权限范围')
      }
      await rejected({
        type: 'inventory',
        values: { snapshotDate: dateOffset(-30), locationCode: '杭州龙翔桥店', skuCode: 'SKU-77120', batchCode: `CAT-${suffix}`, expiryAt: dateOffset(30), qty: 2, stockStatus: '可售' },
      })
      await rejected({
        type: 'sales',
        values: { salesDate: dateOffset(-30), storeCode: '杭州龙翔桥店', skuCode: 'SKU-77120', qty: 1, recordType: '销售' },
      })
      await rejected({
        type: 'inbound',
        values: { docNo: `CAT-DOC-${suffix}`, docType: '采购单', supplierOrSource: '测试供应商', skuCode: 'SKU-77120', qty: 3, orderedAt: dateOffset(-2), expectedAt: dateOffset(1), status: '在途' },
      })
      await rejected({
        type: 'product',
        values: {
          skuCode, name: '越权品类测试商品', category: '冷藏乳品', purchaseUnit: '箱', storageUnit: '件', salesUnit: '件',
          conversion: '1 箱=6 件', shelfLifeDays: 30, tempZone: '冷藏',
        },
      })
      const allowed = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${scoped.token}`).send({
        type: 'product',
        values: {
          skuCode, name: '权限内品类测试商品', category: '常温乳品', purchaseUnit: '箱', storageUnit: '件', salesUnit: '件',
          conversion: '1 箱=6 件', shelfLifeDays: 30, tempZone: '常温',
        },
      })
      expect(allowed.status).toBe(200)
      expect(allowed.body.data.batch.status).toBe('accepted')
      createdBatchIds.push(String(allowed.body.data.batch.batchId))
    } finally {
      await db.execute('DELETE FROM skus WHERE code=? AND tenant_id=?', [skuCode, tenantId])
      await cleanupUser(scoped.userId)
    }
  })

  it('标准导出：无金额权限拒绝销售表，默认导出自动剔除销售数据', async () => {
    const managerToken = await tokenFor('manager_li')
    const denied = await request(app).get('/api/export/standard?types=sales').set('Authorization', `Bearer ${managerToken}`)
    expect(denied.status).toBe(403)
    const filtered = await request(app).get('/api/export/standard')
      .set('Authorization', `Bearer ${managerToken}`).buffer(true).parse(binaryParser)
    expect(filtered.status).toBe(200)
    const wb = XLSX.read(filtered.body as Buffer, { type: 'buffer' })
    expect(wb.SheetNames).not.toContain('sales')
    const allowed = await request(app).get('/api/export/standard?types=sales')
      .set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(binaryParser)
    expect(allowed.status).toBe(200)
    const adminWb = XLSX.read(allowed.body as Buffer, { type: 'buffer' })
    expect(adminWb.SheetNames).toContain('sales')
  })

  it('洞察与 Agent 临期任务仅统计品类范围内的数据', async () => {
    const scoped = await createScopedUser('insights', ['包装袋'])
    const suffix = Date.now().toString(36)
    const skuId = crypto.randomUUID()
    const batchId = crypto.randomUUID()
    const snapId = crypto.randomUUID()
    const skuCode = `PKG-${suffix}`.slice(0, 28)
    const skuName = `权限包装袋测试商品${suffix}`
    const batchCode = `PKGB-${suffix}`
    const expiryAt = dateOffset(2)
    const store = (await db.query<{ id: string }>("SELECT id FROM locations WHERE type='store' ORDER BY name LIMIT 1"))[0]
    const disallowed = await db.query<{ name: string }>(
      `SELECT sk.name FROM batches b JOIN skus sk ON sk.id=b.sku_id
       WHERE b.expiry_at IS NOT NULL AND b.expiry_at<=? AND sk.category<>'包装袋' LIMIT 1`,
      [new Date(Date.now() + 7 * 86_400_000).toISOString()],
    )
    try {
      await db.execute(
        `INSERT INTO skus(id,tenant_id,code,name,unit,category,temp_zone,shelf_life_days,status,industry,purchase_unit,storage_unit,sales_unit,conversion)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [skuId, tenantId, skuCode, skuName, '件', '包装袋', '常温', 30, '启用', 'supermarket', '箱', '件', '件', '1 箱=20 件'],
      )
      await db.execute('INSERT INTO batches(id,sku_id,code,expiry_at,produced_at,status) VALUES(?,?,?,?,?,?)',
        [batchId, skuId, batchCode, expiryAt, dateOffset(-10), '启用'])
      const nowIso = new Date().toISOString()
      await db.execute(
        `INSERT INTO snapshots(id,sku_id,location_id,batch_id,quantity,available,locked,in_transit,source,captured_at,synthetic,stock_status,business_date,unit,version)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [snapId, skuId, store.id, batchId, 5, 1, 0, 0, 'manual_form', nowIso, 0, '可售', dateOffset(0), '件', 1],
      )
      const briefing = await request(app).get('/api/reports/briefing').set('Authorization', `Bearer ${scoped.token}`)
      expect(briefing.status).toBe(200)
      const insights = briefing.body.data.insights as Array<{ kind: string; title: string; prompt: string }>
      const allowedCodes = new Set((await db.query<{ code: string }>("SELECT code FROM skus WHERE tenant_id=? AND category='包装袋'", [tenantId])).map((r) => r.code))
      const checked = insights.filter((card) => ['stock', 'expiry', 'demand'].includes(card.kind))
      for (const card of checked) {
        const code = card.title.split(' ')[0]
        expect(allowedCodes.has(code), `${card.kind}:${card.title}`).toBe(true)
        expect(card.prompt).not.toContain('SKU-88213')
      }
      expect(checked.some((card) => card.title.includes(skuCode))).toBe(true)

      const agent = await request(app).post('/api/agent/message').set('Authorization', `Bearer ${scoped.token}`)
        .send({ message: `请检查临期批次 ${suffix}` })
      expect(agent.status).toBe(200)
      expect(agent.body.data.answer).toContain(skuName)
      if (disallowed.length) expect(agent.body.data.answer).not.toContain(disallowed[0].name)
    } finally {
      await db.execute('DELETE FROM snapshots WHERE id=?', [snapId])
      await db.execute('DELETE FROM batches WHERE id=?', [batchId])
      await db.execute('DELETE FROM skus WHERE id=?', [skuId])
      await cleanupUser(scoped.userId)
    }
  })

  it('组织导入执行层级校验，失败整批回滚；特殊角色已有敏感字段与维度不被清空', async () => {
    const suffix = Date.now().toString(36)
    const deniedNode = `层级拦截门店_${suffix}`
    const headers = ['上级节点', '节点名称', '节点类型', '用户账号', '角色', '主副', '数据范围', '可见场地', '权限点']
    const deniedBuffer = workbookBuffer('组织与人员', [
      headers,
      ['杭州龙翔桥店', deniedNode, '门店', 'city_zhang', '城市经理', '主', '本市', '杭州龙翔桥店', '查看门店'],
    ])
    const denied = await request(app).post('/api/org/import')
      .set('Authorization', `Bearer ${adminToken}`).attach('file', deniedBuffer, 'hierarchy-denied.xlsx')
    expect(denied.status).toBe(400)
    expect(String(denied.body.message)).toContain('第 1 行')
    expect(String(denied.body.message)).toContain('不得超出上级')
    const deniedNodes = await db.query<{ id: string }>('SELECT id FROM org_nodes WHERE tenant_id=? AND name=?', [tenantId, deniedNode])
    expect(deniedNodes).toHaveLength(0)

    const specialNode = `特殊角色保留节点_${suffix}`
    const nodeId = crypto.randomUUID()
    const assigneeId = crypto.randomUUID()
    const chen = (await db.query<{ id: string }>("SELECT id FROM users WHERE username='warehouse_chen'"))[0]
    const now = new Date().toISOString()
    await db.execute(
      `INSERT INTO org_nodes(id,tenant_id,parent_id,kind,name,sort_order,source,external_id,location_id,created_at,updated_at)
       VALUES(?,?,?, ?,?,?,?,?,?,?,?)`,
      [nodeId, tenantId, null, 'store', specialNode, 999, 'standard', '', '', now, now],
    )
    await db.execute(
      `INSERT INTO node_assignees(id,tenant_id,node_id,user_id,is_primary,role,data_scope,scope_names,scope_dimensions,field_scope,category_scope,permission_codes,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [assigneeId, tenantId, nodeId, chen.id, 1, '仓库主管', 'store', '[]', '["warehouse","category"]', '["purchase_cost"]', '[]', '["store.view"]', now, now],
    )
    try {
      const buffer = workbookBuffer('组织与人员', [
        headers,
        ['', specialNode, '门店', 'warehouse_chen', '仓库主管', '主', '本店', '', '查看门店'],
      ])
      const res = await request(app).post('/api/org/import')
        .set('Authorization', `Bearer ${adminToken}`).attach('file', buffer, 'special-preserve.xlsx')
      expect(res.status).toBe(200)
      expect(res.body.data.applied).toBe(true)
      const row = (await db.query<{ scope_dimensions: string; field_scope: string; permission_codes: string }>(
        'SELECT scope_dimensions,field_scope,permission_codes FROM node_assignees WHERE id=?', [assigneeId]))[0]
      expect(JSON.parse(row.scope_dimensions)).toEqual(['warehouse', 'category'])
      expect(JSON.parse(row.field_scope)).toEqual(['purchase_cost'])
      expect(JSON.parse(row.permission_codes)).toEqual(['store.view'])
    } finally {
      await db.execute('DELETE FROM node_assignees WHERE node_id=?', [nodeId])
      await db.execute('DELETE FROM org_nodes WHERE id=?', [nodeId])
    }
  })

  it('权限矩阵导入对留空的可选列保留既有范围/维度/敏感字段', async () => {
    const apply = await request(app).post('/api/org/permissions/import/apply')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        rows: [{
          角色: '仓库主管', 数据范围: '本店', 可见场地: '杭州龙翔桥店', 品类范围: '冷链食品',
          数据维度: '门店，品类', 敏感字段: '采购成本', 权限点: '查看货品，查看财务指标',
        }],
      })
    expect(apply.status).toBe(200)
    expect(apply.body.data.applied).toBe(true)

    const preview = await request(app).post('/api/org/permissions/import/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        rows: [{
          角色: '仓库主管', 数据范围: '本店', 可见场地: '', 品类范围: '', 数据维度: '', 敏感字段: '',
          权限点: '查看货品，查看财务指标',
        }],
      })
    expect(preview.status).toBe(200)
    const row = preview.body.data.rows[0]
    expect(row.errors).toEqual([])
    expect(row.scopeNames).toEqual(['杭州龙翔桥店'])
    expect(row.categoryScope).toEqual(['冷链食品'])
    expect([...row.scopeDimensions].sort()).toEqual(['category', 'store'])
    expect(row.fieldScope).toEqual(['purchase_cost'])
    expect(row.changed).toBe(false)

    const reapply = await request(app).post('/api/org/permissions/import/apply')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        rows: [{
          角色: '仓库主管', 数据范围: '本店', 可见场地: '', 品类范围: '', 数据维度: '', 敏感字段: '',
          权限点: '查看货品，查看财务指标',
        }],
      })
    expect(reapply.body.data.applied).toBe(true)
    const overview = await request(app).get('/api/org/overview').set('Authorization', `Bearer ${adminToken}`)
    const bound = overview.body.data.rolePermissions.filter((r: { role: string }) => r.role === '仓库主管')
    expect(bound.some((r: { categoryScope?: string[] }) => (r.categoryScope || []).includes('冷链食品'))).toBe(true)
    expect(bound.some((r: { fieldScope?: string[] }) => (r.fieldScope || []).includes('purchase_cost'))).toBe(true)
    expect(bound.some((r: { scopeDimensions?: string[] }) => (r.scopeDimensions || []).includes('store'))).toBe(true)
  })

  it('Excel 日期序列值按字段类型规范化为日期字符串并正确落库', async () => {
    const suffix = Date.now().toString(36)
    const serial = 45066
    const parsed = XLSX.SSF.parse_date_code(serial)!
    const expected = `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([FORM_SCHEMAS.inventory.headers])
    XLSX.utils.sheet_add_aoa(ws, [[
      serial, '杭州龙翔桥店', 'SKU-88213', `REVDATE-${suffix}`, '', '2030-12-31', 9, '件', '可售', 'D-01',
    ]], { origin: 'A2' })
    XLSX.utils.book_append_sheet(wb, ws, FORM_SCHEMAS.inventory.sheetName)
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    const res = await request(app).post('/api/ingest/excel')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('type', 'inventory')
      .attach('file', buffer, 'dates.xlsx')
    expect(res.status).toBe(200)
    expect(res.body.data.batch.status).toBe('accepted')
    createdBatchIds.push(String(res.body.data.batch.batchId))
    const snap = await db.query<{ business_date: string; captured_at: string }>(
      `SELECT sn.business_date,sn.captured_at FROM snapshots sn JOIN batches b ON b.id=sn.batch_id
       WHERE b.code=?`, [`REVDATE-${suffix}`])
    expect(snap).toHaveLength(1)
    expect(snap[0].business_date).toBe(expected)
  })

  it('同一文件按不同类型导入不会误判为重复文件', async () => {
    const suffix = Date.now().toString(36)
    const locCode = `RVD${suffix}`.toUpperCase().slice(0, 18)
    const skuCode = `RVSKU${suffix}`.toUpperCase().slice(0, 28)
    const locName = `复审位置${suffix}`
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      FORM_SCHEMAS.location.headers,
      [locCode, locName, '门店', '华东大区', '常温,冷藏', 100, '启用'],
    ]), FORM_SCHEMAS.location.sheetName)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      FORM_SCHEMAS.product.headers,
      [skuCode, '复审测试商品', '', '饮料/包装水', '', '箱', '瓶', '瓶', '1 箱=12 瓶', 365, '常温', ''],
    ]), FORM_SCHEMAS.product.sheetName)
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    const first = await request(app).post('/api/ingest/excel')
      .set('Authorization', `Bearer ${adminToken}`).field('type', 'location').attach('file', buffer, 'multi-sheet.xlsx')
    expect(first.status).toBe(200)
    expect(first.body.data.batch.status).toBe('accepted')
    expect(first.body.data.duplicate).toBe(false)
    createdBatchIds.push(String(first.body.data.batch.batchId))
    const second = await request(app).post('/api/ingest/excel')
      .set('Authorization', `Bearer ${adminToken}`).field('type', 'product').attach('file', buffer, 'multi-sheet.xlsx')
    expect(second.status).toBe(200)
    expect(second.body.data.batch.status).toBe('accepted')
    expect(second.body.data.duplicate).toBe(false)
    expect(second.body.data.batch.templateType).toBe('product')
    createdBatchIds.push(String(second.body.data.batch.batchId))
    const loc = await db.query<{ id: string }>('SELECT id FROM locations WHERE code=?', [locCode])
    expect(loc).toHaveLength(1)
    const sku = await db.query<{ id: string }>('SELECT id FROM skus WHERE code=?', [skuCode])
    expect(sku).toHaveLength(1)
    await db.execute('DELETE FROM skus WHERE id=?', [sku[0].id])
    await db.execute('DELETE FROM locations WHERE id=?', [loc[0].id])
  })

  it('仓库主管种子范围可解析到「杭州仓甲」并看到权限内数据', async () => {
    const chenToken = await tokenFor('warehouse_chen')
    const userRow = (await db.query<{ scope: string }>("SELECT scope FROM users WHERE username='warehouse_chen'"))[0]
    expect(userRow.scope).toContain('杭州仓甲')
    expect(userRow.scope).not.toContain('杭州仓 A')
    const briefing = await request(app).get('/api/reports/briefing').set('Authorization', `Bearer ${chenToken}`)
    expect(briefing.status).toBe(200)
    const permission = briefing.body.data.permission
    expect(permission.allLocations).toBe(false)
    expect(permission.allowedLocations).toContain('杭州仓甲')
  })

  it('跨日期同批次快照只取最新业务日期值（作战计划与效期接口）', async () => {
    const suffix = Date.now().toString(36)
    const skuId = crypto.randomUUID()
    const batchId = crypto.randomUUID()
    const oldSnapId = crypto.randomUUID()
    const newSnapId = crypto.randomUUID()
    const skuCode = `LATEST-${suffix}`.slice(0, 28)
    const batchCode = `LATESTB-${suffix}`
    const store = (await db.query<{ id: string }>(
      "SELECT id FROM locations WHERE type='store' AND industry='supermarket' ORDER BY name LIMIT 1"))[0]
    const today = dateOffset(0)
    const yesterday = dateOffset(-2)
    const expiryAt = dateOffset(3)
    try {
      await db.execute(
        `INSERT INTO skus(id,tenant_id,code,name,unit,category,temp_zone,shelf_life_days,status,industry,purchase_unit,storage_unit,sales_unit,conversion)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [skuId, tenantId, skuCode, '最新快照测试商品', '件', '其他', '常温', 30, '启用', 'supermarket', '件', '件', '件', '1 件=1 件'],
      )
      await db.execute('INSERT INTO batches(id,sku_id,code,expiry_at,produced_at,status) VALUES(?,?,?,?,?,?)',
        [batchId, skuId, batchCode, expiryAt, dateOffset(-20), '启用'])
      await db.execute(
        `INSERT INTO snapshots(id,sku_id,location_id,batch_id,quantity,available,locked,in_transit,source,captured_at,synthetic,stock_status,business_date,unit,version)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [oldSnapId, skuId, store.id, batchId, 40, 40, 0, 0, 'manual_form', `${yesterday}T08:00:00.000Z`, 0, '可售', yesterday, '件', 1],
      )
      await db.execute(
        `INSERT INTO snapshots(id,sku_id,location_id,batch_id,quantity,available,locked,in_transit,source,captured_at,synthetic,stock_status,business_date,unit,version)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [newSnapId, skuId, store.id, batchId, 7, 7, 0, 0, 'manual_form', `${today}T08:00:00.000Z`, 0, '可售', today, '件', 1],
      )
      const expiry = await request(app).get('/api/reports/expiry?days=7').set('Authorization', `Bearer ${adminToken}`)
      expect(expiry.status).toBe(200)
      const items = (expiry.body.data.items as Array<{ batchCode: string; available: number }>).filter((i) => i.batchCode === batchCode)
      expect(items).toHaveLength(1)
      expect(items[0].available).toBe(7)
      const overview = await request(app).get('/api/planning/overview?industry=supermarket').set('Authorization', `Bearer ${adminToken}`)
      expect(overview.status).toBe(200)
      const goods = (overview.body.data.goods as Array<{ skuCode: string; quantity: number; available: number; businessDate: string }>)
        .filter((g) => g.skuCode === skuCode)
      expect(goods).toHaveLength(1)
      expect(goods[0].quantity).toBe(7)
      expect(goods[0].available).toBe(7)
      expect(goods[0].businessDate).toBe(today)
    } finally {
      await db.execute('DELETE FROM snapshots WHERE id IN (?,?)', [oldSnapId, newSnapId])
      await db.execute('DELETE FROM batches WHERE id=?', [batchId])
      await db.execute('DELETE FROM skus WHERE id=?', [skuId])
    }
  })

  it('历史业务日期已回填，种子商品单位/品类/温区完整', async () => {
    const snapEmpty = await db.query<{ c: number }>("SELECT COUNT(*) AS c FROM snapshots WHERE business_date IS NULL OR business_date=''")
    expect(Number(snapEmpty[0].c)).toBe(0)
    const salesEmpty = await db.query<{ c: number }>("SELECT COUNT(*) AS c FROM sales_facts WHERE business_date IS NULL OR business_date=''")
    expect(Number(salesEmpty[0].c)).toBe(0)
    const seedSnap = await db.query<{ business_date: string; captured_at: string }>(
      `SELECT sn.business_date,sn.captured_at FROM snapshots sn JOIN skus sk ON sk.id=sn.sku_id
       WHERE sk.code='SKU-88213' AND sn.business_date<>'' LIMIT 1`)
    expect(seedSnap.length).toBeGreaterThan(0)
    expect(seedSnap[0].business_date).toBe(String(seedSnap[0].captured_at).slice(0, 10))
    const incomplete = await db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM skus WHERE tenant_id=? AND (purchase_unit='' OR storage_unit='' OR sales_unit='' OR conversion='' OR category='' OR temp_zone='')`,
      [tenantId])
    expect(Number(incomplete[0].c)).toBe(0)
  })

  it('标准导出工作簿可直接按原模板逐类型回导（含前置仓与全部商品/枚举）', async () => {
    const exported = await request(app).get('/api/export/standard')
      .set('Authorization', `Bearer ${adminToken}`).buffer(true).parse(binaryParser)
    expect(exported.status).toBe(200)
    const buffer = exported.body as Buffer
    const wb = XLSX.read(buffer, { type: 'buffer' })
    expect(wb.SheetNames).toEqual(['location', 'product', 'inventory', 'sales', 'inbound', 'receipt'])
    const frontRow = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['location'], { header: 1 })
      .find((row) => String(row[1]) === '前置仓·城东')
    expect(frontRow).toBeTruthy()
    const productRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['product'])
    expect(productRows.length).toBeGreaterThan(0)
    expect(productRows.every((row) => String(row['采购单位'] || '') !== '' && String(row['品类'] || '') !== '')).toBe(true)
    const tempTypes = ['location', 'product', 'inventory', 'sales', 'inbound', 'receipt']
    for (const type of tempTypes) {
      const res = await request(app).post('/api/ingest/excel')
        .set('Authorization', `Bearer ${adminToken}`).field('type', type)
        .field('overwrite', 'false')
        .attach('file', buffer, 'standard-roundtrip.xlsx')
      expect(res.status, `${type}: ${JSON.stringify(res.body?.data?.errors || res.body?.message || '')}`).toBe(200)
      expect(res.body.data.batch.status, `${type}: ${JSON.stringify(res.body.data.batch.errors || res.body.data.batch.notice)}`).toBe('accepted')
      createdBatchIds.push(String(res.body.data.batch.batchId))
    }
  })

  it('主数据覆盖：位置/商品显式覆盖才更新，前置仓类型保持不变', async () => {
    const suffix = Date.now().toString(36)
    const skuCode = `OVR${suffix}`.toUpperCase().slice(0, 28)
    const front = (await db.query<{ id: string; code: string; name: string; type: string; org_name: string; temp_zones: string; area: number | null; status: string }>(
      "SELECT * FROM locations WHERE type='front' LIMIT 1"))[0]
    const values = (supplier: string) => ({
      skuCode, name: '覆盖测试商品', barcode: '', category: '饮料/包装水', brand: '测试品牌',
      purchaseUnit: '箱', storageUnit: '瓶', salesUnit: '瓶', conversion: '1 箱=12 瓶',
      shelfLifeDays: 365, tempZone: '常温', supplier,
    })
    let createdSkuId = ''
    try {
      const created = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'product', values: values('初始供应商') })
      expect(created.body.data.batch.status).toBe('accepted')
      createdBatchIds.push(String(created.body.data.batch.batchId))
      const skuRow = (await db.query<{ id: string }>('SELECT id FROM skus WHERE code=?', [skuCode]))[0]
      createdSkuId = skuRow.id
      const noOverwrite = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'product', values: values('新供应商') })
      expect(noOverwrite.body.data.batch.status).toBe('rejected')
      createdBatchIds.push(String(noOverwrite.body.data.batch.batchId))
      const overwritten = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'product', values: values('新供应商'), overwrite: true })
      expect(overwritten.body.data.batch.status).toBe('accepted')
      createdBatchIds.push(String(overwritten.body.data.batch.batchId))
      const afterSku = (await db.query<{ supplier_name: string; brand: string }>('SELECT supplier_name,brand FROM skus WHERE id=?', [createdSkuId]))[0]
      expect(afterSku.supplier_name).toBe('新供应商')
      expect(afterSku.brand).toBe('测试品牌')

      const nextTempZones = JSON.parse(front.temp_zones || '[]') as string[]
      const nextZones = nextTempZones.includes('冷冻') ? nextTempZones : [...nextTempZones, '冷冻']
      const locValues = {
        code: front.code, name: front.name, type: '门店', org: front.org_name,
        tempZones: nextZones.join(','), area: 321, status: front.status,
      }
      const locNoOverwrite = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'location', values: locValues })
      expect(locNoOverwrite.body.data.batch.status).toBe('rejected')
      createdBatchIds.push(String(locNoOverwrite.body.data.batch.batchId))
      const locOverwritten = await request(app).post('/api/ingest/manual').set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'location', values: locValues, overwrite: true })
      expect(locOverwritten.body.data.batch.status).toBe('accepted')
      createdBatchIds.push(String(locOverwritten.body.data.batch.batchId))
      const afterLoc = (await db.query<{ type: string; temp_zones: string; area: number }>('SELECT type,temp_zones,area FROM locations WHERE id=?', [front.id]))[0]
      expect(afterLoc.type).toBe('front')
      expect(JSON.parse(afterLoc.temp_zones).sort()).toEqual([...nextZones].sort())
      expect(Number(afterLoc.area)).toBe(321)
    } finally {
      if (front) {
        await db.execute('UPDATE locations SET type=?,org_name=?,temp_zones=?,area=?,status=? WHERE id=?',
          [front.type, front.org_name, front.temp_zones, front.area, front.status, front.id])
      }
      if (createdSkuId) await db.execute('DELETE FROM skus WHERE id=?', [createdSkuId])
    }
  })

  afterAll(async () => {
    for (const batchId of createdBatchIds) await removeImportBatch(batchId)
    for (const userId of createdUsers) await cleanupUser(userId)
  })
})
