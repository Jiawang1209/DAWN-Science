import { beforeEach, expect, it } from 'vitest'
import {
  chooseArrangement, defaultLayout, panes, readSessionLayout, resizePane, saveSessionLayout,
  SESSION_LAYOUT_KEY, STUDY_LAYOUT_KEY, studyLayout, studyPanes, sessionGeometry, swapPanes, type SessionPane,
} from '../../src/ui/session-layout-model.js'
import { arrangements, diagram, type Arrangement, type Box } from '../../src/ui/pane-arrangements.js'

beforeEach(() => { localStorage.clear() })

it('keeps each pane exactly once when swapping, hiding and restoring it', () => {
  const layout = swapPanes(swapPanes(defaultLayout, 'sidebar', 'panel'), 'editor', 'chat')
  expect(layout.order).toEqual(['panel', 'editor', 'chat', 'sidebar'])
  expect(sessionGeometry(layout, ['editor', 'chat'], 1280, 720).ordered).toEqual(['editor', 'chat'])
  expect(sessionGeometry(layout, panes, 1680, 720).ordered).toEqual(layout.order)
  expect(defaultLayout.order).toEqual(panes)
})

it('keeps the original side splits, grid order and saved divider keys', () => {
  const geom = (arrangement: Arrangement) => sessionGeometry({ ...defaultLayout, arrangement }, panes, 1440, 744)
  const right = geom('right')
  expect(right.boxes.editor!.x).toEqual(right.boxes.panel!.x)
  expect(right.boxes.chat!.height).toBe(744)
  expect(right.dividers.map(d => d.key)).toEqual(['112:x0', '112:x1', '112:y2'])
  const left = geom('left')
  expect(left.boxes.sidebar!.x).toEqual(left.boxes.chat!.x)
  expect(left.boxes.panel!.height).toBe(744)
  const grid = geom('grid')
  expect(grid.boxes.chat!.x).toEqual(0)
  expect(grid.boxes.chat!.y).toBeGreaterThan(0)
  expect(grid.boxes.panel!.x).toEqual(grid.boxes.editor!.x)
  expect(grid.dividers.map(d => d.key).sort()).toEqual(['22:x0', '22:y0', '22:y1'])
})

function checkBounds(boxes: Box[], width: number, height: number, gap: number) {
  for (const [i, a] of boxes.entries()) {
    expect(a.x >= 0 && a.y >= 0 && a.width > 0 && a.height > 0).toBe(true)
    expect(a.x + a.width <= width && a.y + a.height <= height).toBe(true)
    for (const b of boxes.slice(i + 1)) {
      expect(a.x + a.width + gap <= b.x || b.x + b.width + gap <= a.x ||
        a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y).toBe(true)
    }
  }
  // Expand each pane through its trailing gutters to check full coverage.
  const area = boxes.reduce((sum, b) => sum + (b.width + gap) * (b.height + gap), 0)
  expect(area).toBe((width + gap) * (height + gap))
}

it('offers distinct icons and complete previews for each pane count', () => {
  for (const [count, expected] of [[1, 1], [2, 2], [3, 6], [4, 21]] as const) {
    const shapes = arrangements(count).map(mode => {
      const tiles = diagram(count, mode)
      expect(tiles).toHaveLength(count)
      checkBounds(tiles, 12, 12, 0)
      return tiles.map(box => JSON.stringify(box)).sort().join()
    })
    expect(new Set(shapes).size).toBe(expected)
    expect(shapes).toHaveLength(expected)
  }
})

it('fits each window with one resize control per boundary, including nested cuts', () => {
  for (let mask = 0; mask < 8; mask++) {
    const visible: SessionPane[] = ['chat']
    if (mask & 1) visible.push('sidebar')
    if (mask & 2) visible.push('editor')
    if (mask & 4) visible.push('panel')
    for (const mode of arrangements(visible.length)) {
      const layout = chooseArrangement(defaultLayout, visible.length, mode)
      for (const viewport of [900, 940, 1280, 1320, 1440, 1920, 3840]) {
        const g = sessionGeometry(layout, visible, viewport, 480)
        expect(Object.keys(g.boxes).sort()).toEqual([...visible].sort())
        expect(g.dividers).toHaveLength(visible.length - 1)
        expect(new Set(g.dividers.map(d => d.key)).size).toBe(g.dividers.length)
        checkBounds(Object.values(g.boxes), viewport - 16, 480, 8)
        for (const d of g.dividers) {
          expect(d.min).toBeLessThanOrEqual(d.value)
          expect(d.max).toBeGreaterThanOrEqual(d.value)
          expect(d.area).not.toMatch(/\b0\b/)
        }
      }
    }
  }
})

it('keeps every nested gutter within its parent and persists both drag limits', () => {
  for (const count of [2, 3, 4]) {
    const visible = studyPanes.slice(0, count)
    for (const mode of arrangements(count)) {
      const layout = chooseArrangement(studyLayout, count, mode)
      const g = sessionGeometry(layout, visible, 1680, 1100)
      expect(g.actual).toBe(mode)
      for (const d of g.dividers) {
        for (const value of [d.min, d.max]) {
          const moved = resizePane(layout, d, value)
          saveSessionLayout(moved, 'study')
          const again = sessionGeometry(readSessionLayout('study')!, visible, 1680, 1100)
          expect(again.dividers.find(other => other.key === d.key)!.value).toBe(value)
          checkBounds(Object.values(again.boxes), 1664, 1100, 8)
        }
      }
    }
  }
})

it('remembers two, three and four pane preferences independently and ignores invalid choices', () => {
  const session = chooseArrangement(chooseArrangement(chooseArrangement(defaultLayout, 4, 'leftTop'), 3, 'bottom'), 2, 'right')
  saveSessionLayout(session)
  const layout = readSessionLayout()!
  expect(sessionGeometry(layout, panes, 1600, 900).actual).toBe('leftTop')
  expect(sessionGeometry(layout, panes.slice(1), 1600, 900).actual).toBe('bottom')
  expect(sessionGeometry(layout, panes.slice(1, 3), 1600, 900).actual).toBe('right')
  localStorage.setItem(SESSION_LAYOUT_KEY, JSON.stringify({ ...session, choices: { 4: 'grid', 3: 'grid', 2: 'bogus' } }))
  expect(readSessionLayout()!.choices).toEqual({ 4: 'grid' })
})

it('does not overwrite wide proportions when falling back, and resets only the selected divider', () => {
  const original = sessionGeometry(defaultLayout, panes, 1640, 808)
  const wider = resizePane(defaultLayout, original.dividers[1]!, original.boxes.chat!.width + 40)
  const changed = sessionGeometry(wider, panes, 1640, 808)
  expect(changed.boxes.chat!.width).toBe(original.boxes.chat!.width + 40)
  expect(changed.boxes.editor!.width).toBe(original.boxes.editor!.width - 40)
  expect(changed.boxes.panel!.width).toBe(original.boxes.panel!.width)
  expect(changed.boxes.sidebar!.width).toBe(original.boxes.sidebar!.width)
  const narrow = sessionGeometry(wider, panes, 900, 608)
  expect(narrow.compact).toBe(true)
  const [first, second] = narrow.dividers.filter(d => d.horizontal)
  const shorter = resizePane(wider, first!, -100)
  const after = sessionGeometry(shorter, panes, 900, 608)
  expect(after.dividers.find(d => d.key === first!.key)?.value).toBe(first!.min)
  expect(after.dividers.find(d => d.key === second!.key)?.value).toEqual(second!.value)
  expect(after.boxes.panel).toEqual(narrow.boxes.panel)
  expect(sessionGeometry(shorter, panes, 1640, 808).boxes).toEqual(changed.boxes)
  expect(resizePane(shorter, first!)).toEqual(wider)
})

it('restores only validated layout preferences and leaves original workbench proportions alone', () => {
  localStorage.setItem('dawn.global.workbench-proportions', '{"editor":0.6}')
  const saved = { ...swapPanes(defaultLayout, 'editor', 'chat'), sizes: { '22:y0': .42 } }
  saveSessionLayout(saved)
  expect(readSessionLayout()).toEqual(saved)
  localStorage.setItem(SESSION_LAYOUT_KEY, JSON.stringify({ ...saved, sizes: { '1:y0': -1, '22:y0': .42, extra: .1 } }))
  expect(readSessionLayout()).toEqual(saved)
  localStorage.setItem(SESSION_LAYOUT_KEY, JSON.stringify({ ...saved, order: ['chat', 'editor', 'chat', 'panel'] }))
  expect(readSessionLayout()).toBeUndefined()
  saveSessionLayout(undefined)
  expect(localStorage.getItem(SESSION_LAYOUT_KEY)).toBeNull()
  expect(localStorage.getItem('dawn.global.workbench-proportions')).toBe('{"editor":0.6}')
})

it('keeps literature arrangements separate from sessions and rejects mixed pane identities', () => {
  const saved = swapPanes(studyLayout, 'library', 'sidebar')
  const layout = { ...saved, arrangement: 'grid' as const }
  saveSessionLayout(defaultLayout)
  saveSessionLayout(layout, 'study')
  expect(readSessionLayout()).toEqual(defaultLayout)
  expect(readSessionLayout('study')).toEqual(layout)
  expect(sessionGeometry(layout, studyPanes, 1420, 800).ordered).toEqual(['library', 'discussion', 'sidebar', 'reader'])
  expect(sessionGeometry(layout, ['library', 'reader'], 1200, 800).actual).toBe('right')
  expect(sessionGeometry(layout, ['reader'], 900, 500).ordered).toEqual(['reader'])
  localStorage.setItem(STUDY_LAYOUT_KEY, JSON.stringify(defaultLayout))
  expect(readSessionLayout('study')).toBeUndefined()
  saveSessionLayout(undefined, 'study')
  expect(readSessionLayout()).toEqual(defaultLayout)
})
