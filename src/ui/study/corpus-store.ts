import { yieldToAnalysis } from './catalog.js'
import { getDocument, PDFWorker } from 'pdfjs-dist'
import WorkerPort from 'pdfjs-dist/build/pdf.worker.mjs?worker'
import { fingerprint, parsePDF } from './parse.js'
import { pageFilter, possible, locatePage, searchForm } from './corpus-index.js'

type Entry = {
  id: string
  name: string
  title: string
  doi: string
  year: string
  authors: string
  count: number
  readable: number
  size: number
  at: number
}
export type Match = Entry & { page?: number; context?: string }
type Stored = { entry: Entry; pages: string[]; bits: Uint8Array; blob: Blob }
const stores = ['records', 'pages', 'filters', 'blobs']
export function connectCorpus() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('dawn-study-corpus', 1)
    open.onupgradeneeded = () => {
      for (const key of stores) open.result.createObjectStore(key)
    }
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      open.result.onversionchange = () => open.result.close()
      resolve(open.result)
    }
  })
}
function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export function getRecords(db: IDBDatabase): Promise<Entry[]> {
  return request(db.transaction('records').objectStore('records').getAll()).then((rows) =>
    rows.sort((a, b) => b.at - a.at),
  )
}
function transaction(db: IDBDatabase, update: (tx: IDBTransaction) => void) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Storage aborted'))
    try {
      update(tx)
    } catch (e) {
      tx.abort()
      reject(e)
    }
  })
}
export const removeRecord = (db: IDBDatabase, id: string) =>
  transaction(db, (tx) => {
    for (const key of stores) tx.objectStore(key).delete(id)
  })
function save(db: IDBDatabase, rows: Stored[]) {
  return transaction(db, (tx) => {
    for (const { entry, pages, bits, blob } of rows) {
      tx.objectStore('records').put(entry, entry.id)
      tx.objectStore('pages').put(pages, entry.id)
      tx.objectStore('filters').put(bits, entry.id)
      tx.objectStore('blobs').put(blob, entry.id)
    }
  })
}
export async function fromRecord(db: IDBDatabase, row: Entry) {
  const blob: Blob | undefined = await request(db.transaction('blobs').objectStore('blobs').get(row.id))
  if (!blob || (await fingerprint(blob)) !== row.id) throw Error('PDF not available or changed. Reimport the original.')
  return new File([blob], row.name, { type: 'application/pdf' })
}
async function batch<T>(db: IDBDatabase, key: string, rows: Entry[]) {
  const table = db.transaction(key).objectStore(key)
  return Promise.all(rows.map((row) => request<T>(table.get(row.id))))
}
export async function corpusSearch(
  db: IDBDatabase,
  all: Entry[],
  value: string,
  signal: AbortSignal,
  tick: (n: number) => void,
  active: () => boolean = () => false,
) {
  const needle = searchForm(value)
  if (!needle) return all
  const hits: Match[] = []
  let at = 0
  while (at < all.length) {
    if (active()) await yieldToAnalysis(active, signal)
    signal.throwIfAborted()
    const rows = all.slice(at, at + 128)
    const bits = await batch<Uint8Array>(db, 'filters', rows)
    const candidates = rows.filter((entry, i) => possible(bits[i]!, needle))
    const pageMatches = new Map<string, ReturnType<typeof locatePage>>()
    // Keep large documents bounded, even for a one-character query.
    for (let j = 0; j < candidates.length; j += 6) {
      signal.throwIfAborted()
      const part = candidates.slice(j, j + 6)
      const contents = await batch<string[]>(db, 'pages', part)
      part.forEach((row, i) => pageMatches.set(row.id, locatePage(contents[i]!, needle)))
    }
    for (const row of rows) {
      const hit = pageMatches.get(row.id)
      if (hit) hits.push({ ...row, ...hit })
      else if (searchForm([row.title, row.name, row.authors, row.year, row.doi].join(' ')).includes(needle))
        hits.push(row)
    }
    at += rows.length
    tick(at)
  }
  return hits
}

export type ImportStats = { done: number; added: number; skipped: number; failed: number; errors: string[] }
export async function ingestCorpus(
  db: IDBDatabase,
  items: File[],
  signal: AbortSignal,
  onProgress: (state: ImportStats) => void,
  pause: () => boolean,
  active: () => boolean = () => false,
) {
  const seen = new Set((await getRecords(db)).map((row) => row.id))
  const state: ImportStats = { done: 0, added: 0, skipped: 0, failed: 0, errors: [] }
  let buffer: Stored[] = [],
    bufferSize = 0
  const flush = async () => {
    if (!buffer.length) return
    await save(db, buffer)
    state.added += buffer.length
    buffer = []
    bufferSize = 0
  }
  const pauseIfNeeded = async () => {
    signal.throwIfAborted()
    if (active()) await yieldToAnalysis(active, signal)
    if (!pause()) return
    await flush()
    while (pause() && !signal.aborted) await new Promise((r) => setTimeout(r, 100))
    signal.throwIfAborted()
  }
  // One PDF.js worker per sequential batch, never reused by the active reader.
  const port = new WorkerPort()
  const worker = PDFWorker.create({ port })
  const assets = new URL('./pdf-assets/', document.baseURI).href
  let task: ReturnType<typeof getDocument> | undefined
  const stop = () => {
    void task?.destroy().catch(() => {})
  }
  signal.addEventListener('abort', stop, { once: true })
  const load = async (file: Blob, job: AbortSignal) => {
    const data = new Uint8Array(await file.arrayBuffer())
    job.throwIfAborted()
    task = getDocument({
      data,
      worker,
      useWasm: false,
      useWorkerFetch: false,
      fontExtraProperties: true,
      cMapUrl: assets + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: assets + 'standard_fonts/',
      wasmUrl: assets + 'wasm/',
    })
    return task.promise
  }
  try {
    for (const file of items) {
      await pauseIfNeeded()
      try {
        const id = await fingerprint(file)
        if (seen.has(id)) {
          state.skipped++
          continue
        }
        // Store a durable copy, not a File handle pointing to the user's original.
        const blob = new Blob([await file.arrayBuffer()], { type: 'application/pdf' })
        const p = await parsePDF(blob, id, file.name, pauseIfNeeded, signal, load)
        signal.throwIfAborted()
        const pages = p.pages.map((page) => page.text)
        const entry = {
          id,
          name: file.name,
          title: p.title,
          authors: p.authors,
          year: p.year,
          doi: p.doi,
          count: pages.length,
          readable: pages.filter((s) => s.trim()).length,
          size: blob.size,
          at: Date.now(),
        }
        buffer.push({ entry, pages, bits: pageFilter(pages), blob })
        bufferSize += blob.size + pages.reduce((s, page) => s + page.length * 2, 0)
        seen.add(id)
      } catch (error) {
        if (signal.aborted) break
        state.failed++
        if (state.errors.length < 30) state.errors.push(file.name + ' · ' + String(error).slice(0, 280))
      } finally {
        await task?.destroy().catch(() => {})
        task = undefined
        if (!signal.aborted) state.done++
        if (state.done % 10 === 0) onProgress({ ...state })
      }
      if (buffer.length >= 24 || bufferSize > 8 * 1024 * 1024) await flush()
    }
  } catch (e) {
    if (!signal.aborted) throw e
  } finally {
    signal.removeEventListener('abort', stop)
    worker.destroy()
    port.terminate()
  }
  await flush()
  onProgress({ ...state })
  return state
}
