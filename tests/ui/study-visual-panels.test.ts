import { afterEach, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfOcrResult } from '../../src/protocol/pdf-ocr.js'
import type { PdfRect } from '../../src/protocol/pdf-reading.js'
import { locateVisualPanel } from '../../src/ui/study/visual-panels.js'

const signal = new AbortController().signal
const frame: PdfRect = [0.125, 0.25, 0.875, 0.75]
const caption = 'Figure 3. (a) Grassland and (b) Peatland.'
const native = (str: string, x: number, y: number) => ({
  str,
  width: 8,
  height: 8,
  transform: [8, 0, 0, 8, x, 192 - y],
})
const line = (text: string, x: number, y: number) => ({
  text,
  rect: [x, y, x + 0.016, y + 0.022] as PdfRect,
  confidence: 1,
})
function setup(xs: number[], ys: number[], items: ReturnType<typeof native>[] = []) {
  const ocr = vi.fn(async (): Promise<PdfOcrResult> => ({ engine: 'system', lines: [] }))
  const ctx = {
    fillRect: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      // Simulated panels with off-centre printed gutters. Image evidence,
      // not the nominal number of columns, determines each split.
      const data = new Uint8ClampedArray(w * h * 4).fill(255)
      for (let y = 0, k = 0; y < h; y++) {
        for (let x = 0; x < w; x++, k += 4) {
          if (xs.some((i) => Math.abs(x + 0.5 - i * w) < 5) || ys.some((i) => Math.abs(y + 0.5 - i * h) < 5)) continue
          data[k] = data[k + 1] = data[k + 2] = 0
        }
      }
      return { data }
    },
  }
  const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => 'data:image/png;base64,ZGF3bg==' }
  vi.stubGlobal('document', { createElement: () => canvas })
  vi.stubGlobal('window', { literature: { ocr } })
  const task = { promise: Promise.resolve(), cancel: vi.fn() }
  const proxy = {
    getTextContent: vi.fn(async () => ({ items })),
    getViewport: ({ scale }: { scale: number }) => ({
      width: 200 * scale,
      height: 200 * scale,
      transform: [scale, 0, 0, -scale, 0, 200 * scale],
    }),
    render: vi.fn(() => task),
    cleanup: vi.fn(),
  }
  const doc = { numPages: 1, getPage: vi.fn(async () => proxy) } as unknown as PDFDocumentProxy
  return { doc, proxy, ocr, task, canvas }
}
afterEach(() => vi.unstubAllGlobals())

it('uses the printed labels even in reverse order and never touches the reader canvas or page lifecycle', async () => {
  const { doc, proxy, ocr, canvas } = setup(
    [0.46],
    [],
    [native('(B)', 27, 56), native('(A)', 98, 56), native('B', 16, 180)],
  )
  const a = await locateVisualPanel(doc, 1, frame, 'a', caption, signal)
  const b = await locateVisualPanel(doc, 1, frame, 'B', caption, signal)
  expect(a).toEqual([frame[0] + 0.75 * 0.46, frame[1], frame[2], frame[3]])
  expect(b).toEqual([frame[0], frame[1], a![0], frame[3]])
  expect(ocr).not.toHaveBeenCalled()
  expect(proxy.cleanup).not.toHaveBeenCalled()
  expect(proxy.render).toHaveBeenCalledTimes(1)
  expect(canvas.width).toBe(0)
  expect(canvas.height).toBe(0)
  expect(await locateVisualPanel(doc, 1, frame, 'c', caption, signal)).toBeUndefined()
})

it('uses stored normalized page OCR directly, including stacked bare labels', async () => {
  const { doc, proxy, ocr } = setup([], [0.55])
  const labels: PdfOcrResult = { engine: 'system', lines: [line('A', 0.15, 0.27), line('B', 0.15, 0.55)] }
  expect(await locateVisualPanel(doc, 1, frame, 'b', caption, signal, labels)).toEqual([0.125, 0.525, 0.875, 0.75])
  expect(ocr).not.toHaveBeenCalled()
  expect(proxy.getTextContent).not.toHaveBeenCalled()
})

it('recognises local raster labels joined to ticks and splits a two-row mirrored plot grid', async () => {
  const { doc, ocr } = setup([0.25, 0.5, 0.75], [0.46])
  const lines = [...'abcdefgh'].map((letter, i) =>
    line('(' + letter + ')' + (i === 1 ? ' -80' : ''), 0.09 + (i % 4) * 0.23, i < 4 ? 0.1 : 0.8),
  )
  lines.push(line('E', 0.055, 0.35)) // vertical axis unit, not panel e
  ocr.mockResolvedValue({ engine: 'system', lines })
  const text = 'Figure 3. Respiration (a–d) and photosynthesis (e–h).'
  expect(await locateVisualPanel(doc, 1, frame, 'b', text, signal)).toEqual([0.3125, 0.25, 0.5, 0.48])
  expect(await locateVisualPanel(doc, 1, frame, 'h', text, signal)).toEqual([0.6875, 0.48, 0.875, 0.75])
  expect(ocr).toHaveBeenCalledExactlyOnceWith('ZGF3bg==')
})

it('locates only unambiguous bracketed panels when a sibling is misread on the same raster grid', async () => {
  const text = 'Figure 5. pH (a), biomass (b), enzymes (c), carbon (d), soil (e), stock (f).'
  for (const last of ['(D)', '(1)', '(t)']) {
    const { doc, ocr } = setup([1 / 3, 2 / 3], [0.5])
    vi.stubGlobal('window', { literatureHost: { dockOcr: ocr } })
    const lines = ['(a)', '(b)', '_ (c)', '(d)', '(e)', last].map((s, i) =>
      line(s, 0.08 + (i % 3) * 0.31, i < 3 ? 0.1 : 0.55),
    )
    ocr.mockResolvedValue({ engine: 'system', lines })
    expect(await locateVisualPanel(doc, 1, frame, 'b', text, signal)).toEqual([0.375, 0.25, 0.625, 0.5])
    expect(await locateVisualPanel(doc, 1, frame, 'f', text, signal)).toBeUndefined()
    if (last === '(D)') expect(await locateVisualPanel(doc, 1, frame, 'd', text, signal)).toBeUndefined()
    ocr.mockResolvedValue({ engine: 'system', lines: lines.slice(0, -1) })
    expect(await locateVisualPanel(doc, 1, frame, 'b', text, signal)).toBeUndefined()
  }
})

it('never subdivides a connected plot, an unlabeled split or a partial or ambiguous sequence', async () => {
  const a = native('(a)', 30, 55),
    b = native('(b)', 105, 55)
  const connected = setup([], [], [a, b])
  expect(await locateVisualPanel(connected.doc, 1, frame, 'a', caption, signal)).toBeUndefined()
  expect(connected.ocr).not.toHaveBeenCalled()
  for (const items of [[], [a], [a, b, native('(a)', 48, 95)], [a, native('(b)', 112, 117)]]) {
    const { doc } = setup([0.5], [], items)
    expect(await locateVisualPanel(doc, 1, frame, 'a', caption, signal)).toBeUndefined()
  }
  const { doc } = setup([0.5], [0.5], [a, b])
  expect(await locateVisualPanel(doc, 1, frame, 'a', 'Figure 3. (a–d) Soil.', signal)).toBeUndefined()
})

it('handles invalid requests and unsupported OCR without mislabeling an entire figure', async () => {
  const { doc, ocr, canvas } = setup([0.5], [])
  expect(await locateVisualPanel(doc, 2, frame, 'a', caption, signal)).toBeUndefined()
  expect(await locateVisualPanel(doc, 1, frame, '3a', caption, signal)).toBeUndefined()
  expect(await locateVisualPanel(doc, 1, [0, 0, 2, 1], 'a', caption, signal)).toBeUndefined()
  expect(doc.getPage).not.toHaveBeenCalled()
  ocr.mockRejectedValue(new Error('unsupported'))
  expect(await locateVisualPanel(doc, 1, frame, 'b', caption, signal)).toBeUndefined()
  expect(canvas.width).toBe(0)
})

it('discards delayed OCR after switching papers, even if the native service is still working', async () => {
  const { doc, ocr, canvas } = setup([0.5], [])
  const job = new AbortController()
  ocr.mockImplementation(async () => {
    queueMicrotask(() => job.abort())
    return new Promise<PdfOcrResult>(() => {})
  })
  await expect(locateVisualPanel(doc, 1, frame, 'a', caption, job.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(canvas.width).toBe(0)
})
