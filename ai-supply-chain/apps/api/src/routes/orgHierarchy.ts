import { Router } from 'express'
import multer from 'multer'
import * as XLSX from 'xlsx'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware, requireRole } from '../middleware/auth'
import { db } from '../db'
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
import {
  importOrgWorkbook, exportOrgWorkbook, previewOrgWorkbook,
  ORG_IMPORT_HEADERS, type OrgImportRow,
} from '../modules/permission/orgImportService'
import {
  buildRolePermissionRows, previewPermissionMatrix, applyPermissionMatrix, permissionGuideRows,
  PERMISSION_IMPORT_HEADERS, type PermissionImportRow,
} from '../modules/permission/orgPermissionImportService'
import { listPermissionPoints } from '../modules/permission/permissionService'
import { listRoleConfigs } from '../modules/permission/orgConfigService'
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

// 城市经理可维护组织节点。提权链的真正堵截点在 assignNodeAssignees 的操作者权限上限校验：
// 即使自建了无上级节点，非管理员也无法为其赋予超出自身角色的权限（含 dataScope/权限码/敏感字段）。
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

function parseOrgWorkbookRows(buffer: Buffer): OrgImportRow[] {
  const workbook = XLSX.read(buffer, { type: 'buffer' })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  if (!sheet) throw new Error('表格内容为空')
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
  return rows.map((row) => ({
    上级节点: String(row['上级节点'] ?? '').trim(), 节点名称: String(row['节点名称'] ?? '').trim(),
    节点类型: String(row['节点类型'] ?? '').trim(), 用户账号: String(row['用户账号'] ?? '').trim(),
    姓名: String(row['姓名'] ?? '').trim(), 角色: String(row['角色'] ?? '').trim(), 主副: String(row['主副'] ?? '').trim(),
    数据范围: String(row['数据范围'] ?? '').trim(), 可见场地: String(row['可见场地'] ?? '').trim(),
    权限点: String(row['权限点'] ?? '').trim(),
  })).filter((row) => row.节点名称 || row.上级节点)
}

orgHierarchyRouter.get('/import/template', ADMIN, async (req, res) => {
  const [users, points] = await Promise.all([
    db.query<{ username: string }>('SELECT username FROM users WHERE tenant_id=? ORDER BY username', [req.user!.tenantId]),
    listPermissionPoints(req.user!.tenantId),
  ])
  const account = users.find((u) => u.username === 'city_zhang')?.username || users[0]?.username || 'admin'
  const example: OrgImportRow = {
    上级节点: '', 节点名称: '华东示例门店（请替换或删除）', 节点类型: '门店', 用户账号: account,
    姓名: '', 角色: '城市经理', 主副: '主', 数据范围: '本市', 可见场地: '杭州龙翔桥店，宁波鼓楼店',
    权限点: '查看门店，查看货品，查看指标',
  }
  const sheet = XLSX.utils.aoa_to_sheet([
    [...ORG_IMPORT_HEADERS],
    ORG_IMPORT_HEADERS.map((key) => example[key] ?? ''),
  ])
  sheet['!cols'] = [{ wch: 14 }, { wch: 26 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 8 }, { wch: 10 }, { wch: 26 }, { wch: 44 }]
  const guide = XLSX.utils.aoa_to_sheet([
    ['项目', '说明'],
    ['使用方式', '第一张表「组织与人员」每行一个组织节点或人员赋权；先上传预览校验，确认无误后再应用。'],
    ['节点类型', '决策层 / 部门 / 大区 / 城市 / 门店（仓库请选门店）'],
    ['数据范围', '本岗 / 本店 / 本市 / 全部'],
    ['主副', '主 或 副（同一节点仅一个主负责人）'],
    ['用户账号', `已存在账号：${users.map((u) => u.username).join('、') || '无'}`],
    ['可见场地', '多个场地用逗号分隔；留空表示按角色数据范围判定'],
    ['权限点', '可填权限名称或权限标识（编码），多个用逗号分隔；留空时自动套用角色默认权限'],
    ['权限点说明', points.map((p) => `${p.name}(${p.code})`).join('、')],
    ['整批校验', '任意一行有错误时整批不会写入，请按预览中的行号与原因修正后重新上传。'],
  ])
  guide['!cols'] = [{ wch: 14 }, { wch: 110 }]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, '组织与人员')
  XLSX.utils.book_append_sheet(workbook, guide, '填写说明')
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', 'attachment; filename="org-import-template.xlsx"')
  res.send(buffer)
})

orgHierarchyRouter.post('/import/preview', ADMIN, upload.single('file'), async (req, res) => {
  if (!req.file) { fail(res, 400, '请上传文件'); return }
  try {
    const rows = parseOrgWorkbookRows(req.file.buffer)
    if (!rows.length) { fail(res, 400, '未读取到有效数据行，请确认使用最新模板'); return }
    if (rows.length > 500) { fail(res, 400, '单次导入不得超过 500 行'); return }
    ok(res, await previewOrgWorkbook(req.user!, rows))
  } catch (error) { fail(res, 400, error instanceof Error ? error.message : '解析失败') }
})

orgHierarchyRouter.post('/import', ADMIN, upload.single('file'), async (req, res) => {
  if (!req.file) { fail(res, 400, '请上传文件'); return }
  try {
    const rows = parseOrgWorkbookRows(req.file.buffer)
    if (!rows.length) { fail(res, 400, '未读取到有效数据行，请确认使用最新模板'); return }
    if (rows.length > 500) { fail(res, 400, '单次导入不得超过 500 行'); return }
    ok(res, await importOrgWorkbook(req.user!, rows))
  } catch (error) { fail(res, 400, error instanceof Error ? error.message : '导入失败') }
})

const permissionRowsSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
})
function normalizePermissionRows(input: Array<Record<string, unknown>>): PermissionImportRow[] {
  const keys = ['角色', '数据范围', '可见场地', '品类范围', '数据维度', '敏感字段', '权限点'] as const
  return input.map((raw) => {
    const row: Record<string, string | undefined> = {}
    for (const key of keys) {
      if (key in raw) row[key] = String(raw[key] ?? '').trim()
    }
    if (!('角色' in row)) row['角色'] = ''
    return row as unknown as PermissionImportRow
  })
}

orgHierarchyRouter.get('/config/permissions/template', ADMIN, async (req, res) => {
  const [rows, points, roleConfigs] = await Promise.all([
    buildRolePermissionRows(req.user!.tenantId),
    listPermissionPoints(req.user!.tenantId),
    listRoleConfigs(req.user!.tenantId),
  ])
  const matrix = XLSX.utils.aoa_to_sheet([
    [...PERMISSION_IMPORT_HEADERS],
    ...rows.map((row) => PERMISSION_IMPORT_HEADERS.map((key) => row[key] ?? '')),
  ])
  matrix['!cols'] = [{ wch: 18 }, { wch: 10 }, { wch: 26 }, { wch: 22 }, { wch: 24 }, { wch: 26 }, { wch: 70 }]
  const guide = XLSX.utils.json_to_sheet(permissionGuideRows(points, roleConfigs.map((r) => r.role)))
  guide['!cols'] = [{ wch: 24 }, { wch: 110 }]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, matrix, '角色权限矩阵')
  XLSX.utils.book_append_sheet(workbook, guide, '填写说明')
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', 'attachment; filename="role-permission-matrix.xlsx"')
  res.send(buffer)
})

orgHierarchyRouter.post('/permissions/import/preview', ADMIN, async (req, res) => {
  const parsed = permissionRowsSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '导入数据格式无效'); return }
  try {
    ok(res, await previewPermissionMatrix(req.user!, normalizePermissionRows(parsed.data.rows)))
  } catch (error) { fail(res, 400, error instanceof Error ? error.message : '预览失败') }
})

orgHierarchyRouter.post('/permissions/import/apply', ADMIN, async (req, res) => {
  const parsed = permissionRowsSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, '导入数据格式无效'); return }
  try {
    ok(res, await applyPermissionMatrix(req.user!, normalizePermissionRows(parsed.data.rows)))
  } catch (error) { fail(res, 400, error instanceof Error ? error.message : '导入失败') }
})

// 导出含全员账号、角色与授权清单，仅管理者可导出（与导入侧权限对称）
orgHierarchyRouter.get('/export', MANAGER, async (req, res) => {
  ok(res, await exportOrgWorkbook(req.user!.tenantId))
})
