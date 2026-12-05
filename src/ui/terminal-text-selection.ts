import type { Terminal } from '@xterm/xterm'

type Cell = { column: number; row: number }

/** Reserve plain alternate-buffer drags for text, replaying clicks to xterm's mouse protocol. */
export function installTerminalTextSelection(term: Terminal, enabled: () => boolean, onComplete: () => void): () => void {
  const screen = term.element?.querySelector<HTMLElement>('.xterm-screen')
  if (!screen) return () => {}
  const document = screen.ownerDocument
  let disposed = false, forwarding = false, suppressClick = false
  let gesture: { down: MouseEvent; target: EventTarget; start: Cell; buffer: Terminal['buffer']['active']; cols: number; dragged: boolean } | undefined

  const consume = (event: MouseEvent) => { event.preventDefault(); event.stopImmediatePropagation() }
  const cellAt = (event: MouseEvent): Cell | undefined => {
    const rect = screen.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0 || term.cols <= 0 || term.rows <= 0) return
    return {
      column: Math.max(0, Math.min(term.cols, Math.floor((event.clientX - rect.left) * term.cols / rect.width))),
      row: term.buffer.active.viewportY + Math.max(0, Math.min(term.rows - 1, Math.floor((event.clientY - rect.top) * term.rows / rect.height))),
    }
  }
  const stopTracking = () => {
    document.removeEventListener('mousemove', move, true)
    document.removeEventListener('mouseup', up, true)
    gesture = undefined
  }
  const valid = () => !disposed && enabled() && term.buffer.active.type === 'alternate' && term.buffer.active === gesture?.buffer && term.cols === gesture.cols
  const markDrag = (event: MouseEvent) => {
    if (gesture && Math.hypot(event.clientX - gesture.down.clientX, event.clientY - gesture.down.clientY) > 4) gesture.dragged = true
  }
  const replay = (target: EventTarget, type: string, original: MouseEvent) => {
    if (disposed) return
    const MouseEventClass = document.defaultView?.MouseEvent ?? MouseEvent
    target.dispatchEvent(new MouseEventClass(type, {
      bubbles: true, cancelable: true, composed: true, view: original.view, detail: original.detail,
      clientX: original.clientX, clientY: original.clientY, screenX: original.screenX, screenY: original.screenY,
      button: original.button, buttons: original.buttons, relatedTarget: original.relatedTarget,
      shiftKey: original.shiftKey, altKey: original.altKey, ctrlKey: original.ctrlKey, metaKey: original.metaKey,
    }))
  }
  function move(event: MouseEvent) {
    if (forwarding || !gesture) return
    consume(event)
    markDrag(event)
  }
  function up(event: MouseEvent) {
    if (forwarding || !gesture || event.button !== 0) return
    consume(event)
    markDrag(event)
    const current = gesture, active = valid(), end = cellAt(event)
    stopTracking()
    suppressClick = true
    if (!active || !end) return
    if (!current.dragged) {
      forwarding = true
      try {
        replay(current.target, 'mousedown', current.down)
        replay(current.target, 'mouseup', event)
        replay(current.target, 'click', event)
      } finally { forwarding = false }
      return
    }
    let start = current.start, finish = end
    if (start.row * term.cols + start.column > finish.row * term.cols + finish.column) [start, finish] = [finish, start]
    // A wide glyph's trailing cell must never become half of a selected character.
    const isTrailing = (cell: Cell) => current.buffer.getLine(cell.row)?.getCell(cell.column)?.getWidth() === 0
    if (start.column > 0 && isTrailing(start)) start = { ...start, column: start.column - 1 }
    if (finish.column < term.cols && isTrailing(finish)) finish = { ...finish, column: finish.column + 1 }
    const length = (finish.row - start.row) * term.cols + finish.column - start.column
    if (length <= 0) return
    // Apply once on release so selection actions cannot open over an in-progress drag.
    term.select(start.column, start.row, length)
    if (!disposed) onComplete()
  }
  function down(event: MouseEvent) {
    if (disposed || forwarding) return
    suppressClick = false
    if (event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || !enabled() || term.buffer.active.type !== 'alternate') return
    const start = cellAt(event)
    if (!start || !event.target) return
    stopTracking()
    gesture = { down: event, target: event.target, start, buffer: term.buffer.active, cols: term.cols, dragged: false }
    consume(event)
    term.focus()
    if (disposed) return
    term.clearSelection()
    if (disposed) return
    document.addEventListener('mousemove', move, true)
    document.addEventListener('mouseup', up, true)
  }
  function click(event: MouseEvent) {
    if (!forwarding && suppressClick) { suppressClick = false; consume(event) }
  }
  screen.addEventListener('mousedown', down, true)
  screen.addEventListener('click', click, true)
  return () => {
    disposed = true
    stopTracking()
    screen.removeEventListener('mousedown', down, true)
    screen.removeEventListener('click', click, true)
  }
}
