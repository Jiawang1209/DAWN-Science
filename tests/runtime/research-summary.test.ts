import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionManager, type AgentSession } from '@earendil-works/pi-coding-agent'
import type { CredentialStore } from '@earendil-works/pi-ai'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RunOverviewSchema } from '../../src/protocol/run-overview.js'
import { reviewBranches } from '../../src/protocol/review-cycle.js'
import { stageContract } from '../../src/protocol/science-pipeline.js'
import { serializeTaskArrangement } from '../../src/protocol/task-arrangement.js'
import { 可搜小写 } from '../../src/protocol/search-match.js'
import { NativeRuntime } from '../../src/runtime/native.js'
import { 还原历史 } from '../../src/runtime/history.js'
import { 读记录 } from '../../src/runtime/pi-record.js'
import { 方案簿, 方案簿文件名 } from '../../src/runtime/plan-book.js'
import { appendResearchSummary, researchSummaryEntry } from '../../src/runtime/research-summary.js'
import { freezeApprovedPlan, materializeApprovedTeam } from '../../src/team/approved-plan.js'
import { advanceApprovedReview } from '../../src/team/approved-revisions.js'
import type { 团队调度器 } from '../../src/team/scheduler.js'
import { 写团队, 团队目录 } from '../../src/team/state.js'
import { taskTeamSnapshot } from '../../src/team/task-snapshot.js'
import type { 团队, 任务 } from '../../src/team/types.js'
import { SessionTranscripts } from '../../src/workbench/events.js'
import { 还原成条目 } from '../../src/workbench/restored-items.js'

const owner = 'science'
const stages = ['check', 'analyze', 'review'] as const
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dawn-research-summary-'))
  writeFileSync(join(root, 'input.csv'), 'value\n1\n3\n')
})
afterEach(() => { rmSync(root, { recursive: true, force: true }); vi.unstubAllGlobals() })

// Use the real approved bindings. Only the worker receipts and model messages are simulated.
async function fixture(parallel = false) {
  const tasks = (parallel ? ['mean', 'sum'] : ['mean']).flatMap(name => stages.map((stage, i) => {
    const contract = stageContract({ inputs: ['input.csv'], outputs: [name + '.csv'], requireExecution: false }, stage)
    return { id: name + '-' + stage, title: name + ' ' + stage, role: stage, goal: stage, acceptance: stage,
      inputs: contract.inputs, outputs: contract.outputs, review: stage === 'review',
      dependencies: i ? [name + '-' + stages[i - 1]] : [], execution: { agent: stage, contract } }
  }))
  const markdown = serializeTaskArrangement({ mode: 'science', dispatch: 'team-v1', rationale: 'site',
    independentReview: true, maxRevisions: 1, questions: [], tasks })
  const frozen = await freezeApprovedPlan({ workspace: root, owner, markdown, planId: 'p', planVersion: 1,
    tier: 'ask-risky', model: { provider: 'offline', model: 'fixture' },
    definitions: stages.map(name => ({ name, filePath: name, description: name, systemPrompt: name, tools: ['read', 'write'] })) })
  const team = materializeApprovedTeam(frozen, owner)
  const find = (id: string) => team.tasks.find(t => t.id === id)!
  const submit = (task: 任务, reject = false) => {
    const type = task.contract!.resultType
    const sum = task.subject.startsWith('sum ')
    const output = { path: sum ? 'sum.csv' : 'mean.csv', bytes: 2,
      sha256: (sum ? 'a' : task.id.endsWith('_r1') ? 'c' : 'b').repeat(64) }
    const summary = type === 'review' ? '已核对表格' : sum ? '合计' : '均值'
    task.status = reject ? 'failed' : 'completed'
    task.attempt = 1
    task.attemptId = 'attempt-' + task.id
    task.receipt = {
      version: 1, state: reject ? 'blocked' : 'accepted', summary, deliverables: [],
      versions: { version: 1, inputs: type === 'review' ? [output] : frozen.binding.externalInputs, outputs: type === 'model-metrics' ? [output] : [] },
      result: { summary, blockers: [], deliverables: [],
        execution: { state: 'not_run', note: 'table' }, verification: { state: 'reviewed', note: 'checked' },
        data: type === 'review' ? { kind: 'review', verdict: reject ? 'revise' : 'pass', reviewedPaths: [output.path],
          findings: reject ? ['请复算'] : [] }
          : type === 'data-summary' ? { kind: 'data-summary', rows: 2, columns: [], issues: [] }
          : { kind: 'model-metrics', method: 'table', sampleCount: 2, caveats: ['样本量有限'],
            metrics: sum ? { sum: 4 } : { mean: task.id.endsWith('_r1') ? 2 : 99 } } },
    }
  }
  for (const [index, branch] of reviewBranches(frozen.binding).entries()) {
    submit(find(branch.checkTaskId))
    submit(find(branch.analyzeTaskId))
    submit(find(branch.reviewTaskId), index === 0)
  }
  advanceApprovedReview(team, Date.now())
  const cycle = frozen.binding.reviewCycle!
  submit(find(cycle.analyzeTaskId + '_r1'))
  const review = find(cycle.reviewTaskId + '_r1')
  return { frozen, markdown, team, review, finish: () => submit(review) }
}

function planMessage(manager: SessionManager) {
  manager.appendMessage({ role: 'assistant', content: [{ type: 'toolCall', id: 'p', name: 'propose_plan', arguments: {} }],
    stopReason: 'toolUse', timestamp: 1 } as never)
}
const live = (team: 团队) => RunOverviewSchema.parse({ source: 'live', ownerSessionId: owner, runs: [], team: taskTeamSnapshot(team) })

async function startScenario(parallel: boolean) {
  const { frozen, markdown, team, finish } = await fixture(parallel)
  const sessionDir = join(root, 'session')
  const book = new 方案簿(join(sessionDir, 方案簿文件名))
  book.收('p', 'table', markdown)
  book.批准('p', { 正文: markdown, savedPath: 'plan.md', 时刻: 1, 改过: false, executionSnapshot: frozen })
  const credentials: CredentialStore = { read: async () => ({ type: 'api_key', key: 'offline' }),
    list: async () => [], modify: async () => undefined, delete: async () => {} }
  const fetch = vi.fn(async () => { throw Error('unexpected request') })
  vi.stubGlobal('fetch', fetch)
  const runtime = new NativeRuntime({ credentials, subagentChildEntry: '/unused.js' })
  const spec = { sessionId: owner, workspace: root, sessionDir, native: { provider: 'deepseek', model: 'deepseek-flash' } }
  await runtime.start(spec)
  const internals = runtime as unknown as {
    sessions: Map<string, { sessionManager: SessionManager; session: AgentSession }>
    botTeams: Map<string, { scheduler: 团队调度器; current: { id: string | undefined } }>
  }
  const { sessionManager: manager, session } = internals.sessions.get(owner)!
  const control = internals.botTeams.get(owner)!
  control.current.id = team.id
  return { runtime, sessionDir, spec, manager, session, control, team, finish, fetch }
}

it.each([false, true])('keeps approved results out of model requests after rewinding before the proposal (parallel %s)', async parallel => {
  const { runtime, sessionDir, manager, session, team, finish, fetch } = await startScenario(parallel)
  try {
    manager.appendMessage({ role: 'user', content: '核对样地', timestamp: 1 })
    planMessage(manager)
    finish()
    写团队(团队目录(sessionDir, team.id), team)
    const next = async () => JSON.stringify(await session.agent.transformContext!([
      { role: 'user', content: '追问', timestamp: 2 },
    ]))
    expect(await next()).toContain('mean.csv')
    const result = await runtime.rewind(owner, { 倒数第几句: 1, 文: '核对样地' }, 'conversation', [])
    expect(result.conversationError).toBeUndefined()
    expect(runtime.runOverview(owner)?.team?.id).toBe(team.id)
    const request = await next()
    expect(request).toContain('追问')
    expect(request).not.toContain(team.id)
    expect(request).not.toContain('mean.csv')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    await runtime.stop(owner)
  }
})

it('persists one final summary through native team settlement, live updates and a Pi history reload without starting another turn', async () => {
  const { runtime, sessionDir, spec, manager, control, team, finish, fetch } = await startScenario(true)
  try {
    planMessage(manager)
    const transcript = new SessionTranscripts({ terminalMaxChars: 1000 })
    transcript.track(owner, 'native')
    transcript.subscribe(owner)
    const updated = vi.fn()
    transcript.onUpdate(event => { if (event.type === 'item') updated(event.item) })
    runtime.attach(owner, event => transcript.ingest(owner, event))
    写团队(团队目录(sessionDir, team.id), team)
    control.scheduler.改(team.id, () => {})
    expect(updated).not.toHaveBeenCalled()
    finish()
    control.scheduler.改(team.id, next => { next.tasks = team.tasks })
    control.scheduler.改(team.id, () => {})
    expect(updated).toHaveBeenCalledTimes(1)
    const item = transcript.peekItems(owner).at(-1)!
    expect(item.type).toBe('researchSummary')
    if (item.type !== 'researchSummary') throw Error('missing summary')
    for (const text of ['mean = 2', 'sum = 4', 'n = 2', '样本量有限', '第 1 次复审通过', '初审通过',
      '已核对表格', 'mean.csv', 'sum.csv', 'cccccccccccc']) expect(item.text).toContain(text)
    expect(item.text).not.toMatch(/mean = 99|bbbbbbbbbbbb|请复算/)
    expect(可搜小写(item)).toContain('mean = 2')
    expect(manager.getBranch().filter(e => e.type === 'message')).toHaveLength(1)
    expect((await 读记录(manager.getSessionFile()!, sessionDir)).map(还原成条目)).toEqual([
      expect.objectContaining({ type: 'plan', status: 'approved' }), item,
    ])
    await runtime.stop(owner)
    await runtime.start({ ...spec, resume: true })
    expect((await runtime.history(owner)).map(还原成条目).filter(i => i.type === 'researchSummary')).toEqual([item])
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    await runtime.stop(owner)
  }
})

it('refuses historical, paused, unrelated, blocked and mismatched revisions, including before the approving call', async () => {
  const { frozen, team, review, finish } = await fixture()
  const manager = SessionManager.create(root, join(root, 'pi'))
  finish()
  expect(appendResearchSummary(manager, live(team), frozen)).toBeUndefined()
  planMessage(manager)
  expect(appendResearchSummary(manager, { ...live(team), source: 'disk' }, frozen)).toBeUndefined()
  expect(appendResearchSummary(manager, { ...live(team), ownerSessionId: 'other' }, frozen)).toBeUndefined()
  expect(appendResearchSummary(manager, live({ ...team, approvedPlanPaused: true }), frozen)).toBeUndefined()
  const other = structuredClone(frozen)
  other.binding.planVersion++
  expect(appendResearchSummary(manager, live(team), other)).toBeUndefined()
  review.status = 'failed'
  review.receipt!.state = 'blocked'
  expect(appendResearchSummary(manager, live(team), frozen)).toBeUndefined()
  finish()
  review.receipt!.versions!.inputs[0]!.sha256 = 'b'.repeat(64)
  expect(appendResearchSummary(manager, live(team), frozen)).toBeUndefined()
  expect(manager.getBranch()).toHaveLength(1)
  finish()
  const item = appendResearchSummary(manager, live(team), frozen)!
  expect(item.text).toContain('mean = 2')
  const reopened = SessionManager.open(manager.getSessionFile()!)
  expect(appendResearchSummary(reopened, live(team), frozen)).toBeUndefined()
  const entry = { type: 'custom', customType: researchSummaryEntry, data: item }
  expect(还原历史([entry, entry])).toHaveLength(1)
  expect(还原历史([{ type: 'message', message: { role: 'research_summary', item } }, { ...entry, data: { ...item, id: 'bad' } }])).toEqual([])
})
