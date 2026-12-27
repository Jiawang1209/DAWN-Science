import { afterEach, expect, it, vi } from 'vitest'
import { citationSpan, locateStudyCitation } from '../../src/ui/study/pdf-locator.js'
import type { StudyPage } from '../../src/ui/study/types.js'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function page(items: [string, number, number, number?][], scale = 1) {
  const layer = document.createElement('div')
  document.body.append(layer)
  const rectangle = (x: number, y: number, width: number, height: number) =>
    new DOMRect(12 + x * scale, 20 + y * scale, width * scale, height * scale)
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(rectangle(0, 0, 600, 800))
  for (const [text, x, y, width = 150] of items) {
    const span = document.createElement('span')
    span.textContent = text
    vi.spyOn(span, 'getBoundingClientRect').mockReturnValue(rectangle(x, y, width, 12))
    layer.append(span, document.createElement('br'))
  }
  const selected: string[] = []
  const range = new Range()
  Object.defineProperty(range, 'getClientRects', {
    value: () => {
      selected.push(range.toString())
      return [range.startContainer.parentElement!.getBoundingClientRect()]
    },
  })
  vi.spyOn(document, 'createRange').mockReturnValue(range)
  return { layer, selected }
}

it('uses the original UTF-16 ranges across line breaks and keeps scientific symbols intact', () => {
  const { layer, selected } = page([
    ['🌱 This coeﬃcient of inter-', 30, 80],
    ['annual variability was −1.25 (p < 0.05). Rest.', 30, 100],
  ])
  const match = locateStudyCitation(layer, 'coefficient of interannual variability was -1.25 (p < 0.05).')
  expect(match.state).toBe('found')
  expect(selected).toEqual(['coeﬃcient of inter-', 'annual variability was −1.25 (p < 0.05).'])
  expect(match.rects).toEqual([
    [0.05, 0.1, 0.3, 0.115],
    [0.05, 0.125, 0.3, 0.14],
  ])
})

it('measures the contributing runs only when the PDF alternates two columns', () => {
  const { layer, selected } = page([
    ['Canopy cover', 30, 100],
    ['Unrelated text', 330, 100],
    ['rose by 3.5%.', 30, 120],
    ['after rain.', 330, 120],
  ])
  const match = locateStudyCitation(layer, 'Canopy cover rose by 3.5%.')
  expect(match.state).toBe('found')
  expect(selected).toEqual(['Canopy cover', 'rose by 3.5%.'])
  expect(match.rects.every((rect) => rect[2] < 0.5)).toBe(true)
})

it('uses OCR geometry, and keeps the highlighted location stable at another zoom', () => {
  const items: [string, number, number][] = [
    ['草地群落', 60, 100],
    ['地上净初级生产力', 60, 120],
  ]
  const a = page(items)
  a.layer.dataset.ocr = 'true'
  const match = locateStudyCitation(a.layer, '草地群落地上净初级生产力')
  expect(match.state).toBe('ocr')
  const b = page(items, 2)
  expect(locateStudyCitation(b.layer, '草地群落地上净初级生产力').rects).toEqual(match.rects)
})

it('refuses duplicate, empty, page-length and numerically incorrect evidence', () => {
  const { layer, selected } = page([
    ['The measured effect was −1.25 (p < 0.05).', 30, 120],
    ['n = 24, n = 24', 30, 140],
  ])
  for (const bad of [
    '1.25 (p < 0.05)',
    'The measured effect was −1.2',
    'The measured effect was 1.25 (p < 0.05).',
    'The measured effect was −125 (p < 0.05).',
    'The measured effect was −1.25 (p > 0.05).',
  ]) {
    expect(locateStudyCitation(layer, bad)).toEqual({ state: 'missing', rects: [] })
  }
  expect(locateStudyCitation(layer, 'n = 24')).toEqual({ state: 'ambiguous', rects: [] })
  for (const value of ['', 'text '.repeat(150)])
    expect(locateStudyCitation(layer, value)).toEqual({ state: 'page', rects: [] })
  expect(selected).toEqual([])
})

it('uses small formula regions only when the complete quote belongs to an unchanged native block', () => {
  const { layer } = page([['H = …', 45, 120]])
  const text = 'Introduction\n\nE = H / ln S\n\nOther observations'
  const row: StudyPage = {
    origin: 'native',
    page: 1,
    text,
    layout: {
      headings: [],
      running: [],
      columns: 1,
      regions: [{ start: text.indexOf('E ='), rect: [0.2, 0.3, 0.45, 0.4] }],
    },
  }
  expect(locateStudyCitation(layer, 'E = H / ln S', row)).toEqual({ state: 'region', rects: [[0.2, 0.3, 0.45, 0.4]] })
  expect(locateStudyCitation(layer, 'Other observations', row).state).toBe('missing')
  expect(locateStudyCitation(layer, 'E = H / ln S', { ...row, origin: 'edited' }).rects).toEqual([])
  row.layout!.regions[0]!.rect = [0, 0, 1, 1]
  expect(locateStudyCitation(layer, 'E = H / ln S', row).rects).toEqual([])
})

it('shows a complete verified paragraph when its adjacent equation is unreadable', () => {
  const { layer, selected } = page([
    ['The Pielou index is defined as follows:', 30, 100],
    ['H lnE = ?…', 60, 120],
  ])
  const quote = 'The Pielou index is defined as follows:\n\nE = H / ln S'
  const row: StudyPage = { page: 6, text: quote, origin: 'native' }
  expect(locateStudyCitation(layer, quote, row).state).toBe('partial')
  expect(selected).toEqual(['The Pielou index is defined as follows:'])
  expect(locateStudyCitation(layer, quote, { ...row, origin: 'edited' }).state).toBe('missing')
  expect(locateStudyCitation(layer, quote.replace('H /', 'G /'), row).state).toBe('missing')
})

it('highlights only cited table cells and disambiguates a repeated year by other cells on the same line', () => {
  const { layer, selected } = page([
    ['Arsari Forest', 40, 100, 80],
    ['2021', 410, 100, 30],
    ['E116°34’', 150, 115, 45],
    ['Bangkirai Hill', 40, 130, 80],
    ['S01°02’', 150, 130, 45],
    ['80', 230, 130, 15],
    ['48', 290, 130, 15],
    ['1.92', 350, 130, 25],
    ['2021', 410, 130, 30],
    ['Secondary forest', 450, 130, 100],
  ])
  const quote = 'E116°34’\nS01°02’\n\n80\n\n48\n\n1.92\n\n2021'
  const row: StudyPage = { page: 5, text: quote, origin: 'native' }
  const result = locateStudyCitation(layer, quote, row)
  expect(result.state).toBe('found')
  expect(result.kind).toBe('table')
  expect(result.rects).toHaveLength(6)
  expect(result.rects.at(-1)?.[1]).toBe(130 / 800)
  expect(selected).toEqual(['E116°34’', 'S01°02’', '80', '48', '1.92', '2021'])
  expect(locateStudyCitation(layer, quote, { ...row, origin: 'edited' }).rects).toEqual([])
  const changed = quote.replace('1.92', '−1.92')
  expect(locateStudyCitation(layer, changed, { ...row, text: changed }).rects).toEqual([])
})

it('does not assign a repeated number to one of several supported rows or combine distant rows', () => {
  const { layer, selected } = page([
    ['Forest A', 40, 100, 80],
    ['15', 150, 100, 15],
    ['20', 220, 100, 15],
    ['2019', 300, 100, 30],
    ['Forest B', 40, 115, 80],
    ['42', 150, 115, 15],
    ['20', 220, 115, 15],
    ['2021', 300, 115, 30],
    ['Forest C', 40, 350, 80],
    ['12', 150, 350, 15],
  ])
  for (const quote of ['Forest A\n\n15\n\n42\n\n20\n\nForest B', 'Forest B\n\n42\n\n2021\n\n12\n\nForest C']) {
    const row: StudyPage = { page: 5, text: quote, origin: 'native' }
    expect(locateStudyCitation(layer, quote, row).rects).toEqual([])
  }
  expect(selected).toEqual([])
})

it('returns exact offsets for an abstract without altering its original typography', () => {
  const phrase = '植物 — A\u00adﬀorestation in Cafe\u0301'
  const text = 'Notes. ' + phrase + '.'
  const hit = citationSpan(text, '植物 — Afforestation in Café')!
  expect(text.slice(hit.start, hit.end)).toBe(phrase)
  expect(citationSpan(text + ' ' + text, '植物 — Afforestation in Café')).toBeUndefined()
})
