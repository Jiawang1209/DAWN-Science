import { afterEach, expect, it, vi } from 'vitest'
import type { LiteratureHost } from '../../src/protocol/literature-window.js'
import { formatConversationSelectionQuotes, splitStudyQuestion } from '../../src/ui/selection-quote-prompt.js'
import {
  addTabs,
  closeTab,
  shelfFor,
  rememberSource,
  keepSources,
  jumpDockSource,
  type Owner,
} from '../../src/ui/study-dock-state.js'
import { openLibraryPage } from '../../src/ui/study-dock-tabs.js'
import { citationPages, excerpt, selectEvidence, stageEvidence } from '../../src/ui/study-dock-questions.js'
import { emptyPaper } from '../../src/ui/study/model.js'
import { $activeSessionId, draftOf, setDraft } from '../../src/ui/state/view.js'
import { $selectionQuotes, resetSelectionQuotes } from '../../src/ui/state/selection-quotes.js'
import { $rightDockOpen, $rightDockTenant } from '../../src/ui/state/right-dock.js'
const paper = {
  ...emptyPaper('paper-1', 'Grassland'),
  fingerprint: 'abc',
  pages: [
    {
      page: 1,
      text: 'Carbon mass fraction was measured.\nThe bulk density was measured at each site.',
      origin: 'native' as const,
    },
    {
      page: 2,
      text: 'Figure 3. Effects of N addition on soil carbon.\n\nSOC = ratio × depth × density (6)',
      origin: 'native' as const,
    },
  ],
}
const owner = { sessionId: 's1', scope: 'local:one' } as Owner
afterEach(() => {
  delete window.literatureHost
  $activeSessionId.set(undefined)
  resetSelectionQuotes()
  setDraft('s1', '')
  localStorage.clear()
  $rightDockOpen.set(false)
  $rightDockTenant.set('files')
  vi.restoreAllMocks()
})
it('keeps page positions across duplicate imports and closes only the requested tab', () => {
  const old = {
    current: 'a',
    tabs: [
      { id: 'a', title: 'one', page: 6 },
      { id: 'b', title: 'two', page: 3 },
    ],
  }
  const next = addTabs(old, [
    { id: 'b', title: 'again', page: 1 },
    { id: 'c', title: 'three', page: 1 },
  ])
  expect(next.current).toBe('b')
  expect(next.tabs.map((t) => t.page)).toEqual([6, 3, 1])
  expect(closeTab(next, 'b').current).toBe('c')
  expect(closeTab(next, 'c').current).toBe('b')
  expect(shelfFor(owner)).not.toBe(shelfFor({ ...owner, sessionId: 'other' }))
  expect(shelfFor(owner)).not.toBe(shelfFor({ ...owner, scope: 'remote:one' }))
})
it('uses labelled figure evidence and does not discard the first line of an excerpt', () => {
  const sources = selectEvidence(paper, '图3b 怎么画', 2)
  expect(sources[0]?.visual).toMatchObject({ number: '3', panel: 'b', page: 2 })
  expect(selectEvidence(paper, 'density', 1, 1).every((s) => s.page === 1)).toBe(true)
  const text = paper.pages[0]!.text
  expect(excerpt(paper, { page: 1, text, kind: 'highlight' }).text).toBe(text)
})
it('links only to a source selected in the active project and session', async () => {
  $activeSessionId.set('s1')
  const item = rememberSource(owner, paper, 2, paper.pages[1]!.text)
  keepSources([item])
  const dockRead = vi.fn(async () => ({ paper }))
  window.literatureHost = { dockRead } as unknown as LiteratureHost
  await expect(jumpDockSource({ ...owner, scope: 'other' }, item.key, () => true)).rejects.toThrow()
  await expect(jumpDockSource(owner, '111111111111', () => true)).rejects.toThrow()
  expect(dockRead).not.toHaveBeenCalled()
  await jumpDockSource(owner, item.key, () => false)
  expect($rightDockOpen.get()).toBe(false)
  await jumpDockSource(owner, item.key, () => true)
  expect($rightDockTenant.get()).toBe('literature')
  expect(shelfFor(owner).get().tabs[0]?.focus?.text).toEqual(paper.pages[1]!.text)
  dockRead.mockResolvedValueOnce({ paper: { ...paper, fingerprint: 'changed' } })
  await expect(jumpDockSource(owner, item.key, () => true)).rejects.toThrow()
})
it('stages only selected paper text with explicit links, preserves existing drafts and rejects stale owners', () => {
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1)
  $activeSessionId.set('s1')
  setDraft('s1', 'Original analysis')
  const sources = selectEvidence(paper, 'carbon', 1, 1)
  stageEvidence(owner, [paper], sources, 'Why?')
  const quotes = $selectionQuotes.get().s1!
  expect(draftOf('s1')).toBe('Original analysis\n\nWhy?')
  const text = formatConversationSelectionQuotes(quotes, draftOf('s1'))
  const parsed = splitStudyQuestion(text)!
  expect(parsed.question).toBe(draftOf('s1'))
  expect(parsed.materials).toContain('#dawn-ref-')
  expect(text).not.toContain('local:one')
  expect(text).not.toContain('Figure 3')
  expect(splitStudyQuestion('ordinary message')).toBeUndefined()
  $activeSessionId.set('other')
  expect(() => stageEvidence(owner, [paper], sources, 'Next')).toThrow()
  expect($selectionQuotes.get().other).toBeUndefined()
})

it('retains only the hit page and its original offset when comparing multiple papers', () => {
  const hit = excerpt(paper, { page: 2, text: paper.pages[1]!.text, kind: 'figure' })
  const summary = citationPages(paper, [hit])
  expect(summary.pages[0]).toBeUndefined()
  expect(summary.pages[1]).toEqual({ text: paper.pages[1]!.text, origin: 'native' })
  expect(rememberSource(owner, summary, 2, hit.text).anchor).toEqual(rememberSource(owner, paper, 2, hit.text).anchor)
})

it('navigates an existing tab only in the active session, without staging text or overwriting its draft', () => {
  const active = { sessionId: 's1', scope: 'local:library-navigation' }
  const old = { ...active, sessionId: 's2' }
  const request = { kind: 'open' as const, title: 'Study', paperId: crypto.randomUUID(), page: 2 }
  $activeSessionId.set('s1')
  setDraft('s1', 'analysis in progress')
  expect(() => openLibraryPage(old, request)).toThrow()
  expect(shelfFor(old).get().tabs).toHaveLength(0)
  openLibraryPage(active, request)
  openLibraryPage(active, { ...request, page: 4 })
  expect(shelfFor(active).get().tabs).toMatchObject([{ id:request.paperId, page:4, focus:{page:4} }])
  expect($rightDockTenant.get()).toBe('literature')
  expect(draftOf('s1')).toBe('analysis in progress')
  expect($selectionQuotes.get()['s1'] ?? []).toEqual([])
})
