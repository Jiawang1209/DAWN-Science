import type { StudyVisual, StudyPaper } from './types.js'
import { visualIndex, visualRequests, captionLabel, type VisualTarget } from './visual-index.js'
import { buildMaterials, pickSources, type Material } from './model.js'
import { labelDiscussionSources } from './citation-sources.js'
import { x } from './common.js'
import { requestedTableRow, tableSegments } from './visual-tables.js'
import { readOne } from './storage.js'

export function visualName(target: Pick<VisualTarget, 'kind' | 'number' | 'panel'>) {
  return (
    (target.kind === 'figure' ? x('图 ', 'Figure ') : x('表 ', 'Table ')) +
    target.number.toUpperCase() +
    (target.panel ?? '')
  )
}

const key = (t: Pick<VisualTarget, 'kind' | 'number'>) => t.kind + t.number

// Build only on an explicit literature question. Prefer the caption page over
// an early mention in prose, even when it falls outside the usual page budget.
export function visualDiscussion(papers: StudyPaper[], question: string, limit: number,
  relevant?: (id: string, page: number) => string | undefined) {
  const requested = visualRequests(question)
  if (!requested.length) return labelDiscussionSources(buildMaterials(papers, question, limit, 60000, relevant).used)
  const anchors: Material[] = []
  const indices = papers.map((p) => new Map(visualIndex(p).map((target) => [key(target), target])))
  let budget = 20000
  for (const label of requested.slice(0, 12)) {
    for (const [i, p] of papers.entries()) {
      const parent = indices[i]?.get(key(label))
      if (!parent || anchors.length >= limit || parent.caption.length > budget) continue
      let visual: StudyVisual = { ...parent, ...label }
      let page = visual.page
      let text = visual.caption
      if (visual.kind === 'table') {
        const parts = tableSegments(p, visual)
        const matches = parts
          .map((part) => ({ page: part.page, row: requestedTableRow(part.text, question) }))
          .filter((m) => m.row)
        const match = matches.length === 1 ? matches[0] : undefined
        const last = /(?:最后一页|末页|last page)/i.test(question)
        const continued = /(?:续[表页]|续）|续\)|continued|continuation)/i.test(question)
        const part = last ? parts.at(-1) : continued ? parts[1] : undefined
        if (match?.row && match.row.length <= Math.min(700, budget)) {
          page = match.page
          text = match.row
          visual = { ...visual, row: text, bodyPage: page }
        } else if (part && part.page !== visual.page && part.text.trim()) {
          page = part.page
          text = part.text.trim().split('\n')[0]!.slice(0, Math.min(700, budget))
          visual = { ...visual, bodyPage: page }
        }
      }
      budget -= text.length
      anchors.push({
        id: p.id,
        title: p.title,
        label: 'S' + (anchors.length + 1),
        text,
        page,
        cut: false,
        passage: true,
        visual,
      })
    }
  }
  const priority = (id: string, page: number) => anchors.find((a) => a.id === id && a.page === page)?.text
  const pages = buildMaterials(papers, question, limit, 40000 + budget, priority).used
  return labelDiscussionSources(pages, anchors)
}

export function visualInstruction(sources: Material[], question: string) {
  const requested = visualRequests(question)
  if (!requested.length) return ''
  const links = sources
    .filter((s) => s.visual)
    .map((s) => {
      const v = s.visual!
      const scope =
        v.detail === 'panel'
          ? 'panel'
          : v.panel
            ? 'parent only, panel unverified'
            : v.detail === 'row'
              ? 'row'
              : v.row
                ? 'row text, verify column alignment'
                : 'object'
      return (
        '[' +
        s.label +
        '] ' +
        v.kind +
        ' ' +
        v.number +
        (v.panel ?? '') +
        ' (' +
        scope +
        ', PDF p.' +
        (v.bodyPage ?? s.page) +
        ', caption p.' +
        v.page +
        ')'
      )
    })
  return (
    'For the requested figures and tables, use these locally verified caption IDs immediately after each object name, even when citing methods separately. ' +
    'Use the matching paper, number and panel. Name each panel separately. Check OCR numbers against any attached crop, flag conflicts, and never infer a missing cell or reorder columns. A body mention is not a caption. If no matching object is listed, state what is missing. Never invent a reference. Only describe a figure visually if its crop is attached. Otherwise state what the texts support. Distinguish visible marks, caption facts, methods, and suggested reproduction steps. Do not assume software, tests, or exact raw data. ' +
    'Object references: ' +
    (links.join(' | ') || 'none') +
    '. '
  )
}

// The model may cite an actual caption while answering a general question.
// Upgrade only cited passages starting with that caption; never turn every
// mention in the methods, or a loose page number, into a figure click.
export function bindCitedCaptions(papers: StudyPaper[], sources: Material[], answer: string) {
  const candidates = pickSources(answer, sources).filter((s) => !s.visual && s.page > 0 && captionLabel(s.text))
  if (!candidates.length) return
  const grouped = new Map<string, VisualTarget[]>()
  for (const source of candidates) {
    const paper = papers.find((p) => p.id === source.id)
    if (!paper) continue
    const entries = grouped.get(paper.id) ?? visualIndex(paper)
    grouped.set(paper.id, entries)
    const label = captionLabel(source.text)!
    const target = entries.find(
      (t) => t.page === source.page && key(t) === key(label) && t.caption.startsWith(source.text),
    )
    if (target) source.visual = target
  }
}

export interface PaperCrop {
  label: string
  name: string
  title: string
  page: number
  data: string
}

// Reuse the short-lived document for sibling panels. Their geometry can
// share a single local OCR pass. Never retain the worker after a question.
export async function previewCrops(
  sources: Material[],
  signal: AbortSignal,
  papers: StudyPaper[] = [],
  loadFile: (id: string) => Promise<Blob | undefined> = id => readOne('files', id),
): Promise<PaperCrop[]> {
  const targets = sources.filter((s) => s.visual).slice(0, 2)
  if (!targets.length) return []
  const [{ openStudyDocument }, { resolveVisual }, { renderPdfRegion }] = await Promise.all([
    import('./reader-document.js'),
    import('./visual-resolver.js'),
    import('../pdf-crop.js'),
  ])
  const previews: PaperCrop[] = []
  for (const id of new Set(targets.map((t) => t.id))) {
    signal.throwIfAborted()
    const scoped = new AbortController()
    const current = AbortSignal.any([signal, scoped.signal, AbortSignal.timeout(12000)])
    try {
      const blob = await loadFile(id)
      if (!blob) continue
      const doc = await openStudyDocument(blob, current)
      const paper = papers.find((p) => p.id === id)
      for (const source of targets.filter((t) => t.id === id)) {
        try {
          const visual = source.visual!
          const resolved = await resolveVisual(doc, visual, current, paper)
          if (!resolved?.rect) continue
          const { rect, bodyPage: page } = resolved
          source.visual = resolved
          const data = await renderPdfRegion(doc, page, rect, current)
          current.throwIfAborted()
          const suffix =
            resolved.detail === 'row'
              ? x(' · 目标行', ' · Row')
              : visual.panel && !resolved.detail
                ? x(' · 整图', ' · Full figure')
                : ''
          previews.push({ label: source.label, name: visualName(visual) + suffix, title: source.title, page, data })
        } catch {
          current.throwIfAborted()
        }
      }
    } catch {
      signal.throwIfAborted() // A crop is optional. The text path remains available.
    } finally {
      scoped.abort()
    }
  }
  return previews
}
