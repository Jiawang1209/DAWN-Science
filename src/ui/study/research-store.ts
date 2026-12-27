import { useEffect, useRef, useState } from 'react'
import { entries } from './discover.js'
import { blankResearch, dueWatches, updateWatch, type ResearchState } from './research-model.js'
import { message, x } from './common.js'

// A separate database keeps existing document, annotation and review schemas intact.
const stateKey = 'personal'
let opening: Promise<IDBDatabase> | undefined
function connect() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('dawn-study-research', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('state')
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        db.close()
        opening = undefined
      }
      resolve(db)
    }
    req.onerror = () => {
      opening = undefined
      reject(req.error)
    }
  }))
}
export type EditResearch = (change: (state: ResearchState) => ResearchState) => void
export function useResearch() {
  const [state, set] = useState<ResearchState>()
  const [error, fail] = useState('')
  const [checking, status] = useState('')
  const [saved, save] = useState(true)
  const latest = useRef<ResearchState | undefined>(undefined)
  const inFlight = useRef('')
  const version = useRef(0)
  useEffect(() => {
    let live = true
    void connect()
      .then((db) => {
        const req = db.transaction('state').objectStore('state').get(stateKey)
        req.onsuccess = () => {
          if (live) {
            latest.current = req.result ?? blankResearch()
            set(latest.current)
          }
        }
        req.onerror = () => fail(message(req.error))
      })
      .catch((e) => fail(message(e)))
    return () => {
      live = false
    }
  }, [])
  const edit: EditResearch = (fn) => {
    if (!latest.current) return
    const next = fn(latest.current)
    if (next === latest.current) return
    latest.current = next
    set(next)
    const current = ++version.current
    save(false)
    void connect()
      .then((db) => {
        if (version.current !== current) return
        const tx = db.transaction('state', 'readwrite')
        tx.oncomplete = () => {
          if (version.current === current) {
            save(true)
            fail('')
          }
        }
        tx.onabort = () => fail(message(tx.error ?? x('保存失败', 'Save failed')))
        tx.objectStore('state').put(next, stateKey)
      })
      .catch((e) => fail(message(e)))
  }
  async function check(id: string, scheduled = false) {
    const watch = latest.current?.watches.find((w) => w.id === id)
    if (!watch || inFlight.current || !window.literature || (scheduled && !watch.daily)) return
    inFlight.current = id
    status(id)
    edit((s) => ({ ...s, watches: s.watches.map((w) => (w.id === id ? { ...w, attempted: Date.now() } : w)) }))
    try {
      const report = await window.literature.search(watch.source, watch.query, false)
      edit((s) => ({
        ...s,
        watches: s.watches.map((w) => (w.id === id ? updateWatch(w, entries(report), report.total, Date.now()) : w)),
      }))
    } catch (e) {
      edit((s) => ({ ...s, watches: s.watches.map((w) => (w.id === id ? { ...w, error: message(e) } : w)) }))
    } finally {
      inFlight.current = ''
      status('')
    }
  }
  // No background daemon. No request until a person explicitly opts in per query.
  const subscribed = !!state?.watches.some((w) => w.daily)
  useEffect(() => {
    if (!subscribed) return
    const tick = () => {
      const due = dueWatches(latest.current?.watches ?? [], Date.now())[0]
      if (due) void check(due.id, true)
    }
    const first = setTimeout(tick, 5000)
    const timer = setInterval(tick, 60000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [subscribed])
  return { state, edit, check, checking, saved, error }
}
export type ResearchAccess = ReturnType<typeof useResearch>
