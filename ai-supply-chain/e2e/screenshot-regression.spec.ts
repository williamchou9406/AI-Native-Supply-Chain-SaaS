import { test, expect } from '@playwright/test'

const screens = [
  { id: 'login', label: '登录页' },
  { id: 'home', label: '首页' },
  { id: 'plan', label: '场景预案' },
  { id: 'ren', label: '组织架构' },
  { id: 'chang', label: '场地管理' },
  { id: 'huo', label: '商品管理' },
  { id: 'logi', label: '物流管理' },
  { id: 'settings', label: '系统设置' },
]

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  // 登录进入工作台
  await page.getByRole('button', { name: '登录', exact: true }).first().click()
})

for (const s of screens) {
  test(`${s.label} 页面渲染与截图`, async ({ page }) => {
    await page.getByRole('button', { name: s.label, exact: true }).first().click()
    await expect(page.locator('.stage')).toBeVisible()
    await expect(page.locator('.topbar')).toBeVisible()
    await page.screenshot({ path: `e2e/screenshots/${s.id}.png`, fullPage: true })
  })
}

test('主题与调色板切换', async ({ page }) => {
  await page.locator('.theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.locator('select.palette').selectOption('accessible')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'accessible')
})

test('首页确认流：改选方案并确认', async ({ page }) => {
  await page.getByRole('button', { name: '首页', exact: true }).first().click()
  await expect(page.locator('.top-card.issue').first()).toBeVisible()
  await page.locator('.sol-card').nth(1).click()
  await page.getByRole('button', { name: '以有权者身份确认方案' }).click()
  await expect(page.locator('.exec-status')).toBeVisible()
})
