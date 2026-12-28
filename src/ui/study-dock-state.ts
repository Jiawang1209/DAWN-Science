import type { projectPaperBundle } from './project-literature.js'
import type { StudyPaper, StudyVisual } from './study/types.js'
import type { PdfRect } from '../protocol/pdf-reading.js'
import { $rightDockOpen, $rightDockTenant } from './state/right-dock.js'
import { x } from './study/common.js'
import { addTabs, checkOwner, revealPanel, shelfFor, type Owner } from './study-dock-tabs.js'
export { addTabs, closeTab, shelfFor, revealPanel, type Owner, type Tab, type Shelf } from './study-dock-tabs.js'

export type QuotedPaper = Pick<StudyPaper, 'id' | 'title' | 'fingerprint'> & {
  pages: ReadonlyArray<Pick<StudyPaper['pages'][number], 'text' | 'origin'> | undefined>
}
export async function openDockProject(
  owner: Owner,
  source: Awaited<ReturnType<typeof projectPaperBundle>>,
  signal: AbortSignal,
  previewPage?: number,
) {
  const host = window.literatureHost
  if (!host) throw Error(x('请在桌面端打开文献', 'Open the papers in the desktop app.'))
  checkOwner(owner)
  signal.throwIfAborted()
  const cancel = () => host.cancelProject(source.projectPapers.id)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const ids = await host.openDockProject({ projectPapers: source.projectPapers, origin: owner.origin }, source.pull)
    signal.throwIfAborted()
    checkOwner(owner)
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
  checkOwner(owner)
  const ticket = ++sequence
  const entry = readIndex().find((item) => item.key === key && item.owner === contextKey(owner))
  if (!entry || !window.literatureHost)
    throw Error(x('当前项目会话找不到这条文献引用，请核对来源。', 'Reference unavailable in this project session.'))
  const { id, page, start, length, checksum: expected, region, visual, fingerprint } = entry.anchor
  const { paper } = await window.literatureHost.dockRead(id, true, 'omit')
  if (ticket !== sequence || !current()) return
  checkOwner(owner)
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
  checkOwner(owner)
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
