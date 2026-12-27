import { describe, expect, it, vi } from 'vitest'
import { sendProject, receiveProject } from '../../src/electron/literature-stream.js'

describe('project PDF transfer', () => {
  const packet = { data: 'JVBERg==', end: true }
  it('allows a single pending pull, transfers the selected count only, and discards extra fields', async () => {
    const { port1, port2 } = new MessageChannel()
    const read = vi.fn(async () => ({ ...packet, path: '/private/example.pdf' }))
    const release = vi.fn()
    const host = sendProject(port1, 2, read)
    const study = receiveProject(port2, 2, release)
    expect(read).not.toHaveBeenCalled()
    const first = study.pull()
    await expect(study.pull()).rejects.toThrow()
    expect(await first).toEqual(packet)
    expect(read).toHaveBeenCalledTimes(1)
    expect(await study.pull()).toEqual(packet)
    await host.done
    await expect(study.pull()).rejects.toThrow()
    expect(read).toHaveBeenCalledTimes(2)
    expect(release).toHaveBeenCalledTimes(1)
  })
  it('stops the other end on cancellation while a read is pending', async () => {
    const { port1, port2 } = new MessageChannel()
    const read = vi.fn(() => new Promise<typeof packet>(() => {}))
    const host = sendProject(port1, 1, read)
    const study = receiveProject(port2, 1, () => {})
    const pending = study.pull()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    study.cancel()
    await expect(pending).rejects.toThrow()
    await expect(host.done).rejects.toThrow()
  })
  it('rejects nonaligned blocks and never echoes private host read errors to the study window', async () => {
    for (const read of [
      async () => ({ ...packet, end: false }),
      async () => { throw Error('/private/field/paper.pdf') },
    ]) {
      const { port1, port2 } = new MessageChannel()
      const host = sendProject(port1, 1, read)
      const study = receiveProject(port2, 1, () => {})
      await Promise.all([
        expect(study.pull()).rejects.toThrow('项目文献传输已停止'),
        expect(host.done).rejects.toThrow(),
      ])
    }
  })
  it('revokes an unused port after an idle timeout without reading anything', async () => {
    vi.useFakeTimers()
    try {
      const { port1, port2 } = new MessageChannel()
      const read = vi.fn(async () => packet)
      const host = sendProject(port1, 1, read)
      vi.advanceTimersByTime(301_000)
      await expect(host.done).rejects.toThrow('超时')
      expect(read).not.toHaveBeenCalled()
      port2.close()
    } finally {
      vi.useRealTimers()
    }
  })
})
