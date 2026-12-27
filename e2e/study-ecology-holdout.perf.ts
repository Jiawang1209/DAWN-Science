import { test, expect, 在项目里开会话 } from './fixtures.js'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { StudyPaper } from '../src/ui/study/types.js'
import { citations, distill } from '../src/ui/study/distill.js'

import { searchStudyStructure, structureTable } from '../src/ui/study/structure.js'
// Frozen cohort from docs/literature-holdout.md. Post-release regression only.
const cases = [
  ['BBG', 'Groner', 'Plant functional', '2018', '10.5194/bg-15-1947-2018', 22],
  ['BFR', 'Zuo', 'Effects of', '2022', '10.3389/fpls.2022.870613', 10],
  ['BPJ', 'Smith', 'Disturbance has', '2022', '10.7717/peerj.13179', 16],
  ['BPL', 'Botham', 'High genetic', '2020', '10.1371/journal.pone.0234437', 26],
  ['DBG', 'Orth', 'Large-scale biospheric', '2020', '10.5194/bg-17-2647-2020', 10],
  ['DFR', 'Karlowsky', 'Drought-Induced Accumulation', '2018', '10.3389/fpls.2018.01593', 16],
  ['DPJ', 'Shaukat', 'Monthly drought', '2020', '10.7717/peerj.9853', 25],
  ['DPL', 'Barros', 'Drought effects', '2018', '10.1371/journal.pone.0206138', 18],
  ['GBG', 'Zhong', 'Fungi regulate', '2018', '10.5194/bg-15-4447-2018', 11],
  ['GFR', 'Wei', 'Grazing during', '2022', '10.3389/fpls.2022.973662', 10],
  ['GPJ', 'Tong', 'Analysis of', '2024', '10.7717/peerj.17453', 17],
  ['GPL', 'Gennet', 'Livestock grazing', '2017', '10.1371/journal.pone.0176367', 23],
] as const
test.use({ dawnOptions: { reply: '```python\nprint(42)\n```' } })
test('twelve additional ecology papers keep identifiers, evidence and layout without altering active analysis', async ({
  dawn,
}, info) => {
  const root = process.env.DAWN_ECOLOGY_HOLDOUT
  test.skip(!root, 'Set DAWN_ECOLOGY_HOLDOUT to the folder with the twelve local PDFs')
  test.setTimeout(210000)
  const { page, app } = dawn
  const paths = cases.map(([id]) => join(root!, id + '.pdf'))
  const hashes = paths.map((path) => createHash('sha256').update(readFileSync(path)).digest('hex'))
  await 在项目里开会话(page)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('查看本次分析')
  await chat.press('Enter')
  await page.getByRole('button', { name: '在旁边编辑', exact: true }).click()
  const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  await editor.fill('# pending analysis\nprint(42)')
  await chat.fill('保留当前会话的草稿')
  const requests = dawn.requests.length
  const opened = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await opened
  const errors = [] as string[]
  study.on('pageerror', (e) => errors.push(e.message))
  const start = Date.now()
  await study.getByTestId('study-import').setInputFiles(paths)
  await expect(study.locator('.study-row-paper')).toHaveCount(paths.length, { timeout: 145000 })
  console.log('import ms', Date.now() - start)

  const papers = await study.evaluate(
    async () =>
      new Promise<StudyPaper[]>((resolve, reject) => {
        const req = indexedDB.open('dawn-study-library')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const all = db.transaction('papers').objectStore('papers').getAll()
          db.close()
          all.onsuccess = () => resolve(all.result)
          all.onerror = () => reject(all.error)
        }
      }),
  )
  for (const [i, [id, author, title, year, doi, count]] of cases.entries()) {
    const p = papers.find((p) => p.id === hashes[i])!
    expect(p, id).toBeDefined()
    expect(p.title.startsWith(title), id).toBeTruthy()
    expect(p.authors.split(',')[0], id).toContain(author)
    expect(p.year, id).toBe(year)
    expect(p.doi, id).toBe(doi)
    expect(p.abstract.length, id).toBeGreaterThan(700)
    expect(p.pages, id).toHaveLength(count)
    expect(
      p.pages.every((page) => page.text.trim()),
      id,
    ).toBe(true)
    const best = citations([distill(p)], 'result')[0]
    expect(best, id).toBeDefined()
    expect(p.pages.find((a) => a.page === best!.page)?.text, id).toContain(best!.text)

    expect(p.abstract).not.toMatch(/Subjects Ecology|Competing interests:/)
    const lookup = (unit: 'formula' | 'table', page: number) =>
      searchStudyStructure([p], '', { unit, limit: 10000 })
        .filter((r) => r.page === page)
        .map((r) => r.text)
    if (id === 'DFR') {
      expect(structureTable(lookup('table', 7)[0]!)).toHaveLength(19)
      expect(lookup('formula', 5).join(' ')).toContain('[TOC] − [EOC]')
    }
    if (id === 'DBG') expect(lookup('table', 2).join(' ')).toContain('Normalized difference vegetation index')
    if (id === 'BFR') expect(structureTable(lookup('table', 4)[0]!)).toHaveLength(3)
    if (id === 'GPJ') expect(lookup('formula', 4).join(' ')).toContain('49×5')
    if (id === 'DPJ') expect(lookup('formula', 7).join(' ')).toContain('√(ln[')
    if (id === 'BBG') expect(lookup('formula', 3).join(' ')).toContain('∑_')
  }
  await study.getByRole('button', { name: '研究探索', exact: true }).click()
  await study.getByRole('button', { name: '证据凝练' }).click()
  await study.getByRole('button', { name: '每篇取首句' }).click()
  await expect(study.locator('.digest-hit[data-chosen=true]')).toHaveCount(12)
  await study.screenshot({ path: info.outputPath('evidence.png') })
  const quote = study.locator('.digest-hit[data-chosen=true]').filter({ hasText: '1.44%' })
  await quote.getByRole('button', { name: '在 IDE 旁看' }).click()
  await study.getByRole('dialog', { name: '在 IDE 旁看' }).getByRole('button', { name: '添加文献参考' }).click()
  await expect(page.locator('.lit-sidecar')).toContainText('1.44%')
  await study.close()
  await expect(page.locator('.lit-sidecar')).toContainText('1.71%')
  await expect(page.locator('.selection-quote-card')).toHaveCount(0)
  await expect(editor).toContainText('pending analysis')
  await expect(chat).toHaveValue('保留当前会话的草稿')
  await page.screenshot({ path: info.outputPath('ecology-ide.png') })
  expect(errors).toEqual([])
  expect(dawn.requests).toHaveLength(requests)
})
