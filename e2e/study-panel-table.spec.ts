import { test, expect } from './fixtures.js'
import { PDFDocument, StandardFonts } from 'pdf-lib'

test.use({ dawnOptions: { showHome: true, reply: '图3a [S1]，图3（b）[S2]。表1 [S3]。' } })

test('panel citations stay distinct, and a row on the next sheet links back to the table header', async ({ dawn }) => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const raster = await dawn.page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 144
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 400, 144)
    for (const x of [8, 216]) {
      ctx.fillStyle = '#9acac5'
      ctx.fillRect(x, 8, 176, 128)
    }
    return canvas.toDataURL()
  })
  const first = pdf.addPage([520, 700])
  first.drawImage(await pdf.embedPng(raster), { x: 40, y: 484, width: 400, height: 144 })
  for (const [i, title] of ['(a)', '(b)'].entries()) first.drawText(title, { x: 60 + 208 * i, y: 598, font, size: 14 })
  first.drawText('Figure 3. (a) Site K. (b) Site M.', { x: 40, y: 460, font, size: 12 })
  for (const [i, rows] of [
    ['Birch stand', 'Forest edge'],
    ['Open meadow', 'Fallow field'],
  ].entries()) {
    const page = i ? pdf.addPage([520, 700]) : first
    const top = i ? 630 : 325
    const text = (s: string, x: number, y: number) => page.drawText(s, { font, size: 12, x, y })
    text(i ? 'Table 1 (continued).' : 'Table 1. Field counts.', 40, top)
    for (const [j, name] of ['Site', ...rows].entries()) {
      const y = top - 27 - j * 18
      text(name, 40, y)
      text(j ? String(10 * j + i) : 'Trees', 230, y)
      text(j ? String(15 * j + i) : 'Plots', 332, y)
    }
  }
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  await study.setViewportSize({ width: 1450, height: 960 })
  await study
    .getByTestId('study-import')
    .setInputFiles({ name: 'field.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) })
  const reader = study.locator('.study-reader')
  const chat = study.locator('.study-chat')
  await expect(reader.locator('canvas[data-rendered=true]').first()).toBeVisible()
  const input = chat.getByLabel('文献提问')
  await input.fill('请比较图3a和图3b，表1中的 Open meadow 记录是多少？')
  await chat.getByRole('button', { name: '发送问题' }).click()
  await expect(study.locator('.study-crop-previews img')).toHaveCount(2)
  await study.getByRole('button', { name: '同意并继续' }).click()
  const answer = chat.locator('.study-answer')
  await expect(answer.locator('[data-source=S3]')).toBeVisible()
  const count = dawn.requests.length
  await input.fill('保留文献草稿')
  for (const [selector, right] of [
    ['[data-visual-name="figure:3b"]', true],
    ['[data-source=S1]', false],
    ['[data-source=S2]', true],
    ['[data-visual-name="figure:3a"]', false],
  ] as const) {
    await answer.locator(selector).click()
    await expect(reader.getByText(/已定位子图/)).toBeVisible()
    const region = reader.locator('[data-page="1"] [data-pdf-region]')
    await expect(region).toBeInViewport()
    const left = await region.evaluate(
      (n) =>
        (n.getBoundingClientRect().left - n.closest('.pdf-page')!.getBoundingClientRect().left) /
        n.closest('.pdf-page')!.getBoundingClientRect().width,
    )
    expect(left > 0.4).toBe(right)
  }
  await answer.locator('[data-source=S3]').click()
  const status = reader.locator('.study-reader-status')
  await expect(status).toContainText('已定位目标行')
  await expect(status).toContainText('2/2')
  const row = reader.locator('[data-page="2"] [data-pdf-region]')
  await expect(row).toBeInViewport()
  await status.getByText('上一段').click()
  await expect(reader.locator('[data-page="1"] [data-pdf-region]')).toBeInViewport()
  await status.getByText('下一段').click()
  await expect(row).toBeInViewport()
  await expect(input).toHaveValue('保留文献草稿')
  expect(dawn.requests).toHaveLength(count)
  expect(JSON.stringify(dawn.requests.at(-1))).not.toContain('data:image/')
})
