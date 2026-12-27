import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfRect } from '../../protocol/pdf-reading.js'
import type { StudyPaper, StudyVisual } from './types.js'
import { locateVisualRegion, precedingVisualRegion } from './visual-region.js'
import { locateTableSegment, tableSegments } from './visual-tables.js'
import { captionLabel } from './visual-index.js'
import { scanRegion } from './scan.js'

// One resolution path for private previews and navigation (also for old
// discussions without stored rectangles). Only verified geometry is persisted.
export async function resolveVisual(
  doc: PDFDocumentProxy,
  visual: StudyVisual,
  signal: AbortSignal,
  paper?: StudyPaper,
): Promise<(StudyVisual & { rect: PdfRect; bodyPage: number }) | undefined> {
  signal.throwIfAborted()
  let page = visual.bodyPage ?? visual.page
  const sheet = paper?.pages[page - 1]
  const ocr = sheet?.origin === 'ocr' ? sheet.ocr : undefined
  let rect: PdfRect | undefined
  const parts = visual.kind === 'table' && paper ? tableSegments(paper, visual) : []
  if (visual.kind === 'table' && sheet && (visual.row || page !== visual.page || parts.length > 1)) {
    const part = parts.find((part) => part.page === page)
    if (!part || (visual.row && !part.text.includes(visual.row))) return
    const table = { ...visual, segment: part.text }
    if (visual.row) {
      let rowText: string | undefined
      rect = await locateTableSegment(doc, sheet, table, signal, visual.row, ocr, (text) => {
        rowText = text.slice(0, 1000)
      })
      if (rect) return { ...visual, rect, bodyPage: page, detail: 'row', ...(rowText ? { rowText } : {}) }
    }
    if (page !== visual.page || parts.length > 1)
      rect = await locateTableSegment(doc, sheet, table, signal, undefined, ocr)
  }
  if (!rect && page === visual.page) {
    if (ocr) {
      rect = scanRegion(ocr.lines, visual)
      if (!rect && visual.kind === 'figure') {
        const candidates = ocr.lines.filter(
          (line) => captionLabel(line.text)?.kind === 'figure' && visual.caption.startsWith(line.text.trim()),
        )
        if (candidates.length === 1) {
          const { scanFrame } = await import('./scan-frame.js')
          rect = await scanFrame(await doc.getPage(page), candidates[0]!.rect, signal)
        }
      }
    }
    rect ??= await locateVisualRegion(doc, page, visual, signal)
    if (!rect && visual.kind === 'figure' && page > 1 && !ocr) {
      rect = await precedingVisualRegion(doc, page, visual, signal)
      if (rect) page--
    }
  }
  if (!rect) return
  if (visual.kind === 'figure' && visual.panel) {
    const { locateVisualPanel } = await import('./visual-panels.js')
    const panel = await locateVisualPanel(doc, page, rect, visual.panel, visual.caption, signal, ocr)
    if (panel) return { ...visual, rect: panel, bodyPage: page, detail: 'panel' }
  }
  return { ...visual, rect, bodyPage: page }
}
