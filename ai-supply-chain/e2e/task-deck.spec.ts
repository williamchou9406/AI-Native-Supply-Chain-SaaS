import { test, expect } from '@playwright/test'

test.setTimeout(90000)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
})

test('登录后主动汇报以任务卡清单呈现，并带优先级与建议值', async ({ page }) => {
  const deck = page.locator('.task-deck').first()
  await expect(deck).toBeVisible({ timeout: 30000 })
  await expect(deck).toContainText('今日工作清单')
  await expect(deck.locator('.task-card').first()).toBeVisible()
  await expect(deck.locator('.task-priority').first()).toHaveText(/特急|紧急|关注|常规/)
  await expect(deck.locator('.task-suggestion').first()).toBeVisible()
  await expect(deck).toContainText('共')
})

test('点击任务卡后先出方案，人工授权后才标记完成且只提交一次', async ({ page }) => {
  const card = page.locator('.task-card[data-kind="issue"], .task-card[data-kind="task"]').first()
  await expect(card).toBeVisible({ timeout: 30000 })
  await expect(card).toHaveClass(/status-pending/)
  const title = await card.locator('.task-title').innerText()
  await card.click()
  await expect(page.locator('.agent-msg.me', { hasText: `执行任务卡：${title}` })).toBeVisible()
  await expect(page.locator('.agent-msg.ai .plan-block').last()).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.confirm-block').last()).toBeVisible({ timeout: 30000 })
  await expect(card).toHaveClass(/status-awaiting_confirm/)

  let confirmCalls = 0
  page.on('request', (req) => {
    if (req.url().includes('/api/agent/confirm') && req.method() === 'POST') confirmCalls += 1
  })
  await page.locator('.confirm-block button').last().click()
  await expect(page.locator('.confirm-block').last()).toContainText('执行前最终确认', { timeout: 30000 })
  await page.locator('.confirm-block button').last().click()
  await expect(card).toHaveClass(/status-done/, { timeout: 30000 })
  expect(confirmCalls).toBe(2)
})
