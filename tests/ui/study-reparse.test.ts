import { describe, expect, it } from 'vitest'
import { pageUpgrade, updatedVersion } from '../../src/ui/study/reparse.js'
import { frontMatterDoi } from '../../src/ui/study/reference-index.js'
import { emptyPaper, indexText } from '../../src/ui/study/model.js'
import type { StudyPage } from '../../src/ui/study/types.js'

describe('upgrading a locally saved PDF', () => {
  const page = (n: number, text: string, origin: StudyPage['origin'] = 'native'): StudyPage => ({
    page: n,
    text,
    origin,
  })
  const paper = {
    ...emptyPaper('a', 'Article'),
    tags: ['keep'],
    hasPdf: true,
    pages: [page(1, 'prior'), page(2, 'OCR', 'ocr'), page(3, 'my edit', 'edited'), page(4, 'good')],
  }
  const parsed = [page(1, 'new'), page(2, ''), page(3, 'replacement'), page(4, '')]
  it('protects corrections, OCR and otherwise lost text while keeping one restorable prior version', () => {
    const preview = pageUpgrade(paper, parsed)
    expect(preview.changed).toEqual([1])
    const updated = updatedVersion(paper, preview)
    expect(updated.pages.map((p) => p.text)).toEqual(['new', 'OCR', 'my edit', 'good'])
    expect(updated.tags).toEqual(['keep'])
    expect(updated.priorLayout).toEqual([paper.pages[0]])
    const restored = updatedVersion(updated, pageUpgrade(updated, updated.priorLayout!, true))
    expect(restored.pages).toEqual(paper.pages)
    expect(restored.priorLayout).toBeUndefined()
    const latest = indexText(updated, 1, 'user correction', 'edited')
    expect(pageUpgrade(latest, updated.priorLayout!, true).changed).toHaveLength(0)
  })
  it('rejects stale previews and changed page counts', () => {
    expect(() => updatedVersion(indexText(paper, 1, 'rewritten', 'edited'), pageUpgrade(paper, parsed))).toThrow()
    expect(() => pageUpgrade(paper, parsed.slice(1))).toThrow()
  })
  it('never sets a paper DOI from its bibliography or from competing identifiers', () => {
    expect(frontMatterDoi('Study\nReferences\n1. Zhao. doi:10.1200/other')).toBe('')
    expect(frontMatterDoi('Study\ndoi:10.1200/one\nhttps://doi.org/10.1200/two')).toBe('')
    expect(frontMatterDoi('标题\nDOI：10.1200/my.paper.\n摘要\nhttps://doi.org/10.1200/other')).toBe('10.1200/my.paper')
  })
})
