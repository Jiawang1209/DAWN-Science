import { readerTool } from './study-reader-tools.js'
import { expect, test } from './fixtures.js'
import { resolve } from 'node:path'

test.use({ dawnOptions: { showHome: true, reply: 'Only measured plots [S1].' } })

async function surveyFile(title: string) {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle(title)
  pdf.addPage([480, 620]).drawText(title + ' field measurements', { x: 36, y: 540, size: 14 })
  return { name: title + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }
}

test('missing PDF keeps indexed text, summary, notes and mind map reachable from the reader', async ({ dawn }) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const reader = study.locator('.study-reader')
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  await study.getByTestId('study-import').setInputFiles(await surveyFile('Alpine grassland'))
  await expect(reader.locator('canvas[data-rendered=true]')).toBeVisible()
  await (await readerTool(reader, '总结')).click()
  await study.locator('.study-summary textarea').fill('核对样地面积')
  await button('文献库').click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  // Simulate a partial restore of this isolated test library, retaining the index.
  await study.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('dawn-study-library')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('files', 'readwrite')
      tx.objectStore('files').clear()
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  }))
  await study.reload()
  await study.locator('.study-row-paper').getByRole('button', { name: '精读' }).click()
  await expect(study.getByRole('alert')).toContainText('找不到附件')
  await expect(reader.locator('.study-reader-fallback')).toContainText('Alpine grassland field measurements')
  await (await readerTool(reader, '总结')).click()
  await expect(study.locator('.study-summary textarea')).toHaveValue('核对样地面积')
  await (await readerTool(reader, /^摘录/)).click()
  await expect(study.locator('.study-book')).toBeVisible()
  await (await readerTool(reader, '阅读导图')).click()
  await expect(button('返回精读')).toBeVisible()
  expect(dawn.requests).toHaveLength(0)
})

test('translation from the comparison pane shows its own notebook and keeps the primary paper in place', async ({ dawn }) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const readers = study.locator('.study-reader')
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  for (const title of ['Wetland survey', 'Alpine grassland']) {
    await study.getByTestId('study-import').setInputFiles(await surveyFile(title))
    await expect(readers.locator('.pdf-text-layer')).toContainText(title)
  }
  await (await readerTool(readers.first(), '对照阅读')).click()
  await study.getByLabel('对照文献').selectOption({ label: 'Wetland survey' })
  await readers.nth(1).locator('.pdf-text-layer span').filter({ hasText: 'Wetland survey' }).first().evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await button('翻译').click()
  await study.getByRole('dialog', { name: '确认文献模型' }).getByText('同意并继续').click()
  await expect(study.locator('.study-book')).toContainText('Only measured plots')
  await expect(study.locator('.study-book .study-source')).toContainText('Wetland survey')
  await expect(readers.first().locator('.pdf-text-layer')).toContainText('Alpine grassland')
  await button('结束对照').click()
  await expect(study.locator('.study-book')).toHaveCount(0)
  await (await readerTool(readers, /^摘录\s*0$/)).click()
  await expect(study.locator('.study-book')).not.toContainText('Wetland survey')
  expect(dawn.requests).toHaveLength(1)
})

test('local collection persists, scopes sources, asks explicitly and compares two panes', async ({ dawn }, info) => {
  const { app, page } = dawn
  const open = async () => {
    const event = app.waitForEvent('window')
    await page.getByRole('button', { name: '文献模式', exact: true }).click()
    const study = await event
    await expect(study.locator('.study-library')).toBeVisible()
    return study
  }
  const study = await open()
  const errors: string[] = []
  study.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  await study.screenshot({ path: info.outputPath('empty.png') })
  await study.getByTestId('study-import').setInputFiles({
    name: 'collection.bib',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      '@article{grass,title={Grassland production and herbivory},author={Li and Zhang},year={2024},abstract={Sensitive article outside selection},doi={10.1111/grass}}\n@article{dry,title={Soil respiration across sites},author={Liu},year={2025}}',
    ),
  })
  await expect(study.locator('.study-row-paper')).toHaveCount(2)
  await study.getByRole('checkbox', { name: '选择 Grassland production and herbivory' }).check()
  await button('新建专题').click()
  await study.getByLabel('专题名称').fill('草地利用强度')
  await button('创建专题').click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  await button('纳入').click()
  await expect(button('撤销决定')).toBeVisible()
  await study.locator('.study-sidebar').getByRole('button', { name: /全部文献/ }).click()
  await study.getByTestId('study-import').setInputFiles(resolve('website/examples/biomass/Grassland-biomass.pdf'))
  await expect(study.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
  await study.screenshot({ path: info.outputPath('read.png') })
  await study.getByLabel('文献提问').fill('Which plots were measured?')
  await button('发送问题').click()
  const modal = study.getByRole('dialog', { name: '确认文献模型' })
  await expect(modal).toBeVisible()
  expect(dawn.requests.length).toBe(0)
  await modal.getByText('同意并继续').click()
  await expect(study.locator('.study-messages')).toContainText('Only measured plots', { timeout: 20000 })
  expect(dawn.requests.length).toBe(1)
  expect(JSON.stringify(dawn.requests)).not.toContain('Sensitive article')
  await button('存为 AI 笔记').click()
  await (await readerTool(study.locator('.study-reader'), '对照阅读')).click()
  await study.getByLabel('对照文献').selectOption({ label: '同文分屏' })
  await expect(study.locator('.study-reader')).toHaveCount(2)
  await expect(study.locator('.study-reader').nth(1).locator('canvas[data-rendered=true]').first()).toBeVisible()
  await study.screenshot({ path: info.outputPath('compare.png') })
  await button('结束对照').click()
  await button('文献库').click()
  await expect(study.locator('.study-row-paper')).toHaveCount(3)
  await study.screenshot({ path: info.outputPath('library.png') })
  await study.getByRole('searchbox').fill('biomass')
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  expect(errors).toEqual([])
  await study.close()
  const reopened = await open()
  await expect(reopened.locator('.study-row-paper')).toHaveCount(3)
  await reopened.getByText('草地利用强度', { exact: true }).click()
  await expect(reopened.locator('.study-row-paper')).toHaveCount(1)
  await expect(reopened.getByText('撤销决定')).toBeVisible()
  await reopened.locator('.study-navlist').getByText('摘录与笔记').click()
  await expect(reopened.locator('.study-book')).toContainText('Only measured plots')
  await reopened.locator('.study-source').click()
  await expect(reopened.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
  await expect(reopened.locator('.study-messages')).toContainText('Only measured plots')
})

test('scanned text remains searchable after closing the window, without opening the source again', async ({ dawn }) => {
  test.skip(process.platform !== 'darwin', 'macOS local OCR')
  const { createRequire } = await import('node:module')
  const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas') as typeof import('@napi-rs/canvas')
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const canvas = createCanvas(1200, 1600)
  const context = canvas.getContext('2d')
  context.fillStyle = 'white'
  context.fillRect(0, 0, 1200, 1600)
  context.fillStyle = 'black'
  context.font = '44px Arial'
  context.fillText('SCANNED STUDY', 70, 140)
  context.fillText('Effect = -1.25', 70, 260)
  const image = await doc.embedPng(canvas.toBuffer('image/png'))
  doc.addPage([600, 800]).drawImage(image, { x: 0, y: 0, width: 600, height: 800 })
  const scanned = { name: 'field-notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
  const open = async () => {
    const event = dawn.app.waitForEvent('window')
    await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
    return event
  }
  const study = await open()
  await study.getByTestId('study-import').setInputFiles(scanned)
  await expect(study.locator('.study-reader')).toBeVisible()
  await study.getByRole('button', { name: '文献库', exact: true }).click()
  await expect(study.locator('.study-row-paper')).toContainText('0 / 1')
  await study.getByText('本机 OCR 空白及少字页').click()
  await expect(study.locator('.study-detail')).toContainText('1 / 1 页可检索', { timeout: 25000 })
  await expect(study.locator('.study-job')).toHaveCount(0)
  await study.close()
  const again = await open()
  await again.getByRole('searchbox').fill('SCANNED STUDY')
  await expect(again.locator('.study-row-paper')).toHaveCount(1)
  await expect(again.locator('.study-detail')).toContainText('SCANNED STUDY')
  await again.getByTestId('study-import').setInputFiles(scanned)
  await expect(again.locator('.study-reader')).toBeVisible()
  await again.getByRole('button', { name: '文献库', exact: true }).click()
  await expect(again.locator('.study-row-paper')).toHaveCount(1)
  await expect(again.locator('.study-detail')).toContainText('OCR 1')
  expect(dawn.requests).toHaveLength(0)
})

test('a multi-paper question uses the selected abstracts and a later method handoff is staged, not sent', async ({
  dawn,
}, info) => {
  const { 在项目里开会话 } = await import('./fixtures.js')
  const { app, page } = dawn
  await page.getByRole('button', { name: '进入工作台', exact: true }).click()
  await 在项目里开会话(page)
  const draft = page.locator('.conversation .composer textarea')
  await draft.fill('继续原始数据分析')
  const next = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await next
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  const article = (name: string, abstract: string) => ({ title: name, abstract, year: 2024 })
  const rows = [
    article('P1', 'Twice in 2024 on grazed plots'),
    article('P2', 'Four times in 2024'),
    article('P3', 'Protected outside scope'),
  ]
  await study
    .getByTestId('study-import')
    .setInputFiles({ name: 'all.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rows)) })
  for (const name of ['P1', 'P2']) await study.getByRole('checkbox', { name: '选择 ' + name, exact: true }).check()
  await button('跨篇提问').click()
  await expect(study.getByLabel('材料范围', { exact: true })).toHaveValue('multi')
  await study.getByLabel('文献提问').fill('分别采样几次？')
  await button('发送问题').click()
  await button('同意并继续').click()
  await expect(study.locator('.study-messages')).toContainText('Only measured plots')
  const payload = JSON.stringify(dawn.requests.at(-1))
  expect(payload).toContain(rows[0]!.abstract)
  expect(payload).toContain(rows[1]!.abstract)
  expect(payload).not.toContain(rows[2]!.abstract)
  expect(payload).not.toContain('继续原始数据分析')
  await (await readerTool(study.locator('.study-reader'), '总结')).click()
  await study.locator('.study-summary textarea').fill('原研究分组方法待核')
  await button('带入分析').click()
  const dialog = study.getByRole('dialog')
  await dialog.locator('select').selectOption('method')
  await dialog.getByLabel('项目中对应的数据列').fill('site, year, biomass')
  await study.screenshot({ path: info.outputPath('method.png') })
  await button('添加文献参考').click()
  await expect(dialog).toHaveCount(0)
  await expect(draft).toHaveValue('继续原始数据分析')
  await page.getByRole('button', { name: '文献参考 1' }).click()
  await expect(page.locator('.lit-inbox')).toContainText('site, year, biomass')
  expect(dawn.requests).toHaveLength(1)
})

test('repeat imports preserve screening and let the reader compare conflicting editions', async ({ dawn }) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const record = { title: 'Grazing response', doi: '10.1200/grazing', year: 2026 }
  const add = (data: (typeof record)[]) =>
    study
      .getByTestId('study-import')
      .setInputFiles({ name: 'records.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  const rows = study.locator('.study-row-paper')
  await add([record])
  await expect(rows).toHaveCount(1)
  await study.getByRole('button', { name: '纳入', exact: true }).click()
  await add([{ ...record, title: 'Grazing response (revised)' }, record, record])
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: '纳入' })).toHaveCount(1)
  await study.locator('.study-navlist').getByText('疑似重复').click()
  await expect(rows).toHaveCount(2)
  await rows.filter({ hasText: '(revised)' }).getByText('Grazing response (revised)', { exact: true }).click()
  await study.getByRole('button', { name: /核对 · Grazing response/ }).click()
  await expect(study.getByRole('button', { name: '撤销决定', exact: true })).toBeVisible()
})
