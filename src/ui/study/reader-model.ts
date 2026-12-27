import type { PdfAnnotation } from '../../protocol/pdf-reading.js'
import { pdfText, visiblePages } from '../pdf-reading-model.js'
import type { StudyMark, StudyPage } from './types.js'

export function pageNumber(value: string | number, previous: number, total: number) {
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return previous
  const next = Number(value)
  return Number.isSafeInteger(next) ? Math.min(total, Math.max(1, next)) : previous
}

export type ReaderSize = { width: number; height: number }
/** A dock tab can reopen halfway through a paper. Mount its actual viewport
 * immediately, without decoding the front cover and its adjacent pages first.
 * The independent reader keeps its one-page lookahead in both directions. */
export function readerPages(
  layout: Parameters<typeof visiblePages>[0],
  top: number | undefined,
  height: number,
  page: number,
  inDock: boolean,
) {
  if (!inDock) return visiblePages(layout, top ?? 0, height)
  const y = top ?? layout.offsets[page - 1] ?? 0
  return visiblePages(layout, Math.max(0, Math.min(y, layout.total - height)), height, 0)
}

export function pageScale(sheet: ReaderSize, box: ReaderSize, wholePage: boolean, zoom: number) {
  const horizontal = Math.max(1, box.width - 24) / sheet.width
  const vertical = Math.max(1, box.height - 24) / sheet.height
  return (wholePage ? Math.min(horizontal, vertical) : horizontal) * zoom
}

/** Return the spelling actually seen on each page. Highlighting itself stays
 * case sensitive and uses the original PDF text layer, including operators. */
export function searchPages(pages: readonly StudyPage[], query: string) {
  const needle = pdfText(query).toLowerCase()
  if (!needle) return []
  const hits: { page: number; quote: string }[] = []
  for (const row of pages) {
    const text = pdfText(row.text)
    const at = text.toLowerCase().indexOf(needle)
    if (at >= 0) hits.push({ page: row.page, quote: text.slice(at, at + needle.length) })
  }
  return hits
}

export function pageMarks(paperId: string, marks: readonly StudyMark[]) {
  const map = new Map<number, PdfAnnotation[]>()
  for (const mark of marks) {
    if (mark.paperId !== paperId || !mark.rects?.length || mark.kind === 'translation') continue
    const rows = map.get(mark.page) ?? []
    rows.push({
      id: mark.id,
      page: mark.page,
      quote: mark.text,
      note: mark.note ?? '',
      rects: mark.rects,
      createdAt: mark.createdAt,
      kind: mark.kind === 'highlight' ? 'highlight' : 'underline',
    })
    map.set(mark.page, rows)
  }
  return map
}

/** Chunk only when a page has no usable paragraph break. Keep complete
 * sentences when possible, do not discard any tail of the original material. */
export function pageParagraphs(text: string, max = 3200) {
  const passages: string[] = []
  for (const block of text.split(/\n\s*\n/)) {
    let rest = block.trim()
    while (rest.length > max) {
      const prefix = rest.slice(0, max)
      const boundary = Math.max(prefix.lastIndexOf('. '), prefix.lastIndexOf('。'), prefix.lastIndexOf('\n'))
      let at = boundary > max / 3 ? boundary + 1 : max
      if (/[\uD800-\uDBFF]/.test(rest[at - 1]!)) at--
      passages.push(rest.slice(0, at).trim())
      rest = rest.slice(at).trim()
    }
    if (rest) passages.push(rest)
  }
  return passages
}

export function pairedPassages(pages: readonly StudyPage[], paperId: string, marks: readonly StudyMark[]) {
  const translations = new Map<number, Map<string, string>>()
  for (const mark of marks) {
    if (mark.paperId !== paperId || mark.kind !== 'translation' || !mark.note?.trim()) continue
    const rows = translations.get(mark.page) ?? new Map()
    rows.set(mark.text, mark.note)
    translations.set(mark.page, rows)
  }
  return pages.flatMap(({ page, text }) =>
    pageParagraphs(text).map((source) => ({ page, source, translation: translations.get(page)?.get(source) })),
  )
}
