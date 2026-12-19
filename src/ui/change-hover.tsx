import { createContext, useEffect, useId, useRef, useState, type MouseEvent, type FocusEvent } from "react"
import { createPortal } from "react-dom"
import type { TurnChange } from "../protocol/entities.js"
import { absoluteFilePath } from "./file-navigation.js"
import { Diff, 行数统计 } from "./review.js"
import type { TurnReview } from "./turn-changes.js"
import { t } from "./i18n/index.js"

export const FileTurnContext = createContext<{
  files: Map<string, TurnChange | "new">
  review: TurnReview
} | undefined>(undefined)

export function useTurnDiff(file: TurnChange, review: TurnReview) {
  const [diff, setDiff] = useState<string | null>()
  useEffect(() => {
    let active = true
    review.load(file.toolCallId, file.path).then(value => {
      if (active) setDiff(value ?? null)
    }).catch(() => { if (active) setDiff(null) })
    return () => { active = false }
  }, [file.toolCallId, file.path, review])
  return diff
}

function Preview({ file, review }: { file: TurnChange; review: TurnReview }) {
  const diff = useTurnDiff(file, review)
  const path = review.workspace ? absoluteFilePath(file.path, review.workspace) : file.path
  return <>
    <header><span><bdi dir="ltr">{path}</bdi></span>
      {file.stats.kind === "text" && <行数统计 新增={file.stats.added} 删除={file.stats.removed} />}
    </header>
    {diff ? <Diff 原文={diff} /> : <p>{diff === null ? t("本轮版本不可用，无法查看差异。") : t("正在算差异")}</p>}
  </>
}

// The preview is outside the scrolling transcript and the clipped file tree.
// Delay the read until the pointer settles, and keep the popup reachable for scrolling.
export function useChangeHover(file?: TurnChange, review?: TurnReview) {
  const id = useId()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [anchor, setAnchor] = useState<HTMLElement>()
  const popup = useRef<HTMLDivElement>(null)
  const cancel = () => clearTimeout(timer.current)
  const close = () => { cancel(); setAnchor(undefined) }
  const leave = () => { cancel(); timer.current = setTimeout(close, 120) }
  const enter = (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
    const el = e.currentTarget
    cancel()
    timer.current = setTimeout(() => {
      if (el.isConnected && (el.matches(":hover") || el.matches(":focus-visible"))) setAnchor(el)
    }, 230)
  }
  useEffect(() => {
    if (!anchor) return cancel
    if (!file || !review) { close(); return }
    const dismiss = (e: Event) => {
      if (e.type === "scroll" && e.target instanceof Node && !e.target.contains(anchor)) return
      if (e.target instanceof Node && popup.current?.contains(e.target)) return
      close()
    }
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") close() }
    window.addEventListener("scroll", dismiss, true)
    window.addEventListener("resize", dismiss)
    window.addEventListener("keydown", escape, true)
    window.addEventListener("pointerdown", dismiss, true)
    return () => {
      cancel()
      window.removeEventListener("scroll", dismiss, true)
      window.removeEventListener("resize", dismiss)
      window.removeEventListener("keydown", escape, true)
      window.removeEventListener("pointerdown", dismiss, true)
    }
  }, [anchor, file?.toolCallId, file?.path, !!review])
  if (!file || file.stats.kind !== "text" || !review) return undefined
  const handlers = {
    onMouseEnter: enter, onMouseLeave: leave, onFocus: enter, onBlur: close,
    'aria-describedby': anchor ? id : undefined,
  }
  if (!anchor) return { handlers }
  const rect = anchor.getBoundingClientRect()
  const width = Math.min(innerWidth - 24, Math.max(560, Math.min(rect.width, 920)))
  const left = Math.max(12, Math.min(innerWidth - width - 12, rect.left + (rect.width - width) / 2))
  const below = innerHeight - rect.bottom
  const inputTop = anchor.closest(".conversation")?.querySelector(".composer")?.getBoundingClientRect().top ?? innerHeight
  const above = inputTop - rect.bottom < 230 && rect.top > 245
  const style = { left, width, maxHeight: Math.min(340, (above ? rect.top : below) - 20),
    ...(above ? { bottom: innerHeight - rect.top + 5 } : { top: rect.bottom + 5 }) }
  return { handlers, preview: createPortal(
    <div className="change-hover" id={id} role="tooltip" ref={popup} style={style}
      onMouseEnter={cancel} onMouseLeave={leave}>
      <Preview file={file} review={review} key={JSON.stringify([file.toolCallId, file.path])} />
    </div>, document.body) }
}
