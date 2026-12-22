import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { createPortal } from "react-dom"
import { 下载图标, 关闭图标, 复制图标 } from "./icons.js"
import { t, tf } from "./i18n/index.js"

type DragOptions = {
  row: HTMLElement
  container: HTMLElement
  name: string
  exportCopy?: (() => Promise<unknown>) | undefined
  download?: (() => void) | undefined
  // Only the file tree can supply internal destinations.
  inside?: (e: PointerEvent, target: Element | null, cancelTop?: number) => string | undefined
  drop?: (e: PointerEvent, target: Element | null) => void
  cleanup?: () => void
}

export function FileExportHint({ name, remote }: { name: string; remote: boolean }) {
  return (
    <div className="file-drop-hint file-export-hint" role="status">
      {remote ? <下载图标 /> : <复制图标 />}
      <div>
        <strong>{remote ? t("松开后确认下载到本机") : t("拖出窗口复制，保留原件")}</strong>
        <span>{name}</span>
      </div>
    </div>
  )
}

// Track a pointer until it reaches the window edge. The OS only receives a
// staged local copy. Remote files require an explicit confirmation on release.
export function useFileDrag(ghostClass = "dock-drag-ghost") {
  const stop = useRef<() => void>(() => {})
  const cancel = useCallback(() => stop.current(), [])
  useEffect(() => cancel, [cancel])
  const cancelZone = useRef<HTMLDivElement>(null)
  // Native drags and pointer moves can both start over the bottom row before
  // the strip appears. Test its bounds as well as the event target.
  const updateCancelZone = (point?: { clientX: number; clientY: number; target: EventTarget | null }) => {
    const zone = cancelZone.current
    if (!zone) return
    zone.hidden = !point
    if (!point) {
      zone.removeAttribute("data-active")
      return
    }
    const { clientX, clientY, target } = point
    const { left, right, top, bottom } = zone.getBoundingClientRect()
    const active = (target instanceof Node && zone.contains(target)) ||
      (clientX >= left && clientX < right && clientY >= top && clientY < bottom)
    zone.toggleAttribute("data-active", active)
    return { active, top }
  }
  const ghost = useRef<HTMLDivElement>(null)
  const [outgoing, setOutgoing] = useState<string>()
  const start = (event: ReactPointerEvent, options: DragOptions) => {
    if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return
    const { row, container, name, exportCopy, download, inside, drop, cleanup } = options
    const { pointerId, clientX: x, clientY: y } = event
    let dragging = false
    let preparing = false
    // Escape can precede the physical release by seconds. Suppress the click
    // from that release, but never swallow a new press or keyboard activation.
    const clearClickGuard = () => {
      window.removeEventListener("pointerdown", clearClickGuard, true)
      window.removeEventListener("click", suppress, true)
    }
    const suppress = (e: MouseEvent) => {
      clearClickGuard()
      if (!e.detail) return
      e.preventDefault()
      e.stopPropagation()
    }
    const finish = () => {
      if (preparing) window.dawn?.cancelDragExport?.()
      window.removeEventListener("pointermove", move, true)
      window.removeEventListener("pointerup", up, true)
      window.removeEventListener("pointercancel", finish, true)
      window.removeEventListener("blur", finish)
      window.removeEventListener("keydown", escape, true)
      if (row.hasPointerCapture(pointerId)) row.releasePointerCapture(pointerId)
      if (dragging) {
        window.addEventListener("click", suppress, { capture: true, once: true })
        window.addEventListener("pointerdown", clearClickGuard, { capture: true, once: true })
      }
      cleanup?.()
      if (ghost.current) ghost.current.hidden = true
      updateCancelZone()
      setOutgoing(undefined)
      stop.current = () => {}
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        finish()
      }
    }
    const outside = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect()
      return e.clientX < rect.left || e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId || preparing) return
      if (!dragging && Math.hypot(e.clientX - x, e.clientY - y) < 5) return
      dragging = true
      if (exportCopy && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth - 1 || e.clientY >= innerHeight - 1)) {
        // Keep listening for cancellation until the OS takes over. A large
        // file or slow icon lookup can take longer than the pointer gesture.
        preparing = true
        if (ghost.current) ghost.current.hidden = true
        updateCancelZone()
        cleanup?.()
        setOutgoing(name)
        void exportCopy().finally(() => {
          if (stop.current !== finish) return
          preparing = false
          finish()
        })
        return
      }
      const leaving = !!(exportCopy || download) && outside(e)
      const exporting = leaving || (!inside && !!exportCopy)
      setOutgoing(exporting ? name : undefined)
      const zone = updateCancelZone(leaving && inside ? undefined : e)
      const el = leaving || zone?.active ? null : document.elementFromPoint(e.clientX, e.clientY)
      const label = inside?.(e, el, zone?.top)
      if (ghost.current) {
        ghost.current.hidden = !!zone?.active
        ghost.current.textContent = label ?? (exporting
          ? download ? tf("下载 {0}", name) : tf("复制 {0}", name)
          : t("松开取消"))
        ghost.current.style.left = Math.min(e.clientX + 14, innerWidth - 230) + "px"
        ghost.current.style.top = Math.min(e.clientY + 14, innerHeight - 42) + "px"
      }
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      if (!dragging || preparing) return finish()
      const target = document.elementFromPoint(e.clientX, e.clientY)
      const cancelled = cancelZone.current?.contains(target)
      const downloading = outside(e)
      finish()
      if (cancelled) return
      if (downloading) download?.()
      else drop?.(e, target)
    }
    cancel()
    stop.current = finish
    row.setPointerCapture(pointerId)
    window.addEventListener("pointermove", move, true)
    window.addEventListener("pointerup", up, true)
    window.addEventListener("pointercancel", finish, true)
    window.addEventListener("blur", finish)
    window.addEventListener("keydown", escape, true)
  }
  return {
    start, cancel, updateCancelZone, outgoing, setOutgoing,
    overlays: <>
      <div ref={cancelZone} hidden className="dock-drag-cancel">
        <span><关闭图标 />{t("拖动到这里取消")}<kbd>Esc</kbd></span>
      </div>
      {createPortal(<div ref={ghost} hidden className={ghostClass} />, document.body)}
    </>,
  }
}
