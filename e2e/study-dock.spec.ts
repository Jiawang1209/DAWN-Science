import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { join } from 'node:path'
import { writeFileSync, readFileSync } from 'node:fs'

test('paper tabs and scoped questions coexist with the chat draft and the IDE buffer', async ({ dawn }) => {
  const { page, workspace, app } = dawn
  for (const name of ['Forest', 'Grassland']) {
    const pdf = await PDFDocument.create()
    const font = await pdf.embedFont(StandardFonts.Helvetica)
    for (const words of ['Study design', 'Repeated samples of soil carbon.']) {
      pdf.addPage([420, 520]).drawText(name + ' ' + words, { x: 28, y: 382, font, size: 14 })
    }
    writeFileSync(join(workspace, name + '.pdf'), await pdf.save())
  }
  const file = join(workspace, 'plot.py')
  writeFileSync(file, 'print(1)')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await 在项目里开会话(page)
  const composer = page.locator('main.main textarea.composer-field')
  await composer.fill('Keep analysis draft')
  await 进坞(page, '文件')
  await page.getByRole('button', { name: /^plot\.py/ }).click()
  await button('编辑脚本').click()
  const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  await editor.fill('print("private buffer")')
  await button('收起代码编辑区').click()
  await 进坞(page, '文件')
  expect(app.windows()).toHaveLength(1)
  for (const paper of ['Forest', 'Grassland'])
    await page
      .locator('.tree-row[data-file-kind=pdf]')
      .filter({ hasText: paper + '.pdf' })
      .click({ modifiers: ['ControlOrMeta'] })
  await button('在文献坞精读').click()
  const dock = page.locator('.dock-reading')
  const tab = (name: string) => dock.getByRole('tab', { name, exact: true })
  await expect(dock.getByRole('tab')).toHaveCount(2)
  const tools = dock.getByRole('button', { name: '更多阅读工具' })
  await tools.hover()
  const hint = page.locator('.topbar-tooltip[data-scope="dock-reading"]')
  await expect(hint).toHaveText('更多阅读工具')
  await page.mouse.move(0, 0)
  await expect(hint).toHaveCount(0)
  await tools.focus()
  await expect(hint).toHaveText('更多阅读工具')
  await page.keyboard.press('Escape')
  await expect(hint).toHaveCount(0)
  const pg = dock.getByRole('spinbutton', { name: 'PDF 页码' })
  await pg.fill('2')
  await pg.press('Enter')
  const text = dock
    .locator('.pdf-page[data-page="2"] .pdf-text-layer span')
    .filter({ hasText: 'Repeated samples' })
    .first()
  const select = async () => {
    await text.scrollIntoViewIfNeeded()
    await text.evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    })
  }
  await select()
  await button('摘录').click()
  await expect(button('摘录与笔记 1')).toBeVisible()
  await select()
  await button('引用到会话').click()
  await expect(composer).toHaveValue('Keep analysis draft')
  await tab('Grassland.pdf').click()
  await expect(pg).toHaveValue('1')
  await button('查看引用来源 1').click()
  await expect(tab('Forest.pdf')).toHaveAttribute('aria-selected', 'true')
  await expect(pg).toHaveValue('2')
  await expect(dock.locator('.pdf-evidence-match').first()).toBeInViewport()
  await button('移除引用 1').click()
  await select()
  await button('用项目数据分析').click()
  await dock.getByRole('button', { name: '参考文献改代码' }).click()
  const comparison = page.getByRole('dialog', { name: '对照当前脚本' })
  await expect(comparison).toContainText('plot.py')
  await expect(comparison.getByRole('button', { name: '参考文献改代码' })).toHaveAttribute('aria-pressed', 'true')
  await button('关闭脚本对照').click()
  await expect(composer).toHaveValue('Keep analysis draft')
  await expect(editor).toContainText('private buffer')
  expect(dawn.requests).toHaveLength(0)
  await button('回文献原页').click()
  await expect(pg).toHaveValue('2')
  await expect(dock.locator('.pdf-evidence-match').first()).toBeInViewport()
  await select()
  await button('在 IDE 旁看').click()
  await expect(editor).toContainText('private buffer')
  await expect(page.locator('.lit-sidecar')).toContainText('soil carbon')
  // A pin retains the selected excerpt, never the temporary library renderer.
  await expect.poll(() => app.windows().length, { timeout: 8000 }).toBe(1)
  const csv = join(workspace, 'sample.csv')
  writeFileSync(csv, 'site,bulk_g_cm3\nA,1.1\nB,1.3\n')
  await app.evaluate(({ dialog }, chosen) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { filePaths: [chosen], canceled: false }
    }
  }, csv)
  await button('对照当前脚本').click()
  const modal = page.getByRole('dialog', { name: '对照当前脚本' })
  await modal.getByRole('button', { name: '参考文献改代码', exact: true }).click()
  await modal.getByRole('button', { name: '选择项目数据', exact: true }).click()
  await expect(modal).toContainText('sample.csv · 2 × 2')
  await button('关闭脚本对照').click()
  expect(app.windows()).toHaveLength(1)
  await expect(editor).toContainText('private buffer')
  await button('回文献原页').click()
  await expect(pg).toHaveValue('2')
  await expect(button('摘录与笔记 1')).toBeVisible()
  await expect(dock.locator('.pdf-evidence-match').first()).toBeInViewport()
  await button('文献提问').click()
  await button('跨篇比较').click()
  await dock.getByLabel('文献问题').fill('Compare soil carbon')
  await dock.locator('.dock-reading-drawer').getByRole('button', { name: '查找原文' }).click()
  await button('加入会话草稿').click()
  await expect(composer).toHaveValue('Keep analysis draft\n\nCompare soil carbon')
  expect(dawn.requests).toHaveLength(0)
  await button('发送').click()
  await expect.poll(() => dawn.requests.length).toBeGreaterThan(0)
  // The workbench system prompt has its own cwd. Inspect only the paper
  // question assembled by the composer, including all outgoing user blocks.
  const turns = dawn.requests.flatMap(
    (r) => (r as { body: { messages: { role: string; content: unknown }[] } }).body.messages,
  )
  const request = JSON.stringify(turns.filter((m) => m.role === 'user'))
  expect(request).toContain('Forest Repeated')
  expect(request).toContain('Grassland Repeated')
  expect(request).not.toContain('private buffer')
  expect(request).not.toContain(workspace)
  await expect(page.locator('.turn.user .linked-script-snapshot summary')).toHaveText('文献参考')
  expect(readFileSync(file, 'utf8')).toBe('print(1)')

  // Closing a background paper invalidates its preview and removes it from the next search.
  await button('文献提问').click()
  await button('跨篇比较').click()
  const drawer = dock.locator('.dock-reading-drawer')
  const find = drawer.getByRole('button', { name: '查找原文' })
  await dock.getByLabel('文献问题').fill('soil carbon')
  await find.click()
  await expect(drawer.locator('summary')).toContainText('2 篇')
  await button('关闭文献 Grassland.pdf').click()
  await expect(drawer.locator('summary')).toHaveCount(0)
  await expect(button('本篇')).toHaveAttribute('aria-pressed', 'true')
  await find.click()
  await expect(drawer.locator('summary')).toContainText('1 篇')
  await expect(drawer.locator('details')).not.toContainText('Grassland')
})

test('a normal project preview stays lightweight until the user requests deep reading at the current page', async ({
  dawn,
}) => {
  const pdf = await PDFDocument.create()
  for (const label of ['Introduction', 'Methods', 'Results']) pdf.addPage().drawText(label)
  writeFileSync(join(dawn.workspace, 'study.pdf'), await pdf.save())
  const { page } = dawn
  await 在项目里开会话(page)
  await 进坞(page, '文件')
  await page.locator('.tree-row[data-file-kind=pdf]').filter({ hasText: 'study.pdf' }).click()
  const number = page.getByRole('spinbutton', { name: 'PDF 页码' })
  await expect(number).toHaveAttribute('max', '3')
  await number.fill('2')
  await number.press('Enter')
  await expect(number).toHaveValue('2')
  expect(dawn.app.windows()).toHaveLength(1)
  await page.getByRole('button', { name: 'PDF 阅读选项', exact: true }).click()
  await page.getByRole('menuitem', { name: '在文献坞精读', exact: true }).click()
  await expect(
    page.locator('.dock-reading .study-reader .pdf-page[data-page="2"] canvas[data-rendered=true]'),
  ).toBeVisible()
  await expect(number).toHaveValue('2')
  expect(dawn.requests).toHaveLength(0)
  const worker = page.workers().find((worker) => worker.url().includes('pdf.worker'))
  expect(worker).toBeDefined()
  await page.getByRole('button', { name: /^面板/ }).first().click()
  await expect.poll(() => dawn.app.windows().length, { timeout: 8000 }).toBe(1)
  expect(page.workers()).not.toContain(worker)
  await page.getByRole('button', { name: /^面板/ }).first().click()
  await expect(number).toHaveValue('2')
  await expect.poll(() => dawn.app.windows().length).toBe(2)
  await page.getByRole('button', { name: '关闭文献 study.pdf', exact: true }).click()
  await expect.poll(() => dawn.app.windows().length, { timeout: 8000 }).toBe(1)
  expect(dawn.requests).toHaveLength(0)
})

test('a dock worker handoff never mixes up page images, selectable text or the project draft', async ({ dawn }) => {
  const { page, workspace } = dawn
  const channels = ['red', 'green', 'blue', 'amber', 'rose', 'teal']
  const { rgb } = await import('pdf-lib')
  for (const [i, name] of channels.entries()) {
    const pdf = await PDFDocument.create()
    const cover = pdf.addPage([360, 450])
    cover.drawRectangle({ x: 0, y: 0, width: 360, height: 450, color: rgb((i + 1) / 8, 0.8, 0.5) })
    cover.drawText('Transect ' + name, { x: 30, y: 320, size: 18 })
    writeFileSync(join(workspace, name + '.pdf'), await pdf.save())
  }
  await 在项目里开会话(page)
  const composer = page.locator('main.main textarea.composer-field')
  await composer.fill('Check community data')
  await 进坞(page, '文件')
  for (const name of channels) {
    await page
      .locator('.tree-row[data-file-kind=pdf]')
      .filter({ hasText: name + '.pdf' })
      .click({ modifiers: ['ControlOrMeta'] })
  }
  await page.getByRole('button', { name: '在文献坞精读', exact: true }).click()
  const dock = page.locator('.dock-reading')
  await expect(dock.getByRole('tab')).toHaveCount(channels.length)
  for (const i of [2, 3, 0, 1, 5, 4, 0]) {
    const name = channels[i]!
    await dock.getByRole('tab', { name: name + '.pdf', exact: true }).click()
    await expect(dock.locator('.pdf-text-layer[data-ready=true]').first()).toContainText('Transect ' + name)
    const red = await dock
      .locator('canvas[data-rendered=true]')
      .first()
      .evaluate((el) => (el as HTMLCanvasElement).getContext('2d')!.getImageData(10, 10, 1, 1).data[0]!)
    expect(Math.abs(red - ((i + 1) * 255) / 8)).toBeLessThan(3)
  }
  await page.getByRole('button', { name: /^面板/ }).first().click()
  await expect(dock).toHaveCount(0)
  await expect.poll(() => page.workers().length).toBe(0)
  await expect(composer).toHaveValue('Check community data')
})
