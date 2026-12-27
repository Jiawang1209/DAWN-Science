import { authorNames } from './style-data.js'
import { zoteroDOI } from '../../protocol/study-zotero.js'
import type { StudyPaper } from './types.js'

// Flatten line breaks before serialization so titles and abstracts cannot
// inject local paths, links or extra bibliographic records into an export.
export function journalRIS(p: Pick<StudyPaper, 'title' | 'doi' | 'authors' | 'year' | 'journal' | 'abstract'>) {
  const lines = ['TY  - JOUR']
  const put = (tag: string, text?: string) => {
    const value = text?.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ').trim()
    if (value) lines.push(tag + '  - ' + value)
  }
  put('TI', p.title)
  for (const a of authorNames(p.authors)) {
    put('AU', a.literal ?? [a.family, a.given].filter(Boolean).join(', '))
  }
  put('PY', p.year)
  put('JO', p.journal)
  put('DO', zoteroDOI(p.doi))
  put('AB', p.abstract)
  return [...lines, 'ER  - ', '', ''].join('\r\n')
}
