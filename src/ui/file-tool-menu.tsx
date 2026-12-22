import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Button } from "./primitives.js"

/** Portal so the dock's scrolling toolbar doesn't clip its menus. */
export function FileToolMenu({
  label,
  menuLabel,
  icon,
  children,
}: {
  label: string
  menuLabel: string
  icon: ReactNode
  children: (close: () => void) => ReactNode
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const close = () => {
    setOpen(false)
    anchor.current?.focus()
  }
  useLayoutEffect(() => {
    const panel = menu.current
    const button = anchor.current
    if (!open || !panel || !button) return
    const place = () => {
      const rect = button.getBoundingClientRect()
      const right = Math.min(window.innerWidth - rect.right, window.innerWidth - panel.offsetWidth - 8)
      panel.style.right = Math.max(8, right) + "px"
      panel.style.top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - panel.offsetHeight - 8)) + "px"
    }
    place()
    const focusAvailable = () => {
      if (panel.contains(document.activeElement)) return
      const first =
        panel.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ??
        panel.querySelector<HTMLElement>('[role^="menuitem"]')
      first?.focus({ preventScroll: true })
    }
    focusAvailable()
    const changes = new MutationObserver(() => {
      place()
      focusAvailable()
    })
    changes.observe(panel, { childList: true, subtree: true })
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place)
    observer?.observe(panel)
    window.addEventListener("resize", place)
    return () => {
      changes.disconnect()
      observer?.disconnect()
      window.removeEventListener("resize", place)
    }
  }, [open])
  return (
    <>
      <Button
        ref={anchor}
        variant="ghost"
        size="icon"
        aria-label={label}
        data-tooltip={open ? undefined : label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(!open)}
      >
        {icon}
      </Button>
      {open &&
        createPortal(
          <>
            <div
              className="menu-scrim"
              onClick={close}
              onContextMenu={(e) => {
                e.preventDefault()
                close()
              }}
            />
            <div
              ref={menu}
              className="menu file-tool-menu"
              role="menu"
              aria-label={menuLabel}
              onKeyDown={(event) => {
                if (event.key === "Tab") return close()
                if (!["Escape", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
                event.preventDefault()
                event.stopPropagation()
                if (event.key === "Escape") return close()
                const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
                const index = items.indexOf(document.activeElement as HTMLElement)
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
                items[next]?.focus()
              }}
            >
              {children(close)}
            </div>
          </>,
          document.body,
        )}
    </>
  )
}
