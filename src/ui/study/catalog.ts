import type { StudyPaper } from './types.js'

// Expose sparse pages only on explicit OCR. A longer short text layer must
// look like running matter (some scans have a publisher watermark or DOI).
export function sparseNative(page: StudyPaper['pages'][number]) {
  if (page.origin !== 'native' || page.text.length > 180) return false
  const text = page.text.trim()
  return (
    text.length <= 32 ||
    (/^(?:https?:|doi\s*:|downloaded (?:from|by)|digitized by|scanned by|扫描自|本页由)/i.test(text) &&
      text.split(/\r?\n/).filter(Boolean).length <= 3)
  )
}

/** The derived directory is disposable. Only a full paper can replace canonical text. */
export function catalogRow(paper: StudyPaper): StudyPaper {
  if (paper.deferred || (!paper.pages.length && !paper.priorLayout && !paper.edits)) return paper
  const { pages, edits, priorLayout, ...meta } = paper
  return {
    ...meta,
    pages: [],
    deferred: {
      pages: pages.length,
      searchable: pages.filter((p) => p.text.trim()).length,
      ocr: pages.filter((p) => p.origin === 'ocr').length,
      sparse: pages.some(sparseNative),
      restore: !!priorLayout?.length,
      revisions: edits?.length ?? 0,
      headings: pages.flatMap((p) => (p.heading ? [{ page: p.page, heading: p.heading }] : [])),
    },
  }
}

export function withStoredText(row: StudyPaper, stored: StudyPaper | undefined): StudyPaper {
  if (!row.deferred) return row
  if (!stored || stored.id !== row.id || stored.deferred) throw Error('Original paper unavailable')
  const { deferred, pages, ...metadata } = row
  return { ...stored, ...metadata }
}

export const pageCount = (p: StudyPaper) => p.deferred?.pages ?? p.pages.length
export const textCount = (p: StudyPaper) => p.deferred?.searchable ?? p.pages.filter((pg) => pg.text.trim()).length
export const incomplete = (p: StudyPaper) => !p.hasPdf || textCount(p) < pageCount(p)

/** Bound every IndexedDB batch, even on machines where idle callbacks never fire.
 * Explicit work can still proceed while an analysis is running. */
export async function yieldToAnalysis(active: () => boolean, signal: AbortSignal) {
  signal.throwIfAborted()
  await new Promise<void>((resolve) => {
    if (active()) setTimeout(resolve, 100)
    else if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 50 })
    else setTimeout(resolve, 0)
  })
  signal.throwIfAborted()
}
