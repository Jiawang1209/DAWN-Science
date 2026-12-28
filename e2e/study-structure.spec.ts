import { readerTool } from './study-reader-tools.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, test } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })

test('paper structure keeps columns, corrected tables and equation evidence anchored to the original PDF', async ({
  dawn,
}, info) => {
  const source = join(dawn.workspace, 'structure.pdf')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= 3; i++) {
    const sheet = doc.addPage([600, 800])
    const line = (text: string, x: number, y: number, size = 11) => sheet.drawText(text, { font, x, y, size })
    line('Ecology journal ' + i, 50, 764)
    line(String(i), 300, 25)
    line(['1. Introduction', '2. Methods', '3. Results'][i - 1]!, 50, 675, 16)
    line('Soil moisture increased.', 50, 638)
    line('Sites were compared.', 50, 623)
    line('We weighed samples.', 310, 638)
    line('Dry mass was stable.', 310, 623)
    if (i === 2) {
      line('Table 1. Dry mass', 50, 512)
      const grid = [
        ['Plot', 'Mass', 'Cover'],
        ['North', '-1.25', '5%'],
        ['South', '2.71', '8%'],
      ]
      grid.forEach((row, r) => row.forEach((value, c) => line(value, 50 + c * 220, 475 - r * 18)))
      line('y = ax + b (1)', 110, 350)
    }
  }
  const original = Buffer.from(await doc.save())
  writeFileSync(source, original)
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const errors: string[] = []
  study.on('pageerror', (e) => errors.push(e.message))
  await study.getByTestId('study-import').setInputFiles(source)
  const reader = study.locator('.study-reader')
  const button = (name: string) => reader.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
  const panel = reader.getByRole('region', { name: '文献结构' })
  const page = reader.getByRole('spinbutton', { name: 'PDF 页码' })
  await expect(reader.locator('.pdf-page[data-page="1"] canvas[data-rendered=true]')).toBeVisible()
  await (await readerTool(reader, '结构')).click()
  await expect(panel).toContainText('2 栏')
  await expect(panel).toContainText('已分离的页眉页脚')
  await button('2. Methods').click()
  await expect(page).toHaveValue('2')
  await button('句子').click()
  await panel.getByLabel('筛选章节').selectOption('methods')
  await expect(panel.locator('article p')).toHaveText([
    'Soil moisture increased.',
    'Sites were compared.',
    'We weighed samples.',
    'Dry mass was stable.',
  ])
  await button('表格').click()
  await button('对照核查').click()
  const mass = panel.getByLabel('行 2 列 2')
  await expect(mass).toHaveValue('-1.25')
  await expect(button('导出 CSV')).toBeDisabled()
  await mass.fill('-1.26')
  await panel.getByRole('checkbox').check()
  await button('存为摘录').click()
  await expect(button('已存为摘录')).toBeVisible()
  await study.screenshot({ path: info.outputPath('study-structure.png') })
  await button('‹ 返回列表').click()
  await button('查看校订版').click()
  await expect(mass).toHaveValue('-1.26')
  await button('‹ 返回列表').click()
  await button('公式').click()
  await button('对照核查').click()
  await expect(panel.getByLabel('公式文本')).toHaveValue('y = ax + b (1)')
  await button('校正本页').click()
  const editor = reader.getByRole('textbox', { name: '校正本页文字' })
  await editor.fill('2. Methods\n\nReplacement text.\n\nz = x + y')
  await button('采用这版文字').click()
  await (await readerTool(reader, '结构')).click()
  await button('公式').click()
  await expect(panel).toContainText('z = x + y')
  await expect(panel).not.toContainText('y = ax')
  expect(readFileSync(source)).toEqual(original)
  expect(errors).toEqual([])
})

test('local OCR and subsequent manual correction refresh the section and sentence index', async ({ dawn }, info) => {
  test.skip(process.platform !== 'darwin', 'Requires macOS Vision')
  const { createRequire } = await import('node:module')
  const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas') as typeof import('@napi-rs/canvas')
  const doc = await PDFDocument.create()
  const canvas = createCanvas(1200, 1600),
    ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 1200, 1600)
  ctx.fillStyle = '#000'
  ctx.font = '60px Arial'
  ctx.fillText('Methods', 100, 220)
  ctx.font = '45px Arial'
  ctx.fillText('We measured soil carbon.', 100, 339)
  const scan = await doc.embedPng(canvas.toBuffer('image/png'))
  doc.addPage([600, 800]).drawImage(scan, { x: 0, y: 0, width: 600, height: 800 })
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  await study
    .getByTestId('study-import')
    .setInputFiles({ name: 'scanned.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  const reader = study.locator('.study-reader')
  const button = (name: string) => reader.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
  const panel = reader.getByRole('region', { name: '文献结构' })
  await expect(reader.locator('canvas[data-rendered=true]')).toBeVisible()
  await (await readerTool(reader, '解析文本与 OCR')).click()
  await button('本机 OCR 当前页').click()
  const editor = reader.getByRole('textbox', { name: '校正本页文字' })
  await expect(editor).toHaveValue(/soil carbon/i, { timeout: 25000 })
  await button('采用这版文字').click()
  await (await readerTool(reader, '结构')).click()
  await button('句子').click()
  await panel.getByLabel('筛选章节').selectOption('methods')
  await expect(panel.locator('article')).toContainText(/soil carbon/i)
  await expect(panel.locator('article')).toContainText('OCR')
  await study.screenshot({ path: info.outputPath('study-structure-ocr.png') })
  await button('校正本页').click()
  await editor.fill('3. Results\n\nThe sample mean was 1.25.')
  await button('采用这版文字').click()
  await (await readerTool(reader, '结构')).click()
  await button('句子').click()
  await panel.getByLabel('筛选章节').selectOption('results')
  await expect(panel.locator('article')).toContainText('1.25')
  await panel.getByLabel('筛选章节').selectOption('methods')
  await expect(panel.locator('article')).toHaveCount(0)
  expect(dawn.requests).toHaveLength(0)
})

test('calibrated plot coordinates are manual estimates and never enter a conversation without review', async ({
  dawn,
}, info) => {
  const doc = await PDFDocument.create()
  const sheet = doc.addPage([520, 680])
  sheet.drawText('Plot calibration example', { x: 70, y: 591, size: 18 })
  for (const [x, y] of [
    [92, 380],
    [430, 380],
    [92, 286],
  ] as const)
    sheet.drawLine({ start: { x: 92, y: 473 }, end: { x, y }, thickness: 1 })
  sheet.drawLine({ start: { x: 92, y: 286 }, end: { x: 430, y: 286 } })
  sheet.drawLine({ start: { x: 92, y: 286 }, end: { x: 430, y: 473 } })
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  await study
    .getByTestId('study-import')
    .setInputFiles({ name: 'chart.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  const reader = study.locator('.study-reader')
  const button = (name: string) => reader.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
  const page = reader.locator('.pdf-page[data-page="1"]')
  await expect(page.locator('canvas[data-rendered=true]')).toBeVisible()
  await (await readerTool(reader, '框选图表或公式')).click()
  const box = await page.locator('.pdf-region-selector').boundingBox()
  expect(box).toBeTruthy()
  await study.mouse.move(box!.x + box!.width * 0.08, box!.y + box!.height * 0.25)
  await study.mouse.down()
  await study.mouse.move(box!.x + box!.width * 0.92, box!.y + box!.height * 0.63, { steps: 5 })
  await study.mouse.up()
  await reader.getByRole('textbox', { name: '图号与图注' }).fill('图 1 · 样地')
  await button('曲线取点').click()
  const dialog = study.getByRole('dialog', { name: '曲线取点' })
  for (const [k, v] of [
    ['X₁', '0'],
    ['X₂', '100'],
    ['Y₁', '1'],
    ['Y₂', '100'],
  ] as const)
    await dialog.getByLabel(k, { exact: true }).fill(v)
  await dialog.getByLabel('Y 轴类型').selectOption('log')
  const crop = dialog.getByRole('button', { name: '图中标点' })
  const area = await crop.boundingBox()
  for (const [x, y] of [
    [0.12, 0.86],
    [0.88, 0.86],
    [0.12, 0.86],
    [0.12, 0.14],
    [0.5, 0.5],
  ] as const)
    await crop.click({ position: { x: area!.width * x, y: area!.height * y } })
  await expect(dialog.locator('tbody tr')).toHaveCount(1)
  const save = button('将估读值写入批注')
  await expect(save).toBeDisabled()
  await dialog.getByRole('checkbox').check()
  await study.screenshot({ path: info.outputPath('study-plot.png') })
  await save.click()
  await expect(reader.getByLabel('选区批注')).toHaveValue(/图中估读[\s\S]*"ticks"/)
  expect(dawn.requests).toHaveLength(0)
})
