import { useEffect, useState } from 'react'
import { message } from './common.js'
import { yieldToAnalysis } from './catalog.js'
import { readOne, type MarkOwner } from './storage.js'
import type { StudyPaper } from './types.js'

type Hit = { page: number; snippet: string; note?: { id: string; anchor: string } }
type Scan = {
  key: string
  rows: StudyPaper[]
  owners: MarkOwner[] | undefined
  hits: Map<string, Hit[]>
  done: number
  total: number
  error?: string
}

/** Search deferred text only on explicit input. Retain short excerpts, never
 * an entire library of page layouts, OCR data, or prior revisions. */
export function useTextSearch(rows: StudyPaper[], query: string, active: () => boolean, owners?: MarkOwner[]) {
  const key = query.trim().toLowerCase()
  const [scan, update] = useState<Scan>()
  useEffect(() => {
    if (!key) {
      update(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const hits = new Map<string, Hit[]>()
    const targets: (StudyPaper | MarkOwner)[] = rows.filter((p) => p.deferred?.pages)
    if (owners) for (const owner of owners) targets.push(owner)
    let done = 0
    const report = (error?: string) => {
      if (!signal.aborted)
        update({ key, rows, owners, hits: new Map(hits), done, total: targets.length, ...(error ? { error } : {}) })
    }
    const run = async () => {
      let last = performance.now()
      let resumed = last
      for (let start = 0; start < targets.length; start += 4) {
        if (performance.now() - resumed > 10) {
          await yieldToAnalysis(active, signal)
          resumed = performance.now()
        }
        await Promise.all(
          targets.slice(start, start + 4).map(async (row) => {
            if ('paperId' in row) {
              const mark = await readOne('marks', row.id)
              signal.throwIfAborted()
              done++
              if (!mark || mark.paperId !== row.paperId) return
              const text = [mark.note, mark.text].filter(Boolean).join(' · ')
              const at = text.toLowerCase().indexOf(key)
              if (at < 0) return
              const results = hits.get(mark.paperId) ?? []
              if (results.filter(h => h.note).length < 8) {
                hits.set(mark.paperId, [...results, {
                  page: mark.page, snippet: text.slice(Math.max(0, at - 36), at + 70),
                  note: { id: row.id, anchor: mark.image ? '' : mark.text.slice(0, 300) },
                }])
              }
              return
            }
            const full = await readOne('papers', row.id)
            signal.throwIfAborted()
            if (!full) throw Error('Missing paper: ' + row.title)
            const found: Hit[] = []
            for (const pg of full.pages) {
              const at = pg.text.toLowerCase().indexOf(key)
              if (at >= 0) found.push({ page: pg.page, snippet: pg.text.slice(Math.max(0, at - 36), at + 70) })
              if (found.length === 12) break
            }
            if (found.length) hits.set(row.id, [...found, ...(hits.get(row.id) ?? [])])
            done++
          }),
        )
        if (performance.now() - last > 200) {
          report()
          last = performance.now()
        }
      }
      report()
    }
    if (!targets.length) return
    const timer = setTimeout(() => {
      void run().catch((e) => report(message(e)))
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, rows, active, owners])
  const current = scan?.key === key && scan.rows === rows && owners === scan.owners ? scan : undefined
  return {
    hits: current?.hits,
    pending: !!key && (current ? !current.error && current.done < current.total : !!owners?.length || rows.some((p) => p.deferred?.pages)),
    scan: current,
  }
}
