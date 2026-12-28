import { beforeEach, expect, it } from 'vitest'
import {
  arrangements, defaultLayout, groupPanes, panes, readSessionLayout, resizePane, saveSessionLayout,
  SESSION_LAYOUT_KEY, STUDY_LAYOUT_KEY, studyLayout, studyPanes, sessionGeometry, swapPanes, type SessionPane,
} from '../../src/ui/session-layout-model.js'

beforeEach(() => { localStorage.clear() })

it('keeps each pane exactly once when swapping, hiding and restoring it', () => {
  const layout = swapPanes(swapPanes(defaultLayout, 'sidebar', 'panel'), 'editor', 'chat')
  expect(layout.order).toEqual(['panel', 'editor', 'chat', 'sidebar'])
  expect(sessionGeometry(layout, ['editor', 'chat'], 1280, 720).columns).toEqual([['editor'], ['chat']])
  expect(sessionGeometry(layout, panes, 1680, 720).columns.flat()).toEqual(layout.order)
  expect(defaultLayout.order).toEqual(panes)
})

it('supports a whole column, either side split and two independent stacks', () => {
  expect(groupPanes(panes, 'right')).toEqual([['sidebar'], ['chat'], ['editor', 'panel']])
  expect(groupPanes(panes, 'left')).toEqual([['sidebar', 'chat'], ['editor'], ['panel']])
  expect(groupPanes(panes, 'grid')).toEqual([['sidebar', 'chat'], ['editor', 'panel']])
  expect(groupPanes(['editor', 'chat'], 'right')).toEqual([['editor', 'chat']])
  expect(groupPanes(['chat'], 'grid')).toEqual([['chat']])
})

it('fits the window and supplies one divider per boundary for all visible pane combinations', () => {
  for (const arrangement of arrangements) {
    for (let mask = 0; mask < 8; mask++) {
      const visible: SessionPane[] = ['chat']
      if (mask & 1) visible.push('sidebar')
      if (mask & 2) visible.push('editor')
      if (mask & 4) visible.push('panel')
      for (const viewport of [900, 940, 1280, 1320, 1440, 1920, 3840]) {
        const { columns, dividers, paneWidth } = sessionGeometry({ ...defaultLayout, arrangement }, visible, viewport, 480)
        expect(columns.flat().sort()).toEqual([...visible].sort())
        expect(dividers.length).toBe(visible.length - 1)
        expect(columns.reduce((sum, group) => sum + paneWidth[group[0]!]! + 8, 8)).toBe(viewport)
        for (const d of dividers) {
          expect(d.min).toBeLessThanOrEqual(d.value)
          expect(d.max).toBeGreaterThanOrEqual(d.value)
        }
      }
    }
  }
})

it('does not overwrite wide proportions when falling back, and resets only the selected divider', () => {
  const original = sessionGeometry(defaultLayout, panes, 1640, 808)
  const wider = resizePane(defaultLayout, original.dividers[1]!, original.paneWidth.chat! + 40)
  const changed = sessionGeometry(wider, panes, 1640, 808)
  expect(changed.paneWidth.chat).toBe(original.paneWidth.chat! + 40)
  expect(changed.paneWidth.editor).toBe(original.paneWidth.editor! - 40)
  expect(changed.paneWidth.panel).toBe(original.paneWidth.panel)
  expect(changed.paneWidth.sidebar).toBe(original.paneWidth.sidebar)
  const narrow = sessionGeometry(wider, panes, 900, 608)
  expect(narrow.compact).toBe(true)
  const [first, second] = narrow.dividers.filter(d => d.horizontal)
  const shorter = resizePane(wider, first!, -100)
  const after = sessionGeometry(shorter, panes, 900, 608)
  expect(after.dividers.find(d => d.key === first!.key)?.value).toBe(first!.min)
  expect(after.dividers.find(d => d.key === second!.key)).toEqual(second)
  expect(sessionGeometry(shorter, panes, 1640, 808).paneWidth).toEqual(changed.paneWidth)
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
  expect(sessionGeometry(layout, studyPanes, 1420, 800).columns).toEqual([['library', 'discussion'], ['sidebar', 'reader']])
  expect(sessionGeometry(layout, ['library', 'reader'], 1200, 800).columns).toEqual([['library', 'reader']])
  expect(sessionGeometry(layout, ['reader'], 900, 500).columns).toEqual([['reader']])
  localStorage.setItem(STUDY_LAYOUT_KEY, JSON.stringify(defaultLayout))
  expect(readSessionLayout('study')).toBeUndefined()
  saveSessionLayout(undefined, 'study')
  expect(readSessionLayout()).toEqual(defaultLayout)
})
