import { test, expect, type Page } from '@playwright/test'

test.setTimeout(240000)
test.describe.configure({ mode: 'serial' })

async function login(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /系统管理员 admin/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await expect(page.locator('.topbar')).toBeVisible()
}

async function goto(page: Page, label: string) {
  await page.getByRole('button', { name: label, exact: true }).first().click()
}

test('系统设置：新五层结构、系统分类、清理旧文案与 OA 重复项、无人工导入导出', async ({ page }) => {
  await login(page)
  await goto(page, '系统设置')
  await expect(page.getByText('按你的方式')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.settings-layer')).toHaveCount(5)
  await expect(page.locator('.agent-settings-meta')).toContainText('预设：')
  await expect(page.locator('.persona-impact-grid, .agent-asset-grid')).toHaveCount(0)
  for (const heading of ['数字人助理', '品牌与专属门户', '第三方系统对接', '数据底座 · 对接验收', '页面展示']) {
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
  }
  const bodyText = await page.locator('.settings-stack').innerText()
  expect(bodyText).not.toContain('当前处于开发阶段，不接真实第三方系统')
  expect(bodyText).not.toContain('当前业务数据通过电子表格导入导出')
  expect(bodyText).not.toContain('开发阶段：电子表格导入导出')
  expect(bodyText).not.toContain('人工表单或电子表格导入')
  expect(bodyText).not.toContain('飞书')
  expect(bodyText).not.toContain('办公系统授权')
  expect(bodyText).not.toContain('业务经营系统与场地设备分类接入')
  expect(bodyText).not.toContain('首批全量数据由系统自动生成；沙箱连接器与全量复核作为对接验收工具')
  expect(bodyText).not.toContain('模拟电脑系统设置的参数方式')
  expect(bodyText).not.toContain('无需从外部通过电子表格等方式导入')
  expect(bodyText).not.toContain('不再提供人工表单录入、电子表格导入或标准数据导出')
  await expect(page.getByText('业务经营系统', { exact: true })).toBeVisible()
  await expect(page.getByText('场地与设备', { exact: true })).toBeVisible()
  for (const name of ['收银系统', '仓储管理系统', '运输管理系统', '企业资源系统', '智能视觉识别', '温控传感器', '智能盒子']) {
    await expect(page.locator('.integration-system-card', { hasText: name }).first()).toBeVisible()
  }
  await expect(page.locator('.integration-system-card', { hasText: '电子价签' })).toHaveCount(0)
  // 数据底座中不再有人工表单录入 / 电子表格上传 / 标准导出控件
  const foundation = page.locator('#settings-data')
  await expect(foundation.getByText('首批全量数据', { exact: true })).toBeVisible()
  await expect(foundation.getByText('已自动生成').first()).toBeVisible()
  expect(await foundation.locator('input[type="file"]').count()).toBe(0)
  expect(await foundation.getByRole('button', { name: /导入|导出|上传|模板/ }).count()).toBe(0)
  await expect(page.locator('.first-batch-stat[data-stat="snapshots"] b')).not.toHaveText('—')
  await expect(page.locator('#settings-integrations')).toBeVisible()
  // 页面展示标题栏已移除红黄绿圆点图标
  await expect(page.locator('.mac-dots')).toHaveCount(0)
  await expect(page.locator('#settings-display .mac-settings-titlebar b')).toHaveText('页面展示')
})

test('品牌与专属门户：保存品牌、真实预览登录页、专属入口链接识别企业门户跳转', async ({ page, browser }) => {
  await login(page)
  await goto(page, '系统设置')
  const panel = page.locator('.brand-portal-panel')
  await expect(panel).toBeVisible({ timeout: 30000 })
  await panel.getByLabel('品牌名称').fill('星河供应链')
  await panel.getByLabel('模块名称').fill('品牌门户')
  await panel.getByLabel('Logo 文字徽标').fill('星')
  await panel.getByLabel('品牌标语').fill('让供应链更简单')
  const styleGroup = panel.getByRole('radiogroup', { name: '页面风格' })
  const paletteGroup = panel.getByRole('radiogroup', { name: '页面调色板' })
  await expect(styleGroup.locator('.brand-style-option')).toHaveCount(8)
  await expect(paletteGroup.locator('.brand-palette-option')).toHaveCount(10)
  await expect(styleGroup.getByRole('radio', { name: /活力渐变/ })).toBeVisible()
  await expect(styleGroup.getByRole('radio', { name: /玻璃拟态/ })).toBeVisible()
  await styleGroup.getByRole('radio', { name: /自定义/ }).click()
  await expect(panel.getByLabel('自定义渐变角度')).toBeVisible()
  await panel.getByRole('radio', { name: '明亮' }).click()
  await paletteGroup.getByRole('radio', { name: /自定义/ }).click()
  await expect(panel.getByLabel('自定义主色色值')).toBeVisible()
  const customColor = panel.getByLabel('自定义主色色值')
  const brandColorInput = panel.getByLabel('品牌主色', { exact: true })
  const beforeCustom = await brandColorInput.inputValue()
  await customColor.fill('')
  await customColor.pressSequentially('#0F766E', { delay: 20 })
  await expect(customColor).toHaveValue('#0F766E')
  expect(await brandColorInput.inputValue()).not.toBe(beforeCustom)
  expect((await brandColorInput.inputValue()).toLowerCase()).toBe('#0f766e')
  // 非法色值失焦回退为最近一次合法色值
  await customColor.fill('#12')
  await customColor.blur()
  await expect(customColor).toHaveValue('#0F766E')
  expect((await brandColorInput.inputValue()).toLowerCase()).toBe('#0f766e')
  await styleGroup.getByRole('radio', { name: /极简清爽/ }).click()
  await paletteGroup.getByRole('radio', { name: /海洋蓝/ }).click()
  expect(await panel.getByLabel('品牌主色', { exact: true }).inputValue()).toBe('#2563EB')
  await panel.getByLabel('专属域名').fill('https://supply.xinghe.example')
  const link = await panel.getByLabel('专属入口链接').inputValue()
  expect(link).toBe('https://supply.xinghe.example/?portal=default&from=oss')
  await expect(panel.getByText('包含')).toHaveCount(0)
  await expect(panel.getByLabel('专属路径')).toHaveCount(0)
  await expect(panel.getByLabel('允许来源域名')).toHaveCount(0)
  await panel.getByRole('button', { name: '保存品牌与门户设置', exact: true }).click()
  await expect(panel.getByText('品牌与专属门户设置已保存')).toBeVisible()
  await expect(page.getByRole('heading', { name: '品牌门户', exact: true })).toBeVisible()

  // 新会话打开专属入口：登录页展示企业品牌并识别来自企业门户 / OSS 跳转
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const fresh = await context.newPage()
  await fresh.goto('/?portal=default&from=oss')
  await expect(fresh.locator('.login-page')).toHaveClass(/style-minimal/)
  await expect(fresh.locator('.login-brand-name')).toHaveText('星河供应链')
  await expect(fresh.locator('.login-portal-entry')).toContainText('由企业门户')
  await expect(fresh.locator('.login-copyright')).toContainText('星河供应链')
  await expect(fresh.locator('.login-card .logo')).toContainText('星')
  await expect(fresh.locator('.login-left .tag')).toContainText('星河供应链')
  const accent = await fresh.locator('.login-page').evaluate((el) => getComputedStyle(el).getPropertyValue('--brand-accent').trim())
  expect(accent.toLowerCase()).toBe('#2563eb')
  await context.close()

  // 恢复默认品牌，避免影响其他用例
  await page.evaluate(async () => {
    const token = window.localStorage.getItem('supply_token')
    await fetch('http://localhost:3101/api/portal/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        brandName: '原生智能供应链', moduleTitle: '品牌与专属门户', logoMark: '', logoImage: '',
        brandColor: '#6A5BD8', brandPalette: 'classic', tagline: '供应链的事，智能先想到，你来决定。', loginStyle: 'classic',
        portalDomain: '', portalSlug: 'default', ossEntryUrl: '', allowedOrigins: [],
      }),
    })
  })
})

test('可视化低代码对接：AI 自动对齐、鼠标打断暂停、不继续手动调整、再次 AI 基于最新映射重算并保存', async ({ page }) => {
  await login(page)
  await goto(page, '系统设置')
  await expect(page.locator('#settings-integrations')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: '新增对接系统', exact: true }).click()
  const modal = page.locator('.wizard-modal')
  await expect(modal).toBeVisible()
  await modal.getByLabel('对接系统名称').fill('E2E 企业资源对接')
  await modal.getByLabel('系统类别').selectOption('erp')
  await modal.getByRole('button', { name: '填入示例文档' }).click()
  await modal.getByRole('button', { name: 'AI 识别接口字段' }).click()
  await expect(modal.locator('.wizard-doc-result')).toContainText('内部商品编码')
  await expect(modal.locator('.wizard-doc-result')).toContainText('商品名称')
  await expect(modal.locator('.wizard-doc-result')).toContainText('保质期天')
  await modal.getByRole('button', { name: '创建对接并进入字段对接' }).click()
  await expect(modal.locator('.mapping-canvas')).toBeVisible({ timeout: 15000 })
  await expect(modal.locator('.mapping-left-item')).not.toHaveCount(0)
  await expect(modal.locator('.mapping-right-item')).not.toHaveCount(0)
  // 恢复值字典映射与内外编号绑定管理入口
  await expect(modal.locator('.mapping-extra-block')).toHaveCount(2)
  await expect(modal.locator('.mapping-extra-block[aria-label="值字典映射"]')).toBeVisible()
  const bindingBlock = modal.locator('.mapping-extra-block[aria-label="内外编号绑定"]')
  await bindingBlock.locator('summary').click()
  await bindingBlock.getByLabel('绑定对象类型').selectOption('location')
  await bindingBlock.getByLabel('外部编号').fill('E2E-BIND-001')
  await bindingBlock.getByLabel('内部编号').fill('SEED-1')
  await bindingBlock.getByRole('button', { name: '新增绑定' }).click()
  await expect(modal.locator('.mapping-notice')).toContainText('已新增内外编号绑定')
  await expect(bindingBlock.locator('.mapping-extra-row').filter({ hasText: 'E2E-BIND-001' })).toBeVisible()
  await bindingBlock.locator('.mapping-extra-row').filter({ hasText: 'E2E-BIND-001' }).getByRole('button', { name: '删除' }).click()
  await expect(modal.locator('.mapping-notice')).toContainText('已删除内外编号绑定')
  await expect(bindingBlock.locator('.mapping-extra-row').filter({ hasText: 'E2E-BIND-001' })).toHaveCount(0)
  const item = modal.locator('.mapping-left-item[data-field="name"]')
  await item.click()
  await modal.locator('.mapping-right-item[data-raw="name"]').click()
  await expect(modal.locator('.mapping-left-item[data-field="name"]')).toHaveClass(/connected/)
  await expect(modal.locator('.mapping-line')).toHaveCount(1)

  // 点击 AI 助手后立即移动鼠标打断，Agent 暂停并询问是否继续
  await modal.getByRole('button', { name: /AI 助手协助对接/ }).click()
  const workspace = modal.locator('.mapping-workspace')
  const box = await workspace.boundingBox()
  expect(box).toBeTruthy()
  if (box) {
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4)
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5, { steps: 4 })
  }
  await expect(modal.locator('.mapping-ai-prompt')).toBeVisible({ timeout: 5000 })
  await expect(modal.locator('.mapping-canvas')).toHaveAttribute('data-phase', 'awaiting_user')
  await expect(modal.locator('.mapping-ai-prompt')).toContainText('是否基于你最新的调整继续自动对齐')

  // 回复「不继续」：停止自动对齐，保留已对齐/手动结果，可继续手动连线
  const appliedBeforeStop = await modal.locator('.mapping-left-item.connected').count()
  await modal.getByRole('button', { name: '不继续，手动对接' }).click()
  await expect(modal.locator('.mapping-ai-prompt')).toHaveCount(0)
  await expect(modal.locator('.mapping-canvas')).toHaveAttribute('data-phase', 'idle')
  await expect(modal.locator('.mapping-agent-bar')).toContainText('已停止自动对齐')
  expect(await modal.locator('.mapping-left-item.connected').count()).toBe(appliedBeforeStop)
  await modal.locator('.mapping-left-item[data-field="brand"]').click()
  await modal.locator('.mapping-right-item[data-raw="brand"]').click()
  await expect(modal.locator('.mapping-left-item[data-field="brand"]')).toHaveClass(/connected/)

  // 再次点击 AI：基于最新映射重新识别，打断后回复「继续自动对齐」直到完成
  await modal.getByRole('button', { name: /AI 助手协助对接/ }).click()
  await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.45)
  await page.mouse.move(box!.x + box!.width * 0.55, box!.y + box!.height * 0.5, { steps: 3 })
  await expect(modal.locator('.mapping-ai-prompt')).toBeVisible({ timeout: 5000 })
  await modal.getByRole('button', { name: '继续自动对齐' }).click()
  await expect(modal.locator('.mapping-canvas')).toHaveAttribute('data-phase', /planning|idle/)
  await expect(modal.locator('.mapping-canvas')).toHaveAttribute('data-phase', 'idle', { timeout: 30000 })
  await expect(modal.locator('.mapping-left-item[data-field="name"]')).toHaveClass(/connected/)
  await expect(modal.locator('.mapping-left-item[data-field="brand"]')).toContainText('品牌')
  const connectedAfter = await modal.locator('.mapping-left-item.connected').count()
  expect(connectedAfter).toBeGreaterThan(2)

  await modal.getByRole('button', { name: '保存对接方案' }).click()
  await expect(modal.locator('.mapping-notice')).toContainText('对接方案已保存')
  await modal.getByRole('button', { name: '关闭对接向导' }).click()
  await expect(modal).toHaveCount(0)

  // 重新打开同一系统的字段对接，保存后的映射仍然存在
  const erpCard = page.locator('.integration-system-card').filter({ hasText: '企业资源系统' })
  await expect(erpCard).toContainText('E2E 企业资源对接')
  await erpCard.getByRole('button', { name: '字段对接' }).click()
  await expect(page.locator('.wizard-modal .mapping-canvas')).toBeVisible()
  await expect(page.locator('.wizard-modal .mapping-left-item[data-field="name"]')).toHaveClass(/connected/)
  await expect(page.locator('.wizard-modal .mapping-left-item[data-field="brand"]')).toHaveClass(/connected/)
  await page.locator('.wizard-modal').getByRole('button', { name: '关闭对接向导' }).click()
  await expect(page.locator('.wizard-modal')).toHaveCount(0)
})

test('对接验收：失败错误与修复指导、Agent 自动验收、全量复核人工确认队列', async ({ page }) => {
  await login(page)
  await goto(page, '系统设置')
  const panel = page.locator('.verification-panel')
  await expect(panel).toBeVisible({ timeout: 30000 })

  // 预置收银连接器缺少沙箱样本：验收失败并给出指导
  await panel.getByRole('tab', { name: /收银系统（沙箱）/ }).click()
  await expect(panel.locator('.verify-banner')).toContainText('对接验收未通过', { timeout: 15000 })
  await expect(panel.locator('.verify-issue.error').filter({ hasText: '缺少沙箱样本数据' })).toBeVisible()
  await expect(panel.locator('.verify-issue.error').filter({ hasText: '缺少沙箱样本数据' })).toContainText('修复指导')
  await expect(panel.getByRole('button', { name: '由 Agent 自动补齐样本' })).toBeVisible()

  // Agent 自动补齐样本并验收通过
  await panel.getByRole('button', { name: 'Agent 自动验收', exact: true }).click()
  await expect(panel.locator('.verify-agent-log')).toBeVisible({ timeout: 15000 })
  await expect(panel.locator('.verify-agent-log')).toContainText('沙箱样本')
  await expect(panel.locator('.verify-banner')).toContainText('对接验收通过', { timeout: 15000 })

  // 查看原始记录：页面滚动定位到原始记录区
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await panel.getByRole('button', { name: '查看原始记录' }).click()
  await expect(page.locator('#settings-raw-records')).toBeVisible({ timeout: 10000 })
  await page.waitForTimeout(700)
  const rawTop = await page.locator('#settings-raw-records').evaluate((el) => el.getBoundingClientRect().top)
  expect(rawTop).toBeGreaterThanOrEqual(40)
  expect(rawTop).toBeLessThan(700)

  // 预置运输连接器缺少必填映射：失败指导可打开字段对接窗口
  await panel.getByRole('tab', { name: /运输管理系统（沙箱）/ }).click()
  await expect(panel.locator('.verify-banner')).toContainText('对接验收未通过', { timeout: 15000 })
  await expect(panel.locator('.verify-issue.error').filter({ hasText: '必填字段「预计到货日」尚未对接' })).toBeVisible()
  await panel.getByRole('button', { name: '打开字段对接' }).first().click()
  const modal = page.locator('.wizard-modal')
  await expect(modal).toBeVisible()
  await expect(modal.locator('.mapping-canvas')).toBeVisible()
  // 等待连接器列表刷新后，向导不应被重置回文档步骤
  await page.waitForTimeout(800)
  await expect(modal.locator('.mapping-canvas')).toBeVisible()
  await modal.getByRole('button', { name: '下一步：沙箱验收' }).click()
  await expect(modal.locator('.wizard-verify-step')).toBeVisible({ timeout: 15000 })
  await expect(modal).toBeVisible()
  await modal.getByRole('button', { name: '关闭对接向导' }).click()
  await expect(modal).toHaveCount(0)

  // 收货差异待复核区域与复核操作入口
  const exceptionCard = page.locator('#settings-receipt-exceptions')
  await expect(exceptionCard).toBeVisible()
  await expect(exceptionCard).toContainText('收货差异待复核')
  await expect(exceptionCard.getByRole('button', { name: '确认复核' }).first()).toBeVisible()

  // 全量复核差异保留人工确认/驳回队列，Agent 不会替用户处理业务差异
  await expect(page.locator('#settings-recheck')).toBeVisible()
  await expect(page.locator('#settings-recheck')).toContainText('待确认差异')
  const recheckJump = panel.getByRole('button', { name: '查看待确认差异' }).first()
  if (await recheckJump.count()) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await recheckJump.click()
    await page.waitForTimeout(800)
    const recheckTop = await page.locator('#settings-recheck').evaluate((el) => el.getBoundingClientRect().top)
    expect(recheckTop).toBeGreaterThanOrEqual(60)
    expect(recheckTop).toBeLessThan(500)
  }
})

test('首批全量数据：展示自动生成概况与管理员重新生成的确认校验', async ({ page }) => {
  await login(page)
  await goto(page, '系统设置')
  const card = page.locator('#settings-first-batch')
  await expect(card).toBeVisible({ timeout: 30000 })
  await expect(card).toContainText('仅限演示使用，正式环境请使用第三方对接方式。')
  await expect(card).toContainText('已自动生成')
  await expect(card).toContainText('系统自动生成')
  await expect(card.locator('.first-batch-stat[data-stat="locations"] b')).not.toHaveText('—')
  await expect(card.locator('.first-batch-stat[data-stat="snapshots"] b')).not.toHaveText('—')
  await card.getByRole('button', { name: '重新生成初始数据' }).click()
  await expect(card.getByRole('dialog', { name: '确认重新生成初始数据' })).toBeVisible()
  await card.getByRole('button', { name: '确认重新生成' }).click()
  await expect(card.getByText('请输入「重新生成」确认后再执行')).toBeVisible()
  await card.getByRole('button', { name: '取消' }).click()
  await expect(card.getByRole('dialog')).toHaveCount(0)
})

test('页面展示：Mac 风格参数选项切换并持久化', async ({ page }) => {
  await login(page)
  await goto(page, '系统设置')
  const mac = page.locator('.mac-settings')
  await expect(mac).toBeVisible({ timeout: 30000 })
  await expect(mac.locator('.mac-dots')).toHaveCount(0)
  await mac.getByRole('radio', { name: /深色/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await mac.getByRole('button', { name: '强调色', exact: true }).click()
  await mac.getByRole('radio', { name: /高对比/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'contrast')
  await mac.getByRole('button', { name: '文字与密度', exact: true }).click()
  await mac.getByRole('radio', { name: /紧凑/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  await mac.getByRole('button', { name: '动态效果', exact: true }).click()
  await mac.getByRole('radio', { name: /减弱/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  await page.reload()
  await expect(page.locator('.mac-settings')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'contrast')
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
})

test('普通用户查看系统设置：第三方对接待对接目录只读，不请求管理员连接器接口', async ({ page }) => {
  const connectorRequests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/connectors')) connectorRequests.push(`${request.method()} ${path}`)
  })
  await page.goto('/')
  await page.getByRole('button', { name: /普通用户/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await expect(page.locator('.topbar')).toBeVisible()
  await goto(page, '系统设置')
  await expect(page.locator('#settings-integrations')).toBeVisible({ timeout: 30000 })
  const integrations = page.locator('#settings-integrations')
  await expect(integrations).toContainText('只读 · 管理员可配置')
  await expect(integrations).toContainText('当前角色仅可查看系统对接目录')
  await expect(integrations.getByRole('button', { name: '新增对接系统' })).toHaveCount(0)
  await expect(page.locator('.integration-system-card').first()).toContainText('需管理员配置')
  expect(connectorRequests.filter((entry) => !entry.includes('/api/connectors/meta'))).toEqual([])
})

test('移动端 375：新系统设置与对接向导无横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await login(page)
  await page.locator('.nav-toggle').click()
  await page.getByRole('button', { name: '系统设置', exact: true }).click()
  await expect(page.locator('.mac-settings')).toBeVisible({ timeout: 30000 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(2)
  await page.locator('.integration-system-card').first().scrollIntoViewIfNeeded()
  const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow2).toBeLessThanOrEqual(2)
})
