import {useMemo} from 'react'
import {computed} from 'nanostores'
import {useStore} from '@nanostores/react'
import type {PlanItem, TeamSnapshot} from '../protocol/events.js'
import type {RunOverview} from '../protocol/run-overview.js'
import {branchTeam, reviewBranches, currentReviewRound, reviewCycleTaskId, reviewDecision, validCycleHistory} from '../protocol/review-cycle.js'
import type {OutcomeView} from './collaboration-outcome.js'
import {stageLabel} from './run-explanation.js'
import {$items} from './state/transcript.js'
import {$activeSessionId} from './state/view.js'
import {侧槽,$侧边会话id} from './state/side-chat.js'
import {$lang,t,tf} from './i18n/index.js'

export type DiscussionRole = 'Planner' | 'Orchestrator' | 'Worker' | 'Reviewer' | 'User'
export interface RoleDiscussion {
  plan?: PlanItem | undefined
  rows: DiscussionHandoff[]
  shared?: string | undefined
  headline?: string | undefined
}

export function workersFor(team:TeamSnapshot) {
  const workers = new Map<string, Set<string>>()
  for (const task of team.tasks) {
    const kind = task.contract?.resultType
    if (!task.assignee || (kind!=='data-summary' && kind!=='model-metrics')) continue
    if (!workers.has(task.assignee)) workers.set(task.assignee,new Set())
    workers.get(task.assignee)!.add(kind)
  }
  return Array.from(workers,([member,types],index)=>({
    member, title:'Worker '+String(index+1).padStart(2,'0'),
    subtitle:types.size>1?t("核查与分析"):types.has('data-summary')?t("数据核查"):t("统计分析"),
    icon:types.has('data-summary')?'check':'analysis',
  } as const))
}

// Review tasks refer to the exact analysis attempt. Do not address a correction to the data checker.
export function workerFor(row:DiscussionHandoff,team:TeamSnapshot) {
  const task=row.task
  if(task?.contract?.resultType!=='review') return task?.assignee
  return team.tasks.find(candidate=>task.dependencies.includes(candidate.id)
    && candidate.contract?.resultType==='model-metrics')?.assignee
}

export function discussionRoleLabel(role: DiscussionRole, entry:DiscussionHandoff) {
  if(role==='Reviewer' && entry.reviewerLabel) return entry.reviewerLabel
  if(role==='Worker' && entry.workerLabel) return entry.workerLabel
  return role === 'User' ? t("你") : role
}

type Task = TeamSnapshot['tasks'][number]
type Model = {provider?:string | undefined; model?:string | undefined}
export type DiscussionHandoff = {
  kind: 'plan' | 'assign' | 'submit' | 'review' | 'revise' | 'repair' | 'pass' | 'block' | 'deliver'
  origin: 'system' | 'member'
  workerLabel?: string
  reviewerLabel?: string
  source: DiscussionRole
  target: DiscussionRole
  title: string
  body: string
  task?: Task
  at?: number | undefined
  model?: string | undefined
  active: boolean
  reviewNumber?: number
}

function modelName(member?: Model) {
  return member?.provider && member.model ? member.provider + ' / ' + member.model : undefined
}

function matchesPlan(plan: PlanItem, teamId: string, planId?: string, version?: number) {
  return plan.status === 'approved' && plan.executionTeamId === teamId && plan.planId === planId && plan.version === version
}

/** Project the ordered task chain, including prior attempts. No chat generation or inferred tool output. */
export function projectRoleDiscussion(snapshot: RunOverview, team: TeamSnapshot, outcome: OutcomeView, plan?: PlanItem): RoleDiscussion {
  if (snapshot.ownerSessionId !== team.captainSessionId || snapshot.team === null ||
      (snapshot.team && (snapshot.team.id !== team.id || snapshot.team.captainSessionId !== snapshot.ownerSessionId))) return {rows:[]}
  const cycle = team.approvedPlan?.reviewCycle
  const pipeline = team.pipeline
  if (team.scienceBatch || (cycle && !validCycleHistory(team)) || (pipeline && team.approvedPlan)) return {rows:[]}
  if(cycle?.additional && team.approvedPlan){
    // Project each chain independently so a return in A cannot advance B's review round.
    // Only the full outcome can emit a delivery. Merge recorded events by actual time.
    const workers=workersFor(team)
    const branches=reviewBranches(team.approvedPlan)
    const views=branches.map((branch,i)=>{
      const local=branchTeam(team,branch)
      const view=projectRoleDiscussion(snapshot, local, outcome, plan)
      for(const row of view.rows){
        const worker=workers.find(w=>w.member===workerFor(row,team))
        if(worker) row.workerLabel=worker.title
        if(row.task?.contract?.resultType==='review') row.reviewerLabel='Reviewer '+String(i+1).padStart(2,'0')
      }
      return view
    })
    const first=views[0]!
    const byTime=(r:DiscussionHandoff)=>r.at??r.task?.updatedAt??0
    const events=views.flatMap(v=>v.rows.filter(r=>r.task)).sort((a,b)=>byTime(a)-byTime(b))
    const rows=[...first.rows.filter(r=>r.kind==='plan'),...events,...first.rows.filter(r=>r.kind==='deliver')]
    const latest=rows.at(-1)
    const headline=latest?discussionRoleLabel(latest.source,latest)+' → '+discussionRoleLabel(latest.target,latest)+' · '+latest.title:undefined
    return {rows,headline,shared:views.every(v=>v.shared===first.shared)?first.shared:undefined}
  }
  const ids = cycle ? [cycle.checkTaskId, ...Array.from({length:currentReviewRound(team) + 1}, (_,i) =>
    [reviewCycleTaskId(cycle.analyzeTaskId,i), reviewCycleTaskId(cycle.reviewTaskId,i)]).flat()] : pipeline?.taskIds
  if (!ids || new Set(ids).size !== ids.length) return {rows:[]}
  const tasks = ids.map(id => team.tasks.find(task => task.id === id)).filter((task):task is Task => !!task)
  if (tasks.length !== ids.length) return {rows:[]}
  const rows: DiscussionHandoff[] = []
  const memberOf = (task:Task) => team.members.find(m => m.name === task.assignee)
  const models = tasks.map(task => modelName(memberOf(task)))
  if (plan?.planner && matchesPlan(plan, team.id, team.approvedPlan?.planId, team.approvedPlan?.planVersion)) {
    const model = modelName(plan.planner)
    const coordinator = modelName(plan.planner.roleModels?.orchestrator)
    if (coordinator) models.push(coordinator)
    models.push(model)
    rows.push({kind:'plan',active:false,origin:'member',source:'Planner',target:'Orchestrator',model,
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
    rows.push({kind:review?'review':'assign',origin:'system',source:review?'Worker':'Orchestrator',target:review?'Reviewer':'Worker',
      title:active ? action+' · '+state : action,body:task.subject,at:started?.at,task,model,active})
    const receipt = task.receipt, result = receipt?.result
    if (!result || receipt?.state === 'invalid' || !['completed','failed'].includes(task.status)) continue
    if (review && result.data?.kind === 'review') {
      const decision = reviewDecision(receipt,round,limit)
      const pass = decision === 'pass' && task.status === 'completed'
      const revise = decision === 'revise' || decision === 'exhausted'
      const toWorker = decision === 'revise' && tasks[index+1]?.contract?.resultType === 'model-metrics'
      const body = [...new Set([...result.data.findings, result.data.revisionInstructions, result.summary].filter(Boolean))].join('\n')
      rows.push({kind:pass?'pass':revise?'revise':'block',active:false,origin:'member',source:'Reviewer',target:toWorker?'Worker':'Orchestrator',
        title:pass?t("建议通过"):revise?t("要求返工"):t("审阅受阻"),body,at:task.updatedAt,task,model,reviewNumber:++reviewCount})
      if (toWorker) round++
    } else if (!review) {
      const accepted = task.status === 'completed' && receipt?.state === 'accepted'
      rows.push({kind:!accepted?'block':round?'repair':'submit',active:false,origin:'member',source:'Worker',target:'Orchestrator',
        title:!accepted?t("执行受阻"):check?t("提交核查结果"):round?t("提交修正说明"):t("提交分析结果"),
        body:result.summary,at:task.updatedAt,task,model})
    }
  }
  if (live && outcome.state === 'accepted' && outcome.acceptanceScope === 'final' && outcome.artifacts.length) {
    rows.push({kind:'deliver',active:false,origin:'system',source:'Orchestrator',target:'User',title:t("独立审阅通过，可交付"),
      body:outcome.acceptedPaths.join(' · ')})
  }
  const workers=workersFor(team)
  for(const row of rows) {
    const worker=workers.find(w=>w.member===workerFor(row,team))
    if(worker) row.workerLabel=worker.title
  }
  const latest = rows.at(-1)
  const headline = latest ? discussionRoleLabel(latest.source,latest)+' → '+discussionRoleLabel(latest.target,latest)+' · '+latest.title : undefined
  const shared = models.length >= 2 && models.every(name => name && name === models[0]) ? models[0] : undefined
  return {rows,headline,shared}
}

/** Subscribe to the matching plan only. Main and side chats never share a transcript slot. */
export function useRoleDiscussion(snapshot: RunOverview, team: TeamSnapshot, outcome: OutcomeView): RoleDiscussion {
  const owner = team.captainSessionId, teamId = team.id
  const planId = team.approvedPlan?.planId, version = team.approvedPlan?.planVersion
  const main = useStore($activeSessionId), side = useStore($侧边会话id)
  const source = owner === main ? $items : owner === side ? 侧槽.$items : undefined
  const plan = useStore(useMemo(() => computed(source ?? $items, items => source ? items.findLast((item):item is PlanItem =>
    item.type === 'plan' && matchesPlan(item,teamId,planId,version)) : undefined),[source,teamId,planId,version]))
  const language = useStore($lang)
  return useMemo(() => ({...projectRoleDiscussion(snapshot,team,outcome,plan),plan}),[snapshot,team,outcome,plan,language])
}
