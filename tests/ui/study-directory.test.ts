import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { catalogRow, incomplete, withStoredText, yieldToAnalysis } from '../../src/ui/study/catalog.js'
import { emptyPaper } from '../../src/ui/study/model.js'
import type { StudyPaper } from '../../src/ui/study/types.js'
import { useContent } from '../../src/ui/study/use-content.js'
import { useTextSearch } from '../../src/ui/study/use-text-search.js'
import { readOne } from '../../src/ui/study/storage.js'

vi.mock('../../src/ui/study/storage.js', () => ({ readOne: vi.fn() }))
const read = vi.mocked(readOne)
const idle = () => false
const paper: StudyPaper = {
  ...emptyPaper('A', 'Observation'),
  hasPdf: true,
  fingerprint: 'same-pdf',
  pages: [
    { page: 1, text: 'perennial vegetation', origin: 'ocr', heading: 'Methods', native: 'original' },
    { page: 2, text: '', origin: 'native' },
  ],
  priorLayout: [{ page: 1, text: 'old layout', origin: 'native' }],
  edits: [{ page: 1, before: 'old', after: 'new', at: 101 }],
  transfers: [{ project: 'P', session: 'S', at: 50, page: 1, kind: 'pin' }],
  decisions: [{ topic: 'A', reason: 'criteria', status: 'include', at: 30 }],
}
afterEach(() => {
  vi.useRealTimers()
  read.mockReset()
})
it('projects no page text, OCR history or edits and restores the canonical content on metadata writes', () => {
  const summary = catalogRow(paper)
  expect(summary.deferred).toMatchObject({ pages: 2, searchable: 1, sparse: true, ocr: 1, restore: true, revisions: 1 })
  expect(JSON.stringify(summary)).not.toMatch(/perennial|original|old layout|before/)
  expect(incomplete(summary)).toBe(true)
  expect(catalogRow(summary)).toBe(summary)
  const metadata = { ...summary, starred: true, title: 'curated' }
  expect(withStoredText(metadata, paper)).toEqual({ ...paper, starred: true, title: 'curated' })
  expect(() => withStoredText(metadata, undefined)).toThrow()
  expect(() => withStoredText(metadata, summary)).toThrow()
  expect(() => withStoredText(metadata, { ...paper, id: 'different' })).toThrow()
})
it('opening a directory of 10,000 papers reads no document or screenshot, then reads only selected content', async () => {
  const rows = Array.from({ length: 10000 }, (_, i) => catalogRow({ ...paper, id: String(i) }))
  const owners = [
    { id: 'first', paperId: '0' },
    { id: 'last', paperId: '9999' },
  ]
  const note = {
    id: 'last',
    paperId: '9999',
    createdAt: 1,
    text: 'excerpt',
    page: 1,
    kind: 'figure' as const,
    image: 'raw bytes',
  }
  read.mockResolvedValueOnce({ ...paper, id: '9999' }).mockResolvedValueOnce(note)
  const { result, rerender } = renderHook((ids: Set<string>) => useContent(rows, owners, ids, true, idle), {
    initialProps: new Set<string>(),
  })
  expect(read).not.toHaveBeenCalled()
  rerender(new Set(['9999']))
  await waitFor(() => expect(result.current.loading).toBeUndefined())
  expect(read.mock.calls).toEqual([
    ['papers', '9999'],
    ['marks', 'last'],
  ])
  expect(result.current.papers[9999]!.pages).toEqual(paper.pages)
  expect(result.current.marks).toEqual([note])
  rerender(new Set())
  expect(result.current.marks).toEqual([])
  expect(result.current.papers[9999]!.pages).toEqual([])
})
it('debounces obsolete queries, retains only snippets and reports pending until text has actually been scanned', async () => {
  const rows = [catalogRow(paper)]
  read.mockResolvedValue({
    ...paper,
    pages: [{ page: 1, text: 'perennial vegetation' + 't'.repeat(1000), origin: 'native' }],
  })
  const { result, rerender } = renderHook((q: string) => useTextSearch(rows, q, idle), { initialProps: 'obsolete' })
  rerender('vegetation')
  expect(result.current.pending).toBe(true)
  await waitFor(() => expect(result.current.pending).toBe(false))
  expect(read).toHaveBeenCalledOnce()
  expect(result.current.hits?.get('A')?.[0]?.snippet).toContain('vegetation')
  expect(result.current.hits?.get('A')?.[0]?.snippet.length).toBeLessThan(110)
  rerender('')
  expect(result.current.hits).toBeUndefined()
})
it('throttles new work during analysis and checks cancellation before another batch', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const next = vi.fn()
  const result = yieldToAnalysis(() => true, controller.signal).then(next)
  await vi.advanceTimersByTimeAsync(75)
  expect(next).not.toHaveBeenCalled()
  controller.abort()
  const done = expect(result).rejects.toThrow()
  await vi.runAllTimersAsync()
  await done
  expect(next).not.toHaveBeenCalled()
})
