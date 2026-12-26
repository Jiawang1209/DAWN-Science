import { isDeepStrictEqual } from 'node:util'
import type { SessionManager } from '@earendil-works/pi-coding-agent'
import { approvedBranchStates, selectCollaborationOutcome } from '../protocol/collaboration-outcome.js'
import { ResearchSummaryItemSchema, type ResearchSummaryItem, type TeamSnapshot } from '../protocol/events.js'
import { 出方案工具名 } from '../protocol/plan.js'
import type { RunOverview } from '../protocol/run-overview.js'
import type { ApprovedPlanExecution } from '../team/approved-plan.js'

export const researchSummaryEntry = 'dawn-research-summary'
type Manager = Pick<SessionManager, 'getBranch' | 'getSessionFile' | 'appendCustomEntry'>
type Task = TeamSnapshot['tasks'][number]

// Each field occupies one line. Member-authored text cannot introduce another
// branch heading, active Markdown or an instruction in the model's context.
function line(text: string, limit = 480) {
  const clean = text.replace(/\s+/gu, ' ').trim()
  return clean.length > limit ? clean.slice(0, limit) + '…' : clean
}

function matchesApproval(task: Task, id: string, plan: ApprovedPlanExecution) {
  const frozen = plan.frozenTasks.find(t => t.taskId === id)
  const receipt = task.receipt, result = receipt?.result
  return frozen && frozen.memberName === task.assignee && isDeepStrictEqual(frozen.settings.contract, task.contract)
    && receipt?.state === 'accepted' && result && !result.blockers.length && result.execution.state !== 'failed'
    && (!task.contract?.requireExecution || result.execution.state === 'completed')
    && (!task.contract?.acceptance || receipt.acceptance?.state === 'passed')
}

/** Append once on the active, approving branch. No model turn, mailbox entry or tool invocation. */
export function appendResearchSummary(
  manager: Manager, snapshot: RunOverview, approval: ApprovedPlanExecution,
): ResearchSummaryItem | undefined {
  const team = snapshot.team, binding = team?.approvedPlan
  if (!team || !binding?.reviewCycle || team.approvedPlanPaused || team.finishedAt || team.pipeline || team.scienceBatch ||
      snapshot.source !== 'live' || snapshot.ownerSessionId !== binding.owner || !isDeepStrictEqual(approval.binding, binding)) return
  const outcome = selectCollaborationOutcome(snapshot)
  if (outcome.state !== 'accepted' || outcome.acceptanceScope !== 'final') return
  const id = 'research-summary:' + binding.teamId + ':' + binding.planVersion
  const entries = manager.getBranch()
  if (!manager.getSessionFile() || !entries.some(e => e.type === 'message' && e.message.role === 'assistant' &&
      e.message.content.some(c => c.type === 'toolCall' && c.name === 出方案工具名 && c.id === binding.planId))) return
  if (entries.some(e => e.type === 'custom' && e.customType === researchSummaryEntry &&
      ResearchSummaryItemSchema.safeParse(e.data).data?.id === id)) return

  const branches = approvedBranchStates(team)
  if (!branches.length) return
  const sections = ['Orchestrator · 科研结果摘要 · 方案第 ' + binding.planVersion + ' 版']
  for (const [index, { branch, check, analysis, review, round, final }] of branches.entries()) {
    const result = analysis?.receipt?.result, data = result?.data, verdict = review?.receipt?.result
    if (!final || !check || !analysis || !review || !result || data?.kind !== 'model-metrics' || verdict?.data?.kind !== 'review' ||
        !matchesApproval(check, branch.checkTaskId, approval) || !matchesApproval(analysis, branch.analyzeTaskId, approval) ||
        !matchesApproval(review, branch.reviewTaskId, approval)) return
    const files = outcome.artifacts.filter(a => a.scope === 'final' && a.teamId === team.id &&
      a.taskId === analysis.id && a.attemptId === analysis.attemptId)
    if (!files.length) return
    const rule = analysis.contract?.acceptance?.numeric
    const metrics = Object.entries(data.metrics).map(([key, value]) =>
      line(key) + ' = ' + value + (rule?.metric === key ? ' ' + line(rule.unit) : ''))
    const reviewStage = round ? '第 ' + round + ' 次复审通过' : '初审通过'
    const reviewNote = [verdict.summary, ...verdict.data.findings].join(' · ')
    const heading = (branches.length > 1 ? '分支 ' + (index + 1) + ' · ' : '') + line(analysis.subject, 160)
    sections.push([
      heading,
      ...(metrics.length ? ['主要结果 · ' + metrics.join('，')] : []),
      '方法 · ' + line(data.method) + (data.sampleCount === undefined ? '' : ' · n = ' + data.sampleCount),
      '分析说明 · ' + line(result.summary),
      '限制 · ' + (line(data.caveats.join('，')) || '本次回执未列明'),
      'Reviewer · ' + reviewStage + ' · ' + line(reviewNote),
      '产物 · ' + files.map(({ version: file }) => line(file.path, 512) + ' (SHA-256 ' + file.sha256.slice(0, 12) + '…)').join('，'),
    ].join('\n'))
  }
  const item = ResearchSummaryItemSchema.parse({ type: 'researchSummary', id, at: Date.now(), text: sections.join('\n\n') })
  manager.appendCustomEntry(researchSummaryEntry, item)
  return item
}
