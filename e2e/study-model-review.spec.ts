import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionSnapshot, TaskSummary } from '../src/protocol/index.js'
import type { LiteratureTarget } from '../src/protocol/literature-window.js'
import { expect, test, 在项目里开会话, 进坞 } from './fixtures.js'

const saved = 'counts = [1, 0]\nprint(len(counts))'
const draft = 'counts = [2, 0, 4]\nprint(len(counts))'
const suggested = 'counts = [2, 0, 4]\nprint(sum(n > 0 for n in counts))'
const chatDraft = 'UNSENT_PRIVATE_ANALYSIS'
const task = '保留 counts，按物种丰富度定义修改输出'
const excerpt = 'Richness counts species with a positive abundance.'
const separate = 'deepseek-v4-deep'

test.use({ dawnOptions: { reply: '```python\n' + suggested + '\n```' } })
test('independent model reviews an existing script without a chat turn, save or automatic run', async ({ dawn }, info) => {
  const { page, app, workspace, requests } = dawn
  const path = join(workspace, 'richness.py')
  writeFileSync(path, saved)
  await 在项目里开会话(page)
  await 进坞(page, '文件')
  await page.getByRole('button', { name: /^richness\.py/ }).click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('编辑脚本').click()
  const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  const code = () =>
    editor.evaluate((el) => {
      const cm = el as HTMLElement & { cmTile: { root: { view: { state: { sliceDoc(): string } } } } }
      return cm.cmTile.root.view.state.sliceDoc()
    })
  await editor.fill(draft)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill(chatDraft)
  const checkChat = async () => {
    await expect(chat).toHaveValue(chatDraft)
    await expect(page.locator('.conversation .turn.user, .conversation .turn.agent')).toHaveCount(0)
    await expect(page.locator('.conversation .plot-attachment')).toHaveCount(0)
    await expect(page.locator('.composer .model-pill')).toContainText('deepseek-flash')
    expect(readFileSync(path, 'utf8')).toBe(saved)
  }

  const launch = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await launch
  const target = () =>
    study.evaluate(() => {
      let destination: LiteratureTarget | null = null
      window.literature!.onTarget((t) => { destination = t })()
      return destination as LiteratureTarget | null
    })
  await expect.poll(target).not.toBeNull()
  await study.evaluate(
    ({ destination, excerpt }) => window.literature!.send(destination, {
      paperId: 'local_richness', page: 3, title: 'Species richness', kind: 'pin', text: excerpt,
    }),
    { destination: (await target())!, excerpt },
  )
  await expect(button('对照当前脚本')).toBeVisible()
  await study.getByRole('button', { name: '文献模型', exact: true }).click()
  const picker = study.getByRole('dialog', { name: '文献模型', exact: true })
  await picker.getByRole('button', { name: 'deepseek/' + separate, exact: true }).click()
  await expect(picker).toBeHidden()
  await checkChat()
  expect(await code()).toBe(draft)

  await button('对照当前脚本').click()
  const modal = page.getByRole('dialog', { name: '对照当前脚本' })
  await modal.getByRole('button', { name: '参考文献改代码', exact: true }).click()
  await modal.locator('summary').filter({ hasText: '用独立文献模型审阅' }).click()
  await modal.getByLabel('本次修改要求', { exact: true }).fill(task)
  await expect(modal).toContainText(separate)
  expect(requests).toHaveLength(0)
  await page.screenshot({ path: info.outputPath('independent-request.png') })
  await modal.getByRole('button', { name: '请文献模型审阅', exact: true }).click()

  const diff = page.getByRole('dialog', { name: '审阅脚本修改' })
  await expect(diff).toBeVisible()
  await expect(diff).toContainText('Species richness')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ body: { model: separate } })
  const sent = JSON.stringify(requests[0])
  for (const material of [task, excerpt, 'counts = [2, 0, 4]']) expect(sent).toContain(material)
  for (const privateData of [chatDraft, 'local_richness', workspace]) expect(sent).not.toContain(privateData)
  expect(await code()).toBe(draft)
  await checkChat()
  await page.screenshot({ path: info.outputPath('independent-diff.png') })
  await diff.getByRole('button', { name: '应用到原脚本', exact: true }).click()
  await expect.poll(code).toBe(suggested)
  await checkChat()
  await editor.press('ControlOrMeta+z')
  await expect.poll(code).toBe(draft)
  await checkChat()
  expect(requests).toHaveLength(1)
  // A clean UI alone cannot rule out a background conversation turn or an execution.
  const activity = await page.evaluate(async () => {
    const tasks = (await window.dawn!.invoke('listTasks', {})).data as TaskSummary[]
    const sessionId = tasks[0]!.sessionId!
    const snapshot = (await window.dawn!.invoke('subscribeSession', { sessionId })).data as SessionSnapshot
    return snapshot.items.map((item) => item.type).filter((type) => ['turn', 'cell', 'kernelOutput'].includes(type))
  })
  expect(activity).toEqual([])
})
