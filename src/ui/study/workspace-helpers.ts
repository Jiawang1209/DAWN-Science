import type { StudyPaper } from './types.js'
export type StudyDoc = { blob?: Blob; error?: string }
export function commonPaper(current: StudyPaper, parsed: StudyPaper): StudyPaper {
  return {
    ...parsed,
    ...current,
    modified: Date.now(),
    authors: current.authors || parsed.authors,
    abstract: current.abstract || parsed.abstract,
    doi: current.doi || parsed.doi,
    pages: parsed.pages,
    hasPdf: true,
    fingerprint: parsed.id,
  }
}
