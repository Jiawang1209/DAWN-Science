import { yieldToAnalysis } from './catalog.js'
import { citationPassages } from './citation-sources.js'
import { evidenceMatch, evidenceTerms, namedTerms } from './evidence-terms.js'
import { chapterOf } from './model.js'
import { attestation, pendingLink, type Evidence, type Ledger } from './synthesis-model.js'
import type { StudyPaper } from './types.js'

export interface CandidateSentence {
  paper: StudyPaper
  page: number
  quote: string
  score: number
  stamp: string
}

// Search only on request. Keep original offsets/line breaks and limit repeats
// from long papers, so a second study can surface alongside the best hit.
export async function findSentences(papers: StudyPaper[], query: string, signal: AbortSignal, active = () => false) {
  const terms = evidenceTerms(query)
  const named = namedTerms(query)
  const results: CandidateSentence[] = []
  if (!terms.length) return results
  let start = performance.now()
  for (const paper of papers) {
    const best: CandidateSentence[] = []
    let references = false
    for (const page of [...paper.pages, { text: paper.abstract, page: 0, heading: '' }]) {
      signal.throwIfAborted()
      if (page.page && chapterOf(page.heading ?? '') === 'references') references = true
      if (page.page && references) continue
      if (performance.now() - start > 10) {
        await yieldToAnalysis(active, signal)
        start = performance.now()
      }
      const reference = page.text.search(/^\s*(?:references|bibliography|参考文献)\s*$/im)
      if (reference >= 0) references = true
      const body = reference < 0 ? page.text : page.text.slice(0, reference)
      if (!evidenceMatch(body, named.length ? named : terms).score) continue
      for (const quote of citationPassages(body)) {
        if (quote.length < 8 || best.some(item => item.quote === quote)) continue
        const specific = evidenceMatch(quote, named).score
        if (named.length && !specific) continue
        const score = evidenceMatch(quote, terms).score + specific
        if (!score || (best.length === 2 && best[1]!.score >= score)) continue
        const checked = attestation(paper, page.page, quote)
        if (!checked.matched) continue
        best.push({ paper, page: page.page, quote, score, stamp: checked.stamp })
        best.sort((a, b) => b.score - a.score)
        if (best.length > 2) best.pop()
      }
    }
    results.push(...best)
    results.sort((a, b) => b.score - a.score)
    results.splice(12)
  }
  return results
}

// A person confirms the wording here. Whether it supports the claim is a
// separate, mandatory judgment, invalidated by later edits as for table cells.
export function linkSentence(ledger: Ledger, claimId: string, hit: CandidateSentence, en: boolean): Ledger {
  const { paper, page, quote } = hit
  const check = attestation(paper, page, quote)
  if (!check.matched || check.stamp !== hit.stamp) return ledger
  const claim = ledger.sections.flatMap(s => s.claims).find(c => c.id === claimId)
  if (!claim?.text.trim()) return ledger
  const existing = Object.entries(ledger.passages ?? {}).find(([, value]) => {
    const d = value.cell.data
    return value.paperId === paper.id && d.page === page && d.quote === quote && d.stamp === check.stamp
  })
  const key = existing?.[0] ?? 'passage-' + crypto.randomUUID()
  if (claim.links.some(l => l.key === key)) return ledger
  const data: Evidence = {
    value: page ? 'PDF p. ' + page : en ? 'Abstract' : '摘要',
    page, quote, stamp: check.stamp, origin: check.origin, note: '',
    status: 'verified', author: 'manual', scope: en ? 'Original passage' : '核对原句', at: Date.now(),
  }
  return {
    ...ledger,
    passages: existing ? ledger.passages! : { ...ledger.passages, [key]: {
      paperId: paper.id, field: { id: key, name: en ? 'Original passage' : '原文', hint: '' },
      cell: { revision: 1, history: [], data },
    } },
    sections: ledger.sections.map(s => ({ ...s, claims: s.claims.map(c => c !== claim ? c :
      { ...c, links: [...c.links, pendingLink(key)] }) })),
  }
}
