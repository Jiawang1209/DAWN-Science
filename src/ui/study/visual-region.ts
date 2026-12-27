import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { PdfRect } from '../../protocol/pdf-reading.js'
import { extractStudySheet, project, type ExtractedSheet } from './structure-layout.js'
import { captionLabel, type VisualTarget } from './visual-index.js'

type Target = Omit<VisualTarget, 'page'>
type Block = ExtractedSheet['blocks'][number]
type Graphics = { images: PdfRect[]; paths: PdfRect[]; scan: boolean }

const width = (a: PdfRect) => a[2] - a[0]
const height = (a: PdfRect) => a[3] - a[1]
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const union = (a: PdfRect, b: PdfRect): PdfRect => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]
const aligned = (a: PdfRect, b: PdfRect) =>
  Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.3 * Math.min(width(a), width(b))

// The rendered page is owned by the reader. Inspect its drawing commands without
// rendering another canvas, touching image buffers or cleaning up the shared page.
export async function graphics(proxy: PDFPageProxy, signal: AbortSignal): Promise<Graphics | undefined> {
  const v = proxy.getViewport({ scale: 1 })
  const [{ OPS, Util }, { fnArray, argsArray }] = await Promise.all([import('pdfjs-dist'), proxy.getOperatorList()])
  signal.throwIfAborted()
  if (fnArray.length > 180000) return
  const images: PdfRect[] = [],
    paths: PdfRect[] = []
  let scan = false
  const stack: number[][] = []
  let transform = v.transform
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i],
      args = argsArray[i]
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) {
      if (stack.length > 100) return
      stack.push(transform)
      if (op === OPS.paintFormXObjectBegin && args?.[0]) transform = Util.transform(transform, args[0])
      continue
    }
    if (op === OPS.restore || op === OPS.paintFormXObjectEnd) {
      transform = stack.pop() ?? v.transform
      continue
    }
    if (op === OPS.transform) {
      transform = Util.transform(transform, args)
      continue
    }
    const image = op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject
    const bounds = image ? [0, 0, 1, 1] : op === OPS.constructPath && args[0] !== OPS.endPath ? args[2] : undefined
    if (!bounds || bounds.length !== 4) continue
    const r: PdfRect = [Infinity, Infinity, -Infinity, -Infinity]
    Util.axialAlignedBoundingBox(bounds, transform, r)
    if (!r.every(Number.isFinite)) continue
    const rect: PdfRect = [clamp(r[0] / v.width), clamp(r[1] / v.height), clamp(r[2] / v.width), clamp(r[3] / v.height)]
    if (width(rect) * height(rect) > 0.85) {
      if (image) scan = true
      continue
    }
    if (image && width(rect) > 0.055 && height(rect) > 0.035) images.push(rect)
    if (!image && (width(rect) > 0.01 || height(rect) > 0.01)) paths.push(rect)
    if (images.length > 300 || paths.length > 16000) return
  }
  return { images, paths, scan }
}

// A single rule may be drawn as one path per column. Join only contiguous
// segments at the same height, leaving the other column of a two-column page out.
function rules(paths: PdfRect[]) {
  const lines: PdfRect[] = []
  const ordered = paths.filter((r) => height(r) < 0.003).sort((a, b) => a[1] - b[1])
  let start = 0
  while (start < ordered.length) {
    let end = start + 1
    while (end < ordered.length && ordered[end]![1] - ordered[start]![1] < 0.0015) end++
    let line: PdfRect | undefined
    for (const r of ordered.slice(start, end).sort((a, b) => a[0] - b[0])) {
      if (line && r[0] <= line[2] + 0.006) line = union(line, r)
      else {
        if (line) lines.push(line)
        line = r
      }
    }
    if (line) lines.push(line)
    start = end
  }
  return lines.filter((r) => width(r) > 0.13)
}

function tableBody(c: PdfRect, blocks: Block[], { images, paths }: Graphics) {
  const below = blocks
    .filter((b) => b.rect[1] >= c[3] - 0.002 && aligned(c, b.rect))
    .sort((a, b) => a.rect[1] - b.rect[1])
  const stop =
    below.find((b) => captionLabel(b.text) || /^(?:notes?:|注[:：]|doi:|https?:)/i.test(b.text))?.rect[1] ?? 1
  const cells = below.filter((b) => b.rect[1] < stop && b.kind === 'table' && b.text.includes('\t'))
  const lines = rules(paths).filter((r) => r[1] >= c[3] - 0.002 && r[1] < stop && aligned(c, r))
  const start = lines.find((r) => r[1] - c[3] < 0.095 && (!cells.length || aligned(r, cells[0]!.rect)))
  if (start) {
    // A caption divider and a header rule may enclose an empty strip.
    // Only discard that divider if no printed cells occupy the strip.
    const next = lines.find(
      (r) =>
        r[1] - start[3] > 0.006 &&
        r[1] - start[3] < 0.025 &&
        Math.abs(r[0] - start[0]) < 0.005 &&
        Math.abs(r[2] - start[2]) < 0.005,
    )
    const first =
      next &&
      below.some((b) => aligned(start, b.rect) && b.rect[1] > start[1] && b.rect[1] < next[1] + 0.015) &&
      !below.some((b) => aligned(start, b.rect) && b.rect[1] < next[1] - 0.002 && b.rect[3] > start[3] + 0.002)
        ? next
        : start
    let last = first,
      count = 1
    for (const line of lines) {
      if (line[1] <= last[1] || Math.abs(line[0] - first[0]) > 0.02 || Math.abs(line[2] - first[2]) > 0.02) continue
      // Some journals shade every cell but only rule the first and last row.
      // Require a chain of aligned cells across a large gap. A footer rule alone
      // must never enlarge the selected table to the bottom of the page.
      if (line[1] - last[3] > 0.08) {
        const bands = [
          ...paths.filter(
            (r) =>
              height(r) > 0.005 &&
              height(r) < 0.06 &&
              width(r) > 0.015 &&
              r[0] >= first[0] - 0.01 &&
              r[2] <= first[2] + 0.01,
          ),
          ...cells.map((b) => b.rect),
        ].sort((a, b) => a[1] - b[1])
        let edge = last[3]
        for (const band of bands) {
          if (band[1] > edge + 0.025) break
          edge = Math.max(edge, band[3])
        }
        if (edge < line[1] - 0.025) break
      }
      if (line[1] - last[1] > 0.004) count++
      last = line
    }
    if (height(union(first, last)) > 0.02 && (count >= 3 || cells.some((b) => b.rect[1] < last[1]))) {
      const body = cells.find((b) => b.rect[1] < last[1])?.rect
      return body ? union(union(first, last), body) : union(first, last)
    }
  }
  const body = cells[0]
  if (body && body.rect[1] - c[3] < 0.085 && body.text.split('\n').filter((row) => row.includes('\t')).length >= 2)
    return body.rect
  const raster = images.filter((r) => r[1] >= c[3] - 0.005 && r[1] - c[3] < 0.045 && r[3] < stop && aligned(c, r))
  if (raster.length === 1) return raster[0]
}

function figureBody(c: PdfRect, blocks: Block[], { images, paths }: Graphics) {
  // Do not cross another caption, table or a paragraph of prose. A short axis
  // title inside a vector plot may be an ordinary text block.
  const barriers = blocks.filter(
    (b) =>
      b.rect[3] < c[1] &&
      aligned(c, b.rect) &&
      (captionLabel(b.text) || b.kind === 'table' || b.text.length > 75 || b.edge),
  )
  const top = Math.max(0, ...barriers.map((b) => b.rect[3]))
  const eligible = (r: PdfRect) => r[1] >= top - 0.003 && r[3] <= c[1] + 0.008 && aligned(c, r)
  const rasters = images.filter(eligible).sort((a, b) => b[3] - a[3])
  const nearest = rasters[0]
  if (nearest && c[1] - nearest[3] < 0.095) {
    // Several panels can be stored separately above one caption.
    let area = nearest
    for (const r of rasters.slice(1)) {
      if (r[3] < area[1] - 0.035) break
      if (aligned(area, r) || Math.abs(r[3] - area[3]) < 0.035) area = union(area, r)
    }
    return area
  }
  // Fold neighbouring path segments into a vector plot, then include axis
  // labels and legend text. A lone page rule or a word is not a plot.
  const marks = paths
    .filter((r) => r[1] >= top - 0.003 && r[3] <= c[1] + 0.008 && r[2] > c[0] - 0.01 && r[0] < c[2] + 0.01)
    .sort((a, b) => b[3] - a[3])
  let plot = marks.find((r) => c[1] - r[3] < 0.09 && (width(r) > 0.09 || height(r) > 0.05))
  if (!plot) return
  for (const r of marks) {
    if (r[3] < plot[1] - 0.025 || r[0] > plot[2] + 0.025 || r[2] < plot[0] - 0.025) continue
    plot = union(plot, r)
  }
  if (width(plot) < 0.12 || height(plot) < 0.055) return
  let area = plot
  for (const b of blocks) {
    const r = b.rect
    if (
      r[1] < top ||
      r[3] > c[1] ||
      r[3] < plot[1] - 0.03 ||
      r[1] > plot[3] + 0.05 ||
      r[0] > plot[2] + 0.05 ||
      r[2] < plot[0] - 0.06
    )
      continue
    area = union(area, r)
  }
  return area
}

async function anchoredPage(doc: PDFDocumentProxy, page: number, visual: Target, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!Number.isInteger(page) || page < 1 || page > doc.numPages) return
  const proxy = await doc.getPage(page)
  signal.throwIfAborted()
  const { items } = await proxy.getTextContent()
  signal.throwIfAborted()
  if (items.length > 12000) return
  const textItems = items.filter((i) => 'str' in i)
  const { blocks } = extractStudySheet(page, textItems, proxy.getViewport({ scale: 1 }))
  const caption = blocks.filter((b) => {
    const id = captionLabel(b.text)
    return id?.kind === visual.kind && id.number === visual.number.toLowerCase().replace(/(\d)[a-z]$/, '$1')
  })
  if (caption.length !== 1) return
  const anchor = caption[0]!
  // Check the stored caption against the actual page again. Numeric equality
  // alone is insufficient on revised papers, scans or ambiguous text layers.
  const key = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '')
      .slice(0, 40)
  const a = key(anchor.text),
    b = key(visual.caption)
  if (!b || !(a.startsWith(b) || b.startsWith(a))) return
  return { proxy, blocks, anchor, textItems }
}

export async function locateVisualRegion(
  doc: PDFDocumentProxy,
  page: number,
  visual: Target,
  signal: AbortSignal,
): Promise<PdfRect | undefined> {
  const match = await anchoredPage(doc, page, visual, signal)
  if (!match) return
  const { proxy, blocks, anchor } = match
  const shapes = await graphics(proxy, signal)
  if (!shapes) return
  if (shapes.scan) {
    // Legacy archives often embed a whole-page raster and a hidden word
    // layer. Read cell positions, not the stream order of those words.
    const { scanRegion } = await import('./scan.js')
    signal.throwIfAborted()
    const lines =
      visual.kind === 'figure'
        ? blocks
        : [
            anchor,
            ...project(match.textItems, proxy.getViewport({ scale: 1 })).filter((r) => r.rect[1] >= anchor.rect[3]),
          ]
    const rect = scanRegion(lines, visual)
    if (rect) return rect
    if (visual.kind === 'figure') {
      const { scanFrame } = await import('./scan-frame.js')
      return scanFrame(proxy, anchor.rect, signal)
    }
  }
  const result = (visual.kind === 'table' ? tableBody : figureBody)(anchor.rect, blocks, shapes)
  if (result && width(result) > 0.09 && height(result) > 0.017 && width(result) * height(result) < 0.85) return result
}

// Some printed journals put a full-page plate on its own sheet and begin
// the next one with its legend. A neighbouring page number alone is not evidence.
// The caller tries this only after failing to identify a figure on the same page.
export async function precedingVisualRegion(
  doc: PDFDocumentProxy,
  page: number,
  visual: Target,
  signal: AbortSignal,
): Promise<PdfRect | undefined> {
  signal.throwIfAborted()
  if (page <= 1 || visual.kind !== 'figure') return
  const current = await anchoredPage(doc, page, visual, signal)
  if (!current || current.anchor.rect[1] > 0.15) return
  if (
    current.blocks.some(
      (b) => b !== current.anchor && b.rect[1] < current.anchor.rect[1] && (b.rect[3] > 0.07 || captionLabel(b.text)),
    )
  )
    return
  const proxy = await doc.getPage(page - 1)
  signal.throwIfAborted()
  const { items } = await proxy.getTextContent()
  signal.throwIfAborted()
  if (items.length > 200) return
  const { blocks } = extractStudySheet(
    page - 1,
    items.filter((i) => 'str' in i),
    proxy.getViewport({ scale: 1 }),
  )
  if (blocks.some((b) => captionLabel(b.text) || b.text.length > 130 || (b.rect[3] > 0.07 && b.rect[1] < 0.93))) return
  const shapes = await graphics(proxy, signal)
  if (shapes?.images.length !== 1 || shapes.paths.some((r) => width(r) * height(r) > 0.03)) return
  const rect = shapes.images[0]!
  if (rect[1] > 0.18 || rect[3] < 0.8 || width(rect) < 0.35 || width(rect) * height(rect) < 0.3) return
  return rect
}
