import { atom } from 'nanostores'
import type { StudyReaderProps } from './study/types.js'
import type { LiteraturePage } from '../protocol/literature-window.js'
import type { usePdfReadingContext } from './pdf-reading-context.js'
import { $activeSessionId } from './state/view.js'
import { setRightDockOpen, setRightDockTenant } from './state/right-dock.js'
import { 坞上位 } from './state/settings-column.js'
import { x } from './study/common.js'

export type Owner = Pick<
  NonNullable<ReturnType<typeof usePdfReadingContext>>,
  'scope' | 'sessionId' | 'origin' | 'onStudyReference'
>
export type Tab = { id: string; title: string; page: number; focus?: StudyReaderProps['focus'] }
export type Shelf = { tabs: Tab[]; current: string }
const empty: Shelf = { tabs: [], current: '' }
// Keep navigation only. Leaving the pane releases the renderer, PDF worker,
// page text and images. Sessions never share their tab selection.
const shelves = new Map<string, ReturnType<typeof atom<Shelf>>>()
export function shelfFor(owner: Owner) {
  const key = JSON.stringify([owner.sessionId, owner.scope])
  const old = shelves.get(key)
  if (old) return old
  const shelf = atom(empty)
  shelves.set(key, shelf)
  if (shelves.size > 32) shelves.delete(shelves.keys().next().value!)
  return shelf
}
export function revealPanel(panel: 'literature' | 'files') {
  坞上位()
  setRightDockTenant(panel)
  setRightDockOpen(true)
}
export function addTabs(shelf: Shelf, tabs: Tab[]): Shelf {
  const next = [...shelf.tabs]
  for (const tab of tabs) {
    const index = next.findIndex((t) => t.id === tab.id)
    if (index < 0) next.push(tab)
    else if (tab.focus) next[index] = { ...next[index]!, page: tab.page, focus: tab.focus }
  }
  return { tabs: next, current: tabs[0]?.id ?? shelf.current }
}
export function closeTab(shelf: Shelf, id: string): Shelf {
  const index = shelf.tabs.findIndex((t) => t.id === id)
  const tabs = shelf.tabs.filter((t) => t.id !== id)
  const current = shelf.current === id ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? '') : shelf.current
  return { tabs, current }
}
export function checkOwner(owner: Owner) {
  if (!owner.sessionId || owner.sessionId !== $activeSessionId.get())
    throw Error(x('当前会话已变化，请重新选择文献', 'Session changed. Select the papers again.'))
}
/** Only an explicit transfer changes the page in the other window. */
export function openLibraryPage(owner: Owner, item: LiteraturePage) {
  checkOwner(owner)
  const shelf = shelfFor(owner)
  const focus = { page: item.page, text: '', serial: performance.now() }
  shelf.set(addTabs(shelf.get(), [{ id: item.paperId, title: item.title, page: item.page, focus }]))
  revealPanel('literature')
}
