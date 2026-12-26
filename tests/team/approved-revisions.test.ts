import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as runner from '../../src/team/runner.js'
import * as teamState from '../../src/team/state.js'
import { finalizeTaskVersions } from '../../src/artifacts/task-versions.js'
import { OrchestrationService } from '../../src/orchestration/service.js'
import { OrchestrationStore } from '../../src/orchestration/store.js'
import { acceptTaskResult } from '../../src/orchestration/task-contract.js'
import { selectCollaborationOutcome } from '../../src/protocol/collaboration-outcome.js'
import { approvedTaskBinding, branchForTask, branchTeam, currentReviewRound, reviewBranches, revisionLimitReached, validCycleHistory } from '../../src/protocol/review-cycle.js'
import { RunOverviewSchema } from '../../src/protocol/run-overview.js'
import { stageContract } from '../../src/protocol/science-pipeline.js'
import { assertFourRoleArrangement, parseTaskArrangement, serializeTaskArrangement, type TaskArrangement } from '../../src/protocol/task-arrangement.js'
import { 必填小节 } from '../../src/protocol/plan.js'
import { createProposePlanTool } from '../../src/tools/propose-plan.js'
import type { TaskResult } from '../../src/protocol/task-contract.js'
import { approvedTaskSettings, assertBranchFiles, freezeApprovedPlan, materializeApprovedTeam } from '../../src/team/approved-plan.js'
import { approvedReviewAdmission, prepareApprovedReviewReservations, releaseApprovedReviewReservations, resumeApprovedReviewReservations } from '../../src/team/approved-plan-budget.js'
import { advanceApprovedReview, needsApprovedReconciliation, supersededInCycle, verifyRevisionTarget } from '../../src/team/approved-revisions.js'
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
  const evidence = contract.inputs.map((path,index) => ({
    toolCallId: task.id + '-read-' + index, name: 'read', status: 'done' as const,
    input: { path }, result: readFileSync(join(workspace, path), 'utf8'),
  }))
  const mean = currentReviewRound(branchForTask(team, task.id) ?? team) + 1
  for (const path of contract.outputs) writeFileSync(join(workspace, path), 'mean\n' + mean + '\n')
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

// Both groups use identical titles, role definitions, model and one shared input.
// Deliberately interleave, including reviews before the workers in the proposal.
function dualArrangement(): TaskArrangement {
  const tasks = ['north','south'].flatMap(site => stages.map((stage, i) => {
    const inputs = ['input.csv', site + '.csv'], outputs = [site + '-mean.csv']
    const contract = stageContract({inputs, outputs, requireExecution:false}, stage)
    return {
      id:site + '-' + stage, title:stage, goal:stage, role:stage, acceptance:stage, review:stage === 'review',
      inputs:contract.inputs, outputs:contract.outputs, dependencies:i ? [site + '-' + stages[i-1]] : [],
      execution:{agent:stage, contract},
    }
  }))
  return {mode:'science', dispatch:'team-v1', rationale:'Two independent sites', independentReview:true,
    questions:[], maxRevisions:1, tasks:[2,0,3,5,4,1].map(i => tasks[i]!)}
}

async function dualTeam(plan = dualArrangement()) {
  for (const site of ['north','south']) writeFileSync(join(workspace, site + '.csv'), 'x\n2\n')
  const markdown = serializeTaskArrangement(plan)
  assertFourRoleArrangement(markdown)
  const frozen = await freezeApprovedPlan({
    workspace, owner, planId:'pair', planVersion:1, markdown, definitions,
    tier:'ask-risky', model:{provider:'local',model:'test'},
  })
  return materializeApprovedTeam(frozen, owner)
}

const byPlan = (team:团队, id:string) => {
  const mapping = team.approvedPlan!.tasks.find(m => m.planTaskId === id)!
  return team.tasks.find(t => t.id === mapping.taskId)!
}

it('admits a dual proposal with one visible revision limit and separate member identities', async () => {
  const arrangement = dualArrangement()
  delete arrangement.maxRevisions
  let markdown = ''
  const tool = createProposePlanTool({交:(_,p) => {markdown = p.plan; return {version:1}}})
  const response = await tool.execute('dual',{title:'Two groups',
    plan:必填小节.map(title => '## ' + title + '\nDetails').join('\n'), arrangement})
  expect(response.terminate, response.content[0]?.text).toBe(true)
  assertFourRoleArrangement(markdown)
  const parsed = parseTaskArrangement(markdown)
  if (parsed.state !== 'valid') throw Error('proposal missing')
  expect(parsed.arrangement.maxRevisions).toBe(1)
  const team = await dualTeam(parsed.arrangement)
  expect(new Set(team.members.map(m => m.name)).size).toBe(6)
  expect(team.approvedPlan!.externalInputs).toHaveLength(3)
  expect(validCycleHistory(team)).toBe(true)
  const branches = reviewBranches(team.approvedPlan!)
  expect(branches).toHaveLength(2)
  for (const [i,site] of ['north','south'].entries()) {
    const branch = branchTeam(team, branches[i]!)
    expect(branch.members).toBe(team.members)
    expect(branch.tasks).toHaveLength(3)
    expect(branch.approvedPlan!.reviewCycle!.additional).toBeUndefined()
    expect(branch.approvedPlan!.tasks.map(t => t.planTaskId)).toEqual(stages.map(stage => site + '-' + stage))
    expect(branch.approvedPlan!.externalInputs.map(v => v.path)).toEqual(['input.csv',site + '.csv'])
    expect(byPlan(team,site + '-check').description).toContain('只读核查')
    expect(byPlan(team,site + '-review').description).toContain('revisionInstructions')
    expect(approvedTaskSettings(team,byPlan(team,site + '-check')).versions!.inputs).toEqual(branch.approvedPlan!.externalInputs)
  }
})

it('isolates a rejected second analysis, prior bytes, its recovery and final re-review', async () => {
  const team = await dualTeam()
  for (const stage of stages) for (const site of ['north','south']) {
    await settle(team, byPlan(team, site + '-' + stage), site === 'south' && stage === 'review' ? 'revise' : 'pass')
  }
  const north = byPlan(team,'north-analyze'), south = byPlan(team,'south-analyze')
  const first = structuredClone(north)
  advanceApprovedReview(team, Date.now())
  advanceApprovedReview(team, Date.now())
  expect(team.tasks).toHaveLength(8)
  expect(outcome(team).state).not.toBe('accepted')
  expect(outcome(team,north.id).acceptanceScope).toBe('stage')
  const fix = team.tasks[6]!, review = team.tasks[7]!
  expect(fix.id).toBe(south.id + '_r1')
  expect(fix.assignee).toBe(south.assignee)
  expect(approvedTaskBinding(team.approvedPlan!,review.id)?.memberName).toBe(byPlan(team,'south-review').assignee)
  expect(review.dependencies).toEqual([fix.id])
  expect(supersededInCycle(team,south)).toBe(true)
  expect(supersededInCycle(team,north)).toBe(false)
  expect(currentReviewRound(branchForTask(team,review.id)!)).toBe(1)
  expect(currentReviewRound(branchForTask(team,north.id)!)).toBe(0)
  expect(recoverTeamExecution(team)).toBe(true)
  expect(team.approvedPlanPaused).toBe(true)
  team.approvedPlanPaused = false
  delete team.approvedPlanPauseReason
  const verify = () => verifyRevisionTarget(team, fix, workspace, new AbortController().signal)
  writeFileSync(join(workspace,'south-mean.csv'),'mean\n9\n')
  await expect(verify()).rejects.toThrow(/版本已变化/)
  writeFileSync(join(workspace,'south-mean.csv'),'mean\n1\n')
  await verify()
  await settle(team,fix)
  await settle(team,review)
  expect(north).toEqual(first)
  expect(recoverTeamExecution(team)).toBe(false)
  expect(outcome(team).state).toBe('accepted')
  expect(outcome(team).artifacts.map(a => a.taskId).sort()).toEqual([north.id,fix.id].sort())
  expect(outcome(team,south.id).state).toBe('history')
  review.receipt!.versions!.inputs = north.receipt!.versions!.outputs
  expect(outcome(team).state).not.toBe('accepted')
})

it('reserves two distinct reviews only if all six initial runs fit', async () => {
  const team = await dualTeam()
  const service = new OrchestrationService(new OrchestrationStore(workspace,owner),4)
  try {
    service.configureBudget({maxRuns:5,reserveReviewRuns:true},0)
    expect(() => prepareApprovedReviewReservations(team,service)).toThrow(/预算/)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(0)
    service.configureBudget({maxRuns:6,reserveReviewRuns:true},service.budgetSnapshot().revision)
    const incomplete = structuredClone(team)
    incomplete.tasks = incomplete.tasks.filter(t => t.id !== byPlan(team,'south-review').id)
    expect(() => prepareApprovedReviewReservations(incomplete,service)).toThrow(/审阅/)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(0)
    prepareApprovedReviewReservations(team,service)
    prepareApprovedReviewReservations(team,service)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(2)
    const reviews = ['north-review','south-review'].map(id => approvedReviewAdmission(team,byPlan(team,id).id,service)!.key)
    expect(new Set(reviews).size).toBe(2)
  } finally { await service.close() }
})

it('refuses output aliases at approval and if a hard link appears after approval', async () => {
  const plan = dualArrangement()
  for (const t of plan.tasks.filter(t => t.id.startsWith('south-'))) {
    const rename = (s:string) => s === 'south-mean.csv' ? 'NORTH-MEAN.csv' : s
    t.inputs = t.execution!.contract.inputs = t.inputs.map(rename)
    t.outputs = t.execution!.contract.outputs = t.outputs.map(rename)
  }
  await expect(dualTeam(plan)).rejects.toThrow(/别名/)
  const team = await dualTeam()
  expect(() => assertBranchFiles(team,workspace)).not.toThrow()
  linkSync(join(workspace,'north.csv'),join(workspace,'south-mean.csv'))
  expect(() => assertBranchFiles(team,workspace)).toThrow(/别名/)
  await expect(dualTeam()).rejects.toThrow(/别名/)
})

it('appends one corrective pair per failed branch and accounts for both re-reviews', async () => {
  const team = await dualTeam()
  for (const stage of stages) for (const site of ['north','south']) {
    await settle(team,byPlan(team,site + '-' + stage),stage === 'review' ? 'revise' : 'pass')
  }
  advanceApprovedReview(team,Date.now())
  advanceApprovedReview(team,Date.now())
  expect(team.tasks).toHaveLength(10)
  const service = new OrchestrationService(new OrchestrationStore(workspace,owner),4)
  try {
    service.configureBudget({maxRuns:4,reserveReviewRuns:true},0)
    prepareApprovedReviewReservations(team,service)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(2)
    for (const branch of reviewBranches(team.approvedPlan!)) {
      const local = branchTeam(team,branch)
      expect(local.tasks).toHaveLength(5)
      const fix = local.tasks[3]!, review = local.tasks[4]!
      expect(approvedReviewAdmission(team,fix.id,service)).toBeUndefined()
      expect(approvedReviewAdmission(team,review.id,service)?.stage).toBe('review')
      await settle(team,fix)
      await settle(team,review,'revise')
    }
    advanceApprovedReview(team,Date.now())
    expect(team.tasks).toHaveLength(10)
    expect(outcome(team).state).toBe('blocked')
    expect(recoverTeamExecution(team)).toBe(false)
  } finally { await service.close() }
})

it('rejects cross-branch dependencies, overlapping outputs, and restored mapping or version drift', async () => {
  const cross = dualArrangement()
  cross.tasks.find(t => t.id === 'south-review')!.dependencies.push('north-check')
  await expect(dualTeam(cross)).rejects.toThrow(/三阶段/)
  const collision = dualArrangement()
  for (const t of collision.tasks.filter(t => t.id.startsWith('south-'))) {
    const rename = (s:string) => s === 'south-mean.csv' ? 'north-mean.csv' : s
    t.inputs = t.execution!.contract.inputs = t.inputs.map(rename)
    t.outputs = t.execution!.contract.outputs = t.outputs.map(rename)
  }
  await expect(dualTeam(collision)).rejects.toThrow(/写入目标/)
  const original = await dualTeam()
  for (const mutation of ['extra','mapping','cross','extra input','member','reviewer']) {
    const team = structuredClone(original), b = team.approvedPlan!
    if (mutation === 'extra') team.tasks.push({...team.tasks[0]!,id:'other'})
    if (mutation === 'mapping') b.reviewCycle!.additional![0]!.reviewTaskId = b.reviewCycle!.reviewTaskId
    if (mutation === 'cross') byPlan(team,'south-review').dependencies.push(byPlan(team,'north-analyze').id)
    if (mutation === 'extra input') b.externalInputs.push({...b.externalInputs[0]!,path:'other.csv'})
    if (mutation === 'member') b.tasks[1]!.memberName = b.tasks[0]!.memberName
    if (mutation === 'reviewer') team.members.find(m => m.name === byPlan(team,'south-review').assignee)!.agent = 'analyze'
    expect(validCycleHistory(team),mutation).toBe(false)
    expect(() => approvedTaskSettings(team,byPlan(team,'north-check')),mutation).toThrow()
  }
})

it('does not hide a second interrupted review behind a first blocked verdict on restart', async () => {
  const team = await dualTeam()
  for (const stage of ['check','analyze']) for (const site of ['north','south']) {
    await settle(team,byPlan(team,site + '-' + stage))
  }
  await settle(team,byPlan(team,'north-review'),'blocked')
  const interrupted = byPlan(team,'south-review')
  const {attemptId} = 领取(team,interrupted.id,interrupted.assignee!)
  开始做(team,interrupted.id,attemptId)
  结算(team,interrupted.id,attemptId,{ok:false,output:'unexpected interruption'})
  expect(recoverTeamExecution(team)).toBe(true)
  expect(team.approvedPlanPaused).toBe(true)
  expect(recoverTeamExecution(team)).toBe(false)
  advanceApprovedReview(team,Date.now())
  expect(team.tasks).toHaveLength(6)
})

it.each(['failed check', 'cancelled correction'])('releases the unreachable single-branch review only after a %s drains', async reason => {
  const team = await fixture(1)
  if (reason === 'cancelled correction') {
    await submitRound(team, 'revise')
    advanceApprovedReview(team, Date.now())
  }
  const task = team.tasks.find(t => t.status === 'pending')!, review = team.tasks.at(-1)!
  const service = new OrchestrationService(new OrchestrationStore(workspace, owner), 4)
  try {
    service.configureBudget({ maxRuns: 3, reserveReviewRuns: true }, 0)
    prepareApprovedReviewReservations(team, service)
    const key = approvedReviewAdmission(team, review.id, service)!.key
    const child = service.register('team', [team.id, task.assignee!, '1'], task.assignee!)
    const {attemptId} = 领取(team, task.id, task.assignee!)
    开始做(team, task.id, attemptId)
    let heldDuringRun: number | undefined
    await service.run(child.id, async () => {
      if (reason === 'failed check') 结算(team, task.id, attemptId, {ok:false, output:reason})
      else teamState.取消任务(team, task.id)
      releaseApprovedReviewReservations(team, service)
      heldDuringRun = service.budgetSnapshot().reviewReservedRuns
      return {ok:false, output:reason}
    }, undefined, {teamId:team.id, taskId:task.id, attempt:task.attempt, attemptId})
    expect(heldDuringRun).toBe(1)
    releaseApprovedReviewReservations(team, service)
    expect(service.budgetSnapshot()).toMatchObject({reviewReservedRuns:0, consumedRuns:1, ordinaryRemainingRuns:2})
    resumeApprovedReviewReservations(team, service)
    prepareApprovedReviewReservations(team, service)
    expect(service.budgetSnapshot().reviewReservations?.find(r => r.key === key)?.phase).toBe('released')
    expect(() => approvedReviewAdmission(team, review.id, service)).toThrow(/已结束/)
    expect(review).toMatchObject({status:'pending', attempt:0})
    expect(needsApprovedReconciliation(team)).toBe(true)
  } finally { await service.close() }
})

it('lets the independent branch correct and re-review within six real charges after a failed check', async () => {
  const team = await dualTeam()
  const service = new OrchestrationService(new OrchestrationStore(workspace,owner),4)
  const charge = async (task:任务) => {
    const child = service.register('team',[team.id,task.assignee!,'1'],task.assignee!)
    const result = await service.run(child.id,async () => ({ok:task.status==='completed',output:task.id}),undefined,
      {teamId:team.id,taskId:task.id,attempt:task.attempt,attemptId:task.attemptId!},approvedReviewAdmission(team,task.id,service))
    expect(result.output,result.error).toBe(task.id)
  }
  try {
    service.configureBudget({maxRuns:6,reserveReviewRuns:true},0)
    prepareApprovedReviewReservations(team,service)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(2)
    const failed = byPlan(team,'north-check'), blocked = byPlan(team,'north-review')
    const key = approvedReviewAdmission(team,blocked.id,service)!.key
    const {attemptId} = 领取(team,failed.id,failed.assignee!)
    开始做(team,failed.id,attemptId)
    结算(team,failed.id,attemptId,{ok:false,output:'check failed'})
    await charge(failed)
    releaseApprovedReviewReservations(team,service)
    expect(service.budgetSnapshot().reviewReservations?.find(r => r.key === key)?.phase).toBe('released')
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(1)
    expect(needsApprovedReconciliation(team)).toBe(true)
    for (const stage of stages) {
      prepareApprovedReviewReservations(team,service)
      const task = byPlan(team,'south-' + stage)
      await settle(team,task,stage === 'review' ? 'revise' : 'pass')
      await charge(task)
    }
    advanceApprovedReview(team,Date.now())
    expect(service.budgetSnapshot().consumedRuns).toBe(4)
    prepareApprovedReviewReservations(team,service)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(1)
    for (const task of team.tasks.slice(6)) {
      prepareApprovedReviewReservations(team,service)
      await settle(team,task)
      await charge(task)
    }
    expect(service.budgetSnapshot()).toMatchObject({consumedRuns:6,reviewReservedRuns:0})
    expect(blocked.status).toBe('pending')
    expect(byPlan(team,'north-analyze').attempt).toBe(0)
    expect(team.tasks.at(-1)?.receipt?.state).toBe('accepted')
    expect(outcome(team).state).not.toBe('accepted')
  } finally { await service.close() }
})

it('resumes only untouched sibling work after a proven read-only blocked verdict', async () => {
  const team = await dualTeam()
  for (const stage of stages) await settle(team,byPlan(team,'north-' + stage),stage === 'review' ? 'blocked' : 'pass')
  const north = structuredClone(byPlan(team,'north-review'))
  expect(recoverTeamExecution(team)).toBe(true)
  expect(team.approvedPlanPaused).toBe(true)
  expect(needsApprovedReconciliation(team)).toBe(false)
  for (const issue of ['missing receipt','no versions','changed bytes','failed execution','unknown verdict',
    'no attempt','no evidence','write access','interrupted sibling','cancelled sibling','already attempted']) {
    const copy = structuredClone(team)
    const review = byPlan(copy,'north-review'), sibling = byPlan(copy,'south-check')
    if (issue === 'missing receipt') delete review.receipt
    if (issue === 'no versions') delete review.receipt!.versions
    if (issue === 'changed bytes') review.receipt!.versions!.inputs[0]!.bytes++
    if (issue === 'failed execution') review.receipt!.result!.execution.state = 'failed'
    if (issue === 'unknown verdict') delete review.receipt!.result!.data
    if (issue === 'no attempt') delete review.attemptId
    if (issue === 'no evidence') delete review.receipt!.result!.verification.toolCallIds
    if (issue === 'write access') review.settings!.scope.access = 'workspace-exec'
    if (issue === 'interrupted sibling') sibling.status = 'failed'
    if (issue === 'cancelled sibling') sibling.status = 'cancelled'
    if (issue === 'already attempted') sibling.attempt = 1
    expect(needsApprovedReconciliation(copy),issue).toBe(true)
  }
  const service = new OrchestrationService(new OrchestrationStore(workspace,owner),4)
  try {
    service.configureBudget({maxRuns:3,reserveReviewRuns:true},0)
    resumeApprovedReviewReservations(team,service)
    prepareApprovedReviewReservations(team,service)
    expect(service.budgetSnapshot().reviewReservedRuns).toBe(1)
    expect(approvedReviewAdmission(team,north.id,service)).toBeUndefined()
  } finally { await service.close() }
  team.approvedPlanPaused = false
  delete team.approvedPlanPauseReason
  for (const stage of stages) await settle(team,byPlan(team,'south-' + stage))
  expect(byPlan(team,'north-review')).toEqual(north)
  expect(outcome(team).state).toBe('blocked')
  expect(outcome(team).artifacts).toEqual([])
  expect(recoverTeamExecution(team)).toBe(false)
})

it('pauses a lost settlement without closing a still-draining approved sibling or dispatching again', async () => {
  const plan = dualArrangement()
  for (const task of plan.tasks) if (!task.review) {
    task.inputs = task.execution!.contract.inputs = task.inputs.filter(p => p !== 'input.csv')
  }
  const team = await dualTeam(plan)
  const first = byPlan(team,'north-check'), sibling = byPlan(team,'south-check')
  let endFirst!:()=>void, endSibling!:()=>void, siblingSignal:AbortSignal|undefined
  const one = new Promise<void>(resolve => {endFirst=resolve})
  const two = new Promise<void>(resolve => {endSibling=resolve})
  const run = vi.spyOn(runner,'跑一轮').mockImplementation(async (request,opts) => {
    if(request.memberName===first.assignee)await one
    else { siblingSignal=opts.signal; await two }
    return {ok:false,output:'stopped'}
  })
  const scheduler = new 团队调度器({sessionDir:workspace,定义:()=>definitions,onChange:()=>{},
    跑:{context:{provider:'local',model:'test',cwd:workspace},childOf:()=>{throw Error('unexpected dispatch')}}})
  写团队(scheduler.dir(team.id),team)
  const original=teamState.写团队
  let fired=false
  const writer=vi.spyOn(teamState,'写团队').mockImplementation((dir,snapshot)=>{
    if(!fired&&byPlan(snapshot,'north-check').status==='failed'){fired=true;throw Error('lost settlement')}
    original(dir,snapshot)
  })
  const errors=vi.spyOn(console,'error').mockImplementation(()=>{})
  try {
    await scheduler.踢一下(team.id)
    await vi.waitFor(()=>expect(run).toHaveBeenCalledTimes(2))
    endFirst()
    await vi.waitFor(()=>expect(scheduler.读(team.id).approvedPlanPaused).toBe(true))
    const paused=scheduler.读(team.id)
    expect(paused.approvedPlanPauseReason).toContain('lost settlement')
    expect(byPlan(paused,'north-check').status).toBe('failed')
    expect(byPlan(paused,'north-check').attemptId).toBeUndefined()
    expect(byPlan(paused,'south-check').status).toBe('in_progress')
    expect(paused.members.find(m=>m.name===sibling.assignee)?.status).toBe('working')
    expect(siblingSignal?.aborted).toBe(true)
    expect(()=>scheduler.resumeApprovedPlan(team.id)).toThrow(/排空/)
    endSibling()
    await vi.waitFor(()=>expect(scheduler.hasActiveTeam(team.id)).toBe(false))
    const drained=scheduler.读(team.id)
    expect(drained.approvedPlanPaused).toBe(true)
    expect(drained.tasks.some(t=>['claimed','in_progress'].includes(t.status))).toBe(false)
    expect(needsApprovedReconciliation(drained)).toBe(true)
    await scheduler.踢一下(team.id)
    expect(run).toHaveBeenCalledTimes(2)
  } finally {
    endFirst();endSibling()
    await vi.waitFor(()=>expect(scheduler.hasActiveTeam(team.id)).toBe(false))
    run.mockRestore();writer.mockRestore();errors.mockRestore()
  }
})

it.each(['claimed','in_progress'])('fences the same dispatch loop after an approved %s notification failure',async phase=>{
  const team=await dualTeam()
  let fired=false
  const child=vi.fn(()=>{throw Error('unexpected dispatch')})
  const scheduler=new 团队调度器({sessionDir:workspace,定义:()=>definitions,onChange:snapshot=>{
    if(!fired&&byPlan(snapshot,'north-check').status===phase){fired=true;throw Error('lost notification')}
  },跑:{context:{provider:'local',model:'test',cwd:workspace},childOf:child}})
  写团队(scheduler.dir(team.id),team)
  const errors=vi.spyOn(console,'error').mockImplementation(()=>{})
  try {
    if(phase==='claimed')await expect(scheduler.踢一下(team.id)).rejects.toThrow(/lost notification/)
    else await scheduler.踢一下(team.id)
    await scheduler.踢一下(team.id)
    const paused=scheduler.读(team.id)
    expect(paused.approvedPlanPaused).toBe(true)
    expect(byPlan(paused,'north-check').status).toBe('failed')
    expect(byPlan(paused,'north-check').attemptId).toBeUndefined()
    expect(byPlan(paused,'south-check').attempt).toBe(0)
    expect(child).not.toHaveBeenCalled()
    expect(scheduler.hasActiveTeam(team.id)).toBe(false)
  } finally {errors.mockRestore()}
})
