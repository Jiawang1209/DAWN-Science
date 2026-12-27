import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { pythonPressure } from '../../src/electron/python-pressure.js'
import { createKernelActivity } from '../../src/electron/kernel-activity.js'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('uses CPU deltas and hysteresis, and resets the sample after a counter fault or core count change', () => {
  let idle = 0,
    total = 0,
    count = 10
  const read = vi.fn(() => ({ idle, total, count }))
  const changed = vi.fn()
  const pressure = pythonPressure(changed, read)
  const tick = (busy: number) => {
    idle += 100 - busy
    total += 100
    vi.advanceTimersByTime(500)
  }
  pressure.watch(true)
  pressure.watch(true)
  expect(read).toHaveBeenCalledOnce()
  tick(55)
  expect(pressure.high()).toBe(false)
  tick(75)
  tick(50)
  expect(pressure.high()).toBe(true)
  tick(39)
  expect(pressure.high()).toBe(false)
  expect(changed).toHaveBeenCalledTimes(2)
  count = 4
  tick(90)
  expect(pressure.high()).toBe(false)
  tick(90)
  expect(pressure.high()).toBe(true)
  read.mockImplementationOnce(() => {
    throw Error('no counters')
  })
  tick(85)
  expect(pressure.high()).toBe(false)
  tick(85)
  expect(pressure.high()).toBe(false)
  tick(85)
  expect(pressure.high()).toBe(true)
  pressure.watch(false)
  expect(pressure.high()).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})

it('only polls while both a literature window and at least one local Python task are present', async () => {
  const activity = createKernelActivity()
  const send = vi.fn()
  const reader = activity.bind(send)
  activity.localPython('a', true)
  activity.localPython('a', true)
  expect(vi.getTimerCount()).toBe(0)
  reader.connect()
  expect(send).toHaveBeenLastCalledWith(true, true, false)
  activity.localPython('b', true)
  activity.localPython('a', false)
  expect(vi.getTimerCount()).toBe(1)
  reader.disconnect()
  expect(vi.getTimerCount()).toBe(0)
  reader.connect()
  expect(vi.getTimerCount()).toBe(1)
  const slow = Promise.withResolvers<number>()
  const r = activity.track(() => slow.promise)
  activity.localPython('b', false)
  expect(vi.getTimerCount()).toBe(0)
  expect(send).toHaveBeenLastCalledWith(true, true, false)
  slow.resolve(37)
  expect(await r).toBe(37)
  expect(send).toHaveBeenLastCalledWith(false, false, false)
})
