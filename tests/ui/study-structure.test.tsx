import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { $lang } from '../../src/ui/i18n/index.js'
import { emptyPaper, indexText } from '../../src/ui/study/model.js'
import { StudyStructure } from '../../src/ui/study/reader-structure.js'
import { structureTable, studySentences, searchStudyStructure } from '../../src/ui/study/structure.js'
import { assembleStudyPages, extractStudySheet, structuredOcrText } from '../../src/ui/study/structure-layout.js'
import type { StudyPaper } from '../../src/ui/study/types.js'
import { downloadText } from '../../src/ui/study/storage.js'
vi.mock('../../src/ui/study/storage.js', () => ({ downloadText: vi.fn() }))

const language = $lang.get()
beforeEach(() => {
  $lang.set('zh')
})
afterEach(() => {
  $lang.set(language)
  vi.clearAllMocks()
})
const viewport = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }
const span = (str: string, x: number, y: number, size = 11) => ({
  str,
  transform: [size, 0, 0, size, x, y],
  width: str.length * size * 0.48,
  height: size,
})
const sheets = Array.from({ length: 3 }, (_, i) =>
  extractStudySheet(
    i + 1,
    [
      span('Journal of Ecology, vol. ' + (i + 1), 50, 763),
      span(String(i + 1), 296, 24),
      ...(i === 0 ? [span('2. Materials and methods', 50, 684, 15)] : []),
      span('Left first sentence.', 50, 650),
      span('Right first sentence.', 316, 650),
      span('Left second sentence.', 50, 635),
      span('Right second sentence.', 316, 635),
      span('Table 1. Biomass and cover', 50, 510, 12),
      ...[
        ['Sites', 'Mass', 'Cover'],
        ['A', '-1.20', '5%'],
        ['B', '4.85', '20%'],
      ].flatMap((row, r) => row.map((val, c) => span(val, 50 + c * 230, 480 - r * 19))),
      span('y = ax + b (1)', 123, 367),
    ],
    viewport,
  ),
)
const paper: StudyPaper = { ...emptyPaper('synthetic', 'Synthetic'), pages: assembleStudyPages(sheets), hasPdf: true }
it('orders two-column bands and keeps marginal material recoverable without removing repeated prose', () => {
  const [first, second] = paper.pages
  expect(first!.layout?.columns).toBe(2)
  expect(first!.layout?.running).toEqual(['Journal of Ecology, vol. 1', '1'])
  expect(first!.text).not.toContain('Journal')
  expect(first!.text).toContain(
    'Left first sentence.\nLeft second sentence.\n\nRight first sentence.\nRight second sentence.',
  )
  expect(second!.text).toContain('Left first sentence.')
  expect(first!.heading).toBe('2. Materials and methods')
  expect(searchStudyStructure([paper], 'second', { chapter: 'methods', page: 2 })).toHaveLength(2)
  expect(searchStudyStructure([paper], 'Table 1')).toEqual([])
})
it('associates candidate grids and equations with page coordinates and does not make them sentences', () => {
  const tables = searchStudyStructure([paper], '', { unit: 'table' })
  expect(tables).toHaveLength(3)
  expect(tables[0]!.rect![0]).toBeCloseTo(50 / 600)
  expect(structureTable(tables[0]!.text)).toEqual([
    ['Sites', 'Mass', 'Cover'],
    ['A', '-1.20', '5%'],
    ['B', '4.85', '20%'],
  ])
  expect(searchStudyStructure([paper], 'y =', { unit: 'formula', limit: 1 })[0]).toMatchObject({
    text: 'y = ax + b (1)',
    chapter: 'methods',
    rect: expect.any(Array),
  })
  expect(searchStudyStructure([paper], 'y =')).toHaveLength(0)
})
it('retains row order for legacy editions and refreshes the rules after OCR and manual correction', () => {
  const result = {
    engine: 'system' as const,
    lines: [
      { text: 'Left first.', rect: [0.05, 0.2, 0.32, 0.22] as const, confidence: 0.9 },
      { text: 'Right first.', rect: [0.54, 0.2, 0.82, 0.22] as const, confidence: 0.9 },
      { text: 'Left second.', rect: [0.05, 0.23, 0.36, 0.25] as const, confidence: 0.9 },
      { text: 'Right second.', rect: [0.54, 0.23, 0.84, 0.25] as const, confidence: 0.9 },
    ].map((l) => ({ ...l, rect: [...l.rect] as [number, number, number, number] })),
  }
  const text = structuredOcrText(result)
  expect(text.indexOf('Left second')).toBeLessThan(text.indexOf('Right first'))
  const ocr = indexText(paper, 1, 'Results\n' + text, 'ocr', result)
  expect(searchStudyStructure([ocr], '', { unit: 'table', page: 1 })).toEqual([])
  expect(searchStudyStructure([ocr], 'Right', { unit: 'sentence', page: 1 })[0]).toMatchObject({
    chapter: 'results',
    origin: 'ocr',
  })
  const revised = indexText(ocr, 1, '讨论\n\n草地变化不明显。均值为 1.27。', 'edited')
  expect(searchStudyStructure([revised], '均值')[0]).toMatchObject({
    chapter: 'discussion',
    text: '均值为 1.27。',
    origin: 'edited',
  })
  expect(searchStudyStructure([revised], 'Right', { page: 2 })[0]!.chapter).toBe('discussion')
  expect(revised.pages[0]!.native).toBe(paper.pages[0]!.text)
})
it('does not lose decimal points, abbreviated citations, CJK text, or table cells containing punctuation', () => {
  expect([
    ...studySentences('Smith et al. measured 1.23 units. Fig. 2 shows values. 范围为 0.1–0.5。稳定吗？'),
  ]).toEqual(['Smith et al. measured 1.23 units.', 'Fig. 2 shows values.', '范围为 0.1–0.5。', '稳定吗？'])
  expect(structureTable('| Site | Value |\n|:---|---:|\n| A, west | -0.2 |')).toEqual([
    ['Site', 'Value'],
    ['A, west', '-0.2'],
  ])
  expect(structureTable('two columns and prose\nshould not be tables')).toBeUndefined()
})
it('handles abstracts, structured headings, reference lists and partial matches across papers', () => {
  const legacy: StudyPaper = {
    ...emptyPaper('old', 'Old'),
    pages: [
      {
        page: 1,
        text: '【摘要】多年变化。变化来自动物。\n\n1 引言\n\n雨量变化明显。\n参考文献\n\n变化研究。',
        origin: 'native',
      },
    ],
  }
  const metadata = { ...emptyPaper('bib', 'Short'), abstract: '没有明显变化。' }
  const rows = searchStudyStructure([legacy, metadata], '变化', { chapter: 'abstract' })
  expect(rows.map((row) => [row.paperId, row.page, row.text])).toEqual([
    ['old', 1, '多年变化。'],
    ['old', 1, '变化来自动物。'],
    ['bib', 0, '没有明显变化。'],
  ])
  expect(searchStudyStructure([legacy], '变化')).toHaveLength(3)
  expect(searchStudyStructure([legacy], '变化', { chapter: 'references' })).toHaveLength(1)
  expect(searchStudyStructure([legacy], '', { limit: 0 })).toEqual([])
})
it('edits cells, revokes review after changes, exports a safe CSV and retains both source and correction', () => {
  const onClip = vi.fn(),
    locate = vi.fn()
  render(<StudyStructure paper={paper} page={1} marks={[]} onClip={onClip} locate={locate} edit={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: '表格' }))
  fireEvent.click(screen.getAllByRole('button', { name: '对照核查' })[0]!)
  expect(locate).toHaveBeenCalledWith(expect.objectContaining({ paperId: 'synthetic', page: 1, unit: 'table' }))
  const csv = screen.getByRole('button', { name: '导出 CSV' }) as HTMLButtonElement
  expect(csv.disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox'))
  expect(csv.disabled).toBe(false)
  fireEvent.change(screen.getByLabelText('行 2 列 1'), { target: { value: '=SUM(A1)' } })
  expect(csv.disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(csv)
  expect(downloadText).toHaveBeenCalledWith(
    'Synthetic-p1-table.csv',
    'text/csv;charset=utf-8',
    expect.stringContaining('"\u0027=SUM(A1)","-1.20"'),
  )
  fireEvent.click(screen.getByRole('button', { name: '存为摘录' }))
  expect(onClip).toHaveBeenCalledWith(
    expect.objectContaining({
      page: 1,
      text: expect.stringContaining('A\t-1.20'),
      note: expect.stringContaining('=SUM(A1)\t-1.20'),
    }),
    'save',
  )
})

it('orders three columns independently, preserving recognized manuscript line numbers for inspection', () => {
  const items = Array.from({ length: 6 }, (_, i) => [
    span(String(110 + i), 12, 680 - i * 16, 9),
    ...['Alpha', 'Bravo', 'Delta'].map((name, j) => span(name + ' item ' + (i + 1) + '.', 60 + j * 175, 680 - i * 16)),
  ]).flat()
  const [page] = assembleStudyPages([extractStudySheet(1, items, viewport)])
  expect(page!.layout?.columns).toBe(3)
  expect(page!.layout?.lineNumbers).toEqual(['110', '111', '112', '113', '114', '115'])
  expect(page!.text.indexOf('Alpha item 6.')).toBeLessThan(page!.text.indexOf('Bravo item 1.'))
  expect(page!.text.indexOf('Bravo item 6.')).toBeLessThan(page!.text.indexOf('Delta item 1.'))
  expect(page!.text).not.toContain('110')
})
it('keeps missing numeric cells empty instead of shifting their neighbours', () => {
  const items = [
    span('Table 2. Missing observations', 50, 561),
    ...[
      ['Site', 'Mass', 'Cover'],
      ['A', '', '5%'],
      ['B', '3', ''],
      ['C', '0', '12%'],
    ].flatMap((row, r) => row.flatMap((s, c) => (s ? [span(s, 50 + c * 180, 530 - r * 18)] : []))),
  ]
  const pages = assembleStudyPages([extractStudySheet(1, items, viewport)])
  const grid = searchStudyStructure([{ ...paper, pages }], '', { unit: 'table' })[0]!
  expect(structureTable(grid.text)).toEqual([
    ['Site', 'Mass', 'Cover'],
    ['A', '', '5%'],
    ['B', '3', ''],
    ['C', '0', '12%'],
  ])
  expect([...studySentences('碳占比 1．2%．下一句。')]).toEqual(['碳占比 1．2%．', '下一句。'])
})
it('supports edited equations with review before quoting and restores the checked version from notes', () => {
  const onClip = vi.fn()
  render(
    <StudyStructure
      paper={paper}
      page={1}
      marks={[
        {
          id: 'M',
          paperId: paper.id,
          page: 1,
          text: 'y = ax + b (1)',
          createdAt: 0,
          kind: 'method',
          note: '公式 · 已核对\ny = ax + b',
        },
      ]}
      onClip={onClip}
      locate={vi.fn()}
      edit={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '公式' }))
  fireEvent.click(screen.getByRole('button', { name: '查看校订版' }))
  const formula = screen.getByLabelText('公式文本') as HTMLTextAreaElement
  expect(formula.value).toBe('y = ax + b')
  fireEvent.change(formula, { target: { value: 'y = a x + b' } })
  const quote = screen.getByRole('button', { name: '引用到会话' }) as HTMLButtonElement
  expect(quote.disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(quote)
  expect(onClip).toHaveBeenCalledWith(expect.objectContaining({ text: '公式 · 已核对\ny = a x + b', page: 1 }), 'quote')
})

it('applies library filters before the requested result cap', () => {
  const hits = searchStudyStructure([paper], '', {
    unit: 'sentence',
    chapter: 'methods',
    accept: (text) => text.includes('Right second'),
    limit: 2,
  })
  expect(hits.map((hit) => [hit.text, hit.page])).toEqual([
    ['Right second sentence.', 1],
    ['Right second sentence.', 2],
  ])
})
