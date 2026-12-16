import type { Locator } from '@playwright/test'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'

// Simulate the simultaneous formats of an Office copy without overwriting the system clipboard.
async function pasteOffice(input: Locator, formats: Record<string, string>) {
  await input.evaluate((el, formats) => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const data = new DataTransfer()
    for (const [type, text] of Object.entries(formats)) data.setData(type, text)
    data.items.add(new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], 'image.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, formats)
}

test('Excel 图文一起粘贴到首页，保留空列，文本可以撤销，图片仍然保留', async ({ dawn }) => {
  const { page } = dawn
  const input = page.locator('.composer-box textarea')
  await input.fill('前选区后')
  await input.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(1, 3))
  await pasteOffice(input, { 'text/plain': '甲\t\t乙\r\n1\t\t2', 'text/html': '<p>不要重复</p>' })
  await expect(input).toHaveValue('前甲\t\t乙\n1\t\t2后')
  await expect(page.locator('.composer-box .attached-thumb')).toHaveCount(1)
  await input.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  await expect(input).toHaveValue('前选区后')
  await expect(page.locator('.composer-box .attached-thumb')).toHaveCount(1)
})

test('已有对话粘贴 Word 图文后发送，正文和单张图都进入消息', async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const input = page.locator('main.main .composer-box textarea')
  await input.fill('请整理：')
  await pasteOffice(input, { 'text/plain': '标题\n文字说明', 'text/html': '<p>标题</p><p>文字说明</p>' })
  await expect(input).toHaveValue('请整理：标题\n文字说明')
  await expect(page.locator('.composer-box .attached-thumb')).toHaveCount(1)
  await input.press('Enter')
  await expect(page.locator('.turn.user')).toContainText('请整理：标题 文字说明')
  await expect(page.locator('.turn.user .turn-image')).toHaveCount(1)
  await expect(page.locator('.turns').getByText(/我收到了 1 张图/)).toBeVisible()
  await expect(input).toHaveValue('')
  await expect(page.locator('.composer-box .attached-thumb')).toHaveCount(0)
})

test('侧边对话从 PPT 的 HTML 提取段落，不串入主对话', async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const main = page.locator('main.main .composer-box textarea')
  await main.fill('原有草稿')
  await 进坞(page, '对话')
  const side = page.locator('.right-dock')
  await side.getByRole('button', { name: '另开一段', exact: true }).click()
  const input = side.locator('.composer-box textarea')
  await input.focus()
  await pasteOffice(input, { 'text/html': '<p>标题</p><p><b>第一行</b><br>第二行</p>' })
  await expect(input).toHaveValue('标题\n第一行\n第二行')
  await expect(side.locator('.attached-thumb')).toHaveCount(1)
  await expect(main).toHaveValue('原有草稿')
  await expect(page.locator('main.main .attached-thumb')).toHaveCount(0)
})

test('页面级图文粘贴替换失焦选区，重新聚焦后可以撤销和重做', async ({ dawn }) => {
  const { page } = dawn
  const input = page.locator('.composer-box textarea').first()
  await input.fill('前原文后')
  await input.evaluate((el: HTMLTextAreaElement) => { el.setSelectionRange(1, 3); el.blur() })
  await pasteOffice(page.locator('body'), { 'text/plain': '新正文' })
  await expect(input).toHaveValue('前新正文后')
  await input.focus()
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
  await input.press(modifier + '+z')
  await expect(input).toHaveValue('前原文后', { timeout: 2000 })
  await input.press(modifier + '+Shift+z')
  await expect(input).toHaveValue('前新正文后')
  await expect(page.locator('.composer-box .attached-thumb')).toHaveCount(1)
})

test('图片尚未读完就发送，图片和正文仍在同一条消息中', async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const input = page.locator('main.main .composer-box textarea')
  await input.focus()
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob) {
      if (blob.type !== 'image/png') return read.call(this, blob)
      FileReader.prototype.readAsDataURL = read
      window.addEventListener('resume-image-read', () => read.call(this, blob), { once: true })
    }
  })
  await pasteOffice(input, { 'text/plain': '请核对图中结果' })
  await input.press('Enter')
  await page.evaluate(() => window.dispatchEvent(new Event('resume-image-read')))
  await expect(page.locator('.turn.user')).toContainText('请核对图中结果')
  await expect(page.locator('.turn.user .turn-image')).toHaveCount(1, { timeout: 3000 })
  await expect(page.locator('.turns').getByText(/我收到了 1 张图/)).toBeVisible()
  await expect(page.locator('.composer-box .attached-thumb')).toHaveCount(0)
})
