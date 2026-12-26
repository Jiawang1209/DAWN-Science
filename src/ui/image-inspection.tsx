import { useRef, useState, type HTMLAttributes, type KeyboardEvent } from "react"
import { t } from "./i18n/index.js"
import { Button } from "./primitives.js"
import { 在组词 } from "./ime.js"

/** Portalled menus can still bubble through the image's React tree. */
export function imageShortcutTarget(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || 在组词(event)) return
  const target = event.target
  if (!(target instanceof Element) || target.closest('input, select, textarea, [contenteditable], [role="menu"], [role="textbox"]')) return
  return target
}

const zoomStep = 25, maxZoom = 400

function fittedZoom(dialog: HTMLDialogElement) {
  const image = dialog.querySelector("img")
  if (!image?.naturalWidth || !image.naturalHeight) return
  const { width, height } = image.getBoundingClientRect()
  // Both previews use object-fit: contain. The box can include empty space.
  if (width && height) return 100 * Math.min(width / image.naturalWidth, height / image.naturalHeight)
}

/** Fit is distinct from a percentage of the original image. Zoom never changes exported pixels. */
export function useImageInspection() {
  const [zoom, setZoom] = useState<number>()
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const fit = () => setZoom(undefined)
  const controls = <>
    {zoom !== undefined && <label className="plot-scale">
      <input className="control" type="range" min={zoomStep} max={maxZoom} step={zoomStep} value={zoom}
        aria-label={t("图形缩放比例")} aria-valuetext={zoom + "%"}
        onChange={event => setZoom(Number(event.currentTarget.value))} />
      {zoom}%
    </label>}
    <Button variant="ghost" size="sm" onClick={() => setZoom(zoom === undefined ? 100 : undefined)}>
      {zoom === undefined ? t("实际尺寸") : t("适应窗口")}
    </Button>
  </>
  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (!["+", "=", "-", "0"].includes(event.key) || !imageShortcutTarget(event)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === "0") return fit()
    const current = zoom ?? fittedZoom(event.currentTarget)
    if (current === undefined) return
    // Step to the next slider mark in the requested direction. Keep fitting
    // when even the nearest available mark would reverse that direction.
    if (event.key === "-") {
      if (current > zoomStep) setZoom(Math.min(maxZoom, (Math.ceil(current / zoomStep) - 1) * zoomStep))
    } else if (current < maxZoom) {
      setZoom((Math.floor(current / zoomStep) + 1) * zoomStep)
    }
  }
  const stage: HTMLAttributes<HTMLDivElement> = {
    tabIndex: 0,
    onPointerDown(event) {
      if (zoom === undefined || event.button !== 0 || event.target === event.currentTarget) return
      const node = event.currentTarget
      drag.current = { id: event.pointerId, x: event.clientX + node.scrollLeft, y: event.clientY + node.scrollTop }
      node.setPointerCapture(event.pointerId)
    },
    onPointerMove(event) {
      const anchor = drag.current
      if (anchor?.id !== event.pointerId || zoom === undefined) return
      event.currentTarget.scrollLeft = anchor.x - event.clientX
      event.currentTarget.scrollTop = anchor.y - event.clientY
    },
    onLostPointerCapture() { drag.current = null },
  }
  return { controls, stage, fit, onKeyDown, original: zoom !== undefined, style: zoom === undefined ? undefined : { zoom: zoom / 100 } }
}
