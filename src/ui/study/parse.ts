import { OPS } from 'pdfjs-dist'
import { equationRules } from './structure-equations.js'
import type { PdfTextItem } from '../../protocol/pdf-layout.js'
import { decodeStudyGlyphs } from './structure-fonts.js'
import { orderFront } from './structure-sidebar.js'
import { studyFrontMatter } from './structure-front.js'
import { emptyPaper } from './model.js'
import { assembleStudyPages, extractStudySheet, structuredOcrText, type ExtractedSheet } from './structure-layout.js'
import type { StudyPage, StudyPaper } from './types.js'
import { openStudyDocument, studyDocumentCleanup } from './reader-document.js'
import { recogniseScan } from './scan.js'
import { sparseNative } from './catalog.js'

export type Tick = (part: string) => Promise<void>

async function readForHash(file: Blob, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (file.size > 100 * 1024 * 1024) throw Error('PDF > 100 MiB')
  const data = await file.arrayBuffer()
  signal?.throwIfAborted()
  const digest = await crypto.subtle.digest('SHA-256', data)
  signal?.throwIfAborted()
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return { data, hash }
}

export async function fingerprint(file: Blob) {
  return (await readForHash(file)).hash
}

// Keep the hash and its exact private buffer together until the duplicate
// check. A new paper transfers that buffer to its own text-only worker. There
// is no cache keyed by File, so a selection cannot pin all the bytes in RAM.
export async function prepareImport(file: File, signal: AbortSignal) {
  const { data, hash } = await readForHash(file, signal)
  return {
    hash,
    parse: (tick: Tick) =>
      parsePDF(file, hash, file.name, tick, signal, (source, job) => openStudyDocument(source, job, true, data)),
  }
}

export async function parsePDF(
  file: Blob,
  id: string,
  name: string,
  tick: Tick,
  signal: AbortSignal,
  open: (file: Blob, signal: AbortSignal, fonts: boolean) => ReturnType<typeof openStudyDocument> = openStudyDocument,
): Promise<StudyPaper> {
  const controller = new AbortController()
  const job = AbortSignal.any([controller.signal, signal])
  const sheets: ExtractedSheet[] = []
  let info: { Title?: unknown; Author?: unknown; CreationDate?: unknown } | undefined
  try {
    const pdf = await open(file, job, true)
    const fonts = new Map<string, string>()
    if (pdf.numPages > 5000) throw Error('PDF > 5000 pages')
    const meta = await pdf.getMetadata().catch(() => null)
    info = meta?.info as typeof info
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
      // Page cleanup does not release the document's shared font, image and
      // operator caches. This worker has no concurrent render or reader.
      if (n % 32 === 0 && n < pdf.numPages) {
        job.throwIfAborted()
        await pdf.cleanup()
        fonts.clear()
      }
    }
  } finally {
    controller.abort()
    await studyDocumentCleanup(job)
  }
  signal.throwIfAborted()
  const ordered = orderFront(sheets)
  const pages = assembleStudyPages(ordered.sheets)
  const front = studyFrontMatter(ordered.sheets[0], pages, name, info)
  if (!front.abstract && ordered.summary) front.abstract = ordered.summary
  return { ...emptyPaper(id, front.title), ...front, fingerprint: id, pages, hasPdf: true }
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
