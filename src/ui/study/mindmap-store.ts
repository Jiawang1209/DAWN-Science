import { useEffect, useRef, useState } from 'react'
import { node, type ReadingMap } from './mindmap-model.js'
import { x } from './common.js'

const table = 'maps'
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dawn.study.mindmaps', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(table)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

/** Each editor has exactly one document. Writes acquire their transaction
 * synchronously, before a click on a citation can unmount this editor. */
export function useReadingMap(paperId: string, title: string) {
  const [nodes, setNodes] = useState<ReadingMap>()
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const database = useRef<IDBDatabase | undefined>(undefined)
  const lastWrite = useRef(0)
  const undo = useRef<ReadingMap[]>([])
  const redo = useRef<ReadingMap[]>([])
  const typing = useRef('')
  const current = useRef<ReadingMap>([])
  const warning = x('导图未能保存到本机。请先导出备份。', 'Could not save locally. Export a copy before leaving.')

  useEffect(() => {
    let closed = false
    const begin = async () => {
      const db = await open()
      if (closed) {
        db.close()
        return
      }
      database.current = db
      const saved = await new Promise<ReadingMap | undefined>((resolve, reject) => {
        const query = db.transaction(table).objectStore(table).get(paperId)
        query.onerror = () => reject(query.error)
        query.onsuccess = () => resolve(query.result)
      })
      if (closed) return
      current.current = saved?.length ? saved : [node(null, title)]
      setNodes(current.current)
    }
    void begin().catch(() => {
      if (closed) return
      database.current?.close()
      database.current = undefined
      current.current = [node(null, title)]
      setNodes(current.current)
      setProblem(warning)
    })
    return () => {
      closed = true
      lastWrite.current++
      database.current?.close()
      database.current = undefined
    }
  }, [paperId])

  function store(next: ReadingMap) {
    current.current = next
    setNodes(next)
    const db = database.current
    if (!db) return
    const token = ++lastWrite.current
    const finish = (ok: boolean) => {
      if (lastWrite.current !== token) return
      setSaving(false)
      setProblem(ok ? '' : warning)
    }
    try {
      const tx = db.transaction(table, 'readwrite')
      tx.oncomplete = () => finish(true)
      tx.onabort = () => finish(false)
      tx.objectStore(table).put(next, paperId)
      setSaving(true)
    } catch {
      finish(false)
    }
  }
  function edit(next: ReadingMap, input = '') {
    if (next === current.current) return
    if (!input || typing.current !== input) {
      undo.current.push(current.current)
      if (undo.current.length > 40) undo.current.shift()
    }
    typing.current = input
    redo.current = []
    store(next)
  }
  const travel = (backward: boolean) => {
    const next = (backward ? undo : redo).current.pop()
    if (!next) return
    const to = backward ? redo : undo
    to.current.push(current.current)
    typing.current = ''
    store(next)
  }
  return {
    nodes,
    edit,
    problem,
    saving,
    canUndo: undo.current.length > 0,
    canRedo: redo.current.length > 0,
    travel,
    endTyping: () => {
      typing.current = ''
    },
  }
}
