import { test, expect, type Page } from '@playwright/test'
import * as XLSX from 'xlsx'

test.setTimeout(90000)

async function login(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await expect(page.locator('.topbar')).toBeVisible()
}

function xlsxBuffer(sheetName: string, rows: unknown[][]): Buffer {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName)
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

test('登录页：版权所有不与登录表单/右侧滚动区重叠（桌面与移动）', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.locator('.login-page')).toBeVisible()
    const boxes = await page.evaluate(() => {
      const rect = (selector: string) => {
        const el = document.querySelector(selector)
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }
      }
      return { footer: rect('.login-copyright'), right: rect('.login-right'), card: rect('.login-card') }
    })
    expect(boxes.footer, '存在版权栏').not.toBeNull()
    expect(boxes.right, '存在登录表单区').not.toBeNull()
    if (!boxes.footer || !boxes.right) continue
    expect(boxes.footer.top, `${viewport.width}x${viewport.height} 版权栏应位于表单区下方`).toBeGreaterThanOrEqual(boxes.right.bottom - 1)
    // 桌面端右侧表单区独立滚动；滚动到底后登录卡片应完整可见且不被版权栏遮挡
    await page.evaluate(() => { const el = document.querySelector('.login-right'); if (el) el.scrollTop = el.scrollHeight })
    const afterScroll = await page.evaluate(() => {
      const right = document.querySelector('.login-right')?.getBoundingClientRect()
      const card = document.querySelector('.login-card')?.getBoundingClientRect()
      return { rightBottom: right?.bottom ?? 0, cardBottom: card?.bottom ?? 0 }
    })
    expect(afterScroll.cardBottom, '登录卡片底部在滚动区内可见').toBeLessThanOrEqual(afterScroll.rightBottom + 1)
  }
})

test('首页：人工步骤在对话内顾问式确认，无需跳转页面', async ({ page }) => {
  await login(page)
  await expect(page.locator('.insight-card').first()).toBeVisible({ timeout: 30000 })
  await page.locator('.insight-card').first().click()
  const review = page.locator('.manual-review-card').last()
  await expect(review).toBeVisible({ timeout: 30000 })
  await expect(review).toContainText('待你确认')
  const screenBefore = await page.evaluate(() => window.localStorage.getItem('supply_screen') || 'home')
  await review.getByRole('button', { name: /确认通过，智能助理继续/ }).click()
  await expect(page.locator('.agent-msg.ai').last()).toContainText(/执行完成并汇报结果|已按你的调整/, { timeout: 30000 })
  const screenAfter = await page.evaluate(() => window.localStorage.getItem('supply_screen') || 'home')
  expect(screenAfter).toBe(screenBefore)
})

test('场景预案：1–12 月横向标签、点击弹出当月节假日，版面按 场景概览 → 作战计划 排列', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: '场景预案', exact: true }).first().click()
  const rail = page.locator('.scene-month-rail')
  await expect(rail).toBeVisible({ timeout: 30000 })
  const monthTabs = rail.locator('.scene-month-tab')
  await expect(monthTabs.filter({ hasText: '12 月' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.scene-default-info')).toContainText(/临近节假日|暂无临近节假日/)
  await expect(page.locator('#scene-month-popover')).toHaveCount(0)
  await rail.locator('.scene-month-tab', { hasText: '12 月' }).click()
  await expect(page.locator('#scene-month-popover')).toBeVisible()
  await expect(page.locator('.scene-holiday-card', { hasText: '圣诞节' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#scene-month-popover')).toHaveCount(0)

  await expect(page.getByText('人-场-货 · 节假日时段作战计划')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.assistant-brief')).toContainText('助理汇报')
  await expect(page.locator('.assistant-brief')).toContainText('场景概率')
  await expect(page.locator('.battle-plan-card.best')).toBeVisible()
  await expect(page.locator('.battle-plan-card.alternative').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /交由智能助理执行/ }).first()).toBeVisible()
  await expect(page.getByText('业态快照卡')).toHaveCount(0)

  const order = await page.evaluate(() => ['scenario-hero', 'planning-section'].map((id) => {
    const el = document.getElementById(id)
    return el ? el.getBoundingClientRect().top : -1
  }))
  expect(order[0]).toBeGreaterThan(0)
  expect(order[0]).toBeLessThan(order[1])
})

test('组织架构：权限卡片含财务指标且删除副标题；OA 授权弹窗闭环；组织同步与批量导入导出易用', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: '组织架构', exact: true }).first().click()
  await expect(page.getByText('分层权限工作台')).toBeVisible({ timeout: 30000 })

  // 权限卡片：无副标题，权限以折叠模块展示并含财务指标
  await expect(page.locator('.band-label small')).toHaveCount(0)
  await expect(page.locator('.perm-module-head', { hasText: '财务指标' })).toBeVisible()
  await expect(page.getByText('模块 / 动作')).toHaveCount(0)
  await expect(page.getByText('5 对象 × 4 动作')).toHaveCount(0)

  // 打开数据源与审计，默认展示 OA 授权中心
  await page.locator('.secondary-head').click()
  await expect(page.locator('.org-connector')).toHaveCount(4)
  const providerNames = await page.locator('.org-connector .cn').allTextContents()
  expect(providerNames).toEqual(['飞书', '钉钉', '企业微信', '其他办公系统'])

  const firstConnector = page.locator('.org-connector').first()
  if (await firstConnector.getByRole('button', { name: '重置' }).count()) {
    await firstConnector.getByRole('button', { name: '重置' }).click()
    await expect(firstConnector.getByRole('button', { name: '发起授权' })).toBeVisible()
  }
  await firstConnector.getByRole('button', { name: '发起授权' }).click()
  const dialog = page.getByRole('dialog', { name: '飞书 · 授权流程' })
  await expect(dialog).toBeVisible()
  const shellBox = await page.locator('.secondary-panel').boundingBox()
  const panelBox = await dialog.boundingBox()
  expect(shellBox && panelBox).toBeTruthy()
  expect(panelBox!.x).toBeGreaterThanOrEqual(shellBox!.x - 1)
  expect(panelBox!.y).toBeGreaterThanOrEqual(shellBox!.y - 1)
  expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(shellBox!.x + shellBox!.width + 1)
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(shellBox!.y + shellBox!.height + 1)
  const simulateBtn = dialog.getByRole('button', { name: '模拟授权成功' })
  await expect(simulateBtn).toBeVisible()
  await simulateBtn.click()
  await expect(dialog.locator('.ui-notice-success')).toContainText('已完成授权')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  // 组织同步：移除不可理解的外部角色映射，改为清晰说明与同步状态
  await page.locator('.secondary-section-head', { hasText: '组织同步' }).click()
  await expect(page.getByText('组织同步怎么用')).toBeVisible()
  await expect(page.locator('.org-map-form')).toHaveCount(0)
  await expect(page.getByText('原「外部角色 → 本系统权限映射」已下线', { exact: false })).toBeVisible()

  // 批量导入导出：模板 → 上传校验预览 → 确认导入/应用
  await page.locator('.secondary-section-head', { hasText: '批量导入导出' }).click()
  await expect(page.getByRole('button', { name: /下载模板（含填写说明）/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /下载当前矩阵（可编辑）/ })).toBeVisible()

  const orgBuffer = xlsxBuffer('组织与人员', [
    ['上级节点', '节点名称', '节点类型', '用户账号', '角色', '主副', '数据范围', '可见场地', '权限点'],
    ['', 'E2E 校验门店', '门店', 'city_zhang', '城市经理', '主', '本市', '杭州龙翔桥店', '查看门店，查看货品'],
  ])
  await page.locator('.import-tool').first().locator('input[type=file]').setInputFiles({
    name: 'org-preview.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: orgBuffer,
  })
  await expect(page.locator('.import-tool').first()).toContainText('可导入 1 行', { timeout: 15000 })
  await expect(page.getByRole('button', { name: /确认导入（1 行）/ })).toBeEnabled()

  const permBuffer = xlsxBuffer('角色权限矩阵', [
    ['角色', '数据范围', '可见场地', '品类范围', '数据维度', '敏感字段', '权限点'],
    ['仓库主管', '本店', '杭州龙翔桥店', '', '门店，品类', '采购成本', '查看货品，查看财务指标'],
  ])
  await page.locator('.import-tool').nth(1).locator('input[type=file]').setInputFiles({
    name: 'perm-preview.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: permBuffer,
  })
  await expect(page.locator('.import-tool').nth(1)).toContainText('可应用 1 个', { timeout: 15000 })
  await expect(page.getByRole('button', { name: /确认应用（覆盖 1 个角色）/ })).toBeEnabled()
})
