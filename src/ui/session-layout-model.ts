// Only geometry is a preference. Documents, tabs and the active IDE stay with
// their session, even when several sessions use the same arrangement.
export const SESSION_LAYOUT_KEY = 'dawn.global.session-layout'
export const panes = ['sidebar', 'chat', 'editor', 'panel'] as const
export const studyPanes = ['sidebar', 'discussion', 'library', 'reader'] as const
export type SessionPane = typeof panes[number] | typeof studyPanes[number]
export type LayoutMode = 'session' | 'study'
export const STUDY_LAYOUT_KEY = 'study.pane-layout'
const storageKey = (mode: LayoutMode) => mode === 'study' ? STUDY_LAYOUT_KEY : SESSION_LAYOUT_KEY
export const arrangements = ['columns', 'right', 'left', 'grid'] as const
export type Arrangement = typeof arrangements[number]
export type SessionLayout = {
  order: readonly SessionPane[]
  arrangement: Arrangement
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
        !expected.every(pane => data.order.includes(pane)) || !arrangements.includes(data.arrangement)) return
    const sizes: Record<string, number> = {}
    for (const [key, ratio] of Object.entries(data.sizes ?? {})) {
      if (/^[1-2]{1,4}:[xy][0-3]$/.test(key) && typeof ratio === 'number' && ratio > 0 && ratio < 1) sizes[key] = ratio
    }
    return { order: data.order, arrangement: data.arrangement, sizes }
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

export function groupPanes(visible: readonly SessionPane[], arrangement: Arrangement): SessionPane[][] {
  if (visible.length < 2 || arrangement === 'columns') return visible.map(p => [p])
  if (arrangement === 'grid' && visible.length === 4) return [visible.slice(0, 2), visible.slice(2)]
  if (arrangement === 'left') return [visible.slice(0, 2), ...visible.slice(2).map(p => [p])]
  return [...visible.slice(0, -2).map(p => [p]), visible.slice(-2)]
}

export type Divider = {
  column: number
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

export function sessionGeometry(layout: SessionLayout, visible: readonly SessionPane[], viewport: number, height: number) {
  const ordered = layout.order.filter(p => visible.includes(p))
  const requested = groupPanes(ordered, layout.arrangement)
  // Keep the requested order when the screen gets smaller. Do not save this
  // temporary fallback, or a resize would destroy the user's wide layout.
  const compact = (requested.length === 4 && viewport < 1320) || (requested.length === 3 && viewport < 940)
  const columns = compact ? groupPanes(ordered, viewport < 940 ? 'grid' : 'right') : requested
  const count = columns.length
  const shape = columns.map(c => c.length).join('')
  const width = Math.max(count, Math.floor(viewport) - gap * (count + 1))
  const rowHeight = Math.max(2, Math.floor(height) - gap)
  const dividers: Divider[] = []
  const widths: number[] = []
  const heights: number[] = []
  const short: SessionPane[] = []
  // Store boundaries as fractions of the usable width. Dragging a boundary
  // only changes its two neighbours, including after hitting a minimum size.
  const sidebar = columns.findIndex(c => c.length === 1 && c[0] === 'sidebar')
  const sideWidth = clamp(viewport * .2, 290, 380)
  const ordinary = sidebar < 0 ? width / count : (width - sideWidth) / (count - 1)
  const minimum = Math.min(290, Math.floor(width / count))
  let previous = 0
  for (let i = 0; i < count - 1; i++) {
    const key = shape + ':x' + i
    const initial = (i + 1) * ordinary + (sidebar >= 0 && sidebar <= i ? sideWidth - ordinary : 0)
    const ratio = layout.sizes[key]
    const edge = clamp(ratio ? ratio * width : initial, previous + minimum, width - (count - i - 1) * minimum)
    widths.push(edge - previous)
    previous = edge
  }
  widths.push(width - previous)
  let offset = 0
  columns.forEach((column, i) => {
    const value = widths[i]!
    if (i < count - 1) {
      dividers.push({ column: i, horizontal: false, value, key: shape + ':x' + i,
        min: minimum, max: value + widths[i + 1]! - minimum, basis: width, offset })
    }
    offset += value
    if (column.length !== 2) return
    const key = shape + ':y' + i
    const min = Math.min(210, Math.floor(rowHeight * .4))
    const max = rowHeight - min
    const top = clamp(rowHeight * (layout.sizes[key] ?? (column[1] === 'panel' || column[1] === 'reader' ? .43 : .5)), min, max)
    heights[i] = top
    dividers.push({ column: i, horizontal: true, key, value: top, min, max, basis: rowHeight, offset: 0 })
  })
  const styles: Record<string, string> = { gridTemplateColumns: widths.map(w => w + 'px').join(' ') }
  const paneWidth: Partial<Record<SessionPane, number>> = {}
  columns.forEach((column, i) => {
    column.forEach((pane, row) => {
      paneWidth[pane] = widths[i]!
      const paneHeight = column.length === 1 ? height : row ? rowHeight - heights[i]! : heights[i]!
      if (paneHeight < 420) short.push(pane)
      styles['--' + pane + '-column'] = String(i + 1)
      styles['--' + pane + '-height'] = column.length === 1 ? '100%' :
        row ? 'calc(100% - ' + (heights[i]! + gap) + 'px)' : heights[i] + 'px'
      styles['--' + pane + '-align'] = row ? 'end' : 'start'
    })
  })
  return { compact, columns, dividers, styles, paneWidth, short }
}
export type SessionGeometry = ReturnType<typeof sessionGeometry>
