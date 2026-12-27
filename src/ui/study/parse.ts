import type { PdfTextItem } from '../../protocol/pdf-layout.js'
import { frontMatterDoi } from './reference-index.js'
import { emptyPaper } from './model.js'
import { assembleStudyPages, extractStudySheet, structuredOcrText, type ExtractedSheet } from './structure-layout.js'
import type { StudyPage, StudyPaper } from './types.js'
import { openStudyDocument } from './reader-document.js'
import { renderPdfPageImage } from '../pdf-crop.js'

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
): Promise<StudyPaper> {
  const controller = new AbortController()
  const job = AbortSignal.any([controller.signal, signal])
  try {
    const pdf = await openStudyDocument(file, job)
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
        const sheet = extractStudySheet(n, items, page.getViewport({ scale: 1 }))
        chars += sheet.blocks.reduce((size, block) => size + block.text.length + 2, 0)
        if (chars > 8_000_000) throw Error('PDF > 8M characters')
        sheets.push(sheet)
      } finally {
        page.cleanup()
      }
    }
    job.throwIfAborted()
    const pages = assembleStudyPages(sheets)
    const title =
      typeof info?.Title === 'string' && info.Title.trim() && info.Title.toLowerCase() !== 'untitled'
        ? info.Title.trim()
        : name.replace(/\.pdf$/i, '')
    const first = pages
      .slice(0, 2)
      .map((p) => p.text)
      .join('\n')
    const doi = frontMatterDoi(first)
    const abstract =
      first
        .match(
          /(?:^|\n)\s*(?:abstract\b|摘要)\s*[:：]?\s*([\s\S]{45,4000}?)(?=\n\s*(?:key\s*words|introduction|关键词|引言|1\.?\s+[A-Z]))/i,
        )?.[1]
        ?.trim() ?? ''
    return {
      ...emptyPaper(id, title.slice(0, 1000)),
      fingerprint: id,
      pages,
      doi,
      abstract,
      hasPdf: true,
      authors: typeof info?.Author === 'string' ? info.Author.slice(0, 600) : '',
    }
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
      if (pg.origin !== 'native' || pg.text.trim().length > 32) continue
      await tick(pg.page + ' / ' + paper.pages.length)
      job.throwIfAborted()
      const result = await window.literature.ocr(await renderPdfPageImage(pdf, pg.page, job))
      job.throwIfAborted()
      const text = structuredOcrText(result)
      if (text.trim()) await save({ ...pg, text, origin: 'ocr', ocr: result })
    }
  } finally {
    local.abort()
  }
}
