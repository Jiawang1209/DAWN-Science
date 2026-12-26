import { test, expect, 在项目里开会话 } from './fixtures.js'

test.use({ dawnOptions: { reply: '```python\nprint(42)\n```' } })

test('a long saved filename leaves room for editor actions in a narrow dock', async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  await page.locator('.conversation .composer textarea').fill('生成样地分析脚本')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('button', { name: '在旁边编辑', exact: true }).click()
  const pane = page.getByRole('region', { name: '代码编辑区', exact: true })
  const file = '草地生物量与样方编号_'.repeat(6) + 'analysis.py'
  await pane.getByRole('textbox', { name: '脚本保存路径' }).fill(file)
  await pane.getByRole('button', { name: '保存脚本', exact: true }).click()
  const title = pane.locator('.code-editor-name > span[title]')
  await expect(title).toHaveText(file)
  for (const width of [1440, 1080]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(title).toHaveCSS('text-overflow', 'ellipsis')
    expect(await title.evaluate(el => el.scrollWidth > el.clientWidth && el.clientWidth > 0)).toBe(true)
    const rect = (await title.boundingBox())!
    const actions = (await pane.locator('.code-editor-actions').boundingBox())!
    expect(rect.x + rect.width).toBeLessThanOrEqual(actions.x)
  }
})

test('word wrap fits long script lines and can be toggled without editing the script', async ({ dawn }, info) => {
  const { page } = dawn
  await 在项目里开会话(page)
  await page.locator('.conversation .composer textarea').fill('长脚本自动换行体验')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('button', { name: '在旁边编辑', exact: true }).click()
  await page.setViewportSize({ width: 1080, height: 900 })
  const pane = page.getByRole('region', { name: '代码编辑区', exact: true })
  const editor = pane.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  await editor.press(process.platform === 'darwin' ? 'Meta+Shift+p' : 'Control+Shift+p')
  const filter = pane.getByRole('textbox', {name: '筛选编辑命令'})
  await expect(filter).toBeFocused()
  await filter.press('ArrowDown')
  await expect(pane.getByRole('button', {name: '放大编辑字体'})).toBeFocused()
  await pane.screenshot({path: info.outputPath('editor-command-focus.png'), scale: 'css', animations: 'disabled'})
  await page.keyboard.press('Escape')
  await expect(filter).toBeHidden()
  await expect(editor).toBeFocused()
  const text = 'label = "' + 'a long scientific plot label '.repeat(15) + '"\n\nprint(label)'
  await editor.fill(text)
  // CodeMirror also keeps a hidden measuring row in its gutter.
  const numbers = pane.locator('.cm-lineNumbers .cm-gutterElement:visible')
  const scroller = pane.locator('.cm-scroller')
  const checkLineNumbers = async () => {
    await expect(numbers).toHaveText(['1', '2', '3'])
    await expect.poll(() => numbers.evaluateAll(labels => {
      const lines = labels[0]?.closest('.cm-editor')?.querySelectorAll('.cm-line')
      return lines?.length === labels.length && labels.every((label, i) =>
        Math.abs(label.getBoundingClientRect().top - lines[i]!.getBoundingClientRect().top) < 1)
    })).toBe(true)
  }
  const toggle = pane.getByRole('button', { name: '自动换行', exact: true, includeHidden: true })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  const lineHeight = () => pane.locator('.cm-line').first().evaluate(el => el.getBoundingClientRect().height)
  const horizontalOverflow = () => scroller.evaluate(el => el.scrollWidth > el.clientWidth + 1)
  const source = () => pane.locator('.cm-content').evaluate(el => {
    const node = el as HTMLElement & { cmTile: { root: { view: { state: { sliceDoc(): string } } } } }
    return node.cmTile.root.view.state.sliceDoc()
  })
  await expect.poll(lineHeight).toBeGreaterThan(60)
  await expect.poll(horizontalOverflow).toBe(false)
  await checkLineNumbers()
  await pane.getByRole('button', { name: '编程工具' }).click()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(lineHeight).toBeLessThan(40)
  await expect.poll(horizontalOverflow).toBe(true)
  await checkLineNumbers()
  const gutter = pane.locator('.cm-gutters')
  const initialLeft = (await gutter.boundingBox())!.x
  const lightColor = await gutter.evaluate(el => getComputedStyle(el).color)
  await scroller.evaluate(el => { el.scrollLeft = el.scrollWidth })
  await expect.poll(() => scroller.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  expect((await gutter.boundingBox())!.x).toBeCloseTo(initialLeft, 0)
  await page.evaluate(() => document.documentElement.classList.replace('dawn-light', 'dawn-dark'))
  await expect(gutter).not.toHaveCSS('color', lightColor)
  await checkLineNumbers()
  await numbers.last().click()
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe('print(label)')
  await page.evaluate(() => document.documentElement.classList.replace('dawn-dark', 'dawn-light'))
  expect(await source()).toBe(text)

  await pane.getByRole('button', { name: '收起代码编辑区', exact: true }).click()
  await page.getByRole('button', { name: '在旁边编辑', exact: true }).click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  expect(await source()).toBe(text)
  await pane.getByRole('button', { name: '编程工具' }).click()
  await toggle.click()
  await expect.poll(horizontalOverflow).toBe(false)
  await checkLineNumbers()
  expect(await source()).toBe(text)
  const controlsFit = await pane.locator('.code-editor-actions').evaluate(el => {
    const bounds = el.getBoundingClientRect()
    return [...el.querySelectorAll(':scope > button')].every(button => {
      const r = button.getBoundingClientRect()
      return r.width >= 20 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1
    })
  })
  expect(controlsFit).toBe(true)
  await page.screenshot({ path: info.outputPath('word-wrap.png') })
})
