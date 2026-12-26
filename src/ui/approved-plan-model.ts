import type {TeamSnapshot} from '../protocol/events.js'
import {branchTeam, reviewBranches, currentReviewRound, reviewCycleTaskId, reviewDecision, validCycleHistory} from '../protocol/review-cycle.js'

/** Both progress views follow the latest attempt pair. Older rounds stay in the team audit trail. */
export function approvedPlanRows(team: TeamSnapshot) {
  const binding = team.approvedPlan
  if (!binding || binding.owner !== team.captainSessionId || binding.teamId !== team.id) return []
  const cycle = binding.reviewCycle
  const branches=reviewBranches(binding)
  const verified = !cycle || validCycleHistory(team)
  return binding.tasks.map(member => {
    const branch=branches.find(b=>[b.checkTaskId,b.analyzeTaskId,b.reviewTaskId].includes(member.taskId))
    const round=branch ? currentReviewRound(branchTeam(team,branch)) : 0
    const review = member.taskId === branch?.reviewTaskId
    const taskId = branch && (member.taskId === branch.analyzeTaskId || review)
      ? reviewCycleTaskId(member.taskId, round) : member.taskId
    const task = team.tasks.find(t => t.id === taskId && t.assignee === member.memberName)
    const started = team.tasks.some(t => t.id === member.taskId && t.assignee === member.memberName && t.attempt > 0)
    const accepted = verified && task?.receipt?.state === 'accepted' && (!cycle || !!(task.attemptId && task.attempt > 0 && task.receipt.versions))
    const decision = cycle && review && task?.status === 'failed' && task.attemptId && task.attempt > 0
      ? reviewDecision(task.receipt, round, cycle.maxRevisions) : undefined
    return {...member, taskId, task, started, review, accepted, returned: decision === 'revise' || decision === 'exhausted'}
  })
}
