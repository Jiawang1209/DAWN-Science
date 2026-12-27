import { cleanDoi } from '../../literature/bibliography-text.js'
import type { StudyPaper } from './types.js'

const referenceKey = (p: StudyPaper) =>
  JSON.stringify([
    cleanDoi(p.doi),
    p.title.trim(),
    p.authors.trim(),
    p.year,
    p.journal?.trim() ?? '',
    p.abstract.trim(),
  ])

/** Called for bibliographic records only. A DOI alone is never enough to merge records
 * or choose between versions. Keep edited pages, decisions, tags and linked data intact. */
export function importReferences(existing: StudyPaper[], incoming: StudyPaper[]) {
  const known = new Map<string, StudyPaper | null>()
  for (const p of existing) {
    const key = referenceKey(p)
    known.set(key, known.has(key) ? null : p)
  }
  const changes = new Map<string, StudyPaper>()
  let reused = 0
  for (const p of incoming) {
    const key = referenceKey(p)
    const match = known.get(key)
    if (match) reused++
    const row: StudyPaper = match
      ? {
          ...match,
          archived: false,
          modified: Date.now(),
          tags: [...new Set([...match.tags, ...p.tags])],
          topics: [...new Set([...(match.topics ?? []), ...(p.topics ?? [])])],
        }
      : p
    known.set(key, row)
    changes.set(row.id, row)
  }
  return { rows: [...changes.values()], reused }
}

function identities(p: StudyPaper) {
  const doi = cleanDoi(p.doi)
  const title = p.title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
  const keys: string[] = []
  if (/^10\.\d{4,9}\/\S+$/.test(doi)) keys.push('doi:' + doi)
  if (p.year && title) keys.push('title:' + p.year + ':' + title)
  return keys
}

/** Includes distinct PDFs. The user can inspect both records and archive either one. */
export function duplicateIndex(papers: StudyPaper[]) {
  const groups = new Map<string, StudyPaper[]>()
  const ids = new Set<string>()
  for (const p of papers) {
    if (p.archived) continue
    for (const key of identities(p)) {
      const group = groups.get(key)
      if (group) {
        ids.add(group[0]!.id)
        ids.add(p.id)
        group.push(p)
      } else groups.set(key, [p])
    }
  }
  function related(p: StudyPaper) {
    const peers = new Set(identities(p).flatMap((key) => groups.get(key) ?? []))
    return Array.from(peers).filter((other) => other.id !== p.id)
  }
  return { ids, related }
}
