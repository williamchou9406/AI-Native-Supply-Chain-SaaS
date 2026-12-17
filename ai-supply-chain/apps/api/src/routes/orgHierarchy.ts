import { Router } from 'express'
import multer from 'multer'
import * as XLSX from 'xlsx'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import {
  listOrgTree, saveOrgNode, deleteOrgNode, assignNodeAssignees, confirmEqualAssignment,
  removeAssignee, getUserOrgDetail, checkHierarchy,
} from '../modules/permission/orgHierarchyService'
import {
  listRegionGroups, saveRegionGroup, setRegionCities, deleteRegionGroup, reorderRegionGroups,
} from '../modules/permission/regionService'
import {
  saveRoleConfig, deleteRoleConfig, reorderRoleConfigs,
  savePermissionPoint, deletePermissionPoint, reorderPermissionPoints,
} from '../modules/permission/orgConfigService'
import { importOrgWorkbook, exportOrgWorkbook, type OrgImportRow } from '../modules/permission/orgImportService'
import type { DataScope, OrgNodeKind } from '../modules/permission/permissionTypes'

export const orgHierarchyRouter = Router()
orgHierarchyRouter.use(authMiddleware)

const ADMIN = requireRole('系统管理员')
const MANAGER = requireRole('系统管理员', '供应链计划', '城市经理')
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } })

/** 一次加载整棵组织树、负责人与场地。 */
orgHierarchyRouter.get('/tree', MANAGER, async (req, res) => {
  ok(res, await listOrgTree(req.user!))
})

const nodeKind = z.enum(['decision', 'department', 'region', 'city', 'store'])
const nodeSchema = z.object({
  id: z.string().optional(), parentId: z.string().nullable().optional(), kind: nodeKind,
  name: z.string().min(1).max(60), order: z.number().int().optional(), hidden: z.boolean().optional(),
  locationId: z.string().optional(),
})

orgHierarchyRouter.post('/tree/node', MANAGER, async (req, res) => {
  const parsed = nodeSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  try { ok(res, await saveOrgNode(req.user!, parsed.data as { kind: OrgNodeKind } & typeof parsed.data)) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '保存节点失败') }
})

orgHierarchyRouter.delete('/tree/node/:id', MANAGER, async (req, res) => {
  try { await deleteOrgNode(req.user!, req.params.id); ok(res, { id: req.params.id }) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '删除节点失败') }
})

const assigneeSchema = z.object({
  userId: z.string().min(1), primary: z.boolean().default(false), role: z.string().min(1),
  dataScope: z.enum(['own', 'store', 'city', 'all']), scopeNames: z.array(z.string()).max(200).default([]),
  permissionCodes: z.array(z.string()).max(200).default([]),
  scopeDimensions: z.array(z.enum(['region', 'city', 'store', 'warehouse', 'category'])).max(5).default([]),
  fieldScope: z.array(z.string()).max(20).default([]),
})
const batchAssignSchema = z.object({ nodeId: z.string().min(1), items: z.array(assigneeSchema).min(1).max(100) })

orgHierarchyRouter.post('/tree/assign', MANAGER, async (req, res) => {
  const parsed = batchAssignSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  try {
    ok(res, await assignNodeAssignees(req.user!, parsed.data.nodeId,
      parsed.data.items as Array<{ userId: string; primary: boolean; role: string; dataScope: DataScope; scopeNames: string[]; permissionCodes: string[]; scopeDimensions: ('region'|'city'|'store'|'warehouse'|'category')[]; fieldScope: string[] }>))
  } catch (error) { fail(res, 400, error instanceof Error ? error.message : '赋权失败') }
})

const confirmSchema = z.object({ token: z.string().min(1) })
orgHierarchyRouter.post('/tree/confirm', async (req, res) => {
  const parsed = confirmSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '确认令牌无效'); return }
  try { ok(res, await confirmEqualAssignment(req.user!, parsed.data.token)) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '授权确认失败') }
})

orgHierarchyRouter.delete('/tree/assignee/:id', MANAGER, async (req, res) => {
  try { await removeAssignee(req.user!, req.params.id); ok(res, { id: req.params.id }) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '移除负责人失败') }
})

orgHierarchyRouter.get('/tree/person/:userId', MANAGER, async (req, res) => {
  ok(res, await getUserOrgDetail(req.user!.tenantId, req.params.userId))
})

orgHierarchyRouter.get('/tree/check', MANAGER, async (req, res) => {
  const nodeId = String(req.query.nodeId || '')
  const dataScope = z.enum(['own', 'store', 'city', 'all']).safeParse(req.query.dataScope)
  const codes = String(req.query.codes || '').split(',').filter(Boolean)
  const dims = String(req.query.scopeDimensions || '').split(',').filter((d): d is 'region' | 'city' | 'store' | 'warehouse' | 'category' =>
    ['region', 'city', 'store', 'warehouse', 'category'].includes(d))
  const fields = String(req.query.fieldScope || '').split(',').filter(Boolean)
  if (!nodeId || !dataScope.success) { fail(res, 400, '参数无效'); return }
  ok(res, await checkHierarchy(req.user!.tenantId, nodeId, dataScope.data, codes, { scopeDimensions: dims, fieldScope: fields }))
})

orgHierarchyRouter.get('/regions', async (req, res) => { ok(res, await listRegionGroups(req.user!.tenantId)) })

const regionSchema = z.object({
  id: z.string().optional(), name: z.string().min(1).max(40), description: z.string().max(200).optional(),
  order: z.number().int().optional(), hidden: z.boolean().optional(), cities: z.array(z.string()).max(500).optional(),
})
orgHierarchyRouter.post('/regions', ADMIN, async (req, res) => {
  const parsed = regionSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  try { ok(res, await saveRegionGroup(req.user!, parsed.data)) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '保存大区失败') }
})
orgHierarchyRouter.delete('/regions/:id', ADMIN, async (req, res) => {
  try { await deleteRegionGroup(req.user!, req.params.id); ok(res, { id: req.params.id }) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '删除大区失败') }
})
const citiesSchema = z.object({ cities: z.array(z.string()).max(500) })
orgHierarchyRouter.post('/regions/:id/cities', ADMIN, async (req, res) => {
  const parsed = citiesSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '城市列表无效'); return }
  try { ok(res, await setRegionCities(req.user!, req.params.id, parsed.data.cities)) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '归类城市失败') }
})

const reorderSchema = z.array(z.object({ id: z.string(), order: z.number().int(), hidden: z.boolean() })).max(300)
orgHierarchyRouter.post('/regions/reorder', ADMIN, async (req, res) => {
  const parsed = reorderSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '排序参数无效'); return }
  ok(res, await reorderRegionGroups(req.user!, parsed.data))
})
orgHierarchyRouter.post('/config/roles/reorder', ADMIN, async (req, res) => {
  const parsed = reorderSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '排序参数无效'); return }
  ok(res, await reorderRoleConfigs(req.user!, parsed.data))
})
orgHierarchyRouter.post('/config/points/reorder', ADMIN, async (req, res) => {
  const parsed = reorderSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '排序参数无效'); return }
  ok(res, await reorderPermissionPoints(req.user!, parsed.data))
})

const roleConfigSchema = z.object({
  id: z.string().optional(), role: z.string().min(1).max(30), description: z.string().max(120).optional(),
  hidden: z.boolean().optional(), order: z.number().int().optional(),
})
orgHierarchyRouter.post('/config/roles', ADMIN, async (req, res) => {
  const parsed = roleConfigSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  try { ok(res, await saveRoleConfig(req.user!, parsed.data)) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '保存角色失败') }
})
orgHierarchyRouter.delete('/config/roles/:id', ADMIN, async (req, res) => {
  try { await deleteRoleConfig(req.user!, req.params.id); ok(res, { id: req.params.id }) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '删除角色失败') }
})

const pointSchema = z.object({
  id: z.string().optional(), code: z.string().min(2).max(60), module: z.string().min(1).max(30),
  name: z.string().min(1).max(30), action: z.enum(['read', 'write', 'approve', 'export']),
  dataScope: z.enum(['own', 'store', 'city', 'all']), sensitive: z.boolean().optional(), description: z.string().max(200).optional(),
  scopeDimensions: z.array(z.enum(['region', 'city', 'store', 'warehouse', 'category'])).max(5).optional(),
  fieldScope: z.array(z.string()).max(20).optional(),
})
orgHierarchyRouter.post('/config/points', ADMIN, async (req, res) => {
  const parsed = pointSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  try { ok(res, await savePermissionPoint(req.user!, parsed.data)) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '保存权限点失败') }
})
orgHierarchyRouter.delete('/config/points/:id', ADMIN, async (req, res) => {
  try { await deletePermissionPoint(req.user!, req.params.id); ok(res, { id: req.params.id }) }
  catch (error) { fail(res, 400, error instanceof Error ? error.message : '删除权限点失败') }
})

orgHierarchyRouter.get('/import/template', ADMIN, async (_req, res) => {
  const template: OrgImportRow[] = [{
    上级节点: '决策层', 节点名称: '华东大区', 节点类型: '大区', 用户账号: 'city_zhang',
    姓名: '张敏', 角色: '城市经理', 主副: '主', 数据范围: '本市', 可见场地: '杭州龙翔桥店，宁波鼓楼店',
    权限点: '查看数据，查看预警',
  }]
  const sheet = XLSX.utils.json_to_sheet(template)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, '组织与人员')
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', 'attachment; filename="组织人员导入模板.xlsx"')
  res.send(buffer)
})

orgHierarchyRouter.post('/import', ADMIN, upload.single('file'), async (req, res) => {
  if (!req.file) { fail(res, 400, '请上传文件'); return }
  try {
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' })
    const sheet = workbook.Sheets[workbook.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
    const normalized: OrgImportRow[] = rows.map((row) => ({
      上级节点: String(row['上级节点'] ?? ''), 节点名称: String(row['节点名称'] ?? ''),
      节点类型: String(row['节点类型'] ?? ''), 用户账号: String(row['用户账号'] ?? ''),
      姓名: String(row['姓名'] ?? ''), 角色: String(row['角色'] ?? ''), 主副: String(row['主副'] ?? ''),
      数据范围: String(row['数据范围'] ?? ''), 可见场地: String(row['可见场地'] ?? ''), 权限点: String(row['权限点'] ?? ''),
    })).filter((row) => row.节点名称)
    if (normalized.length > 500) { fail(res, 400, '单次导入不得超过 500 行'); return }
    ok(res, await importOrgWorkbook(req.user!, normalized))
  } catch (error) { fail(res, 400, error instanceof Error ? error.message : '导入失败') }
})

// 导出含全员账号、角色与授权清单，仅管理者可导出（与导入侧权限对称）
orgHierarchyRouter.get('/export', MANAGER, async (req, res) => {
  ok(res, await exportOrgWorkbook(req.user!.tenantId))
})
