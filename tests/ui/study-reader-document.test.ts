import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Blob as NodeBlob } from "node:buffer"

const calls=vi.hoisted(()=>({terminate:vi.fn(),create:vi.fn(),destroy:vi.fn(),document:vi.fn(),stop:vi.fn()}))
vi.mock("pdfjs-dist",()=>({PDFWorker:{create:calls.create},getDocument:calls.document}))
vi.mock("pdfjs-dist/build/pdf.worker.mjs?worker",()=>({default:class{terminate(){calls.terminate()}}}))
import { mountDockWorkers } from '../../src/ui/study/dock-worker.js'
import { openStudyDocument, studyDocumentCleanup } from "../../src/ui/study/reader-document.js"

const pdf = new NodeBlob(["test"]) as unknown as Blob
beforeEach(()=>{
  vi.clearAllMocks()
  vi.spyOn(document,"baseURI","get").mockReturnValue("file:///fixture/dist/ui/study.html")
  calls.create.mockImplementation(()=>({destroy:calls.destroy}))
  calls.document.mockImplementation(()=>({promise:Promise.resolve({numPages:1}),destroy:calls.stop.mockResolvedValue(undefined)}))
})
afterEach(()=>{vi.restoreAllMocks()})

it("a cancelled import does not start a PDF worker",async()=>{
  const cancel = new AbortController()
  const pending = openStudyDocument(pdf,cancel.signal)
  cancel.abort()
  await expect(pending).rejects.toThrow()
  expect(calls.create).not.toHaveBeenCalled()
})
it("each paper owns an isolated worker and aborting one pane only releases that pane",async()=>{
  const a = new AbortController(), b = new AbortController()
  await Promise.all([openStudyDocument(pdf,a.signal),openStudyDocument(pdf,b.signal)])
  expect(calls.create).toHaveBeenCalledTimes(2)
  expect(calls.document.mock.calls[0]![0].data.buffer).not.toBe(calls.document.mock.calls[1]![0].data.buffer)
  a.abort()
  await Promise.resolve()
  expect(calls.terminate).toHaveBeenCalledOnce()
  b.abort()
  await Promise.resolve()
  expect(calls.terminate).toHaveBeenCalledTimes(2)
  expect(calls.destroy).toHaveBeenCalledTimes(2)
  expect(calls.stop).toHaveBeenCalledTimes(2)
})
it("releases the underlying worker on corrupt input",async()=>{
  calls.document.mockImplementationOnce(()=>({promise:Promise.reject(Error("corrupt")),destroy:async()=>{throw Error("cleanup")}}))
  const cancel = new AbortController()
  await expect(openStudyDocument(pdf,cancel.signal)).rejects.toThrow("corrupt")
  cancel.abort()
  expect(calls.destroy).toHaveBeenCalledOnce()
  expect(calls.terminate).toHaveBeenCalledOnce()
})

function holdFirstCleanup() {
  let release!: () => void
  const waiting = new Promise<void>((resolve) => { release = resolve })
  calls.document.mockImplementationOnce(() => ({ promise: Promise.resolve({ numPages: 1 }), destroy: () => waiting }))
  return release
}

it("waits for the previous dock worker, skipping intermediate tabs without reading their bytes", async () => {
  const release = holdFirstCleanup()
  const first = new AbortController()
  await openStudyDocument(pdf, first.signal, true, undefined, true)
  first.abort()
  const bytes = vi.spyOn(pdf, "arrayBuffer")
  const middle = new AbortController(), last = new AbortController()
  const skipped = openStudyDocument(pdf, middle.signal, true, undefined, true)
  middle.abort()
  const active = openStudyDocument(pdf, last.signal, true, undefined, true)
  await Promise.resolve()
  expect(bytes).not.toHaveBeenCalled()
  release()
  await expect(skipped).rejects.toThrow()
  await active
  expect(bytes).toHaveBeenCalledOnce()
  expect(calls.terminate).toHaveBeenCalledOnce()
  expect(calls.create).toHaveBeenCalledTimes(2)
  last.abort()
  await Promise.resolve()
})

it("bounds a hung dock cleanup without blocking the standalone reader or terminating twice", async () => {
  vi.useFakeTimers()
  try {
    const release = holdFirstCleanup()
    const old = new AbortController(), next = new AbortController(), standalone = new AbortController()
    await openStudyDocument(pdf, old.signal, true, undefined, true)
    old.abort()
    const queued = openStudyDocument(pdf, next.signal, true, undefined, true)
    await openStudyDocument(pdf, standalone.signal)
    expect(calls.create).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(250)
    await queued
    expect(calls.create).toHaveBeenCalledTimes(3)
    expect(calls.terminate).toHaveBeenCalledOnce()
    release()
    await Promise.resolve()
    expect(calls.terminate).toHaveBeenCalledOnce()
    next.abort()
    standalone.abort()
    await Promise.resolve()
    expect(calls.terminate).toHaveBeenCalledTimes(3)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it("lets a sequential importer await only the document it just aborted", async () => {
  const release = holdFirstCleanup()
  const controller = new AbortController()
  await openStudyDocument(pdf, controller.signal, true, new ArrayBuffer(4))
  controller.abort()
  const closed = studyDocumentCleanup(controller.signal)
  await studyDocumentCleanup(new AbortController().signal)
  expect(calls.terminate).not.toHaveBeenCalled()
  release()
  await closed
  expect(calls.terminate).toHaveBeenCalledOnce()
})

it('hands off only a fully destroyed document worker and evicts on use count, idle, and shelf changes', async () => {
  vi.useFakeTimers()
  const unmount = mountDockWorkers()
  try {
    for (let i = 0; i < 6; i++) {
      const c = new AbortController()
      await openStudyDocument(pdf, c.signal, true, undefined, true)
      expect(calls.create).toHaveBeenCalledTimes(i < 5 ? 1 : 2)
      c.abort()
      await vi.advanceTimersByTimeAsync(0)
      expect(calls.stop).toHaveBeenCalledTimes(i + 1)
    }
    expect(calls.terminate).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(500)
    expect(calls.terminate).toHaveBeenCalledTimes(2)
    const c = new AbortController()
    await openStudyDocument(pdf, c.signal, true, undefined, true)
    c.abort()
    unmount()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.terminate).toHaveBeenCalledTimes(3)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    unmount()
    vi.useRealTimers()
  }
})

it('never pools a failed or timed-out transport, or a worker from a previous project', async () => {
  vi.useFakeTimers()
  const unmount = mountDockWorkers()
  const old = new AbortController()
  const release = holdFirstCleanup()
  let end = () => {}
  try {
    await openStudyDocument(pdf, old.signal, true, undefined, true)
    old.abort()
    end = mountDockWorkers()
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.terminate).toHaveBeenCalledOnce()
    const late = holdFirstCleanup()
    const c = new AbortController()
    await openStudyDocument(pdf, c.signal, true, undefined, true)
    c.abort()
    await vi.advanceTimersByTimeAsync(250)
    late()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.terminate).toHaveBeenCalledTimes(2)
    calls.document.mockImplementationOnce(() => ({
      promise: Promise.resolve({ numPages: 1 }),
      destroy: async () => {
        throw Error('cleanup')
      },
    }))
    const d = new AbortController()
    await openStudyDocument(pdf, d.signal, true, undefined, true)
    d.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.terminate).toHaveBeenCalledTimes(3)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    unmount()
    end()
    vi.useRealTimers()
  }
})
