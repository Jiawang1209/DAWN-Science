import { getDocument, PDFWorker, type PDFDocumentProxy } from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?worker'

/**
 * Every open pane or one-off import owns one worker. Aborting the caller's
 * signal closes it even while PDF.js is still streaming the first page.
 * Blob.arrayBuffer() returns a private copy that PDF.js can transfer.
 */
export async function openStudyDocument(
  blob: Blob,
  signal: AbortSignal,
  fontExtraProperties = false,
): Promise<PDFDocumentProxy> {
  signal.throwIfAborted()
  const bytes = await blob.arrayBuffer()
  signal.throwIfAborted()
  const assets = new URL('./pdf-assets/', document.baseURI).href
  const port = new PdfWorker()
  let worker: PDFWorker | undefined
  let task: ReturnType<typeof getDocument> | undefined
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', close)
    const release = () => {
      try {
        worker?.destroy()
      } finally {
        port.terminate()
      }
    }
    if (task) void task.destroy().then(release, release)
    else release()
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    worker = PDFWorker.create({ port })
    task = getDocument({
      worker,
      fontExtraProperties,
      data: new Uint8Array(bytes),
      useWasm: false,
      useWorkerFetch: false,
      cMapUrl: assets + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: assets + 'standard_fonts/',
      wasmUrl: assets + 'wasm/',
    })
    const doc = await task.promise
    signal.throwIfAborted()
    return doc
  } catch (error) {
    close()
    throw error
  }
}
