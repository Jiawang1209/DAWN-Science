import type { Terminal } from '@xterm/xterm'
import { afterEach, expect, it, vi } from 'vitest'
import { installTerminalTextSelection } from '../../src/ui/terminal-text-selection.js'

const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup() })

function fixture() {
  const root = document.createElement('div'), screen = document.createElement('div'), canvas = document.createElement('canvas')
  screen.className = 'xterm-screen'; screen.append(canvas); root.append(screen); document.body.append(root)
  screen.getBoundingClientRect = () => ({ left: 20, top: 30, right: 220, bottom: 130, width: 200, height: 100 } as DOMRect)
  const buffer = { type: 'alternate', viewportY: 7, getLine: vi.fn(() => ({ getCell: (_column: number) => ({ getWidth: (): number => 1 }) })) }
  const term = { element: root, cols: 20, rows: 5, buffer: { active: buffer }, focus: vi.fn(), clearSelection: vi.fn(), select: vi.fn() }
  const complete = vi.fn(), enabled = { value: true }
  const dispose = installTerminalTextSelection(term as unknown as Terminal, () => enabled.value, complete)
  cleanups.push(() => { dispose(); root.remove() })
  const received: MouseEvent[] = []
  for (const name of ['mousedown', 'mouseup', 'click', 'mousemove']) root.addEventListener(name, event => received.push(event as MouseEvent))
  const mouse = (type: string, x: number, y: number, init: MouseEventInit = {}, target: EventTarget = canvas) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'mouseup' || type === 'click' ? 0 : 1, ...init })
    target.dispatchEvent(event)
    return event
  }
  return { root, screen, canvas, buffer, term, complete, enabled, dispose, received, mouse }
}

it('selects an alternate-buffer drag only on release and keeps mouse tracking from receiving it', () => {
  const f = fixture()
  expect(f.mouse('mousedown', 42, 52).defaultPrevented).toBe(true)
  f.mouse('mousemove', 92, 52)
  expect(f.term.focus).toHaveBeenCalledOnce()
  expect(f.term.select).not.toHaveBeenCalled()
  expect(f.complete).not.toHaveBeenCalled()
  f.mouse('mouseup', 92, 52)
  f.mouse('click', 92, 52)
  expect(f.term.select).toHaveBeenCalledExactlyOnceWith(2, 8, 5)
  expect(f.complete).toHaveBeenCalledOnce()
  expect(f.received).toEqual([])
})

it('orders a backwards multiline drag using absolute buffer rows', () => {
  const f = fixture()
  f.mouse('mousedown', 92, 92)
  f.mouse('mousemove', 42, 52, {}, document)
  f.mouse('mouseup', 42, 52, {}, document)
  expect(f.term.select).toHaveBeenCalledExactlyOnceWith(2, 8, 45)
  expect(f.complete).toHaveBeenCalledOnce()
})

it('replays a single click with the original target and coordinates for TUI folding and links', () => {
  const f = fixture()
  f.mouse('mousedown', 42, 52, { detail: 1 })
  f.mouse('mousemove', 44, 53)
  f.mouse('mouseup', 44, 53, { detail: 1 })
  // Browsers still generate a click after a prevented mousedown.
  f.mouse('click', 44, 53, { detail: 1 })
  expect(f.received.map(event => event.type)).toEqual(['mousedown', 'mouseup', 'click'])
  expect(f.received.every(event => event.target === f.canvas)).toBe(true)
  expect(f.received.map(event => [event.clientX, event.clientY, event.buttons, event.detail])).toEqual([[42, 52, 1, 1], [44, 53, 0, 1], [44, 53, 0, 1]])
  expect(f.term.select).not.toHaveBeenCalled()
  expect(f.complete).not.toHaveBeenCalled()
})

it.each([{ shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { button: 2 }, { button: 1 }])('leaves modified and non-left gestures native: %j', init => {
  const f = fixture()
  expect(f.mouse('mousedown', 42, 52, init).defaultPrevented).toBe(false)
  f.mouse('mousemove', 92, 52, init)
  f.mouse('mouseup', 92, 52, init)
  expect(f.received.map(event => event.type)).toEqual(['mousedown', 'mousemove', 'mouseup'])
  expect(f.term.focus).not.toHaveBeenCalled()
  expect(f.term.select).not.toHaveBeenCalled()
})

it.each(['normal', 'disabled'])('preserves native selection when %s', mode => {
  const f = fixture()
  if (mode === 'normal') f.buffer.type = 'normal'
  else f.enabled.value = false
  expect(f.mouse('mousedown', 42, 52).defaultPrevented).toBe(false)
  f.mouse('mouseup', 92, 52)
  expect(f.received.map(event => event.type)).toEqual(['mousedown', 'mouseup'])
  expect(f.term.select).not.toHaveBeenCalled()
})

it('includes both cells of wide characters at selection boundaries', () => {
  const f = fixture()
  f.buffer.getLine.mockImplementation(() => ({ getCell: column => ({ getWidth: () => column === 3 || column === 7 ? 0 : 1 }) }))
  f.mouse('mousedown', 52, 52)
  f.mouse('mouseup', 92, 52)
  expect(f.term.select).toHaveBeenCalledExactlyOnceWith(2, 8, 6)
})

it('clamps a release beyond the screen to the final buffer cell boundary', () => {
  const f = fixture()
  f.mouse('mousedown', 42, 52)
  f.mouse('mouseup', 500, 500, {}, document)
  expect(f.term.select).toHaveBeenCalledExactlyOnceWith(2, 8, 78)
})

it('remembers a drag that returns near its starting point instead of replaying a fold click', () => {
  const f = fixture()
  f.mouse('mousedown', 42, 52)
  f.mouse('mousemove', 92, 52)
  f.mouse('mouseup', 43, 52)
  f.mouse('click', 43, 52)
  expect(f.received).toEqual([])
  expect(f.term.select).not.toHaveBeenCalled()
})

it.each(['disabled', 'normal'])('cancels a pending gesture when it becomes %s', mode => {
  const f = fixture()
  f.mouse('mousedown', 42, 52)
  if (mode === 'disabled') f.enabled.value = false
  else f.buffer.type = 'normal'
  f.mouse('mouseup', 92, 52, {}, document)
  expect(f.term.select).not.toHaveBeenCalled()
  expect(f.complete).not.toHaveBeenCalled()
  expect(f.received).toEqual([])
})

it('disposal cancels pending drag and click replay and removes global listeners', () => {
  const f = fixture(), documentUp = vi.fn(), documentMove = vi.fn()
  document.addEventListener('mouseup', documentUp)
  document.addEventListener('mousemove', documentMove)
  cleanups.push(() => { document.removeEventListener('mouseup', documentUp); document.removeEventListener('mousemove', documentMove) })
  f.mouse('mousedown', 42, 52)
  f.dispose()
  f.mouse('mousemove', 92, 52, {}, document)
  f.mouse('mouseup', 92, 52, {}, document)
  expect(documentMove).toHaveBeenCalledOnce()
  expect(documentUp).toHaveBeenCalledOnce()
  expect(f.term.select).not.toHaveBeenCalled()
  expect(f.complete).not.toHaveBeenCalled()
  expect(f.received).toEqual([])
  expect(f.mouse('mousedown', 42, 52).defaultPrevented).toBe(false)
})


it('does not install global handlers if focusing synchronously unmounts the terminal', () => {
  const f = fixture(), documentUp = vi.fn()
  const add = vi.spyOn(document, 'addEventListener')
  cleanups.push(() => add.mockRestore())
  f.term.focus.mockImplementation(f.dispose)
  document.addEventListener('mouseup', documentUp)
  cleanups.push(() => document.removeEventListener('mouseup', documentUp))
  add.mockClear()
  f.mouse('mousedown', 42, 52)
  expect(add).not.toHaveBeenCalled()
  f.mouse('mouseup', 92, 52, {}, document)
  expect(documentUp).toHaveBeenCalledOnce()
  expect(f.term.select).not.toHaveBeenCalled()
  expect(f.complete).not.toHaveBeenCalled()
})
