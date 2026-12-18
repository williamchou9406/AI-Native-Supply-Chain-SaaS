import { test, expect, type Page } from '@playwright/test'

test.setTimeout(120000)

async function login(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await expect(page.locator('.topbar')).toBeVisible()
}

async function goto(page: Page, label: string) {
  await page.getByRole('button', { name: label, exact: true }).first().click()
}

test('全局：首页与内容页主标题字号一致', async ({ page }) => {
  await login(page)
  await expect(page.locator('.section-head .h1')).toBeVisible({ timeout: 15000 })
  const homeSize = await page.locator('.section-head .h1').evaluate((el) => getComputedStyle(el).fontSize)
  await goto(page, '场景预案')
  await expect(page.getByText('人-场-货 · 节假日时段作战计划')).toBeVisible({ timeout: 30000 })
  const planSize = await page.locator('.section-head .h1').evaluate((el) => getComputedStyle(el).fontSize)
  expect(homeSize).toBe(planSize)
})

test('场景预案：月份弹层、全业态、参数实时重算与保存为我的参数', async ({ page }) => {
  await login(page)
  await goto(page, '场景预案')
  await expect(page.getByText('人-场-货 · 节假日时段作战计划')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.industry-bar button')).toHaveCount(10)
  const tabWidths = await page.locator('.scene-month-tab').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)))
  expect(tabWidths).toHaveLength(13)
  expect(new Set(tabWidths).size).toBe(1)
  await expect(page.getByRole('tablist', { name: '业态切换' })).toHaveCount(0)
  await page.locator('.industry-bar button', { hasText: '汽车门店' }).click()
  await expect(page.locator('.planning-meta')).toContainText('汽车门店', { timeout: 15000 })
  await expect(page.locator('.scene-probability-factors > span').first()).toBeVisible()
  await expect(page.locator('.scenario-stats')).toContainText('场景概率')
  await expect(page.locator('.battle-plan-card.best .battle-pillar')).toHaveCount(3)
  await expect(page.locator('.battle-task-table tbody tr').first()).toBeVisible()

  const best = page.locator('.battle-plan-card.best')
  const confidenceBefore = Number((await best.locator('.battle-score.confidence b').innerText()).replace(/[^\d.]/g, ''))
  const safetyInput = best.locator('input[aria-label$="安全库存天数"]')
  const maxValue = await safetyInput.getAttribute('max')
  await safetyInput.fill(maxValue || '14')
  await expect.poll(async () => Number((await page.locator('.battle-plan-card.best .battle-score.confidence b').innerText()).replace(/[^\d.]/g, ''))).toBeGreaterThan(confidenceBefore)

  await page.locator('.battle-plan-card.best').getByRole('button', { name: '保存为我的参数' }).click()
  await expect(page.getByText('已保存为我的历史参数', { exact: false })).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.battle-param-source-note')).toContainText('用户历史参数', { timeout: 15000 })
})

test('组织架构：权限折叠卡与卡片内 OA 授权面板', async ({ page }) => {
  await login(page)
  await goto(page, '组织架构')
  await expect(page.getByText('分层权限工作台')).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('模块 / 动作')).toHaveCount(0)
  await expect(page.locator('.perm-module-head')).toHaveCount(6)
  await expect(page.locator('.perm-module.open')).toHaveCount(0)
  await page.locator('.perm-module-head', { hasText: '财务指标' }).click()
  const financeModule = page.locator('.perm-module', { hasText: '财务指标' })
  await expect(financeModule.locator('.perm-action')).toHaveCount(4)
  await expect(financeModule.locator('.perm-action-label')).toHaveText(['查看', '管理', '审批', '导出'])

  await page.locator('.secondary-head').click()
  const targetConnector = page.locator('.org-connector', { hasText: '钉钉' }).first()
  const firstConnector = targetConnector
  if (await firstConnector.getByRole('button', { name: '重置' }).count()) {
    await firstConnector.getByRole('button', { name: '重置' }).click()
    await expect(firstConnector.getByRole('button', { name: '发起授权' })).toBeVisible()
  }
  await firstConnector.getByRole('button', { name: '发起授权' }).click()
  const dialog = page.getByRole('dialog', { name: '钉钉 · 授权流程' })
  await expect(dialog).toBeVisible()
  await expect(page.locator('.ui-modal-mask')).toHaveCount(0)
  await expect(page.locator('.oa-inline-overlay')).toBeVisible()
  const shell = await page.locator('.secondary-panel').boundingBox()
  const panel = await dialog.boundingBox()
  expect(shell && panel).toBeTruthy()
  expect(panel!.x).toBeGreaterThanOrEqual(shell!.x - 1)
  expect(panel!.y).toBeGreaterThanOrEqual(shell!.y - 1)
  expect(panel!.x + panel!.width).toBeLessThanOrEqual(shell!.x + shell!.width + 1)
  expect(panel!.y + panel!.height).toBeLessThanOrEqual(shell!.y + shell!.height + 1)
  const overlay = await page.locator('.oa-inline-overlay').boundingBox()
  expect(overlay && shell).toBeTruthy()
  expect(Math.abs(overlay!.width - shell!.width)).toBeLessThanOrEqual(4)
  expect(Math.abs(overlay!.height - shell!.height)).toBeLessThanOrEqual(4)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('场地管理：切换器、指标联动/弹窗、平面图与下钻联动、快照分页与来源中文、对接跳转', async ({ page }) => {
  await login(page)
  await goto(page, '场地管理')
  await expect(page.locator('.venue-switcher-current')).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('门店 / 仓库 / 前置仓三维库位', { exact: false })).toHaveCount(0)
  const floorHeights = await page.locator('.venue-floor-wrap > .ui-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
  expect(floorHeights).toHaveLength(2)
  expect(Math.abs(floorHeights[0] - floorHeights[1])).toBeLessThanOrEqual(1)
  const floorBodies = await page.locator('.venue-floor-wrap > .ui-card > .ui-card-body').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
  expect(floorBodies).toHaveLength(2)
  expect(Math.abs(floorBodies[0] - floorBodies[1])).toBeLessThanOrEqual(1)
  const zoneOverflow = await page.locator('.venue-zone').evaluateAll((els) => els.some((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1))
  expect(zoneOverflow).toBe(false)
  const shelfOverflow = await page.locator('.venue-shelf').evaluateAll((els) => els.some((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1))
  expect(shelfOverflow).toBe(false)
  const bottomHeights = await page.locator('.venue-page-pad .settings-subgrid > .ui-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
  expect(bottomHeights).toHaveLength(2)
  expect(Math.abs(bottomHeights[0] - bottomHeights[1])).toBeLessThanOrEqual(1)
  const pageText = await page.locator('.venue-page-pad').innerText()
  expect(pageText).not.toMatch(/\bL4\b/)
  expect(pageText).not.toContain('适合 200+ 门店场景')

  await page.locator('.venue-switcher-current').click()
  const switcher = page.locator('#venue-switcher-panel')
  await expect(switcher).toBeVisible()
  const optionCount = await switcher.locator('.venue-option').count()
  expect(optionCount).toBeGreaterThan(0)
  await page.getByLabel('搜索场地').fill('不存在的场地XYZ')
  await expect(switcher).toContainText('没有符合条件的场地')
  await page.getByLabel('搜索场地').fill('')
  await switcher.getByRole('tab', { name: /仓库/ }).click()
  await expect(switcher.locator('.venue-option').first()).toBeVisible()
  await switcher.locator('.venue-option').first().click()
  await expect(switcher).toHaveCount(0)

  await page.locator('.kpi.kpi-clickable', { hasText: '待处理 / 总快照' }).click()
  await expect(page.locator('.ui-modal')).toContainText('待处理库存快照')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ui-modal')).toHaveCount(0)
  await page.locator('.kpi.kpi-clickable', { hasText: '关联运单' }).click()
  await expect(page.locator('.ui-modal')).toContainText('关联运单')
  await page.keyboard.press('Escape')

  const shelf = page.locator('.venue-shelf:not(.status-out)').first()
  await expect(shelf).toBeVisible()
  const heightsBefore = await page.locator('.venue-floor-wrap > .ui-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
  await shelf.click()
  await expect(page.locator('.venue-drill-breadcrumb')).toContainText('货架')
  await expect(page.locator('.venue-drill-card')).toContainText('当前仅展示')
  await expect(page.locator('.venue-drill-list .venue-drill-item').first()).toBeVisible()
  const heightsAfterShelf = await page.locator('.venue-floor-wrap > .ui-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
  expect(heightsAfterShelf).toEqual(heightsBefore)
  await page.locator('.venue-zone').first().click()
  const heightsAfterZone = await page.locator('.venue-floor-wrap > .ui-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
  expect(heightsAfterZone).toEqual(heightsBefore)
  await page.getByRole('button', { name: '查看全场' }).click()
  await expect(page.locator('.venue-drill-breadcrumb')).not.toContainText('货架')
  const heightsAfterReset = await page.locator('.venue-floor-wrap > .ui-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
  expect(heightsAfterReset).toEqual(heightsBefore)

  const snapshotCard = page.locator('#venue-snapshot-anchor')
  const snapshotText = await snapshotCard.innerText()
  expect(snapshotText).not.toMatch(/simulated|manual_form|connector\b/)
  await expect(snapshotCard.locator('.ui-pagination')).toBeVisible()
  await expect(snapshotCard.getByLabel('每页展示数量')).toBeVisible()
  await expect(snapshotCard.getByRole('button', { name: '首页' })).toBeVisible()
  await expect(snapshotCard.getByRole('button', { name: '末页' })).toBeVisible()

  await page.getByRole('button', { name: /查看对接说明/ }).click()
  await expect(page.getByRole('heading', { name: '第三方系统对接', exact: true })).toBeVisible({ timeout: 15000 })
  await expect(page.locator('#settings-integrations')).toBeVisible()
})

test('商品管理：卡片不整卡跳转、筛选多选、卡片/列表切换、分页与移除重复全链路卡', async ({ page }) => {
  await login(page)
  await goto(page, '商品管理')
  await expect(page.locator('.ui-board')).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('同一商品在三侧的数量', { exact: false })).toHaveCount(0)
  await expect(page.getByText('全链路库存口径')).toHaveCount(0)
  expect(await page.locator('.page-pad').innerText()).not.toMatch(/\bL4\b/)

  const metricBoxes = await page.locator('.goods-board .ui-board-metric').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().y)))
  expect(metricBoxes).toHaveLength(7)
  expect(new Set(metricBoxes).size).toBe(1)
  const viewRow = await page.locator('.ui-view-toggle button').first().evaluate((el) => {
    const svg = el.querySelector('svg')?.getBoundingClientRect()
    const span = el.querySelector('span')?.getBoundingClientRect()
    return svg && span ? Math.abs((svg.y + svg.height / 2) - (span.y + span.height / 2)) : 99
  })
  expect(viewRow).toBeLessThan(3)
  await expect(page.getByText('商品编码', { exact: true })).toHaveCount(0)
  const firstCard = page.locator('.goods-card-v2').first()
  await expect(firstCard).toBeVisible()
  await firstCard.locator('.goods-name').click()
  await expect(page.locator('.ui-board-label', { hasText: '库存快照' }).first()).toBeVisible()
  await expect(page.locator('.venue-switcher-current')).toHaveCount(0)

  await page.getByRole('button', { name: /品类 · 全部/ }).click()
  await page.getByRole('button', { name: '全选', exact: true }).click()
  await expect(page.getByRole('button', { name: /品类 · \d+/ })).toBeVisible()
  await page.getByRole('button', { name: '列表' }).click()
  await expect(page.locator('.goods-list-table')).toBeVisible()
  await expect(page.locator('.ui-pagination')).toBeVisible()
  await page.getByRole('button', { name: '卡片' }).click()
  await expect(firstCard).toBeVisible()
  await page.getByRole('button', { name: '清空筛选' }).click()

  await firstCard.getByRole('button', { name: /查看全链路/ }).click()
  await expect(page.locator('.logi-grid')).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('货的全链路闭环')).toBeVisible({ timeout: 30000 })

  await goto(page, '商品管理')
  await expect(page.getByRole('tab', { name: /物流侧/ })).toBeVisible({ timeout: 30000 })
  await page.getByRole('tab', { name: /物流侧/ }).click()
  await expect(page.locator('.goods-card-v2').first()).toContainText(/种商品/)
})

test('物流管理：看板、等高双栏、汉化状态、分页、多商品明细弹窗与全链路默认不偏置', async ({ page }) => {
  await login(page)
  await goto(page, '物流管理')
  await expect(page.locator('.logi-grid')).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('采购入库 → 仓库收货', { exact: false })).toHaveCount(0)
  const innerText = await page.locator('.page-pad').innerText()
  expect(innerText).not.toMatch(/\bL4\b/)
  expect(innerText).not.toMatch(/\b(done|active|pending|ETA)\b/)
  expect(innerText).toContain('预计到达')
  expect(innerText).not.toContain('商品管理不再重复展示')

  await expect(page.locator('.logi-chain .step.selected')).toHaveCount(0)
  await expect(page.locator('.logi-chain-none')).toBeVisible()
  await page.locator('.logi-chain .step').nth(2).click()
  await expect(page.locator('.logi-chain .step.selected')).toHaveCount(1)
  await expect(page.locator('.step-detail')).toBeVisible()

  const cards = page.locator('.logi-grid > .ui-card')
  await expect(cards).toHaveCount(2)
  const leftBox = await cards.nth(0).boundingBox()
  const rightBox = await cards.nth(1).boundingBox()
  expect(leftBox && rightBox).toBeTruthy()
  expect(Math.abs(leftBox!.height - rightBox!.height)).toBeLessThanOrEqual(3)

  const list = page.locator('.logi-list-scroll')
  await expect(list.locator('.ui-pagination')).toHaveCount(0)
  await expect(page.locator('.logi-grid .ui-pagination')).toBeVisible()
  await expect(page.locator('.logi-grid').getByLabel('每页展示数量')).toBeVisible()
  await expect(page.locator('.logi-grid').getByRole('button', { name: '末页' })).toBeVisible()

  // 翻页找到多商品运单或直接搜索
  await page.getByLabel('搜索在途运单').fill('SIM-')
  await expect(list.locator('tbody tr').first()).toBeVisible()
  const multiRow = list.locator('tbody tr', { hasText: /2[0-9] 种商品/ }).first()
  await expect(multiRow).toBeVisible({ timeout: 15000 })
  await multiRow.getByRole('button', { name: '商品明细' }).click()
  const dialog = page.getByRole('dialog', { name: /运单商品明细/ })
  await expect(dialog).toBeVisible()
  const rowsBefore = await dialog.locator('tbody tr').count()
  expect(rowsBefore).toBeGreaterThan(1)
  await expect(dialog.locator('.ui-pagination')).toBeVisible()
  const firstSku = await dialog.locator('tbody tr td').first().innerText()
  await dialog.getByLabel('搜索运单商品明细').fill(firstSku)
  await expect(dialog.locator('tbody tr')).toHaveCount(1)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await expect(dialog).toHaveCount(0)
})

test('系统设置：五层结构、清理与深色数字人弹窗可读', async ({ page }) => {
  await login(page)
  await goto(page, '系统设置')
  await expect(page.getByText('按你的方式')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.settings-jump')).toHaveCount(0)
  await expect(page.getByText('重新编辑', { exact: false })).toHaveCount(0)
  await expect(page.getByText('自定义页面、虚拟网址、文件跳转', { exact: false })).toHaveCount(0)
  await expect(page.locator('.settings-layer')).toHaveCount(5)
  const pairHeights = await page.locator('.settings-subgrid').evaluateAll((grids) => grids.slice(0, 2).map((grid) => Array.from(grid.children).map((el) => Math.round(el.getBoundingClientRect().height))))
  for (const pair of pairHeights) expect(Math.abs(pair[0] - pair[1])).toBeLessThanOrEqual(1)
  await expect(page.getByRole('heading', { name: '数字人助理', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '第三方系统对接', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '数据底座 · 对接验收', exact: true })).toBeVisible()
  await expect(page.locator('#settings-layer-display')).toBeVisible()

  await page.locator('.theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: '编辑数字人' }).click()
  const dialog = page.locator('.avatar-dialog')
  await expect(dialog).toBeVisible()
  const contrast = await page.evaluate(() => {
    const parse = (value: string) => {
      const nums = value.match(/[\d.]+/g)?.map(Number) || [0, 0, 0]
      return nums.slice(0, 3)
    }
    const lum = (rgb: number[]) => {
      const a = rgb.map((v) => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4 })
      return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]
    }
    const ratio = (fg: string, bg: string) => {
      const l1 = lum(parse(fg)), l2 = lum(parse(bg))
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    }
    const dlg = document.querySelector('.avatar-dialog') as HTMLElement
    const label = document.querySelector('.avatar-config-form label') as HTMLElement
    const input = document.querySelector('.avatar-config-form input') as HTMLInputElement
    const choice = document.querySelector('.avatar-choice') as HTMLElement
    const style = (el: HTMLElement) => getComputedStyle(el)
    return {
      dialogBg: style(dlg).backgroundColor,
      dialogText: style(dlg).color,
      dialogRatio: ratio(style(dlg).color, style(dlg).backgroundColor),
      labelRatio: ratio(style(label).color, style(dlg).backgroundColor),
      inputRatio: ratio(style(input).color, style(input).backgroundColor),
      inputBg: style(input).backgroundColor,
      choiceRatio: ratio(style(choice).color, style(choice).backgroundColor),
      choiceBg: style(choice).backgroundColor,
    }
  })
  expect(contrast.dialogBg).not.toBe('rgba(0, 0, 0, 0)')
  expect(contrast.dialogRatio).toBeGreaterThanOrEqual(7)
  expect(contrast.labelRatio).toBeGreaterThanOrEqual(4.5)
  expect(contrast.inputRatio).toBeGreaterThanOrEqual(4.5)
  expect(contrast.choiceRatio).toBeGreaterThanOrEqual(4.5)
  expect(contrast.inputBg).not.toBe(contrast.dialogBg === 'rgb(22, 22, 26)' ? 'rgb(22, 22, 26)' : '')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
