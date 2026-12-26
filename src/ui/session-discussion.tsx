import {useLayoutEffect, useMemo, useRef} from 'react'
import {computed} from 'nanostores'
import {useStore} from '@nanostores/react'
import type {PlanItem, TeamSnapshot} from '../protocol/events.js'
import type {RunOverview} from '../protocol/run-overview.js'
import {currentReviewRound, reviewCycleTaskId, reviewDecision, validCycleHistory} from '../protocol/review-cycle.js'
import type {WorkbenchClient} from './client.js'
import {collaborationTaskKey} from './collaboration-model.js'
import {selectCollaborationOutcome,type OutcomeAction,type OutcomeView} from './collaboration-outcome.js'
import {stageLabel} from './run-explanation.js'
import {useRunOverview} from './use-run-overview.js'
import {useCollaborationView} from './state/collaboration-view.js'
import {$items} from './state/transcript.js'
import {$activeSessionId} from './state/view.js'
import {侧槽,$侧边会话id} from './state/side-chat.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'

type Task = TeamSnapshot['tasks'][number]
type Model = {provider?:string | undefined; model?:string | undefined}
type Handoff = {
  kind: 'plan' | 'assign' | 'submit' | 'review' | 'revise' | 'repair' | 'pass' | 'block' | 'deliver'
  source: 'system' | 'member'
  from: string
  to: string
  title: string
  body: string
  task?: Task
  at?: number | undefined
  model?: string | undefined
  active?: boolean
  reviewNumber?: number
}

function modelName(member?: Model) {
  return member?.provider && member.model ? member.provider + ' / ' + member.model : undefined
}

/** Project the ordered task chain, including prior attempts. No chat generation or inferred tool output. */
function discussion(snapshot: RunOverview, team: TeamSnapshot, outcome: OutcomeView, plan?: PlanItem) {
  const cycle = team.approvedPlan?.reviewCycle
  const pipeline = team.pipeline
  if (team.scienceBatch || (cycle && !validCycleHistory(team)) || (pipeline && team.approvedPlan)) return
  const ids = cycle ? [cycle.checkTaskId, ...Array.from({length:currentReviewRound(team) + 1}, (_,i) =>
    [reviewCycleTaskId(cycle.analyzeTaskId,i), reviewCycleTaskId(cycle.reviewTaskId,i)]).flat()] : pipeline?.taskIds
  if (!ids || new Set(ids).size !== ids.length) return
  const tasks = ids.map(id => team.tasks.find(task => task.id === id)).filter((task):task is Task => !!task)
  if (tasks.length !== ids.length) return
  const rows: Handoff[] = []
  const memberOf = (task:Task) => team.members.find(m => m.name === task.assignee)
  const models = tasks.map(task => modelName(memberOf(task)))
  if (plan?.planner) {
    const model = modelName(plan.planner)
    models.push(model)
    rows.push({kind:'plan',source:'member',from:'Planner',to:'Orchestrator',model,
      title:tf("提交方案第 {0} 版",plan.version),body:plan.title,at:plan.planner.submittedAt})
  }
  const live = snapshot.source === 'live'
  const limit = cycle?.maxRevisions ?? pipeline!.maxRevisions
  let round = 0, reviewCount = 0
  for (const [index,task] of tasks.entries()) {
    if (!task.attemptId || task.attempt < 1 || task.status === 'pending') continue
    const type = task.contract?.resultType
    const review = type === 'review', check = type === 'data-summary'
    if (!review && !check && type !== 'model-metrics') continue
    const model = modelName(memberOf(task))
    const matches = (ref:RunOverview['runs'][number]['taskAttempt']) => ref?.teamId === team.id && ref.taskId === task.id
      && ref.attempt === task.attempt && ref.attemptId === task.attemptId
    const run = snapshot.runs.find(run => matches(run.taskAttempt))
    const started = snapshot.history?.events.find(event => event.type === 'started' && matches(event.taskAttempt))
    const active = live && outcome.state === 'active' && !team.approvedPlanPaused && (task.status === 'in_progress' || task.status === 'claimed')
    const action = review ? round ? tf("第 {0} 次复审",round) : t("独立初审")
      : check ? t("数据核查") : round ? tf("第 {0} 次返工",round) : t("执行分析")
    const state = active && run?.activity ? stageLabel(run.activity.stage) : t("进行中")
    rows.push({kind:review?'review':'assign',source:'system',from:review?'Worker':'Orchestrator',to:review?'Reviewer':'Worker',
      title:active ? action+' · '+state : action,body:task.subject,at:started?.at,task,model,active})
    const receipt = task.receipt, result = receipt?.result
    if (!result || receipt?.state === 'invalid' || !['completed','failed'].includes(task.status)) continue
    if (review && result.data?.kind === 'review') {
      const decision = reviewDecision(receipt,round,limit)
      const pass = decision === 'pass' && task.status === 'completed'
      const revise = decision === 'revise' || decision === 'exhausted'
      const toWorker = decision === 'revise' && tasks[index+1]?.contract?.resultType === 'model-metrics'
      const body = [...new Set([...result.data.findings, result.data.revisionInstructions, result.summary].filter(Boolean))].join('\n')
      rows.push({kind:pass?'pass':revise?'revise':'block',source:'member',from:'Reviewer',to:toWorker?'Worker':'Orchestrator',
        title:pass?t("建议通过"):revise?t("要求返工"):t("审阅受阻"),body,at:task.updatedAt,task,model,reviewNumber:++reviewCount})
      if (toWorker) round++
    } else if (!review) {
      const accepted = task.status === 'completed' && receipt?.state === 'accepted'
      rows.push({kind:!accepted?'block':round?'repair':'submit',source:'member',from:'Worker',to:'Orchestrator',
        title:!accepted?t("执行受阻"):check?t("提交核查结果"):round?t("提交修正说明"):t("提交分析结果"),
        body:result.summary,at:task.updatedAt,task,model})
    }
  }
  if (live && outcome.state === 'accepted' && outcome.acceptanceScope === 'final' && outcome.artifacts.length) {
    rows.push({kind:'deliver',source:'system',from:'Orchestrator',to:t("你"),title:t("独立审阅通过，可交付"),
      body:outcome.acceptedPaths.join(' · ')})
  }
  const latest = rows.at(-1)
  const headline = latest ? latest.from+' → '+latest.to+' · '+latest.title : undefined
  const shared = models.length >= 2 && models.every(name => name && name === models[0]) ? models[0] : undefined
  return {rows,headline,shared}
}

/** A shortcut only. The complete log lives in the existing team dock. */
export function SessionDiscussionLink({client,owner,teamId,onTeam}:{
  client:WorkbenchClient; owner:string; teamId:string; onTeam:()=>void
}) {
  const {snapshot} = useRunOverview(client,owner)
  const {update} = useCollaborationView(owner)
  const team = snapshot?.team
  const outcome = snapshot && team?.captainSessionId === owner && team.id === teamId
    ? selectCollaborationOutcome(snapshot) : undefined
  const latest = snapshot && team && outcome ? discussion(snapshot,team,outcome)?.headline : undefined
  return <Button className="session-discussion-link" variant="ghost" size="sm" onClick={()=>{
    update({expanded:false,reopenInspection:false,discussionRequest:teamId})
    onTeam()
  }}>
    <strong>{t("智能体讨论")}</strong>
    <span aria-live="polite" data-authored="1">{!outcome ? t("查看协作记录")
      : outcome.state === 'history' ? t("历史记录，当前状态未核验")
      : outcome.state === 'unverified' ? t("当前成果尚未核验")
      : outcome.state === 'stopping' ? t("等待执行结束")
      : outcome.state === 'cancelled' ? t("协作已取消")
      : outcome.state === 'failed' ? t("执行未完成")
      : outcome.state === 'blocked' ? (latest ? tf("待核对 · {0}",latest) : t("协作需要核对"))
      : latest ?? t("查看协作记录")}</span>
    <span aria-hidden="true">›</span>
  </Button>
}

export function SessionDiscussion({snapshot,team,outcome,onInspect}:{
  snapshot:RunOverview;team:TeamSnapshot;outcome:OutcomeView
  onInspect:(key:string,action:OutcomeAction,trigger:HTMLButtonElement)=>void
}){
  const owner = team.captainSessionId, teamId = team.id
  const planId = team.approvedPlan?.planId, version = team.approvedPlan?.planVersion
  const main = useStore($activeSessionId), side = useStore($侧边会话id)
  const source = owner === main ? $items : owner === side ? 侧槽.$items : undefined
  const plan = useStore(useMemo(() => computed(source ?? $items, items => source ? items.findLast((item):item is PlanItem =>
    item.type === 'plan' && item.status === 'approved' && item.executionTeamId === teamId
    && item.planId === planId && item.version === version) : undefined),[source,teamId,planId,version]))
  const {discussionRequest,update} = useCollaborationView(owner)
  const log = useRef<HTMLDivElement>(null), follow = useRef(true), details = useRef<HTMLDetailsElement>(null)
  const data = discussion(snapshot,team,outcome,plan)
  useLayoutEffect(() => {
    if (!details.current || discussionRequest !== teamId) return
    details.current.open = true
    follow.current = true
    details.current.querySelector('summary')?.focus({preventScroll:true})
    details.current.scrollIntoView?.({block:'nearest'})
    update({discussionRequest:undefined})
  },[discussionRequest,teamId,update])
  useLayoutEffect(() => {
    if (log.current && follow.current) log.current.scrollTop = log.current.scrollHeight
  },[data?.rows.length,data?.headline,discussionRequest])
  if (!data) return null
  const {rows,shared} = data
  return <details className="session-discussion" ref={details} open onToggle={event => {
    if (event.currentTarget.open && log.current) {follow.current = true; log.current.scrollTop = log.current.scrollHeight}
  }}>
    <summary><strong>{t("智能体讨论")}</strong><span>{tf("{0} 条交接记录",rows.length)}</span></summary>
    <div className="session-discussion-context">
      {shared ? <span data-authored="1">{tf("同一模型分角色 · {0}",shared)}</span> : null}
      <span>{t("按实际派单和成员提交整理")}</span>
    </div>
    <div className="session-discussion-log" role="log" aria-label={t("协作交接记录")} ref={log} onScroll={event=>{
      const el = event.currentTarget
      follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 16
    }}>
      <div className="session-discussion-entries">
        {rows.map(row => {
          const task = row.task
          const versions = row.reviewNumber ? task?.receipt?.versions?.inputs : undefined
          return <div key={row.kind+':'+(task?.id ?? '')} data-handoff={row.kind} data-active={row.active}>
            <header>
              <strong>{row.from} → {row.to}</strong>
              <span>{row.title}</span>
            </header>
            {!shared && row.model ? <small data-authored="1">{row.model}</small> : null}
            <p data-authored="1">{row.body}</p>
            {versions?.length ? <details className="session-discussion-versions">
              <summary>{tf("审阅版本（{0}）",versions.length)} <span data-authored="1">{versions[0]!.path} · SHA256 {versions[0]!.sha256.slice(0,12)}…</span></summary>
              {versions.map(file=><code key={file.path} data-authored="1">{file.path} · {file.bytes} B · SHA256 {file.sha256}</code>)}
            </details> : null}
            <div className="session-discussion-meta">
              <small>{row.source === 'member' ? t("成员提交") : row.kind === 'deliver' ? t("系统验收") : t("系统派单")}</small>
              {row.at !== undefined ? <time>{new Date(row.at).toLocaleTimeString()}</time> : null}
              {task ? <Button variant="ghost" size="xs" aria-label={row.reviewNumber?tf("查看第 {0} 条审阅证据",row.reviewNumber):t("查看证据")}
                onClick={event => onInspect(collaborationTaskKey(teamId,task.id),row.source==='system'?'inspect-feedback':'inspect-artifacts',event.currentTarget)}>
                {t("查看证据")}
              </Button> : null}
            </div>
          </div>
        })}
      </div>
    </div>
  </details>
}
