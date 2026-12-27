import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'
import type { PdfRect } from '../../protocol/pdf-reading.js'
import { captionLabel } from './visual-index.js'

type Line = Pick<PdfOcrResult['lines'][number], 'text' | 'rect'>
const center = (line: Line) => (line.rect[1] + line.rect[3]) / 2
const unit = (x: number) => Math.min(1, Math.max(0, x))
const fold = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 42)

// A page-size bitmap is never itself evidence of a figure. Require an
// unambiguous caption plus a grid of cells or a group of short plot labels.
export function scanRegion(
  lines: Line[],
  visual: { caption: string; kind: string; number: string },
): PdfRect | undefined {
  const anchors = lines.filter((l) => {
    const id = captionLabel(l.text)
    return id?.kind === visual.kind && id.number === visual.number && fold(visual.caption).startsWith(fold(l.text))
  })
  if (anchors.length !== 1) return
  const c = anchors[0]!.rect
  const left = c[0] > 0.51 ? 0.49 : 0,
    right = c[2] < 0.49 ? 0.51 : 1
  const nearby = lines.filter((l) => l.rect[0] >= left && l.rect[2] <= right && l.text.trim())
  const h = Math.min(0.028, Math.max(0.006, c[3] - c[1]))
  const around = (cells: Line[], pad: number): PdfRect => [
    unit(Math.min(...cells.map((l) => l.rect[0])) - pad),
    unit(Math.min(...cells.map((l) => l.rect[1])) - pad),
    unit(Math.max(...cells.map((l) => l.rect[2])) + pad),
    unit(Math.max(...cells.map((l) => l.rect[3])) + pad),
  ]
  if (visual.kind === 'table') {
    const below = nearby.filter((l) => center(l) > c[3]).sort((a, b) => center(a) - center(b))
    const grid: Line[] = []
    let bottom = c[3],
      rows = 0
    for (let i = 0; i < below.length; ) {
      const line = below[i++]!
      if (line.rect[1] - bottom > h * 3.2 || captionLabel(line.text)) break
      const band = [line]
      while (i < below.length && center(below[i]!) - center(line) < h * 0.52) band.push(below[i++]!)
      if (band.length >= 3 || (band.length === 2 && band.some((l) => /\d/.test(l.text)))) {
        rows++
        grid.push(...band)
        bottom = Math.max(...band.map((l) => l.rect[3]))
      } else if (rows && (line.text.length > 32 || /^(?:notes?|doi|注)[ .:：]/i.test(line.text))) break
    }
    if (rows >= 3 && grid.length >= 8) {
      // A merged label can straddle consecutive baselines.
      const first = Math.min(...grid.map((l) => l.rect[1]))
      const labels = below.filter(
        (l) => l.rect[1] >= first - h * 0.4 && l.rect[3] <= bottom + h * 0.4 && l.text.length <= 48,
      )
      return around([...grid, ...labels], 0.011)
    }
    return
  }
  const upper = nearby.filter((l) => center(l) < c[1] && l.rect[1] > 0.058)
  const barrier = upper
    .filter((l) => l.text.length > 39 || captionLabel(l.text))
    .sort((a, b) => b.rect[3] - a.rect[3])[0]
  // Cells belong below their heading, even when some look like axis ticks.
  // A nearby ruled frame is stronger evidence than this ambiguous text.
  if (barrier && captionLabel(barrier.text)?.kind === 'table') return
  const top = barrier?.rect[3] ?? 0.058
  const plot = upper.filter((l) => l.rect[1] >= top)
  if (plot.length < 4 || plot.filter((l) => /\d/.test(l.text)).length < 3) return
  const box = around(plot, 0.009)
  if (box[3] - box[1] < 0.06 || box[2] - box[0] < 0.15 || c[1] - box[3] > 0.06 || box[3] - box[1] > 0.8) return
  box[3] = Math.min(c[1] - 0.001, box[3])
  return box
}

// Estimate small skew from horizontal ink projections. Only accept a material
// improvement over the unrotated page. Photos and sparse drawings stay put.
export function inkSlope(gray: Uint8ClampedArray, width: number, height: number) {
  const points: number[] = []
  const step = Math.max(1, Math.ceil(Math.sqrt((width * height) / 160000)))
  for (let y = step; y < height - step; y += step)
    for (let x = step; x < width - step; x += step) if (gray[(y * width + x) * 4]! < 145) points.push(x, y)
  if (points.length < 1300 || points.length > 90000) return 0
  const counts = new Uint32Array(height + Math.ceil(width * 0.14) + 6)
  const score = (slope: number) => {
    counts.fill(0)
    let sum = 0
    for (let i = 0; i < points.length; i += 2) {
      const row = Math.floor((points[i + 1]! + (width / 2 - points[i]!) * slope + width * 0.07) / step)
      const prev = counts[row]!
      counts[row] = prev + 1
      sum += 2 * prev + 1
    }
    return sum
  }
  const base = score(0)
  let best = base,
    slope = 0
  for (let i = -24; i <= 24; i++) {
    const next = score(i * 0.0025)
    if (next > best) {
      best = next
      slope = i * 0.0025
    }
  }
  return best > base * 1.09 ? slope : 0
}

// Only the temporary OCR input is transformed. Invert all four corners before
// saving so selection, citation highlights and crops share PDF coordinates.
export function restoreOcr(
  result: PdfOcrResult,
  width: number,
  height: number,
  frameWidth: number,
  frameHeight: number,
  angle: number,
): PdfOcrResult {
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  return {
    ...result,
    lines: result.lines.flatMap((line) => {
      const [l, t, r, b] = line.rect
      const xs: number[] = [],
        ys: number[] = []
      for (const x of [l, r])
        for (const y of [t, b]) {
          const dx = (x - 0.5) * frameWidth,
            dy = (y - 0.5) * frameHeight
          xs.push(unit(0.5 + (cos * dx - sin * dy) / width))
          ys.push(unit(0.5 + (sin * dx + cos * dy) / height))
        }
      const rect: PdfRect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
      return rect[2] > rect[0] && rect[3] > rect[1] ? [{ ...line, rect }] : []
    }),
  }
}

// Some engines fuse two short row names although the numerical cells have
// distinct baselines. Only split a tall label with two supported rows to its
// right. A second, local pass must independently read both strips.
export function fusedLabels(lines: Line[]) {
  const numeric = lines.filter((l) => /^[-+−]?\d/.test(l.text) && l.text.length < 16)
  if (numeric.length < 6 || !lines.some((l) => captionLabel(l.text)?.kind === 'table')) return []
  const heights = numeric.map((l) => l.rect[3] - l.rect[1]).sort((a, b) => a - b)
  const h = heights[Math.floor(heights.length / 2)]!
  const candidates: { index: number; strips: PdfRect[] }[] = []
  if (!(h > 0.002 && h < 0.05)) return candidates
  for (const [index, l] of lines.entries()) {
    const [x, y, r, b] = l.rect
    if (x > 0.48 || r - x > 0.38 || b - y < 1.76 * h || b - y > 3.4 * h || !/\p{L}/u.test(l.text)) continue
    const ys = numeric
      .filter((n) => n.rect[0] > r && center(n) > y && center(n) < b)
      .map(center)
      .sort((a, b) => a - b)
    const levels: number[][] = []
    for (const mid of ys) {
      const last = levels.at(-1)
      if (last && mid - last[0]! < h * 0.52) last.push(mid)
      else levels.push([mid])
    }
    if (levels.length !== 2 || levels.some((group) => group.length < 3)) continue
    const a = levels[0]![Math.floor(levels[0]!.length / 2)]!,
      d = levels[1]![Math.floor(levels[1]!.length / 2)]!
    if (d - a < h * 0.75 || d - a > 1.65 * h) continue
    const half = (d - a) / 2
    candidates.push({
      index,
      strips: [a, d].map((mid) => [unit(x - 0.004), unit(mid - half), unit(r + 0.004), unit(mid + half)] as PdfRect),
    })
    if (candidates.length === 4) break
  }
  return candidates
}

async function recoverLabels(
  frame: HTMLCanvasElement,
  result: PdfOcrResult,
  signal: AbortSignal,
  ocr: (png: string) => Promise<PdfOcrResult>,
) {
  const merged = fusedLabels(result.lines)
  if (!merged.length || result.lines.length + merged.length > 2000) return result
  const canvas = document.createElement('canvas')
  const strips = merged.flatMap((m) => m.strips)
  const band = 108,
    pad = 26
  canvas.width = 1000
  canvas.height = strips.length * band
  try {
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    for (const [i, [x, y, r, b]] of strips.entries()) {
      const w = (r - x) * frame.width,
        h = (b - y) * frame.height
      const scale = Math.min((canvas.width - 2 * pad) / w, (band - 2 * pad) / h)
      ctx.drawImage(frame, x * frame.width, y * frame.height, w, h, pad, i * band + pad, w * scale, h * scale)
    }
    signal.throwIfAborted()
    const extra = await ocr(canvas.toDataURL('image/png').split(',')[1]!)
    signal.throwIfAborted()
    const labels = strips.map((_, i) => extra.lines.filter((l) => Math.floor(center(l) * strips.length) === i))
    return {
      ...result,
      lines: result.lines.flatMap((line, index) => {
        const m = merged.findIndex((e) => e.index === index)
        if (m < 0) return [line]
        const pair = labels.slice(2 * m, 2 * m + 2)
        if (pair.some((group) => group.length !== 1 || !/\p{L}/u.test(group[0]!.text))) return [line]
        return pair.map((group, j) => ({ ...group[0]!, rect: strips[2 * m + j]! }))
      }),
    }
  } catch {
    signal.throwIfAborted()
    return result
  } finally {
    canvas.width = canvas.height = 0
  }
}

export async function recogniseScan(
  doc: PDFDocumentProxy,
  page: number,
  signal: AbortSignal,
  ocr: (png: string) => Promise<PdfOcrResult>,
) {
  signal.throwIfAborted()
  const proxy = await doc.getPage(page)
  signal.throwIfAborted()
  const v = proxy.getViewport({ scale: 1 })
  const viewport = proxy.getViewport({
    scale: Math.min(4, Math.sqrt(3_220_000 / (v.width * v.height)), 5600 / Math.max(v.width, v.height)),
  })
  const canvas = document.createElement('canvas'),
    frame = document.createElement('canvas')
  const width = (canvas.width = Math.floor(viewport.width)),
    height = (canvas.height = Math.floor(viewport.height))
  const task = proxy.render({ canvas, viewport }),
    cancel = () => task.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await task.promise
    signal.throwIfAborted()
    const context = canvas.getContext('2d')!
    const raster = context.getImageData(0, 0, width, height)
    const rgba = raster.data
    // Suppress yellow paper and lightly quantize sensor noise without
    // binarizing faint ink or discarding decimal points.
    for (let i = 0; i < rgba.length; i += 4) {
      const gray = (rgba[i]! + 2 * rgba[i + 1]! + rgba[i + 2]!) / 4
      rgba[i] = rgba[i + 1] = rgba[i + 2] = gray > 232 ? 255 : Math.max(0, Math.round((gray - 12) / 4) * 4)
    }
    context.putImageData(raster, 0, 0)
    const angle = Math.atan(inkSlope(rgba, width, height))
    const fw = (frame.width = Math.ceil(width + height * Math.abs(Math.sin(angle))) + 24)
    const fh = (frame.height = Math.ceil(height + width * Math.abs(Math.sin(angle))) + 24)
    const ctx = frame.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, fw, fh)
    ctx.translate(fw / 2, fh / 2)
    ctx.rotate(-angle)
    ctx.drawImage(canvas, -width / 2, -height / 2)
    const ratio = Math.min(1, Math.sqrt(3_999_999 / (fw * fh)))
    for (const scale of [ratio, ratio * 0.75, ratio * 0.55]) {
      canvas.width = Math.floor(fw * scale)
      canvas.height = Math.floor(fh * scale)
      context.drawImage(frame, 0, 0, canvas.width, canvas.height)
      const png = canvas.toDataURL('image/png').split(',')[1]!
      if (png.length > 6_000_000) continue
      signal.throwIfAborted()
      const result = await ocr(png)
      signal.throwIfAborted()
      const recovered = await recoverLabels(frame, result, signal, ocr)
      return restoreOcr(recovered, width, height, fw, fh, angle)
    }
    throw Error('OCR image exceeds size limit')
  } finally {
    signal.removeEventListener('abort', cancel)
    canvas.width = canvas.height = frame.width = frame.height = 0
  }
}
