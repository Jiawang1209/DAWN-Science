import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'
import type { PdfRect } from '../../protocol/pdf-reading.js'
import { project } from './structure-layout.js'

type Point = { x: number; y: number }
type Line = { text: string; rect: PdfRect; confidence?: number | null }
const alphabet = 'abcdefghijklmnopqrstuvwxyz'
const width = (r: PdfRect) => r[2] - r[0]
const height = (r: PdfRect) => r[3] - r[1]
const inside = (r: PdfRect, x: number, y: number) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]

// Match a printed label, including an OCR line like "(b) −80" where an
// adjacent tick was joined to the label. Never use a word's first letter.
function markers(lines: Line[], bounds: PdfRect) {
  const wrapped = new Map<string, Point | null>(),
    plain = new Map<string, Point | null>()
  for (const { text, rect, confidence } of lines) {
    if ((confidence ?? 1) < 0.45 || text.length > 80) continue
    const value = text.trim().normalize('NFKC').toLowerCase()
    const match = /^(?:\(([a-z])\)|([a-z])[).](?=\s|$)|([a-z])$)/.exec(value)
    if (!match) continue
    const key = (match[1] ?? match[2] ?? match[3])!
    const x = rect[0] + (width(rect) * match[0].length) / value.length / 2
    const y = (rect[1] + rect[3]) / 2
    if (!inside(bounds, x, y)) continue
    const p = { x: (x - bounds[0]) / width(bounds), y: (y - bounds[1]) / height(bounds) }
    const result = match[3] ? plain : wrapped
    const old = result.get(key)
    if (old === undefined) result.set(key, p)
    else if (old && Math.hypot(old.x - p.x, old.y - p.y) > 0.03) result.set(key, null)
  }
  // A rotated axis unit such as E is often a standalone letter. Do not
  // mix it with a complete sequence of parenthesized markers.
  return wrapped.size ? wrapped : plain
}

// Work with the actual gutters of the rendered image. Equal spacing is
// only a search prior; a cut through an axis, series or photo is forbidden.
function gutters(projection: Uint32Array, span: number) {
  const out: number[] = []
  let start = 0
  for (let i = 0; i < projection.length; i++) {
    if (projection[i]! <= Math.floor(span * 0.001)) continue
    if (start && i - start >= Math.max(3, projection.length * 0.004)) {
      out.push((i + start) / (2 * projection.length))
    }
    start = i + 1
  }
  return out
}

function cuts(positions: number[], count: number) {
  const result = [0]
  for (let i = 1; i < count; i++) {
    const delta = (x: number) => Math.abs(x * count - i)
    const best = positions.reduce((a, b) => (delta(a) < delta(b) ? a : b), 0)
    if (delta(best) > 0.22) return
    result.push(best)
  }
  return [...result, 1]
}

function layout(labels: Map<string, Point | null>, caption: string, xs: number[], ys: number[]) {
  const printed = new Set<string>()
  for (const m of caption
    .normalize('NFKC')
    .toLowerCase()
    .matchAll(/(?:\(|\b)([a-z])\)/g))
    printed.add(m[1]!)
  for (const m of caption
    .normalize('NFKC')
    .toLowerCase()
    .matchAll(/\b([a-z])\s*[-–—]\s*([a-z])\b/g)) {
    const first = alphabet.indexOf(m[1]!),
      end = alphabet.indexOf(m[2]!)
    if (first === 0 || printed.has(alphabet[first - 1]!)) {
      for (let i = first; i <= end; i++) printed.add(alphabet[i]!)
    }
  }
  const points: Point[] = []
  for (const key of alphabet) {
    const point = labels.get(key)
    if (!point) {
      if (printed.has(key) || point === null) return
      break
    }
    points.push(point)
  }
  if (points.length < 2) return
  let answer: PdfRect[] | undefined
  for (let cols = 1; cols <= Math.min(8, points.length); cols++) {
    const rows = points.length / cols
    if (!Number.isInteger(rows) || rows > 8) continue
    const x = cuts(xs, cols),
      y = cuts(ys, rows)
    if (!x || !y) continue
    const cells = new Set<number>()
    const localX: number[] = [],
      localY: number[] = []
    const rowY = Array.from({ length: rows }, () => [] as number[])
    const boxes: PdfRect[] = []
    // Follow the actual labels, including column-major and reversed order.
    for (const p of points) {
      const i = x.findIndex((v) => v > p.x) - 1
      const j = y.findIndex((v) => v > p.y) - 1
      if (i < 0 || j < 0) break
      cells.add(j * cols + i)
      const r: PdfRect = [x[i]!, y[j]!, x[i + 1]!, y[j + 1]!]
      localX.push((p.x - r[0]) / width(r))
      localY.push((p.y - r[1]) / height(r))
      rowY[j]!.push(localY.at(-1)!)
      boxes.push(r)
    }
    if (cells.size !== points.length) continue
    // Markers must be in corresponding positions. This rejects isolated
    // legend letters and axis symbols in unrelated parts of a single plot.
    const spread = (a: number[]) => Math.max(...a) - Math.min(...a)
    // In stacked plots with a shared baseline, the upper labels can be
    // at the top and lower ones at the bottom. Each row must still agree.
    const mirrored = cols > 1 && rowY.every((a) => spread(a) < 0.12)
    if (spread(localX) > 0.28 || (spread(localY) > 0.28 && !mirrored)) continue
    if (answer) return
    answer = boxes
  }
  return answer
}

// A small "(f)" can be read as "(1)" or a second "(D)". The brackets
// still locate a printed marker, but never assign that cell a letter.
// Require an explicit, complete caption and a matching grid of markers.
function verifiedSibling(lines: Line[], bounds: PdfRect, caption: string, index: number, xs: number[], ys: number[]) {
  const keys = new Set(
    Array.from(
      caption
        .normalize('NFKC')
        .toLowerCase()
        .matchAll(/\(([a-z])\)/g),
      (m) => m[1]!,
    ),
  )
  if (keys.size < 4 || index >= keys.size || [...alphabet.slice(0, keys.size)].some((k) => !keys.has(k))) return
  // A short axis stroke can precede a label on the same OCR line.
  const labels = lines.flatMap((line) => {
    if ((line.confidence ?? 1) < 0.65) return []
    const value = line.text.trim().normalize('NFKC')
    const tag = /^(?:[_−–-]\s*)?(\([a-z0-9]\))$/i.exec(value)?.[1]
    return tag ? [{ ...line, text: tag }] : []
  })
  if (labels.length !== keys.size) return
  const known = markers(labels, bounds)
  const target = known.get(alphabet[index]!)
  if (!target || [...keys].filter((k) => !known.get(k)).length > 2) return
  // Use temporary IDs only to verify positions, preserving repeated
  // symbols as separate cells. The requested label itself must be unique.
  const numbered = markers(
    labels.map((l, i) => ({ ...l, text: '(' + alphabet[i] + ')' })),
    bounds,
  )
  const grid = layout(numbered, caption, xs, ys)
  if (grid?.length !== keys.size) return
  return grid.find((cell) => inside(cell, target.x, target.y))
}

// The local OCR bridge may still be busy after navigation. Release the
// temporary canvas immediately; a late result must never update the reader.
async function readLabels(pending: Promise<PdfOcrResult>, signal: AbortSignal) {
  let cancel!: () => void
  const stopped = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([pending, stopped])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

// Cache just the last successful set of coordinates for the open document.
// Neither the temporary canvas nor the OCR output is kept by the reader.
const last = new WeakMap<PDFDocumentProxy, { key: string; boxes: PdfRect[] }>()

export async function locateVisualPanel(
  doc: PDFDocumentProxy,
  page: number,
  rect: PdfRect,
  panel: string,
  caption: string,
  signal: AbortSignal,
  ocr?: PdfOcrResult,
): Promise<PdfRect | undefined> {
  signal.throwIfAborted()
  if (!/^[a-z]$/i.test(panel) || !Number.isInteger(page) || page < 1 || page > doc.numPages) return
  if (rect.some((n) => !Number.isFinite(n) || n < 0 || n > 1) || width(rect) <= 0 || height(rect) <= 0) return
  const key = [page, ...rect, caption].join(':')
  const index = alphabet.indexOf(panel.toLowerCase())
  const previous = last.get(doc)
  if (!ocr && previous?.key === key) return previous.boxes[index]?.slice() as PdfRect | undefined
  const proxy = await doc.getPage(page)
  signal.throwIfAborted()
  const natural = proxy.getViewport({ scale: 1 })
  const w = width(rect) * natural.width,
    h = height(rect) * natural.height
  const scale = Math.min(4, 1400 / Math.max(w, h), Math.sqrt(1_600_000 / (w * h)))
  if (!(Math.min(w, h) * scale >= 60) || typeof document === 'undefined') return
  const viewport = proxy.getViewport({ scale })
  const canvas = document.createElement('canvas')
  // Keep the labels away from the OCR input edges. Gray scan noise is
  // tolerated in the projections, but a connected plot must stay intact.
  const pad = 24
  const W = Math.ceil(w * scale),
    H = Math.ceil(h * scale)
  canvas.width = W + pad * 2
  canvas.height = H + pad * 2
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const task = proxy.render({
      canvas,
      viewport,
      transform: [1, 0, 0, 1, pad - rect[0] * viewport.width, pad - rect[1] * viewport.height],
    })
    const cancel = () => task.cancel()
    signal.addEventListener('abort', cancel, { once: true })
    try {
      await task.promise
    } finally {
      signal.removeEventListener('abort', cancel)
    }
    signal.throwIfAborted()
    const { data } = ctx.getImageData(pad, pad, W, H)
    const across = new Uint32Array(W),
      down = new Uint32Array(H)
    for (let y = 0, k = 0; y < H; y++) {
      for (let x = 0; x < W; x++, k += 4) {
        if (data[k + 3]! < 128 || Math.min(data[k]!, data[k + 1]!, data[k + 2]!) > 194) continue
        across[x]!++
        down[y]!++
      }
    }
    const xs = gutters(across, H),
      ys = gutters(down, W)
    if (!xs.length && !ys.length) return
    let boxes = ocr && layout(markers(ocr.lines, rect), caption, xs, ys)
    if (!boxes) {
      const { items } = await proxy.getTextContent()
      signal.throwIfAborted()
      if (items.length <= 12000) {
        const lines = project(
          items.filter((i) => 'str' in i),
          natural,
        )
        boxes = layout(markers(lines, rect), caption, xs, ys)
      }
    }
    const recognise = typeof window !== 'undefined' && (window.literature?.ocr ?? window.literatureHost?.dockOcr)
    let verified: PdfRect | undefined
    if (!boxes && recognise) {
      // Raster labels never appear in getTextContent(). Only the user's
      // requested figure goes to DAWN's on-device OCR, never to a provider.
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, pad)
      ctx.fillRect(0, H + pad, canvas.width, pad)
      ctx.fillRect(0, 0, pad, canvas.height)
      ctx.fillRect(W + pad, 0, pad, canvas.height)
      const png = canvas.toDataURL('image/png').split(',')[1]
      if (png && png.length <= 6_000_000) {
        const result = await readLabels(recognise(png), signal)
        signal.throwIfAborted()
        const dx = pad / canvas.width,
          dy = pad / canvas.height
        const bounds: PdfRect = [dx, dy, 1 - dx, 1 - dy]
        boxes = layout(markers(result.lines, bounds), caption, xs, ys)
        if (!boxes) verified = verifiedSibling(result.lines, bounds, caption, index, xs, ys)
      }
    }
    const toPage = ([a, b, c, d]: PdfRect): PdfRect => [
      rect[0] + a * width(rect),
      rect[1] + b * height(rect),
      rect[0] + c * width(rect),
      rect[1] + d * height(rect),
    ]
    if (!boxes) return verified && toPage(verified)
    const absolute = boxes.map(toPage)
    if (!ocr) last.set(doc, { key, boxes: absolute })
    return absolute[index]?.slice() as PdfRect | undefined
  } catch {
    signal.throwIfAborted()
    // Missing OCR support or a canvas failure leaves the parent available.
    return
  } finally {
    canvas.width = canvas.height = 0
  }
}
