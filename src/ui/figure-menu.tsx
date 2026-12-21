import { useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent } from "react"
import { t } from "./i18n/index.js"
import { Button } from "./primitives.js"
import { SessionMenu } from "./session-menu-items.js"

export type FigureMenuProps = Pick<HTMLAttributes<HTMLElement>, "aria-haspopup" | "onContextMenu" | "onKeyDown">

type FigureAction = {
  target: HTMLElement
  left: number
  top: number
  attach: () => void
}

// Capture the chosen figure when the menu opens, even if a newer plot arrives.
export function useFigureMenu() {
  const [action, setAction] = useState<FigureAction>()
  function bind(attach?: () => void): FigureMenuProps {
    if (!attach) return {}
    return {
      "aria-haspopup": "menu",
      onContextMenu(event: MouseEvent<HTMLElement>) {
        event.preventDefault()
        event.stopPropagation()
        setAction({ target: event.currentTarget, left: event.clientX, top: event.clientY, attach })
      },
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return
        event.preventDefault()
        event.stopPropagation()
        const target = event.currentTarget
        const { left, bottom } = target.getBoundingClientRect()
        setAction({ target, left, top: bottom, attach })
      },
    }
  }
  // A modal dialog makes body-level menus inert. Keep this menu in its top layer.
  const menu = action && (
    <SessionMenu label={t("结果操作")} position={action} portalRoot={action.target.closest("dialog") ?? document.body}
      onClose={() => setAction(undefined)} restoreFocus={() => action.target.focus({ preventScroll: true })}>
      <div className="result-menu-items">
        <Button variant="ghost" size="sm" role="menuitem" onClick={() => {
          setAction(undefined)
          action.attach()
        }}>{t("添加到对话")}</Button>
      </div>
    </SessionMenu>
  )
  return { bind, menu }
}
