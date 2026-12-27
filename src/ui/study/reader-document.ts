import { getDocument, PDFWorker, type PDFDocumentProxy } from 'pdfjs-dist'
import { dockWorkers } from './dock-worker.js'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?worker'

// The dock has one active reader. Its successor waits only for *that*
// reader to retire. Import jobs use their own signals, never this queue.
let retiringDock: Promise<void> | undefined
const retiringImports = new WeakMap<AbortSignal, Promise<void>>()
export function studyDocumentCleanup(signal: AbortSignal): Promise<void> {
  return retiringImports.get(signal) ?? Promise.resolve()
}

/**
 * Each document has exclusive use of a worker. Aborting the caller's
 * signal closes it even while PDF.js is still streaming the first page.
 * Blob.arrayBuffer() returns a private copy that PDF.js can transfer.
 */
export async function openStudyDocument(
  blob: Pick<Blob, 'arrayBuffer'>,
  signal: AbortSignal,
  fontExtraProperties = false,
  importData?: ArrayBuffer,
  inDock = false,
): Promise<PDFDocumentProxy> {
  signal.throwIfAborted()
  if (inDock && retiringDock) {
    await retiringDock
    signal.throwIfAborted()
  }
  // The import path transfers the private bytes already used for hashing.
  // Reading, cropping and OCR always open the full original independently.
  const bytes = importData ?? (await blob.arrayBuffer())
  signal.throwIfAborted()
  const assets = new URL('./pdf-assets/', document.baseURI).href
  const shelf = inDock ? dockWorkers() : undefined
  const size = bytes.byteLength
  const prior = shelf?.take(size)
  const port = prior?.port ?? new PdfWorker()
  let opened = false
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
    if (!task) return release()
    if (!inDock && !importData) {
      void task.destroy().then(release, release)
      return
    }
    // A slow or corrupt page must not block a new tab indefinitely. Let
    // PDF.js clear pending renders and fonts, then retire the private port.
    const loading = task
    const done = new Promise<void>((resolve) => {
      let released = false
      const finish = (clean = false) => {
        if (released) return
        released = true
        clearTimeout(timer)
        try {
          // PDF.js only destroys its own auto-created worker. An explicit
          // worker is reusable after successful transport teardown, never
          // after failed loading, interrupted setup, rejection, or timeout.
          if (clean && opened && shelf && worker) {
            shelf.release({ port, worker, uses: (prior?.uses ?? 0) + 1, bytes: (prior?.bytes ?? 0) + size })
          } else release()
        } finally {
          resolve()
        }
      }
      const timer = setTimeout(() => finish(), 250)
      try {
        void loading.destroy().then(
          () => finish(true),
          () => finish(),
        )
      } catch {
        finish()
      }
    })
    if (inDock) {
      retiringDock = done
      void done.then(() => {
        if (retiringDock === done) retiringDock = undefined
      })
    } else retiringImports.set(signal, done)
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    worker = prior?.worker ?? PDFWorker.create(importData ? { port, verbosity: 0 } : { port })
    task = getDocument({
      worker,
      fontExtraProperties,
      // Equation rules and embedded glyph names require the operator list,
      // but never its decoded image bitmaps. Keep this out of rendered panes.
      ...(importData ? { maxImageSize: 0 } : {}),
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
    opened = true
    return doc
  } catch (error) {
    close()
    throw error
  }
}
