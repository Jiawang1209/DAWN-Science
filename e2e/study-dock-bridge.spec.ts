import { readerTool } from './study-reader-tools.js'
import { PDFDocument } from 'pdf-lib'
import { expect, test } from './fixtures.js'

async function paper(title: string) {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  for (const label of [title, 'Methods: soil carbon']) {
    doc.addPage([500, 720]).drawText(label, { x: 50, y: 600, size: 14 })
  }
  return Buffer.from(await doc.save())
}

test('the dock shares the partition and preserves independent reader navigation across imports', async ({ dawn }) => {
  const { page, app } = dawn
  const first = await paper('Grassland survey')
  const second = await paper('Wetland survey')
  const batch = (files: Buffer[]) =>
    page.evaluate(
      async (encoded) => {
        const projectPapers = {
          id: crypto.randomUUID(),
          key: 'e'.repeat(16),
          label: 'plots',
          files: encoded.map((_, i) => ({ name: 'paper' + i + '.pdf' })),
        }
        return window.literatureHost!.openDockProject({ projectPapers }, async () => ({
          data: encoded.shift()!,
          end: true,
        }))
      },
      files.map((f) => f.toString('base64')),
    )
  expect(app.windows()).toHaveLength(1)
  const opening = app.waitForEvent('window')
  const ids = await batch([first, first])
  expect(ids).toHaveLength(1)
  const id = ids[0]!
  const study = await opening
  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('study.html'))!
        .isVisible(),
    ),
  ).toBe(false)
  await expect(study.locator('.study-tab')).toHaveCount(0)
  await page.evaluate((paperId) => window.literatureHost!.open({ paperId, page: 2 }), id)
  const reader = study.locator('.study-reader')
  const number = reader.getByRole('spinbutton', { name: 'PDF 页码' })
  await expect(number).toHaveValue('2')
  const more = await batch([second, first])
  expect(more).toHaveLength(2)
  expect(more[1]).toBe(id)
  await expect(number).toHaveValue('2')
  await expect(study.locator('.study-tab')).toHaveCount(1)
  expect(app.windows()).toHaveLength(2)
  const original = await page.evaluate(async (paperId) => {
    const host = window.literatureHost!
    const { paper, pdf } = await host.dockRead(paperId)
    await host.dockSave({
      id: crypto.randomUUID(),
      paperId,
      page: 2,
      text: 'soil carbon',
      note: 'check units',
      kind: 'highlight',
      createdAt: Date.now(),
      rects: [[0.1, 0.12, 0.4, 0.18]],
    })
    await host.dockText(paperId, 2, 'Methods: soil carbon (corrected)', 'edited', undefined, paper.pages[1]!.text)
    return { size: pdf.byteLength, text: paper.pages[1]!.text }
  }, id)
  expect(original.size).toBe(first.length)
  await expect(reader.locator('.pdf-page[data-page="2"] .pdf-annotation-highlight')).toHaveCount(1)
  const button = (name: string) => reader.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
  await (await readerTool(reader, '解析文本与 OCR')).click()
  const editor = reader.getByRole('textbox', { name: '校正本页文字' })
  await expect(editor).toHaveValue('Methods: soil carbon (corrected)')
  await editor.fill('Methods: soil carbon (verified)')
  await page.evaluate(() => {
    window.literatureHost!.onDockChanged((paperId) => {
      document.body.dataset.changedPaper = paperId
    })
  })
  await button('采用这版文字').click()
  await expect(page.locator('body')).toHaveAttribute('data-changed-paper', id)
  await expect(
    page.evaluate(
      ({ paperId, before }) => window.literatureHost!.dockText(paperId, 2, 'stale', 'edited', undefined, before),
      { paperId: id, before: original.text },
    ),
  ).rejects.toThrow(/已经变化/)
  // Opening a dock-only renderer explicitly promotes it to a user window.
  // It must survive well beyond the idle grace period even in hidden E2E.
  await page.waitForTimeout(2000)
  expect(study.isClosed()).toBe(false)
  await study.close()
  await expect.poll(() => app.windows().length).toBe(1)
  const record = await page.evaluate(async (paperId) => {
    const { paper, marks, pdf } = await window.literatureHost!.dockRead(paperId, true)
    return { text: paper.pages[1]?.text, notes: marks.map((m) => m.note), bytes: pdf.byteLength }
  }, id)
  expect(record).toEqual({ text: 'Methods: soil carbon (verified)', notes: ['check units'], bytes: 0 })
  // Searching passages or following a citation needs only the text. Crop
  // previews also need the PDF. Neither should fetch notes from the library.
  const reads = await page.evaluate(async (paperId) => {
    const host = window.literatureHost!
    const query = await host.dockRead(paperId, true, 'omit')
    const crop = await host.dockRead(paperId, false, 'omit')
    const refresh = await host.dockRead(paperId, true)
    return {
      text: query.paper.pages[1]?.text,
      queryBytes: query.pdf.byteLength,
      queryMarks: query.marks,
      cropBytes: crop.pdf.byteLength,
      cropMarks: crop.marks,
      notes: refresh.marks.map((m) => m.note),
    }
  }, id)
  expect(reads).toEqual({
    text: record.text,
    queryBytes: 0,
    queryMarks: [],
    cropBytes: first.length,
    cropMarks: [],
    notes: ['check units'],
  })
  expect(dawn.requests).toHaveLength(0)
})
