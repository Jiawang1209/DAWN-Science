import type { StudyMark, StudyPaper } from './types.js'
import type { Material } from './model.js'

export interface Discussion {
  id: string
  turns: { question: string; answer: string; at: number; sources: Material[]; model: string }[]
}
type Tables = { papers: StudyPaper; marks: StudyMark; files: Blob; discussions: Discussion }
let opening: Promise<IDBDatabase> | undefined
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dawn-study-library', 1)
    request.onupgradeneeded = () => {
      for (const key of ['papers', 'marks', 'files', 'discussions']) request.result.createObjectStore(key)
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
export async function readAll<K extends Exclude<keyof Tables, 'files' | 'discussions'>>(key: K) {
  const db = await database()
  return new Promise<Tables[K][]>((resolve, reject) => {
    const query = db.transaction(key).objectStore(key).getAll()
    query.onerror = () => reject(query.error)
    query.onsuccess = () => resolve(query.result)
  })
}
export async function readOne<K extends keyof Tables>(key: K, id: string) {
  const db = await database()
  return new Promise<Tables[K] | undefined>((resolve, reject) => {
    const query = db.transaction(key).objectStore(key).get(id)
    query.onerror = () => reject(query.error)
    query.onsuccess = () => resolve(query.result)
  })
}
type Entry = { [K in keyof Tables]: [K, string, Tables[K] | null] }[keyof Tables]
/** PDF and its catalog record are one atomic operation. All writes originate in the sole study window. */
export async function writeRecords(entries: Entry[]) {
  if (!entries.length) return
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction([...new Set(entries.map((row) => row[0]))], 'readwrite')
    tx.onabort = () => reject(tx.error ?? new Error('Storage write aborted'))
    tx.oncomplete = () => resolve()
    try {
      for (const [key, id, row] of entries) {
        const store = tx.objectStore(key)
        if (row === null) store.delete(id)
        else store.put(row, id)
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
