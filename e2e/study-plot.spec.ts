import { readerTool } from './study-reader-tools.js'
import { existsSync, readFileSync } from 'node:fs'
import { PDFDocument, rgb } from 'pdf-lib'
import { test, expect } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })

test('curve previews stay local until accepted, corrected series retain provenance in CSV', async ({ dawn }, info) => {
  const doc = await PDFDocument.create()
  const sheet = doc.addPage([520, 680])
  const colour = rgb(0.08, 0.36, 0.73)
  for (const y of [286, 336, 386, 436])
    sheet.drawLine({ start: { x: 92, y }, end: { x: 430, y }, color: rgb(0.65, 0.65, 0.65) })
  sheet.drawLine({ start: { x: 92, y: 286 }, end: { x: 92, y: 473 } })
  sheet.drawLine({ start: { x: 92, y: 418 }, end: { x: 430, y: 325 }, color: rgb(0.76, 0.25, 0.13), thickness: 2 })
  sheet.drawLine({ start: { x: 92, y: 286 }, end: { x: 430, y: 473 }, color: colour, thickness: 2 })
  for (const x of [130, 196, 261, 325, 393])
    sheet.drawCircle({ x, y: 286 + ((x - 92) * 187) / 338, size: 4, color: colour })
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

  const action = (name: string) => dialog.getByRole('button', { name, exact: true })
  const click = async (x: number, y: number) => {
    const area = await crop.boundingBox()
    await crop.click({ position: { x: area!.width * x, y: area!.height * y } })
  }
  for (const [x, y] of [
    [0.09, 0.89],
    [0.91, 0.89],
    [0.09, 0.89],
    [0.09, 0.11],
  ] as const)
    await click(x, y)
  const confirm = dialog.getByLabel(/已核对坐标轴/)
  const save = action('导出取点 CSV')
  await dialog.getByLabel('当前系列').fill('温度')
  await action('追踪曲线').click()
  await click(0.5, 0.5)
  const table = dialog.locator('tbody tr')
  await expect(table).toHaveCount(25)
  await click(0.25, 0.5)
  await expect(dialog.getByRole('alert')).toContainText('请先采用或取消当前候选')
  await expect(table).toHaveCount(25)
  await expect(confirm).toBeDisabled()
  await expect(save).toBeDisabled()
  await table.first().getByRole('button', { name: '排除' }).click()
  await table.nth(1).getByRole('button', { name: '移点' }).click()
  await click(0.16, 0.82)
  await expect(table.nth(1)).toContainText('已移点')
  await study.screenshot({ path: info.outputPath('trace-curve.png') })
  await action('采用候选').click()
  await expect(table).toHaveCount(24)
  await confirm.check()
  await expect(save).toBeEnabled()
  await action('识别圆点').click()
  await expect(confirm).not.toBeChecked()
  await dialog.getByLabel('当前系列').fill('标记')
  await click(0.5, 0.5)
  await expect(table).toHaveCount(5)
  await action('采用候选').click()
  await expect(table).toHaveCount(29)
  await expect(save).toBeDisabled()
  await confirm.check()
  const path = info.outputPath('series.csv')
  await dawn.app.evaluate(({ BrowserWindow }, target) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('study.html'))!
    win.webContents.session.once('will-download', (_, item) => item.setSavePath(target))
  }, path)
  await save.click()
  await expect.poll(() => existsSync(path) && readFileSync(path, 'utf8').split('\r\n').length).toBe(30)
  const csv = readFileSync(path, 'utf8')
  expect(csv).toContain('图 1 · 样地')
  expect(csv).toContain('Repositioned_from_relative_xy')
  expect(csv).toContain('"温度","line"')
  expect(csv).toContain('"标记","markers"')
  expect(csv).toContain('""scales"":[""linear"",""log""]')
  await action('撤销上批').click()
  await expect(table).toHaveCount(24)
  await expect(confirm).not.toBeChecked()
  expect(dawn.requests).toHaveLength(0)
})
