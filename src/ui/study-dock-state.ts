import { atom } from 'nanostores'
import type { usePdfReadingContext } from './pdf-reading-context.js'
import type { projectPaperBundle } from './project-literature.js'
import type { StudyPaper, StudyReaderProps, StudyVisual } from './study/types.js'
import type { PdfRect } from '../protocol/pdf-reading.js'
import { $activeSessionId } from './state/view.js'
import { $rightDockOpen, $rightDockTenant, setRightDockOpen, setRightDockTenant } from './state/right-dock.js'
import { 坞上位 } from './state/settings-column.js'
import { x } from './study/common.js'

export type Owner = Pick<
  NonNullable<ReturnType<typeof usePdfReadingContext>>,
  'scope' | 'sessionId' | 'origin' | 'onStudyReference'
>
export type QuotedPaper = Pick<StudyPaper, 'id' | 'title' | 'fingerprint'> & {
  pages: ReadonlyArray<Pick<StudyPaper['pages'][number], 'text' | 'origin'> | undefined>
}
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
function check(owner: Owner) {
  if (!owner.sessionId || owner.sessionId !== $activeSessionId.get())
    throw Error(x('当前会话已变化，请重新选择文献', 'Session changed. Select the papers again.'))
}
export async function openDockProject(
  owner: Owner,
  source: Awaited<ReturnType<typeof projectPaperBundle>>,
  signal: AbortSignal,
  previewPage?: number,
) {
  const host = window.literatureHost
  if (!host) throw Error(x('请在桌面端打开文献', 'Open the papers in the desktop app.'))
  check(owner)
  signal.throwIfAborted()
  const cancel = () => host.cancelProject(source.projectPapers.id)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const ids = await host.openDockProject({ projectPapers: source.projectPapers, origin: owner.origin }, source.pull)
    signal.throwIfAborted()
    check(owner)
    if (!ids.length) throw Error(x('没有可打开的文献', 'No readable papers.'))
    const shelf = shelfFor(owner)
    const files = source.projectPapers.files
    const next = addTabs(
      shelf.get(),
      ids.map((id, i) => ({ id, page: 1, title: ids.length === files.length ? files[i]!.name : 'PDF ' + (i + 1) })),
    )
    if (ids.length === 1 && previewPage && previewPage > 0)
      next.tabs = next.tabs.map((t) => (t.id === next.current ? { ...t, page: previewPage, focus: undefined } : t))
    shelf.set(next)
    if ($rightDockOpen.get() && ['files', 'literature'].includes($rightDockTenant.get())) revealPanel('literature')
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

// Only offsets, geometry, and opaque identifiers are saved with a link.
// Never let a model-supplied path, page number or document id open a file.
type Anchor = {
  id: string
  fingerprint: string | undefined
  page: number
  start: number
  length: number
  checksum: number
  region?: PdfRect | undefined
  visual?: Pick<StudyVisual, 'kind' | 'number' | 'panel' | 'page' | 'bodyPage' | 'rect' | 'detail'> | undefined
}
const indexKey = 'dawn.literature.locations.v1'
type Location = { key: string; owner: string; anchor: Anchor }
function readIndex(): Location[] {
  try {
    const data = JSON.parse(localStorage.getItem(indexKey) ?? '[]')
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}
function checksum(text: string) {
  let value = 0
  for (let i = 0; i < text.length; i++) value = (Math.imul(31, value) + text.charCodeAt(i)) | 0
  return value
}
function contextKey(owner: Owner) {
  return JSON.stringify([owner.sessionId, owner.scope])
}
export function rememberSource(
  owner: Owner,
  paper: QuotedPaper,
  page: number,
  text: string,
  region?: PdfRect,
  visual?: StudyVisual,
) {
  const raw = paper.pages[page - 1]?.text ?? ''
  const start = raw.indexOf(text)
  const key = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
  let object: Anchor['visual']
  if (visual) {
    const { caption: _caption, row: _row, rowText: _text, ...rest } = visual
    object = rest
  }
  const anchor: Anchor = {
    id: paper.id,
    fingerprint: paper.fingerprint,
    page,
    start,
    length: text.length,
    checksum: checksum(text),
    region,
    visual: object,
  }
  return { key, owner: contextKey(owner), anchor }
}
export function keepSources(items: Location[]) {
  localStorage.setItem(indexKey, JSON.stringify([...readIndex(), ...items].slice(-1000)))
}
let sequence = 0
export async function jumpDockSource(owner: Owner, key: string, current: () => boolean) {
  check(owner)
  const ticket = ++sequence
  const entry = readIndex().find((item) => item.key === key && item.owner === contextKey(owner))
  if (!entry || !window.literatureHost)
    throw Error(x('当前项目会话找不到这条文献引用，请核对来源。', 'Reference unavailable in this project session.'))
  const { id, page, start, length, checksum: expected, region, visual, fingerprint } = entry.anchor
  const { paper } = await window.literatureHost.dockRead(id, true, 'omit')
  if (ticket !== sequence || !current()) return
  check(owner)
  if (paper.id !== id || paper.fingerprint !== fingerprint || !paper.pages[page - 1])
    throw Error(x('文献版本已变化，请重新核对。', 'The document changed. Check the source.'))
  const text = start < 0 ? '' : paper.pages[page - 1]!.text.slice(start, start + length)
  const quote = checksum(text) === expected ? text : ''
  let target: StudyVisual | undefined
  if (visual) {
    const { visualIndex } = await import('./study/visual-index.js')
    const parent = visualIndex(paper).find(
      (v) => v.page === visual.page && v.kind === visual.kind && v.number === visual.number,
    )
    if (parent)
      target = {
        ...parent,
        ...visual,
        ...(visual.kind === 'table' && quote && quote !== parent.caption ? { row: quote } : {}),
      }
  }
  if (ticket !== sequence || !current()) return
  check(owner)
  const shelf = shelfFor(owner)
  const focus = {
    page,
    text: quote,
    serial: ticket,
    citation: true,
    ...(target ? { visual: target } : {}),
    ...(region ? { region } : {}),
  }
  shelf.set(addTabs(shelf.get(), [{ id, title: paper.title, page, focus }]))
  revealPanel('literature')
}
