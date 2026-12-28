import { expect, test, 在项目里开会话 } from './fixtures.js'
import { PDFDocument } from 'pdf-lib'
import { readerTool } from './study-reader-tools.js'
import { readFileSync, existsSync } from 'node:fs'

test.use({ dawnOptions: { showHome: true, reply: 'The evidence is local [S1].' } })

test('a relevant paper after the first 32 is retrievable, with honest scope and no unselected source', async ({ dawn }, info) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  const entries = Array.from({ length: 40 }, (_, i) => ({
    title: 'Habitat ' + String(i).padStart(3, '0'),
    abstract: i === 39 ? 'Grazing decreased aboveground biomass at 19 sites.' : 'We monitored freshwater insects in small ponds.',
  }))
  await study.getByTestId('study-import').setInputFiles({
    name: 'papers.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([...entries, { title: 'Private', abstract: 'Grazing SECRET_ABSTRACT' }])),
  })
  await expect(study.locator('.study-row-paper')).toHaveCount(41)
  await study.getByRole('searchbox').fill('Habitat')
  await expect(study.locator('.study-row-paper')).toHaveCount(40)
  await button('选择全部').click()
  await button('跨篇提问').click()
  await study.getByLabel('文献提问').fill('放牧如何影响地上生物量？')
  await button('发送问题').click()
  const modal = study.getByRole('dialog', { name: '确认文献模型' })
  await expect(modal).toBeVisible()
  const payload = await modal.locator('pre').textContent()
  console.log('source rank check', { target: payload?.includes('at 19 sites'), outside: payload?.includes('SECRET_ABSTRACT') })
  expect(payload).not.toContain('SECRET_ABSTRACT')
  expect(payload).toContain('Grazing decreased aboveground biomass at 19 sites.')
  await modal.getByText('同意并继续').click()
  await expect(study.locator('.study-messages')).toContainText('The evidence is local')
  await study.locator('.study-turn-sources summary').click()
  await expect(study.locator('.study-turn-sources')).toContainText('本机检索 40 篇')
  await expect(study.locator('.study-turn-sources')).toContainText('本轮提供 32 篇')
  expect(dawn.requests).toHaveLength(1)
  await study.screenshot({ path: info.outputPath('scope.png') })
})

test.describe('screening', () => {
  test.use({ dawnOptions: { showHome: true, reply: JSON.stringify({
    status: 'include', reason: '有独立重复', excerpt: 'Independent plots.', page: 0,
  }) } })
  test('review suggestions, override one, commit together and undo after reopening', async ({ dawn }, info) => {
    const opened = dawn.app.waitForEvent('window')
    await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
    const study = await opened
    const button = (name: string | RegExp) => study.getByRole('button', { name, exact: true })
    await study.getByTestId('study-import').setInputFiles({
      name: 'trials.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(['Alpine', 'Meadow', 'Steppe'].map((title, i) =>
        ({ title, abstract: i === 2 ? 'No controls.' : 'Independent plots.' })))),
    })
    await expect(study.locator('.study-row-paper')).toHaveCount(3)
    await button('选择全部').click()
    await button('专题筛选').click()
    await study.getByLabel('纳入与排除标准').fill('纳入有独立重复的放牧研究')
    await button('AI 初筛未核文献').click()
    await button('同意并继续').click()
    await button('分组核对').click()
    const rows = study.locator('.study-screen-batch article')
    await expect(rows).toHaveCount(2)
    await expect(button(/确认所选决定/)).toBeDisabled()
    await study.getByLabel('建议分组').selectOption('include')
    await button('勾选本组').click()
    await study.getByLabel('决定 Alpine').selectOption('exclude')
    await study.getByLabel('理由 Alpine').fill('')
    await expect(button(/确认所选决定/)).toBeDisabled()
    await study.getByLabel('理由 Alpine').fill('试验处理不符')
    await study.screenshot({ path: info.outputPath('batch.png') })
    await button(/确认所选决定.*2/).click()
    await expect(button(/撤销上批.*2/)).toBeVisible()
    await study.reload()
    await button('选择全部').click()
    await button('专题筛选').click()
    await button(/撤销上批.*2/).click()
    await expect(rows.filter({ hasText: 'Alpine' })).toContainText('试验处理不符')
    await button(/确认撤销整批/).click()
    await expect(study.locator('.study-screen')).toContainText('未核 3 / 3')
    await expect(button(/撤销上批/)).toHaveCount(0)
    expect(dawn.requests).toHaveLength(3)
  })
})

test('link a local sentence while writing without manufacturing a Meta value or an AI decision', async ({ dawn }, info) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const button = (name: string | RegExp) => study.getByRole('button', { name, exact: true })
  const passage = 'Grazing decreased aboveground biomass at 19 sites.'
  await study.getByTestId('study-import').setInputFiles({
    name: 'studies.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([{ title: 'Steppe trial', abstract: passage },
      { title: 'Private', abstract: 'Grazing and biomass outside the selection.' }])),
  })
  await study.getByRole('checkbox', { name: '选择 Steppe trial' }).check()
  await button('综述').click()
  await button('点击开始写作…').first().click()
  const claim = study.getByLabel(/论断正文/).first()
  await claim.fill('放牧会降低地上生物量。')
  const evidence = study.locator('.syn-claim button[aria-expanded]').first()
  if ((await evidence.getAttribute('aria-expanded')) !== 'true') await evidence.click()
  await button('为这句话找原文').click()
  await expect(study.locator('.syn-find-list')).toContainText(passage)
  await expect(study.locator('.syn-find-list')).not.toContainText('Private')
  await study.screenshot({ path: info.outputPath('find.png') })
  await button('确认原句并关联').click()
  const support = study.getByLabel('对本句的支持程度')
  await expect(support).toHaveValue('pending')
  await support.selectOption('supports')
  await expect(evidence).toContainText('已核对')
  await study.reload()
  await button('综述').click()
  await expect(evidence).toContainText('已核对')
  await claim.fill('放牧会提高地上生物量。')
  await expect(evidence).toContainText('待核')
  await button('对照提取').click()
  await expect(study.getByTestId('study-extract')).not.toContainText('已确认 1')
  expect(dawn.requests).toHaveLength(0)
})

test('combine filters on imported exports and choose only results before a discussion', async ({ dawn }, info) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const button = (name: string | RegExp) => study.getByRole('button', { name, exact: true })
  const files = [
    ['steppe.xml', '<xml><records><record><titles><title>Alpine trial</title><secondary-title>Ecology</secondary-title></titles><contributors><authors><author>Chen, J</author></authors></contributors><dates><year>2024</year></dates><abstract>Independent sites.</abstract><keywords><keyword>grassland</keyword></keywords></record></records></xml>'],
    ['sites.nbib', 'PMID- 22\nTI  - Steppe trial\nFAU - Chen, B\nDP  - 2023 Mar\nJT  - Ecology\nAB  - Six quadrats.\nOT  - grassland'],
    ['earlier.enw', '%0 Journal Article\n%T Older observations\n%D 2001\n%A Chen, H\n%X Old sites.\n%J Ecology\n%K grassland'],
    ['rivers.ciw', 'FN Clarivate\nVR 1.0\nPT J\nTI River ecology\nAF Chen, A\nSO Ecology\nPY 2025\nDE grassland\nER\nEF'],
  ] as const
  await study.getByTestId('study-import').setInputFiles(files.map(([name, text]) =>
    ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })))
  const rows = study.locator('.study-row-paper')
  await expect(rows).toHaveCount(4)
  await button('选择全部').click()
  await button('更多筛选').click()
  const filters = study.locator('.study-refine')
  await filters.getByLabel('起始年份').fill('2023')
  await filters.getByLabel('作者').fill('Chen')
  await filters.getByLabel('期刊').fill('Ecology')
  await filters.getByLabel('标签').fill('Grassland')
  await filters.getByLabel('材料').selectOption('abstract')
  await expect(rows).toHaveCount(2)
  await expect(study.locator('.study-bulk')).toContainText('2 篇不在当前结果中')
  await study.screenshot({ path: info.outputPath('filter.png') })
  await button(/只选当前结果 · 2/).click()
  await expect(study.locator('.study-bulk')).toContainText('已选 2')
  await button('清空条件').click()
  await expect(rows).toHaveCount(4)
  await expect(study.getByLabel('选择 Alpine trial')).toBeChecked()
  await expect(study.getByLabel('选择 Steppe trial')).toBeChecked()
  await expect(study.getByLabel('选择 Older observations')).not.toBeChecked()
  await expect(study.getByLabel('选择 River ecology')).not.toBeChecked()
  expect(dawn.requests).toHaveLength(0)
})

test.describe('analysis handoff', () => {
  test.use({ dawnOptions: { showHome: false } })
  test('return to a saved method or plot, prepare a handoff without touching the project draft', async ({ dawn }, info) => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([500, 660])
    page.drawText('Grassland biomass across plots.', { x: 48, y: 555, size: 14 })
    page.drawLine({ start: { x: 50, y: 382 }, end: { x: 165, y: 405 } })
    await 在项目里开会话(dawn.page)
    const main = dawn.page.locator('main.main textarea.composer-field')
    await main.fill('分析草稿不可发送')
    const opened = dawn.app.waitForEvent('window')
    await dawn.page.evaluate(() => window.literatureHost!.open())
    const study = await opened
    await study.getByTestId('study-import').setInputFiles({
      name: 'biomass.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
    })
    const reader = study.locator('.study-reader')
    const sheet = reader.locator('.pdf-page[data-page="1"]')
    await expect(sheet.locator('canvas[data-rendered=true]')).toBeInViewport()
    await sheet.locator('.pdf-text-layer span').filter({ hasText: 'Grassland biomass' }).first().evaluate(node => {
      const r = document.createRange()
      r.selectNodeContents(node)
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(r)
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    })
    await reader.getByRole('button', { name: '更多选区操作' }).click()
    await reader.getByRole('button', { name: '存为方法' }).click()
    await expect(sheet.locator('.pdf-annotation-underline').first()).toBeVisible()
    await (await readerTool(reader, '框选图表或公式')).click()
    const box = (await sheet.locator('.pdf-region-selector').boundingBox())!
    await study.mouse.move(box.x + 20, box.y + box.height * .36)
    await study.mouse.down()
    await study.mouse.move(box.x + box.width * .55, box.y + box.height * .48, { steps: 5 })
    await study.mouse.up()
    await reader.getByLabel('图号与图注').fill('图 1 · 样地')
    await reader.getByRole('button', { name: '收藏图表' }).click()
    await expect(sheet.locator('.pdf-annotation-underline')).toHaveCount(2)
    await study.getByText('摘录与笔记', { exact: true }).click()
    const book = study.locator('.study-book')
    await expect(book.locator('article')).toHaveCount(2)
    await book.locator('article').filter({ hasText: 'Grassland biomass' }).getByRole('button', { name: '编辑', exact: true }).click()
    const edit = study.getByRole('dialog', { name: '编辑摘录' })
    await edit.getByLabel('我的笔记').fill('按样地分层拟合')
    await edit.getByRole('button', { name: '保存', exact: true }).click()
    await expect(book).toContainText('按样地分层拟合')
    await book.getByLabel('类型').selectOption('figure')
    await expect(book.locator('article')).toHaveCount(1)
    await book.getByRole('button', { name: /放大图表/ }).click()
    await expect(study.getByRole('dialog', { name: '图 1 · 样地' }).getByRole('img')).toBeVisible()
    await study.keyboard.press('Escape')
    await book.getByLabel('类型').selectOption('')
    await study.screenshot({ path: info.outputPath('notebook.png') })
    for (const [label, plan, text] of [['用我的数据分析', 'method', 'Grassland biomass'], ['用我的数据绘图', 'figure', '图 1 · 样地']] as const) {
      await book.getByRole('button', { name: label }).click()
      const dialog = study.getByRole('dialog', { name: '在 IDE 旁看' })
      await expect(dialog.locator('select').first()).toHaveValue(plan)
      await expect(dialog).toContainText(text)
      await study.keyboard.press('Escape')
    }
    await study.getByText('全部文献', { exact: true }).first().click()
    await study.getByRole('searchbox').fill('按样地分层')
    await expect(study.locator('.study-row-paper')).toHaveCount(0)
    await study.getByLabel('同时查找摘录和笔记').check()
    const match = study.locator('.study-hit').filter({ hasText: '按样地分层' })
    await expect(match).toHaveCount(1)
    await match.click()
    await expect(reader.locator('.pdf-evidence-match').first()).toBeInViewport()
    await expect(main).toHaveValue('分析草稿不可发送')
    expect(dawn.requests).toHaveLength(0)
  })
})

test('inspect decisions, restrict the pending list and export the human screening record without AI', async ({ dawn }, info) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const button = (name: string | RegExp) => study.getByRole('button', { name, exact: true })
  const papers = ['Meadow trial', 'Alpine trial', 'River survey', 'Steppe trial', 'Insect counts'].map((title, i) =>
    ({ title, tags: [i === 2 || i === 4 ? '监测' : '围栏'], abstract: 'Samples from field plots.' }))
  await study.getByTestId('study-import').setInputFiles({
    name: 'field.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(papers)),
  })
  await expect(study.locator('.study-row-paper')).toHaveCount(5)
  await button('选择全部').click()
  await button('专题筛选').click()
  const list = study.locator('.study-screen-list')
  for (const title of ['Meadow trial', 'Alpine trial', 'River survey']) {
    await list.getByRole('button', { name: new RegExp(title) }).click()
    if (title === 'River survey') await study.getByLabel('人工筛选理由').fill('无对照')
    await study.locator('.study-screen-detail').getByRole('button', { name: title === 'River survey' ? '排除' : '纳入', exact: true }).click()
  }
  await button('筛选记录').click()
  await button(/标签 · 围栏.*2\/2.*0\/1.*未核 1/).click()
  await expect(list.getByRole('button')).toHaveCount(1)
  await expect(list).toContainText('Steppe trial')
  await study.screenshot({ path: info.outputPath('signals.png') })
  const path = info.outputPath('decisions.csv')
  await dawn.app.evaluate(({ BrowserWindow }, target) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('study.html'))
    if (!win) throw Error('No literature window')
    win.webContents.session.once('will-download', (_event, item) => item.setSavePath(target))
  }, path)
  await button('导出所选文献决定 CSV').click()
  await expect.poll(() => existsSync(path) && readFileSync(path).length > 0).toBe(true)
  const rows = readFileSync(path, 'utf8').split('\r\n')
  expect(rows).toHaveLength(6)
  expect(rows.filter(row => row.includes('"未核"'))).toHaveLength(2)
  expect(rows.find(row => row.includes('River survey'))).toContain('"排除","无对照"')
  expect(dawn.requests).toHaveLength(0)
})
