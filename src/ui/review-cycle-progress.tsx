import type {TeamSnapshot} from '../protocol/events.js'
import {branchTeam, reviewBranches, currentReviewRound, revisionLimitReached, validCycleHistory} from '../protocol/review-cycle.js'
import type {OutcomeAction, OutcomeView} from './collaboration-outcome.js'
import {collaborationTaskKey} from './collaboration-model.js'
import {t, tf} from './i18n/index.js'
import {SessionDiscussion} from './session-discussion.js'
import type {RunOverview} from '../protocol/run-overview.js'

type Task = TeamSnapshot['tasks'][number]
type Props = {
  snapshot: RunOverview
  team: TeamSnapshot
  outcome: OutcomeView
  onInspect: (key: string, action: OutcomeAction, trigger: HTMLButtonElement) => void
}

function role(task: Task | undefined, round: number) {
  switch (task?.contract?.resultType) {
    case 'data-summary': return t("Worker · 核查数据")
    case 'model-metrics': return round ? t("Worker · 按审阅意见返工") : t("Worker · 执行分析")
    case 'review': return round ? tf("Reviewer · 第 {0} 次复审", round) : t("Reviewer · 初审")
  }
}

/** A review is a historical opinion. Only the overall outcome can clear a delivery. */
export function ReviewCycleProgress({snapshot, team, outcome, onInspect}: Props) {
  const binding = team.approvedPlan
  const cycle = binding?.reviewCycle
  const pipeline = team.pipeline
  if (team.scienceBatch || (binding && !validCycleHistory(team))) return null
  if ((!pipeline && !cycle) || (pipeline && binding)) return null
  if(binding && cycle?.additional){
    const branches=reviewBranches(binding)
    return <div className="review-cycle-progress">
      {branches.map((branch,i)=><p key={branch.checkTaskId}>{tf("分支 {0} · 返工 {1}/{2} 次",i+1,currentReviewRound(branchTeam(team,branch)),cycle.maxRevisions)}</p>)}
      <SessionDiscussion snapshot={snapshot} team={team} outcome={outcome} onInspect={onInspect}/>
    </div>
  }
  const round = pipeline?.round ?? currentReviewRound(team)
  const limit = pipeline?.maxRevisions ?? cycle!.maxRevisions
  const current = team.tasks.find(task => collaborationTaskKey(team.id, task.id) === outcome.actionTarget?.selectionKey)
  const stage = outcome.state === 'active' && !team.approvedPlanPaused && !team.finishedAt ? role(current, round) : undefined
  return <div className="review-cycle-progress">
    <p>{stage ? <strong>{stage} · </strong> : null}{stage && current?.status === 'pending' ? <>{t("尚未执行")} · </> : null}{limit ? tf("返工 {0}/{1} 次", round, limit) : t("不自动返工")}</p>
    {stage ? <p className="hint">{t("Orchestrator · 主会话只在独立审阅通过且产物版本一致后交付。")}</p> : null}
    {outcome.state === 'blocked' && outcome.blocker === revisionLimitReached ? <p className="hint">{t("请先核对退回意见。若要继续修改，请在原会话重新安排。")}</p> : null}
    <SessionDiscussion snapshot={snapshot} team={team} outcome={outcome} onInspect={onInspect}/>
  </div>
}
