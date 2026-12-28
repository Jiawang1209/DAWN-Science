import { catalogRow, pageCount, withStoredText, yieldToAnalysis } from './catalog.js'
import type { DockDocument, DockRequest } from '../../protocol/literature-window.js'
import { indexText } from './model.js'
import type { StudyMark, StudyPaper } from './types.js'
import type { Material } from './model.js'

export interface Discussion {
  id: string
  turns: {
    question: string
    answer: string
    at: number
    // Existing records only contain the reply time and the full route label.
    askedAt?: number
    sources: Material[]
    coverage?: { searched: number; readable: number; matched: number }
    /** Only keep source identifiers, never a second copy of PDF image data. */
    imageLabels?: string[]
    model: string
    provider?: string
    providerName?: string
  }[]
}
type Tables = { papers: StudyPaper; marks: StudyMark; files: Blob; discussions: Discussion }
export type MarkOwner = Pick<StudyMark, 'id' | 'paperId'>
export interface Directory {
  papers: StudyPaper[]
  owners: MarkOwner[]
  total: number
}
const projections = { papers: 'catalog', marks: 'owners' } as const
const markOwner = ({ id, paperId }: StudyMark): MarkOwner => ({ id, paperId })
let opening: Promise<IDBDatabase> | undefined
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dawn-study-library', 2)
    request.onupgradeneeded = () => {
      // Never rewrite v1 documents, PDFs or annotations during an exclusive schema upgrade.
      for (const key of ['papers', 'marks', 'files', 'discussions', ...Object.values(projections)]) {
        if (!request.result.objectStoreNames.contains(key)) request.result.createObjectStore(key)
      }
    }
    request.onerror = () => {
      opening = undefined
      reject(request.error)
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        opening = undefined
      }
      resolve(db)
    }
  }))
}
function result<T>(query: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    query.onerror = () => reject(query.error)
    query.onsuccess = () => resolve(query.result)
  })
}

/** Only v1 records missing a projection need to be read. Each small transaction
 * is independently resumable if the window closes halfway through migration. */
function backfill(db: IDBDatabase, key: keyof typeof projections, ids: IDBValidKey[]) {
  return new Promise<(StudyPaper | MarkOwner)[]>((resolve, reject) => {
    const tx = db.transaction([key, projections[key]], 'readwrite')
    const rows: (StudyPaper | MarkOwner)[] = []
    tx.oncomplete = () => resolve(rows)
    tx.onabort = () => reject(tx.error ?? Error('Indexing failed'))
    for (const id of ids) {
      const get = tx.objectStore(key).get(id)
      get.onsuccess = () => {
        if (!get.result) return
        const row = key === 'papers' ? catalogRow(get.result) : markOwner(get.result)
        tx.objectStore(projections[key]).put(row, id)
        rows.push(row)
      }
    }
  })
}

export async function readDirectory(
  signal: AbortSignal,
  active: () => boolean,
  publish: (directory: Directory) => void,
) {
  const db = await database()
  const [paperCount, markCount] = await Promise.all([
    result(db.transaction('papers').objectStore('papers').count()),
    result(db.transaction('marks').objectStore('marks').count()),
  ])
  const directory: Directory = { papers: [], owners: [], total: paperCount + markCount }
  let lastPaint = -Infinity
  const append = (key: keyof typeof projections, rows: (StudyPaper | MarkOwner)[]) => {
    signal.throwIfAborted()
    if (key === 'papers') directory.papers.push(...(rows as StudyPaper[]))
    else directory.owners.push(...(rows as MarkOwner[]))
    // Coalesce React renders while still exposing the first page immediately.
    if (performance.now() - lastPaint > 250 || directory.papers.length + directory.owners.length === directory.total) {
      publish({ ...directory, papers: directory.papers.slice(), owners: directory.owners.slice() })
      lastPaint = performance.now()
    }
  }
  if (!directory.total) append('papers', [])
  for (const key of ['marks', 'papers'] as const) {
    const count = key === 'papers' ? paperCount : markCount
    if (!count) continue
    const store = projections[key]
    const seen = new Set<string>()
    while (seen.size < count) {
      signal.throwIfAborted()
      const rows: (StudyPaper | MarkOwner)[] = await result(
        db
          .transaction(store)
          .objectStore(store)
          .getAll(
            seen.size
              ? IDBKeyRange.lowerBound((key === 'papers' ? directory.papers : directory.owners).at(-1)!.id, true)
              : undefined,
            512,
          ),
      )
      if (rows.length) {
        for (const row of rows) seen.add(row.id)
        append(key, rows)
      }
      if (rows.length < 512) break
      if (seen.size < count) await yieldToAnalysis(active, signal)
    }
    if (seen.size === count) continue
    const missing = (await result(db.transaction(key).objectStore(key).getAllKeys())).filter(
      (id) => !seen.has(String(id)),
    )
    let resumed = performance.now()
    for (let i = 0; i < missing.length; i += 8) {
      if (performance.now() - resumed > 10) {
        await yieldToAnalysis(active, signal)
        resumed = performance.now()
      }
      signal.throwIfAborted()
      append(key, await backfill(db, key, missing.slice(i, i + 8)))
    }
  }
}
export async function readOne<K extends keyof Tables>(key: K, id: string) {
  const db = await database()
  return new Promise<Tables[K] | undefined>((resolve, reject) => {
    const query = db.transaction(key).objectStore(key).get(id)
    query.onerror = () => reject(query.error)
    query.onsuccess = () => resolve(query.result)
  })
}
/** Read only this paper and its marks. The directory already knows the
 * owner of every mark. Queries, crop previews and citation jumps omit the
 * owner list so they never read or transfer the reader's image notes. */
export async function readDockDocument(paperId: string, owners: MarkOwner[] | undefined, textOnly: boolean): Promise<DockDocument> {
  const db = await database()
  const stores = ['papers']
  if (owners) stores.push('marks')
  if (!textOnly) stores.push('files')
  const tx = db.transaction(stores)
  const marks = owners && tx.objectStore('marks')
  const [record, saved, blob] = await Promise.all([
    result<StudyPaper | undefined>(tx.objectStore('papers').get(paperId)),
    marks && owners
      ? Promise.all(owners.filter(m => m.paperId === paperId).map(m => result<StudyMark | undefined>(marks.get(m.id))))
      : Promise.resolve<(StudyMark | undefined)[]>([]),
    textOnly ? undefined : result<Blob | undefined>(tx.objectStore('files').get(paperId)),
  ])
  if (!record?.hasPdf || (!textOnly && !blob)) throw Error('本地文献库中未找到该版本的 PDF')
  // Do not copy other sessions' handoffs or prior parsing revisions.
  const { priorLayout, edits, transfers, ...paper } = record
  return {
    paper,
    marks: saved.filter((m): m is StudyMark => m?.paperId === paperId).sort((a,b) => b.createdAt - a.createdAt),
    pdf: blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array(0),
  }
}

/** Commit against the current IDB version in a single transaction. A second
 * window cannot overwrite an existing mark, or an intervening correction. */
export async function applyDockChange(request: Extract<DockRequest, {op:'save'|'text'}>) {
  const db = await database()
  return new Promise<StudyPaper | undefined>((resolve, reject) => {
    let updated: StudyPaper | undefined
    const adding = request.op === 'save'
    const tx = db.transaction(adding ? ['catalog','marks','owners'] : ['papers','catalog'], 'readwrite')
    tx.oncomplete = () => resolve(updated)
    tx.onabort = () => reject(tx.error ?? Error('保存文献标注失败'))
    const id = adding ? request.mark.paperId : request.paperId
    const get = tx.objectStore(adding ? 'catalog' : 'papers').get(id)
    get.onsuccess = () => {
      try {
        const paper: StudyPaper | undefined = get.result
        const page = adding ? request.mark.page : request.page
        if (!paper?.hasPdf || page < 1 || page > pageCount(paper)) throw Error('未找到文献原页')
        if (adding) {
          tx.objectStore('marks').add(request.mark, request.mark.id)
          tx.objectStore('owners').add(markOwner(request.mark), request.mark.id)
        } else {
          if (request.before !== undefined && paper.pages[page - 1]?.text !== request.before)
            throw Error('本页文字已经变化，请刷新后再校正')
          updated = indexText(paper, page, request.text, request.origin, request.ocr)
          tx.objectStore('papers').put(updated, id)
          tx.objectStore('catalog').put(catalogRow(updated), id)
        }
      } catch (error) {
        tx.abort()
        reject(error)
      }
    }
  })
}

/** Recheck each paper in the write transaction. A concurrent dock correction
 * invalidates the entire preview, including rows already queued for writing. */
export async function writeScreening(rows: StudyPaper[], revise: (current: StudyPaper) => StudyPaper) {
  const db = await database()
  return new Promise<StudyPaper[]>((resolve, reject) => {
    const tx = db.transaction(['papers', 'catalog'], 'readwrite')
    const changed: StudyPaper[] = []
    tx.onabort = () => reject(tx.error ?? Error('Screening aborted'))
    tx.oncomplete = () => resolve(changed)
    const papers = tx.objectStore('papers')
    for (const row of rows) {
      const query = papers.get(row.id)
      query.onsuccess = () => {
        try {
          const current = query.result as StudyPaper | undefined
          if (!current || current.modified !== row.modified ||
            JSON.stringify(row.decisions) !== JSON.stringify(current.decisions)) throw Error('Paper changed')
          const next = revise(current)
          changed.push(next)
          papers.put(next, row.id)
          tx.objectStore('catalog').put(catalogRow(next), row.id)
        } catch (cause) {
          tx.abort()
          reject(cause)
        }
      }
    }
  })
}

type Entry = { [K in keyof Tables]: [K, string, Tables[K] | null] }[keyof Tables]
/** PDF and its catalog record are one atomic operation. All writes originate in the sole study window. */
export async function writeRecords(entries: Entry[]) {
  if (!entries.length) return
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const stores = new Set<string>()
    for (const [key] of entries) {
      stores.add(key)
      if (key === 'papers' || key === 'marks') stores.add(projections[key])
    }
    const tx = db.transaction([...stores], 'readwrite')
    tx.onabort = () => reject(tx.error ?? new Error('Storage write aborted'))
    tx.oncomplete = () => resolve()
    try {
      for (const [key, id, row] of entries) {
        const store = tx.objectStore(key)
        if (row === null) {
          store.delete(id)
          if (key === 'papers' || key === 'marks') tx.objectStore(projections[key]).delete(id)
          continue
        }
        if (key === 'papers') {
          const index = tx.objectStore(projections.papers)
          if (row.deferred) {
            // A favorite, collection or metadata change must never replace the
            // indexed document with the empty pages array of a projection.
            const get = store.get(id)
            get.onsuccess = () => {
              try {
                const paper = withStoredText(row, get.result)
                store.put(paper, id)
                index.put(catalogRow(paper), id)
              } catch (error) {
                tx.abort()
                reject(error)
              }
            }
            continue
          }
          index.put(catalogRow(row), id)
        } else if (key === 'marks') tx.objectStore(projections.marks).put(markOwner(row), id)
        store.put(row, id)
      }
    } catch (error) {
      tx.abort()
      reject(error)
    }
  })
}
export function downloadText(file: string, mime: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const anchor = document.createElement('a')
  anchor.download = file
  anchor.href = url
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

/** Streaming consumers retain hits or derived records only. Stop when enough
 * evidence is found, and check cancellation after every uncancellable IDB read. */
export async function visitPapers(
  rows: StudyPaper[],
  signal: AbortSignal,
  active: () => boolean,
  visit: (paper: StudyPaper, row: StudyPaper) => boolean,
  progress: (done: number) => void = () => {},
) {
  let start = performance.now()
  for (let i = 0; i < rows.length; i++) {
    signal.throwIfAborted()
    const row = rows[i]!
    const paper = row.deferred ? await readOne('papers', row.id) : row
    signal.throwIfAborted()
    if (!paper) throw Error('Missing paper: ' + row.title)
    if (!visit(paper, row)) {
      progress(i + 1)
      return
    }
    if (performance.now() - start > 10 && i + 1 < rows.length) {
      progress(i + 1)
      await yieldToAnalysis(active, signal)
      start = performance.now()
    }
  }
  progress(rows.length)
}
