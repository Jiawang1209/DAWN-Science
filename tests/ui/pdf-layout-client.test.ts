import {expect, it, vi} from 'vitest'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import {PdfLayoutClient} from '../../src/ui/pdf-layout-client.js'

const post = vi.hoisted(() => vi.fn())
vi.mock('../../src/ui/pdf-layout-worker.ts?worker', () => ({
  default: class {
    postMessage = post
    terminate() {}
  },
}))

it('rejects a page closed during text extraction without posting to a terminated worker', async () => {
  const client = new PdfLayoutClient(() => false)
  const cleanup = vi.fn()
  const doc = {getPage: async () => ({
    getTextContent: async () => {
      client.close()
      return {items: []}
    },
    getViewport: () => ({}),
    cleanup,
  })} as unknown as PDFDocumentProxy
  await expect(client.page(doc, 1, new AbortController().signal)).rejects.toThrow('closed')
  expect(post).not.toHaveBeenCalled()
  expect(cleanup).toHaveBeenCalledOnce()
})
