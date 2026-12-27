import { useEffect, useRef, useState } from 'react'
import { $lang } from '../i18n/index.js'
import type { StudySynthesisProps } from './types.js'
import { createLedger, type Ledger, type Source } from './synthesis-model.js'

export const label = (zh: string, en: string) => ($lang.get() === 'en' ? en : zh)
type Edit = (fn: (current: Ledger) => Ledger) => void
export type SynthesisPageProps = StudySynthesisProps & {
  ledger: Ledger
  edit: Edit
  sources: Map<string, Source>
  english: boolean
}
const items = 'topics'
function openLedger(name: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(items)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** One writer in the standalone study window. IndexedDB serializes transactions
 * on this object store, including reads immediately after jumping to a source. */
export function useTopicRecord<T extends object>(name: string, topic: string, initial: () => T) {
  const [ledger, setLedger] = useState<T>()
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const current = useRef<T | undefined>(undefined)
  const connection = useRef<IDBDatabase | undefined>(undefined)
  useEffect(() => {
    let closed = false
    const load = async () => {
      const db = await openLedger(name)
      if (closed) {
        db.close()
        return
      }
      connection.current = db
      const value = await new Promise<T | undefined>((resolve, reject) => {
        const req = db.transaction(items).objectStore(items).get(topic)
        req.onerror = () => reject(req.error)
        req.onsuccess = () => resolve(req.result)
      })
      if (closed) return
      current.current = value ?? initial()
      setLedger(current.current)
    }
    void load().catch(() => {
      if (closed) return
      connection.current?.close()
      connection.current = undefined
      setProblem(
        label(
          '无法读取本地记录。当前修改仅在本页有效，请导出保存。',
          'Local storage unavailable. Export before leaving this page.',
        ),
      )
      current.current = initial()
      setLedger(current.current)
    })
    return () => {
      closed = true
      connection.current?.close()
      connection.current = undefined
    }
  }, [topic, name])
  const edit = (change: (current: T) => T) => {
    if (!current.current) return
    const next = change(current.current)
    if (next === current.current) return
    current.current = next
    setLedger(next)
    if (!connection.current) return
    const failure = () => {
      setProblem(label('本地保存失败，请导出后再离开。', 'Changes could not be saved. Export before leaving.'))
      setSaving(false)
    }
    try {
      setSaving(true)
      const tx = connection.current.transaction(items, 'readwrite')
      tx.onabort = failure
      tx.oncomplete = () => {
        if (current.current === next) {
          setSaving(false)
          setProblem('')
        }
      }
      tx.objectStore(items).put(next, topic)
    } catch {
      failure()
    }
  }
  return { ledger, edit, problem, saving }
}

export function useLedger(topic: string) {
  return useTopicRecord('dawn.study.synthesis.v1', topic, () => createLedger($lang.get() === 'en'))
}
