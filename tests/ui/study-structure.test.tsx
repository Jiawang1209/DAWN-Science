import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { $lang } from '../../src/ui/i18n/index.js'
import { emptyPaper, indexText } from '../../src/ui/study/model.js'
import { studyFrontMatter } from '../../src/ui/study/structure-front.js'
import { glyphText, decodeStudyGlyphs } from '../../src/ui/study/structure-fonts.js'
import { plotAxis } from '../../src/ui/study/reader-plot.js'
import { combineStudyTables, StudyStructure } from '../../src/ui/study/reader-structure.js'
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

it('repairs legacy mathematical glyphs only under matching font and advance, keeping real digits unchanged', async () => {
  const minus = { ...span('2', 60, 610, 10), width: 8.33, fontName: 'symbol' }
  expect(glyphText(minus, 'XYZABC+AdvP7DA6')).toBe('−')
  const division = { ...minus, str: '=', width: 5, height: 10 }
  expect(glyphText(division, 'NGAECN+AdvP4C4E51')).toBe('/')
  expect(glyphText({ ...division, width: 6 }, 'AdvP4C4E51')).toBe('=')
  expect(glyphText(division, 'Times')).toBe('=')
  expect(glyphText(minus, 'AdvP40319B')).toBe('2')
  expect(glyphText({ ...minus, width: 5 }, 'AdvP7DA6')).toBe('2')
  expect(glyphText({ ...minus, str: '6' }, 'AdvP3D3256')).toBe('±')
  expect(glyphText({ ...minus, str: '6', width: 10 }, 'AdvPi1')).toBe('×')
  const getOperatorList = vi.fn()
  const obj = {
    commonObjs: { has: () => !!getOperatorList.mock.calls.length, get: () => ({ name: 'XYZABC+AdvP7DA6' }) },
    getOperatorList,
  } as unknown as Parameters<typeof decodeStudyGlyphs>[0]
  const fonts = new Map<string, string>()
  const changed = await decodeStudyGlyphs(obj, [minus, span('2', 70, 610, 10)], fonts)
  expect(changed.map((it) => it.str)).toEqual(['−', '2'])
  expect(minus.str).toBe('2')
  await decodeStudyGlyphs(obj, [minus], fonts)
  expect(getOperatorList).toHaveBeenCalledTimes(1)
})

it('identifies the paper DOI across a printed line break without taking the underlying data DOI', () => {
  const pages: StudyPaper['pages'] = [
    {
      page: 1,
      origin: 'native',
      text: 'Citation: Author A (2020) An ecological study. doi:10.1200/journal.\nplants.0003\n\nPublished: June 9, 2020\n\ndoi:10.1200/some-data\n\nAbstract. A sample of 300 observations was drawn from forest plots.\n\n1 Introduction',
    },
  ]
  const sheet = extractStudySheet(
    1,
    [
      span('Long term variation in', 60, 700, 18),
      span('forest diversity', 60, 680, 18),
      span('A. Author, B. Researcher', 60, 648),
      span('1 Institute of Studies', 60, 628),
      span('Abstract', 60, 570),
    ],
    viewport,
  )
  expect(studyFrontMatter(sheet, pages, 'local.pdf', { Title: 'articles.0003 1..6' })).toMatchObject({
    title: 'Long term variation in forest diversity',
    year: '2020',
    doi: '10.1200/journal.plants.0003',
    abstract: 'A sample of 300 observations was drawn from forest plots.',
  })
  expect(
    studyFrontMatter(
      undefined,
      [
        {
          page: 1,
          text: 'Abstract. A dataset from https://doi.org/10.1200/survey is available.\nIntroduction',
          origin: 'native',
        },
      ],
      'article.pdf',
    ),
  ).toMatchObject({ title: 'article', year: '', doi: '' })
})
it('separates sections from wrapped prose and bibliography, retaining line breaks in citations', () => {
  const mixed = {
    ...paper,
    pages: [
      {
        page: 1,
        origin: 'native' as const,
        text: 'Abstract. Soil carbon was measured over\n5 years from a semiarid grassland.\n\n1 Introduction\n\nMicrobio-\nlogical changes.\n\nReferences\n\nSmith et al.\nabstract.\nMore references.',
      },
    ],
  }
  expect(searchStudyStructure([mixed], '5 years', { chapter: 'abstract' })).toHaveLength(1)
  expect(searchStudyStructure([mixed], 'microbiological')[0]?.text).toContain('Microbio-\nlogical')
  expect(searchStudyStructure([mixed], 'More references')).toHaveLength(0)
})
it('keeps scaled units and chemical indices using the observed base plus offset', () => {
  const items = [
    span('m', 50, 560, 10),
    span('−', 55, 564, 7),
    span('2', 58.4, 564, 7),
    span('CO', 50, 530, 10),
    span('2', 60, 528, 7),
    span('R2', 50, 500, 10),
  ]
  const [p] = assembleStudyPages([extractStudySheet(1, items, viewport)])
  expect(p!.text).toContain('m⁻²')
  expect(p!.text).toContain('CO₂')
  expect(p!.text).toContain('R2')
})
it('joins an adjacent candidate only on request with review revoked and both pages cited', () => {
  const onClip = vi.fn()
  const locate = vi.fn()
  render(<StudyStructure paper={paper} page={1} marks={[]} onClip={onClip} locate={locate} edit={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: '表格' }))
  fireEvent.click(screen.getAllByRole('button', { name: '对照核查' })[0]!)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: '查看下一页续表' }))
  fireEvent.click(screen.getByRole('button', { name: '追加此表' }))
  expect(locate).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
  expect((screen.getByLabelText('行 4 列 2') as HTMLInputElement).value).toBe('-1.20')
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: '存为摘录' }))
  expect(onClip).toHaveBeenCalledWith(
    expect.objectContaining({ note: expect.stringContaining('第 1 页 – 第 2 页') }),
    'save',
  )
  expect(combineStudyTables([['1', '2']], [['1', '2']])).toHaveLength(2)
  expect(combineStudyTables([['A', 'B']], [['1', '2', '3']])).toBeUndefined()
})
it('fits log and reversed linear axes, blocking malformed, degenerate or extrapolated readings', () => {
  expect(plotAxis(0.9, 0.1, '0', '100', 'linear')?.(0.5)).toBeCloseTo(50)
  expect(plotAxis(0.1, 0.9, '1', '100', 'log')?.(0.5)).toBeCloseTo(10)
  expect(plotAxis(0.1, 0.9, '-10', '10', 'linear')?.(0.5)).toBeCloseTo(0)
  expect(plotAxis(0.1, 0.9, '-10', '10', 'log')).toBeUndefined()
  expect(plotAxis(0.1, 0.9, '5', '5', 'linear')).toBeUndefined()
  expect(plotAxis(0.1, 0.11, '1', '10', 'linear')).toBeUndefined()
  expect(plotAxis(0.1, 0.9, '1', '10', 'linear')?.(0.95)).toBeUndefined()
  expect(plotAxis(0.1, 0.9, '1', '10x', 'linear')).toBeUndefined()
})

it('fits a sparse total to the nearest right-aligned columns and keeps wrapped text in the same record', () => {
  const columns = [50, 162, 291, 381, 510]
  const data = [
    ['Site', 'Method', 'Trips', 'Photos', 'Date'],
    ['A', 'Grid', '12', '42', 'July'],
    ['B', 'Transect', '13', '43', 'April'],
    ['Total', '', '25', '85', ''],
  ]
  const sheet = extractStudySheet(
    1,
    data.flatMap((r, k) => r.flatMap((t, j) => (t ? [span(t, columns[j]!, 660 - 17 * k)] : []))),
    viewport,
  )
  expect(structureTable(sheet.blocks.find((b) => b.kind === 'table')!.text)).toEqual(data)
  const rows = [
    ['Attribute', 'Stand A', 'Stand B', 'Stand C'],
    ['Plots', '18', '42', '20'],
    ['Elevation', '112', '208', '304'],
    ['Species', 'Alpha,', 'Beta,', 'Plant ex-'],
    ['', 'Gamma', 'Delta', 'ample'],
    ['Annual precipita-', '12', '7', '10'],
    ['tion (mm)', '', '', ''],
  ]
  const sites = extractStudySheet(
    2,
    [
      span('Table 3. Study sites', 50, 685),
      ...rows.flatMap((r, k) => r.flatMap((t, j) => (t ? [span(t, 50 + 128 * j, 660 - 17 * k)] : []))),
    ],
    viewport,
  )
  expect(structureTable(sites.blocks.find((b) => b.kind === 'table')!.text)?.slice(-2)).toEqual([
    ['Species', 'Alpha, Gamma', 'Beta, Delta', 'Plant example'],
    ['Annual precipitation (mm)', '12', '7', '10'],
  ])
})

it('recovers a merged group label only with recurring neighbouring text and preserves two header levels', () => {
  const rows = [
    ['', 'Early', '', 'Late', ''],
    ['Site', 'Trait', 'Value', 'Error', 'n'],
    ['Control', 'Shoot mass 1', '20', '2', '14'],
    ['', 'Shoot mass 2', '24', '5', '14'],
    ['Warm Shoot mass 1', '', '35', '2', '14'],
  ]
  const items = rows.flatMap((r, k) =>
    r.flatMap((t, j) =>
      t ? [{ ...span(t, 55 + 105 * j, 650 - 18 * k), ...(k === 4 && j === 0 ? { width: 165 } : {}) }] : [],
    ),
  )
  const sheet = extractStudySheet(1, items, viewport)
  const raw = sheet.blocks.find((b) => b.kind === 'table')!.text
  const grid = structureTable(raw)
  expect(grid?.slice(0, 2)).toEqual(rows.slice(0, 2))
  expect(grid?.at(-1)).toEqual(['Warm', 'Shoot mass 1', '35', '2', '14'])
})

it('reconstructs a marked fraction only from a measured rule and keeps the neighbouring radical out of the first display', () => {
  const items = [
    span('A =', 315, 581, 10),
    span('p', 369, 589, 10),
    span('q', 370, 574, 10),
    span('(1)', 540, 581, 10),
    span('B =', 315, 522, 10),
    span('√', 353, 544, 10),
    span('√', 353, 535, 10),
    span('√', 353, 526, 10),
    span('x', 365, 530, 10),
    span('n', 366, 514, 10),
    span('(2)', 540, 522, 10),
  ]
  const rules = [583.5, 545, 524.5].map((y) => ({ left: 359 / 600, right: 393 / 600, y: (800 - y) / 800 }))
  const without = extractStudySheet(1, items, viewport)
  expect(without.blocks.every((b) => !b.text.includes(') / ('))).toBe(true)
  const sheet = extractStudySheet(1, items, viewport, rules)
  const formulas = searchStudyStructure([{ ...paper, pages: assembleStudyPages([sheet]) }], '', { unit: 'formula' })
  expect(formulas.map((f) => f.text)).toEqual(['A =(p) / (q) (1)', 'B =√((x) / (n)) (2)'])
  expect(formulas[0]!.rect![3]).toBeLessThan(formulas[1]!.rect![1])
})
it('aligns reordered unique headings, checks changed units and preserves repeated measurements after multi-tier labels', () => {
  const data = [
    ['Site', 'Mass (g)'],
    ['B', '9'],
  ]
  expect(
    combineStudyTables(data, [
      ['Mass (g)', 'Site'],
      ['3', 'A'],
    ]),
  ).toEqual([...data, ['A', '3']])
  expect(
    combineStudyTables(data, [
      ['Site', 'Mass (kg)'],
      ['A', '3'],
    ]),
  ).toBeUndefined()
  const merged = [
    ['Site', 'Spring', ''],
    ['', 'Mass', 'Cover'],
    ['A', '3', '20'],
  ]
  expect(combineStudyTables(merged, merged)).toEqual([...merged, merged[2]])
  expect(combineStudyTables(merged, [merged[0]!, ['', 'Mass', 'Height'], ['A', '3', '20']])).toBeUndefined()
})

it('joins a coordinate grid along opposing compass axes without merging ordinary numeric records', () => {
  const rows = [
    ['', 'I', 'II'],
    ['West-', '12° 8′ 3″S,', '18° 3′ 6″S,'],
    ['coast', '113° 4′ 5″W', '116° 3′ 2″W'],
    ['North', '54°N,', '52°N,'],
    ['', '12°E', '17°E'],
    ['Min', '5°N', '6°N'],
    ['', '8°S', '9°S'],
  ]
  const items = rows.flatMap((r, k) => r.flatMap((t, j) => (t ? [span(t, 50 + 130 * j, 680 - 16 * k)] : [])))
  const grid = structureTable(extractStudySheet(1, items, viewport).blocks.find((b) => b.kind === 'table')!.text)
  expect(grid).toEqual([
    rows[0],
    ['West-coast', '12° 8′ 3″S, 113° 4′ 5″W', '18° 3′ 6″S, 116° 3′ 2″W'],
    ['North', '54°N, 12°E', '52°N, 17°E'],
    rows[5],
    rows[6],
  ])
})

it('retains lowered unit letters when raised significance markers start a baseline', () => {
  const items = ['Measure', 'Unit', 'Mean', 'Range', 'Test'].map((t, i) => span(t, 50 + 100 * i, 680, 10))
  for (let k = 1; k < 5; k++) {
    const y = 680 - 18 * k
    items.push(
      span('Site ' + k, 50, y, 10),
      span('g', 150, y, 10),
      span('dry', 154.8, y - 2, 7),
      span(String(k), 250, y, 10),
      span('2', 350, y, 10),
      span('**', 450, y + 3.8, 7),
    )
  }
  const grid = structureTable(extractStudySheet(1, items, viewport).blocks.find((b) => b.kind === 'table')!.text)
  expect(grid?.slice(1).map((r) => r.slice(1, 3))).toEqual([
    ['gdry', '1'],
    ['gdry', '2'],
    ['gdry', '3'],
    ['gdry', '4'],
  ])
})

it('keeps wrapped titles and URL fragments together in reference tables, preserving the next observation', () => {
  const rows = [
    ['Wetland', 'Water', 'Atlas', '1980–1990', 'Daily', 'Map (2020)'],
    ['cover', 'level', '', '', '', ''],
    ['change', 'Flow', 'Atlas', '1980–1990', 'Daily', 'Map (2020)'],
    ['', 'Soil', 'A and', '1980–1990', 'Monthly', 'https://data.'],
    ['', '', 'B', '(A)', '', 'org'],
    ['', 'Annual', 'Record', '2000–2022', 'Monthly', 'Report (2023)'],
    ['', 'surface', '', '', '', ''],
    ['', 'water', '', '', '', ''],
    ['', 'depth', '', '', '', ''],
  ]
  const items = [
    span('Table 4. Datasets', 45, 700),
    ...rows.flatMap((r, k) => r.flatMap((t, j) => (t ? [span(t, 45 + 90 * j, 680 - 14 * k, 9)] : []))),
  ]
  const grid = structureTable(extractStudySheet(1, items, viewport).blocks.find((b) => b.kind === 'table')!.text)
  expect(grid).toEqual([
    ['Wetland cover change', 'Water level', 'Atlas', '1980–1990', 'Daily', 'Map (2020)'],
    ['', 'Flow', 'Atlas', '1980–1990', 'Daily', 'Map (2020)'],
    ['', 'Soil', 'A and B', '1980–1990 (A)', 'Monthly', 'https://data.org'],
    ['', 'Annual surface water depth', 'Record', '2000–2022', 'Monthly', 'Report (2023)'],
  ])
})

it('indexes a labelled inline calculation without removing its exact paragraph, sentence or source characters', () => {
  const calculation = '[Out] = ([Upper] − [Lower])/scale'
  const sentence = 'We corrected the measurements with the formula: ' + calculation + '.'
  const paragraph = 'The station was calibrated. ' + sentence + ' All values are reported in metres.'
  const pages = [{ page: 5, text: 'Methods\n\n' + paragraph, origin: 'native' as const }]
  const papers = [{ ...paper, pages }]
  const match = searchStudyStructure(papers, '', { unit: 'formula' })
  expect(match).toHaveLength(1)
  expect(match[0]).toMatchObject({ page: 5, chapter: 'methods', text: calculation })
  expect(pages[0]!.text).toContain(match[0]!.text)
  expect(searchStudyStructure(papers, 'Upper', { unit: 'sentence' })[0]?.text).toBe(sentence)
  expect(searchStudyStructure(papers, 'Upper', { unit: 'paragraph' })[0]?.text).toBe(paragraph)
  expect(searchStudyStructure(papers, 'Upper', { unit: 'formula' })).toEqual(match)
})

it('ignores ordinary statistics, incomplete expressions and broken PDF character maps when adding inline calculations', () => {
  const text = [
    'Treatment groups were compared (n = 45; p = 0.041).',
    'The measured difference (mean = 3.4 ± 1.2) was low.',
    'The team used an equation: x = −2.8.',
    'The methods specify a formula: y = a + (b / c.',
    'The study notes the formula: y = a + b was used.',
    'The comparison used the formula:\n\n\u0012\n\n\u0013\n\nAngle \u0003 p\n\nOrientation ¼ Cosine\n\n180',
  ].join('\n\n')
  const papers = [{ ...paper, pages: [{ page: 3, text, origin: 'native' as const }] }]
  expect(searchStudyStructure(papers, '', { unit: 'formula' })).toEqual([])
  expect(searchStudyStructure(papers, 'p = 0.041')).toHaveLength(1)
})
