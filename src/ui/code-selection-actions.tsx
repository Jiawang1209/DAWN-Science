import { useLayoutEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import type { EditorView } from "@codemirror/view"
import { t } from "./i18n/index.js"

export type SelectionCommands = {
  rewrite: () => void
  explain: () => void
  optimize: () => void
}

// The editor owns its selection, including virtualized lines and folded ranges.
// Position the controls within the active pane, outside CodeMirror's content DOM.
export function CodeSelectionActions({view, editing, dismiss, children}:{
  view:EditorView
  editing:boolean
  dismiss:()=>void
  children:ReactNode
}) {
  const bar=useRef<HTMLDivElement>(null)
  const close=useRef(dismiss)
  close.current=dismiss
  const host=view.dom.parentElement
  const range=view.state.selection.main
  const dismissed=useRef<typeof range | null>(null)
  useLayoutEffect(()=>{
    const el=bar.current
    if(!el || !host)return
    let frame=0
    if(editing)dismissed.current=null
    let focusInput=editing
    const hide=()=>{el.style.visibility="hidden"}
    const place=()=>{
      frame=0
      if(dismissed.current===range || view.composing || (!view.hasFocus && !el.contains(document.activeElement) && !editing) ||
        view.state.selection.ranges.length!==1 || !view.state.selection.main.eq(range))return hide()
      const first=view.coordsAtPos(range.from,1)
      const last=view.coordsAtPos(range.to,-1)
      const bounds=host.getBoundingClientRect()
      const scroll=view.scrollDOM.getBoundingClientRect()
      const top=Math.max(bounds.top,scroll.top), bottom=Math.min(bounds.bottom,scroll.bottom)
      const gap=6, width=el.offsetWidth, height=el.offsetHeight
      if ((!first && !last) || (last && last.bottom<top) || (first && first.top>bottom))return hide()
      const above=first && first.top-height-gap>=top
      const below=last && last.bottom+height+gap<=bottom
      // For selections taller than the viewport keep the active end clear.
      const y=above ? first.top-height-gap : below ? last.bottom+gap :
        range.head===range.from ? bottom-height-gap : top+gap
      const x=(first ?? last)!.left-bounds.left
      el.style.left=Math.max(gap,Math.min(x,bounds.width-width-gap))+"px"
      el.style.top=(y-bounds.top)+"px"
      el.style.visibility="visible"
      if(focusInput) {
        focusInput=false
        el.querySelector("input")?.focus({preventScroll:true})
      }
    }
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(place)}
    const outside=(e:Event)=>{
      if(el.contains(e.target as Node))return
      hide()
      if(editing)close.current()
    }
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=="Escape" || e.isComposing || el.style.visibility!=="visible")return
      e.stopPropagation()
      e.preventDefault()
      dismissed.current=range
      hide()
      close.current()
      view.focus()
    }
    const resize=new ResizeObserver(schedule)
    resize.observe(host)
    resize.observe(el)
    view.scrollDOM.addEventListener("scroll",schedule)
    document.addEventListener("pointerdown",outside,true)
    document.addEventListener("pointerup",schedule,true)
    document.addEventListener("focusin",schedule)
    document.addEventListener("keydown",escape,true)
    schedule()
    return ()=>{
      cancelAnimationFrame(frame)
      resize.disconnect()
      view.scrollDOM.removeEventListener("scroll",schedule)
      document.removeEventListener("pointerdown",outside,true)
      document.removeEventListener("pointerup",schedule,true)
      document.removeEventListener("focusin",schedule)
      document.removeEventListener("keydown",escape,true)
    }
  },[host,view,range,editing])
  if(!host || range.empty || view.state.readOnly || view.state.selection.ranges.length!==1)return null
  return createPortal(<div ref={bar} className="code-selection-actions" role="toolbar" aria-label={t("AI 操作")}
    onMouseDown={e=>{if(!editing)e.preventDefault()}}>{children}</div>,host)
}
