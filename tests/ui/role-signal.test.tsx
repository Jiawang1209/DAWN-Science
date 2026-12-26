import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TeamSnapshotSchema, type TeamSnapshot } from '../../src/protocol/events.js'
import { stageContract, type PipelineStage } from '../../src/protocol/science-pipeline.js'
import type { RunOverview } from '../../src/protocol/run-overview.js'
import { selectCollaborationOutcome } from '../../src/ui/collaboration-outcome.js'
import { RoleSignal } from '../../src/ui/role-signal.js'
import { setActiveSessionId } from '../../src/ui/state/view.js'
import { setItems } from '../../src/ui/state/transcript.js'

const owner = 'research'
const route = { provider: 'deepseek', model: 'deepseek-chat' }
const input = { path: 'input.csv', bytes: 22, sha256: 'a'.repeat(64) }
const output = (revised: boolean) => ({ path: 'mean.csv', bytes: 12, sha256: (revised ? 'c' : 'b').repeat(64) })
const stages = ['check', 'analyze', 'review'] as const
const teamId = (key: string) => 'plan_' + key.repeat(24)

// Feed the actual outcome selector and handoff projection. A correction changes
// the file identity and requires its own independent review before delivery.
function task(stage: PipelineStage, revised = false) {
  const id = stage + (revised ? '_r1' : '')
  const review = stage === 'review', rejected = review && !revised
  const contract = stageContract({ inputs: [input.path], outputs: ['mean.csv'], requireExecution: true }, stage)
  const data = review
    ? { kind: 'review', reviewedPaths: ['mean.csv'], verdict: revised ? 'pass' : 'revise',
      findings: revised ? [] : ['Denominator includes missing observations'] }
    : stage === 'check' ? { kind: 'data-summary', rows: 3, columns: [], issues: [] }
    : { kind: 'model-metrics', method: 'mean', metrics: { mean: revised ? 15 : 10 }, caveats: [] }
  return {
    id, assignee: stage, subject: id, createdAt: 1, updatedAt: revised ? 7 : 4,
    status: rejected ? 'failed' : 'completed', attempt: 1, attemptId: 'attempt-' + id, contract,
    dependencies: review ? [revised ? 'analyze_r1' : 'analyze'] : stage === 'check' ? [] : ['check'],
    receipt: {
      version: 1, state: rejected ? 'blocked' : 'accepted', summary: id, deliverables: [],
      versions: { version: 1, inputs: review ? [output(revised)] : [input], outputs: stage === 'analyze' ? [output(revised)] : [] },
      result: { summary: id, blockers: [], deliverables: [], data,
        execution: { state: 'completed', note: id }, verification: { state: 'reviewed', note: id } },
    },
  }
}

function team(key = 'a') {
  const id = teamId(key)
  return TeamSnapshotSchema.parse({
    id, name: 'Science', goal: 'Mean', captainSessionId: owner, createdAt: 1, taskSeq: 5, messages: [],
    members: stages.map(name => ({ name, agent: name, ...route, status: 'idle', sessionDir: name, joinedAt: 1, turns: 0 })),
    approvedPlan: {
      version: 1, owner, teamId: id, planId: key, planVersion: 1, markdownHash: 'd'.repeat(64), externalInputs: [input],
      reviewCycle: { version: 1, checkTaskId: 'check', analyzeTaskId: 'analyze', reviewTaskId: 'review', maxRevisions: 1 },
      tasks: stages.map(stage => ({ taskId: stage, memberName: stage, planTaskId: stage, review: stage === 'review' })),
    },
    tasks: [task('check'), task('analyze'), task('review'), task('analyze', true), task('review', true)],
  })
}

function running(index: 3 | 4, status: 'in_progress' | 'claimed' | 'pending' = 'in_progress') {
  const result = team()
  result.tasks.slice(index).forEach((current, offset) => {
    current.status = offset ? 'pending' : status
    delete current.receipt
    if (current.status === 'pending') {
      current.attempt = 0
      delete current.attemptId
    }
  })
  return result
}

function signal(current: TeamSnapshot, source: RunOverview['source'] = 'live', ownerSessionId = owner) {
  const snapshot: RunOverview = { ownerSessionId, source, team: current, runs: [] }
  return <RoleSignal snapshot={snapshot} team={current} outcome={selectCollaborationOutcome(snapshot)}/>
}

const graph = () => document.querySelector<HTMLElement>('section.role-signal')
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const tick = (ms = 1800) => act(() => { vi.advanceTimersByTime(ms) })
const expectStep = (mode: string, step: number, kind: string) => {
  const node = graph()
  expect(node?.dataset.mode).toBe(mode)
  expect(node?.dataset.step).toBe(String(step))
  expect(node?.dataset.kind).toBe(kind)
  const steps = node!.querySelectorAll('.signal-steps button')
  expect(steps[step - 1]?.getAttribute('aria-current')).toBe('step')
  expect(node!.querySelectorAll('.signal-steps [aria-current="step"]')).toHaveLength(1)
}
const stageRows = () => [...graph()!.querySelectorAll<HTMLButtonElement>('.signal-stages button.signal-stage-row')]
const expectStage = (selected: number, count: number) => {
  const rows = stageRows()
  expect(rows).toHaveLength(count)
  expect(rows.flatMap((row, i) => row.getAttribute('aria-current') === 'step' ? [i + 1] : [])).toEqual([selected])
}
const expectDirection = (source: string, target: string) => {
  expect(graph()?.querySelector<HTMLElement>('[data-point="sender"]')?.dataset.role).toBe(source)
  expect(graph()?.querySelector<HTMLElement>('[data-point="receiver"]')?.dataset.role).toBe(target)
}
const workerPoints = () => [...graph()!.querySelectorAll<HTMLElement>('[data-role="Worker"]')]
  .map(node => [node.dataset.member, node.dataset.point])

const invoke = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('dawn', { invoke })
  setActiveSessionId(owner)
  setItems(['a', 'b'].map(key => ({
    type: 'plan' as const, id: 'plan:' + key, status: 'approved' as const, planId: key, version: 1,
    title: 'Mean', markdown: 'Mean', executionTeamId: teamId(key),
    planner: { id: 'planner-' + key, role: 'planner' as const, ...route, startedAt: 1, submittedAt: 2, reads: [] },
  })))
})

afterEach(() => {
  cleanup()
  setItems([])
  setActiveSessionId(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  invoke.mockClear()
})

it('hides unrelated sessions and empty histories instead of drawing invented handoffs', () => {
  const current = team()
  const view = render(signal(current, 'live', 'another-owner'))
  expect(graph()).toBeNull()
  const empty = running(3)
  empty.tasks.splice(3)
  for (const t of empty.tasks) {
    t.status = 'pending'
    t.attempt = 0
    delete t.attemptId
    delete t.receipt
  }
  act(() => { setItems([]) })
  view.rerender(signal(empty))
  expect(graph()).toBeNull()
})

it('follows real repair and review attempts, including the gap before a queued review starts', () => {
  const view = render(signal(running(3)))
  expectStep('live', 8, 'assign')
  expectStage(5, 5)
  expectDirection('Orchestrator', 'Worker')
  expect(graph()?.querySelector('.signal-pulse')).toBeTruthy()
  tick(8000)
  expectStep('live', 8, 'assign')
  view.rerender(signal(running(4, 'pending')))
  expectStep('live', 9, 'repair')
  expectStage(5, 5)
  expect(graph()?.querySelector('.signal-pulse')).toBeNull()
  view.rerender(signal(running(4, 'claimed')))
  expectStep('live', 10, 'review')
  expectStage(6, 6)
  expectDirection('Worker', 'Reviewer')
  view.rerender(signal(team()))
  expectStep('idle', 12, 'deliver')
  expectStage(7, 7)
  expect(graph()?.querySelector('.signal-pulse')).toBeNull()
  expect(invoke).not.toHaveBeenCalled()
})

it('groups assignments and replies by attempt and seeks to the receipt, including rework and re-review', () => {
  render(signal(team()))
  expectStage(7, 7)
  expect(stageRows().map(row => row.dataset.kind)).toEqual(['plan', 'submit', 'submit', 'revise', 'repair', 'pass', 'deliver'])
  click('回放交接')
  expectStage(1, 7)
  tick()
  expectStep('playing', 2, 'assign')
  expectStage(2, 7)
  expect(stageRows()[1]!.dataset.kind).toBe('assign')
  expect(stageRows()[3]!.dataset.kind).toBeUndefined()
  tick()
  expectStep('playing', 3, 'submit')
  expectStage(2, 7)
  expect(stageRows()[1]!.dataset.kind).toBe('submit')
  // Initial review and re-review are separate stages, even with the same reviewer.
  fireEvent.click(stageRows()[3]!)
  expectStep('paused', 7, 'revise')
  expectStage(4, 7)
  expectDirection('Reviewer', 'Worker')
  expect(graph()?.textContent).toContain('Denominator includes missing observations')
  tick(5400)
  expectStep('paused', 7, 'revise')
  click('上一步')
  expectStep('paused', 6, 'review')
  expectStage(4, 7)
  for (const [row, step, kind] of [[1, 1, 'plan'], [2, 3, 'submit'], [3, 5, 'submit'],
    [5, 9, 'repair'], [6, 11, 'pass'], [7, 12, 'deliver']] as const) {
    fireEvent.click(stageRows()[row - 1]!)
    expectStep(row === 7 ? 'ended' : 'paused', step, kind)
    expectStage(row, 7)
  }
  expect(invoke).not.toHaveBeenCalled()
})

it('routes the initial check to its own worker and returns corrections to the original analysis worker', () => {
  render(signal(team()))
  expect(workerPoints()).toEqual([['check', 'rest'], ['analyze', 'rest']])
  expectDirection('Orchestrator', 'User')
  expect(stageRows().at(-1)?.textContent).toContain('Orchestrator')
  expect(graph()?.querySelector('[data-role="User"]')?.textContent).toContain('已交付')
  click('回放交接')
  const routes = [
    ['receiver', 'rest'], // assign data check
    ['sender', 'rest'],   // submit check
    ['rest', 'receiver'], // assign analysis
    ['rest', 'sender'],   // submit analysis
    ['rest', 'sender'],   // analysis handed to independent reviewer
    ['rest', 'receiver'], // request correction from the analyst
    ['rest', 'receiver'], // reassign the same worker
    ['rest', 'sender'],   // correction submitted
    ['rest', 'sender'],   // new review of the corrected version
    ['rest', 'rest'],     // reviewer returns a decision to the coordinator
    ['rest', 'rest'],     // coordinator delivers to user
  ]
  for (const [checker, analyst] of routes) {
    tick()
    expect(workerPoints()).toEqual([['check', checker], ['analyze', analyst]])
  }
  expectDirection('Orchestrator', 'User')
  expect(invoke).not.toHaveBeenCalled()
})

it('uses only five observed stages when a disk record has no matching planner or delivery', () => {
  setItems([])
  render(signal(team(), 'disk'))
  expectStep('idle', 10, 'pass')
  expectStage(5, 5)
  expect(stageRows().map(row => row.dataset.kind)).toEqual(['submit', 'submit', 'revise', 'repair', 'pass'])
  expect(graph()?.querySelector('[data-role="User"]')).toBeNull()
  fireEvent.click(stageRows()[0]!)
  expectStep('paused', 2, 'submit')
  expectStage(1, 5)
  fireEvent.click(stageRows()[2]!)
  expectStep('paused', 6, 'revise')
  expectStage(3, 5)
  fireEvent.click(stageRows()[4]!)
  expectStep('ended', 10, 'pass')
  expect(invoke).not.toHaveBeenCalled()
})

it('keeps a blocking receipt in its original review stage without adding repair or delivery', () => {
  const blocked = team()
  blocked.tasks.splice(3)
  const result = blocked.tasks[2]!.receipt!.result!.data
  if (result?.kind !== 'review') throw Error('Expected a review fixture')
  result.verdict = 'blocked'
  render(signal(blocked))
  expectStep('idle', 7, 'block')
  expectStage(4, 4)
  click('回放交接')
  fireEvent.click(stageRows()[3]!)
  expectStep('ended', 7, 'block')
  expectDirection('Reviewer', 'Orchestrator')
  expectStage(4, 4)
  expect(invoke).not.toHaveBeenCalled()
})

it('does not report paused, finished or historical work as live and replays only recorded history', () => {
  const paused = running(4, 'pending')
  paused.approvedPlanPaused = true
  const view = render(signal(paused))
  expectStep('idle', 9, 'repair')
  view.rerender(signal({ ...running(4), finishedAt: 12 }))
  expectStep('idle', 10, 'review')
  view.rerender(signal(team(), 'disk'))
  expectStep('idle', 11, 'pass')
  expect(graph()?.textContent).not.toContain('独立审阅通过，可交付')
  click('回放交接')
  expectStep('playing', 1, 'plan')
  expectDirection('Planner', 'Orchestrator')
  expect(button('上一步')).toHaveProperty('disabled', true)
  tick()
  expectStep('playing', 2, 'assign')
  click('定位最新交接')
  expectStep('idle', 11, 'pass')
  expect(invoke).not.toHaveBeenCalled()
})

it('replays all twelve actual handoffs at 1800 ms per step, pauses and resumes without dispatching work', () => {
  const current = team()
  const baseline = structuredClone(current)
  render(signal(current))
  expectStep('idle', 12, 'deliver')
  for (const role of ['Orchestrator', 'Planner', 'Worker', 'Reviewer']) {
    expect(graph()?.querySelector(`[data-role="${role}"]`)).toBeTruthy()
  }
  click('回放交接')
  expectStep('playing', 1, 'plan')
  tick(1799)
  expectStep('playing', 1, 'plan')
  tick(1)
  expectStep('playing', 2, 'assign')
  click('暂停回放')
  tick(7200)
  expectStep('paused', 2, 'assign')
  click('继续回放')
  const rest = ['submit', 'assign', 'submit', 'review', 'revise', 'assign', 'repair', 'review', 'pass', 'deliver']
  rest.forEach((kind, index) => {
    tick()
    expectStep('playing', index + 3, kind)
    if (kind === 'revise') {
      expectDirection('Reviewer', 'Worker')
      expect(graph()?.textContent).toContain('Denominator includes missing observations')
    }
    if (kind === 'repair') expectDirection('Worker', 'Orchestrator')
    if (kind === 'pass') expectDirection('Reviewer', 'Orchestrator')
  })
  // The last delivery stays on screen for its own full interval.
  expect(button('下一步')).toHaveProperty('disabled', true)
  tick()
  expectStep('ended', 12, 'deliver')
  click('回放交接')
  expectStep('playing', 1, 'plan')
  click('定位最新交接')
  tick(3600)
  expectStep('idle', 12, 'deliver')
  expect(current).toEqual(baseline)
  expect(invoke).not.toHaveBeenCalled()
})

it('preserves a repeated poll, but cancels playback on a team change or a replacement attempt', () => {
  const view = render(signal(team()))
  click('回放交接')
  tick()
  view.rerender(signal(team()))
  tick()
  expectStep('playing', 3, 'submit')
  view.rerender(signal(team('b')))
  tick(3600)
  expectStep('idle', 12, 'deliver')
  view.rerender(signal(team()))
  click('回放交接')
  tick()
  const amended = team()
  amended.tasks[4]!.attempt = 2
  amended.tasks[4]!.attemptId = 'new-independent-review'
  view.rerender(signal(amended))
  tick(3600)
  expectStep('idle', 12, 'deliver')
  expect(invoke).not.toHaveBeenCalled()
})

it('follows newly arrived data during a live replay without reusing the old cursor', () => {
  const view = render(signal(running(3)))
  click('回放交接')
  tick()
  expectStep('playing', 2, 'assign')
  view.rerender(signal(running(4)))
  tick(3600)
  expectStep('live', 10, 'review')
  click('第 7 次交接 · 要求返工')
  expectStep('paused', 7, 'revise')
  click('定位最新交接')
  expectStep('live', 10, 'review')
  expect(invoke).not.toHaveBeenCalled()
})

it('keeps manual steps and text playback available with reduced motion', () => {
  // jsdom does not apply CSS media queries. Check the actual motion override as
  // well as the text and button behavior with a reduced-motion preference.
  const css = readFileSync(join(import.meta.dirname, '../../src/ui/styles.css'), 'utf8')
  expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.role-signal \.signal-pulse\s*\{[^}]*animation:\s*none/)
  vi.spyOn(window, 'matchMedia').mockImplementation(media => ({
    matches: media.includes('prefers-reduced-motion'), media, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: () => true,
  }))
  render(signal(team()))
  click('上一步')
  expectStep('paused', 11, 'pass')
  tick(3600)
  expectStep('paused', 11, 'pass')
  click('下一步')
  expectStep('ended', 12, 'deliver')
  click('回放交接')
  expectStep('playing', 1, 'plan')
  tick()
  expectStep('playing', 2, 'assign')
  expect(invoke).not.toHaveBeenCalled()
})
