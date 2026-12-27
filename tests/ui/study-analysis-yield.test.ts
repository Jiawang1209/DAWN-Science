import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { studyActivity } from '../../src/ui/study/analysis-yield.js'
import { dockPdf } from '../../src/ui/study/dock-pdf.js'

beforeEach(() => vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] }))
afterEach(() => vi.useRealTimers())

it('backs off proportionally between expensive pages without starving a batch or taxing its first paper', async () => {
  const activity = studyActivity()
  const step = activity.job(new AbortController().signal)
  activity.update(true, true)
  const progress = vi.fn()
  await vi.advanceTimersByTimeAsync(35)
  const first = step(true).then(progress)
  await vi.advanceTimersByTimeAsync(64)
  await first
  await vi.advanceTimersByTimeAsync(35)
  const heavy = step(false).then(progress)
  await vi.advanceTimersByTimeAsync(199)
  expect(progress).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  await heavy
  const light = step(false).then(progress)
  await vi.advanceTimersByTimeAsync(100)
  await light
  expect(progress).toHaveBeenCalledTimes(3)
})

it('wakes a sleeping import when the kernels finish and keeps the usual chat-only yield', async () => {
  const activity = studyActivity()
  activity.update(true, true)
  const step = activity.job(new AbortController().signal)
  const waiting = step(false)
  activity.update(true, false)
  await waiting
  expect(vi.getTimerCount()).toBe(0)
  expect(activity.active()).toBe(true)
  const chat = step(true)
  await vi.advanceTimersByTimeAsync(24)
  await chat
  activity.update(false)
  const idle = step(false)
  await vi.advanceTimersByTimeAsync(0)
  await idle
  expect(activity.active()).toBe(false)
})

it('cancels a wait without starting another page', async () => {
  const activity = studyActivity()
  activity.update(true, true)
  const c = new AbortController()
  const waiting = activity.job(c.signal)(false)
  c.abort()
  await expect(waiting).rejects.toThrow()
  expect(vi.getTimerCount()).toBe(0)
})

it('hands a private buffer to one reader and reloads only for another open', async () => {
  const bytes = new Uint8Array([4, 5, 6])
  const reload = vi.fn(async () => new Uint8Array([0, 4, 5, 6, 0]).subarray(1, 4))
  const source = dockPdf(bytes, reload)
  expect(await source.arrayBuffer()).toBe(bytes.buffer)
  expect(reload).not.toHaveBeenCalled()
  expect(new Uint8Array(await source.arrayBuffer())).toEqual(bytes)
  expect(reload).toHaveBeenCalledOnce()
})

it('gives a saturated Python job more time only for the bulk queue and wakes on recovery', async () => {
  const activity = studyActivity()
  const step = activity.job(new AbortController().signal)
  activity.update(true, true, true)
  const first = step(true)
  await vi.advanceTimersByTimeAsync(24)
  await first
  const progress = vi.fn()
  const waiting = step(false).then(progress)
  await vi.advanceTimersByTimeAsync(249)
  expect(progress).not.toHaveBeenCalled()
  activity.update(true, true, false)
  await waiting
  expect(vi.getTimerCount()).toBe(0)
  expect(activity.active()).toBe(true)
  const normal = step(false)
  await vi.advanceTimersByTimeAsync(100)
  await normal
  activity.update(true, true, true)
  await vi.advanceTimersByTimeAsync(200)
  const bounded = step(false)
  await vi.advanceTimersByTimeAsync(500)
  await bounded
})
