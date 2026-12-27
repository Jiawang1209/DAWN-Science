import { useEffect, useMemo, useState } from 'react'
import type { StudyMark, StudyPaper } from './types.js'
import { readOne, type MarkOwner } from './storage.js'
import { yieldToAnalysis } from './catalog.js'
import { message } from './common.js'

type Loading = { done: number; total: number; error?: string }
type Demand = { papers: StudyPaper[]; marks: MarkOwner[] }

/** Fetch only documents needed by the current feature. Never expose half a
 * selection to citation checks, extracted evidence, or AI prompts. */
export function useContent(
  rows: StudyPaper[],
  owners: MarkOwner[],
  ids: Set<string>,
  needMarks: boolean,
  active: () => boolean,
  needPapers = true,
) {
  const [cache, store] = useState(() => ({
    papers: new Map<StudyPaper, StudyPaper>(),
    marks: new Map<MarkOwner, StudyMark>(),
  }))
  const [progress, set] = useState<Loading>()
  const demand = useMemo<Demand>(
    () => ({
      papers: needPapers ? rows.filter((r) => ids.has(r.id) && r.deferred) : [],
      marks: needMarks ? owners.filter((m) => ids.has(m.paperId)) : [],
    }),
    [rows, owners, ids, needMarks, needPapers],
  )
  const missing = useMemo(
    () => ({
      papers: demand.papers.filter((p) => !cache.papers.has(p)),
      marks: demand.marks.filter((m) => !cache.marks.has(m)),
    }),
    [cache, demand],
  )
  const total = missing.papers.length + missing.marks.length
  useEffect(() => {
    if (!total && cache.papers.size === demand.papers.length && cache.marks.size === demand.marks.length) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      const papers = new Map<StudyPaper, StudyPaper>()
      const marks = new Map<MarkOwner, StudyMark>()
      for (const p of demand.papers) if (cache.papers.has(p)) papers.set(p, cache.papers.get(p)!)
      for (const m of demand.marks) if (cache.marks.has(m)) marks.set(m, cache.marks.get(m)!)
      if (total) set({ done: 0, total })
      let last = performance.now()
      let resumed = last
      for (let start = 0; start < total; start += 4) {
        if (performance.now() - resumed > 10) {
          await yieldToAnalysis(active, signal)
          resumed = performance.now()
        }
        await Promise.all(
          Array.from({ length: Math.min(4, total - start) }, async (_, i) => {
            const index = start + i
            const p = missing.papers[index]
            if (p) {
              const loaded = await readOne('papers', p.id)
              if (!loaded) throw Error('Missing paper: ' + p.title)
              papers.set(p, loaded)
            } else {
              const mark = missing.marks[index - missing.papers.length]!
              const loaded = await readOne('marks', mark.id)
              if (!loaded) throw Error('Missing annotation: ' + mark.id)
              marks.set(mark, loaded)
            }
          }),
        )
        signal.throwIfAborted()
        if (performance.now() - last > 150) {
          set({ done: Math.min(total, start + 4), total })
          last = performance.now()
        }
      }
      store({ papers, marks })
      set(undefined)
    }
    void load().catch((error) => {
      if (!signal.aborted) set({ done: 0, total, error: message(error) })
    })
    return () => controller.abort()
  }, [missing, demand, total, cache, active])
  return {
    papers: useMemo(
      () =>
        demand.papers.length && cache.papers.size
          ? rows.map((p) => (ids.has(p.id) ? (cache.papers.get(p) ?? p) : p))
          : rows,
      [rows, cache.papers, demand.papers, ids],
    ),
    marks: useMemo(
      () => demand.marks.flatMap((m) => cache.marks.get(m) ?? []).sort((a, b) => b.createdAt - a.createdAt),
      [demand.marks, cache.marks],
    ),
    loading: total ? (progress ?? { done: 0, total }) : undefined,
    // Preserve the reader and text selection during local edits. The row
    // object (not just the id) is a version token for in-flight IDB reads.
    rememberPaper(summary: StudyPaper, full: StudyPaper) {
      store((prev) => ({ ...prev, papers: new Map(prev.papers).set(summary, full) }))
    },
    rememberMark(owner: MarkOwner, full: StudyMark) {
      store((prev) => ({ ...prev, marks: new Map(prev.marks).set(owner, full) }))
    },
  }
}
