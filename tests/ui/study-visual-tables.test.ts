import { expect, it, vi } from 'vitest'
import { OPS, type PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfOcrResult } from '../../src/protocol/pdf-ocr.js'
import type { StudyPage, StudyPaper } from '../../src/ui/study/types.js'
import { visualIndex } from '../../src/ui/study/visual-index.js'
import { locateTableSegment, requestedTableRow, tableSegments } from '../../src/ui/study/visual-tables.js'
import { emptyPaper } from '../../src/ui/study/model.js'

vi.mock('pdfjs-dist', async () => import('pdfjs-dist/legacy/build/pdf.mjs'))

function paper(...pages: string[]): StudyPaper {
  return {
    ...emptyPaper('test', 'Species growth'),
    pages: pages.map((text, i) => ({ text, page: i + 1, origin: 'native' })),
  }
}
const header = 'Species\tHeight (m)\tSites'
const first = 'Table 1. Size by species.\n\n' + header + '\nOak\t8.1\t12'
const next = 'Table 1 (continued )\n\n' + header + '\nPine\t12.5\t26\nBirch\t8.4\t20'
const table = visualIndex(paper(first))[0]!
const signal = new AbortController().signal

it('preserves exact per-page segments, including the last page of long tables, without adjoining notes or other records', () => {
  const pages = [first, ...Array.from({ length: 16 }, (_, i) => next.replace('Pine', 'Site-' + (i + 1)))]
  const input = paper(...pages.map((s) => 'Journal\n\n' + s))
  input.pages[16]!.text += '\nNotes: continued sampling.\nTable 2. Growth.\nA\tB\nMore\t20'
  const parts = tableSegments(input, table)
  expect(parts).toEqual(pages.map((text, i) => ({ page: i + 1, text })))
  expect(parts.map((p) => requestedTableRow(p.text, '表1中的 Site-16 的高度？')).filter(Boolean)).toEqual([
    'Site-16\t12.5\t26',
  ])
})

it('follows unnamed repeated headers only over an adjacent page break, with the same labels, order and units', () => {
  const end = next.slice(next.indexOf(header))
  const input = paper(first, end, end.replace('(m)', '(cm)'), next)
  expect(tableSegments(input, table)).toEqual([
    { page: 1, text: first },
    { page: 2, text: end },
  ])
  expect(tableSegments(paper(first + '\nDiscussion\nSome text', end), table)).toHaveLength(1)
  expect(tableSegments(paper(first, 'Table 2. Other trees.\n' + end), table)).toHaveLength(1)
  input.pages[1]!.page = 3
  expect(tableSegments(input, table)).toHaveLength(1)
})

it('distinguishes marker variants from body mentions, other tables, supplements, and ambiguous labels', () => {
  for (const line of ['Table 1. (Continued)', 'Table 1. Cont.', 'Tab. 1—Cont’d', '续表１', '表1（续）']) {
    expect(tableSegments(paper(first, next.replace('Table 1 (continued )', line)), table)).toHaveLength(2)
  }
  for (const line of [
    'Table 1 continued to show growth.',
    'Table 1 shows the response.',
    'Table 2 (continued)',
    'Table S1. Cont.',
    'Table 1 (continued)\nTable 1 (continued)',
  ]) {
    expect(tableSegments(paper(first, next.replace('Table 1 (continued )', line)), table)).toHaveLength(1)
  }
  expect(tableSegments(paper(first), { ...table, caption: 'Table 1. Old caption.' })).toEqual([])
  expect(tableSegments(paper(first), { ...table, kind: 'figure' })).toEqual([])
})

it('looks for named records rather than column names, numbers, partial species or non-unique values', () => {
  expect(requestedTableRow(next, 'What is the Height (m) for Birch in Table 1?')).toBe('Birch\t8.4\t20')
  expect(requestedTableRow(next, 'Pineapple')).toBeUndefined()
  expect(requestedTableRow(next, 'Table 1. Sites 20')).toBeUndefined()
  expect(requestedTableRow(next, 'Birch and Pine')).toBeUndefined()
  expect(requestedTableRow(next + '\nBirch\t1\t1', 'Birch')).toBeUndefined()
  expect(requestedTableRow('续表1\n林型\t高度\n阔叶林\t10', '表1中的阔叶林高度为多少？')).toBe('阔叶林\t10')
  const split = 'Table 1 (continued).\n\nSpecies\n\nStatus\n\nAcer rubrum Smith—TR006\n\nVU\n\nAcer campestre L.\n\nDD'
  expect(requestedTableRow(split, '表1的 Acer rubrum 状态如何？')).toBe('Acer rubrum Smith—TR006')
  expect(requestedTableRow(split, '表1里 TR006 对应的物种？')).toBe('Acer rubrum Smith—TR006')
  expect(requestedTableRow(split, '表1中 Acer 的状态？')).toBeUndefined()
})

const text = (str: string, x: number, y: number, width = 100) => ({
  str,
  width,
  height: 10,
  transform: [10, 0, 0, 10, x, 990 - y],
})
const columns = [
  text('Table 1 (continued )', 100, 90, 220),
  text('Species', 100, 118),
  text('Pine', 100, 138),
  text('Birch', 100, 158),
  text('Height (m)', 275, 118),
  text('12.5', 275, 138),
  text('8.4', 275, 158),
  text('Sites', 450, 118),
  text('26', 450, 138),
  text('20', 450, 158),
  text('Notes: Pine sample.', 100, 190),
  text('Table 2. Pine.', 100, 240),
]
const proxy = (items: typeof columns, paths: number[][] = []) => ({
  getTextContent: vi.fn(async () => ({ items })),
  getViewport: () => ({ width: 1000, height: 1000, transform: [1, 0, 0, -1, 0, 1000] }),
  getOperatorList: vi.fn(async () => ({
    fnArray: paths.map(() => OPS.constructPath),
    argsArray: paths.map((r) => [OPS.fill, [], r]),
  })),
})
const doc = (p: ReturnType<typeof proxy>) =>
  ({ numPages: 2, getPage: vi.fn(async () => p) }) as unknown as PDFDocumentProxy
const page: StudyPage = { page: 2, origin: 'native', text: next }

it('projects native runs in reading coordinates and selects a single row without a neighbouring record', async () => {
  const pdf = doc(proxy(columns))
  expect(await locateTableSegment(pdf, page, table, signal)).toEqual([0.1, 0.118, 0.55, 0.1705])
  const callback = vi.fn()
  const pos = await locateTableSegment(pdf, page, table, signal, 'Pine\t12.5\t26', undefined, callback)
  expect(pos?.[1]).toBeGreaterThan(0.128)
  expect(pos?.[1]).toBeLessThanOrEqual(0.138)
  expect(pos?.[3]).toBeGreaterThanOrEqual(0.148)
  expect(pos?.[3]).toBeLessThan(0.158)
  expect(callback).toHaveBeenCalledWith('Pine\t12.5\t26')
  expect(pdf.getPage).toHaveBeenCalledWith(2)
})

it('reconstructs a shaded multi-line record even when the source is column-major', async () => {
  const items = [
    text('Table 1 (continued)', 100, 70, 180),
    text('Name', 100, 100),
    text('Acer rubrum', 100, 125),
    text('Details', 275, 100),
    text('From temperate', 275, 118),
    text('forest.', 275, 132),
    text('Status', 450, 100),
    text('VU', 450, 125),
  ]
  const pdf = doc(proxy(items, [[100, 855, 550, 885]]))
  const p = {
    ...page,
    text: 'Table 1 (continued)\n\nName\n\nAcer rubrum\n\nDetails\n\nFrom temperate\n\nVU\n\nforest.\n\nStatus',
  }
  const callback = vi.fn()
  expect(await locateTableSegment(pdf, p, table, signal, 'Acer rubrum', undefined, callback)).toEqual([
    0.1, 0.115, 0.55, 0.145,
  ])
  expect(callback).toHaveBeenCalledWith('Acer rubrum\tFrom temperate forest.\tVU')
})

it('requires the supplied matching segment on unlabelled continuation pages and uses OCR positions without reading native geometry', async () => {
  const pdf = doc(proxy([]))
  const ocr: PdfOcrResult = {
    engine: 'system',
    lines: columns.slice(1).map(({ str, width, transform }) => {
      const x = transform[4]!,
        y = 990 - transform[5]!
      return { text: str, rect: [x / 1000, y / 1000, (x + width) / 1000, (y + 10) / 1000], confidence: 0.9 }
    }),
  }
  const p: StudyPage = { ...page, text: next.slice(next.indexOf(header)), origin: 'ocr', ocr }
  const target = { ...table, segment: p.text }
  expect(await locateTableSegment(pdf, p, table, signal)).toBeUndefined()
  expect(await locateTableSegment(pdf, p, target, signal, 'Birch\t8.4\t20')).toBeDefined()
  expect(await locateTableSegment(pdf, p, target, signal, 'Birch\t-8.4\t20')).toBeUndefined()
  expect(pdf.getPage).not.toHaveBeenCalled()
})

it('does not trust stale captions, mismatched or duplicate rows, invalid pages, or abandoned work', async () => {
  const callback = vi.fn(),
    row = 'Pine\t12.5\t26'
  const p = proxy(columns),
    pdf = doc(p)
  expect(await locateTableSegment(pdf, { ...page, page: 3 }, table, signal)).toBeUndefined()
  expect(pdf.getPage).not.toHaveBeenCalled()
  expect(
    await locateTableSegment(doc(proxy(columns.slice(1))), page, table, signal, row, undefined, callback),
  ).toBeUndefined()
  expect(
    await locateTableSegment(
      doc(proxy([...columns, text('Pine', 100, 175), text('12.5', 275, 175), text('26', 450, 175)])),
      page,
      table,
      signal,
      row,
      undefined,
      callback,
    ),
  ).toBeUndefined()
  expect(
    await locateTableSegment(pdf, page, { ...table, number: '2' }, signal, row, undefined, callback),
  ).toBeUndefined()
  expect(callback).not.toHaveBeenCalled()
  const controller = new AbortController()
  const work = locateTableSegment(pdf, page, table, controller.signal)
  controller.abort()
  await expect(work).rejects.toMatchObject({ name: 'AbortError' })
  expect(p.getTextContent).not.toHaveBeenCalled()
})

it('targets the same physical row from a binomial and its indented voucher, retaining the final column but excluding the next species', async () => {
  const raw = 'Table 1 (continued)\nName\tUse\tVillage\nAcer rubrum\nL.—TR006\nPicea abies\nwood\nQC\nfiber\nQF'
  const current = { ...page, text: raw }
  const pdf = doc(
    proxy([
      text('Table 1 (continued)', 100, 70, 180),
      text('Name', 100, 100),
      text('Use', 275, 100),
      text('Village', 450, 100),
      text('Acer rubrum', 100, 120),
      text('wood', 275, 120),
      text('QC', 450, 120),
      text('L.—TR006', 110, 133),
      text('Picea abies', 100, 152),
      text('fiber', 275, 152),
      text('QF', 450, 152),
    ]),
  )
  const pos = await Promise.all(
    ['Acer rubrum', 'TR006'].map(async (query) => {
      const selected = requestedTableRow(raw, query)
      expect(selected).toBeTruthy()
      const seen = vi.fn()
      const rect = await locateTableSegment(pdf, current, table, signal, selected, undefined, seen)
      expect(seen).toHaveBeenCalledWith('Acer rubrum L.—TR006\twood\tQC')
      expect(rect?.[1]).toBeLessThanOrEqual(0.12)
      expect(rect?.[3]).toBeGreaterThanOrEqual(0.143)
      expect(rect?.[3]).toBeLessThan(0.152)
      return rect
    }),
  )
  expect(pos[0]).toEqual(pos[1])
})

it('requires exact row-field boundaries and preserves an otherwise valid text match when drawings are unavailable', async () => {
  for (const value of ['260', '26.5', '-26']) {
    const pdf = doc(proxy(columns.map((c) => (c.str === '26' ? { ...c, str: value } : c))))
    expect(await locateTableSegment(pdf, page, table, signal, 'Pine\t12.5\t26')).toBeUndefined()
  }
  const p = proxy(columns)
  p.getOperatorList.mockRejectedValueOnce(new Error('unreadable paths'))
  expect(await locateTableSegment(doc(p), page, table, signal, 'Pine\t12.5\t26')).toBeDefined()
})
