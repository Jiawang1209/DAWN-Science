import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { finalizeTaskVersions } from '../../src/artifacts/task-versions.js'
import { OrchestrationService } from '../../src/orchestration/service.js'
import { OrchestrationStore } from '../../src/orchestration/store.js'
import { acceptTaskResult } from '../../src/orchestration/task-contract.js'
import { selectCollaborationOutcome } from '../../src/protocol/collaboration-outcome.js'
import { currentReviewRound, revisionLimitReached } from '../../src/protocol/review-cycle.js'
import { RunOverviewSchema } from '../../src/protocol/run-overview.js'
import { stageContract } from '../../src/protocol/science-pipeline.js'
import { serializeTaskArrangement } from '../../src/protocol/task-arrangement.js'
import type { TaskResult } from '../../src/protocol/task-contract.js'
import { approvedTaskSettings, freezeApprovedPlan, materializeApprovedTeam } from '../../src/team/approved-plan.js'
import { approvedReviewAdmission, prepareApprovedReviewReservations } from '../../src/team/approved-plan-budget.js'
import { advanceApprovedReview, supersededInCycle, verifyRevisionTarget } from '../../src/team/approved-revisions.js'
import { recoverTeamExecution } from '../../src/team/recovery.js'
import { 团队调度器 } from '../../src/team/scheduler.js'
import { 写团队, 开始做, 结算, 领取 } from '../../src/team/state.js'
import { taskTeamSnapshot } from '../../src/team/task-snapshot.js'
import type { 团队, 任务 } from '../../src/team/types.js'

let workspace: string
const owner = 'owner'
const stages = ['check', 'analyze', 'review'] as const
const definitions = stages.map(name => ({
  name, description: name, systemPrompt: name, filePath: name + '.md', tools: ['read', 'write'],
}))
beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'dawn-approved-revisions-'))
  writeFileSync(join(workspace, 'input.csv'), 'x\n3\n')
})
afterEach(() => rmSync(workspace, { recursive: true, force: true }))

async function fixture(maxRevisions?: number, reviewer = 'review') {
  const tasks = stages.map((stage, i) => {
    const contract = stageContract({ inputs: ['input.csv'], outputs: ['mean.csv'], requireExecution: false }, stage)
    return {
      id: stage, title: stage, goal: stage, role: stage, acceptance: stage, review: stage === 'review',
      inputs: contract.inputs, outputs: contract.outputs, dependencies: i ? [stages[i - 1]!] : [],
      execution: { agent: stage === 'review' ? reviewer : stage, contract },
    }
  })
  const markdown = serializeTaskArrangement({
    mode: 'science', dispatch: 'team-v1', rationale: 'Mean', independentReview: true, questions: [], tasks,
    ...(maxRevisions === undefined ? {} : { maxRevisions }),
  })
  const frozen = await freezeApprovedPlan({
    workspace, owner, planId: 'p', planVersion: 1, markdown, definitions,
    tier: 'ask-risky', model: { provider: 'local', model: 'test' },
  })
  return materializeApprovedTeam(frozen, owner)
}

type Verdict = 'pass' | 'revise' | 'blocked'
// Use the real host checks and file identities even for deliberately rejected submissions.
async function settle(team: 团队, task: 任务, verdict: Verdict = 'pass') {
  const { attemptId } = 领取(team, task.id, task.assignee!)
  开始做(team, task.id, attemptId)
  task.settings = approvedTaskSettings(team, task)
  const contract = task.settings.contract!
  const evidence = contract.inputs.map(path => ({
    toolCallId: task.id + '-read', name: 'read', status: 'done' as const,
    input: { path }, result: readFileSync(join(workspace, path), 'utf8'),
  }))
  const mean = currentReviewRound(team) + 1
  if (contract.outputs.length) writeFileSync(join(workspace, 'mean.csv'), 'mean\n' + mean + '\n')
  const data: TaskResult['data'] = contract.resultType === 'data-summary'
    ? { kind: 'data-summary', columns: [{ name: 'x' }], rows: 1, issues: [] }
    : contract.resultType === 'model-metrics'
      ? { kind: 'model-metrics', method: 'mean', metrics: { mean }, caveats: [] }
      : { kind: 'review', verdict, reviewedPaths: contract.inputs, findings: verdict === 'pass' ? [] : ['F-' + mean] }
  const result: TaskResult = {
    data, summary: task.id, blockers: [], deliverables: contract.outputs.map(path => ({ path })),
    execution: { state: 'not_run', note: 'no execution required' },
    verification: { state: verdict === 'pass' ? 'reviewed' : 'issues', note: 'read', toolCallIds: evidence.map(e => e.toolCallId) },
  }
  const raw = acceptTaskResult(contract, JSON.stringify(result), evidence, workspace)
  const receipt = await finalizeTaskVersions(task.settings, raw, workspace)
  expect(receipt.state, receipt.reason).toBe(verdict === 'pass' ? 'accepted' : 'blocked')
  结算(team, task.id, attemptId, { ok: receipt.state === 'accepted', output: task.id, receipt })
}

async function submitRound(team: 团队, verdict: Verdict) {
  if (team.tasks[0]!.status === 'pending') await settle(team, team.tasks[0]!)
  await settle(team, team.tasks.at(-2)!)
  await settle(team, team.tasks.at(-1)!, verdict)
}

function outcome(team: 团队, taskId?: string) {
  const snapshot = RunOverviewSchema.parse({ ownerSessionId: owner, source: 'live', runs: [], team: taskTeamSnapshot(team) })
  return selectCollaborationOutcome(snapshot, taskId ? { kind: 'task', teamId: team.id, taskId } : undefined)
}

it.each([0, 2])('honors exactly %i corrections and never replays a rejected turn', async limit => {
  const team = await fixture(limit)
  for (let i = 0; i <= limit; i++) {
    await submitRound(team, 'revise')
    const previous = structuredClone(team.tasks)
    advanceApprovedReview(team, Date.now())
    advanceApprovedReview(team, Date.now())
    expect(team.tasks.slice(0, previous.length)).toEqual(previous)
    expect(team.tasks).toHaveLength(3 + 2 * Math.min(limit, i + 1))
    if (i < limit) {
      const fix = team.tasks.at(-2)!
      expect(fix.description).toContain('F-' + (i + 1))
      expect(fix.settings?.versions).toBeUndefined()
      expect(fix.settings?.scope).toEqual(team.tasks[1]!.settings!.scope)
      expect(team.tasks.at(-1)!.dependencies).toEqual([fix.id])
    }
  }
  expect(recoverTeamExecution(team)).toBe(false)
  expect(outcome(team)).toMatchObject({
    state: 'blocked', blocker: revisionLimitReached, action: 'inspect-findings', artifacts: [],
  })
})

it('never infers permission to correct from older approved markdown', async () => {
  const team = await fixture()
  expect(team.approvedPlan?.reviewCycle).toBeUndefined()
  await submitRound(team, 'revise')
  advanceApprovedReview(team, Date.now())
  expect(team.tasks).toHaveLength(3)
})

it('refuses self-review both at approval and when resolving a restored member', async () => {
  await expect(fixture(1, 'analyze')).rejects.toThrow(/分析与审阅/)
  const team = await fixture(1)
  await submitRound(team, 'revise')
  advanceApprovedReview(team, Date.now())
  team.members[2]!.agent = team.members[1]!.agent
  expect(() => approvedTaskSettings(team, team.tasks[3]!)).toThrow(/分析与审阅/)
})

it('does not interpret a blocked verdict as permission for a correction', async () => {
  const team = await fixture(2)
  await submitRound(team, 'blocked')
  advanceApprovedReview(team, Date.now())
  expect(recoverTeamExecution(team)).toBe(false)
  expect(team.tasks).toHaveLength(3)
  expect(outcome(team)).toMatchObject({ state: 'blocked', artifacts: [] })
})

it('does not schedule a correction with incomplete or mismatched host evidence', async () => {
  const team = await fixture(2)
  await submitRound(team, 'revise')
  const cases: Record<string, (check: 任务, analysis: 任务, review: 任务) => void> = {
    'missing attempt': (_, __, r) => { delete r.attemptId },
    'missing result': (_, __, r) => { delete r.receipt!.result },
    'missing review versions': (_, __, r) => { delete r.receipt!.versions },
    'missing analysis versions': (_, a) => { delete a.receipt!.versions },
    'different reviewed bytes': (_, __, r) => { r.receipt!.versions!.inputs[0]!.bytes++ },
    'changed input identity': (_, a) => { a.receipt!.versions!.inputs[0]!.bytes++ },
    'unreviewed': (_, __, r) => { r.receipt!.result!.verification.state = 'unreviewed' },
    'unresolved blocker': (_, __, r) => { r.receipt!.result!.blockers.push('requires approval') },
    'missing check versions': c => { delete c.receipt!.versions },
  }
  for (const [name, corrupt] of Object.entries(cases)) {
    const copy = structuredClone(team)
    corrupt(copy.tasks[0]!, copy.tasks[1]!, copy.tasks[2]!)
    advanceApprovedReview(copy, Date.now())
    expect(copy.tasks, name).toHaveLength(3)
  }
})

it('requires room for both correction and re-review and reserves only the new reviewer turn', async () => {
  const team = await fixture(1)
  await submitRound(team, 'revise')
  advanceApprovedReview(team, Date.now())
  const service = new OrchestrationService(new OrchestrationStore(workspace, owner), 4)
  try {
    service.configureBudget({ maxRuns: 1 }, 0)
    expect(() => prepareApprovedReviewReservations(team, service)).toThrow(/预算/)
    expect(service.budgetSnapshot().reviewReservedRuns ?? 0).toBe(0)
    service.configureBudget({ maxRuns: 2, reserveReviewRuns: true }, service.budgetSnapshot().revision)
    prepareApprovedReviewReservations(team, service)
    prepareApprovedReviewReservations(team, service)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(1)
    expect(approvedReviewAdmission(team, 'plan_3', service)).toBeUndefined()
    expect(approvedReviewAdmission(team, 'plan_2_r1', service)).toBeUndefined()
    expect(approvedReviewAdmission(team, 'plan_3_r1', service)?.stage).toBe('review')
  } finally {
    await service.close()
  }
})

it('checks bytes before overwriting a rejected file, including a same-size edit', async () => {
  const team = await fixture(1)
  await submitRound(team, 'revise')
  advanceApprovedReview(team, Date.now())
  const verify = () => verifyRevisionTarget(team, team.tasks[3]!, workspace, new AbortController().signal)
  await verify()
  writeFileSync(join(workspace, 'mean.csv'), 'mean\n9\n')
  await expect(verify()).rejects.toThrow(/版本已变化/)
  expect(readFileSync(join(workspace, 'mean.csv'), 'utf8')).toBe('mean\n9\n')
})

it('only promotes the latest analysis after its own review of those exact bytes', async () => {
  const team = await fixture(2)
  for (let i = 0; i < 2; i++) {
    await submitRound(team, 'revise')
    advanceApprovedReview(team, Date.now())
  }
  const [analysis, review] = [team.tasks[5]!, team.tasks[6]!]
  await settle(team, analysis)
  expect(outcome(team)).toMatchObject({
    state: 'active', pendingReview: true, acceptanceScope: 'stage',
    artifacts: [{ taskId: analysis.id, scope: 'stage' }],
  })
  expect(outcome(team, analysis.id)).toMatchObject({ acceptanceScope: 'stage' })
  await settle(team, review)
  expect(outcome(team)).toMatchObject({
    state: 'accepted', artifacts: [{ taskId: analysis.id, version: analysis.receipt!.versions!.outputs[0], scope: 'final' }],
  })
  expect(outcome(team, 'plan_2_r1')).toMatchObject({ state: 'history', artifacts: [] })
  expect(recoverTeamExecution(team)).toBe(false)
  const missingHistory = structuredClone(team)
  delete missingHistory.tasks[2]!.receipt!.versions
  expect(outcome(missingHistory)).toMatchObject({ state: 'unverified', artifacts: [] })
  expect(() => approvedTaskSettings(missingHistory, missingHistory.tasks[6]!)).toThrow()
  review.receipt!.versions!.inputs = team.tasks[3]!.receipt!.versions!.outputs
  expect(outcome(team)).toMatchObject({ state: 'unverified', artifacts: [] })
})

it('stops in place and explicitly resumes only the pending pair after a restart', async () => {
  const team = await fixture(1)
  await submitRound(team, 'revise')
  advanceApprovedReview(team, Date.now())
  const scheduler = () => new 团队调度器({
    sessionDir: workspace, 定义: () => definitions, onChange: () => {},
    跑: { context: { provider: 'local', model: 'test', cwd: workspace }, childOf: () => { throw Error('unexpected dispatch') } },
  })
  const first = scheduler()
  写团队(first.dir(team.id), team)
  const interrupted = first.读(team.id)
  expect(recoverTeamExecution(interrupted)).toBe(true)
  expect(interrupted.approvedPlanPaused).toBe(true)
  expect(interrupted.tasks).toEqual(team.tasks)
  first.中止全部(team.id)
  const reopened = scheduler()
  await reopened.踢一下(team.id)
  const stopped = reopened.读(team.id)
  expect(stopped.tasks).toEqual(team.tasks)
  expect(outcome(stopped)).toMatchObject({ state: 'blocked', action: 'inspect-recovery' })
  reopened.resumeApprovedPlan(team.id)
  reopened.resumeTeam(team.id)
  const resumed = reopened.改(team.id, t => {
    t.approvedPlanPaused = false
    delete t.approvedPlanPauseReason
  })
  expect(resumed.tasks).toEqual(team.tasks)
  expect(supersededInCycle(resumed, resumed.tasks[2]!)).toBe(true)
  await submitRound(resumed, 'pass')
  expect(outcome(resumed).state).toBe('accepted')
  expect(recoverTeamExecution(resumed)).toBe(false)
})

it('never replays an interrupted correction as if it were a prior review rejection', async () => {
  const team = await fixture(1)
  await submitRound(team, 'revise')
  advanceApprovedReview(team, Date.now())
  const fix = team.tasks[3]!
  const { attemptId } = 领取(team, fix.id, fix.assignee!)
  开始做(team, fix.id, attemptId)
  expect(recoverTeamExecution(team)).toBe(true)
  expect(team.approvedPlanPaused).toBe(true)
  expect(supersededInCycle(team, fix)).toBe(false)
  expect(fix.status).toBe('failed')
  expect(fix.attemptId).toBeUndefined()
  expect(() => 结算(team, fix.id, attemptId, { ok: true, output: 'late' })).toThrow()
  advanceApprovedReview(team, Date.now())
  expect(team.tasks).toHaveLength(5)
  expect(recoverTeamExecution(team)).toBe(false)
})

it('refuses an expanded tool scope or changed deliverables on the corrective pair', async () => {
  const team = await fixture(1)
  await submitRound(team, 'revise')
  advanceApprovedReview(team, Date.now())
  const fix = team.tasks[3]!
  fix.settings!.scope.tools.push('extra-tool')
  expect(() => approvedTaskSettings(team, fix)).toThrow(/工具或文件范围/)
  fix.settings!.scope.tools.pop()
  fix.contract!.outputs.push('extra.csv')
  fix.settings!.contract!.outputs = [...fix.contract!.outputs]
  expect(() => approvedTaskSettings(team, fix)).toThrow(/工具或文件范围/)
})
