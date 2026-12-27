import { test, expect } from './fixtures.js'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

test.use({ dawnOptions: { showHome: true, reply: '图3 [S1]。Table 1 [S2]。Figure 3 [S1]。图99 [S999]。' } })

test('figure and table citations use the local bodies, keep text-only consent and survive zoom', async ({ dawn }) => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const src = await dawn.page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 350
    canvas.height = 180
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#227459'
    ctx.fillRect(15, 10, 95, 140)
    ctx.fillStyle = '#144879'
    ctx.fillRect(135, 55, 95, 95)
    return canvas.toDataURL()
  })
  const png = await pdf.embedPng(src)
  const intro = pdf.addPage([520, 700])
  intro.drawText('Figure 3 shows the distribution discussed in Table 1.', { font, size: 12, x: 35, y: 535 })
  const page = pdf.addPage([520, 700])
  page.drawImage(png, { x: 40, y: 434, width: 350, height: 180 })
  const draw = (text: string, x: number, y: number) => page.drawText(text, { font, size: 12, x, y })
  draw('Figure 3. Grassland and woodland species.', 40, 412)
  draw('The body text is not part of the plot.', 40, 322)
  draw('Table 1. Sample counts for each habitat.', 40, 251)
  for (const y of [235, 205, 175, 145]) page.drawLine({ start: { x: 40, y }, end: { x: 380, y }, thickness: 1 })
  for (const [i, s] of ['Habitat', 'Grassland', 'Woodland'].entries()) {
    draw(s, 44, 215 - i * 30)
    draw(['Species', '12', '45'][i]!, 220, 215 - i * 30)
  }
  const file = join(dawn.workspace, 'habitat.pdf')
  writeFileSync(file, await pdf.save())
  const ev = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await ev
  await study.setViewportSize({ width: 1480, height: 960 })
  await study.getByTestId('study-import').setInputFiles(file)
  const reader = study.locator('.study-reader')
  const chat = study.locator('.study-chat')
  const draft = chat.getByLabel('文献提问')
  const send = async () => {
    await draft.fill('图3怎么画？表1有哪些样地？')
    await chat.getByRole('button', { name: '发送问题' }).click()
    await expect(study.locator('.study-crop-previews img')).toHaveCount(2)
    const box = study.getByRole('checkbox', { name: /本次附上预览/ })
    await expect(box).not.toBeChecked()
    return box
  }
  await expect(reader.locator('canvas[data-rendered=true]').first()).toBeVisible()
  const confirm = study.getByRole('button', { name: '同意并继续' })
  await send()
  await confirm.click()
  const answer = chat.locator('.study-answer').first()
  const cite = answer.locator('[data-source="S1"]').first()
  await expect(cite).toBeVisible()
  expect(JSON.stringify(dawn.requests.at(-1))).not.toContain('data:image/')
  await expect(answer.locator('[data-visual-name="figure:99"]')).toHaveCount(0)
  const before = dawn.requests.length
  await draft.fill('保留我的问题')
  const mark = reader.locator('.pdf-page[data-page="2"] [data-pdf-region]')
  const verify = async (kind: string, y: number, height: number) => {
    await expect(reader.locator('[data-citation-kind="' + kind + '-body"]')).toBeVisible()
    await expect(mark).toBeInViewport()
    await expect(
      reader.locator('.pdf-page[data-page="2"] .pdf-evidence-match:not([data-pdf-region])').first(),
    ).toBeInViewport()
    const pos = await mark.evaluate((el) => {
      const p = el.closest('.pdf-page')!.getBoundingClientRect(),
        r = el.getBoundingClientRect()
      return [(r.top - p.top) / p.height, r.height / p.height]
    })
    expect(pos[0]).toBeCloseTo(y, 1)
    expect(pos[1]).toBeCloseTo(height, 1)
  }
  await cite.press('Enter')
  await verify('figure', 86 / 700, 180 / 700)
  const old = (await mark.boundingBox())!.width
  await reader.getByRole('button', { name: '放大', exact: true }).filter({ visible: true }).first().click()
  await expect.poll(async () => (await mark.boundingBox())?.width ?? 0).toBeGreaterThan(old)
  await verify('figure', 86 / 700, 180 / 700)
  await answer.locator('[data-visual-name="table:1"]').click()
  await verify('table', 465 / 700, 90 / 700)
  await answer.locator('[data-visual-name="figure:3"]').last().click()
  await verify('figure', 86 / 700, 180 / 700)
  await expect(draft).toHaveValue('保留我的问题')
  expect(dawn.requests).toHaveLength(before)
  const attach = await send()
  await attach.check()
  await confirm.click()
  await expect(chat.locator('.study-answer')).toHaveCount(2)
  expect(JSON.stringify(dawn.requests.at(-1)).match(/data:image\/png;base64/g)).toHaveLength(2)
  await send()
  await study.getByRole('button', { name: '取消', exact: true }).click()
  await expect(draft).toHaveValue('图3怎么画？表1有哪些样地？')
  expect(dawn.requests).toHaveLength(before + 1)
})
