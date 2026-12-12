import { test, expect, 在项目里开会话 } from './fixtures.js'

const script = `from IPython.display import display, SVG
for i in range(100):
    display(SVG(f'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><text x="8" y="40">Plot {i}</text></svg>'))`

test.use({ dawnOptions: { realKernels: true, reply: '完成\n\n```python\n' + script + '\n```' } })
test('100 sequential replies and 100 Python figures', async ({ dawn }, info) => {
  const { app, page } = dawn
  const memory = () => app.evaluate(({ app }) => app.getAppMetrics().map(m => ({ type:m.type, pid:m.pid, workingSetKiB:m.memory.workingSetSize })))
  const path = process.env.DAWN_E2E_PYTHON
  test.skip(!path, 'Set DAWN_E2E_PYTHON to opt in with an isolated Python kernel')
  expect((await page.evaluate(path => window.dawn!.invoke('setInterpreter', { language:'python', path }), path!)).ok).toBe(true)
  await 在项目里开会话(page)
  const before = await memory()
  const started = Date.now()
  const box = page.locator('.conversation .composer textarea')
  const send = page.getByRole('button', { name: '发送', exact:true })
  for (let i = 1; i <= 100; i++) {
    await box.fill('第 ' + i + ' 轮')
    await send.click({ timeout:10000 })
    await expect(page.locator('.composer-session-usage .session-usage').last()).toHaveText(new RegExp('^' + i + ' 轮'), { timeout:10000 })
    await expect(page.getByText('第 ' + i + ' 轮', { exact:true }).last()).toBeVisible()
  }
  const turnsMs = Date.now() - started
  const afterChat = await memory()
  await page.getByRole('button', { name:'在旁边编辑', exact:true }).last().click()
  const pane = page.locator('.code-editor-panel')
  const click = (name:string) => pane.getByRole('button', { name, exact:true }).click({timeout:10000})
  const run = Date.now()
  await click('运行脚本')
  await expect(page.locator('.conversation img.kout-img').last()).toBeVisible({timeout:45000})
  await click('编程工具')
  await click('运行结果')
  const gallery = pane.getByRole('region', { name:'会话图形历史' })
  if (!await gallery.locator('select').isVisible()) await click('图形列表')
  await expect(gallery.locator('option')).toHaveCount(100, { timeout:30000 })
  const figuresMs = Date.now() - run
  const afterFigures = await memory()
  const history = gallery.getByRole('combobox', {name:'选择历史图形'})
  const image = gallery.locator('img.kout-img')
  for (let index=0; index<100; index++) {
    await history.selectOption({index})
    await expect.poll(() => image.evaluate(el => decodeURIComponent((el as HTMLImageElement).src)), {timeout:3000})
      .toContain('>Plot ' + index + '</text>')
    await image.evaluate(el => (el as HTMLImageElement).decode())
  }
  const report = { turnsMs, figuresMs, verifiedPlots:100, before, afterChat, afterFigures, afterReview:await memory() }
  await info.attach('metrics', { body:JSON.stringify(report), contentType:'application/json' })
  console.log(JSON.stringify(report))
})
