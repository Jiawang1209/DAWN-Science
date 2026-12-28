import { readerTool } from './study-reader-tools.js'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Locator } from '@playwright/test'
import { expect, test } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })

test('文献和会话共用顶栏布局，分栏、快捷键和当前标题按窗口独立', async ({ dawn }) => {
  const { page, app } = dawn
  const size = { width: 1420, height: 900 }
  await page.setViewportSize(size)
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  await study.setViewportSize(size)
  await page.locator('.app-home').getByRole('button', { name: '新建对话', exact: true }).click()
  const chatHeader = page.locator('.topbar:visible')
  const header = study.locator('.study-top')
  const geometry = (bar: Locator) => bar.evaluate(el =>
    ['.home-button', '.brand-mark', '.brand-name', '.side-toggle', '.shortcut-toggle', '.topbar-navigation']
      .map(selector => {
        const { x, y, width, height } = el.querySelector(selector)!.getBoundingClientRect()
        return [x, y, width, height]
      }))
  await expect(header).toBeVisible()
  await expect(chatHeader).toBeVisible()
  const chatGeometry = await geometry(chatHeader)
  await expect.poll(() => geometry(header)).toEqual(chatGeometry)
  await expect(header).toHaveCSS('height', await chatHeader.evaluate(el => getComputedStyle(el).height))
  await expect(header.getByRole('button', { name: '返回主窗口' })).toHaveClass(/home-button/)
  await expect(header).not.toContainText('文献模式')
  const icon = header.getByRole('img', { name: '文献模式' })
  await icon.hover()
  await expect(study.getByRole('tooltip')).toHaveText('文献模式')
  const keyboard = header.getByRole('button', { name: '快捷键速查' })
  await keyboard.click()
  const help = study.getByRole('dialog', { name: '快捷键速查' })
  await expect(help).toContainText('查找原文')
  await expect(help).not.toContainText('切换 IDE')
  await study.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await expect(keyboard).toBeFocused()

  const divider = study.getByRole('separator', { name: '调整侧栏宽度' })
  await divider.press('ArrowRight')
  await expect.poll(() => geometry(header)).not.toEqual(chatGeometry)
  const right = (el: Locator) => el.evaluate(node => node.getBoundingClientRect().right)
  expect(await right(header.locator('.topbar-navigation'))).toBe(await right(study.locator('.study-navigation')))
  expect(await geometry(chatHeader)).toEqual(chatGeometry)
  await divider.press('Enter')
  await expect.poll(() => geometry(header)).toEqual(chatGeometry)

  const title = '草地长期观测与不同放牧处理下的植物群落组成和生产力变化'.repeat(3)
  await study.getByTestId('study-import').setInputFiles({
    name: 'paper.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([{ title, abstract: 'Methods.' }])),
  })
  await study.locator('.study-row-paper').getByRole('checkbox').check()
  await study.getByRole('button', { name: '新建专题' }).click()
  await study.getByLabel('专题名称').fill('草地生物量')
  await study.getByRole('button', { name: '创建专题' }).click()
  await expect(header.getByRole('heading')).toHaveText('草地生物量 · 1')
  await study.locator('.study-paper-select').dblclick()
  await expect(header.getByRole('heading')).toHaveText(title)
  await study.setViewportSize({ width: 800, height: 580 })
  await expect(header.locator('.shortcut-toggle')).toBeInViewport({ ratio: 1 })
  await expect(icon).toBeInViewport()
  expect(await header.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await header.getByRole('button', { name: 'DAWN Science' }).click()
  await expect(study.locator('.study-library')).toBeVisible()
  expect(dawn.requests).toHaveLength(0)
})

test('literature navigation, discussion and paper share the window without losing the draft', async ({
  dawn,
}, info) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const errors: string[] = []
  study.on('pageerror', (error) => errors.push(error.message))
  const wide = { width: 1420, height: 930 }
  await study.setViewportSize(wide)
  const navigation = study.getByRole('navigation', { name: '文献导航', exact: true })
  const mode = (name: string) => navigation.getByRole('button', { name, exact: true })
  const collapse = study.getByRole('button', { name: '收起侧边栏', exact: true })
  const expand = study.getByRole('button', { name: '展开侧边栏', exact: true })
  const sidebar = study.locator('.study .sidebar')
  const chat = study.locator('.study-rail')
  const library = study.locator('.study-library')
  const reader = study.locator('.study-reader')
  const pdf = reader.locator('canvas[data-rendered=true]').first()
  const question = chat.getByLabel('文献提问', { exact: true })
  const shot = async (file: string) => {
    await study.mouse.move(0, 0)
    await study.screenshot({ path: info.outputPath(file), scale: 'css', animations: 'disabled' })
  }
  const checkCollapsed = async () => {
    await expect(expand).toBeInViewport()
    await expect
      .poll(async () => {
        const box = await sidebar.boundingBox()
        return box ? Math.min(box.width, box.x + box.width) : 0
      })
      .toBeLessThanOrEqual(1)
  }
  const checkComposer = async () => {
    const card = chat.locator('.study-chat.conversation .composer-card')
    await expect(card.locator('.composer-field')).toBeInViewport()
    await expect(study.getByRole('button', { name: '文献模型', exact: true })).toHaveCount(1)
    await expect(card.locator('.composer-controls .model-trigger')).toBeInViewport({ ratio: 0.99 })
    await expect(card.getByRole('button', { name: '发送问题' })).toBeInViewport({ ratio: 0.99 })
    await expect.poll(() => card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  const checkColumns = async (right: Locator) => {
    for (const column of [sidebar, chat, right]) await expect(column).toBeInViewport()
    // Wait for the sidebar animation, then verify the actual rendered order, not just the DOM order.
    await expect(async () => {
      const [a, b, c] = await Promise.all([sidebar.boundingBox(), chat.boundingBox(), right.boundingBox()])
      if (!a || !b || !c) throw Error('布局中缺少可见列')
      expect(Math.min(a.width, b.width, c.width)).toBeGreaterThan(100)
      expect(a.x).toBeGreaterThanOrEqual(-1)
      expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1)
      expect(b.x + b.width).toBeLessThanOrEqual(c.x + 1)
      expect(c.x + c.width).toBeLessThanOrEqual(wide.width + 1)
      expect(Math.max(a.y, b.y, c.y)).toBeLessThan(Math.min(a.y + a.height, b.y + b.height, c.y + c.height))
    }).toPass({ timeout: 5000 })
  }

  const libraryChat = study.getByRole('button', { name: '切换文献问答' })
  await expect(chat).toBeHidden()
  await expect(libraryChat).toHaveAttribute('aria-expanded', 'false')
  await libraryChat.click()
  await checkColumns(library)
  await shot('01-library-empty.png')
  const source = resolve(process.env.DAWN_STUDY_LAYOUT_PDF || 'website/examples/biomass/Grassland-biomass.pdf')
  await study.getByTestId('study-import').setInputFiles(source)
  await expect(pdf).toBeInViewport({ timeout: 30_000 })
  await checkColumns(reader)
  await checkComposer()
  // The tooltip is portalled out of the reader. A data attribute alone
  // cannot establish that either mouse or keyboard users see it.
  const find = reader.getByRole('button', { name: '查找原文', exact: true })
  const hint = study.getByRole('tooltip')
  await find.hover()
  await expect(hint).toHaveText('查找原文')
  await expect(hint).toBeInViewport()
  await study.mouse.move(0, 0)
  await expect(hint).toHaveCount(0)
  await find.focus()
  await expect(hint).toHaveText('查找原文')
  await expect(find).toHaveAttribute('aria-describedby', (await hint.getAttribute('id'))!)
  await study.keyboard.press('Escape')
  await expect(hint).toHaveCount(0)
  await expect(study.locator('.study-content .study-modes')).toHaveCount(0)
  for (const [label, value] of [['参考绘图', '图 3'], ['Meta 分析', '共享对照'], ['撰写综述', '综述草稿'], ['精读论文', '实验设计']] as const) {
    await chat.getByRole('button', { name: label, exact: true }).click()
    await expect(question).toHaveValue(new RegExp(value))
    await expect(pdf).toBeInViewport()
    await question.clear()
  }
  expect(dawn.requests).toHaveLength(0)
  await question.click()
  const cdp = await dawn.app.context().newCDPSession(study)
  await cdp.send('Input.imeSetComposition', { text: 'yangdi', selectionStart: 6, selectionEnd: 6 })
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  })
  await expect(question).toHaveValue('yangdi')
  await cdp.send('Input.insertText', { text: '样地' })
  await expect(question).toHaveValue('样地')
  await cdp.detach()
  await question.press('Shift+Enter')
  await expect(question).toHaveValue('样地\n')
  await expect(chat.locator('.turn.user')).toHaveCount(0)
  await expect(study.getByRole('button', { name: '同意并继续' })).toHaveCount(0)
  const draft = '这篇论文用了哪些分析方法？请标注原文页码。'
  await question.fill(draft)
  await shot('02-reader.png')

  await collapse.click()
  await checkCollapsed()
  await expect(question).toHaveValue(draft)
  await expect(pdf).toBeInViewport()
  await shot('03-reader-collapsed.png')
  await expand.click()
  await checkColumns(reader)
  await (await readerTool(reader, /^摘录\s*0$/)).click()
  await expect(study.locator('.study-content .study-book')).toBeInViewport()
  await expect(question).toHaveValue(draft)
  await study.getByRole('button', { name: '收起摘录' }).click()
  await expect(question).toHaveValue(draft)
  await mode('文献库').click()
  await expect(library.locator('.study-row-paper')).toHaveCount(1)
  await checkColumns(library)
  const edit = library.getByRole('button', { name: '编辑题录' })
  await edit.hover()
  await expect(hint).toHaveText('编辑题录')
  await edit.click()
  const dialog = study.getByRole('dialog', { name: '编辑题录' })
  const exit = dialog.getByRole('button', { name: '关闭', exact: true })
  await exit.hover()
  await expect(dialog.getByRole('tooltip')).toHaveText('关闭')
  await exit.click()
  await expect(hint).toHaveCount(0)
  await shot('04-library.png')
  await mode('精读').click()
  await expect(question).toHaveValue(draft)
  await expect(pdf).toBeInViewport()

  await study.setViewportSize({ width: 800, height: 580 })
  await checkCollapsed()
  await checkComposer()
  await expect(pdf).toBeInViewport()
  for (const prompt of await chat.locator('.openers button').all()) {
    await expect(prompt).toBeInViewport({ ratio: 0.98 })
  }
  await shot('05-narrow.png')
  await expand.click()
  await expect(sidebar.getByRole('button', { name: /全部文献/ })).toBeInViewport()
  await expect(collapse).toBeInViewport()
  await expect(sidebar.getByRole('button', { name: /^继续阅读/ })).toBeFocused()
  await shot('06-narrow-navigation.png')
  await study.keyboard.press('Escape')
  await checkCollapsed()
  await expect(question).toHaveValue(draft)
  await expand.click()

  await study.setViewportSize(wide)
  await checkColumns(reader)
  await expect(question).toHaveValue(draft)
  await expect(pdf).toBeInViewport()
  expect(dawn.requests).toHaveLength(0)
  expect(errors).toEqual([])
})

test.describe('questions from the library', () => {
  test.use({
    dawnOptions: {
      showHome: true,
      reply:
        '## 样本设计\n\n| 指标 | 值 |\n| --- | --- |\n| 样地 | 3 |\n\n参见 [S1]。\n\n![alt](https://example.invalid/study.png)',
    },
  })
  test('switching the highlighted paper isolates drafts and fetches only the requested text', async ({ dawn }) => {
    const opened = dawn.app.waitForEvent('window')
    await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
    const study = await opened
    const nav = study.getByRole('navigation', { name: '文献导航' })
    const chat = study.locator('.study-rail')
    const question = chat.getByLabel('文献提问')
    const reader = study.locator('.study-reader')
    const media: string[] = []
    await study.route('https://example.invalid/**', (route) => {
      media.push(route.request().url())
      return route.abort()
    })
    await study.getByTestId('study-import').setInputFiles(resolve('website/examples/biomass/Grassland-biomass.pdf'))
    await expect(reader.locator('canvas[data-rendered=true]').first()).toBeInViewport()
    await nav.getByRole('button', { name: '文献库', exact: true }).click()
    await study.getByTestId('study-import').setInputFiles({
      name: 'other.bib',
      mimeType: 'text/plain',
      buffer: Buffer.from('@article{test,title={Rainfall in forests},abstract={Excluded forest material}}'),
    })
    const rows = study.locator('.study-row-paper')
    const grass = rows.filter({ hasText: 'Biomass across' })
    const forest = rows.filter({ hasText: 'Rainfall in forests' })
    await expect(rows).toHaveCount(2)
    await study.getByRole('button', { name: '切换文献问答' }).click()
    await grass.locator('.study-row-title').click()
    await forest.getByRole('checkbox').check()
    await expect(chat.locator('.study-chat-title')).toHaveText('Rainfall in forests')
    await forest.getByRole('checkbox').uncheck()
    await question.fill('forest draft')
    await grass.locator('.study-row-title').click()
    await expect(question).toHaveValue('')
    await question.fill('Which grassland plots?')
    await forest.locator('.study-row-title').click()
    await expect(question).toHaveValue('forest draft')
    await nav.getByRole('button', { name: '精读', exact: true }).click()
    await expect(chat.locator('.study-chat-title')).toHaveText('Rainfall in forests')
    await expect(question).toHaveValue('forest draft')
    await nav.getByRole('button', { name: '文献库', exact: true }).click()
    await grass.locator('.study-row-title').click()
    await expect(question).toHaveValue('Which grassland plots?')
    await expect(reader).toHaveCount(0)
    await chat.getByRole('button', { name: '发送问题' }).click()
    await study.getByRole('button', { name: '同意并继续' }).click()
    await expect(chat.locator('.turn.user .bubble')).toHaveText('Which grassland plots?')
    await expect(chat.locator('.turn.agent .who .svc-mark')).toBeVisible()
    const answer = chat.locator('.turn.agent .bubble .study-answer')
    await expect(answer.getByRole('heading', { name: '样本设计' })).toBeVisible()
    await expect(answer.getByRole('cell', { name: '样地' })).toBeVisible()
    await chat.getByRole('button', { name: '查找当前对话' }).click()
    const find = chat.getByRole('searchbox', { name: '搜索当前会话内容' })
    await find.fill('样本设计')
    await expect(chat.locator('.conversation-search-count')).toHaveText('1/1')
    await find.fill('forest draft')
    await expect(chat.locator('.conversation-search-count')).toHaveText('0/0')
    await find.press('Escape')
    await expect(find).toHaveCount(0)
    await answer.getByRole('button', { name: '全屏查看表格' }).click()
    const table = study.getByRole('dialog', { name: '全屏查看表格' })
    await expect(table.getByRole('cell', { name: '样地' })).toBeVisible()
    await table.getByRole('button', { name: '退出全屏' }).click()
    await expect(chat.locator('.study-answer img')).toHaveCount(0)
    expect(dawn.requests).toHaveLength(1)
    const request = JSON.stringify(dawn.requests[0])
    expect(request).toContain('Biomass across')
    expect(request).toContain('PDF p.1')
    expect(request).not.toContain('Excluded forest material')
    expect(request).not.toContain('forest draft')
    await chat.getByRole('button', { name: /^S1/ }).first().click()
    await expect(reader.locator('canvas[data-rendered=true]').first()).toBeInViewport()
    await expect(chat.getByRole('cell', { name: '样地' })).toBeVisible()
    await expect(question).toHaveValue('')
    const edit = chat.getByRole('button', { name: '重新编辑问题' })
    await edit.click()
    await expect(question).toHaveValue('Which grassland plots?')
    await question.fill('下一条草稿')
    if (await edit.isEnabled()) await edit.click()
    await expect(question).toHaveValue(/下一条草稿/)
    const path = resolve(dawn.dir, 'discussion.md')
    await dawn.app.evaluate(({ BrowserWindow }, target) => {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('study.html'))!
      win.webContents.session.once('will-download', (_, item) => item.setSavePath(target))
    }, path)
    await chat.getByRole('button', { name: '导出对话' }).click()
    await expect.poll(() => existsSync(path) && readFileSync(path).length > 0).toBe(true)
    const exported = readFileSync(path, 'utf8')
    expect(exported).toContain('Which grassland plots?')
    expect(exported).toContain('样本设计')
    expect(exported).toContain('[S1]')
    expect(exported).not.toContain('下一条草稿')
    expect(exported).not.toContain('Excluded forest material')
    expect(dawn.requests).toHaveLength(1)
    expect(media).toEqual([])
  })
})

test.describe('reading during a literature reply', () => {
  test.use({ dawnOptions: { showHome: true, firstChunkDelayMs: 1800, reply: 'Answer ready [S1].' } })
  test('a pending reply follows its paper to the reader and never clears a newer draft', async ({ dawn }) => {
    const opened = dawn.app.waitForEvent('window')
    await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
    const study = await opened
    await study.getByTestId('study-import').setInputFiles(resolve('website/examples/biomass/Grassland-biomass.pdf'))
    const nav = study.getByRole('navigation', { name: '文献导航' })
    const chat = study.locator('.study-rail')
    const question = chat.getByLabel('文献提问')
    const canvas = study.locator('.study-reader canvas[data-rendered=true]').first()
    await expect(canvas).toBeInViewport()
    await nav.getByRole('button', { name: '文献库', exact: true }).click()
    await study.getByRole('button', { name: '切换文献问答' }).click()
    await question.fill('暂时不发送')
    await question.press('Enter')
    const approval = study.getByRole('dialog', { name: '确认文献模型' })
    await approval.getByRole('button', { name: '取消', exact: true }).click()
    await expect(question).toHaveValue('暂时不发送')
    await expect(chat.locator('.turn.user')).toHaveCount(0)
    expect(dawn.requests).toHaveLength(0)
    await question.fill('尚未发送的问题')
    await chat.getByRole('button', { name: '哪些结论需要回看图表？' }).click()
    await study.getByRole('button', { name: '同意并继续' }).click()
    await expect.poll(() => dawn.requests.length).toBe(1)
    await nav.getByRole('button', { name: '精读', exact: true }).click()
    await expect(canvas).toBeInViewport()
    await expect(chat.locator('.study-answer')).toHaveText('Answer ready [S1].')
    await expect(question).toHaveValue('尚未发送的问题')
    await question.press('Enter')
    await expect.poll(() => dawn.requests.length).toBe(2)
    await expect(question).toHaveValue('')
    await expect(chat.locator('.turn.user').last()).toContainText('尚未发送的问题')
    await question.fill('下一条草稿')
    await expect(chat.locator('.study-answer')).toHaveCount(2)
    await expect(question).toHaveValue('下一条草稿')
    const divider = study.getByRole('separator', { name: '调整文献会话宽度' })
    const before = Number(await divider.getAttribute('aria-valuenow'))
    await divider.press('ArrowRight')
    await expect.poll(async () => Number(await divider.getAttribute('aria-valuenow'))).toBeGreaterThan(before)
    await divider.press('Enter')
    await expect(divider).toHaveAttribute('aria-valuenow', String(before))
    await expect(question).toHaveValue('下一条草稿')
  })
})
