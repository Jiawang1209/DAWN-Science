import { textCount, withStoredText } from './catalog.js'
import { evidenceMatch, evidenceTerms, namedTerms } from './evidence-terms.js'
import { visitPapers } from './storage.js'
import type { StudyPaper } from './types.js'
import { visualIndex, visualRequests } from './visual-index.js'

type Ranked = { paper: StudyPaper; score: number; page: number; anchor: string }

// Bound retained documents, not the search horizon. Never enqueue PDFs or
// load bitmaps during the scan. visitPapers yields to running analyses.
export async function discussionSearch(
  rows: StudyPaper[], question: string, limit: number, signal: AbortSignal, active: () => boolean,
  progress?: (done: number) => void,
) {
  const terms = evidenceTerms(question)
  const named = namedTerms(question)
  const match = (text: string) => {
    const hit = evidenceMatch(text, terms)
    const literal = evidenceMatch(text, named)
    return literal.score ? { score: hit.score + literal.score + 400, anchor: literal.anchor } : hit
  }
  const requested = visualRequests(question)
  const ranked: Ranked[] = []
  let readable = 0, matched = 0
  await visitPapers(rows, signal, active, (stored, row) => {
    if (!textCount(row) && !row.abstract.trim()) return true
    const paper = withStoredText(row, stored)
    readable++
    let best = { ...match(paper.abstract), page: 0 }
    if (textCount(paper)) {
      best = { score: 0, anchor: '', page: 0 }
      for (const page of paper.pages) {
        const hit = match(page.text)
        if (hit.score > best.score) best = { ...hit, page: page.page }
      }
    }
    const figure = requested.length && visualIndex(paper).some(v =>
      requested.some(target => v.kind === target.kind && v.number === target.number))
    const score = best.score * 2 + evidenceMatch(paper.title, terms).score + (figure ? 2000 : 0)
    if (score) matched++
    if (ranked.length < limit || score > ranked.at(-1)!.score) {
      ranked.push({ paper, score, page: best.page, anchor: best.anchor })
      if (rows.length > limit) ranked.sort((a, b) => b.score - a.score)
      if (ranked.length > limit) ranked.pop()
    }
    return true
  }, progress)
  const priority = (id: string, page: number) => ranked.find(r => r.paper.id === id && r.page === page)?.anchor
  return {
    papers: ranked.map(r => r.paper),
    priority,
    coverage: { searched: rows.length, readable, matched },
  }
}
