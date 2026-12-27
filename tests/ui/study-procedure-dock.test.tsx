import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { emptyPaper } from '../../src/ui/study/model.js'
import { ProcedurePanel } from '../../src/ui/study/procedure-panel.js'
import { extractProcedure, type ProcedurePaper, type Procedure } from '../../src/ui/study/procedure.js'

const workers = vi.hoisted(() => {
  class WorkerProbe {
    terminate = vi.fn()
    postMessage = vi.fn<(paper: ProcedurePaper) => void>()
    onmessage!: (e: { data: Procedure | null }) => void
    onerror!: () => void
    constructor() {
      instances.push(this)
    }
  }
  const instances: WorkerProbe[] = []
  return { instances, WorkerProbe }
})
vi.mock('../../src/ui/study/procedure.worker.ts?worker', () => ({ default: workers.WorkerProbe }))

const paper = {
  ...emptyPaper('id', 'Wetlands'),
  pages: Array.from({ length: 50 }, (_, i) => ({
    page: i + 1,
    origin: 'native' as const,
    native: 'old unverified text',
    text: 'Methods\n\nWe sampled 20 permanent plots. We used a random forest model to predict aboveground biomass from soil moisture.',
  })),
  transfers: [{ project: 'private-project', session: 'other-session', page: 1, at: 1, kind: 'pin' as const }],
}
const actions = { onJump: vi.fn(), onApply: vi.fn() }
afterEach(() => {
  cleanup()
  workers.instances.length = 0
  vi.unstubAllGlobals()
})

it('isolates long scans in the dock, cancels superseded work and discards late replies', () => {
  vi.stubGlobal('Worker', workers.WorkerProbe)
  const { rerender, unmount } = render(<ProcedurePanel inDock paper={paper} {...actions} />)
  const first = workers.instances[0]!
  const request = first.postMessage.mock.calls[0]![0]
  expect(Object.keys(request).sort()).toEqual(['abstract', 'id', 'pages'])
  expect(request.pages[0]).not.toHaveProperty('native')
  expect(extractProcedure(request)).toEqual(extractProcedure(paper))
  rerender(<ProcedurePanel inDock paper={{ ...paper, progress: 'reading' }} {...actions} />)
  expect(workers.instances).toHaveLength(1)
  const next = { ...paper, pages: paper.pages.slice(0, -1) }
  rerender(<ProcedurePanel inDock paper={next} {...actions} />)
  expect(first.terminate).toHaveBeenCalledTimes(1)
  act(() => first.onmessage({ data: null }))
  expect(screen.queryByRole('alert')).toBeNull()
  const second = workers.instances[1]!
  act(() => second.onmessage({ data: extractProcedure(next) }))
  expect(second.terminate).toHaveBeenCalledTimes(1)
  expect(document.querySelector('.study-procedure')).toBeTruthy()
  rerender(<ProcedurePanel inDock paper={paper} {...actions} />)
  unmount()
  expect(workers.instances[2]!.terminate).toHaveBeenCalledTimes(1)
})

it('keeps short papers and the independent reader inline, and recovers from a worker error', () => {
  vi.stubGlobal('Worker', workers.WorkerProbe)
  const { rerender } = render(<ProcedurePanel paper={paper} {...actions} />)
  rerender(<ProcedurePanel inDock paper={{ ...paper, pages: paper.pages.slice(0, 1) }} {...actions} />)
  expect(workers.instances).toHaveLength(0)
  rerender(<ProcedurePanel inDock paper={paper} {...actions} />)
  act(() => workers.instances[0]!.onerror())
  expect(workers.instances[0]!.terminate).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: /重试|retry/i }))
  expect(workers.instances).toHaveLength(2)
  expect(screen.queryByRole('alert')).toBeNull()
})
