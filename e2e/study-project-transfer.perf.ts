import { readerTool } from './study-reader-tools.js'
import { expect, test, 在项目里开会话, 进坞 } from './fixtures.js'
import { readFileSync, copyFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionSnapshot, TaskSummary } from '../src/protocol/index.js'

test.use({ dawnOptions: { realKernels: true, reply: '```python\nprint(42)\n```' } })
test('transfer literature methods and figures from four project PDFs to independent core observations', async ({
  dawn,
}, info) => {
  const root = process.env.DAWN_ECOLOGY_PROJECT
  const r = process.env.DAWN_E2E_R,
    python = process.env.DAWN_E2E_PYTHON
  test.skip(
    !root || !r || !python,
    'Supply the four article PDFs, cores.csv and the two kernel interpreters. See docs/literature-project.md.',
  )
  test.setTimeout(350000)
  const { page, app, workspace } = dawn
  const papers = ['BFR.pdf', 'agb.pdf', 'species.pdf', 'grazing.pdf']
  const inputs = [...papers, 'cores.csv']
  for (const name of inputs) copyFileSync(join(root!, name), join(workspace, name))
  const save = (name: string, s: string) => writeFileSync(info.outputPath(name), s)
  for (const [language, path] of [
    ['R', r!],
    ['python', python!],
  ] as const) {
    const result = await page.evaluate((req) => window.dawn!.invoke('setInterpreter', req), { language, path })
    expect(result.ok).toBe(true)
  }
  await 在项目里开会话(page)
  const sessionId = await page.evaluate(
    async () => ((await window.dawn!.invoke('listTasks', {})).data as TaskSummary[])[0]!.sessionId!,
  )
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('准备生态项目')
  await chat.press('Enter')
  await page.getByRole('button', { name: '在旁边编辑', exact: true }).click()
  const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  await editor.fill('# existing project script\nprint(54321)')
  await chat.fill('请保留当前项目的分析草稿')
  const kernel = async (language: 'R' | 'python', code: string) => {
    const res = await page.evaluate((req) => window.dawn!.invoke('runInKernel', req), { sessionId, language, code })
    expect(res.ok).toBe(true)
  }
  const output = async () =>
    await page.evaluate(async (sid) => {
      const snap = (await window.dawn!.invoke('subscribeSession', { sessionId: sid })).data as SessionSnapshot
      return snap.items
        .flatMap((v) => (v.type === 'kernelOutput' && v.output.kind === 'stream' ? [v.output.text] : []))
        .join('')
    }, sessionId)
  await kernel('R', 'df <- chosen <- 512')
  await kernel('python', 'df = chosen = 513')
  const requests = dawn.requests.length
  await 进坞(page, '文件')
  await page.getByRole('button', { name: '刷新当前文件夹和文件内容', exact: true }).click()
  for (const name of papers)
    await page
      .locator('.tree-row[data-file-kind=pdf]')
      .filter({ hasText: name })
      .click({ modifiers: ['ControlOrMeta'] })
  await page.screenshot({ path: info.outputPath('01-project.png') })
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: '打开所选文献', exact: true }).click()
  const study = await opened
  study.setDefaultTimeout(13500)
  page.setDefaultTimeout(16000)
  const errors: string[] = []
  study.on('pageerror', (e) => errors.push(e.message))
  await expect(study.locator('.study-tab')).toHaveCount(4, { timeout: 140000 })
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  const shot = async (name: string) => study.screenshot({ path: info.outputPath(name + '.png') })
  const open = async (title: RegExp) => {
    await study.locator('.study-tab').filter({ hasText: title }).locator('button').first().click()
    await expect(study.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
  }
  const dialog = study.getByRole('dialog', { name: '在 IDE 旁看' })
  const choose = async (filename: string, language: string) => {
    await app.evaluate(
      ({ dialog }, file) => {
        const old = dialog.showOpenDialog
        dialog.showOpenDialog = async () => {
          dialog.showOpenDialog = old
          return { filePaths: [file], canceled: false }
        }
      },
      join(workspace, filename),
    )
    await button('选择项目数据').click()
    await expect(dialog).toContainText(filename)
    await dialog.getByLabel('分析语言').selectOption(language)
  }
  const original = '# existing project script\nprint(54321)'
  const source = () =>
    editor.evaluate((el) => {
      const node = el as HTMLElement & { cmTile: { root: { view: { state: { sliceDoc(): string } } } } }
      return node.cmTile.root.view.state.sliceDoc()
    })
  const send = async (label: string, language: string, fileKind: RegExp) => {
    const draft = dialog.locator('.study-draft')
    await expect(draft).toBeVisible()
    const code = await draft.innerText()
    const ext = language === 'R' ? 'R' : 'py'
    save(label + '.' + ext, code)
    await dialog.getByRole('checkbox', { name: '附上代码草稿' }).check()
    await button('添加文献参考').click()
    await expect(dialog).toHaveCount(0)
    const card = page.getByRole('button', { name: '在 IDE 新建草稿', exact: true })
    if (!(await card.isVisible())) await page.getByRole('button', { name: /^文献参考 \d+$/ }).click()
    await page.screenshot({ path: info.outputPath(label + '-review.png') })
    await expect(card).toBeVisible({ timeout: 6500 })
    if (language === 'Python') {
      // Review a local method as an append, then a local figure as a selection
      // replacement, both in the same existing unsaved project script.
      expect(await source()).toBe(original)
      const replace = label === '04-scatter'
      if (replace) {
        await editor.focus()
        await editor.press('ControlOrMeta+a')
        await editor.press('ArrowRight')
        await editor.press(process.platform === 'darwin' ? 'Control+l' : 'Alt+l')
      }
      await page.locator('.lit-sidecar').getByRole('button', { name: '对照当前脚本' }).click()
      const review = page.getByRole('dialog', { name: '对照当前脚本' })
      await review.getByRole('button', { name: replace ? '预览替换选区' : '预览追加到脚本末尾' }).click()
      const diff = page.getByRole('dialog', { name: '审阅脚本修改' })
      await expect(diff).toBeVisible()
      expect(await source()).toBe(original)
      await page.screenshot({ path: info.outputPath(label + '-local-diff.png') })
      await diff.getByRole('button', { name: '应用到原脚本', exact: true }).click()
      const prefix = replace ? '# existing project script\n' : original + '\n\n'
      await expect.poll(source).toBe(prefix + code.trimEnd())
      save(label + '-applied.py', await source())
    } else {
      await card.click()
      await expect(editor).toContainText('sha256', { timeout: 6000 })
    }
    await expect(page.getByLabel('脚本保存路径', { exact: true })).toHaveValue(language === 'R' ? /\.R$/i : /\.py$/i)
    await expect(chat).toHaveValue('请保留当前项目的分析草稿')
    const before = readdirSync(workspace)
    await page.screenshot({ path: info.outputPath(label + '-ide.png') })
    console.log('run', label)
    await page.getByRole('button', { name: '运行脚本', exact: true }).click()
    const latest = () => readdirSync(workspace).find((n) => fileKind.test(n) && !before.includes(n))
    try {
      await expect.poll(latest, { timeout: 52000 }).toBeTruthy()
      const file = latest()!
      await expect.poll(output, { timeout: 20000 }).toContain(file)
      copyFileSync(join(workspace, file), info.outputPath(file))
      console.log('file', file)
      await page.screenshot({ path: info.outputPath(label + '-done.png') })
      if (language === 'Python') {
        await editor.press('ControlOrMeta+z')
        await expect.poll(source).toBe(original)
        expect(dawn.requests).toHaveLength(requests)
      }
      return file
    } finally {
      save('kernel.txt', await output())
      await page.screenshot({ path: info.outputPath(label + '-state.png') })
    }
  }
  const methods = async (kind: string, label: string) => {
    await (await readerTool(study.locator('.study-reader'), '深度解析')).click()
    await study.getByLabel('参考算法', { exact: true }).selectOption(kind)
    await shot(label + '-paper')
    await button('用所选方法分析').click()
  }
  await open(/Earthquake/i)
  await methods('diversity', '02-diversity')
  await choose('cores.csv', 'R')
  await dialog.getByLabel('筛选项目列').fill('sp_')
  await button('全选匹配列').click()
  await dialog.getByLabel(/运行时另存含原始列/).check()
  await expect(dialog.locator('.study-draft')).toContainText('sp_Trimalc2')
  await shot('02-map')
  const derived = await send('02-diversity', 'R', /^dawn-diversity-.*\.csv$/)
  expect(readFileSync(join(workspace, derived), 'utf8').trim().split('\n')).toHaveLength(71)
  await page.getByLabel('切换脚本', { exact: true }).click()
  await page.locator('.studio-tabs button').first().click()
  await expect.poll(source).toBe(original)
  await open(/alpine grassland AGB/i)
  await methods('forest', '03-forest')
  await choose(derived, 'Python')
  await dialog.getByLabel('响应变量 Y', { exact: true }).selectOption('Shannon')
  await dialog.getByLabel('验证折数').fill('10')
  await dialog.getByLabel('树数', { exact: true }).fill('500')
  await dialog.getByLabel(/按独立样地/).check()
  await dialog.getByLabel('分组编号', { exact: true }).selectOption('Band')
  for (const name of ['SubsDens', 'WatrCont']) await dialog.getByRole('checkbox', { name, exact: true }).check()
  await dialog.getByLabel(/运行时另存逐行/).check()
  await shot('03-map')
  await send('03-forest', 'Python', /^dawn-forest-.*\.csv$/)
  for (const [title, label, lang] of [
    [/Grazing Intensity and Environmental Factors/i, '04-scatter', 'Python'],
    [/Response of Vegetation/i, '05-bars', 'R'],
  ] as const) {
    const trend = lang === 'Python'
    await open(title)
    await (await readerTool(study.locator('.study-reader'), '参考绘图')).click()
    const index = study.getByLabel('选择参考图')
    const opts = await index.locator('option').allTextContents()
    const choice = opts.findIndex((o) => /Figure 2.+第 6 页/i.test(o))
    console.log('figures', opts.slice(0, 4))
    expect(choice).toBeGreaterThanOrEqual(0)
    await index.selectOption({ index: choice })
    await expect(study.getByText('正在匹配图注与原图…')).toHaveCount(0)
    await shot(label + '-caption')
    await button('用项目数据绘图').click()
    await choose(derived, lang)
    const pick = async (field: string, val: string) => dialog.getByLabel(field, { exact: true }).selectOption(val)
    await expect(dialog.getByRole('combobox', { name: '图形类型', exact: true })).toHaveValue(
      trend ? 'scatter' : 'mean',
      { timeout: 4000 },
    )
    await pick('绘图横轴', trend ? 'WatrCont' : 'Shrub')
    await pick('绘图纵轴', 'Shannon')
    if (trend) {
      await pick('绘图分面', 'Topo')
      await dialog.getByLabel('线性拟合').check()
    } else {
      await pick('绘图分组', 'Topo')
      await expect(dialog.getByRole('combobox', { name: '误差定义', exact: true })).toHaveValue('se')
      await dialog.getByLabel('交换坐标轴').check()
      await dialog.getByLabel('分类顺序', { exact: true }).fill('None,Few,Many')
    }
    await dialog.getByLabel('另存图片').check()
    await dialog.locator('summary').filter({ hasText: '轴标题、配色与字号' }).click()
    await dialog
      .getByLabel('图标题', { exact: true })
      .fill(
        trend ? 'Mite diversity along the moisture gradient' : 'Mite diversity by shrub density and microtopography',
      )
    await dialog.getByLabel('X 轴标题').fill(trend ? 'Substrate water content (g/L)' : 'Shrub density')
    await dialog.getByLabel('Y 轴标题').fill('Shannon diversity (ln)')
    await shot(label + '-style')
    await send(label, lang, /^dawn-figure-.*\.png$/)
  }
  await kernel('R', 'cat("R_KEPT",df,chosen,"\\n")')
  await kernel('python', 'print("PY_KEPT",df,chosen,"_dawn_literature_analysis" in globals())')
  const out = await output()
  save('kernel.txt', out)
  expect(out).toContain('R_KEPT 512 512')
  expect(out).toContain('PY_KEPT 513 513 False')
  expect(out).toContain('OOF RMSE')
  // 'None' means no shrubs. Losing this level silently discards 19 real cores.
  expect(out.match(/Complete observations:\s*70\s*\/\s*70/g)).toHaveLength(2)
  expect(out).toMatch(/None\s+Blanket\s+All\s+\S+\s+19\b/)
  expect(out).toContain('OLS Hummock All')
  expect(out).toContain('OLS Blanket All')
  await page.getByLabel('切换脚本', { exact: true }).click()
  await page.locator('.studio-tabs button').first().click()
  await expect(editor).toContainText('existing project script')
  await expect(chat).toHaveValue('请保留当前项目的分析草稿')
  expect(dawn.requests).toHaveLength(requests)
  expect(errors).toEqual([])
  for (const name of inputs)
    expect(readFileSync(join(workspace, name)).equals(readFileSync(join(root!, name)))).toBeTruthy()
  await page.screenshot({ path: info.outputPath('06-return.png') })
})
