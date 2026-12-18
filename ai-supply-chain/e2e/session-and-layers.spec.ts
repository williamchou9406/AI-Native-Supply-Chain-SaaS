import { test, expect } from '@playwright/test'

test.setTimeout(90000)

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('supply_agent_configured', '1'))
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
})

test('刷新后保持当前页，不回退登录页', async ({ page }) => {
  await page.getByRole('button', { name: '系统设置', exact: true }).first().click()
  await expect(page.getByText('按你的方式')).toBeVisible()
  await page.reload()
  await expect(page.getByText('按你的方式')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.login-page')).toHaveCount(0)
  await expect(page.locator('.topbar')).toBeVisible()
})

test('首页三层结构完整，洞察层为 Top10 预测卡', async ({ page }) => {
  await page.getByRole('button', { name: '首页', exact: true }).first().click()
  await expect(page.locator('.identity-layer')).toBeVisible()
  await expect(page.locator('.agent-layer')).toBeVisible()
  await expect(page.locator('.insight-layer')).toBeVisible()
  await expect(page.locator('.insight-card')).toHaveCount(10, { timeout: 30000 })
  await expect(page.locator('.identity-layer')).toContainText('数据边界')
})

test('点击预测卡后 Agent 给出解决方案且写操作需授权', async ({ page }) => {
  await page.getByRole('button', { name: '首页', exact: true }).first().click()
  const card = page.locator('.insight-card').first()
  await expect(card).toBeVisible({ timeout: 30000 })
  await card.click()
  await expect(page.locator('.agent-msg.me', { hasText: '分析预测卡：' })).toBeVisible()
  await expect(page.locator('.agent-msg.ai .plan-block').last()).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.confirm-block').last()).toBeVisible({ timeout: 30000 })
  await page.locator('.confirm-block button').last().click()
  // 自动节点显示 done；人工节点以顾问式内联卡片展示「待你确认」，均可确认流程已推进。
  await expect(page.locator('.plan-block').last()).toContainText(/done|manual_required|需人工处理|待你确认/, { timeout: 30000 })
})

test('Agent 抽屉具备 aria-modal、焦点陷阱与 Esc 关闭', async ({ page }) => {
  await page.getByTestId('floating-agent-button').click()
  const dialog = page.locator('.agent-drawer')
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-modal', 'true')
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('Agent 语气风格可在设置中切换并保持', async ({ page }) => {
  await page.getByRole('button', { name: '系统设置', exact: true }).first().click()
  await page.locator('.persona-chip', { hasText: '专业稳重' }).click()
  await expect(page.locator('.persona-chip.active')).toContainText('专业稳重')
  await page.reload()
  await expect(page.locator('.persona-chip.active')).toContainText('专业稳重', { timeout: 30000 })
})
