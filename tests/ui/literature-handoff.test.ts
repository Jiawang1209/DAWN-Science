import { afterEach, describe, expect, it } from 'vitest'
import { acceptLiterature, incomingReference } from '../../src/ui/literature-handoff.js'
import { $selectionQuotes, removeSelectionQuote } from '../../src/ui/state/selection-quotes.js'
import { $activeSessionId, draftOf, setDraft } from '../../src/ui/state/view.js'
import { formatSelectionQuotes } from '../../src/protocol/selection-quotes.js'

const excerpt = {title:'Grassland',paperId:'p1',kind:'pin' as const,page:7,text:'Value = −0.15\np < 0.05'}
describe('workbench study references', () => {
  afterEach(() => { $activeSessionId.set(undefined); $selectionQuotes.set({}); setDraft('A','') })
  it('only deduplicates within one editor and project', () => {
    const first = incomingReference([], 'project A', 'x.py', excerpt)
    const next = incomingReference(first,'project A','x.py',excerpt)
    expect(next).toHaveLength(1)
    const other = incomingReference(next,'project A','y.py',excerpt)
    expect(other).toHaveLength(2)
    expect(incomingReference(other,'project B','x.py',excerpt)).toHaveLength(3)
    expect($selectionQuotes.get()).toEqual({})
  })
  it('rejects a stale destination before changing an unsent draft', () => {
    setDraft('A', 'my unsent text')
    $activeSessionId.set('B')
    expect(() => acceptLiterature('A',excerpt)).toThrow()
    expect(draftOf('A')).toBe('my unsent text')
    expect($selectionQuotes.get()).toEqual({})
  })
  it('keeps a paper link when quoting an IDE pin from the conversation dock', () => {
    $activeSessionId.set('A')
    const dockKey = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    acceptLiterature('A', excerpt, dockKey)
    const quote = $selectionQuotes.get().A![0]!
    expect(quote.source.literature).toEqual({ paperId: 'p1', page: 7, dockKey })
    expect(quote.source.sessionId).toBe('A')
    expect(quote.text).toBe(`[S1 · p.7](#dawn-ref-${dockKey})\n` + excerpt.text)
  })
  it('distinguishes an abstract from any physical page', () => {
    $activeSessionId.set('A')
    acceptLiterature('A', {...excerpt, page:0})
    const source = $selectionQuotes.get().A![0]!.source
    expect(source.literature?.page).toEqual(0)
    expect(source.label).toMatch(/摘要|abstract/i)
  })
  it('keeps an accepted citation removable, carries page and sends no local path or paper id', () => {
    setDraft('A','my unsent text')
    $activeSessionId.set('A')
    acceptLiterature('A', excerpt)
    const quotes = $selectionQuotes.get().A!
    expect(quotes).toHaveLength(1)
    expect(quotes[0]!.source.literature).toEqual({paperId:'p1',page:7})
    const payload = formatSelectionQuotes(quotes, 'why?')
    expect(payload).toContain('Grassland')
    expect(payload).toContain('−0.15')
    expect(payload).not.toContain('p1')
    removeSelectionQuote('A', quotes[0]!.id)
    expect(draftOf('A')).toBe('my unsent text')
    expect($selectionQuotes.get().A).toEqual([])
  })
})
