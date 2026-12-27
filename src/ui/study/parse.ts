import { OPS } from 'pdfjs-dist'
import { equationRules } from './structure-equations.js'
import type { PdfTextItem } from '../../protocol/pdf-layout.js'
import { decodeStudyGlyphs } from './structure-fonts.js'
import { orderFront } from './structure-sidebar.js'
import { studyFrontMatter } from './structure-front.js'
import { emptyPaper } from './model.js'
import { assembleStudyPages, extractStudySheet, structuredOcrText, type ExtractedSheet } from './structure-layout.js'
import type { StudyPage, StudyPaper } from './types.js'
import { openStudyDocument } from './reader-document.js'
import { recogniseScan } from './scan.js'
import { sparseNative } from './catalog.js'

export async function fingerprint(file: Blob) {
  if (file.size > 100 * 1024 * 1024) throw Error('PDF > 100 MiB')
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}
export type Tick = (part: string) => Promise<void>
export async function parsePDF(
  file: Blob,
  id: string,
  name: string,
  tick: Tick,
  signal: AbortSignal,
  open: typeof openStudyDocument = openStudyDocument,
): Promise<StudyPaper> {
  const controller = new AbortController()
  const job = AbortSignal.any([controller.signal, signal])
  try {
    const pdf = await open(file, job, true)
    const fonts = new Map<string, string>()
    if (pdf.numPages > 5000) throw Error('PDF > 5000 pages')
    const meta = await pdf.getMetadata().catch(() => null)
    const info = meta?.info as { Title?: unknown; Author?: unknown; CreationDate?: unknown } | undefined
    const sheets: ExtractedSheet[] = []
    let chars = 0
    for (let n = 1; n <= pdf.numPages; n++) {
      await tick(n + ' / ' + pdf.numPages)
      job.throwIfAborted()
      const page = await pdf.getPage(n)
      try {
        const content = await page.getTextContent()
        const items = content.items.filter((i): i is typeof i & { str: string } => 'str' in i) as PdfTextItem[]
        if (items.length > 100000 || items.reduce((acc, i) => acc + i.str.length, 0) > 1_000_000)
          throw Error('PDF page exceeds text budget')
        const decoded = await decodeStudyGlyphs(page, items, fonts)
        const viewport = page.getViewport({ scale: 1 })
        const rules = await equationRules(page, decoded, viewport, OPS)
        job.throwIfAborted()
        const sheet = extractStudySheet(n, decoded, viewport, rules)
        chars += sheet.blocks.reduce((size, block) => size + block.text.length + 2, 0)
        if (chars > 8_000_000) throw Error('PDF > 8M characters')
        sheets.push(sheet)
      } finally {
        page.cleanup()
      }
    }
    job.throwIfAborted()
    const ordered = orderFront(sheets)
    const pages = assembleStudyPages(ordered.sheets)
    const front = studyFrontMatter(ordered.sheets[0], pages, name, info)
    if (!front.abstract && ordered.summary) front.abstract = ordered.summary
    return { ...emptyPaper(id, front.title), ...front, fingerprint: id, pages, hasPdf: true }
  } finally {
    controller.abort()
  }
}

export async function recogniseBlankPages(
  file: Blob,
  paper: StudyPaper,
  tick: Tick,
  signal: AbortSignal,
  save: (pg: StudyPage) => Promise<void>,
) {
  const local = new AbortController(),
    job = AbortSignal.any([local.signal, signal])
  try {
    if (!window.literature) throw Error('Desktop OCR unavailable')
    const pdf = await openStudyDocument(file, job)
    for (const pg of paper.pages) {
      if (!sparseNative(pg)) continue
      await tick(pg.page + ' / ' + paper.pages.length)
      job.throwIfAborted()
      const result = await recogniseScan(pdf, pg.page, job, (png) => window.literature!.ocr(png))
      job.throwIfAborted()
      const text = structuredOcrText(result)
      if (text.trim() && (pg.text.trim().length <= 32 || text.length > pg.text.length * 1.5))
        await save({ ...pg, text, origin: 'ocr', ocr: result })
    }
  } finally {
    local.abort()
  }
}
