import { test, expect, type Page } from '@playwright/test'

const screens = [
  { id: 'home', label: '首页' },
  { id: 'plan', label: '场景预案' },
  { id: 'ren', label: '组织架构' },
  { id: 'chang', label: '场地管理' },
  { id: 'huo', label: '商品管理' },
  { id: 'logi', label: '物流管理' },
  { id: 'settings', label: '系统设置' },
]

async function login(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
}

test('登录页 页面渲染与截图', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.login-page')).toBeVisible()
  await page.screenshot({ path: 'e2e/screenshots/login.png', fullPage: true })
})

for (const s of screens) {
  test(`${s.label} 页面渲染与截图`, async ({ page }) => {
    await login(page)
    await page.getByRole('button', { name: s.label, exact: true }).first().click()
    await expect(page.locator('.stage')).toBeVisible()
    await expect(page.locator('.topbar')).toBeVisible()
    await expect(page.locator('.page-loading, .page-state')).toHaveCount(0, { timeout: 30000 })
    const shot = await page.screenshot({ path: `e2e/screenshots/${s.id}.png`, fullPage: true })
    expect(shot.length).toBeGreaterThan(1000)
  })
}

const extraScreens = [
  { id: 'expiry', label: '效期' },
  { id: 'insights', label: '经营洞察' },
  { id: 'ops', label: 'Agent 运维' },
]

for (const s of extraScreens) {
  test(`${s.label} 页面渲染与截图`, async ({ page }) => {
    await login(page)
    await expect(page.locator('.topbar')).toBeVisible()
    await page.evaluate((screenId) => window.localStorage.setItem('supply_screen', screenId), s.id)
    await page.reload()
    await expect(page.locator('.stage')).toBeVisible()
    await expect(page.locator('.topbar')).toBeVisible()
    await expect(page.locator('.page-loading, .page-state')).toHaveCount(0, { timeout: 30000 })
    const shot = await page.screenshot({ path: `e2e/screenshots/${s.id}.png`, fullPage: true })
    expect(shot.length).toBeGreaterThan(1000)
  })
}

test('移动端 375：顶栏菜单可展开、首页截图', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await login(page)
  await expect(page.locator('.nav-toggle')).toBeVisible()
  await page.locator('.nav-toggle').click()
  await expect(page.locator('#primary-nav')).toHaveClass(/open/)
  await page.screenshot({ path: 'e2e/screenshots/home-mobile.png', fullPage: true })
})

test('主题与调色板切换', async ({ page }) => {
  await login(page)
  await page.locator('.theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.locator('select.palette').selectOption('accessible')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'accessible')
  const bubbleBg = await page.locator('.agent-bubble').first().evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(bubbleBg).not.toContain('255, 255, 255')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'accessible')
})

test('首页确认流：改选方案并确认', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: '首页', exact: true }).first().click()
  await expect(page.locator('.task-card').first()).toBeVisible()
  await page.locator('.task-card[data-kind="issue"], .task-card[data-kind="task"]').first().click()
  await expect(page.locator('.confirm-block').last()).toBeVisible({ timeout: 30000 })
})
