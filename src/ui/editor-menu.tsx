import { useEffect, useRef, type ReactNode } from "react"
import { 下拉图标 } from "./icons.js"
import { t } from "./i18n/index.js"

export function EditorMenu({ label, children, variant="tools", trigger }: {
  label:string
  children:ReactNode
  variant?:"tools"|"run"|"scripts"|"selection"
  trigger?:ReactNode
}) {
  const root = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const dismiss = (e: Event) => {
      if (root.current?.open && !root.current.contains(e.target as Node)) root.current.open = false
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss, true)
    }
  }, [])
  return <details ref={root} className={"editor-menu editor-menu-"+variant} onKeyDown={e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.target as HTMLElement).matches('input,textarea,select')) return
    if (['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
      const menu = e.currentTarget
      if (!menu.open && !e.key.startsWith('Arrow')) return
      e.preventDefault()
      e.stopPropagation()
      menu.open = true
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('.editor-options button:not(:disabled)'))
        .filter(button => button.getClientRects().length)
      const current = items.indexOf(e.target as HTMLButtonElement)
      const last = items.length - 1
      const index = e.key === 'Home' ? 0 : e.key === 'End' ? last :
        e.key === 'ArrowUp' ? (current <= 0 ? last : current - 1) : (current >= last ? 0 : current + 1)
      items[index]?.focus()
      return
    }
    if (e.key === 'Escape' && root.current?.open) {
      e.stopPropagation()
      root.current.open = false
      root.current.querySelector('summary')?.focus()
    }
  }}>
    <summary role="button" aria-label={label} data-tooltip={label}>{variant==="tools" ? t("工具") : trigger}<下拉图标 /></summary>
    <div className={variant==="tools" ? "editor-options editor-tools" : "editor-options"} onClick={e => {
      if ((e.target as Element).closest('button') && root.current) root.current.open = false
    }}>{children}</div>
  </details>
}
