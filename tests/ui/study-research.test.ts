import { describe, it, expect } from 'vitest'
import { emptyPaper } from '../../src/ui/study/model.js'
import { buildReferenceNetwork, sharedReferences } from '../../src/ui/study/reference-index.js'
import { checkTranslation, glossaryPrompt } from '../../src/ui/study/glossary.js'
import {
  dueWatches,
  updateWatch,
  recordIdentity,
  evidencePresent,
  type SourceWatch,
} from '../../src/ui/study/research-model.js'
function paper(id: string, doi = '', body = '', title = 'Paper ' + id) {
  return {
    ...emptyPaper(id, title),
    doi,
    hasPdf: !!body,
    pages: body.split('|').map((text, i) => ({ page: i + 1, text, origin: 'native' as const })),
  }
}
describe('evidence-led reference network', () => {
  it('separates mentions, ambiguous editions and shared gaps from in-scope references', () => {
    const a = paper(
      'a',
      '10.1000/a',
      'DOI 10.1000/a\nSee [1] and [3–5]. Also 10.1000/other|References\n[1] Li 2024. doi:10.1000/B.\n[2] An 2021. 10.1000/c\n[3] Xu 1997. 10.1000/f\n[4] Xu 1997. 10.1000/f\nAppendix\n10.1000/no',
    )
    const b = paper('b', '10.1000/b', '参考文献\n[1] 10.1000/f')
    const net = buildReferenceNetwork([a, b, paper('c', '10.1000/c'), paper('d', '10.1000/c')])
    expect(net.incoming.get('b')).toMatchObject([{ from: 'a', kind: 'doi', page: 2, place: { page: 1 } }])
    expect(sharedReferences(net)).toHaveLength(1)
    expect(sharedReferences(net)[0]!.map((r) => r.from)).toEqual(['a', 'b'])
    expect(net.unresolved.map((r) => r.kind)).toEqual(['ambiguous', 'mention'])
    expect(net.listed.size).toEqual(2)
    expect(net.edges).toHaveLength(3)
    expect(net.incoming.has('c')).toBe(false)
  })
  it('marks exact long title clues for confirmation and distinguishes unknown lists', () => {
    const title = 'Aboveground Productivity After Grazing'
    const net = buildReferenceNetwork([
      paper('x', '', 'Bibliography\n1. Liu (2024). Aboveground productivity after grazing.'),
      paper('y', '', '', title),
    ])
    expect(net.listed.has('y')).toBe(false)
    expect(net.incoming.get('y')![0]?.kind).toBe('title')
  })
})
describe('terminology and numbers', () => {
  const terms = [
    { en: 'biomass', zh: '生物量' },
    { en: 'soil pH', zh: '土壤酸碱度' },
    { en: 'mass', zh: '质量' },
  ]
  it('only passes terms present in a passage to the selected translator', () => {
    const text = glossaryPrompt('Biomass change', 'zh', terms)
    expect(text).toContain('生物量')
    expect(text).not.toContain('土壤')
    expect(text).not.toContain('质量')
    expect(glossaryPrompt('研究方法', 'en', terms)).toBe('')
  })
  it('flags minus, comparator, unit percent and term changes', () => {
    const original = 'Biomass −1.25% (p < 0.05)'
    expect(checkTranslation(original, '生物量 -1.25% (p < 0.05)', terms, 'zh')).toEqual({ numbers: false, missing: [] })
    for (const t of ['1.25% (p < 0.05)', '-1.25% (p > 0.05)', '-1.25 (p < 0.05)'])
      expect(checkTranslation(original, t, terms, 'zh')).toEqual({ numbers: true, missing: ['生物量'] })
  })
})
it('tracks only opt-in schedules, deduplicates DOI variants and preserves dismissals', () => {
  const item = { id: '1', title: 'A', doi: '10.1000/Soil', authors: [], tags: [], library: 'Crossref', pdf: false }
  const w: SourceWatch = {
    id: 'x',
    topic: 'topic',
    query: 'q',
    source: 'OpenAlex',
    daily: false,
    last: 0,
    attempted: 0,
    total: 0,
    reports: [],
    seen: [],
    ignored: [],
    error: '',
    added: 0,
  }
  const updated = updateWatch(w, [item, { ...item, id: '2' }], 90, 456)
  expect(updated.reports).toHaveLength(1)
  expect(dueWatches([updated], 1e9)).toEqual([])
  expect(dueWatches([{ ...updated, daily: true }], 455 + 86400000)).toEqual([])
  expect(dueWatches([{ ...updated, daily: true }], 456 + 86400000)).toHaveLength(1)
  const next = updateWatch(
    { ...updated, ignored: [recordIdentity(item)] },
    [{ ...item, doi: 'https://doi.org/10.1000/soil' }],
    30,
    500,
  )
  expect(next.added).toBe(0)
  expect(next.ignored).toEqual(['doi:10.1000/soil'])
  expect(evidencePresent('changed +1.25', 'changed -1.25')).toBe(false)
})

it('locates author and year in the body only if one entry matches', () => {
  const source = 'Based on Xu et al. (2021), the effect was small.\nReferences\nXu, A. 2021. Study. 10.1200/first'
  const target = paper('b', '10.1200/first')
  const graph = (s: string) => buildReferenceNetwork([paper('a', '', s), target])
  expect(graph(source).incoming.get('b')![0]!.place?.text).toContain('Xu et al.')
  expect(graph(source + '\nXu, B. 2021. Study again. 10.1200/next').incoming.get('b')![0]!.place).toBeUndefined()
})
