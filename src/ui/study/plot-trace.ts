/** Pixel analysis stays in the isolated reader. All reported coordinates
 * are actual detected pixels or stroke centres. Never interpolate a gap. */
export type Position = { x: number; y: number }
export type TraceMode = 'line' | 'markers'
export interface TraceOptions {
  mode: TraceMode
  tolerance: number
  samples: number
  suppressGrid: boolean
}
export interface Raster {
  width: number
  height: number
  data: Uint8ClampedArray
}
export type TraceFlag = 'crossing' | 'gap' | 'broad' | 'shape' | 'edge'
export interface Detection extends Position {
  flags: TraceFlag[]
  diameter: number
}
export interface TraceInfo extends TraceOptions {
  seed: Position
  rgb: string
  width: number
  height: number
  found: number
  coverage?: number
}
export type TraceResult = { info: TraceInfo; points: Detection[] }
export const traceLimit = 1600
interface Mask {
  width: number
  height: number
  ink: Uint8Array
  start: number
  end: number
  top: number
  bottom: number
  seedX: number
  seedY: number
}
const rgb = (n: number) => n.toString(16).padStart(2, '0')
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))

export function tracePlot(
  image: Raster,
  ticks: Position[],
  seed: Position,
  options: TraceOptions,
): TraceResult | undefined {
  const { width: w, height: h, data } = image
  if (
    ![w, h].every((v) => Number.isInteger(v) && v >= 8 && v <= traceLimit) ||
    w * h * 4 !== data.length ||
    ticks.length < 4 ||
    ![seed, ...ticks.slice(0, 4)].every((p) => [p.x, p.y].every((v) => v >= 0 && v <= 1))
  )
    return
  const x0 = ticks[0]!.x,
    x1 = ticks[1]!.x,
    y0 = ticks[2]!.y,
    y1 = ticks[3]!.y
  const start = Math.ceil(Math.min(x0, x1) * w - 0.5),
    end = Math.floor(Math.max(x0, x1) * w - 0.5)
  const top = Math.ceil(Math.min(y0, y1) * h - 0.5),
    bottom = Math.floor(Math.max(y0, y1) * h - 0.5)
  if (
    end - start < 5 ||
    bottom - top < 5 ||
    !Number.isInteger(options.samples) ||
    options.samples < 2 ||
    options.samples > 200 ||
    !(options.tolerance >= 0 && options.tolerance <= 120)
  )
    return
  const sx = seed.x * w - 0.5,
    sy = seed.y * h - 0.5
  if (sx < start - 1 || sx > end + 1 || sy < top - 1 || sy > bottom + 1) return
  // Snap slightly off-centre clicks to a nearby saturated or dark pixel.
  const snap = clamp(Math.round(w / 300), 2, 5)
  let seedX = 0,
    seedY = 0,
    best = 0
  for (let y = Math.max(top, Math.round(sy) - snap); y <= Math.min(bottom, sy + snap); y++) {
    for (let x = Math.max(start, Math.round(sx) - snap); x <= Math.min(end, sx + snap); x++) {
      const i = 4 * (y * w + x)
      const lo = Math.min(data[i]!, data[i + 1]!, data[i + 2]!)
      const chroma = Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - lo
      const score = ((255 - lo + 0.5 * chroma) * data[i + 3]!) / 255 - Math.hypot(sx - x, sy - y) * (55 / snap)
      if (score > best) {
        seedX = x
        seedY = y
        best = score
      }
    }
  }
  if (best < 51) return
  const at = 4 * (seedY * w + seedX)
  const r = data[at]!,
    g = data[at + 1]!,
    b = data[at + 2]!
  const chroma = Math.max(r, g, b) - Math.min(r, g, b)
  const ink = new Uint8Array(w * h)
  // Project onto the ink-to-white segment to accommodate anti-aliased
  // edges without treating dark grey grid lines as coloured ink.
  const dr = 255 - r,
    dg = 255 - g,
    db = 255 - b
  const length = dr * dr + dg * dg + db * db
  const tol = options.tolerance
  for (let j = 0; j < ink.length; j++) {
    const i = 4 * j
    if (data[i + 3]! < 160) continue
    const cr = 255 - data[i]!,
      cg = 255 - data[i + 1]!,
      cb = 255 - data[i + 2]!
    const alpha = clamp((cr * dr + cg * dg + cb * db) / length, 0, chroma < 20 ? 2 : 1)
    if (alpha < Math.max(0.31, 0.78 - tol * 0.006)) continue
    if (chroma > 32 && Math.max(cr, cg, cb) - Math.min(cr, cg, cb) < chroma * 0.28) continue
    if (Math.max(Math.abs(cr - alpha * dr), Math.abs(cg - alpha * dg), Math.abs(cb - alpha * db)) <= tol) ink[j] = 1
  }
  const mask = { width: w, height: h, ink, start, end, top, bottom, seedX, seedY }
  const info: TraceInfo = {
    ...options,
    width: w,
    height: h,
    seed: { x: (seedX + 0.5) / w, y: (seedY + 0.5) / h },
    rgb: '#' + rgb(r) + rgb(g) + rgb(b),
    found: 0,
  }
  const points =
    options.mode === 'markers'
      ? markers(mask).filter(
          (p) =>
            p.x >= Math.min(x0, x1) && p.x <= Math.max(x0, x1) && p.y >= Math.min(y0, y1) && p.y <= Math.max(y0, y1),
        )
      : line(mask, info)
  if (!points.length) return
  info.found = points.length
  return { info, points }
}

function line(mask: Mask, info: TraceInfo): Detection[] {
  const { ink, start, end, top, bottom, width: w, height: h, seedX, seedY } = mask
  const span = end - start + 1
  if (info.suppressGrid) {
    // Mask long straight strokes. Preserve short crossings by skipping
    // the resulting gaps and marking the nearest measured points.
    for (let y = top; y <= bottom; y++) {
      let n = 0
      for (let x = start; x <= end; x++) n += ink[y * w + x]!
      if (n >= span * 0.7) ink.fill(0, y * w + start, y * w + end + 1)
    }
    for (let x = start; x <= end; x++) {
      let n = 0
      for (let y = top; y <= bottom; y++) n += ink[y * w + x]!
      if (n >= (bottom - top + 1) * 0.7) for (let y = top; y <= bottom; y++) ink[y * w + x] = 0
    }
  }
  if (!ink[seedY * w + seedX]) return []
  type Hit = { x: number; y: number; diameter: number; flags: TraceFlag[] }
  const maxWidth = clamp(Math.round((bottom - top) / 16), 9, 38)
  // A long ruled edge touching the curve can divert a trace onto a bar.
  // Penalise those edges at forks and retain a warning for nearby samples.
  const edge = ({ x, y }: Hit) => {
    if (!info.suppressGrid) return false
    const row = Math.round(y) * w
    let a = x,
      b = x
    while (a > start && ink[row + a - 1]) a--
    while (b < end && ink[row + b + 1]) b++
    return b - a >= Math.max(24, span * 0.07)
  }
  const nearest = (x: number, pred: number, tolerance: number): Hit | undefined => {
    const low = Math.max(top, Math.floor(pred - tolerance)),
      high = Math.min(bottom, Math.ceil(pred + tolerance))
    const choices: Hit[] = []
    for (let y = low; y <= high; y++) {
      if (!ink[y * w + x]) continue
      let a = y
      while (a > top && ink[(a - 1) * w + x]) a--
      while (y < bottom && ink[(y + 1) * w + x]) y++
      const diameter = y + 1 - a
      if (diameter > maxWidth) continue
      const mid = (a + y) / 2
      if (Math.abs(mid - pred) <= tolerance) choices.push({ x, y: mid, diameter, flags: [] })
    }
    const score = (p: Hit) => Math.abs(p.y - pred) + Number(edge(p)) * tolerance
    choices.sort((a, b) => score(a) - score(b))
    if (choices.length > 1) choices[0]!.flags.push('crossing')
    return choices[0]
  }
  const origin = nearest(seedX, seedY, maxWidth / 2)
  if (!origin) return []
  const gapLimit = clamp(Math.floor(span * 0.021), 3, 18)
  const walk = (direction: number) => {
    const points: Hit[] = [origin]
    let slope = 0
    let recentDiameter = 0
    for (let x = seedX + direction; x >= start && x <= end; x += direction) {
      const last = points.at(-1)!
      const gap = Math.abs(x - last.x)
      if (gap > gapLimit + 1) break
      const pred = last.y + gap * slope
      // A marker centre is much thicker than its connecting stroke.
      // Keep a wider search window for the few columns leaving a marker.
      recentDiameter = clamp(Math.max(recentDiameter - 1, last.diameter), 3, 12)
      const hit = nearest(x, pred, Math.min(17, recentDiameter + gap * 1.15))
      if (!hit) continue
      if (gap > 1) hit.flags.push('gap')
      if (edge(hit) && !hit.flags.includes('crossing')) hit.flags.push('edge')
      if (hit.diameter > Math.max(5, origin.diameter * 1.85)) hit.flags.push('broad')
      const reference = points[Math.max(0, points.length - 5)]!
      slope = clamp((hit.y - reference.y) / Math.abs(x - reference.x), -5, 5)
      points.push(hit)
    }
    return points
  }
  const hits = [...walk(-1).slice(1).reverse(), ...walk(1)]
  if (hits.length < 4) return []
  info.coverage = hits.length / span
  const n = Math.min(info.samples, hits.length)
  return Array.from({ length: n }, (_, i) => {
    const k = Math.round((i * (hits.length - 1)) / (n - 1))
    const hit = hits[k]!
    const radius = Math.max(1, Math.ceil(hits.length / (2 * n)))
    const neighbors = hits.slice(Math.max(0, k - radius), k + radius + 1)
    const flags = [...new Set(neighbors.flatMap((v) => v.flags))]
    return { x: (hit.x + 0.5) / w, y: (hit.y + 0.5) / h, diameter: hit.diameter, flags }
  })
}

// Find similarly sized, filled round markers even where their outlines
// touch thin lines. The click acts as a radius reference, not a data point.
function markers(mask: Mask): Detection[] {
  const { ink, start, end, top, bottom, width: w, height: h, seedX, seedY } = mask
  // 3/4 chamfer distance to the nearest background pixel. Work on the
  // entire crop so ticks through marker centres do not cut them in half.
  const dist = new Uint16Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      if (ink[i]) dist[i] = Math.min(dist[i - w]! + 3, dist[i - 1]! + 3, dist[i - w - 1]! + 4, dist[i - w + 1]! + 4)
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2; x > 0; x--) {
      const i = y * w + x
      if (ink[i])
        dist[i] = Math.min(dist[i]!, dist[i + w]! + 3, dist[i + 1]! + 3, dist[i + w + 1]! + 4, dist[i + w - 1]! + 4)
    }
  const snap = clamp(Math.round(w * 0.012), 4, 14)
  let r = 0,
    best = 0
  for (let y = Math.max(top, seedY - snap); y <= Math.min(bottom, seedY + snap); y++) {
    for (let x = Math.max(start, seedX - snap); x <= Math.min(end, seedX + snap); x++) {
      const depth = dist[y * w + x]! / 3
      const score = depth - Math.hypot(x - seedX, y - seedY) * 0.5
      if (score > best) {
        best = score
        r = depth
      }
    }
  }
  if (r < 1.99 || r > Math.min(w, h) * 0.13) return []
  const points: Detection[] = []
  for (let y = top; y <= bottom; y++)
    for (let x = start; x <= end; x++) {
      const i = y * w + x
      const d = dist[i]!
      const depth = d / 3
      if (depth < Math.max(1.99, 0.69 * r) || depth > 1.34 * r) continue
      if (
        d <
        Math.max(
          dist[i - 1]!,
          dist[i + 1]!,
          dist[i - w]!,
          dist[i + w]!,
          dist[i - w - 1]!,
          dist[i + w - 1]!,
          dist[i - w + 1]!,
          dist[i + w + 1]!,
        )
      )
        continue
      let n = 0
      for (let k = 0; k < 24; k++) {
        const angle = (k * Math.PI) / 12
        const u = x + Math.round(Math.cos(angle) * depth * 1.65),
          v = y + Math.round(Math.sin(angle) * depth * 1.65)
        if (u < 0 || u >= w || v < 0 || v >= h || ink[v * w + u]) n++
      }
      if (n > 11) continue
      if (points.some((p) => Math.hypot(p.x * w - 0.5 - x, p.y * h - 0.5 - y) < 1.55 * r)) continue
      // Refine the centre from the local ink centroid. Restrict the
      // neighborhood to avoid drawing the result towards a connecting line.
      let ax = 0,
        ay = 0,
        total = 0
      const bound = Math.ceil(depth * 1.1)
      for (let v = Math.max(0, y - bound); v <= Math.min(y + bound, h - 1); v++) {
        for (let u = Math.max(0, x - bound); u <= Math.min(x + bound, w - 1); u++) {
          if (!ink[v * w + u] || (u - x) ** 2 + (v - y) ** 2 > (depth * 1.17) ** 2) continue
          ax += u
          ay += v
          total++
        }
      }
      const cx = ax / total,
        cy = ay / total

      points.push({
        x: (cx + 0.5) / w,
        y: (cy + 0.5) / h,
        diameter: 2 * depth,
        flags: n > 6 || Math.abs(depth / r - 1) > 0.24 ? ['shape'] : [],
      })
      // An image full of texture is not a viable match. Never return a
      // truncated, spatially biased set of observations.
      if (points.length > 200) return []
    }
  return points.sort((a, b) => a.x - b.x || a.y - b.y)
}
