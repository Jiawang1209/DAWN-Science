import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TeamSnapshotSchema, type TeamSnapshot } from '../../src/protocol/events.js'
import { stageContract, type PipelineStage } from '../../src/protocol/science-pipeline.js'
import type { RunOverview } from '../../src/protocol/run-overview.js'
import { reviewHandoff } from '../../src/runtime/review-handoff.js'
import { selectCollaborationOutcome } from '../../src/ui/collaboration-outcome.js'
import { ResearchNetwork } from '../../src/ui/research-network.js'
import { scriptLanguage } from '../../src/ui/research-dock.js'
import { RunOverview as TeamOverview } from '../../src/ui/run-overview.js'
import type { WorkbenchClient } from '../../src/ui/client.js'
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

it('inspects actual member messages and tasks without stopping the live transfer or seeking backwards', () => {
  const view = render(signal(running(3)))
  const pulse = () => graph()!.querySelector('[data-transfer="analyze_r1"] .signal-pulse')
  const active = pulse()
  expect(active).toBeTruthy()
  for (const name of ['回放交接','上一步','下一步','第 7 次交接 · 要求返工']) {
    expect(button(name)).toHaveProperty('disabled', true)
  }
  click('回放交接')
  click('第 7 次交接 · 要求返工')
  tick()
  expectStep('live', 8, 'assign')
  const inspect = (member:string) => fireEvent.click(graph()!.querySelector(`[data-member="${member}"]`)!)
  const sidebar = () => graph()!.querySelector('.signal-talk')!
  inspect('check')
  expect(sidebar().getAttribute('data-inspect-actor')).toBe('check')
  expect(sidebar().querySelector('[data-detail-task="check"]')?.textContent).toContain('input.csv')
  expect(sidebar().textContent).not.toContain('Denominator includes missing observations')
  expect(pulse()).toBe(active)
  inspect('analyze')
  expect(sidebar().getAttribute('data-inspect-actor')).toBe('analysis')
  expect(sidebar().querySelector('[data-detail-task="analyze_r1"]')?.textContent).toContain('mean.csv')
  expect(sidebar().textContent).toContain('Denominator includes missing observations')
  expect(pulse()).toBe(active)
  fireEvent.click(sidebar().querySelector('[data-kind="revise"]')!)
  expect(sidebar().getAttribute('data-inspect-task')).toBe('review')
  expect(pulse()).toBe(active)
  fireEvent.click(stageRows()[1]!)
  expect(sidebar().getAttribute('data-inspect-task')).toBe('check')
  expectStep('live', 8, 'assign')
  expect(pulse()).toBe(active)
  view.rerender(signal(running(4)))
  tick(3600)
  expectStep('live', 10, 'review')
  expect(sidebar().getAttribute('data-inspect-task')).toBe('check')
  expect(pulse()).toBeNull()
  const reviewPulse = graph()!.querySelector('[data-transfer="review_r1"] .signal-pulse')
  expect(reviewPulse).toBeTruthy()
  click('完整讨论')
  expect(sidebar().querySelectorAll('.signal-message')).toHaveLength(10)
  expect(graph()!.querySelector('[data-transfer="review_r1"] .signal-pulse')).toBe(reviewPulse)
  expectStep('live', 10, 'review')
  expect(invoke).not.toHaveBeenCalled()
})

it('keeps a running review live when inspecting the planner and reviewer and restores playback after completion', () => {
  const view = render(signal(running(4)))
  const pulse = graph()!.querySelector('[data-transfer="review_r1"] .signal-pulse')
  fireEvent.click(graph()!.querySelector('[data-role="Planner"]')!)
  expect(graph()!.querySelectorAll('.signal-message')).toHaveLength(1)
  expect(graph()!.querySelector('.signal-message')?.textContent).toContain('Planner → Orchestrator')
  fireEvent.click(graph()!.querySelector('[data-role="Reviewer"]')!)
  expect(graph()?.querySelector('.signal-talk')?.textContent).toContain('Denominator includes missing observations')
  expect(graph()!.querySelector('[data-transfer="review_r1"] .signal-pulse')).toBe(pulse)
  expectDirection('Worker','Reviewer')
  expectStep('live', 10, 'review')
  view.rerender(signal(team()))
  expectStep('idle',12,'deliver')
  expect(button('回放交接')).toHaveProperty('disabled',false)
  click('回放交接')
  tick()
  expectStep('playing',2,'assign')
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

// The two analyses share one input. Only the first is returned for correction.
const medianFile = { path: 'median.csv', bytes: 11, sha256: 'e'.repeat(64) }
function parallelTeam(first = team()) {
  const binding = first.approvedPlan!
  const secondary = stages.map(stage => {
    const source = task(stage, stage === 'review')
    const id = 'median_' + stage
    const data = stage === 'review' ? { ...source.receipt.result.data, reviewedPaths: [medianFile.path] }
      : stage === 'analyze' ? { kind: 'model-metrics', method: 'median', metrics: { median: 8 }, caveats: [] }
      : source.receipt.result.data
    return {
      ...source, id, assignee: id, subject: id, attemptId: 'attempt-' + id,
      dependencies: stage === 'check' ? [] : [stage === 'review' ? 'median_analyze' : 'median_check'],
      contract: stageContract({ inputs: [input.path], outputs: [medianFile.path], requireExecution: true }, stage),
      receipt: { ...source.receipt, summary: id, result: { ...source.receipt.result, summary: id, data },
        versions: { version: 1, inputs: stage === 'review' ? [medianFile] : [input], outputs: stage === 'analyze' ? [medianFile] : [] } },
    }
  })
  return TeamSnapshotSchema.parse({
    ...first, goal: 'Mean and median', tasks: [...first.tasks, ...secondary], taskSeq: first.tasks.length + secondary.length,
    members: [...first.members, ...first.members.map(m => ({ ...m, name: 'median_' + m.name, sessionDir: 'median_' + m.name }))],
    approvedPlan: {
      ...binding,
      tasks: [...binding.tasks, ...secondary.map(({id}) => ({
        taskId: id, memberName: id, planTaskId: id, review: id === 'median_review',
      }))],
      reviewCycle: { ...binding.reviewCycle, additional: [{
        checkTaskId: 'median_check', analyzeTaskId: 'median_analyze', reviewTaskId: 'median_review',
      }] },
    },
  })
}

function parallelChecks() {
  const current = parallelTeam()
  current.tasks = current.tasks.filter(t => !t.id.endsWith('_r1'))
  current.taskSeq = current.tasks.length
  for (const t of current.tasks) {
    delete t.receipt
    if (t.contract?.resultType === 'data-summary') t.status = 'in_progress'
    else {
      t.status = 'pending'
      t.attempt = 0
      delete t.attemptId
    }
  }
  return current
}

function network(current: TeamSnapshot, source: RunOverview['source'] = 'live', ownerSessionId = owner) {
  const snapshot: RunOverview = { ownerSessionId, source, team: current, runs: [] }
  return <ResearchNetwork snapshot={snapshot} team={current} outcome={selectCollaborationOutcome(snapshot)}/>
}

const researchNode = (id: string) => document.querySelector<HTMLButtonElement>('[data-research-id="' + id + '"]')!
const researchPulse = (id: string) => document.querySelector('[data-running-task="' + id + '"] .research-core')
const inspector = () => document.querySelector<HTMLElement>('.research-inspector')!
const handoff = (current: TeamSnapshot) => {
  const message = reviewHandoff({ ownerSessionId: owner, team: current, source: 'live', runs: [] })
  expect(message).toBeDefined()
  return JSON.parse(message!.split('\n').at(-1)!)
}

it('keeps both dispatch paths mounted while inspecting concurrent checks and other roles', () => {
  const current = parallelChecks()
  const view = render(network(current))
  const first = researchPulse('check'), second = researchPulse('median_check')
  expect(first).toBeTruthy()
  expect(second).toBeTruthy()
  expect(first!.getAttribute('d')).not.toBe(second!.getAttribute('d'))
  const expectBothLive = () => {
    expect(document.querySelectorAll('[data-running-task]')).toHaveLength(2)
    expect(researchPulse('check')).toBe(first)
    expect(researchPulse('median_check')).toBe(second)
  }
  expect(document.querySelectorAll('.research-entry[data-live="true"]')).toHaveLength(2)
  for (const [id, worker] of [['check', 'Worker 01'], ['median_check', 'Worker 03']] as const) {
    fireEvent.click(researchNode(id))
    expect(inspector().dataset.focusTask).toBe(id)
    expect(inspector().querySelector('.research-contract strong')?.textContent).toBe(id)
    const entries = inspector().querySelectorAll('.research-entry')
    expect(entries).toHaveLength(1)
    expect(entries[0]?.querySelector('small')?.textContent).toBe('Orchestrator → ' + worker)
    expect(entries[0]?.querySelector('p')?.textContent).toBe(id)
    expectBothLive()
  }
  fireEvent.click(researchNode('plan'))
  expect(inspector().textContent).toContain('Planner → Orchestrator')
  expect(inspector().textContent).not.toContain('Worker')
  view.rerender(network(parallelChecks()))
  expectBothLive()
  click('完整讨论')
  expect(inspector().querySelectorAll('.research-entry[data-live="true"]')).toHaveLength(2)
  expectBothLive()
  expect(invoke).not.toHaveBeenCalled()
})

it('does not animate a paused team or a disk snapshot, nor offer a historical or foreign delivery', () => {
  const current = parallelChecks()
  const view = render(network({ ...current, approvedPlanPaused: true }))
  expect(document.querySelector('.research-heading')?.textContent).toContain('已暂停')
  expect(document.querySelector('.research-pulse, .research-entry[data-live="true"]')).toBeNull()
  expect(handoff({ ...current, approvedPlanPaused: true }).final).toBe(false)
  for (const archived of [current, parallelTeam()]) {
    view.rerender(network(archived, 'disk'))
    expect(document.querySelector('.research-heading')?.textContent).toContain('历史记录')
    expect(document.querySelector('.research-network')?.getAttribute('data-delivered')).toBe('false')
    expect(document.querySelector('.research-pulse, .research-entry[data-live="true"], .research-summary')).toBeNull()
    expect(reviewHandoff({ ownerSessionId: owner, team: archived, source: 'disk', runs: [] })).toBeUndefined()
  }
  const done = parallelTeam()
  view.rerender(network(done, 'live', 'another-owner'))
  expect(document.querySelector('.research-network')).toBeNull()
  expect(reviewHandoff({ ownerSessionId: 'another-owner', team: done, source: 'live', runs: [] })).toBeUndefined()
})

it('withholds both results during one branch’s repair and review, then hands off only the reviewed versions', () => {
  const repair = parallelTeam(running(3))
  const view = render(network(repair))
  expect(researchPulse('analyze_r1')).toBeTruthy()
  expect(document.querySelector('[data-return="true"]')?.getAttribute('data-running-task')).toBe('analyze_r1')
  const reviewing = parallelTeam(running(4))
  view.rerender(network(reviewing))
  expect(researchPulse('analyze_r1')).toBeNull()
  expect(researchPulse('review_r1')).toBeTruthy()
  fireEvent.click(researchNode('review_r1'))
  expect(inspector().textContent).toContain('Denominator includes missing observations')
  expect(inspector().textContent).toContain('Worker 02 → Reviewer 01')
  expect(inspector().textContent).not.toContain('Reviewer 02')
  expect(researchPulse('review_r1')).toBeTruthy()
  expect(document.querySelector('.research-summary')).toBeNull()
  for (const partial of [repair, reviewing]) {
    const record = handoff(partial)
    expect(record.final).toBe(false)
    expect(record.branches).toMatchObject([{ approved: false }, { approved: true }])
    for (const branch of record.branches) expect(branch).not.toHaveProperty('result')
  }
  const done = parallelTeam()
  view.rerender(network(done))
  expect(document.querySelector('.research-network')?.getAttribute('data-delivered')).toBe('true')
  expect(document.querySelector('.research-pulse')).toBeNull()
  const summaries = document.querySelectorAll('.research-feed [data-summary-task]')
  expect([...summaries].map(node => node.getAttribute('data-summary-task'))).toEqual(['analyze_r1', 'median_analyze'])
  expect(summaries[0]?.textContent).toContain('mean = 15')
  expect(summaries[1]?.textContent).toContain('median = 8')
  const record = handoff(done)
  expect(record.final).toBe(true)
  expect(record.branches).toMatchObject([
    { round: 1, analysisId: 'analyze_r1', reviewId: 'review_r1', result: { metrics: { mean: 15 }, files: [output(true)] } },
    { round: 0, analysisId: 'median_analyze', reviewId: 'median_review', result: { metrics: { median: 8 }, files: [medianFile] } },
  ])
  expect(JSON.stringify(record.branches)).not.toContain(output(false).sha256)
  expect(record.reviews).toContainEqual(expect.objectContaining({ id: 'review', verdict: 'revise' }))
})

it('rejects the entire delivery if a passing re-review cites the superseded digest', () => {
  const changed = parallelTeam()
  changed.tasks.find(t => t.id === 'review_r1')!.receipt!.versions!.inputs[0] = output(false)
  render(network(changed))
  expect(document.querySelector('.research-network')?.getAttribute('data-delivered')).toBe('false')
  fireEvent.click(researchNode('summary'))
  expect(document.querySelector('.research-summary, .research-entry[data-kind="deliver"]')).toBeNull()
  const record = handoff(changed)
  expect(record.final).toBe(false)
  expect(record.branches).toMatchObject([{ approved: false }, { approved: true }])
  for (const branch of record.branches) expect(branch).not.toHaveProperty('result')
})

const dock = (current: TeamSnapshot, source: RunOverview['source'] = 'live') => {
  const snapshot: RunOverview = { ownerSessionId: owner, source, team: current, runs: [] }
  return <ResearchNetwork compact snapshot={snapshot} team={current} outcome={selectCollaborationOutcome(snapshot)}/>
}

it('labels analysis languages from declared scripts without guessing from data or mixed outputs', () => {
  expect(scriptLanguage(['out/foo.py', 'out/bar.csv'])).toBe('Python')
  expect(scriptLanguage(['out/foo.R', 'out/bar.csv'])).toBe('R')
  expect(scriptLanguage(['out/foo.py', 'out/foo.r'])).toBeUndefined()
  expect(scriptLanguage(['out/foo.py.csv'])).toBeUndefined()
})

it('shows both paths in the Team dock before expansion and keeps them mounted when inspecting roles', async () => {
  const get = vi.fn().mockResolvedValue({ ownerSessionId: owner, source: 'live', team: parallelChecks(), runs: [] })
  const client = { get } as unknown as WorkbenchClient
  render(<TeamOverview client={client} sessionId={owner}/>)
  await act(async () => {})
  const compact = document.querySelector('.run-overview[data-expanded="false"] > .research-dock')!
  expect(compact.querySelector('header')?.textContent).toContain('2 项执行中')
  expect(compact.querySelectorAll('.dock-stage')).toHaveLength(6)
  expect(compact.querySelectorAll('.dock-wires')).toHaveLength(2)
  const pulses = () => [...compact.querySelectorAll('[data-running-task] .research-pulse:first-child')]
  const initial = pulses()
  expect(initial).toHaveLength(2)
  for (const [id, message] of [['check', 'Worker 01'], ['median_check', 'Worker 03'], ['dispatch', 'Orchestrator'], ['plan', 'Planner']]) {
    fireEvent.click(researchNode(id!))
    expect(inspector().textContent).toContain(message)
    expect(pulses()[0]).toBe(initial[0])
    expect(pulses()[1]).toBe(initial[1])
  }
  click('完整讨论')
  expect(inspector().querySelectorAll('[data-live="true"]')).toHaveLength(2)
  click('收起成员详情')
  expect(inspector()).toBeNull()
  expect(get).toHaveBeenCalledTimes(1)
  click('打开编排视图')
  expect(document.querySelector('.research-dock')).toBeNull()
  expect(document.querySelector('.research-network')).toBeTruthy()
  fireEvent.click(document.querySelector('dialog button[aria-label="返回 DAWN 对话"]')!)
  expect(document.querySelector('.research-dock')).toBeTruthy()
})

it('reverses only the corrective transfer, follows re-review and stops after joint acceptance or interruption', () => {
  const repair = parallelTeam(running(3))
  const view = render(dock(repair))
  const activity = () => document.querySelector('.research-dock [data-running-task]')
  expect(activity()?.getAttribute('data-running-task')).toBe('analyze_r1')
  expect(activity()?.getAttribute('data-return')).toBe('true')
  expect(document.querySelector('.research-dock')?.textContent).toContain('1/2 条审阅通过')
  expect(document.querySelector('.research-dock')?.textContent).toContain('返工中')
  const feedback = document.querySelector<HTMLButtonElement>('.dock-feedback')!
  expect(feedback.textContent).toContain('Reviewer 01 → Worker 02')
  expect(feedback.textContent).toContain('Denominator includes missing observations')
  const pulse = researchPulse('analyze_r1')
  fireEvent.click(feedback)
  expect(inspector().dataset.focusTask).toBe('review_r1')
  expect(inspector().querySelector('.research-entry')?.getAttribute('data-kind')).toBe('revise')
  expect(researchPulse('analyze_r1')).toBe(pulse)
  fireEvent.click(researchNode('analyze_r1'))
  expect(inspector().textContent).toContain('Denominator includes missing observations')
  view.rerender(dock(parallelTeam(running(4))))
  expect(activity()?.getAttribute('data-running-task')).toBe('review_r1')
  expect(activity()?.getAttribute('data-return')).toBe('false')
  expect(document.querySelector('.research-dock')?.textContent).toContain('复审中')
  view.rerender(dock(parallelTeam()))
  expect(activity()).toBeNull()
  expect(document.querySelector('.research-dock[data-delivered="true"]')?.textContent).toContain('2/2 条审阅通过')
  fireEvent.click(researchNode('summary'))
  expect(inspector().querySelectorAll('[data-summary-task]')).toHaveLength(2)
  expect(inspector().querySelector('[data-summary-task="analyze"]')).toBeNull()
  expect(document.querySelector('.research-dock')?.textContent).toContain('第 1 次复审通过')
  view.rerender(dock({ ...repair, approvedPlanPaused: true }))
  expect(document.querySelector('.dock-feedback, .dock-stage[data-running="true"], .research-summary')).toBeNull()
  expect(document.querySelector('.research-dock')?.textContent).toContain('已暂停')
  expect(activity()).toBeNull()
  view.rerender(dock(repair, 'disk'))
  expect(document.querySelector('.research-dock')?.textContent).toContain('历史记录')
  expect(activity()).toBeNull()
  expect(invoke).not.toHaveBeenCalled()
})

it('also supports one approved chain in the dock and never marks a mismatched final digest delivered', () => {
  const view = render(dock(running(4)))
  expect(document.querySelectorAll('.dock-branch')).toHaveLength(1)
  expect(document.querySelectorAll('.dock-stage')).toHaveLength(3)
  fireEvent.click(researchNode('review_r1'))
  expect(inspector().textContent).toContain('第 1 次复审')
  const invalid = team()
  invalid.tasks.at(-1)!.receipt!.versions!.inputs[0] = output(false)
  view.rerender(dock(invalid))
  fireEvent.click(researchNode('summary'))
  expect(inspector().querySelector('[data-summary-task]')).toBeNull()
  expect(document.querySelector('.research-dock[data-delivered="false"]')?.textContent).toContain('0/1 条审阅通过')
  expect(document.querySelector('.research-pulse')).toBeNull()
  view.rerender(dock(team()))
  expect(document.querySelector('.research-dock[data-delivered="true"]')?.textContent).toContain('1/1 条审阅通过')
  expect(inspector().querySelector('[data-summary-task="analyze_r1"]')?.textContent).toContain('mean = 15')
})
