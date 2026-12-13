import { test, expect, 在项目里开会话, type DawnFixture } from './fixtures.js'
import type { Page } from '@playwright/test'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function send(page: Page, text: string) {
  await page.locator('.conversation .composer textarea').fill(text)
  await button(page, '发送').click()
}
async function prepare({ page }: DawnFixture, language: 'python' | 'R') {
  await 在项目里开会话(page)
  const path = language === 'R' ? process.env.DAWN_E2E_R : process.env.DAWN_E2E_PYTHON
  expect(
    (await page.evaluate((req) => window.dawn!.invoke('setInterpreter', req), { language, path: path! })).ok,
  ).toBe(true)
  await send(page, '用' + language + '输出 42')
}
for (const language of ['python', 'R'] as const)
  test.describe(language, () => {
    test.use({ dawnOptions: { reply: '```' + language + '\nprint(42)\n```', realKernels: true } })
    test('chat block executes and links its own result without IDE', async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language)
      await button(page, '运行此代码块').click({ timeout: 8000 })
      await expect(page.locator('.conversation .kout-text').last()).toContainText('42', { timeout: 15000 })
      await expect(button(page, '重跑此代码块')).toBeVisible()
      await button(page, '查看第 1 次执行').click()
      await expect(page.locator('.code-editor-panel')).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('block.png') })
    })
    test('repair after closing IDE and rerun in chat', async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language)
      await button(page, '在旁边编辑').click()
      await page.locator('.code-editor-panel .cm-content').fill('print(missing_name)')
      await button(page, '运行脚本').click()
      await expect(button(page, 'AI 修复')).toBeVisible()
      await button(page, '收起代码编辑区').click()
      await expect(page.locator('.code-editor-panel')).toHaveCount(0)
      await button(page, 'AI 修复').click({ timeout: 6000 })
      await button(page, '运行修复后的代码').click({ timeout: 7000 })
      await expect(page.locator('.conversation .kout-text').last()).toContainText('42')
      await expect(page.locator('.code-editor-panel')).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('repaired.png') })
    })
    test('direct edits survive closed IDE', async ({ dawn }) => {
      const { page } = dawn
      await prepare(dawn, language)
      await button(page, '在旁边编辑').click()
      const editor = page.locator('.code-editor-panel .cm-content')
      await editor.fill('print(41)')
      await button(page, '收起代码编辑区').click()
      await send(page, '直接修改输出为42')
      await expect(button(page, '回到原脚本')).toBeVisible({ timeout: 7000 })
      await expect(editor).toHaveCount(0)
      await button(page, '回到原脚本').click()
      await expect(editor).toContainText('print(42)')
    })
  })
for (const language of ['python', 'R'] as const)
  test.describe('agent ' + language, () => {
    test.use({
      dawnOptions: {
        reply: '```' + language + '\nprint(42)\n```',
        realKernels: true,
        toolCall: { toolName: 'run_code', args: { language, code: 'print(missing_name)' }, say: '计算结果' },
      },
    })
    test('agent error can retry once without manual code', async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language)
      await expect(page.locator('.conversation .kout-ename').last()).toContainText('missing_name', {
        timeout: 15000,
      })
      await expect(button(page, 'AI 修复')).toBeVisible({ timeout: 5000 })
      await page.screenshot({ path: info.outputPath('failure.png') })
      await button(page, '修复并重跑一次').click()
      await expect(page.locator('.conversation .kout-text').last()).toContainText('42', { timeout: 10000 })
      await expect(button(page, '修复并重跑一次')).toHaveCount(0)
      await expect(page.locator('.code-editor-panel')).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('success.png') })
    })
  })
