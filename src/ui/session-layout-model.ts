import { arrangements, plans, span, splitBox, type Arrangement, type Box, type Split } from './pane-arrangements.js'

// Only geometry is a preference. Documents, tabs and the active IDE stay with
// their session, even when several sessions use the same arrangement.
export const SESSION_LAYOUT_KEY = 'dawn.global.session-layout'
export const panes = ['sidebar', 'chat', 'editor', 'panel'] as const
export const studyPanes = ['sidebar', 'discussion', 'library', 'reader'] as const
export type SessionPane = typeof panes[number] | typeof studyPanes[number]
export type LayoutMode = 'session' | 'study'
export const STUDY_LAYOUT_KEY = 'study.pane-layout'
const storageKey = (mode: LayoutMode) => mode === 'study' ? STUDY_LAYOUT_KEY : SESSION_LAYOUT_KEY
export type SessionLayout = {
  order: readonly SessionPane[]
  // The original single preference remains the fallback for unconfigured counts.
  arrangement: Arrangement
  choices?: Partial<Record<number, Arrangement>>
  sizes: Record<string, number>
}
export const defaultLayout: SessionLayout = { order: panes, arrangement: 'columns', sizes: {} }

export const studyLayout: SessionLayout = { order: studyPanes, arrangement: 'columns', sizes: {} }
export function readSessionLayout(mode: LayoutMode = 'session'): SessionLayout | undefined {
  try {
    const expected = mode === 'study' ? studyPanes : panes
    const raw = localStorage.getItem(storageKey(mode))
    if (!raw) return
    const data = JSON.parse(raw)
    if (!data || !Array.isArray(data.order) || data.order.length !== expected.length ||
        !expected.every(pane => data.order.includes(pane)) || !arrangements(4).includes(data.arrangement)) return
    const choices: NonNullable<SessionLayout['choices']> = {}
    for (const count of [2, 3, 4]) {
      const choice = data.choices?.[count]
      if (arrangements(count).includes(choice)) choices[count] = choice
    }
    const sizes: Record<string, number> = {}
    for (const [key, ratio] of Object.entries(data.sizes ?? {})) {
      const match = /^([34])-([a-zA-Z]+):[xy][0-2]$/.exec(key)
      const known = /^[1-2]{1,4}:[xy][0-3]$/.test(key) ||
        (match && arrangements(Number(match[1])).includes(match[2] as Arrangement))
      if (known && typeof ratio === 'number' && ratio > 0 && ratio < 1) sizes[key] = ratio
    }
    const layout: SessionLayout = { order: data.order, arrangement: data.arrangement, sizes }
    if (Object.keys(choices).length) layout.choices = choices
    return layout
  } catch (error) {
    console.error('[layout] Could not read session layout', error)
    return
  }
}

export function saveSessionLayout(layout: SessionLayout | undefined, mode: LayoutMode = 'session') {
  try {
    if (layout) localStorage.setItem(storageKey(mode), JSON.stringify(layout))
    else localStorage.removeItem(storageKey(mode))
  } catch (error) { console.error('[layout] Could not save session layout', error) }
}

export function swapPanes(layout: SessionLayout, a: SessionPane, b: SessionPane): SessionLayout {
  return { ...layout, order: layout.order.map(pane => pane === a ? b : pane === b ? a : pane) }
}

const gap = 8
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)))

export type Divider = {
  panes: SessionPane[]
  area: string
  horizontal: boolean
  key: string
  value: number
  min: number
  max: number
  basis: number
  offset: number
}

export function resizePane(layout: SessionLayout, divider: Divider, value?: number): SessionLayout {
  const sizes = { ...layout.sizes }
  if (value === undefined) delete sizes[divider.key]
  else sizes[divider.key] = (divider.offset + clamp(value, divider.min, divider.max)) / divider.basis
  return { ...layout, sizes }
}

export function chooseArrangement(layout: SessionLayout, count: number, choice: Arrangement): SessionLayout {
  return { ...layout, choices: { ...layout.choices, [count]: choice } }
}

// Preserve divider positions saved before layouts could also start with rows.
function dividerKey(count: number, mode: Arrangement, axis: 'x' | 'y', index: number) {
  const columns = mode === 'columns' ? '1'.repeat(count) : mode === 'grid' ? '22' :
    mode === 'left' ? '2' + '1'.repeat(count - 2) : mode === 'right' ? '1'.repeat(count - 2) + '2' : undefined
  if (columns) return columns + ':' + axis + (mode === 'right' && axis === 'y' ? count - 2 : index)
  return count + '-' + mode + ':' + axis + index
}

function defaultSizes(
  parts: Split[], ordered: SessionPane[], horizontal: boolean, viewport: number,
  basis: number, minimum: number, units: number,
) {
  const sidebar = horizontal ? -1 : parts.findIndex(p => typeof p === 'number' && ordered[p] === 'sidebar')
  const sideWidth = clamp(viewport * .2, 290, 380)
  const equal = sidebar < 0 ? basis / parts.length : (basis - sideWidth) / (parts.length - 1)
  const defaults = parts.map((_, i) => i === sidebar ? sideWidth : equal)
  const reader = horizontal ? parts.findIndex(p => typeof p === 'number' && (ordered[p] === 'reader' || ordered[p] === 'panel')) : -1
  if (horizontal && units > parts.length) {
    // Reserve two rows for a nested stack before the user starts resizing.
    defaults[0] = (basis + gap * parts.length) * span(parts[0]!, 'y') / units - gap
  } else if (parts.length === 2 && reader === 1) defaults[0] = basis * .43
  // The reader has a toolbar above the page. In a short four-row window
  // borrow some of the navigation and editor space for the page itself.
  if (reader >= 0 && parts.length === 4 && equal < 220) {
    const give = Math.min(equal - minimum, (220 - equal) / 2)
    parts.forEach((part, i) => {
      if (typeof part === 'number' && (ordered[part] === 'sidebar' || ordered[part] === 'editor')) {
        defaults[i] = equal - give
        defaults[reader] = defaults[reader]! + give
      }
    })
  }
  return defaults
}

function tracks(edges: number[]) {
  const sorted = [...new Set(edges)].sort((a, b) => a - b)
  return {
    template: sorted.slice(1).map((end, index) => (end - sorted[index]!) + 'px').join(' '),
    line: (edge: number) => sorted.indexOf(edge) + 1,
  }
}

export function sessionGeometry(layout: SessionLayout, visible: readonly SessionPane[], viewport: number, height: number) {
  const ordered = layout.order.filter(p => visible.includes(p))
  const count = ordered.length
  const options = plans(count)
  const choice = layout.choices?.[count] ?? layout.arrangement
  const requested = options[choice] !== undefined ? choice : count > 1 ? 'right' : 'columns'
  const columns = span(options[requested]!, 'x')
  // A temporary fallback never changes the saved shape or its proportions.
  const compact = (columns === 4 && viewport < 1320) || (columns === 3 && viewport < 940)
  const actual = compact ? (viewport < 940 && count === 4 ? 'grid' : 'right') : requested
  const boundaries: (Omit<Divider, 'area'> & { box: Box })[] = []
  const boxes: Partial<Record<SessionPane, Box>> = {}
  const short: SessionPane[] = []
  const wideRows: SessionPane[] = []
  const indices = { x: 0, y: 0 }
  const visit = (node: Split, box: Box): SessionPane[] => {
    if (typeof node === 'number') {
      const pane = ordered[node]!
      boxes[pane] = box
      if (box.height < 420) short.push(pane)
      if (box.height < 280 && box.width >= 820) wideRows.push(pane)
      return [pane]
    }
    const { axis, parts } = node
    const horizontal = axis === 'y'
    const length = horizontal ? box.height : box.width
    const basis = length - gap * (parts.length - 1)
    const units = span(node, axis)
    // Leave travel for the handle even when four rows share a laptop screen.
    const unit = Math.floor((length + gap) / units) - gap
    const minimum = horizontal ? Math.min(210, Math.floor(unit * .75)) : Math.min(290, unit)
    const limits = parts.map(p => (minimum + gap) * span(p, axis) - gap)
    const defaults = defaultSizes(parts, ordered, horizontal, viewport, basis, minimum, units)
    const sizes: number[] = []
    const keys: string[] = []
    let previous = 0
    let initial = 0
    for (let i = 0; i < parts.length - 1; i++) {
      const key = dividerKey(count, actual, axis, indices[axis]++)
      keys.push(key)
      initial += defaults[i]!
      const remaining = limits.slice(i + 1).reduce((sum, n) => sum + n, 0)
      const ratio = layout.sizes[key]
      const edge = clamp(ratio ? ratio * basis : initial, previous + limits[i]!, basis - remaining)
      sizes.push(edge - previous)
      previous = edge
    }
    sizes.push(basis - previous)
    let offset = 0
    return parts.flatMap((part, i) => {
      const value = sizes[i]!
      const child = splitBox(box, axis, offset + gap * i, value)
      const panes = visit(part, child)
      if (i < parts.length - 1) {
        boundaries.push({ box: child, panes, horizontal, key: keys[i]!, value, min: limits[i]!,
          max: value + sizes[i + 1]! - limits[i + 1]!, basis, offset })
      }
      offset += value
      return panes
    })
  }
  if (count) visit(options[actual]!, { x: 0, y: 0, width: Math.max(64, Math.floor(viewport) - 2 * gap), height: Math.max(64, Math.floor(height)) })

  // Flatten all cuts into grid lines. Nested layouts never reparent a mounted
  // editor, PDF canvas or composer. Gutters are explicit tracks, even at T joins.
  const rects = Object.values(boxes)
  const x = tracks(rects.flatMap(r => [r.x, r.x + r.width]))
  const y = tracks(rects.flatMap(r => [r.y, r.y + r.height]))
  const area = (r: Box) => [y.line(r.y), x.line(r.x), y.line(r.y + r.height), x.line(r.x + r.width)].join(' / ')
  const styles: Record<string, string> = { gridTemplateColumns: x.template, gridTemplateRows: y.template }
  for (const pane of ordered) styles['--' + pane + '-area'] = area(boxes[pane]!)
  const dividers = boundaries.map(({ box, ...divider }) => ({ ...divider, area: area(box) }))
  return { compact, requested, actual, ordered, boxes, dividers, styles, short, wideRows }
}
export type SessionGeometry = ReturnType<typeof sessionGeometry>
