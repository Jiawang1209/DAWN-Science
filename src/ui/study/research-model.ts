import type { LiteratureCatalogEntry } from '../../protocol/literature-window.js'
import type { LiteratureSource } from '../../literature/model.js'
import { cleanDoi } from '../../literature/bibliography-text.js'
import type { HandLink } from './reference-index.js'
import type { StudyPaper } from './types.js'

export type EvidenceNote = {
  /** Stable within the originating synthesis. Never renumber after a removal. */
  sourceLabel?:string
  paperId: string
  page: number
  quote: string
  title: string
  role: 'basis' | 'challenge' | 'gap'
}
export interface Question {
  id: string
  topic: string
  name: string
  notes: string
  evidence: EvidenceNote[]
  phase: 'open' | 'planned' | 'answered'
}
export type SourceWatch = {
  id: string
  topic: string
  query: string
  source: LiteratureSource
  daily: boolean
  last: number
  attempted: number
  total: number
  reports: LiteratureCatalogEntry[]
  seen: string[]
  ignored: string[]
  error: string
  added: number
}
export type ResearchState = { questions: Question[]; links: HandLink[]; watches: SourceWatch[] }
export const blankResearch = (): ResearchState => ({ questions: [], links: [], watches: [] })
export function recordIdentity(
  p: Pick<StudyPaper, 'title'> & { year?: string | number | undefined; doi?: string | undefined },
) {
  if (p.doi) return 'doi:' + cleanDoi(p.doi)
  return 'paper:' + p.title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() + ' ' + (p.year ?? '')
}
export function updateWatch(watch: SourceWatch, rows: LiteratureCatalogEntry[], total: number, now: number) {
  const known = new Set(watch.seen)
  const additions: LiteratureCatalogEntry[] = []
  for (const row of rows) {
    const key = recordIdentity(row)
    if (known.has(key)) continue
    known.add(key)
    additions.push(row)
  }
  return {
    ...watch,
    reports: [...additions, ...watch.reports].slice(0, 300),
    seen: [...known],
    last: now,
    attempted: now,
    error: '',
    total,
    added: additions.length,
  }
}
export function dueWatches(watches: SourceWatch[], now: number) {
  return watches.filter((w) => w.daily && now - Math.max(w.attempted, w.last) >= 86_400_000)
}
export function evidencePresent(source: string, text: string) {
  const normalize = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()
  return !!text.trim() && normalize(source).includes(normalize(text))
}
export function questionReport(rows: Question[], papers: StudyPaper[]) {
  const byId = new Map(papers.map((p) => [p.id, p]))
  const out = ['# Research questions']
  for (const row of rows) {
    out.push('', '## ' + row.name, '', row.phase, '', row.notes)
    for (const note of row.evidence) {
      const paper = byId.get(note.paperId)
      const current = note.page ? paper?.pages[note.page - 1]?.text : paper?.abstract
      const status = current && evidencePresent(current, note.quote) ? '' : ' · check source'
      out.push(
        '',
        '- ' + (note.sourceLabel ? '['+note.sourceLabel+'] ' : '') + note.role + ' · ' + note.title + ' · ' + (note.page ? 'PDF p. ' + note.page : 'abstract') + status,
        '',
        '> ' + note.quote.replace(/\n/g, '\n> '),
      )
    }
  }
  return out.join('\n')
}

// Local candidate filter for explicit unresolved questions. The absence of a
// hit cannot establish that a question has never been studied.
export function gapStatement(text: string) {
  return /(?:\b(?:limitation[s]?|future (?:research|work|investigations?|studies)|further (?:research|work|investigations?|studies)|remains? (?:poorly understood|uncertain|unknown|unclear|unresolved)|not (?:investigated|tested|assessed|yet known)|limited by|knowledge gaps?|more research is needed)\b|局限性|研究局限|尚不明确|尚不清楚|尚未解决|缺乏.{0,16}证据|未来研究|有待.{0,12}(?:研究|验证|探讨)|仍需.{0,12}(?:研究|验证|探讨)|本研究的不足)/iu.test(
    text,
  )
}
