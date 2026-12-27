import type { StudyPaper } from './types.js'
import { visualIndex, visualMentions, captionLabel, type VisualTarget } from './visual-index.js'
import { buildMaterials, pickSources, type Material } from './model.js'
import { labelDiscussionSources } from './citation-sources.js'
import { x } from './common.js'
import { readOne } from './storage.js'

export function visualName(target: Pick<VisualTarget, 'kind' | 'number'>) {
  return (target.kind === 'figure' ? x('图 ', 'Figure ') : x('表 ', 'Table ')) + target.number.toUpperCase()
}

const key = (t: Pick<VisualTarget, 'kind' | 'number'>) => t.kind + t.number

// Build only on an explicit literature question. Prefer the caption page over
// an early mention in prose, even when it falls outside the usual page budget.
export function visualDiscussion(papers: StudyPaper[], question: string, limit: number) {
  const requested = visualMentions(question)
  if (!requested.length) return labelDiscussionSources(buildMaterials(papers, question, limit).used)
  const anchors: Material[] = []
  const indices = papers.map((p) => new Map(visualIndex(p).map((target) => [key(target), target])))
  let budget = 20000
  for (const label of requested.slice(0, 12)) {
    for (const [i, p] of papers.entries()) {
      const visual = indices[i]?.get(key(label))
      if (!visual || anchors.length >= limit || visual.caption.length > budget) continue
      budget -= visual.caption.length
      anchors.push({
        id: p.id,
        title: p.title,
        label: 'S' + (anchors.length + 1),
        text: visual.caption,
        page: visual.page,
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
  const requested = visualMentions(question)
  if (!requested.length) return ''
  const links = sources
    .filter((s) => s.visual)
    .map((s) => '[' + s.label + '] ' + s.visual!.kind + ' ' + s.visual!.number + ' (caption on PDF p.' + s.page + ')')
  return (
    'For the requested figures and tables, use these locally verified caption IDs immediately after each object name, even when citing methods separately. ' +
    'Use the matching paper and number. A body mention is not a caption. If no matching object is listed, state what is missing. Never invent a reference. Only describe a figure visually if its crop is attached. Otherwise state what the texts support. Distinguish visible marks, caption facts, methods, and suggested reproduction steps. Do not assume software, tests, or exact raw data. ' +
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

// A short-lived PDF worker per requested object, released even if the user
// switches papers or the automatic crop fails. Only ask for explicit objects.
export async function previewCrops(sources: Material[], signal: AbortSignal): Promise<PaperCrop[]> {
  const targets = sources.filter((s) => s.visual).slice(0, 2)
  if (!targets.length) return []
  const [{ openStudyDocument }, { locateVisualRegion, precedingVisualRegion }, { renderPdfRegion }] = await Promise.all(
    [import('./reader-document.js'), import('./visual-region.js'), import('../pdf-crop.js')],
  )
  const previews: PaperCrop[] = []
  for (const source of targets) {
    signal.throwIfAborted()
    const scoped = new AbortController()
    const current = AbortSignal.any([signal, scoped.signal, AbortSignal.timeout(10000)])
    try {
      const blob = await readOne('files', source.id)
      if (!blob) continue
      const doc = await openStudyDocument(blob, current)
      const visual = source.visual!
      let page = source.page
      let rect = await locateVisualRegion(doc, page, visual, current)
      if (!rect && visual.kind === 'figure' && page > 1) {
        rect = await precedingVisualRegion(doc, page, visual, current)
        if (rect) page--
      }
      if (!rect) continue
      // The preview and the click share the exact same rectangle in the immutable PDF.
      source.visual = { ...visual, rect, bodyPage: page }
      const data = await renderPdfRegion(doc, page, rect, current)
      current.throwIfAborted()
      previews.push({ label: source.label, name: visualName(visual), title: source.title, page, data })
    } catch {
      signal.throwIfAborted() // A crop is optional. The text path remains available.
    } finally {
      scoped.abort()
    }
  }
  return previews
}
