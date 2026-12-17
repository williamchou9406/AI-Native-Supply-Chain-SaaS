import { Router } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { db } from '../db'
import { industries, sceneOrder } from '../modules/catalog/catalogFixtures'
import { recordEvent } from '../modules/memory/behaviorEventService'

export const playbookRouter = Router()
playbookRouter.use(authMiddleware)

interface ScenePreference { name: string; hidden: boolean; custom?: boolean }

const REMOVED_SCENES = new Set(['突发抢购'])
const defaults = (): ScenePreference[] => sceneOrder.map((name) => ({ name, hidden: false, custom: false }))

const updateSchema = z.object({
  scenes: z.array(z.object({
    name: z.string().min(1).max(24),
    hidden: z.boolean(),
    custom: z.boolean().optional(),
  })).min(1).max(80),
})

async function loadScenes(tenantId: string, userId: string): Promise<ScenePreference[]> {
  const rows = await db.query<{ scenes: string }>(
    'SELECT scenes FROM playbook_scene_preferences WHERE tenant_id=? AND user_id=?', [tenantId, userId],
  )
  if (!rows.length) return defaults()
  try {
    const saved = (JSON.parse(rows[0].scenes) as ScenePreference[]).filter((item) => !REMOVED_SCENES.has(item.name))
    const names = new Set(saved.map((item) => item.name))
    return [...saved, ...defaults().filter((item) => !names.has(item.name))]
  } catch {
    return defaults()
  }
}

playbookRouter.get('/scenes', async (req, res) => {
  ok(res, { scenes: await loadScenes(req.user!.tenantId, req.user!.id), available: sceneOrder })
})

playbookRouter.put('/scenes', async (req, res) => {
  const parsed = updateSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }

  const scenes = parsed.data.scenes.map((item) => ({ name: item.name.trim(), hidden: item.hidden, custom: !!item.custom }))
  const names = new Set<string>()
  for (const item of scenes) {
    const normalized = item.name.toLowerCase()
    if (!item.name || REMOVED_SCENES.has(item.name) || names.has(normalized)) {
      fail(res, 400, `场景名称无效或重复：${item.name}`); return
    }
    names.add(normalized)
  }

  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO playbook_scene_preferences(tenant_id,user_id,scenes,updated_at) VALUES(?,?,?,?)
     ON CONFLICT(tenant_id,user_id) DO UPDATE SET scenes=excluded.scenes,updated_at=excluded.updated_at`,
    [req.user!.tenantId, req.user!.id, JSON.stringify(scenes), now],
  )

  const hidden = scenes.filter((item) => item.hidden).map((item) => item.name)
  const added = scenes.filter((item) => item.custom).map((item) => item.name)
  const top = scenes.filter((item) => !item.hidden).slice(0, 3).map((item) => item.name)
  const summary = `预案标签偏好：隐藏 ${hidden.join('、') || '无'}；新增 ${added.join('、') || '无'}；常用 ${top.join('、') || '无'}`
  await recordEvent(req.user!, 'playbook.scene_tags.updated', undefined, { summary, hidden, added, top })

  const existing = await db.query<{ id: string; hit_count: number }>(
    'SELECT id,hit_count FROM agent_memories WHERE tenant_id=? AND user_id=? AND content=?',
    [req.user!.tenantId, req.user!.id, summary],
  )
  if (existing.length) {
    await db.execute('UPDATE agent_memories SET hit_count=?,confidence=?,occurred_at=?,status=? WHERE id=?',
      [Number(existing[0].hit_count) + 1, 0.9, now, 'active', existing[0].id])
  } else {
    await db.execute(`INSERT INTO agent_memories(id,tenant_id,user_id,kind,content,status,hit_count,confidence,source_event_ids,occurred_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), req.user!.tenantId, req.user!.id, 'preference', summary, 'active', 1, 0.9, '[]', now])
  }

  ok(res, { scenes, available: sceneOrder, memory: summary })
})

playbookRouter.get('/industry', async (req, res) => {
  const rows = await db.query<{ industry: string }>(
    'SELECT industry FROM playbook_industry_preferences WHERE tenant_id=? AND user_id=?', [req.user!.tenantId, req.user!.id],
  )
  const preferred = rows[0]?.industry || industries[0].id
  const industry = industries.find((item) => item.id === preferred || item.name === preferred) || industries[0]
  ok(res, { industry: industry.id, name: industry.name })
})

playbookRouter.put('/industry', async (req, res) => {
  const parsed = z.object({ industry: z.string().min(1).max(24) }).safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  const industry = industries.find((item) => item.id === parsed.data.industry || item.name === parsed.data.industry)
  if (!industry) { fail(res, 400, '未知业态'); return }

  const now = new Date().toISOString()
  await db.execute(
    `INSERT INTO playbook_industry_preferences(tenant_id,user_id,industry,updated_at) VALUES(?,?,?,?)
     ON CONFLICT(tenant_id,user_id) DO UPDATE SET industry=excluded.industry,updated_at=excluded.updated_at`,
    [req.user!.tenantId, req.user!.id, industry.id, now],
  )
  const summary = `预案业态偏好：${industry.name}`
  await recordEvent(req.user!, 'playbook.industry.updated', industry.id, { summary, industry: industry.name })

  const existing = await db.query<{ id: string; hit_count: number }>(
    'SELECT id,hit_count FROM agent_memories WHERE tenant_id=? AND user_id=? AND content=?',
    [req.user!.tenantId, req.user!.id, summary],
  )
  if (existing.length) {
    await db.execute('UPDATE agent_memories SET hit_count=?,confidence=?,occurred_at=?,status=? WHERE id=?',
      [Number(existing[0].hit_count) + 1, 0.9, now, 'active', existing[0].id])
  } else {
    await db.execute(`INSERT INTO agent_memories(id,tenant_id,user_id,kind,content,status,hit_count,confidence,source_event_ids,occurred_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), req.user!.tenantId, req.user!.id, 'preference', summary, 'active', 1, 0.9, '[]', now])
  }

  ok(res, { industry: industry.id, name: industry.name, memory: summary })
})
