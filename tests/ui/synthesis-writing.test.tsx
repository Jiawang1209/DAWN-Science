import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { StudySynthesis } from '../../src/ui/study/synthesis.js'
import { $lang } from '../../src/ui/i18n/index.js'
import { emptyPaper } from '../../src/ui/study/model.js'
import {
  attestation,
  assess,
  bindClaim,
  cellKey,
  claimReady,
  createLedger,
  rowsFor,
  updateCell,
  visibleSources,
  type Ledger,
} from '../../src/ui/study/synthesis-model.js'
import { compareField, studyTable } from '../../src/ui/study/synthesis-units.js'
import { reviewMarkdown, exportTables } from '../../src/ui/study/synthesis-export.js'
import { figureFor, meetingSlides, wordDocument, slideChunks } from '../../src/ui/study/synthesis-office.js'
import { checkWriting, emptyPlan } from '../../src/ui/study/synthesis-plan.js'
import { manuscript } from '../../src/ui/study/synthesis-writing.js'

const quote = 'Plots with biomass > 3 g & rainfall.'
function study(id: string, doi = '') {
  return {
    ...emptyPaper(id, 'Study ' + id),
    authors: 'Chen; Smith',
    year: '2023',
    doi,
    abstract: quote,
    journal: 'Test & Results',
  }
}
const papers = [
  study('a', 'https://doi.org/10.1234/abc'),
  study('b', '10.1234/ABC'),
  study('c'),
  study('d'),
  study('e'),
]
const key = (id: string) => cellKey(id, 'f3')
function fixture() {
  let ledger: Ledger = createLedger()
  ledger.question = 'Grasslands & rainfall < 50 mm'
  ledger.hidden = ['f0', 'f1', 'f2', 'f4']
  ledger.rows = [{ id: 'rep', paperId: 'a', label: 'Repeated treatment' }]
  const unit = { study: 'I', treatment: 'A', control: 'CK', secondary: false }
  ledger.units = {
    a: unit,
    b: { ...unit, secondary: true },
    rep: { ...unit, treatment: 'B' },
    c: { ...unit, study: 'II' },
    d: { ...unit, study: 'III' },
  }
  for (const id of ['a', 'rep', 'b', 'c', 'e']) {
    const paper = papers.find((p) => p.id === id) ?? papers[0]!
    ledger = updateCell(ledger, key(id), {
      value: id === 'rep' ? '−1.25' : '1.25',
      quote,
      page: 0,
      note: 'my private note',
      author: 'manual',
      status: 'verified',
      scope: 'Abstract',
      at: 0,
      ...attestation(paper, 0, quote),
    })
  }
  const sources = visibleSources(ledger, papers)
  let claim = bindClaim('Claim & limits < 100%', ['a', 'b', 'c'].map(key))
  for (const link of claim.links) claim = assess(claim, sources.get(link.key)!, 'supports', 'private judgment')
  ledger.sections[0]!.claims = [claim, bindClaim('Pending claim', [key('e')])]
  return { ledger, sources, claim }
}
it('counts studies once across shared arms, repeated reports and two papers with an identical DOI', () => {
  const { ledger, sources } = fixture()
  const summary = compareField(rowsFor(ledger, papers), ledger.fields[3]!, sources)
  expect(summary.results.map((r) => r.study)).toEqual(['I', 'II', 'III'])
  expect(summary.gaps.map((r) => r.study)).toEqual(['III'])
  expect([...summary.shared]).toEqual(['a', 'rep'])
  expect(summary.conflicts.map((r) => r.study)).toEqual(['I'])
  expect(summary.distribution.get('1.25')?.length).toBe(1)
  expect(summary.unassigned).toBe(1)
  expect(summary.secondary).toBe(1)
  expect(studyTable(ledger, papers)).toHaveLength(4)
  expect(studyTable(ledger, papers)[1]?.slice(0, 6)).toEqual([
    'I',
    '主要结果',
    '多种取值',
    '["1.25","−1.25"]',
    '0',
    '1',
  ])
  expect(studyTable(ledger, [papers[1]!])).toHaveLength(1)
  expect(exportTables(ledger, papers).confirmed[1]?.slice(-4)).toEqual(['I', 'A', 'CK', '0'])
})
it('invalidates review after changing the unit and protects citations from stale or omitted evidence', () => {
  const { ledger, sources, claim } = fixture()
  expect(claimReady(claim, sources)).toBe(true)
  const changed = { ...ledger, units: { ...ledger.units, a: { ...ledger.units!.a!, study: 'X' } } }
  const updated = visibleSources(changed, papers)
  expect(claimReady(claim, updated)).toBe(false)
  const draft = manuscript(ledger, sources, false, { supportedOnly: true, excerpts: false })
  expect(draft.omitted).toBe(1)
  expect(draft.entries.length).toBe(2)
  expect(draft.sections[0]!.paragraphs[0]!.citation).toBe('[1, 2]')
  const ay = manuscript({ ...ledger, citationStyle: 'author-year' }, sources, false, {
    supportedOnly: true,
    excerpts: false,
  })
  expect(ay.sections[0]!.paragraphs[0]!.citation).toBe('(Chen等, 2023a; Chen等, 2023b)')
  expect(ay.entries[0]!.reference).toContain('(2023a)')
  expect(reviewMarkdown({ ...ledger, citationStyle: 'author-year' }, papers)).toContain('## 参考文献')
  expect(manuscript(ledger, updated, false, { supportedOnly: true, excerpts: false }).entries).toHaveLength(0)
  expect(
    manuscript(ledger, visibleSources(ledger, [papers[0]!]), false, { supportedOnly: false, excerpts: true }).entries,
  ).toHaveLength(1)
})
async function office(blob: Blob) {
  const data = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(blob)
  })
  const zip = await JSZip.loadAsync(data)
  const read = async (file: string) => {
    const xml = await zip.file(file)!.async('string')
    const document = new DOMParser().parseFromString(xml, 'application/xml')
    expect(document.querySelector('parsererror')?.textContent).toBeUndefined()
    return document.documentElement.textContent!
  }
  return { zip, read }
}
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
it('writes editable Word and PowerPoint text, local figures, sources and notes without PDFs or private notes', async () => {
  const { ledger, sources } = fixture()
  const draft = manuscript(ledger, sources, false, { supportedOnly: true, excerpts: true })
  const mark = {
    id: 'i',
    kind: 'figure' as const,
    paperId: 'a',
    page: 2,
    text: 'private caption',
    createdAt: 1,
    image: png,
  }
  expect(figureFor({ ...mark, paperId: 'e' }, draft)).toBeUndefined()
  expect(figureFor({ ...mark, image: 'https://invalid.test/test.png' }, draft)).toBeUndefined()
  const figure = figureFor(mark, draft)!
  expect(figure.width).toBe(1)
  const docx = await office(await wordDocument(draft, [figure]))
  const word = await docx.read('word/document.xml')
  expect(word).toContain(draft.title)
  expect(word).toContain('Claim & limits < 100%')
  expect(word).toContain('参考文献')
  expect(word).toContain(quote)
  expect(word).not.toMatch(/private|Pending claim/)
  expect(docx.zip.file(/word\/media\/.*png$/)).toHaveLength(1)
  const pptx = await office(await meetingSlides(draft, [figure]))
  expect(pptx.zip.file(/ppt\/media\/.*png$/)).toHaveLength(1)
  expect(await pptx.read('ppt/slides/slide2.xml')).toContain('Claim & limits < 100%')
  expect(await pptx.read('ppt/slides/slide4.xml')).toContain('10.1234/abc')
  const notes = await pptx.read('ppt/notesSlides/notesSlide2.xml')
  expect(notes).toContain(quote)
  expect(notes).not.toMatch(/private|Pending claim/)
})
it('connects checked comparisons to a new claim and reopens the manuscript preview', async () => {
  $lang.set('zh')
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  const props = { papers: [papers[0]!], topic: 'reviews', marks: [], ask: vi.fn(), onOpen: vi.fn(), onSend: vi.fn() }
  const view = render(<StudySynthesis {...props} mode="extract" />)
  const click = (name: string) => fireEvent.click(screen.getByText(name))
  const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fireEvent.click(await screen.findByRole('button', { name: 'Study a · 主要结果 · 待提取' }))
  fill('提取值', '3')
  fill('原文短摘', quote)
  click('确认取值')
  click('表格工具')
  click('研究分组与差异')
  fill('研究编号 · Study a', 'trial1')
  fireEvent.click(screen.getByLabelText('选择证据 · Study a'))
  fill('新论断', 'A new claim.')
  click('加入综述 (1)')
  fireEvent.click(screen.getByLabelText('关闭'))
  view.rerender(<StudySynthesis {...props} mode="review" />)
  expect((screen.getByLabelText('论断正文 1 · 研究背景') as HTMLTextAreaElement).value).toBe('A new claim.')
  fireEvent.click(screen.getByRole('button', { name: /待核 · 1 条依据/ }))
  expect((screen.getByLabelText('对本句的支持程度') as HTMLSelectElement).value).toBe('pending')
  click('导出')
  click('论文与组会')
  fill('引文样式', 'author-year')
  expect(screen.getByText(/A new claim\. \(Chen等, 2023\)/)).toBeTruthy()
  expect(props.ask).not.toHaveBeenCalled()
})

it('records a local writing brief and invalidates checks on regrouping, editing or changing scope', () => {
  const { ledger, sources, claim } = fixture()
  ledger.sections[0]!.claims = [claim]
  ledger.plan = {
    ...emptyPlan,
    requirements: 'compare responses',
    framework: 'group by treatment',
    checks: 'read and verified',
  }
  const initial = checkWriting(ledger, sources)
  ledger.plan = { ...ledger.plan, accepted: initial.planVersion, reviewed: initial.version }
  expect(checkWriting(ledger, sources)).toMatchObject({ accepted: true, reviewed: true })
  expect(checkWriting({ ...ledger, question: 'new focus' }, sources)).toMatchObject({
    accepted: false,
    reviewed: false,
  })
  expect(checkWriting(ledger, visibleSources(ledger, [papers[0]!]))).toMatchObject({ accepted: true, reviewed: false })
  expect(checkWriting({ ...ledger, citationStyle: 'author-year' }, sources).reviewed).toBe(false)
  ledger.units!.a!.control = 'another control'
  expect(checkWriting(ledger, visibleSources(ledger, papers))).toMatchObject({ reviewed: false, pending: [claim] })
})

it('paginates long claims at sentence breaks and keeps a signed decimal intact', () => {
  const line = '比较两处理组。'.repeat(40)
  const pages = slideChunks(line, 120)
  expect(pages.join('')).toBe(line)
  expect(pages.every((p) => p.endsWith('。'))).toBe(true)
  const estimate = slideChunks('甲'.repeat(119) + '−1.25 g/m²', 120)
  expect(estimate[1]).toBe('−1.25 g/m²')
})
