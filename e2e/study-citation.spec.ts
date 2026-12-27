import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, test } from './fixtures.js'

test.use({ dawnOptions: { showHome: true, reply: 'Plot [S1]. Height [S2]. Again [S1]. Unknown [S999].' } })

test('inline citations select the right sentence, survive zoom and never ask the model again', async ({ dawn }) => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  pdf.addPage([520, 700]).drawText('General background and study design.', { x: 32, y: 500, size: 14, font })
  const page = pdf.addPage([520, 700])
  const plot = 'Thirty oak plots were sampled for biomass.'
  const height = 'Mean oak height was 25 metres.'
  page.drawText(plot, { x: 32, y: 523, size: 14, font })
  page.drawText(height, { x: 32, y: 130, size: 14, font })
  const file = join(dawn.workspace, 'plots.pdf')
  writeFileSync(file, await pdf.save())
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  await study.setViewportSize({ width: 1430, height: 920 })
  await study.getByTestId('study-import').setInputFiles(file)
  const reader = study.locator('.study-reader')
  await expect(reader.locator('canvas[data-rendered=true]').first()).toBeVisible()
  const chat = study.locator('.study-chat')
  const draft = chat.getByLabel('文献提问')
  await draft.fill('How many oak plots were sampled for biomass and what was mean oak height?')
  await chat.getByRole('button', { name: '发送问题' }).click()
  await study.getByRole('button', { name: '同意并继续' }).click()
  const cites = chat.locator('.study-inline-citation')
  await expect(cites).toHaveCount(3)
  await expect(cites.nth(0)).toHaveAttribute('data-tooltip', /Thirty oak plots/)
  await expect(cites.nth(1)).toHaveAttribute('data-tooltip', /Mean oak height/)
  await expect(chat.locator('.study-answer')).toContainText('[S999]')
  const requests = dawn.requests.length
  await draft.fill('这条草稿要保留')
  const current = reader.getByRole('spinbutton', { name: 'PDF 页码' })
  const verify = async (i: number, text: string) => {
    await cites.nth(i).press('Enter')
    await expect(current).toHaveValue('2')
    await expect(cites.nth(i)).toHaveAttribute('aria-current', 'true')
    await expect(reader.locator('[data-citation-kind="passage"]')).toBeVisible()
    await check(text)
  }
  const target = reader.locator('.pdf-page[data-page="2"]')
  const mark = target.locator('.pdf-evidence-match')
  const check = async (text: string) => {
    await expect(mark).toHaveCount(1)
    await expect(mark).toBeInViewport()
    await expect(async () => {
      const sentence = await target.locator('.pdf-text-layer span').filter({ hasText: text }).first().boundingBox()
      const highlight = await mark.boundingBox()
      expect(Math.abs(highlight!.y - sentence!.y)).toBeLessThan(5)
      expect(Math.abs(highlight!.width - sentence!.width)).toBeLessThan(6)
    }).toPass({ timeout: 3500 })
  }
  await verify(0, plot)
  await verify(1, height)
  const width = (await mark.boundingBox())!.width
  await reader.getByRole('button', { name: '放大', exact: true }).filter({ visible: true }).first().click()
  await expect.poll(async () => (await mark.boundingBox())?.width ?? 0).toBeGreaterThan(width)
  await check(height)
  await current.fill('1')
  await current.press('Enter')
  await expect(reader.locator('.pdf-page[data-page="1"] canvas')).toBeInViewport()
  await verify(2, plot)
  await expect(draft).toHaveValue('这条草稿要保留')
  expect(dawn.requests).toHaveLength(requests)
})

test('switching between abstract citations retains the multi-paper discussion and draft', async ({ dawn }) => {
  const opened = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const rows = [
    { title: 'P1', abstract: 'Thirty oak plots were sampled.' },
    { title: 'P2', abstract: 'Mean birch height was 18 metres.' },
  ]
  await study
    .getByTestId('study-import')
    .setInputFiles({ name: 'trees.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rows)) })
  for (const row of rows) await study.getByRole('checkbox', { name: '选择 ' + row.title, exact: true }).check()
  await study.getByRole('button', { name: '跨篇提问' }).click()
  const draft = study.getByLabel('文献提问')
  await draft.fill('对照两篇研究')
  await study.getByRole('button', { name: '发送问题' }).click()
  await study.getByRole('button', { name: '同意并继续' }).click()
  const cites = study.locator('.study-inline-citation')
  await expect(cites).toHaveCount(3)
  await draft.fill('保留对照问题')
  const visited = new Set<string>()
  for (let i = 0; i < 3; i++) {
    const cite = cites.nth(i)
    const title = await cite.getAttribute('data-tooltip')
    const paper = rows.find((row) => title?.includes(row.abstract))!
    visited.add(paper.title)
    await cite.click()
    await expect(study.locator('.study-reader-fallback mark')).toHaveText(paper.abstract)
    await expect(study.locator('[data-citation="abstract"]')).toBeVisible()
    await expect(study.getByLabel('材料范围', { exact: true })).toHaveValue('multi')
    await expect(draft).toHaveValue('保留对照问题')
  }
  expect(visited.size).toBe(2)
})
