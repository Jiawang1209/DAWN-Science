import { describe, expect, it, vi } from 'vitest'
import { createKernelActivity } from '../../src/electron/kernel-activity.js'

describe('literature scheduling during workbench kernel runs', () => {
  it('remains busy while an older run is still pending in another language or session', async () => {
    const activity = createKernelActivity()
    const notify = vi.fn()
    const reader = activity.bind(notify)
    reader.connect()
    const slow = Promise.withResolvers<number>()
    const r = activity.track(() => {
      expect(notify).toHaveBeenLastCalledWith(true, true, false)
      return slow.promise
    })
    reader.setWorkbenchBusy(true)
    const python = activity.track(async () => 42)
    await expect(python).resolves.toBe(42)
    reader.setWorkbenchBusy(false)
    expect(notify.mock.calls).toEqual([
      [false, false, false],
      [true, true, false],
    ])
    slow.resolve(11)
    await expect(r).resolves.toBe(11)
    expect(notify.mock.calls).toEqual([
      [false, false, false],
      [true, true, false],
      [false, false, false],
    ])
  })

  it('reports kernel transitions even when the conversation itself remains busy', async () => {
    const activity = createKernelActivity()
    const notify = vi.fn()
    const reader = activity.bind(notify)
    reader.connect()
    reader.setWorkbenchBusy(true)
    reader.setWorkbenchBusy(true)
    await activity.track(async () => undefined)
    reader.setWorkbenchBusy(false)
    expect(notify.mock.calls).toEqual([
      [false, false, false],
      [true, false, false],
      [true, true, false],
      [true, false, false],
      [false, false, false],
    ])
  })

  it('synchronises late or reloaded readers and stops sending as soon as a window closes', async () => {
    const activity = createKernelActivity()
    const notify = vi.fn()
    const reader = activity.bind(notify)
    const slow = Promise.withResolvers<void>()
    const run = activity.track(() => slow.promise)
    expect(notify).not.toHaveBeenCalled()
    reader.connect()
    reader.setWorkbenchBusy(true)
    reader.connect()
    reader.disconnect()
    slow.resolve()
    await run
    expect(notify.mock.calls).toEqual([
      [true, true, false],
      [true, true, false],
    ])
    reader.connect()
    expect(notify).toHaveBeenLastCalledWith(false, false, false)
  })

  it('keeps activity received during a cold load without pushing to an unready reader', () => {
    const notify = vi.fn()
    const reader = createKernelActivity().bind(notify)
    reader.setWorkbenchBusy(true)
    expect(notify).not.toHaveBeenCalled()
    reader.connect()
    expect(notify).toHaveBeenLastCalledWith(true, false, false)
    reader.disconnect()
    reader.connect()
    expect(notify).toHaveBeenLastCalledWith(false, false, false)
  })

  it('preserves execution results and failures if a notification races a window close', async () => {
    const activity = createKernelActivity()
    activity
      .bind(() => {
        throw Error('window closed')
      })
      .connect()
    const notify = vi.fn()
    activity.bind(notify).connect()
    await expect(activity.track(async () => 19)).resolves.toBe(19)
    const failure = Error('kernel stopped')
    await expect(activity.track(() => Promise.reject(failure))).rejects.toBe(failure)
    await expect(
      activity.track(() => {
        throw failure
      }),
    ).rejects.toBe(failure)
    expect(notify.mock.calls).toEqual([
      [false, false, false],
      [true, true, false],
      [false, false, false],
      [true, true, false],
      [false, false, false],
      [true, true, false],
      [false, false, false],
    ])
  })
})
