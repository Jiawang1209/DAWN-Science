import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import JSZip from 'jszip'
import { expect, test } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })

test('groups shared controls, links conflicting values, and downloads editable Word and PowerPoint with verified citations', async ({
  dawn,
}, info) => {
  const { app, page, workspace, dir } = dawn
  const files: string[] = []
  const titles = ['Trial A', 'Trial B']
  const quote = (title: string) => title + ' treatment changed biomass.'
  for (const title of titles) {
    const pdf = await PDFDocument.create()
    pdf.setTitle(title)
    const font = await pdf.embedFont(StandardFonts.Helvetica)
    pdf.addPage([440, 600]).drawText(quote(title), { x: 20, y: 500, font, size: 14 })
    const path = join(workspace, title + '.pdf')
    writeFileSync(path, await pdf.save())
    files.push(path)
  }
  const ready = app.waitForEvent('window')
  await page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await ready
  const errors: string[] = []
  study.on('pageerror', (error) => errors.push(error.message))
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  const navigation = study.getByRole('navigation', { name: '文献导航', exact: true })
  const mode = (name: string) => navigation.getByRole('button', { name, exact: true })
  const download = async (name: string, file: string) => {
    const path = join(dir, file)
    await app.evaluate(({ BrowserWindow }, target) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('study.html'))
      if (!win) throw Error('No study window')
      win.webContents.session.once('will-download', (_event, item) => item.setSavePath(target))
    }, path)
    await button(name).click()
    await expect.poll(() => existsSync(path) && readFileSync(path).length > 0).toBe(true)
    return readFileSync(path)
  }
  await study.getByTestId('study-import').setInputFiles(files)
  await expect(study.locator('.study-row-paper')).toHaveCount(2)
  await mode('对照提取').click()
  await study.getByLabel('研究问题', { exact: true }).fill('草地生产力如何变化？')
  for (const title of titles) {
    await button(title + ' · 主要结果 · 待提取').click()
    await study.getByLabel('原文短摘').fill(quote(title))
    await study.getByLabel('提取值').fill(title === 'Trial A' ? '−1.25' : '1.25')
    await button('确认取值').click()
    await expect(button(title + ' · 主要结果 · 已确认')).toBeVisible()
  }
  await button('表格工具').click()
  await button('研究分组与差异').click()
  const dialog = study.getByRole('dialog', { name: '研究分组与差异' })
  for (const title of titles) {
    await dialog.getByLabel('研究编号 · ' + title).fill('trial-1')
    await dialog.getByLabel('处理组 · ' + title).fill(title)
    await dialog.getByLabel('对照编号 · ' + title).fill('CK')
    await dialog.getByLabel('选择证据 · ' + title).check()
  }
  await expect(dialog.getByText('共享对照', { exact: true }).filter({ visible: true })).toHaveCount(2)
  await expect(dialog.locator('.syn-summary')).toContainText('研究内多值 1')
  const csv = (await download('独立研究 CSV', 'studies.csv')).toString('utf8')
  expect(csv.split('\r\n')).toHaveLength(6)
  expect(csv).toContain('多种取值')
  const line = '两组共用对照，效应方向不同。'
  await dialog.getByLabel('新论断', { exact: true }).fill(line)
  await button('加入综述 (2)').click()
  await expect(dialog.getByRole('status')).toContainText('已关联到综述')
  await study.screenshot({ path: info.outputPath('study-comparison.png') })
  await dialog.getByRole('button', { name: '关闭' }).click()
  await mode('综述').click()
  await expect(study.getByLabel('论断正文 1')).toHaveValue(line)
  await study.locator('.syn-claim button[aria-expanded]').first().click()
  const verdicts = study.getByLabel('对本句的支持程度')
  await expect(verdicts).toHaveCount(2)
  for (const verdict of await verdicts.all()) await verdict.selectOption('supports')
  await button('导出').click()
  await button('论文与组会').click()
  const modal = study.getByRole('dialog', { name: '论文与组会' })
  await modal.getByLabel('引文样式').selectOption('author-year')
  await modal.getByLabel('仅含全部依据支持的论断').check()
  await modal.getByLabel('附原句到文末及讲稿').check()
  await expect(modal).toContainText('已分组研究 1')
  await study.screenshot({ path: info.outputPath('study-publish.png') })
  const docx = await JSZip.loadAsync(await download('论文 Word', 'draft.docx'))
  const word = await docx.file('word/document.xml')!.async('string')
  expect(word).toContain(line)
  expect(word).toContain('参考文献')
  expect(word).toContain(quote('Trial B'))
  const deck = await JSZip.loadAsync(await download('组会 PPTX', 'meeting.pptx'))
  expect(await deck.file('ppt/slides/slide2.xml')!.async('string')).toContain(line)
  expect(await deck.file('ppt/notesSlides/notesSlide2.xml')!.async('string')).toContain(quote('Trial A'))
  expect(docx.file('customXml/item1.xml')).toBeNull()
  await modal.locator('.syn-style summary').click()
  const custom =
    '<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" class="in-text"><info><title>Trial CSL</title><id>local</id></info><citation><layout prefix="((" suffix="))" delimiter="; "><text variable="title"/></layout></citation><bibliography><layout><text variable="title" prefix="Journal: "/></layout></bibliography></style>'
  await modal
    .getByLabel('选择 CSL 文件')
    .setInputFiles({ name: 'trial.csl', mimeType: 'application/xml', buffer: Buffer.from(custom) })
  await expect(modal.locator('.syn-manuscript')).toContainText('Journal: Trial A')
  await expect(modal.locator('.syn-manuscript')).toContainText('((Trial ')
  await modal.getByLabel('Word 动态引文与参考文献域').check()
  await study.screenshot({ path: info.outputPath('study-csl.png') })
  const bibliography = (await download('Word 题录 XML', 'DAWN-Sources.xml')).toString('utf8')
  expect(bibliography).toContain('<b:Sources')
  expect(bibliography).toContain('Trial A')
  expect(bibliography).not.toContain(quote('Trial A'))
  const dynamic = await JSZip.loadAsync(await download('论文 Word', 'fields.docx'))
  expect(await dynamic.file('word/document.xml')!.async('string')).toContain('CITATION DAWN')
  expect(await dynamic.file('customXml/item1.xml')!.async('string')).toContain('Trial B')
  await button('返回修改').click()
  await button('写作工具').click()
  await button('写作计划与核查').click()
  const plan = study.getByRole('dialog', { name: '写作计划与核查' })
  await plan.getByLabel('写作需求').fill('区分共享对照和独立研究。')
  await button('确认需求与大纲').click()
  await plan.getByLabel('核查记录').fill('已核原句及处理分组。')
  await button('记录本次核查').click()
  await expect(button('当前版本已核查')).toBeDisabled()
  await button('返回写作').click()
  await expect(study.getByText('已记录核查')).toBeVisible()
  await button('研究分组与差异').click()
  await dialog.getByLabel('对照编号 · Trial B').fill('other')
  await dialog.getByRole('button', { name: '关闭' }).click()
  await expect(study.getByText('已核对论断 0 / 1')).toBeVisible()
  await expect(study.getByText('改动后需复核')).toBeVisible()
  // Review an independently edited Word paragraph, never a cached field result.
  const updated = '两组共享同一对照，方向仍需分别报告。'
  const xml = await dynamic.file('word/document.xml')!.async('string')
  expect(xml).toContain('DSW_')
  dynamic.file('word/document.xml', xml.replace(line, updated))
  await button('导出').click()
  await button('论文与组会').click()
  await modal.locator('.syn-word-compare summary').click()
  await modal.getByLabel('选择 Word 修订稿').setInputFiles({
    name: 'review.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: await dynamic.generateAsync({ type: 'nodebuffer' }),
  })
  await expect(modal.locator('.syn-word-list')).toContainText(updated)
  await expect(modal.locator('.syn-manuscript')).toContainText(line)
  await modal.getByLabel(/采纳正文/).check()
  await study.screenshot({ path: info.outputPath('word-revisions.png') })
  await button('采纳并重置依据判定 · 1').click()
  await expect(modal.locator('.syn-manuscript')).toContainText(updated)
  await button('返回修改').click()
  await expect(study.getByText('已核对论断 0 / 1')).toBeVisible()
  expect(errors).toEqual([])
  await expect(page.locator('.app-home')).toBeVisible()
})
