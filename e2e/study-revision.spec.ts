import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'
import type { LiteratureTarget } from '../src/protocol/literature-window.js'

const original = '# original\nprint(1)'
const changed = '# unsaved\nprint(2)'
const proposed = '# unsaved\nprint(3)'
test.use({ dawnOptions: { reply: '```python\n' + proposed + '\n```' } })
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
  const target = () =>
    study.evaluate(() => {
      let value: LiteratureTarget | null = null
      window.literature!.onTarget((t) => {
        value = t
      })()
      return value as LiteratureTarget | null
    })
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
