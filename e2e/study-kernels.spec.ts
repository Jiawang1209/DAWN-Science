import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { draftScript } from '../src/ui/study/method-model.js'
import { expect, test, 开一段临时会话, 在项目里开会话 } from './fixtures.js'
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

test('reviewed project drafts run in place without replacing R or Python kernel variables', async ({ dawn }) => {
  const python = process.env.DAWN_E2E_PYTHON
  const r = process.env.DAWN_E2E_R
  test.skip(!r || !python || !existsSync(r) || !existsSync(python), '需要 DAWN_E2E_R 和 DAWN_E2E_PYTHON')
  test.setTimeout(120000)
  const { page, workspace } = dawn
  const name = '教学数据/plots 1.csv'
  const contents = 'Biomass,Site\n10,A\n20,A\nNA,A\n12,B\n14,B\nNA,B\n28,B\n30,B\n'
  mkdirSync(resolve(workspace, '教学数据'))
  writeFileSync(resolve(workspace, name), contents)
  const pairs = ['Biomass', 'Site'].map((column) => ({ column, variable: column }))
  const data = {
    name,
    delimiter: ',' as const,
    totalRows: 8,
    rowsRead: 8,
    fingerprint: createHash('sha256').update(contents).digest('hex'),
    columns: pairs.map(({ column }) => ({ name: column, inferred: 'text', missing: column === 'Site' ? 0 : 2 })),
  }
  const kernels = [
    ['R', r!],
    ['python', python!],
  ] as const
  for (const [language, path] of kernels) {
    const result = await page.evaluate((req) => window.dawn!.invoke('setInterpreter', req), { language, path })
    expect(result.ok).toBe(true)
  }
  await 在项目里开会话(page)
  const sessionId = await page.evaluate(
    async () => ((await window.dawn!.invoke('listTasks', {})).data as TaskSummary[])[0]!.sessionId!,
  )
  for (const [language] of kernels) {
    const run = async (code: string) => {
      const result = await page.evaluate((req) => window.dawn!.invoke('runInKernel', req), {
        sessionId,
        language,
        code,
      })
      expect(result.ok).toBe(true)
    }
    await run(language === 'R' ? 'df <- x <- path <- pairs <- 712' : 'df = x = path = pairs = 713')
    await run(draftScript(data, pairs, 'group', language === 'R' ? 'R' : 'Python', 'project'))
    await run(
      language === 'R'
        ? 'cat("R_KEPT", df, x, path, pairs)'
        : 'print("PY_KEPT", df, x, path, pairs, "_dawn_literature_analysis" in globals())',
    )
  }
  const after = await page.evaluate(
    async (sessionId) => (await window.dawn!.invoke('subscribeSession', { sessionId })).data as SessionSnapshot,
    sessionId,
  )
  const output = after.items
    .flatMap((x) => (x.type === 'kernelOutput' && x.output.kind === 'stream' ? [x.output.text] : []))
    .join('')
  expect(output).toContain('R_KEPT 712 712 712 712')
  expect(output).toContain('PY_KEPT 713 713 713 713 False')
  expect(output.match(/Complete pairs:\s*6\s*\/\s*8/g)).toHaveLength(2)
  expect(output.match(/\b15(?:\.0+)?\b/g)?.length).toBeGreaterThanOrEqual(2)
  expect(output.match(/\b21(?:\.0+)?\b/g)?.length).toBeGreaterThanOrEqual(2)
  expect(dawn.requests).toHaveLength(0)
})
