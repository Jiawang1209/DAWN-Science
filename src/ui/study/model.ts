import { normalizeReferences } from './reference-files.js'
import { parseBibliographyText } from '../../literature/bibliography-text.js'
import { pdfText } from '../pdf-reading-model.js'
import type { StudyPaper, StudyPage } from './types.js'
import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'

export const emptyPaper = (id: string, title: string): StudyPaper => ({
  id,
  title,
  authors: '',
  year: '',
  abstract: '',
  doi: '',
  tags: [],
  pages: [],
  hasPdf: false,
  createdAt: Date.now(),
  modified: Date.now(),
})
export function studyBibliography(input: string) {
  let text = normalizeReferences(input)
  if (/^\s*\{/.test(text)) {
    const data = JSON.parse(text)
    if (data.format === 'dawn-literature-v1' && Array.isArray(data.records)) {
      text = JSON.stringify(
        data.records.map(({ record: r }: { record: Record<string, unknown> }) => ({
          ...r,
          author: Array.isArray(r.authors) ? r.authors.map((literal) => ({ literal })) : [],
          publicationTitle: r.journal,
        })),
      )
    }
  }
  return parseBibliographyText(text).map((meta) => ({
    ...emptyPaper(crypto.randomUUID(), meta.title),
    authors: meta.authors.join(', '),
    year: String(meta.year ?? ''),
    journal: meta.journal ?? '',
    doi: meta.doi ?? '',
    tags: meta.tags,
    abstract: meta.abstract ?? '',
  }))
}
export function reviewDecision(
  paper: StudyPaper,
  topic: string,
  status: 'include' | 'exclude' | 'unsure',
  reason: string,
): StudyPaper {
  const decisions = [...(paper.decisions ?? []), { topic, status, reason, at: Date.now() }]
  return { ...paper, decisions, modified: Date.now() }
}
export function chapterOf(title: string) {
  const value = title.trim().replace(/^[\d.、\s]+/, '')
  if (/^(abstract|摘要)/i.test(value)) return 'abstract'
  if (/^(methods?|materials|statistical|方法|材料|统计|研究方法)/i.test(value)) return 'methods'
  if (/^(results?|结果)/i.test(value)) return 'results'
  if (/^(discussion|conclusion|讨论|结论)/i.test(value)) return 'discussion'
  if (/^(references|bibliography|参考文献)/i.test(value)) return 'references'
  if (/^(introduction|引言|前言)/i.test(value)) return 'intro'
  return ''
}
export const sourceStale = (p: StudyPaper, page: number, quote: string) =>
  !!quote.trim() && !pdfText(page ? (p.pages[page - 1]?.text ?? '') : p.abstract).includes(pdfText(quote))
export function indexText(
  paper: StudyPaper,
  page: number,
  text: string,
  origin: StudyPage['origin'],
  ocr?: PdfOcrResult,
): StudyPaper {
  const original = paper.pages[page - 1]
  if (!original || text.length > 1_000_000) throw Error('Invalid page or excessive text')
  const { ocr: _old, ...rest } = original
  const pages = paper.pages.slice()
  pages[page - 1] = { ...rest, native: original.native ?? original.text, text, origin, ...(ocr ? { ocr } : {}) }
  const edits = [...(paper.edits ?? []), { page, before: original.text, after: text, at: Date.now() }]
  return { ...paper, pages, edits, modified: Date.now() }
}
export interface Material {
  id: string
  page: number
  text: string
  title: string
  label: string
  cut: boolean
  /** Single, locally labelled excerpt. Absent for legacy page-sized sources. */
  passage?: boolean
  /** Original user-selected crop coordinates. Do not persist the screenshot itself. */
  region?: import('../../protocol/pdf-reading.js').PdfRect
  /** Bound to a specific caption in this document, never an ID from generated text. */
  visual?: import('./types.js').StudyVisual
}
export function buildMaterials(
  papers: StudyPaper[],
  query: string,
  limit = 32,
  maxChars = 60000,
  priority?: (id: string, page: number) => string | undefined,
) {
  const keywords = pdfText(query)
    .toLowerCase()
    .split(/[\s,，？?。、]+/)
    .filter((w) => w.length > 1)
    .slice(0, 15)
  const rows = papers.map((p) => {
    const pages = p.pages.filter((pg) => pg.text.trim())
    const materials = pages.length ? pages : p.abstract.trim() ? [{ page: 0, text: p.abstract }] : []
    return materials
      .map((pg) => {
        const text = pg.text.toLowerCase()
        const hits = keywords.reduce((sum, w) => sum + Number(text.includes(w)), priority?.(p.id, pg.page) ? 20 : 0)
        return { id: p.id, page: pg.page, text: pg.text, title: p.title, hits }
      })
      .sort((a, b) => b.hits - a.hits || a.page - b.page)
  })
  // First offer a slot to every document, then fill remaining slots by rank.
  const used: Material[] = []
  const cap = Math.max(300, Math.min(6500, Math.floor(maxChars / Math.max(1, Math.min(limit, papers.length)))))
  let text = ''
  for (let rank = 0; rank < limit; rank++) {
    const count = used.length
    for (const group of rows) {
      const item = group[rank]
      if (!item || used.length >= limit) continue
      const label = 'S' + (used.length + 1)
      const prefix =
        '\n[' +
        label +
        '] ' +
        item.title.slice(0, 200) +
        ' · ' +
        (item.page ? 'PDF p.' + item.page : 'abstract only') +
        '\n'
      const remaining = Math.min(cap, maxChars - text.length - prefix.length)
      if (remaining < 60) break
      const lower = item.text.toLowerCase()
      const anchor = priority?.(item.id, item.page)
      const position = anchor
        ? Math.max(0, lower.indexOf(anchor.toLowerCase()))
        : (keywords.map((w) => lower.indexOf(w)).find((i) => i >= 0) ?? 0)
      const start = Math.max(0, Math.min(position - Math.floor(remaining / 3), item.text.length - remaining))
      const snippet = item.text.slice(start, start + remaining)
      used.push({
        id: item.id,
        title: item.title,
        page: item.page,
        text: snippet,
        cut: snippet.length < item.text.length,
        label,
      })
      text += prefix + snippet
    }
    if (used.length === count || used.length >= limit) break
  }
  return { text, used }
}
export function pickSources(answer: string, materials: Material[]) {
  const byLabel = new Map(materials.map((item) => [item.label, item]))
  const sources: Material[] = []
  for (const label of answer.match(/\bS\d+\b/gi) ?? []) {
    const item = byLabel.get(label.toUpperCase())
    if (item) {
      sources.push(item)
      byLabel.delete(item.label)
    }
  }
  return sources
}
export const matches = (p: StudyPaper, q: string) => {
  const key = q.trim().toLowerCase()
  if (!key) return true
  return (
    [p.title, p.authors, p.doi, p.year, p.abstract, p.journal, ...p.tags].some((t) => t?.toLowerCase().includes(key)) ||
    p.pages.some((pg) => pg.text.toLowerCase().includes(key))
  )
}
