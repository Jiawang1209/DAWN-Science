import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Blob as NodeBlob } from "node:buffer"

const calls=vi.hoisted(()=>({terminate:vi.fn(),create:vi.fn(),destroy:vi.fn(),document:vi.fn(),stop:vi.fn()}))
vi.mock("pdfjs-dist",()=>({PDFWorker:{create:calls.create},getDocument:calls.document}))
vi.mock("pdfjs-dist/build/pdf.worker.mjs?worker",()=>({default:class{terminate(){calls.terminate()}}}))
import { openStudyDocument } from "../../src/ui/study/reader-document.js"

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
