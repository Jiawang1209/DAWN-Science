import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import type { Page } from '@playwright/test'
import { readerTool } from './study-reader-tools.js'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'
import type { LiteratureTarget } from '../src/protocol/literature-window.js'

const original = '# original\nprint(1)'
const changed = '# unsaved\nprint(2)'
const proposed = '# unsaved\nprint(3)'
test.use({ dawnOptions: { reply: '```python\n' + proposed + '\n```' } })

function currentTarget(study: Page) {
  return study.evaluate(() => {
    let value: LiteratureTarget | null = null
    window.literature!.onTarget((t) => { value = t })()
    return value as LiteratureTarget | null
  })
}

test('reader opens the local script comparison for a method or crop only after an explicit click', async ({ dawn }, info) => {
  const { page, app, workspace } = dawn
  const file = join(workspace, 'grassland.py')
  writeFileSync(file, original)
  await 在项目里开会话(page)
  await 进坞(page, '文件')
  await page.getByRole('button', { name: /^grassland\.py/ }).click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('编辑脚本').click()
  const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  await editor.fill(changed)
  const chat = page.locator('main.main textarea.composer-field')
  await chat.fill('保留草稿')
  const launch = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await launch
  await study.setViewportSize({ width: 1480, height: 900 })
  const pdf = await PDFDocument.create()
  const sheet = pdf.addPage([490, 620])
  sheet.drawText('Methods', { x: 40, y: 554, size: 16 })
  sheet.drawText('We used one-way ANOVA to test Treatment effects on Height.', { x: 40, y: 450, size: 12 })
  sheet.drawLine({ start: { x: 50, y: 382 }, end: { x: 165, y: 405 } })
  await study.getByTestId('study-import').setInputFiles({
    name: 'grassland.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  })
  const reader = study.locator('.study-reader')
  const analysis = reader.getByRole('button', {name: '深度解析', exact: true})
  await expect(reader.locator('canvas[data-rendered=true]').first()).toBeVisible()
  await analysis.click()
  await study.getByLabel('参考算法', {exact:true}).selectOption('anova')
  await reader.getByRole('button', { name: '用所选方法分析' }).click()
  const form = study.getByRole('dialog', {name: '在 IDE 旁看'})
  const modal = page.getByRole('dialog', {name: '对照当前脚本'})
  await expect(modal).toHaveCount(0)
  await form.getByRole('button', {name:'参考文献改代码'}).click()
  await expect(modal).toContainText('grassland.py')
  await expect(modal.getByRole('button', {name:'参考文献改代码'})).toHaveAttribute('aria-pressed','true')
  const previous = (await currentTarget(study))!
  const retry = () => study.evaluate(target => window.literature!.send(target, {
    title: 'Another source', kind: 'pin', paperId: 'local_2', page: 2, text: 'Other method', reviewScript: 'method',
  }), previous)
  await expect(retry()).rejects.toThrow(/请先关闭主窗口中的脚本对照/)
  await expect(modal).not.toContainText('Another source')
  await button('关闭脚本对照').click()
  if (await analysis.getAttribute('aria-pressed') === 'true') await analysis.click()
  await (await readerTool(reader, '框选图表或公式')).click()
  const box = (await reader.locator('.pdf-region-selector').first().boundingBox())!
  await study.mouse.move(box.x + 20, box.y + box.height * .30)
  await study.mouse.down()
  await study.mouse.move(box.x + box.width * .55, box.y + box.height * .45, { steps: 5 })
  await study.mouse.up()
  await reader.getByLabel('图号与图注').fill('Fig 3b · Plant height')
  await reader.getByRole('button', { name:'用项目数据绘图' }).click()
  await form.getByRole('button', {name:'参考文献改图'}).click()
  await expect(modal.getByRole('button', {name:'参考文献改图'})).toHaveAttribute('aria-pressed','true')
  await expect(modal).toContainText('Fig 3b')
  await page.screenshot({path: info.outputPath('review-figure.png'), scale:'css'})
  await button('关闭脚本对照').click()
  await expect(chat).toHaveValue('保留草稿')
  await expect(editor).toContainText('unsaved')
  await button('收起代码编辑区').click()
  await expect.poll(async () => (await currentTarget(study))?.id).not.toBe(previous.id)
  await expect(retry()).rejects.toThrow(/目标会话已变化/)
  await expect(modal).toHaveCount(0)
  expect(readFileSync(file, 'utf8')).toBe(original)
  expect(dawn.requests).toHaveLength(0)
})
test('combines two papers with the unsaved script, rejects a stale draft and always waits for review', async ({
  dawn,
}, info) => {
  const { page, app, workspace } = dawn
  const path = join(workspace, 'sites.py')
  writeFileSync(path, original)
  await 在项目里开会话(page)
  await 进坞(page, '文件')
  await page.getByRole('button', { name: /^sites\.py/ }).click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('编辑脚本').click()
  const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  const text = () =>
    editor.evaluate((element) => {
      const cm = element as HTMLElement & { cmTile: { root: { view: { state: { sliceDoc(): string } } } } }
      return cm.cmTile.root.view.state.sliceDoc()
    })
  await editor.fill(changed)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('仅修改输出值')
  const launch = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await launch
  await study.locator('.study-library,.study-reader').first().waitFor()
  const target = () => currentTarget(study)
  await expect.poll(target).not.toBeNull()
  const destination = (await target())!
  for (const pageNo of [3, 7])
    await study.evaluate(
      ({ destination, pageNo }) =>
        window.literature!.send(destination, {
          title: 'Study ' + pageNo,
          kind: 'pin',
          paperId: 'local_' + pageNo,
          page: pageNo,
          text: 'Observation ' + pageNo,
        }),
      { destination, pageNo },
    )
  await expect(button('文献参考 2')).toBeVisible()
  await button('对照当前脚本').click()
  const modal = page.getByRole('dialog', { name: '对照当前脚本' })
  await modal.getByRole('checkbox', { name: /Study 3/ }).check()
  await button('放入会话待审阅').click()
  // Staging focuses the composer on the next frame. A real editor click
  // takes focus back before typing, whereas fill alone has no pointer event.
  await expect(chat).toBeFocused()
  await expect(chat).toHaveValue('仅修改输出值')
  await editor.click()
  await editor.fill('print(99)')
  await expect.poll(text).toBe('print(99)')
  await expect(chat).toHaveValue('仅修改输出值')
  await button('发送').click()
  await expect(page.getByText(/脚本或运行记录已变化/)).toBeVisible()
  expect(dawn.requests).toHaveLength(0)
  await button('移除文献附件').click()
  await expect(chat).toHaveValue('仅修改输出值')
  await editor.fill(changed)
  await expect.poll(text).toBe(changed)
  await button('对照当前脚本').click()
  await modal.getByRole('checkbox', { name: /Study 3/ }).check()
  await button('放入会话待审阅').click()
  await study.close()
  await button('发送').click()
  await expect(button('查看差异')).toBeVisible()
  const sent = JSON.stringify(dawn.requests[0])
  for (const item of ['Observation 3', 'Observation 7', 'unsaved']) expect(sent).toContain(item)
  expect(sent).not.toContain('local_7')
  expect(await text()).toBe(changed)
  expect(readFileSync(path, 'utf8')).toBe(original)
  await button('查看差异').click()
  const diff = page.getByRole('dialog', { name: '审阅脚本修改' })
  await expect(diff).toContainText('Study 7')
  await page.screenshot({ path: info.outputPath('review-diff.png') })
  await diff.getByRole('button', { name: '应用到原脚本', exact: true }).click()
  await expect.poll(text).toBe(proposed)
  expect(readFileSync(path, 'utf8')).toBe(original)
  await editor.press('ControlOrMeta+z')
  await expect.poll(text).toBe(changed)
})
