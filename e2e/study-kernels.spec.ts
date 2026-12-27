import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, 开一段临时会话 } from './fixtures.js'
import type { SessionSnapshot, TaskSummary } from '../src/protocol/index.js'

test.use({ dawnOptions: { realKernels: true } })
test('R and Python keep their own variables and output while a paper is open and after it closes', async ({ dawn }) => {
  const python = process.env.DAWN_E2E_PYTHON
  const r = process.env.DAWN_E2E_R
  test.skip(!r || !python || !existsSync(r) || !existsSync(python), '需要 DAWN_E2E_R 和 DAWN_E2E_PYTHON')
  test.setTimeout(120000)
  const { app, page } = dawn
  for (const [language, path] of [
    ['R', r!],
    ['python', python!],
  ] as const) {
    const result = await page.evaluate((req) => window.dawn!.invoke('setInterpreter', req), { language, path })
    expect(result.ok).toBe(true)
  }
  await 开一段临时会话(page)
  const sessionId = await page.evaluate(
    async () => ((await window.dawn!.invoke('listTasks', {})).data as TaskSummary[])[0]!.sessionId!,
  )
  const snapshot = () =>
    page.evaluate(
      async (sessionId) => (await window.dawn!.invoke('subscribeSession', { sessionId })).data as SessionSnapshot,
      sessionId,
    )
  const run = async (language: 'R' | 'python', code: string) => {
    const result = await page.evaluate((req) => window.dawn!.invoke('runInKernel', req), { sessionId, language, code })
    expect(result.ok).toBe(true)
  }
  await run('R', 'biomass <- 20')
  await run('python', 'biomass = 30')
  const instances = (s: SessionSnapshot) => s.kernels!.map((k) => [k.language, k.kernelInstanceId]).sort()
  const before = instances(await snapshot())
  expect(before).toHaveLength(2)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('主窗口保留草稿')
  const pending = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await pending
  await study.getByTestId('study-import').setInputFiles(resolve('website/examples/biomass/Grassland-biomass.pdf'))
  await expect(study.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
  await study.getByLabel('文献提问').fill('未发送的文献提问')
  await run('python', 'biomass += 2; print("PY_OPEN", biomass)')
  await run('R', 'biomass <- biomass + 1; cat("R_OPEN", biomass)')
  await expect(study.getByLabel('文献提问')).toHaveValue('未发送的文献提问')
  await study.close()
  await run('R', 'cat("R_BACK", biomass)')
  await run('python', 'print("PY_BACK", biomass)')
  const after = await snapshot()
  expect(instances(after)).toEqual(before)
  const output = after.items
    .flatMap((x) => (x.type === 'kernelOutput' && x.output.kind === 'stream' ? [x.output.text] : []))
    .join('')
  for (const value of ['PY_OPEN 32', 'R_OPEN 21', 'R_BACK 21', 'PY_BACK 32']) expect(output).toContain(value)
  await expect(chat).toHaveValue('主窗口保留草稿')
  expect(dawn.requests).toHaveLength(0)
})
