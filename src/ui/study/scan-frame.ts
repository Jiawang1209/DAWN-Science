import type { PDFPageProxy } from 'pdfjs-dist'
import type { PdfRect } from '../../protocol/pdf-reading.js'

// Scanned historical maps may have no recognizable axis labels. Require
// a single connected frame on all four sides directly above the caption.
export function enclosingFrame(rgba: Uint8ClampedArray, w: number, h: number, caption: PdfRect) {
  const ink = new Uint8Array(w * h)
  for (let i = 0; i < ink.length; i++) if (rgba[4 * i + 3]! > 128 && rgba[4 * i + 1]! < 160) ink[i] = 1
  const queue = new Uint32Array(w * h)
  let found: PdfRect | undefined
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start]) continue
    let left = w,
      right = 0,
      top = h,
      bottom = 0,
      tail = 1
    queue[0] = start
    ink[start] = 0
    for (let head = 0; head < tail; head++) {
      const i = queue[head]!,
        x = i % w,
        y = Math.floor(i / w)
      left = Math.min(x, left)
      right = Math.max(x, right)
      top = Math.min(y, top)
      bottom = Math.max(y, bottom)
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++)
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const pos = v * w + u
          if (ink[pos]) {
            ink[pos] = 0
            queue[tail++] = pos
          }
        }
    }
    const dx = right - left,
      dy = bottom - top
    const gap = caption[1] - bottom / h
    if (
      dx < w * 0.17 ||
      dy < h * 0.08 ||
      dx * dy > w * h * 0.78 ||
      gap < 0.002 ||
      gap > 0.055 ||
      right / w < caption[0] ||
      left / w > caption[2]
    )
      continue
    const xs = new Uint8Array(dx + 1),
      ys = new Uint8Array(dy + 1)
    for (let j = 0; j < tail; j++) {
      const i = queue[j]!,
        x = (i % w) - left,
        y = Math.floor(i / w) - top
      if (y < dy * 0.08) xs[x]! |= 1
      if (y > dy * 0.92) xs[x]! |= 2
      if (x < dx * 0.08) ys[y]! |= 1
      if (x > dx * 0.92) ys[y]! |= 2
    }
    if (xs.filter((x) => x === 3).length < dx * 0.82 || ys.filter((y) => y === 3).length < dy * 0.82) continue
    if (found) return
    found = [
      Math.max(0, (left - 2) / w),
      Math.max(0, (top - 2) / h),
      Math.min(1, (right + 3) / w),
      Math.min(caption[1] - 0.001, (bottom + 3) / h),
    ]
  }
  return found
}

export async function scanFrame(proxy: PDFPageProxy, caption: PdfRect, signal: AbortSignal) {
  signal.throwIfAborted()
  if (typeof document === 'undefined' || typeof proxy.render !== 'function') return
  const natural = proxy.getViewport({ scale: 1 })
  const viewport = proxy.getViewport({ scale: Math.min(2.5, 1200 / Math.max(natural.width, natural.height)) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const drawing = proxy.render({ canvas, viewport })
  const cancel = () => drawing.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await drawing.promise
    signal.throwIfAborted()
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return enclosingFrame(data.data, canvas.width, canvas.height, caption)
  } finally {
    signal.removeEventListener('abort', cancel)
    canvas.width = canvas.height = 0
  }
}
