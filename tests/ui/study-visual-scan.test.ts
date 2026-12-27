import { expect, it } from 'vitest'
import { enclosingFrame } from '../../src/ui/study/scan-frame.js'
import { structuredOcrText } from '../../src/ui/study/structure-layout.js'
import { sparseNative } from '../../src/ui/study/catalog.js'
import { fusedLabels, inkSlope, restoreOcr, scanRegion } from '../../src/ui/study/scan.js'
import { captionLabel } from '../../src/ui/study/visual-index.js'
import type { PdfRect } from '../../src/protocol/pdf-reading.js'
const cell = (text: string, x: number, y: number, w = 0.06, h = 0.012) => ({
  text,
  rect: [x, y, x + w, y + h] as PdfRect,
  confidence: 1,
})
const title = 'TABLE 1. Age and size of individuals.'
const table = { caption: title, kind: 'table', number: '1' }
const cells = [
  cell(title, 0.18, 0.12, 0.64),
  cell('Length and width', 0.1, 0.15, 0.13, 0.032),
  ...[0.15, 0.167, 0.184].flatMap((y) => [0.35, 0.55, 0.76].map((x) => cell('13', x, y))),
]

it('identifies a printed table, preserves the column bounds and finds two fused labels only when numeric baselines agree', () => {
  const area = scanRegion(cells, table)!
  expect(area[1]).toBeGreaterThan(0.13)
  expect(area[0]).toBeLessThan(0.11)
  expect(area[2]).toBeGreaterThan(0.81)
  expect(area[3]).toBeLessThan(0.21)
  const list = fusedLabels(cells)
  expect(list).toHaveLength(1)
  expect(list[0]!.index).toBe(1)
  expect(list[0]!.strips[0]![3]).toBeCloseTo(list[0]!.strips[1]![1], 5)
  expect(fusedLabels(cells.filter((c) => c.rect[0] < 0.7))).toEqual([])
  expect(scanRegion([...cells, cells[0]!], table)).toBeUndefined()
  expect(scanRegion(cells.slice(0, 4), table)).toBeUndefined()
})

it('accepts historic Text-fig labels and confines axis evidence to the same column', () => {
  const caption = 'Text-fig. 2. Population change.'
  expect(captionLabel(caption)).toEqual({ kind: 'figure', number: '2' })
  const target = { kind: 'figure', number: '2', caption }
  const lines = [
    cell(caption, 0.1, 0.46, 0.3),
    cell('150', 0.1, 0.22),
    cell('75', 0.1, 0.32),
    cell('1900', 0.1, 0.43),
    cell('1950', 0.35, 0.43),
    cell('2000', 0.68, 0.44),
  ]
  expect(scanRegion(lines, target)?.[2]).toBeLessThan(0.5)
  expect(scanRegion([lines[0]!, cell('1900', 0.1, 0.43)], target)).toBeUndefined()
  expect(scanRegion(lines, { ...target, caption: 'Text-fig. 2. Other study.' })).toBeUndefined()
})

it('maps normalized OCR bounds back into the original image, including padding and small rotations', () => {
  const line = cell('Reading', 0.3, 0.3, 0.4, 0.4)
  const input = { engine: 'system' as const, lines: [line] }
  const rect = restoreOcr(input, 800, 800, 1000, 1000, 0).lines[0]!.rect
  expect(rect[0]).toBeCloseTo(0.25)
  expect(rect[3]).toBeCloseTo(0.75)
  const turned = restoreOcr(input, 800, 800, 1000, 1000, 0.03).lines[0]!.rect
  expect(turned[0]).toBeLessThan(0.25)
  expect(turned[3]).toBeGreaterThan(0.75)
  expect(restoreOcr({ ...input, lines: [cell('outer', 0, 0, 0.05, 0.05)] }, 800, 800, 1000, 1000, 0).lines).toEqual([])
  expect(input.lines[0]).toEqual(line)
})

it('accepts measurable skew but does not rotate a blank or already straight scan', () => {
  const page = new Uint8ClampedArray(300 * 300 * 4).fill(255)
  expect(inkSlope(page, 300, 300)).toBe(0)
  for (const slope of [0, 0.03, -0.035]) {
    page.fill(255)
    for (let y = 20; y < 280; y += 12)
      for (let x = 20; x < 280; x++) page[(Math.floor(y + x * slope) * 300 + x) * 4] = 0
    expect(inkSlope(page, 300, 300)).toBeCloseTo(slope, 2)
  }
})
it('offers explicit sparse OCR for watermark-only pages, leaving edits, complete and already recognized pages intact', () => {
  const text = 'Downloaded from the archive of an ecological society'
  expect(sparseNative({ origin: 'native', text, page: 1 })).toBe(true)
  expect(sparseNative({ origin: 'native', text: 'Somatic growth was recorded for two summers.', page: 1 })).toBe(false)
  expect(sparseNative({ origin: 'edited', text: '', page: 1 })).toBe(false)
  expect(sparseNative({ origin: 'ocr', text: '12', page: 1 })).toBe(false)
})

it('requires a closed frame directly above the scan caption', () => {
  const pixels = new Uint8ClampedArray(200 * 200 * 4).fill(255)
  const dot = (x: number, y: number) => {
    pixels[4 * (y * 200 + x) + 1] = 0
  }
  for (let x = 20; x < 180; x++) {
    dot(x, 30)
    dot(x, 125)
  }
  for (let y = 30; y <= 125; y++) dot(20, y)
  const caption: PdfRect = [0.23, 0.65, 0.61, 0.67]
  expect(enclosingFrame(pixels, 200, 200, caption)).toBeUndefined()
  for (let y = 30; y <= 125; y++) dot(179, y)
  expect(enclosingFrame(pixels, 200, 200, caption)).toEqual([0.09, 0.14, 0.91, 0.64])
  expect(enclosingFrame(pixels, 200, 200, [0.23, 0.9, 0.61, 0.93])).toBeUndefined()
})

it('keeps separate OCR columns despite a narrow gutter', () => {
  const lines = Array.from({ length: 10 }, (_, i) => [
    cell('The meadow on the left ' + i, 0.04, 0.15 + i * 0.02, 0.4, 0.016),
    cell('The forest on the right ' + i, 0.455, 0.15 + i * 0.02, 0.42, 0.016),
  ]).flat()
  const ordered = structuredOcrText({ engine: 'system', lines })
  expect(ordered.indexOf('left 9')).toBeGreaterThan(0)
  expect(ordered.indexOf('right 0')).toBeGreaterThan(ordered.indexOf('left 9'))
})

it('does not combine a preceding table with the ticks of a separate plot on the scan', () => {
  const caption = 'Figure 3. Abundance.'
  const lines = [
    cell(title, 0.1, 0.12, 0.65),
    cell('Oak', 0.1, 0.16),
    cell('34', 0.3, 0.16),
    cell('70', 0.6, 0.16),
    cell('Pine', 0.1, 0.21),
    cell('52', 0.3, 0.21),
    cell('11', 0.6, 0.21),
    cell('0', 0.1, 0.72),
    cell('5', 0.35, 0.72),
    cell('10', 0.72, 0.72),
    cell(caption, 0.1, 0.74, 0.68),
  ]
  expect(scanRegion(lines, { kind: 'figure', number: '3', caption })).toBeUndefined()
})
