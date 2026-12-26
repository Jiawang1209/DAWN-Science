import {useId, useLayoutEffect, useRef, useState} from 'react'
import {方案卡} from './plan-card.js'
import {validateExecutableArrangement} from '../protocol/executable-arrangement.js'
import {parseTaskArrangement, type TaskArrangement} from '../protocol/task-arrangement.js'
import {scientificStages} from '../protocol/review-cycle.js'
import type {PlanItem, TeamSnapshot} from '../protocol/events.js'
import type {RunOverview} from '../protocol/run-overview.js'
import {approvedBranchStates, type OutcomeView} from './collaboration-outcome.js'
import {discussionRoleLabel, useRoleDiscussion, workersFor, type DiscussionHandoff} from './session-discussion-model.js'
import {Button} from './primitives.js'
import {t, tf} from './i18n/index.js'

type Props = {team:TeamSnapshot; snapshot:RunOverview; outcome:OutcomeView}
type Task = TeamSnapshot['tasks'][number]
type Branch = ReturnType<typeof approvedBranchStates>[number]
type Kind = 'plan'|'dispatch'|'check'|'analysis'|'review'|'summary'
const icons = {
  plan:'M4 4h7M4 4v16h16v-7M8 16l1-5L18 2l4 4-9 9zM15 5l4 4',
  dispatch:'M9 3h6v6H9zM12 9v4M5 16v-3h14v3M2 16h6v5H2zM16 16h6v5h-6z',
  check:'M3 4h18v16H3zM3 9h18M9 9v11M12 14l2 2 4-4',
  analysis:'M7 6l-5 6 5 6 M17 6l5 6-5 6M14 4l-4 16',
  review:'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 11l3 3 5-6',
  summary:'M5 2h10l4 4v16H5zM14 2v6h5M9 17v-4m3 4v-6m3 6v-2',
}

function verified(team:TeamSnapshot,outcome:OutcomeView){
  return !!team.approvedPlan?.reviewCycle?.additional && outcome.state==='accepted' && outcome.acceptanceScope==='final'
}

/** The summary is derived from the exact final receipt for every branch. No combining incompatible metrics. */
export function ResearchSummary({team,outcome}:{team:TeamSnapshot;outcome:OutcomeView}){
  if(!verified(team,outcome))return null
  const branches=approvedBranchStates(team)
  if(!branches.length||!branches.every(b=>b.final&&outcome.artifacts.some(a=>a.taskId===b.analysis?.id&&a.teamId===team.id)))return null
  return <section className="research-summary" aria-label={t("分支汇总")}>
    <strong>{t("分支汇总")}</strong>
    {branches.map(({branch,analysis,review,round},i)=>{
      const data=analysis?.receipt?.result?.data
      if(!analysis||data?.kind!=='model-metrics')return null
      return <div key={branch.analyzeTaskId} data-summary-task={analysis.id}>
        <b>{tf("分支 {0}",i+1)} · <span data-authored="1">{analysis.subject}</span></b>
        <p data-authored="1">{analysis.receipt?.result?.summary}</p>
        <p data-authored="1">{data.method}{data.sampleCount!==undefined?' · n = '+data.sampleCount:''}</p>
        <p data-authored="1">{Object.entries(data.metrics).map(([key,n])=>key+' = '+n).join('  ·  ')}</p>
        {data.caveats.length?<p data-authored="1">{data.caveats.join(' · ')}</p>:null}
        <small>{round?tf("第 {0} 次复审通过",round):t("初审通过")} · <span data-authored="1">{review?.receipt?.result?.summary}</span></small>
        {outcome.artifacts.filter(a=>a.taskId===analysis.id).map(a=><code key={a.version.path} data-authored="1">{a.version.path}</code>)}
      </div>
    })}
  </section>
}

function taskStatus(task:Task,branch:Branch,running:boolean){
  if(running)return t("执行中")
  if(task.status==='pending')return t("等待执行")
  if(task.status==='cancelled')return t("已取消")
  if(task.status==='claimed'||task.status==='in_progress')return t("记录进行中")
  if(task.status==='failed')return task.receipt?.result?.data?.kind==='review'?t("审阅受阻"):t("执行失败")
  if(task===branch.review)return branch.final?t("审阅通过"):t("待核对")
  return task.receipt?.state==='accepted'?t("已提交"):t("待核对")
}

function Card({id,kind,title,subtitle,status,running,chosen,onSelect,x,y,width,height,round}:{
  id:string;kind:Kind;title:string;subtitle:string;status:string;running:boolean;chosen:boolean;onSelect:()=>void
  x:number;y:number;width:number;height:number;round?:number
}){
  return <Button size="inline" variant="ghost" className="research-node" data-research-id={id}
    data-kind={kind} data-running={running} aria-pressed={chosen} onClick={onSelect}
    style={{left:x,top:y,width,height}}>
    <span><svg viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[kind]}/></svg><b>{title}</b></span>
    <strong title={subtitle} data-authored="1">{subtitle}</strong>
    <small>{status}{round?<em>{'v'+(round+1)}</em>:null}</small>
  </Button>
}

function Edge({d,marker,running,passed,returned}:{d:string;marker:string;running?:string|undefined;passed?:boolean;returned?:boolean}){
  // Selection never enters the animation state or the React key.
  return <g data-running-task={running} data-passed={passed} data-return={returned}>
    <path className="research-track" d={d} markerEnd={`url(#${marker}${returned?'return':running?'live':'idle'})`}/>
    {running?<g stroke="currentColor" strokeLinecap="round">
      <path d={d} pathLength="100" strokeWidth="19" opacity=".2" className="research-pulse"/>
      <path d={d} pathLength="100" strokeWidth="9" className="research-pulse"/>
      <path d={d} pathLength="100" strokeWidth="4" className="research-pulse research-core"/>
    </g>:null}
  </g>
}

/** A receipt travels to the collector once, only on a live transition to a verified pass. */
function ResultEdge({d,marker,passed,live}:{d:string;marker:string;passed:boolean;live:boolean}){
  const prev=useRef(passed)
  const [arriving,setArriving]=useState(false)
  useLayoutEffect(()=>{
    if(live&&passed&&!prev.current)setArriving(true)
    if(!live||!passed)setArriving(false)
    prev.current=passed
  },[live,passed])
  return <>
    <Edge marker={marker} d={d} passed={passed}/>
    {arriving&&live&&passed?<path className="research-arrival" strokeLinecap="round" pathLength="100" d={d}
      onAnimationEnd={()=>setArriving(false)}/>:null}
  </>
}

type GraphTask = {
  id:string; title:string; subject:string; running:boolean; completed:boolean; status:string
}
type GraphBranch = {
  nodes: [GraphTask, GraphTask, GraphTask]
  round:number
  final:boolean
  returnTask?:string|undefined
}

function ResearchMap({branches,selected,select,delivered,version,planning=false,proposed=false,live=false}:{
  branches:GraphBranch[];selected:string|undefined;select:(id:string)=>void;delivered:boolean
  version?:number|undefined;planning?:boolean;proposed?:boolean;live?:boolean
}){
  const marker=useId().replace(/[^a-zA-Z0-9]/g,'')
  const map=useRef<HTMLDivElement>(null)
  const [size,resize]=useState({width:950,height:560})
  useLayoutEffect(()=>{
    if(!map.current||typeof ResizeObserver==='undefined')return
    const ro=new ResizeObserver(([entry])=>{
      if(entry?.contentRect.width)resize({width:entry.contentRect.width,height:entry.contentRect.height})
    })
    ro.observe(map.current)
    return ()=>ro.disconnect()
  },[])
  const {width:w,height:h}=size
  const cw=Math.min(213,w*.197),ch=114
  const start=w*.141,mid=w*.392,end=w*.64,join=w*.889,header=h*.138
  const master=(id:Kind,title:string,subtitle:string,status:string,x:number,y:number)=>
    <Card id={id} kind={id} title={title} subtitle={subtitle} status={status} chosen={selected===id}
      running={planning&&id==='plan'} onSelect={()=>select(id)} width={cw} height={ch} x={x} y={y}/>
  const passed=branches.filter(b=>b.final).length
  const active=branches.filter(b=>b.nodes.some(n=>n.running)).length
  const pending=t("待批准")
  return <div className="research-canvas-scroll"><div className="research-canvas" ref={map}>
    <div className="research-branches" style={{top:header}}>
      {branches.map(({nodes,final},i)=>{
        const current=nodes.find(t=>t.running)??nodes.find(t=>!t.completed)??nodes[2]
        return <div key={nodes[0].id} data-finished={final}>
          <b>{tf("分支 {0}",i+1)}</b>
          <span data-authored="1">{current.subject}</span>
          <small>{current.status}</small>
        </div>
      })}
    </div>
    <svg className="research-wires" aria-hidden="true" fill="none">
      <defs>{['idle','live','return'].map(state=><marker key={state} id={marker+state} className={state}
        markerWidth="9" markerHeight="10" refX="6" refY="5" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M1 1L6 5 1 9" fill="none" stroke="currentColor" strokeWidth="1.8"/>
      </marker>)}</defs>
      <Edge d={planning?`M${mid-cw/2},${header} H${start+cw/2+5}`:`M${start+cw/2},${header} H${mid-cw/2-5}`} marker={marker} passed={!planning} running={planning?'planner':undefined}/>
      {branches.map(({nodes,round,final},i)=>{
        const y=h*(.45+.35*i), center=h*.625
        const [check,analysis,review]=nodes
        const back=y+ch/2+Math.min(43,h*.065)
        const left=start-cw/2, port=left-22
        const dispatch=i===0?`M${mid+cw*.15},${header+ch/2} C${mid+cw*.15},${header+ch/2+60} ${start},${y-ch/2-44} ${start},${y-ch/2-5}`:
          `M${mid-cw*.22},${header+ch/2} q0 15 -16 15 H${port+16} q-16 0 -16 16 V${y-16} Q${port},${y} ${port+14},${y} H${left-5}`
        const edge=(from:number,to:number)=>`M${from+cw/2},${y} H${to-cw/2-5}`
        return <g key={check.id}>
          <Edge marker={marker} d={dispatch} running={check.running?check.id:undefined} passed={check.completed}/>
          <Edge marker={marker} d={edge(start,mid)} running={!round&&analysis.running?analysis.id:undefined} passed={!!round||analysis.completed}/>
          <Edge marker={marker} d={edge(mid,end)} running={review.running?review.id:undefined} passed={final}/>
          {round?<Edge marker={marker} d={`M${end},${y+ch/2} V${back-14} q0 14 -14 14 H${mid+14} q-14 0 -14 -14 V${y+ch/2+5}`}
            running={analysis.running?analysis.id:undefined} returned/>:null}
          <ResultEdge live={live} marker={marker} d={`M${end+cw/2},${y} C${end+cw/2+42},${y} ${join-cw/2-42},${center} ${join-cw/2-5},${center}`} passed={final}/>
        </g>
      })}
    </svg>
    {master('plan','Planner',t("拆解研究任务"),planning?t("规划中"):tf("方案第 {0} 版",version??1),start,header)}
    {master('dispatch','Orchestrator',t("调度与验收"),planning?t("等待方案"):proposed?pending:delivered?t("已交付"):tf("{0} 条分支执行中",active),mid,header)}
    {branches.length?master('summary',t("汇总交付"),tf("{0}/{1} 条审阅通过",passed,branches.length),delivered?t("已交付"):t("等待全部通过"),join,h*.625):null}
    {branches.map(({nodes,round,returnTask},i)=>{
      const y=h*(.45+.35*i)
      return <div key={nodes[0].id} data-branch={i+1}>
        {nodes.map((task,j)=><Card key={task.id} id={task.id} kind={(['check','analysis','review'] as const)[j]!}
          title={task.title} subtitle={task.subject} status={task.status} running={task.running}
          x={[start,mid,end][j]!} y={y} width={cw} height={ch} round={j?round:0}
          chosen={selected===task.id} onSelect={()=>select(task.id)}/>)}
        {returnTask?<Button variant="ghost" size="inline" className="research-return" style={{left:(mid+end)/2,top:y+ch/2+Math.min(43,h*.065)}}
          onClick={()=>select(returnTask)}>{tf("退回 {0} 次",round)}</Button>:null}
      </div>
    })}
    {planning?<div className="research-thinking">
      <strong>{t("Planner 正在拆解研究任务")}</strong>
      <p>{t("方案提交后，这里会展示任务依赖、执行分工和审阅路径。")}</p>
    </div>:null}
  </div></div>
}


function Inspector({team,outcome,plan,rows,selected,reset,inline}:Props & {plan?:PlanItem|undefined;rows:DiscussionHandoff[];selected?:string|undefined;reset:()=>void;inline?:boolean}){
  const task=team.tasks.find(t=>t.id===selected)
  const read=plan&&selected?parseTaskArrangement(plan.markdown):undefined
  const approved=read?.state==='valid'?read.arrangement:undefined
  const mapping=task&&team.approvedPlan?.tasks.find(m=>m.memberName===task.assignee)
  const scope=mapping&&approved?.tasks.find(t=>t.id===mapping.planTaskId)
  const actor=selected==='plan'?'Planner':selected==='dispatch'?'Orchestrator':undefined
  const log=useRef<HTMLDivElement>(null)
  const history=task?rows.filter(r=>r.task?.assignee===task.assignee ||
    (r.task?.contract?.resultType==='review' && r.task.dependencies.some(id=>team.tasks.find(t=>t.id===id)?.assignee===task.assignee)))
    :actor?rows.filter(r=>r.source===actor||r.target===actor):rows
  useLayoutEffect(()=>{
    const el=log.current
    if(!el||selected&&!task)return
    if(typeof requestAnimationFrame==='undefined'){el.scrollTop=el.scrollHeight;return}
    const frame=requestAnimationFrame(()=>{el.scrollTop=el.scrollHeight})
    return ()=>cancelAnimationFrame(frame)
  },[selected,history.length,!!task])
  return <aside className="research-inspector" data-focus-task={selected}>
    <header><strong>{actor??(task?t("成员任务"):selected==='summary'?t("分支汇总"):t("智能体讨论"))}</strong>
      {selected||inline?<Button variant="ghost" size="sm" onClick={reset}>{inline?t("收起成员详情"):t("完整讨论")}</Button>:null}
    </header>
    <div ref={log} className="research-stream" key={selected}>
      {selected==='summary'?<>{verified(team,outcome)?<ResearchSummary team={team} outcome={outcome}/>:<p>{outcome.blocker??t("等待全部通过")}</p>}</>:<>
        {task?<div className="research-contract">
          <strong data-authored="1">{task.subject}</strong>
          {scope?<p data-authored="1">{scope.goal}</p>:null}
          <span>{t("输入")}</span><code data-authored="1">{task.contract?.inputs.join(' · ')}</code>
          {task.contract?.outputs.length?<><span>{t("输出")}</span><code data-authored="1">{task.contract.outputs.join(' · ')}</code></>:null}
        </div>:null}
        {actor==='Planner'?<div className="research-contract">
          <strong data-authored="1">{plan?.title??team.goal}</strong>
          {approved?<><p data-authored="1">{approved.rationale}</p>
            {scientificStages(approved)?.map(({check,analyze,review},i)=><p key={check.id} data-authored="1">
              {tf("分支 {0}",i+1)} · {[check.title,analyze.title,review.title].join(' → ')}
            </p>)}</>:null}
          {plan?.planner?<span>{tf("Planner · 只读规划 · {0} 次只读调用",plan.planner.reads.length)}</span>:null}
        </div>:null}
        {!history.length?<p>{t("尚无提交记录")}</p>:null}
        {history.map((entry,i)=><div key={entry.kind+(entry.task?.id??i)} className="research-entry" data-kind={entry.kind} data-live={entry.active}>
          <small>{discussionRoleLabel(entry.source,entry)} → {discussionRoleLabel(entry.target,entry)}</small>
          <strong>{entry.title}</strong>
          <p data-authored="1">{entry.body}</p>
        </div>)}
      </>}
    </div>
  </aside>
}

/** The incoming edge belongs to the actual running task. A repair travels from the Reviewer back to the analyst. */
function DockEdge({task,reverse=false}:{task:GraphTask|undefined;reverse?:boolean}){
  const d=reverse?'M22 7H3':'M2 7H21'
  return <svg className="dock-transfer" viewBox="0 0 24 14" fill="none" aria-hidden="true"
    data-running-task={task?.running?task.id:undefined} data-return={reverse} data-passed={task?.completed}>
    <path d={d} stroke="currentColor" strokeWidth="1.5"/>
    <path d={reverse?'M8 2L3 7L8 12':'M16 2L21 7L16 12'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
    {task?.running?<g stroke="currentColor" strokeLinecap="round">
      <path className="research-pulse" d={d} pathLength="100" strokeWidth="12" opacity=".24"/>
      <path className="research-pulse" d={d} pathLength="100" strokeWidth="6"/>
    </g>:null}
  </svg>
}

function DockBranch({branch,index,selected,select}:{branch:GraphBranch;index:number;selected:string|undefined;select:(id:string)=>void}){
  const {nodes,round,final}=branch
  const [check,analysis,review]=nodes
  const current=nodes.find(node=>node.running)??nodes.find(node=>!node.completed)??review
  const returning=!!round&&!analysis.completed
  const detail=final&&round?tf("第 {0} 次复审通过",round):current.status
  const node=(task:GraphTask,label:string,passed:boolean)=>{
    const pressed=selected===task.id
    return <Button className="dock-stage" size="inline" variant="ghost" data-research-id={task.id}
      data-running={task.running} data-passed={passed} aria-pressed={pressed} onClick={()=>select(task.id)}
      aria-label={[task.title,label,task.subject,task.status].join(' · ')}>
      <strong>{passed?<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8l4 4 8-8" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2"/></svg>:null}{label}</strong>
      <small>{task.title}</small>
    </Button>
  }
  return <div className="dock-branch" data-branch={index+1} data-finished={final} data-round={round}>
    <div><b>{tf("分支 {0}",index+1)}</b><span data-authored="1">{analysis.subject}</span>
      <small data-running={current.running}>{detail}</small></div>
    <div className="dock-stages">
      <DockEdge task={check}/>{node(check,t("核查"),check.completed)}
      <DockEdge task={round?undefined:analysis}/>{node(analysis,round?t("返工"):t("分析"),analysis.completed)}
      <DockEdge task={returning?analysis:review} reverse={returning}/>{node(review,round?t("复审"):t("审阅"),final)}
    </div>
  </div>
}

/** Focus is strictly local to the inspector. All paths follow the authoritative snapshot. */
export function ResearchNetwork(props:Props & {compact?:boolean}){
  const {team,snapshot,outcome}=props
  const discussion=useRoleDiscussion(snapshot,team,outcome)
  const [selected,select]=useState<string>()
  const branches=approvedBranchStates(team)
  if(branches.length<(props.compact?1:2) || team.captainSessionId!==snapshot.ownerSessionId || snapshot.team?.id!==team.id)return null
  const delivered=snapshot.source==='live'&&outcome.state==='accepted'&&outcome.acceptanceScope==='final'&&branches.every(b=>b.final)
  const active=new Set<string>()
  if(snapshot.source==='live'&&!team.finishedAt&&!team.approvedPlanPaused&&(outcome.state==='active'||outcome.state==='stopping')){
    for(const task of team.tasks){
      if(!task.attemptId||!['claimed','in_progress'].includes(task.status))continue
      const stopping=snapshot.runs.some(run=>run.phase==='stopping'&&run.taskAttempt?.teamId===team.id&&
        run.taskAttempt.taskId===task.id&&run.taskAttempt.attemptId===task.attemptId)
      if(!stopping&&!(outcome.state==='stopping'&&!snapshot.runs.some(run=>run.phase==='running'&&run.taskAttempt?.teamId===team.id&&
        run.taskAttempt.taskId===task.id&&run.taskAttempt.attemptId===task.attemptId)))active.add(task.id)
    }
  }
  const {rows,shared}=discussion
  const workers=workersFor(team)
  const graph:GraphBranch[]=branches.map((b,i)=>{
    const prior=rows.findLast(r=>r.kind==='revise'&&b.local.tasks.some(t=>t.id===r.task?.id))
    const node=(task:Task,j:number):GraphTask=>{
      const running=active.has(task.id)
      const waiting=running&&snapshot.runs.some(run=>run.activity?.stage==='lock-wait'&&
        run.taskAttempt?.teamId===team.id&&run.taskAttempt.taskId===task.id&&run.taskAttempt.attemptId===task.attemptId)
      const title=j===2?'Reviewer '+String(i+1).padStart(2,'0'):workers.find(m=>m.member===task.assignee)?.title??'Worker'
      const status=waiting?t("等待产物锁"):running&&b.round&&j?j===2?t("复审中"):t("返工中"):taskStatus(task,b,running)
      return {id:task.id,subject:task.subject,title,running,completed:task.status==='completed',status}
    }
    return {round:b.round,final:b.final,returnTask:b.round?prior?.task?.id:undefined,
      nodes:[node(b.check!,0),node(b.analysis!,1),node(b.review!,2)]}
  })
  const detail=selected&&team.tasks.find(t=>t.id===selected)
  const focus=detail?branches.flatMap(b=>[b.check,b.analysis,b.review]).find(t=>t?.assignee===detail.assignee)?.id:selected
  const title=rows.find(r=>r.kind==='plan')?.body||team.goal
  const status=snapshot.source!=='live'?t("历史记录"):delivered?t("已交付"):team.approvedPlanPaused?t("已暂停")
    :outcome.state==='cancelled'?t("协作已取消"):outcome.state==='stopping'?t("等待执行结束")
    :active.size?tf("{0} 项执行中",active.size):outcome.state==='active'?t("等待执行"):t("待核对")
  if(props.compact){
    const toggle=(id:string)=>select(focus===id?undefined:id)
    return <section className="research-dock" aria-label={t("四角色编排")} data-delivered={delivered}>
      <header aria-live="polite"><strong data-running={active.size>0}>{status}</strong>
        <span>{tf("{0}/{1} 条审阅通过",graph.filter(b=>b.final).length,graph.length)}</span></header>
      <div className="dock-roles">
        <Button variant="ghost" size="inline" aria-pressed={focus==='plan'} data-research-id="plan" onClick={()=>toggle('plan')}>Planner</Button>
        <DockEdge task={undefined}/>
        <Button variant="ghost" size="inline" aria-pressed={focus==='dispatch'} data-research-id="dispatch" onClick={()=>toggle('dispatch')}>Orchestrator</Button>
        <Button variant="ghost" size="inline" aria-pressed={focus==='log'} data-research-id="log" onClick={()=>toggle('log')}>{t("完整讨论")}</Button>
      </div>
      {graph.map((branch,i)=><DockBranch key={branch.nodes[0].id} branch={branch} index={i} selected={focus} select={toggle}/>)}
      {focus?<Inspector {...props} inline plan={discussion.plan} rows={rows} selected={focus==='log'?undefined:focus} reset={()=>select(undefined)}/>:null}
    </section>
  }
  return <section className="research-network" aria-label={t("并行科研编排")} data-delivered={delivered}>
    <div className="research-heading">
      <span data-running={active.size>0}>{status}</span>
      <strong data-authored="1" title={title}>{title}</strong>
      {shared?<small data-authored="1">{tf("同一模型分角色 · {0}",shared)}</small>:null}
    </div>
    <div className="research-scene">
      <ResearchMap branches={graph} select={select} delivered={delivered} live={snapshot.source==='live'&&!team.approvedPlanPaused} selected={focus} version={team.approvedPlan?.planVersion}/>
      <Inspector {...props} plan={discussion.plan} rows={rows} selected={focus} reset={()=>select(undefined)}/>
    </div>
    <div aria-live="polite" className="research-feed">
      {delivered?<ResearchSummary team={team} outcome={outcome}/>:outcome.blocker?<strong data-authored="1">{outcome.blocker}</strong>:
        <div className="research-handoffs">{branches.map((b,i)=>{
          const last=rows.findLast(r=>r.task&&b.local.tasks.includes(r.task))
          return <div key={b.branch.checkTaskId} data-kind={last?.kind}>
            <small>{tf("分支 {0}",i+1)}{last?' · '+discussionRoleLabel(last.source,last)+' → '+discussionRoleLabel(last.target,last):null}</small>
            <strong>{last?.title??t("等待执行")}</strong>
            <span data-authored="1">{last?.body??b.check!.subject}</span>
          </div>
        })}</div>}
    </div>
  </section>
}

/** Only actual four-role requests use this strip. Drafts never create live task nodes. */
export function DockPreparation({goal,plan,arrangement,busy,onAnswer}:Parameters<typeof ResearchPreparation>[0]){
  const [showPlan,setShowPlan]=useState(false)
  if(goal)return <section className="research-dock" data-preparing="planning" role="status">
    <header><strong data-running="true">{t("Planner 正在拆解研究任务")}</strong></header>
    <div className="dock-request">
      <div>Orchestrator<DockEdge task={{id:'plan',running:true,completed:false,title:'Planner',subject:goal,status:t("规划中")}}/>Planner</div>
      <p data-authored="1">{goal}</p>
    </div>
  </section>
  if(!plan||!arrangement)return null
  return <section className="research-dock" data-preparing="proposed">
    <header><strong>{t("待批准")}</strong><span>{tf("方案第 {0} 版",plan.version)}</span></header>
    <div className="dock-request">
      <strong data-authored="1">{plan.title}</strong>
      <p>{tf("{0} 条独立分支 · 全部审阅通过后汇总",arrangement.tasks.length/3)}</p>
      <Button variant="outline" size="sm" aria-expanded={showPlan} onClick={()=>setShowPlan(!showPlan)}>
        {showPlan?t("收起审批卡"):t("核对并批准方案")}
      </Button>
      {showPlan?<方案卡 item={plan} 能答={!busy} onAnswer={onAnswer}/>:null}
    </div>
  </section>
}

/** This is a projection of the proposed tasks only. No team or runs are synthesized. */
export function ResearchPreparation({goal,plan,arrangement,busy,onAnswer}:{
  goal?:string|undefined;plan?:PlanItem|undefined;arrangement?:TaskArrangement|undefined;busy:boolean
  onAnswer:NonNullable<Parameters<typeof 方案卡>[0]['onAnswer']>
}){
  const [selected,select]=useState<string>()
  const [showPlan,setShowPlan]=useState(false)
  const planning=!!goal
  let index:string[]=[]
  if(!planning&&arrangement){
    try{index=validateExecutableArrangement(arrangement).filter(task=>!task.review).map(task=>task.id)}
    catch{return null}
  }
  const graph:GraphBranch[]=[]
  const groups=!planning&&arrangement?scientificStages(arrangement):undefined
  if(!planning&&(!groups||groups.length!==2||!plan||!arrangement))return null
  for(const [i,{check,analyze,review}] of (groups??[]).entries()){
    const proposed=(task:typeof check)=>({
      id:'proposed-'+task.id,subject:task.title,completed:false,running:false,status:t("待批准"),
      title:task.review?'Reviewer '+String(i+1).padStart(2,'0'):'Worker '+String(index.indexOf(task.id)+1).padStart(2,'0'),
    })
    graph.push({round:0,final:false,nodes:[proposed(check),proposed(analyze),proposed(review)]})
  }
  const task=!planning?arrangement?.tasks.find(item=>'proposed-'+item.id===selected):undefined
  const label=planning?t("规划中"):t("待批准")
  return <section className="research-network" aria-label={t("并行科研编排")} data-preparing={planning?'planning':'proposed'}>
    <div className="research-heading"><span data-running={planning}>{label}</span>
      <strong data-authored="1">{goal??plan?.title}</strong>
      {!planning?<Button variant="outline" size="sm" onClick={()=>setShowPlan(!showPlan)}>{showPlan?t("查看任务分工"):t("核对并批准方案")}</Button>:null}
    </div>
    <div className="research-scene">
      <ResearchMap branches={graph} select={id=>{select(id);setShowPlan(false)}} selected={selected} delivered={false}
        version={plan?.version} planning={planning} proposed/>
      <aside className="research-inspector">
        <header><strong>{showPlan?t("方案"):task?t("成员任务"):selected==='dispatch'?'Orchestrator':selected==='summary'?t("分支汇总"):'Planner'}</strong></header>
        {!planning&&plan?<div className="research-stream" hidden={!showPlan}>
          <方案卡 item={plan} 能答={!busy} onAnswer={onAnswer}/>
        </div>:null}
        <div className="research-stream" hidden={showPlan} key={selected}>
          {task?
            <div className="research-contract">
              <strong data-authored="1">{task.title}</strong><p data-authored="1">{task.goal}</p>
              <span>{t("执行者")}</span><code data-authored="1">{task.execution?.agent}</code>
              <span>{t("输入")}</span><code data-authored="1">{task.inputs.join(' · ')}</code>
              {task.outputs.length?<><span>{t("输出")}</span><code data-authored="1">{task.outputs.join(' · ')}</code></>:null}
              <span>{t("验收")}</span><p data-authored="1">{task.acceptance}</p>
            </div>:<div className="research-entry">
              <strong>{planning?t("任务目标"):selected==='dispatch'?t("调度与验收"):selected==='summary'?t("等待全部通过"):t("拆解研究任务")}</strong>
              <p data-authored="1">{goal??(selected==='summary'?arrangement?.tasks.flatMap(t=>t.outputs).join(' · '):
                selected==='dispatch'?t("各分支独立核查、分析和审阅。退回时只重做对应分支。"):arrangement?.rationale)}</p>
              {!planning&&plan?.planner?<small>{tf("Planner · 只读规划 · {0} 次只读调用",plan.planner.reads.length)}</small>:null}
            </div>}
        </div>
      </aside>
    </div>
    <div className="research-feed">
      {planning?<strong>Orchestrator → Planner</strong>:<>
        <strong>{tf("{0} 条独立分支 · 全部审阅通过后汇总",graph.length)}</strong>
        <span>{tf("每条分支最多返工 {0} 次。初次执行需要 {1} 个任务名额，每轮返工和复审另用 2 个。",arrangement?.maxRevisions??0,graph.length*3)}</span>
      </>}
      <p>{t("先出方案期间只读查看；采纳后才进入原有执行与验收流程。")}</p>
    </div>
  </section>
}
