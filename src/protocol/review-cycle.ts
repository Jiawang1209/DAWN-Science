/** Shared scientific review rules. These functions neither run agents nor grant permissions. */
import {ApprovedPlanBindingSchema, type ApprovedPlanBinding, type ReviewBranch} from './approved-plan.js'
export type {ReviewBranch} from './approved-plan.js'
import type {TaskArrangement} from './task-arrangement.js'
import {sameFileVersions} from './file-versions.js'
import type {TaskContract, TaskReceipt} from './task-contract.js'

export function assertIndependentReviewer(analyst: string, reviewer: string) {
  if (analyst === reviewer) throw Error('分析与审阅必须选择不同执行者')
}

/** Resolve independent triples by their edges. Neither a title nor the position
 * of a task in a Planner response identifies the responsible analyst. */
export function scientificStages(plan: TaskArrangement) {
  if (plan.mode !== 'science' || !plan.dispatch || !plan.independentReview || ![3,6].includes(plan.tasks.length)) return
  const branches = []
  const checks = plan.tasks.filter(t => t.execution?.contract.resultType === 'data-summary')
  const same = (a: string[], b: string[]) => a.length === b.length && a.every(path => b.includes(path))
  for (const check of checks) {
    const analyze = plan.tasks.find(t => t.execution?.contract.resultType === 'model-metrics' && same(t.dependencies, [check.id]))
    const review = analyze && plan.tasks.find(t => t.review && t.execution?.contract.resultType === 'review' &&
      t.dependencies.includes(analyze.id) && t.dependencies.every(id => id === check.id || id === analyze.id))
    if (!analyze || !review || check.review || analyze.review || check.dependencies.length || check.outputs.length ||
        !check.inputs.length || check.execution!.contract.access !== 'read-only' || !check.execution!.contract.requireReview ||
        !analyze.outputs.length || !same(analyze.inputs, check.inputs) || !same(review.inputs, analyze.outputs) ||
        !review.execution!.contract.requireReview || review.execution!.contract.access !== 'read-only') return
    branches.push({check, analyze, review})
  }
  return branches.length * 3 === plan.tasks.length ? branches : undefined
}

type CycleTeam = {approvedPlan?: ApprovedPlanBinding | undefined; tasks: readonly {id: string}[]}
export const reviewCycleTaskId = (base: string, round: number) => round === 0 ? base : `${base}_r${round}`
export function reviewBranches(binding: ApprovedPlanBinding): ReviewBranch[] {
  const cycle = binding.reviewCycle
  if (!cycle) return []
  const {checkTaskId, analyzeTaskId, reviewTaskId} = cycle
  return [{checkTaskId, analyzeTaskId, reviewTaskId}, ...(cycle.additional ?? [])]
}
/** A read-only view over one branch's existing records. Leave the full member
 * roster intact. Task IDs are exact, including the bounded revision suffixes. */
export function branchTeam<T extends CycleTeam>(team: T, branch: ReviewBranch): T {
  const binding = team.approvedPlan, cycle = binding?.reviewCycle
  if (!binding || !cycle) return {...team, tasks: []}
  const ids = [branch.checkTaskId, branch.analyzeTaskId, branch.reviewTaskId]
  const mapped = ids.flatMap(id => binding.tasks.filter(task => task.taskId === id))
  const tasks = team.tasks.filter(task => {
    const mapping = approvedTaskBinding(binding, task.id)
    return mapping && ids.includes(mapping.taskId)
  })
  const check: {contract?: TaskContract | undefined; id: string} | undefined = tasks.find(task => task.id === branch.checkTaskId)
  const externalInputs = cycle.additional ? binding.externalInputs.filter(v => check?.contract?.inputs.includes(v.path)) : binding.externalInputs
  return {...team, tasks, approvedPlan:{...binding, tasks:mapped, externalInputs,
    reviewCycle:{version:1, maxRevisions:cycle.maxRevisions, checkTaskId:branch.checkTaskId,
      analyzeTaskId:branch.analyzeTaskId, reviewTaskId:branch.reviewTaskId}}}
}

export function currentReviewRound(team: CycleTeam): number {
  const cycle = team.approvedPlan?.reviewCycle
  if (!cycle) return 0
  let round = 0
  while (round < cycle.maxRevisions && team.tasks.some(t => t.id === reviewCycleTaskId(cycle.reviewTaskId, round + 1))) round++
  return round
}
/** Resolve an execution record to its immutable plan member. Never infer identity from a label. */
export function approvedTaskBinding(binding: ApprovedPlanBinding, id: string) {
  const cycle = binding.reviewCycle
  if (cycle) {
    for (const branch of reviewBranches(binding)) for (let i = 1; i <= cycle.maxRevisions; i++) {
      for (const base of [branch.analyzeTaskId, branch.reviewTaskId]) {
        if (id === reviewCycleTaskId(base, i)) return binding.tasks.find(t => t.taskId === base)
      }
    }
  }
  return binding.tasks.find(t => t.taskId === id)
}

export function branchForTask<T extends CycleTeam>(team: T, id: string): T | undefined {
  const binding = team.approvedPlan
  if (!binding?.reviewCycle) return
  const base = approvedTaskBinding(binding, id)
  const branch = base && reviewBranches(binding).find(b =>
    b.checkTaskId === base.taskId || b.analyzeTaskId === base.taskId || b.reviewTaskId === base.taskId)
  return branch ? branchTeam(team, branch) : undefined
}

export type ReviewDecision = 'pass' | 'revise' | 'exhausted' | 'blocked'
export function reviewDecision(receipt: TaskReceipt | undefined, round: number, limit: number): ReviewDecision {
  const result = receipt?.result
  const data = result?.data
  if (!result || data?.kind !== 'review' || result.blockers.length || result.execution.state === 'failed') return 'blocked'
  if (data.verdict === 'pass' && receipt?.state === 'accepted' && result.verification.state === 'reviewed') return 'pass'
  if (data.verdict !== 'revise' || receipt?.state !== 'blocked' || !data.findings.length ||
      result.verification.state === 'unreviewed') return 'blocked'
  return round < limit ? 'revise' : 'exhausted'
}
export const revisionLimitReached = '审阅仍需修正，已达到修正次数上限'


type Stage = {
  id: string
  assignee?: string | undefined
  status: string
  dependencies: string[]
  contract?: TaskContract | undefined
  attemptId?: string | undefined
  receipt?: TaskReceipt | undefined
}
type ReviewTeam = Omit<CycleTeam,'tasks'> & {
  id: string
  captainSessionId: string
  members: readonly {name: string; agent: string}[]
  tasks: readonly Stage[]
}

/** Check the evidence independently of whether the verdict permits any more work. */
export function hasRejectedVersion(team: ReviewTeam, round: number): boolean {
  const binding = team.approvedPlan
  const cycle = binding?.reviewCycle
  if (!binding || !cycle) return false
  const {tasks} = team
  const check = tasks.find(t => t.id === cycle.checkTaskId)
  const analysis = tasks.find(t => t.id === reviewCycleTaskId(cycle.analyzeTaskId,round))
  const review = tasks.find(t => t.id === reviewCycleTaskId(cycle.reviewTaskId,round))
  const data = review?.receipt?.result?.data
  const summary = check?.receipt?.result?.data
  const versions = analysis?.receipt?.versions
  const reviewed = review?.receipt?.versions
  return !!(check?.status === 'completed' && check.attemptId && check.receipt?.state === 'accepted' &&
    summary?.kind === 'data-summary' && !summary.issues.length && check.receipt.versions &&
    sameFileVersions(check.receipt.versions.inputs,binding.externalInputs) &&
    analysis?.status === 'completed' && analysis.attemptId && analysis.receipt?.state === 'accepted' &&
    analysis.receipt.result?.data?.kind === 'model-metrics' && versions?.outputs.length &&
    sameFileVersions(versions.inputs,binding.externalInputs) &&
    analysis.contract?.outputs.length === versions.outputs.length &&
    versions.outputs.every(v => analysis.contract!.outputs.includes(v.path)) &&
    review?.status === 'failed' && review.attemptId && review.dependencies.includes(analysis.id) &&
    review.receipt?.state === 'blocked' &&
    data?.kind === 'review' && reviewed && sameFileVersions(versions.outputs,reviewed.inputs) &&
    data.reviewedPaths.length === reviewed.inputs.length && reviewed.inputs.every(v => data.reviewedPaths.includes(v.path)))
}

/** Both the dispatcher and the final delivery require a complete chain of rejected versions. */
export function canRevise(team: ReviewTeam, round: number): boolean {
  const cycle = team.approvedPlan?.reviewCycle
  if (!cycle || !hasRejectedVersion(team,round)) return false
  const review = team.tasks.find(t => t.id === reviewCycleTaskId(cycle.reviewTaskId,round))
  return reviewDecision(review?.receipt,round,cycle.maxRevisions) === 'revise'
}

export function validCycleHistory(team: ReviewTeam): boolean {
  const binding = team.approvedPlan
  const cycle = binding?.reviewCycle
  if (!binding || !cycle || binding.teamId !== team.id || binding.owner !== team.captainSessionId) return false
  if (!ApprovedPlanBindingSchema.safeParse(binding).success ||
      new Set(team.members.map(m => m.name)).size !== team.members.length) return false
  if (cycle.additional) {
    const branches = reviewBranches(binding).map(branch => branchTeam(team, branch))
    // A projection must not conceal any orphan, extra, or cross-branch record.
    if (branches.reduce((n, branch) => n + branch.tasks.length, 0) !== team.tasks.length ||
        !branches.every(validCycleHistory)) return false
    const inputs = new Set(branches.flatMap(b => b.approvedPlan!.externalInputs.map(v => v.path)))
    if (inputs.size !== binding.externalInputs.length) return false
    const outputs = reviewBranches(binding).flatMap(b => team.tasks.find(t => t.id === b.analyzeTaskId)!.contract!.outputs)
    return outputs.every((path,i) => [...outputs.slice(0,i),...inputs].every(other =>
      path !== other && !path.startsWith(other + '/') && !other.startsWith(path + '/')))
  }
  const round = currentReviewRound(team)
  const {tasks} = team
  if (tasks.length !== 3 + 2 * round || new Set(tasks.map(t => t.id)).size !== tasks.length) return false
  const [checker, analyst, reviewer] = [cycle.checkTaskId,cycle.analyzeTaskId,cycle.reviewTaskId].map(id =>
    team.members.find(m => m.name === binding.tasks.find(t => t.taskId === id)?.memberName))
  if (!checker || !analyst || !reviewer || analyst.agent === reviewer.agent) return false
  const check = tasks.find(t => t.id === cycle.checkTaskId)
  const original = tasks.find(t => t.id === cycle.analyzeTaskId)?.contract
  const sameInputs = (contract: TaskContract) => contract.inputs.length === binding.externalInputs.length &&
    binding.externalInputs.every(v => contract.inputs.includes(v.path))
  if (!original || !binding.externalInputs.length || check?.assignee !== checker.name || check.dependencies.length ||
      check.contract?.resultType !== 'data-summary' || check.contract.outputs.length ||
      check.contract.access !== 'read-only' || !check.contract.requireReview || !sameInputs(check.contract)) return false
  for (let i = 0; i <= round; i++) {
    const a = tasks.find(t => t.id === reviewCycleTaskId(cycle.analyzeTaskId,i))
    const r = tasks.find(t => t.id === reviewCycleTaskId(cycle.reviewTaskId,i))
    if (a?.assignee !== analyst.name || a.contract?.resultType !== 'model-metrics' ||
        a.dependencies.length !== 1 || !a.dependencies.includes(check.id) || !sameInputs(a.contract) ||
        a.contract.access !== original.access || a.contract.requireExecution !== original.requireExecution ||
        !a.contract.outputs.length || a.contract.outputs.length !== original.outputs.length ||
        !a.contract.outputs.every(path => original.outputs.includes(path)) ||
        r?.assignee !== reviewer.name || r.contract?.resultType !== 'review' ||
        r.contract.access !== 'read-only' || !r.contract.requireReview || r.contract.outputs.length || !r.dependencies.includes(a.id) ||
        r.dependencies.some(id => id !== a.id && id !== check.id) ||
        r.contract.inputs.length !== a.contract.outputs.length ||
        !a.contract.outputs.every(path => r.contract!.inputs.includes(path)) ||
        (i < round && !canRevise(team,i))) return false
  }
  return true
}
