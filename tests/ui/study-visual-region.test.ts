import { expect, it, vi } from 'vitest'
import { OPS, type PDFDocumentProxy } from 'pdfjs-dist'
import { locateVisualRegion, precedingVisualRegion } from '../../src/ui/study/visual-region.js'

// Exercise the same PDF.js coordinate transforms, with Node's platform shims.
vi.mock('pdfjs-dist', async () => import('pdfjs-dist/legacy/build/pdf.mjs'))

const signal = new AbortController().signal
const fig = { kind: 'figure', number: '3', caption: 'Figure 3. Richness by site.' } as const
const table = { kind: 'table', number: '1', caption: 'Table 1. Sample sizes.' } as const
// Test fixtures use top-left coordinates in a 1000 x 1000 viewport.
const text = (str: string, x: number, y: number, width = 320) => ({
  str,
  width,
  height: 12,
  transform: [12, 0, 0, 12, x, 988 - y],
})
type Step = [number, unknown[]]
const image = (x: number, y: number, w: number, h: number): Step[] => [
  [OPS.save, []],
  [OPS.transform, [w, 0, 0, h, x, 1000 - y - h]],
  [OPS.paintImageXObject, ['image']],
  [OPS.restore, []],
]
const path = (x: number, y: number, w: number, h = 1): Step => [
  OPS.constructPath,
  [OPS.stroke, [], new Float32Array([x, 1000 - y - h, x + w, 1000 - y])],
]
const sheet = (items: ReturnType<typeof text>[], steps: Step[]) => ({
  getTextContent: async () => ({ items }),
  getViewport: () => ({ width: 1000, height: 1000, transform: [1, 0, 0, -1, 0, 1000] }),
  getOperatorList: vi.fn(async () => ({ fnArray: steps.map((s) => s[0]), argsArray: steps.map((s) => s[1]) })),
  cleanup: vi.fn(),
})
const pdf = (...pages: ReturnType<typeof sheet>[]) =>
  ({ numPages: pages.length, getPage: vi.fn(async (n: number) => pages[n - 1]) }) as unknown as PDFDocumentProxy

it('follows the local caption instead of a body reference or the other drawing on the page', async () => {
  const thePage = sheet(
    [text(fig.caption, 90, 320), text('Figure 3 shows the response.', 90, 400), text('Figure 4. Survival.', 90, 850)],
    [...image(100, 90, 290, 220), ...image(90, 510, 440, 320)],
  )
  const doc = pdf(thePage)
  expect(await locateVisualRegion(doc, 1, { ...fig, number: '3a' }, signal)).toEqual([0.1, 0.09, 0.39, 0.31])
  expect(await locateVisualRegion(doc, 1, { ...fig, caption: 'Figure 4. Survival.', number: '4' }, signal)).toEqual([
    0.09, 0.51, 0.53, 0.83,
  ])
  expect(thePage.cleanup).not.toHaveBeenCalled()
})

it('keeps sibling panels together, including a nested form, without highlighting a different column', async () => {
  const doc = pdf(
    sheet(
      [text(fig.caption, 50, 370, 410), text('Figure 4. Next panel.', 550, 370, 400)],
      [
        [OPS.paintFormXObjectBegin, [[1, 0, 0, 1, 50, 0]]],
        ...image(0, 80, 195, 280),
        [OPS.paintFormXObjectEnd, []],
        ...image(255, 80, 200, 280),
        ...image(550, 80, 400, 280),
      ],
    ),
  )
  expect(await locateVisualRegion(doc, 1, fig, signal)).toEqual([0.05, 0.08, 0.455, 0.36])
})

it('includes vector axes and axis text and leaves the next paragraph alone', async () => {
  const doc = pdf(
    sheet(
      [text('Year', 180, 336, 40), text(fig.caption, 70, 370), text('Publication year.', 70, 410)],
      [path(100, 100, 2, 225), path(100, 325, 300), path(120, 120, 220, 160)],
    ),
  )
  expect(await locateVisualRegion(doc, 1, fig, signal)).toEqual([0.1, 0.1, 0.4, 0.348])
})

it('joins segmented rules within the cited table and stops at the notes and neighbouring column', async () => {
  const doc = pdf(
    sheet(
      [text(table.caption, 100, 100), text('Note: bias', 100, 230), text('Table 2. Different sites.', 550, 100)],
      [
        ...[130, 151, 172, 193, 214].flatMap((y) => [path(100, y, 180), path(281, y, 180), path(550, y, 390)]),
        path(100, 265, 361),
      ],
    ),
  )
  expect(await locateVisualRegion(doc, 1, table, signal)).toEqual([0.1, 0.13, 0.461, 0.215])
})

it('traces a long shaded table through its cells, past the short header rules', async () => {
  const doc = pdf(
    sheet(
      [text(table.caption, 100, 100)],
      [
        path(100, 130, 360),
        path(100, 151, 360),
        path(100, 172, 360),
        path(100, 550, 360),
        ...Array.from({ length: 18 }, (_, i) => path(100, 172 + i * 21, 180, 21)),
        path(100, 940, 360),
      ],
    ),
  )
  expect(await locateVisualRegion(doc, 1, table, signal)).toEqual([0.1, 0.13, 0.46, 0.551])
})

it('never outlines a whole scan, a text-only mention or an ambiguous or stale caption', async () => {
  const only = sheet([text(fig.caption, 100, 420)], image(0, 0, 1000, 1000))
  expect(await locateVisualRegion(pdf(only), 1, fig, signal)).toBeUndefined()
  for (const lines of [
    [text('Figure 3 shows the data.', 100, 420)],
    [text(fig.caption, 100, 420), text(fig.caption, 100, 820)],
    [text('Figure 3. Different data.', 100, 420)],
  ]) {
    const current = sheet(lines, image(100, 120, 380, 290))
    expect(await locateVisualRegion(pdf(current), 1, fig, signal)).toBeUndefined()
    expect(current.getOperatorList).not.toHaveBeenCalled()
  }
})

it('accepts a single preceding plate with running headers, rejects unrelated pages and tables', async () => {
  const legend = sheet([text(fig.caption, 100, 81)], [])
  const plate = sheet([text('Journal', 80, 30), text('8', 480, 955, 10)], image(80, 78, 780, 831))
  expect(await precedingVisualRegion(pdf(plate, legend), 2, fig, signal)).toEqual([0.08, 0.078, 0.86, 0.909])
  const captionAfterBody = sheet([text('Some ordinary prose', 100, 120), text(fig.caption, 100, 220)], [])
  expect(await precedingVisualRegion(pdf(plate, captionAfterBody), 2, fig, signal)).toBeUndefined()
  expect(await precedingVisualRegion(pdf(plate, legend), 2, table, signal)).toBeUndefined()
  const previous = sheet([text('Another paragraph', 100, 90)], image(80, 135, 780, 740))
  expect(await precedingVisualRegion(pdf(previous, legend), 2, fig, signal)).toBeUndefined()
  const several = sheet([], [...image(100, 80, 780, 820), ...image(100, 310, 330, 310)])
  expect(await precedingVisualRegion(pdf(several, legend), 2, fig, signal)).toBeUndefined()
})

it('does not continue an abandoned job or request pages outside the document', async () => {
  const current = sheet([text(fig.caption, 100, 420)], image(100, 120, 380, 290))
  const doc = pdf(current)
  expect(await locateVisualRegion(doc, 2, fig, signal)).toBeUndefined()
  expect(doc.getPage).not.toHaveBeenCalled()
  const job = new AbortController()
  const pending = locateVisualRegion(doc, 1, fig, job.signal)
  job.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(current.getOperatorList).not.toHaveBeenCalled()
})

it('does not add the blank strip between a caption divider and the header to the crop', async () => {
  const rows = [text(table.caption, 100, 100), text('Climate', 100, 156, 75), text('Season', 300, 156, 75)]
  const doc = pdf(
    sheet(
      rows,
      [130, 151, 176, 201].map((y) => path(100, y, 360)),
    ),
  )
  expect(await locateVisualRegion(doc, 1, table, signal)).toEqual([0.1, 0.151, 0.46, 0.202])
})

it('locates a borderless table only when several aligned rows support a tabular block', async () => {
  const rows = [
    text(table.caption, 100, 100),
    ...[
      ['Species', 'Abundance', 'Height'],
      ['Pine', '24', '10'],
      ['Oak', '17', '20'],
    ].flatMap((row, i) => row.map((v, j) => text(v, 100 + j * 120, 128 + i * 17, 65))),
  ]
  const doc = pdf(sheet(rows, []))
  expect(await locateVisualRegion(doc, 1, table, signal)).toEqual([0.1, 0.128, 0.405, 0.174])
})
