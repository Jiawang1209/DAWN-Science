import { test, expect, 在项目里开会话 } from './fixtures.js'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { StudyPaper } from '../src/ui/study/types.js'
import { citations, distill } from '../src/ui/study/distill.js'

// Publisher PDFs, supplied locally. See docs/literature-ecology-check.md.
// An empty DOI is intentional for Fu (the PDF cites other papers' DOIs).
const cases = [
  ['species', 'Ren', 'Effects of Grazing', '2012', '10.1371/journal.pone.0052180', 10],
  ['pika', 'Harris', 'Herbivory and Competition', '2015', '10.1371/journal.pone.0132897', 26],
  ['meta', 'Yan', 'Effects of Different', '2013', '10.1371/journal.pone.0081466', 9],
  ['grazing', 'Xu', 'Response of Vegetation', '2014', '10.1371/journal.pone.0096604', 9],
  ['fu', 'Fu', 'Environmental influences', '2009', '', 15],
  ['flux', 'Niu', 'Variations in diurnal', '2020', '10.5194/bg-17-6309-2020', 18],
  ['competition', 'Segre', 'Quantifying Competitive', '2016', '10.1371/journal.pone.0160798', 14],
  ['agb', 'Zhang', 'A 250 m annual', '2023', '10.5194/essd-15-821-2023', 26],
] as const
test.use({ dawnOptions: { reply: '```python\nprint(42)\n```' } })
test('eight ecology papers retain their bibliographic identities, critical numbers and source sentences', async ({
  dawn,
}, info) => {
  const root = process.env.DAWN_ECOLOGY_PAPERS
  test.skip(!root, 'Set DAWN_ECOLOGY_PAPERS to a local folder of the eight publisher PDFs')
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
  const matches: string[] = []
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
    if (id === 'meta') {
      expect(best!.text).toContain('58.34%')
      expect(best!.text).toContain('−72.04%')
      expect(best!.text).toContain('−37.94%')
    }
    if (id === 'grazing') expect(p.pages[4]!.text).toContain('18.03±0.24a')
    if (citations([distill(p, '放牧，生物量', true)], 'result').length) matches.push(id)
  }
  expect(matches).toEqual(['species', 'meta', 'grazing', 'competition'])
  await study.getByRole('button', { name: '研究探索', exact: true }).click()
  await study.getByRole('button', { name: '证据凝练' }).click()
  await study.getByRole('button', { name: '每篇取首句' }).click()
  await expect(study.locator('.digest-hit[data-chosen=true]')).toHaveCount(8)
  await study.screenshot({ path: info.outputPath('evidence.png') })
  const quote = study.locator('.digest-hit[data-chosen=true]').filter({ hasText: '−72.04%' })
  await quote.getByRole('button', { name: '在 IDE 旁看' }).click()
  await study.getByRole('dialog', { name: '在 IDE 旁看' }).getByRole('button', { name: '添加文献参考' }).click()
  await expect(page.locator('.lit-sidecar')).toContainText('−72.04%')
  await study.close()
  await expect(page.locator('.lit-sidecar')).toContainText('−37.94%')
  await expect(page.locator('.selection-quote-card')).toHaveCount(0)
  await expect(editor).toContainText('pending analysis')
  await expect(chat).toHaveValue('保留当前会话的草稿')
  await page.screenshot({ path: info.outputPath('ecology-ide.png') })
  expect(errors).toEqual([])
  expect(dawn.requests).toHaveLength(requests)
})
