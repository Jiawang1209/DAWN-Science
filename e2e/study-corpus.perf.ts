import { test, expect } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })
test('searches an archive of distinct multipage PDFs after closing the literature window', async ({ dawn }, info) => {
  test.setTimeout(1200000)
  const { page, app } = dawn
  async function open() {
    const event = app.waitForEvent('window')
    await page.getByRole('button', { name: '文献模式', exact: true }).click()
    const study = await event
    await study.getByRole('button', { name: '批量全文索引' }).click()
    return study
  }
  const study = await open()
  const total = Number(process.env.DAWN_STUDY_CORPUS_SIZE || 10000)
  const stamp = Date.now()
  const size = await study.getByTestId('corpus-import').evaluate((input: HTMLInputElement, n) => {
    // Valid, individually addressable PDF streams and xref tables. No direct
    // database injection or synthetic parser answers. The last page holds the key.
    function make(i: number) {
      const id = String(i).padStart(6, '0')
      const content = [
        'Abstract\nGrassland plot ' + id + ' is a synthetic sampling record. This file tests text indexing only.',
        'Methods\nWe recorded site attributes for unit ' + id + ' and compared sampling dates.',
        'Results\nSample key OBS-' + id + '-END belongs to unit ' + id + '.',
      ]
      const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>',
        ...content.flatMap((intro, p) => {
          const lines = [
            ...intro.split('\n'),
            ...Array.from(
              { length: 15 },
              (_, k) =>
                'Plot ' +
                id +
                '  Survey year ' +
                (2000 + k) +
                '  Block ' +
                (p + 1) +
                '  Sample record ' +
                (k + 1) +
                '  Biomass and cover.',
            ),
          ]
          const stream = 'BT /F1 11 Tf 18 TL 40 720 Td ' + lines.map((line) => '(' + line + ') Tj T*').join(' ') + ' ET'
          return [
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents ' +
              (4 + p * 2) +
              ' 0 R >>',
            '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
          ]
        }),
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Title (Grassland plot ' + id + ') >>',
      ]
      let pdf = '%PDF-1.4\n'
      let refs = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
      objects.forEach((o, k) => {
        refs += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
        pdf += k + 1 + ' 0 obj\n' + o + '\nendobj\n'
      })
      return (
        pdf +
        refs +
        'trailer\n<< /Size ' +
        (objects.length + 1) +
        ' /Root 1 0 R /Info 10 0 R >>\nstartxref\n' +
        pdf.length +
        '\n%%EOF\n'
      )
    }
    const files = new DataTransfer()
    let bytes = 0
    for (let i = 0; i < n; i++) {
      const pdf = make(i)
      files.items.add(new File([pdf], 'record-' + i + '.pdf', { type: 'application/pdf' }))
      bytes += pdf.length
    }
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return bytes
  }, total)
  const status = study.locator('.study-corpus [role=status]')
  await expect
    .poll(
      async () => {
        const msg = await status.textContent()
        if (msg && /失败 [1-9]/.test(msg)) throw Error(msg)
        if (msg) console.log(msg.slice(0, 80))
        return await study.getByTestId('corpus-total').innerText()
      },
      { timeout: 1100000, intervals: [100, 500, 1000] },
    )
    .toBe(total + ' 篇')
  const importMs = Date.now() - stamp
  await expect(status).toContainText('失败 0')
  const heap = await study.evaluate(() => (performance as any).memory?.usedJSHeapSize)
  await study.close()
  const start = Date.now()
  const again = await open()
  await expect(again.getByTestId('corpus-total')).toHaveText(total + ' 篇')
  const reopenMs = Date.now() - start
  const query = Date.now()
  const term = 'OBS-' + String(total - 1).padStart(6, '0') + '-END'
  await again.getByLabel('检索批量全文库').fill(term)
  await expect(again.getByTestId('corpus-count')).toHaveText('找到 1', { timeout: 45000 })
  await expect(again.locator('.corpus-list')).toContainText('第 3 页')
  await expect(again.locator('.corpus-list')).toContainText(term)
  console.log(JSON.stringify({ total, size, heap, importMs, reopenMs, lookupMs: Date.now() - query }))
  await again.screenshot({ path: info.outputPath('full-archive.png') })
  await again.getByRole('button', { name: '加入并精读' }).click()
  await expect(again.getByRole('spinbutton', { name: 'PDF 页码' })).toHaveValue('3')
  expect(dawn.requests).toHaveLength(0)
})
