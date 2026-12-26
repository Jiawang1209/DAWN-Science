import { useFigureMenu } from "./figure-menu.js"
import { imageShortcutTarget, useImageInspection } from "./image-inspection.js"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './primitives.js'
import { 关闭图标 } from './icons.js'
import { t } from './i18n/index.js'
import { kernelPlotFilename, kernelPlotSource, type KernelPlotMediaType } from './kernel-plot-model.js'

export function exportPlot(mediaType: KernelPlotMediaType, data: string, id: string) {
  const anchor = document.createElement('a')
  anchor.href = kernelPlotSource(mediaType, data)
  anchor.download = kernelPlotFilename(mediaType, id)
  document.body.append(anchor)
  try { anchor.click() } finally { anchor.remove() }
}

export async function copyPlot(mediaType: KernelPlotMediaType, data: string) {
  const image = new Image()
  image.src = kernelPlotSource(mediaType, data)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error()
  context.drawImage(image, 0, 0)
  const blob = await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b ? resolve(b) : reject()))
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

/** Shared by transcript output and the editor's conversation gallery. */
export function KernelPlotImage({ mediaType, data, imageId, caption, navigation, onAttach, onBrowse }: {
  onBrowse?: ((delta: number) => void) | undefined
  onAttach?: (() => void) | undefined
  mediaType: KernelPlotMediaType
  data: string
  imageId: string
  caption?: string | undefined
  navigation?: ReactNode
}) {
  const figureMenu = useFigureMenu()
  const [expanded, setExpanded] = useState(false)
  const inspection = useImageInspection()
  const [near, setNear] = useState(false)
  const [exportStarted, setExportStarted] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (stage.current) stage.current.scrollLeft = stage.current.scrollTop = 0
  }, [imageId])
  // Large embedded data URLs can be decoded immediately even with native lazy loading.
  const deferred = data.length > 512 * 1024 && typeof IntersectionObserver !== 'undefined'
  useEffect(() => {
    const button = trigger.current
    if (!button || !deferred || near) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry=>entry.isIntersecting)) {
        setNear(true)
        observer.disconnect()
      }
    }, {rootMargin:'600px'})
    observer.observe(button)
    return () => observer.disconnect()
  }, [deferred,near])
  const ready = !deferred || near || expanded
  const source = useMemo(() => ready ? kernelPlotSource(mediaType, data) : undefined, [mediaType, data, ready])
  useEffect(() => { setExportStarted(false) }, [imageId, data])
  useEffect(() => { if (expanded) dialog.current?.showModal() }, [expanded])
  const close = () => { dialog.current?.close(); setExpanded(false); trigger.current?.focus() }
  const exportImage = () => {
    exportPlot(mediaType, data, imageId)
    setExportStarted(true)
  }
  const exportButton = () => <Button size="sm" variant="ghost" onClick={exportImage}>{t("导出图片")}</Button>
  return <div className="kernel-plot-image" onKeyDown={event => {
    if (!onBrowse || event.shiftKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return
    const origin = imageShortcutTarget(event)
    if (!origin || origin.closest("dialog") !== dialog.current || origin.closest(".kernel-plot-original")) return
    event.preventDefault()
    event.stopPropagation()
    const target = stage.current ?? trigger.current
    target?.focus({ preventScroll: true })
    onBrowse(event.key === "ArrowLeft" ? -1 : 1)
  }}>
    <div className="kernel-plot-actions">{navigation}{exportButton()}</div>
    {figureMenu.menu}
    <Button {...figureMenu.bind(onAttach)} ref={trigger} variant="ghost" size="inline" className="kernel-plot-trigger" aria-label={t("放大图形")} onClick={() => { inspection.fit(); setExpanded(true) }}>
      <img className="kout-img" decoding="async" src={source} alt={t("内核输出的图")} />
    </Button>
    {exportStarted ? <p className="kernel-plot-notice" role="status">{t("已发起图片导出")}</p> : null}
    {expanded ? createPortal(<dialog ref={dialog} className="kernel-plot-dialog" aria-label={t("图形预览")} onKeyDown={inspection.onKeyDown} onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === event.currentTarget) close() }}>
      <header>
        <span>{caption ?? t("图形预览")}</span>
        <div className="kernel-plot-actions">
          {inspection.controls}
          {exportButton()}
          <Button variant="ghost" size="icon" aria-label={t("关闭图形预览")} onClick={close}><关闭图标 /></Button>
        </div>
      </header>
      <div ref={stage} {...inspection.stage}
        {...figureMenu.bind(onAttach && (() => { close(); onAttach() }))}
        className={`kernel-plot-stage${inspection.original ? ' kernel-plot-original' : ''}`}>
        <img src={source} alt={t("内核输出的图")} draggable={false} style={inspection.style}/>
      </div>
      {navigation ? <div className="kernel-plot-navigation">{navigation}</div> : null}
      {exportStarted ? <p className="kernel-plot-notice" role="status">{t("已发起图片导出")}</p> : null}
    </dialog>, document.body) : null}
  </div>
}
