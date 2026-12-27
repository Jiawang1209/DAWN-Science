import type { Claim, CitationStyle, Source } from './synthesis-model.js'
import type { StudyPaper } from './types.js'

function doi(paper: StudyPaper) {
  return paper.doi.trim().replace(/^(?:(?:https?:\/\/(?:dx\.)?doi\.org\/)|doi:\s*)/i, '')
}
function identity(paper: StudyPaper) {
  const value = doi(paper)
  return /^10\.\d{4,9}\/\S+$/i.test(value)
    ? 'doi/' + value.toLowerCase()
    : paper.fingerprint
      ? 'pdf/' + paper.fingerprint
      : 'paper/' + paper.id
}
function shortAuthor(paper: StudyPaper, en: boolean) {
  // Preserve author order and spelling. Unstructured metadata may not
  // distinguish a family name from a given name or an organization.
  const authors = paper.authors
    .trim()
    .split(/\s*(?:[;；、]| and )\s*/i)
    .filter(Boolean)
  return authors.length
    ? authors[0]! + (authors.length > 1 ? (en ? ' et al.' : '等') : '')
    : paper.title.trim() || (en ? 'Untitled' : '未命名')
}
function suffix(i: number): string {
  return (i >= 26 ? suffix(Math.floor(i / 26) - 1) : '') + String.fromCharCode(97 + (i % 26))
}
export function bibliography(
  claims: Claim[],
  sources: Map<string, Source>,
  style: CitationStyle = 'numeric',
  en = false,
) {
  const cited = new Map<string, StudyPaper>()
  const links = new Map<string, string[]>()
  for (const claim of claims) {
    if (!claim.text.trim()) continue
    const ids = new Set<string>()
    for (const link of claim.links) {
      const source = sources.get(link.key)
      if (!source || source.state !== 'verified') continue
      const paper = source.paper
      const id = identity(paper)
      if (!cited.has(id)) cited.set(id, paper)
      ids.add(id)
    }
    links.set(claim.id, [...ids])
  }
  const ordered = [...cited.entries()].map(([id, paper]) => ({
    id,
    paper,
    author: shortAuthor(paper, en),
    year: paper.year.trim() || (en ? 'n.d.' : '年份不详'),
  }))
  if (style === 'author-year')
    ordered.sort(
      (a, b) =>
        a.author.localeCompare(b.author) || a.year.localeCompare(b.year) || a.paper.title.localeCompare(b.paper.title),
    )
  const totals = new Map<string, number>()
  for (const r of ordered) {
    const key = r.author + ' ' + r.year
    totals.set(key, (totals.get(key) ?? 0) + 1)
  }
  const used = new Map<string, number>()
  const entries = ordered.map(({ id, paper, author, year }, index) => {
    const key = author + ' ' + year
    const sequence = used.get(key) ?? 0
    used.set(key, sequence + 1)
    const tag = year + (style === 'author-year' && totals.get(key)! > 1 ? suffix(sequence) : '')
    const label = style === 'numeric' ? String(index + 1) : author + ', ' + tag
    const prefix = style === 'numeric' ? '[' + label + '] ' : ''
    const title = paper.title.trim() || (en ? 'Untitled' : '未命名')
    const reference =
      prefix +
      [paper.authors.trim(), '(' + tag + ')', title, paper.journal?.trim(), doi(paper) && 'DOI ' + doi(paper)]
        .filter(Boolean)
        .join('. ')
    return {
      id,
      paper,
      label,
      reference,
      incomplete: !paper.authors.trim() || !paper.year.trim() || !paper.title.trim(),
    }
  })
  const labels = new Map(entries.map((r) => [r.id, r.label]))
  function citation(claim: Claim) {
    const names = (links.get(claim.id) ?? []).map((id) => labels.get(id)!)
    if (!names.length) return ''
    if (style === 'numeric') return '[' + names.sort((a, b) => Number(a) - Number(b)).join(', ') + ']'
    return '(' + names.join('; ') + ')'
  }
  return { entries, citation, citedIds: (claim: Claim) => links.get(claim.id) ?? [] }
}
