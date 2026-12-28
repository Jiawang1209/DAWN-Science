import { readerTool } from './study-reader-tools.js'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { test, expect, type DawnFixture } from './fixtures.js'
test.use({ dawnOptions: { showHome: true, fakeOpenAlex: true, fakeCrossref: true, reply: 'biomass 3.25' } })
async function openStudy(dawn: DawnFixture) {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  await expect(study.locator('.study-library')).toBeVisible()
  return study
}
async function createPaper(title: string, doi: string, lines: string[]) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(title)
  const page = pdf.addPage([600, 760])
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const render = (text: string, y: number, size: number) => page.drawText(text, { font, size, x: 37, y })
  render(title, 700, 20)
  render('doi:10.2000/' + doi, 660, 12)
  lines.forEach((line, i) => render(line, 610 - i * 44, /^(Methods|Results|References)$/.test(line) ? 16 : 12))
  return { name: doi + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }
}
test('chapter search, a research question, an auditable reference graph and a linked supplement survive restart', async ({
  dawn,
}, info) => {
  const study = await openStudy(dawn)
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  const a = await createPaper('Biomass under grazing', 'a', [
    'Methods',
    'We assessed biomass in twelve plots [1].',
    'Results',
    'Dry biomass fell by 1.25 percent.',
    'References',
    '[1] Li. Sampling grasslands. 2021. 10.2000/b',
    '[2] Xu. Plant production. 2010. 10.2000/missing',
  ])
  const b = await createPaper('Sampling grasslands', 'b', [
    'Methods',
    'We measured biomass twice.',
    'References',
    '[1] Xu. Plant production. 2010. 10.2000/missing',
  ])
  const c = await createPaper('Supplementary plot data', 'c', [
    'Discussion',
    'Future studies should quantify uncertainty.',
  ])
  await study.getByTestId('study-import').setInputFiles([a, b, c])
  await expect(study.locator('.study-row-paper')).toHaveCount(3)
  await button('研究探索').click()
  await button('仅看局限与展望').click()
  await expect(study.locator('.ex-entry')).toHaveCount(1)
  await expect(study.locator('.ex-entry')).toContainText('Future studies should quantify')
  await button('仅看局限与展望').click()
  await study.getByLabel('论文章节').selectOption('methods')
  await study.getByLabel('检索正文').fill('biomass')
  const hits = study.locator('.ex-entry')
  await expect(hits).toHaveCount(2)
  await expect(study.locator('.ex-scroll')).not.toContainText('fell by')
  await study.screenshot({ path: info.outputPath('passages.png') })
  await hits.filter({ hasText: 'twelve plots' }).getByText('由此提出问题').click()
  await study.getByLabel('问题标题').fill('样地重复如何改变估计？')
  await button('补充原文').click()
  await study.getByLabel('线索用途').selectOption('challenge')
  await hits.filter({ hasText: 'measured biomass' }).getByText('关联当前问题').click()
  await button('研究问题').click()
  await expect(hits).toHaveCount(2)
  await study.screenshot({ path: info.outputPath('question.png') })
  await button('更多工具').click()
  await button('引文网络').click()
  await study.locator('.ex-pick').filter({ hasText: 'Biomass under grazing' }).click()
  await expect(study.getByText(/共同引用待补 · 1/)).toBeVisible()
  await expect(study.locator('.ex-chart')).toContainText('Sampling grasslands')
  await button('关联补充材料或论文').click()
  await study.getByLabel('关联文献', { exact: true }).selectOption({ label: 'Supplementary plot data' })
  await button('保存关系').click()
  await expect(study.locator('.ex-chart')).toContainText('补充材料')
  await study.screenshot({ path: info.outputPath('reference-network.png') })
  await study.getByText(/共同引用待补 · 1/).click()
  await expect(study.locator('summary')).toContainText('10.2000/missing')
  await study.close()
  const again = await openStudy(dawn)
  await again.getByRole('button', { name: '研究探索' }).click()
  await again.getByRole('button', { name: '研究问题', exact: true }).click()
  await expect(again.locator('.ex-entry')).toHaveCount(2)
  await expect(again.getByLabel('问题标题')).toHaveValue('样地重复如何改变估计？')
  await again.getByRole('button', { name: '更多工具' }).click()
  await again.getByRole('button', { name: '引文网络' }).click()
  await again.locator('.ex-pick').filter({ hasText: 'Biomass under grazing' }).click()
  await expect(again.locator('.ex-chart')).toContainText('补充材料')
  await again
    .getByRole('button', { name: /正文引用处/ })
    .first()
    .click()
  await expect(again.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
  expect(dawn.requests).toHaveLength(0)
  expect(dawn.openalex!.requests).toHaveLength(0)
  expect(dawn.crossref!.requests).toHaveLength(0)
})
test('saved searches stay manual by default, do not repeat hits and can import one result', async ({ dawn }, info) => {
  const study = await openStudy(dawn)
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  await button('研究探索').click()
  await button('更多工具').click()
  await button('课题跟踪').click()
  await study.getByLabel('跟踪关键词').fill('soil diversity')
  await button('保存跟踪').click()
  await expect(study.getByText('自动更新', { exact: false })).toBeVisible()
  expect(dawn.openalex!.requests).toHaveLength(0)
  await button('立即更新').click()
  await expect(study.locator('.ex-entry').first()).toBeVisible()
  const count = await study.locator('.ex-entry').count()
  await button('立即更新').click()
  await expect(study.getByText(/上次新增 0 /)).toBeVisible()
  await expect(study.locator('.ex-entry')).toHaveCount(count)
  await study.screenshot({ path: info.outputPath('tracking.png') })
  await button('忽略此条').first().click()
  await expect(study.locator('.ex-entry')).toHaveCount(count - 1)
  await study.getByRole('button', { name: /查看已忽略/ }).click()
  await button('恢复候选').click()
  await study.getByRole('button', { name: /返回待筛/ }).click()
  await button('收录题录').first().click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  expect(dawn.openalex!.requests).toHaveLength(2)
  expect(dawn.requests).toHaveLength(0)
})
test('terminology is local and only matching glossary entries travel with translation', async ({ dawn }, info) => {
  const study = await openStudy(dawn)
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  await button('研究探索').click()
  await button('更多工具').click()
  await button('术语校对').click()
  for (const [en, zh] of [
    ['biomass', '生物量'],
    ['undisclosed research term', '未提到的术语'],
  ]) {
    await study.getByLabel('中文术语', { exact: true }).fill(zh!)
    await study.getByLabel('英文术语', { exact: true }).fill(en!)
    await button('添加术语').click()
  }
  const paper = await createPaper('Biomass -1.25', 'translation', ['Observed biomass fell by 2.5 percent.'])
  await study.getByTestId('study-import').setInputFiles(paper)
  await expect(study.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
  await (await readerTool(study.locator('.study-reader'), '译文')).click()
  await study
    .locator('.study-reader-pairs article')
    .filter({ hasText: 'Observed biomass' })
    .getByRole('button', { name: '翻译本段' })
    .click()
  await button('同意并继续').click()
  await expect.poll(() => dawn.requests.length).toBeGreaterThan(0)
  await expect(study.getByText('biomass 3.25', { exact: true }).first()).toBeVisible()
  await button('研究探索').click()
  await expect(study.getByText(/请核对数值与符号/).first()).toBeVisible()
  await study.screenshot({ path: info.outputPath('translation-check.png') })
  const payload = JSON.stringify(dawn.requests)
  expect(payload).toContain('生物量')
  expect(payload).not.toContain('未提到的术语')
})
