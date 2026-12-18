import { test, expect, type Page } from '@playwright/test'

test.setTimeout(90000)

async function login(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await expect(page.locator('.topbar')).toBeVisible()
}

test('登录页表单标签关联且可键盘操作', async ({ page }) => {
  await page.goto('/')
  const username = page.getByLabel('账号')
  const password = page.getByLabel('密码')
  await expect(username).toBeVisible()
  await expect(password).toBeVisible()
  await username.fill('admin')
  await password.fill('Admin@123456')
  await password.press('Enter')
  await expect(page.locator('.topbar')).toBeVisible()
})

test('移动端 375：设置页与预案页无横向溢出，规划面板可用', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await login(page)

  await page.locator('.nav-toggle').click()
  await page.getByRole('button', { name: '系统设置', exact: true }).click()
  await expect(page.getByText('按你的方式')).toBeVisible()
  await expect(page.getByRole('heading', { name: '第三方系统对接', exact: true })).toBeVisible()
  await expect(page.locator('.mac-settings')).toBeVisible()
  const settingsOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(settingsOverflow).toBeLessThanOrEqual(2)

  await page.locator('.nav-toggle').click()
  await page.getByRole('button', { name: '场景预案', exact: true }).click()
  await expect(page.getByText('人-场-货 · 节假日时段作战计划')).toBeVisible({ timeout: 30000 })
  const planOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(planOverflow).toBeLessThanOrEqual(2)
})

test('场景预案：风险级别筛选、作战计划与月份节假日弹层可用', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: '场景预案', exact: true }).first().click()
  await expect(page.getByText('人-场-货 · 节假日时段作战计划')).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('tab', { name: '紧急' })).toBeVisible()
  await page.getByRole('tab', { name: '紧急' }).click()
  await expect(page.getByRole('tab', { name: '紧急' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.battle-plan-card.best')).toBeVisible()
  await page.locator('.scene-month-tab', { hasText: '12 月' }).click()
  await expect(page.locator('#scene-month-popover')).toBeVisible()
  await page.locator('.scene-holiday-card', { hasText: '圣诞节' }).click()
  await expect(page.locator('#scene-month-popover')).toHaveCount(0)
  await expect(page.locator('.scene-tag-title')).toContainText('圣诞节')
})

test('组织架构弹窗具备 dialog 语义与 Escape 关闭', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: '组织架构', exact: true }).first().click()
  await expect(page.getByText('分层权限工作台')).toBeVisible({ timeout: 30000 })
  const addRole = page.getByRole('button', { name: /新增角色/ })
  if (await addRole.count()) {
    await addRole.first().click()
    const dialog = page.getByRole('dialog', { name: '新增角色' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
})

test('移动端 375：场地 / 商品 / 物流页可打开且无横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await login(page)
  const cases: Array<[string, string]> = [
    ['场地管理', '.venue-switcher-current'],
    ['商品管理', '.goods-grid-wide'],
    ['物流管理', '.logi-grid'],
  ]
  for (const [label, ready] of cases) {
    await page.locator('.nav-toggle').click()
    await page.getByRole('button', { name: label, exact: true }).first().click()
    await expect(page.locator(ready)).toBeVisible({ timeout: 30000 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `${label} 375px 无横向溢出`).toBeLessThanOrEqual(2)
  }
})
