import { it, expect } from 'vitest'
import { tracePlot, type TraceOptions, type Position } from '../../src/ui/study/plot-trace.js'

const W = 340,
  H = 212
function paper() {
  const data = new Uint8ClampedArray(W * H * 4).fill(255)
  function stroke(x: number, y: number, r = 1, colour = [0, 0, 0]) {
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        if (i * i + j * j <= r * r) data.set(colour, 4 * ((Math.round(y) + j) * W + x + i))
      }
  }
  return { raster: { width: W, height: H, data }, stroke }
}
const point = (x: number, y: number): Position => ({ x: (x + 0.5) / W, y: (y + 0.5) / H })
const ticks = [point(20, 190), point(320, 190), point(20, 190), point(20, 20)]
const defaults: TraceOptions = { mode: 'line', samples: 25, tolerance: 48, suppressGrid: true }
const blue = [15, 68, 201],
  red = [213, 47, 62]
const wave = (x: number) => 100 + 49 * Math.sin(x / 34)
it('follows a coloured stroke through another series and skips the unpainted columns', () => {
  const { raster, stroke } = paper()
  for (let x = 12; x < 326; x++) {
    stroke(x, 190 - x * 0.5, 1, blue)
    if (x < 116 || x > 122) stroke(x, wave(x), 1, red)
  }
  const result = tracePlot(raster, ticks, point(156, wave(156)), defaults)!
  expect(result.info.rgb).toBe('#d52f3e')
  expect(result.points).toHaveLength(defaults.samples)
  expect(result.info.coverage).toBeGreaterThan(0.95)
  expect(result.points.some((p) => p.flags.includes('gap'))).toBe(true)
  for (const p of result.points) {
    const x = p.x * W - 0.5
    expect(x < 117 || x > 121).toBe(true)
    expect(Math.abs(wave(x) - (p.y * H - 0.5))).toBeLessThan(1.1)
    expect(p.x).toBeGreaterThanOrEqual(ticks[0]!.x)
    expect(p.x).toBeLessThanOrEqual(ticks[1]!.x)
  }
})
it('stops at major breaks and never invents intervening observations', () => {
  const { raster, stroke } = paper()
  for (let x = 12; x < 326; x++) if (x < 96 || x > 155) stroke(x, wave(x))
  const result = tracePlot(raster, ticks, point(56, wave(56)), defaults)!
  expect(result.info.coverage).toBeLessThan(0.3)
  expect(result.points.every((p) => p.x * W < 98)).toBe(true)
})
it('masks orthogonal monochrome grids and allows the user to keep a flat curve', () => {
  const { raster, stroke } = paper()
  for (let x = 16; x < 326; x++) {
    stroke(x, 80, 0)
    stroke(x, 168 - x * 0.35, 1)
  }
  for (let y = 10; y < 198; y++) stroke(142, y, 0)
  const result = tracePlot(raster, ticks, point(96, 134), defaults)!
  expect(result.info.coverage).toBeGreaterThan(0.93)
  expect(result.points.every((p) => Math.abs(p.y * H - 0.5 - (168 - (p.x * W - 0.5) * 0.35)) < 2)).toBe(true)
  expect(tracePlot(raster, ticks, point(77, 80), defaults)).toBeUndefined()
  const flat = tracePlot(raster, ticks, point(77, 80), { ...defaults, suppressGrid: false })!
  expect(flat.points.length).toBeGreaterThan(10)
})
it('detects solid round markers joined by a fine line and keeps just the calibrated range', () => {
  const { raster, stroke } = paper()
  const centres = [12, 26, 72, 116, 198, 268, 310, 333]
  for (let x = 11; x < 334; x++) stroke(x, Math.round(100 + x * 0.16), 0)
  for (const x of centres) stroke(x, Math.round(100 + x * 0.16), 5)
  stroke(171, 70, 12)
  stroke(71, 81, 6, blue)
  const reverse = [ticks[1]!, ticks[0]!, ticks[3]!, ticks[2]!]
  const result = tracePlot(raster, reverse, point(200, 132), { ...defaults, mode: 'markers' })!
  expect(result.points).toHaveLength(6)
  for (const [i, p] of result.points.entries()) {
    const x = centres[i + 1]!
    expect(Math.abs(p.x * W - 0.5 - x)).toBeLessThan(0.8)
    expect(Math.abs(p.y * H - 0.5 - (100 + x * 0.16))).toBeLessThan(0.9)
  }
})
it('rejects blank backgrounds, out-of-range clicks, malformed image buffers and invalid settings', () => {
  const { raster, stroke } = paper()
  const seed = point(40, 60)
  expect(tracePlot(raster, ticks, seed, defaults)).toBeUndefined()
  stroke(40, 60, 5)
  expect(tracePlot(raster, ticks, point(4, 60), defaults)).toBeUndefined()
  expect(tracePlot({ ...raster, width: 3400 }, ticks, seed, defaults)).toBeUndefined()
  expect(tracePlot(raster, ticks, seed, { ...defaults, samples: 0 })).toBeUndefined()
  expect(tracePlot(raster, [], seed, defaults)).toBeUndefined()
})
