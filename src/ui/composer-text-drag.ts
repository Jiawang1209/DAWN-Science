// Chromium on macOS normally requires a pause before dragging a text selection.
// Use its own caret hit testing so wrapped lines, scrolling and emoji match the textarea.
export function enableComposerTextDrag(field: HTMLTextAreaElement) {
  let cancel: (() => void) | undefined

  function caretAt(x: number, y: number) {
    const caret = document.caretPositionFromPoint?.(x, y)
    return caret?.offsetNode === field ? caret : null
  }

  function start(event: PointerEvent) {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.defaultPrevented ||
        event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || field.disabled ||
        field.readOnly || field.dataset.composing || document.activeElement !== field) return
    const { selectionStart: from, selectionEnd: to, value } = field
    if (from === to) return
    const { clientX: x, clientY: y, pointerId } = event
    const hit = caretAt(x, y)
    const rect = hit?.getClientRect()
    // A click on the empty part of a line also resolves to its last offset.
    if (!hit || !rect || y < rect.top || y > rect.bottom || hit.offset < from || hit.offset > to ||
        (hit.offset === from && x < rect.left) ||
        ((hit.offset === to || value[hit.offset] === "\n") && x >= rect.right)) return

    event.preventDefault()
    cancel?.()
    field.setPointerCapture(pointerId)
    const controller = new AbortController()
    const options = { signal: controller.signal }
    const marker = document.createElement("div")
    marker.className = "composer-drop-caret"
    let dragging = false
    let frame = 0

    function finish() {
      controller.abort()
      cancelAnimationFrame(frame)
      marker.remove()
      delete field.dataset.movingText
      if (field.hasPointerCapture(pointerId)) field.releasePointerCapture(pointerId)
      cancel = undefined
    }
    cancel = finish

    function preview(px: number, py: number) {
      const caret = caretAt(px, py)
      const line = caret?.getClientRect()
      marker.hidden = true
      if (!caret || !line) return
      const box = field.getBoundingClientRect()
      const step = py < box.top + 8 ? -5 : py > box.bottom - 8 ? 5 : 0
      if (step && (step < 0 ? field.scrollTop > 0 : field.scrollTop + field.clientHeight < field.scrollHeight)) {
        frame = requestAnimationFrame(() => {
          field.scrollTop += step
          preview(px, py)
        })
      }
      if (caret.offset >= from && caret.offset <= to) return
      marker.style.left = line.left + "px"
      marker.style.top = Math.max(line.top, box.top) + "px"
      marker.style.height = Math.min(line.bottom, box.bottom) - Math.max(line.top, box.top) + "px"
      marker.hidden = false
    }

    field.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return
      if (!(e.buttons & 1)) return finish()
      if (!dragging) {
        if (Math.hypot(e.clientX - x, e.clientY - y) < 4) return
        dragging = true
        field.dataset.movingText = "true"
        document.body.append(marker)
      }
      cancelAnimationFrame(frame)
      preview(e.clientX, e.clientY)
    }, options)

    field.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return
      finish()
      const drop = caretAt(e.clientX, e.clientY)
      if (!drop || field.value !== value || field.disabled || field.readOnly ||
          field.dataset.composing || document.activeElement !== field ||
          field.selectionStart !== from || field.selectionEnd !== to) return
      const at = drop.offset
      if (!dragging) return field.setSelectionRange(at, at)
      if (at >= from && at <= to) return

      // Replace only the affected interval in one native edit, preserving Cmd/Ctrl+Z
      // and sending the normal input event to the draft store and highlight mirror.
      const selected = value.slice(from, to)
      const replacement = at < from ? selected + value.slice(at, from) : value.slice(to, at) + selected
      field.setSelectionRange(Math.min(at, from), Math.max(at, to))
      if (!document.execCommand("insertText", false, replacement)) {
        field.setSelectionRange(from, to)
        return
      }
      const end = at < from ? at + selected.length : at
      field.setSelectionRange(end, end)
    }, options)

    field.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
      }
      finish()
    }, options)
    field.addEventListener("lostpointercapture", finish, options)
    field.addEventListener("pointercancel", finish, options)
    field.addEventListener("blur", finish, options)
    window.addEventListener("blur", finish, options)
  }

  field.addEventListener("pointerdown", start)
  return () => {
    cancel?.()
    field.removeEventListener("pointerdown", start)
  }
}
