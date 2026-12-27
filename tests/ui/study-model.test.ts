import { describe, expect, it } from 'vitest'
import {
  buildMaterials,
  chapterOf,
  emptyPaper,
  indexText,
  pickSources,
  reviewDecision,
  sourceStale,
  studyBibliography,
} from '../../src/ui/study/model.js'
import type { StudyPaper } from '../../src/ui/study/types.js'

function pdf(id: string, pages: string[]): StudyPaper {
  return {
    ...emptyPaper(id, id),
    hasPdf: true,
    pages: pages.map((text, i) => ({ page: i + 1, text, origin: 'native' })),
  }
}
describe('independent literature scope', () => {
  it('reserves one relevant passage per paper before filling, without claiming all pages were read', () => {
    const a = pdf('A', Array(12).fill('observed biomass')),
      b = pdf('B', ['biomass measured']),
      c = emptyPaper('C', 'Title')
    const result = buildMaterials([a, b, c], 'biomass', 10)
    expect(result.used.slice(0, 2).map((row) => row.id)).toEqual(['A', 'B'])
    expect(result.used).toHaveLength(10)
    expect(result.used.some((row) => row.id === 'C')).toBe(false)
    expect(result.text).toContain('biomass measured')
    expect(pickSources('S2, S12, S2', result.used)).toEqual([result.used[1]])
    expect(pickSources('estimate 2.0', result.used)).toEqual([])
    expect(pickSources('[s2][S1] [S2]', result.used)).toEqual([result.used[1], result.used[0]])
  })
  it('distinguishes abstract from full text and leaves an empty scan empty', () => {
    const a = { ...emptyPaper('A', 'A'), abstract: 'abstract only' }
    expect(buildMaterials([pdf('B', ['']), a], '').used).toEqual([expect.objectContaining({ page: 0, id: 'A' })])
    expect(chapterOf('2.3 Statistical analysis')).toBe('methods')
  })
  it('updates OCR search and retains the original text and evidence history', () => {
    const paper = pdf('A', ['p < 0.05'])
    const fixed = indexText(paper, 1, 'biomass p > 0.05', 'ocr')
    expect(fixed.pages[0]?.native).toBe('p < 0.05')
    expect(buildMaterials([fixed], 'biomass').text).toContain('biomass')
    expect(sourceStale(fixed, 1, 'p < 0.05')).toBe(true)
    expect(sourceStale(fixed, 1, 'p > 0.05')).toBe(false)
    expect(paper.pages[0]?.text).toBe('p < 0.05')
  })
  it('keeps screening decisions separate for each topic', () => {
    const a = reviewDecision(emptyPaper('A', 'A'), 'T1', 'include', 'field')
    const b = reviewDecision(a, 'T2', 'exclude', 'wrong scale')
    expect(b.decisions?.map((d) => d.topic)).toEqual(['T1', 'T2'])
    expect(a.decisions).toHaveLength(1)
  })
  it('imports Zotero metadata only and accepts DAWN references without dereferencing paths', () => {
    expect(
      studyBibliography('[{"title":"One","creators":[{"name":"B"}],"attachments":[{"path":"secret.pdf"}]}]')[0]
        ?.authors,
    ).toBe('B')
    const rows = studyBibliography(
      JSON.stringify({
        format: 'dawn-literature-v1',
        records: [{ record: { title: 'Two', authors: ['C'], doi: '10.1/test' } }],
      }),
    )
    expect(rows[0]).toMatchObject({ title: 'Two', authors: 'C', doi: '10.1/test', hasPdf: false })
  })
})

import { doiMentions } from '../../src/ui/study/citations.js'
it('locates DOI candidates without counting the article itself or erasing internal punctuation', () => {
  const paper = {
    ...pdf('A', ['DOI 10.1234/SELF', 'Lee 10.1212/value.1 and (10.3333/ref).', '10.1212/value.1']),
    doi: '10.1234/self',
  }
  const refs = doiMentions(paper)
  expect([...refs.keys()]).toEqual(['10.1212/value.1', '10.3333/ref'])
  expect(refs.get('10.1212/value.1')?.page).toBe(2)
})
