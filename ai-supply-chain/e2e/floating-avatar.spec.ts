import { test, expect, type Page } from '@playwright/test'

test.setTimeout(60000)

async function dragAvatar(page: Page, dx: number, dy: number) {
  const button = page.getByTestId('floating-agent-button')
  const box = await button.boundingBox()
  expect(box).not.toBeNull()
  if (!box) return
  const startX = box.x + box.width / 2
  const startY = box.y + box.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + dx, startY + dy, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(80)
}

async function expectVisibleAvatar(page: Page) {
  const avatar = page.getByTestId('floating-agent')
  await expect(avatar).toBeVisible()
  const box = await avatar.boundingBox()
  const viewport = page.viewportSize()
  expect(box).not.toBeNull()
  expect(viewport).not.toBeNull()
  if (!box || !viewport) throw new Error('数字人或视口不可见，无法进行边界断言')
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1)
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1)
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('floating_avatar_test_init')) {
      localStorage.setItem('supply_agent_configured', '1')
      localStorage.removeItem('supply_agent_float_pos')
      sessionStorage.setItem('floating_avatar_test_init', '1')
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await expect(page.getByTestId('floating-agent')).toBeVisible()
})

test('悬浮数字人多次拖拽后仍可见且始终在视口内', async ({ page }) => {
  const drags: [number, number][] = [[-340, -240], [280, 180], [-500, 260], [600, -320], [-260, -260]]
  for (const [dx, dy] of drags) {
    await dragAvatar(page, dx, dy)
    await expectVisibleAvatar(page)
  }
})

test('悬浮数字人位置刷新后保持且不越界', async ({ page }) => {
  await dragAvatar(page, -320, -180)
  await expectVisibleAvatar(page)
  const before = await page.getByTestId('floating-agent').boundingBox()
  await page.reload()
  await expect(page.getByTestId('floating-agent')).toBeVisible({ timeout: 30000 })
  await expectVisibleAvatar(page)
  const after = await page.getByTestId('floating-agent').boundingBox()
  expect(Math.abs((before?.x ?? 0) - (after?.x ?? 0))).toBeLessThan(4)
  expect(Math.abs((before?.y ?? 0) - (after?.y ?? 0))).toBeLessThan(4)
})

test('拖拽过程中数字人尺寸保持不变', async ({ page }) => {
  const button = page.getByTestId('floating-agent-button')
  const before = await button.boundingBox()
  expect(before).not.toBeNull()
  if (!before) return

  const startX = before.x + before.width / 2
  const startY = before.y + before.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX - 120, startY - 90, { steps: 8 })
  const during = await button.boundingBox()
  await page.mouse.up()

  expect(during).not.toBeNull()
  if (!during) return
  expect(Math.abs(during.width - before.width)).toBeLessThan(1)
  expect(Math.abs(during.height - before.height)).toBeLessThan(1)
})

test('拖拽不会误触发 Agent，单击仍可唤起抽屉', async ({ page }) => {
  await dragAvatar(page, -180, -120)
  await expect(page.locator('.agent-drawer')).toHaveCount(0)
  await page.getByTestId('floating-agent-button').click()
  await expect(page.locator('.agent-drawer')).toBeVisible()
})
