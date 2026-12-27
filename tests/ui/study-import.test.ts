import { File as NodeFile } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { prepareImport } from '../../src/ui/study/parse.js'
import { openStudyDocument } from '../../src/ui/study/reader-document.js'

const calls = vi.hoisted(() => ({ start: vi.fn(), worker: vi.fn(), terminate: vi.fn() }))
vi.mock('pdfjs-dist', () => ({ OPS: {}, PDFWorker: { create: calls.worker }, getDocument: calls.start }))
vi.mock('pdfjs-dist/build/pdf.worker.mjs?worker', () => ({
  default: class {
    terminate() {
      calls.terminate()
    }
  },
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('crypto', webcrypto)
  vi.spyOn(document, 'baseURI', 'get').mockReturnValue('file:///fixture/dist/ui/study.html')
  calls.worker.mockImplementation(() => ({ destroy() {} }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const sample = () => new NodeFile(['abc'], 'study.pdf') as unknown as File

it('uses the original digest for deduplication and creates no worker for a reused or cancelled PDF', async () => {
  const source = sample()
  const read = vi.spyOn(source, 'arrayBuffer')
  const controller = new AbortController()
  const prepared = await prepareImport(source, controller.signal)
  expect(prepared.hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  controller.abort()
  await expect(prepared.parse(async () => {})).rejects.toThrow()
  expect(read).toHaveBeenCalledOnce()
  expect(calls.worker).not.toHaveBeenCalled()
})

it('reuses the private digest buffer and preserves glyph decoding across document cache cleanup', async () => {
  const source = sample()
  const read = vi.spyOn(source, 'arrayBuffer')
  const pageCleanup = vi.fn()
  let loaded = false
  const operatorList = vi.fn(async () => {
    loaded = true
    return { fnArray: [], argsArray: [] }
  })
  const cleanup = vi.fn(async () => {
    loaded = false
  })
  const pdf = {
    numPages: 33,
    getMetadata: async () => ({}),
    cleanup,
    getPage: async () => ({
      getTextContent: async () => ({
        items: [{ str: '=', width: 5, height: 10, fontName: 'f1', transform: [10, 0, 0, 10, 310, 420] }],
      }),
      commonObjs: { has: () => loaded, get: () => ({ name: 'AdvP4C4E51' }) },
      getOperatorList: operatorList,
      getViewport: () => ({ width: 620, height: 840, transform: [1, 0, 0, -1, 0, 840] }),
      cleanup: pageCleanup,
    }),
  }
  calls.start.mockImplementation(() => ({ promise: Promise.resolve(pdf), destroy: async () => {} }))
  const { parse, hash } = await prepareImport(source, new AbortController().signal)
  const paper = await parse(async () => {})
  expect(paper.fingerprint).toBe(hash)
  expect(paper.pages).toHaveLength(33)
  expect(paper.pages[0]!.text).toBe('/')
  expect(paper.pages.at(-1)!.text).toBe('/')
  expect(pageCleanup).toHaveBeenCalledTimes(33)
  expect(cleanup).toHaveBeenCalledOnce()
  expect(operatorList).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenCalledOnce()
  const first = calls.start.mock.calls[0]![0]
  expect(first.data.buffer).toBe(await read.mock.results[0]!.value)
  expect(first).toMatchObject({ fontExtraProperties: true, maxImageSize: 0 })
  expect(calls.terminate).toHaveBeenCalledOnce()

  // Visible panes also use extended fonts. They must still decode images.
  const pane = new AbortController()
  await openStudyDocument(source, pane.signal, true)
  expect(calls.start.mock.calls[1]![0]).not.toHaveProperty('maxImageSize')
  pane.abort()
})
