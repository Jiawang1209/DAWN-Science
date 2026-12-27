import { describe, expect, it } from 'vitest'
import { duplicateIndex, importReferences } from '../../src/ui/study/duplicates.js'
import { emptyPaper } from '../../src/ui/study/model.js'

const paper = { ...emptyPaper('A', 'Effects of grazing'), doi: '10.1200/Foo', year: '2024', topics: ['project A'] }
describe('bibliography identity in study', () => {
  it('reuses identical references across batches while preserving local text and decisions', () => {
    const local = {
      ...paper,
      hasPdf: true,
      pages: [{ page: 1, text: 'corrected', origin: 'edited' as const }],
      decisions: [{ topic: 'project A', status: 'include' as const, reason: 'OK', at: 123 }],
    }
    const b = { ...paper, id: 'B', doi: 'https://doi.org/10.1200/foo', topics: ['project B'] }
    const c = { ...b, id: 'C', tags: ['added'] }
    const result = importReferences([local], [b, c])
    expect(result.reused).toBe(2)
    expect(result.rows).toEqual([
      { ...local, archived: false, modified: expect.any(Number), topics: ['project A', 'project B'], tags: ['added'] },
    ])
    expect(importReferences([], [b, c]).rows.map((p) => p.id)).toEqual(['B'])
  })
  it('keeps conflicting bibliographies and distinct versions separate, excluding archives from the review list', () => {
    const changed = { ...paper, id: 'B', abstract: 'New result', year: '2023' }
    const sameTitle = { ...paper, id: 'C', title: 'EFFECTS   OF GRAZING', doi: '' }
    const archived = { ...paper, id: 'D', archived: true }
    expect(importReferences([paper], [changed, sameTitle]).reused).toBe(0)
    const versions = duplicateIndex([paper, changed, sameTitle, archived])
    expect(versions.ids).toEqual(new Set(['A', 'B', 'C']))
    expect(versions.related(paper)).toEqual([changed, sameTitle])
    expect(versions.related(sameTitle)).toEqual([paper])
  })
  it('does not guess which PDF to update if two versions have exactly the same metadata', () => {
    const pdf = { ...paper, hasPdf: true, fingerprint: 'one' }
    const next = { ...pdf, id: 'C', fingerprint: 'two' }
    const b = { ...paper, id: 'B' }
    expect(importReferences([pdf, next], [b])).toEqual({ rows: [b], reused: 0 })
  })
})
