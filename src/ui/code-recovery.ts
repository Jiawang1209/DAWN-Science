import type { CodeEditorStore, CodeDocument } from './state/code-editor.js'
import { t } from './i18n/index.js'

type Draft = { key: string; scope: string; name: string; language: string; text: string; at: number }
const owner = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : ''
const piece = 1048576
const maxLength = 4 * piece
type StoredDraft = Draft | (Omit<Draft, 'text'> & {chunks:string[]})
function encode(draft:Draft):StoredDraft {
  if (draft.text.length <= piece) return draft
  const {text,...meta} = draft
  const chunks:string[] = []
  for (let i=0;i<text.length;i+=piece) chunks.push(text.slice(i,i+piece))
  return {...meta,chunks}
}
function decode(row:StoredDraft):Draft {
  if ('text' in row) return row
  const {chunks,...meta}=row
  return {...meta,text:chunks.join('')}
}
const ttl = 7 * 86400000
let database: Promise<IDBDatabase> | undefined
function open() {
  if (database) return database
  database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dawn-code-recovery', 1)
    request.onupgradeneeded = () => {
      const drafts = request.result.createObjectStore('drafts', { keyPath: 'key' })
      drafts.createIndex('scope', 'scope')
      drafts.createIndex('at', 'at')
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const old = db
        .transaction('drafts', 'readwrite')
        .objectStore('drafts')
        .index('at')
        .openCursor(IDBKeyRange.upperBound(Date.now() - ttl))
      old.onsuccess = () => {
        const c = old.result
        if (c) {
          c.delete()
          c.continue()
        }
      }
      db.onversionchange = () => { db.close(); database = undefined }
      db.onclose = () => { database = undefined }
      resolve(db)
    }
  }).catch(error => { database = undefined; throw error })
  return database
}

export async function recoverable(scope: string): Promise<Draft[]> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const read = db.transaction('drafts').objectStore('drafts').index('scope').getAll(scope)
    read.onsuccess = () =>
      resolve(
        (read.result as StoredDraft[])
          .filter((r) => r.at > Date.now() - ttl && !r.key.startsWith(owner + ':'))
          .map(decode)
          .sort((a, b) => b.at - a.at),
      )
    read.onerror = () => reject(read.error)
  })
}
export async function discardRecovery(key: string) {
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite')
    tx.objectStore('drafts').delete(key)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

/** One key per window and document. Never replace an earlier window's recovery copy. */
export function watchDrafts(store: CodeEditorStore, fail: (why: string) => void) {
  if (typeof indexedDB === 'undefined' || !owner) return
  const pending = new Map<string, CodeDocument>()
  const warned = new Set<string>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const failure = () => fail(t("无法写入本机恢复副本，请手动保存脚本"))
  let previous = store.$documents.get()
  function flush(id: string) {
    clearTimeout(timers.get(id))
    timers.delete(id)
    const d = pending.get(id)
    pending.delete(id)
    if (!d) return
    if (d.text !== d.savedText && d.text.length > maxLength) {
      if (!warned.has(id)) fail(t("草稿超出本机恢复上限，已有副本不会更新，请在草稿版本中导出当前草稿"))
      warned.add(id)
      return
    }
    const key = owner + ':' + id
    void open()
      .then((db) => {
        const tx = db.transaction('drafts', 'readwrite')
        tx.onabort = failure
        const drafts = tx.objectStore('drafts')
        if (d.text === d.savedText) drafts.delete(key)
        else drafts.put(encode({
            key,
            scope: d.scope.key,
            name: d.path ?? d.draftPath ?? '',
            language: d.language,
            text: d.text,
            at: Date.now(),
          }))
      })
      .catch(failure)
  }
  const stop = store.$documents.listen((docs) => {
    for (const d of Object.values(docs)) {
      if (d.scope.owner.connectionId || !d.scope.sessionId || d.scope.kind !== 'native') continue
      const old = previous[d.id]
      if (!old || (old.text === d.text && old.savedText === d.savedText && old.draftPath === d.draftPath)) continue
      if (d.text.length <= maxLength) warned.delete(d.id)
      if (warned.has(d.id) && d.text !== d.savedText) continue
      pending.set(d.id, d)
      if (d.text === d.savedText) flush(d.id)
      else if (!timers.has(d.id))
        timers.set(
          d.id,
          setTimeout(() => flush(d.id), 600),
        )
    }
    previous = docs
  })
  const all = () => {
    for (const id of pending.keys()) flush(id)
  }
  window.addEventListener('pagehide', all)
  return () => {
    stop()
    all()
    window.removeEventListener('pagehide', all)
  }
}
