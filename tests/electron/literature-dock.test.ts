import { describe, expect, it, vi } from 'vitest'
import { callDock, dockInbox, dockLifetime } from '../../src/electron/literature-dock.js'
import { receiveProject, sendProject } from '../../src/electron/literature-stream.js'
import { literatureDock } from '../../src/electron/literature-safety.js'
import type { DockDocument, DockRequest } from '../../src/protocol/literature-window.js'
import type { StudyMark } from '../../src/protocol/study-document.js'

const paperId = 'a'.repeat(64)
const source = {
  projectPapers: { id: crypto.randomUUID(), key: '0'.repeat(16), label: 'sample', files: [{ name: 'plot.pdf' }] },
}
const project = { op: 'project', source } as const
const read = { op: 'read', paperId, textOnly: false } as const
const mark: StudyMark = {
  id: crypto.randomUUID(),
  paperId,
  page: 1,
  createdAt: 42,
  text: 'Soil carbon',
  kind: 'highlight',
  rects: [[0, 0.1, 0.3, 1]],
}
const save = { op: 'save', mark } as const

describe('workbench and study window protocol', () => {
  it('retires a background window only after the reader and all independent operations are idle', () => {
    vi.useFakeTimers()
    try {
      const retire = vi.fn()
      const window = dockLifetime(retire)
      const batch = window.start()
      const write = window.start()
      window.finish(batch)
      window.finish(batch)
      vi.advanceTimersByTime(5000)
      expect(retire).not.toHaveBeenCalled()
      window.reading(true)
      window.finish(write)
      vi.advanceTimersByTime(5000)
      expect(retire).not.toHaveBeenCalled()
      window.reading(false)
      vi.advanceTimersByTime(1499)
      const jump = window.start()
      vi.advanceTimersByTime(2000)
      expect(retire).not.toHaveBeenCalled()
      window.finish(jump)
      vi.advanceTimersByTime(1500)
      expect(retire).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('never automatically closes a promoted library window, including across navigation', () => {
    vi.useFakeTimers()
    try {
      const retire = vi.fn()
      const window = dockLifetime(retire)
      window.finish(window.start())
      vi.advanceTimersByTime(1400)
      window.promote()
      window.reload()
      window.reading(false)
      window.finish(window.start())
      vi.advanceTimersByTime(10000)
      expect(retire).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not retire the study renderer if the client disconnects during a mark commit', async () => {
    const inbox = dockInbox()
    const release = vi.fn()
    const settled = vi.fn()
    let commit!: () => void
    inbox.bind(() => new Promise<void>((done) => { commit = done }), vi.fn())
    const receipt = callDock<void>((request, [port]) => inbox.receive(port!, request, release, settled), save)
    receipt.cancel()
    await expect(receipt.done).rejects.toThrow('已停止')
    await vi.waitFor(() => expect(release).toHaveBeenCalledOnce())
    expect(settled).not.toHaveBeenCalled()
    commit()
    await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
  })

  it('settles a cancelled cold request without starting its writer on mount', async () => {
    const inbox = dockInbox()
    const settled = vi.fn()
    const write = vi.fn(async () => {})
    const receipt = callDock<void>((request, [port]) => inbox.receive(port!, request, undefined, settled), save)
    receipt.cancel()
    await expect(receipt.done).rejects.toThrow('已停止')
    await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
    inbox.bind(write, vi.fn())
    expect(write).not.toHaveBeenCalled()
  })

  it('rejects extraneous paths, non-PNG images, malformed highlights and invalid text edits', () => {
    const text = { op: 'text', paperId, page: 1, text: 'Soil', before: '', origin: 'edited' }
    for (const request of [project, read, save, text, { ...read, paperId: crypto.randomUUID() }])
      expect(literatureDock.safeParse(request).success).toBe(true)
    for (const request of [
      { ...project, source: { ...source, path: '/private/field.pdf' } },
      { ...read, paperId: '/private/field.pdf' },
      { ...read, scope: 'full' },
      { ...text, page: 0 },
      { ...text, origin: 'native' },
      { ...text, ocr: { engine: 'system', lines: [{ text: 'incomplete' }] } },
      { ...save, mark: { ...mark, image: 'https://example.com/image.png' } },
      { ...save, mark: { ...mark, rects: [[0, 1, 0.3, 0.1]] } },
      { ...save, mark: { ...mark, op: 'delete' } },
    ])
      expect(literatureDock.safeParse(request).success).toBe(false)
  })

  it('waits for a cold workspace and transfers exactly the requested document', async () => {
    const inbox = dockInbox()
    const waiting = callDock<DockDocument>((request, [reply]) => inbox.receive(reply!, request), read)
    const doc: DockDocument = {
      paper: {
        id: paperId,
        title: 'Field',
        authors: '',
        year: '',
        doi: '',
        abstract: '',
        tags: [],
        pages: [],
        hasPdf: true,
        createdAt: 42,
        modified: 42,
      },
      marks: [mark],
      pdf: new Uint8Array([37, 80, 68, 70]),
    }
    const receive = vi.fn(async () => doc)
    expect(inbox.watched.has(paperId)).toBe(false)
    inbox.bind(receive, vi.fn())
    const data = await waiting.done
    expect(receive).toHaveBeenCalledExactlyOnceWith(read, expect.any(Function))
    expect([...data.pdf]).toEqual([37, 80, 68, 70])
    expect(data.marks).toEqual([mark])
    expect(inbox.watched.has(paperId)).toBe(true)
    expect(doc.pdf.byteLength).toBe(0)
  })

  it('keeps the receipt alive after the last PDF block until the parser commits', async () => {
    const inbox = dockInbox()
    const channel = new MessageChannel()
    const stream = sendProject(channel.port1, 1, async () => ({ data: 'JVBERg==', end: true }))
    let received!: ReturnType<typeof receiveProject>
    let commit!: () => void
    const barrier = new Promise<void>((resolve) => {
      commit = resolve
    })
    const post = (request: DockRequest, [response, bytes]: MessagePort[]) => {
      received = receiveProject(bytes!, 1, () => {})
      inbox.receive(response!, request, received.cancel)
    }
    inbox.bind(async () => {
      await received.pull()
      await barrier
      return [paperId]
    }, vi.fn())
    const receipt = callDock<string[]>(post, project, channel.port2)
    const finish = vi.fn()
    void receipt.done.then(finish)
    await stream.done
    expect(finish).not.toHaveBeenCalled()
    commit()
    expect(await receipt.done).toEqual([paperId])
  })

  it('cancels an in-progress parse even after the byte stream was released', async () => {
    const inbox = dockInbox()
    const abort = vi.fn()
    const reader = vi.fn(() => new Promise<void>(() => {}))
    inbox.bind(reader, abort)
    const release = vi.fn()
    const receipt = callDock((request, [reply]) => inbox.receive(reply!, request, release), project)
    expect(reader).toHaveBeenCalledOnce()
    receipt.cancel()
    await expect(receipt.done).rejects.toThrow('已停止')
    await vi.waitFor(() => expect(abort).toHaveBeenCalledExactlyOnceWith(source.projectPapers.id))
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('surfaces a storage conflict and revokes a request when the library closes', async () => {
    const inbox = dockInbox()
    inbox.bind(async () => {
      throw Error('本页文字已经变化')
    }, vi.fn())
    const stale = callDock<void>((request, [reply]) => inbox.receive(reply!, request), save)
    await expect(stale.done).rejects.toThrow('本页文字已经变化')
    const closed = callDock<void>((_, [reply]) => reply!.close(), save)
    await expect(closed.done).rejects.toThrow('关闭')
  })
})

it('reclaims an idle bulk importer early but never races readers, writes or promotion', () => {
  vi.useFakeTimers()
  try {
    const retire = vi.fn()
    const service = dockLifetime(retire)
    const batch = service.start(true)
    const write = service.start()
    service.finish(batch)
    vi.advanceTimersByTime(3000)
    expect(retire).not.toHaveBeenCalled()
    service.finish(write)
    vi.advanceTimersByTime(50)
    service.reading(true)
    vi.advanceTimersByTime(3000)
    expect(retire).not.toHaveBeenCalled()
    service.reading(false)
    vi.advanceTimersByTime(60)
    expect(retire).toHaveBeenCalledOnce()
    const promoted = dockLifetime(retire)
    promoted.finish(promoted.start(true))
    promoted.promote()
    vi.advanceTimersByTime(3000)
    expect(retire).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})
