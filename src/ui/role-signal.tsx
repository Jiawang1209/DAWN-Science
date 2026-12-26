import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { TeamSnapshot } from '../protocol/events.js'
import type { RunOverview } from '../protocol/run-overview.js'
import type { OutcomeView } from './collaboration-outcome.js'
import { discussionRoleLabel, workersFor, workerFor, useRoleDiscussion, type DiscussionRole, type DiscussionHandoff } from './session-discussion-model.js'
import { Button } from './primitives.js'
import { t, tf } from './i18n/index.js'

type Props = {snapshot: RunOverview; team: TeamSnapshot; outcome: OutcomeView}
type Replay = {index:number; mode:'playing'|'paused'|'ended'}
const glyphs = {
  Planner: 'M7 4H4a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1v-4 M8 12l10-10 4 4-10 10-5 1z M15 5l4 4 M8 12l4 4',
  Orchestrator: 'M12 2l6 3.5v7L12 16l-6-3.5v-7z M12 9v7 M6 5.5L12 9l6-3.5 M6 12.5L2 16v3l4 2.5 4-2.5v-4 M18 12.5l4 3.5v3l-4 2.5-4-2.5v-4',
  check: 'M8 4H4v17h16v-7 M8 2h8v4H8z M8 13l3 3 9-10',
  analysis: 'M7 7l-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
  Reviewer: 'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 11.5l3 3 5-6',
  User: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2c0-3 3-5 8-5s8 2 8 5v2',
}
const controlGlyphs = {play:'M6 4l13 8-13 8z',pause:'M8 5v14 M16 5v14',back:'M6 5v14 M18 5l-9 7 9 7',next:'M18 5v14 M6 5l9 7-9 7'}
function Icon({path}:{path:string}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>
}

type Stage = {start:number; end:number}
function groupStages(rows:DiscussionHandoff[]) {
  const stages:Stage[] = []
  rows.forEach((row,index)=>{
    const last=stages.at(-1)
    if(last && row.task && row.task.id===rows[last.start]?.task?.id) last.end=index
    else stages.push({start:index,end:index})
  })
  return stages
}

type MapProps = {team:TeamSnapshot; rows:DiscussionHandoff[]; index:number; step:(i:number)=>void; moving:boolean}
type Actor = {id:string; role:DiscussionRole; member?:string; title:string; job:string; icon:keyof typeof glyphs; col:number; lane:number}
type Point = {x:number;y:number}

function SignalMap({team,rows,index,step,moving}:MapProps) {
  const row=rows[index]!
  const workers=workersFor(team)
  const selectedMember=workerFor(row,team)
  const sync=useRef<HTMLDivElement>(null)
  const [size,setSize]=useState({width:900,height:510})
  useLayoutEffect(()=>{
    if(!sync.current || typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(([entry])=>{
      if(entry?.contentRect.width) setSize({width:entry.contentRect.width,height:entry.contentRect.height})
    })
    observer.observe(sync.current)
    return ()=>observer.disconnect()
  },[])
  const actors: Actor[]=[
    {id:'plan',role:'Planner',title:'Planner',job:t("研究规划"),icon:'Planner',col:0,lane:0},
    {id:'lead',role:'Orchestrator',title:'Orchestrator',job:t("统筹调度"),icon:'Orchestrator',col:1,lane:0},
    ...workers.map((worker,i)=>({...worker,id:worker.icon,job:worker.subtitle,role:'Worker' as const,col:i,lane:1})),
    {id:'audit',role:'Reviewer',title:'Reviewer',job:t("独立审阅"),icon:'Reviewer',col:2,lane:1},
  ]
  if(rows.some(r=>r.kind==='deliver'))
    actors.push({id:'user',role:'User',title:t("你"),job:t("成果交付"),icon:'User',col:2,lane:0})
  const actorFor=(role:DiscussionRole,member?:string)=>actors.find(a=>a.role===role&&(a.role!=='Worker'||a.member===member))
  const from=actorFor(row.source,selectedMember),to=actorFor(row.target,selectedMember)
  const {width,height}=size
  const w=Math.min(230,width*.245),h=122
  const center=(a:Actor):Point=>({x:width*(.17+.33*a.col), y:height*(.24+.45*a.lane)})
  const routes:{a:Actor;b:Actor;path:string;caption:string;anchor:Point;active:boolean;kind:string}[]=[]
  function connect(left:string,right:string,kind:string,caption:string) {
    const a=actors.find(actor=>actor.id===left), b=actors.find(actor=>actor.id===right)
    if(!a||!b||a===b) return
    const reverse=a===to&&b===from
    const active=(a===from&&b===to)||(reverse&&kind!=='return'&&kind!=='review')
    const p=center(reverse&&active?b:a), q=center(reverse&&active?a:b)
    let path:string
    let anchor:Point={x:(p.x+q.x)/2,y:(p.y+q.y)/2-14}
    if(kind==='return') {
      const level=height*.69+h/2+Math.min(62,height*.115)
      path=`M${p.x},${p.y+h/2} V${level-18} Q${p.x},${level} ${p.x-18},${level} H${q.x+18} Q${q.x},${level} ${q.x},${level-18} V${q.y+h/2+6}`
      anchor={x:(p.x+q.x)/2,y:level}
    } else if(p.y===q.y) {
      const d=Math.sign(q.x-p.x)
      path=`M${p.x+d*w/2},${p.y} H${q.x-d*(w/2+6)}`
    } else {
      const d=Math.sign(q.y-p.y),k=Math.sign(q.x-p.x)
      const start=p.x+k*w*.27,end=q.x-k*w*.27
      const mid=(p.y+q.y)/2
      path=`M${start},${p.y+d*h/2} C${start},${mid} ${end},${mid} ${end},${q.y-d*(h/2+6)}`
      anchor={x:(start+end)/2,y:mid}
    }
    routes.push({a,b,kind,active,path,caption,anchor})
  }
  const analyst=workers.find(w=>w.icon==='analysis')?.icon??workers[0]?.icon??'analysis'
  connect('plan','lead','plan',t("方案"))
  connect('lead','user','deliver',t("交付"))
  connect('lead','check','assign',t("核查"))
  if(analyst!=='check') connect('lead',analyst,'analysis',t("派单"))
  connect('audit','lead','pass',t("审阅结论"))
  connect('check',analyst,'dependency',t("前置"))
  connect(analyst,'audit','review',t("送审"))
  if(rows.some(r=>r.kind==='revise'&&r.target==='Worker'))connect('audit',analyst,'return',t("退回修正"))
  const marker=useId().replace(/[^a-zA-Z0-9]/g,'')
  return <div className="signal-map-viewport"><div ref={sync} className="signal-map">
    <svg aria-hidden="true" className="signal-wires" fill="none">
      <defs>{['idle','active'].map(state=><marker key={state} className={state} id={marker+state} markerWidth="8" markerHeight="10" refX="5" refY="5" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 1L5 5 0 9" stroke="currentColor" strokeWidth="1.6"/>
      </marker>)}</defs>
      {routes.map(({kind,path,active})=><g key={kind} data-edge={kind} data-selected={active}>
        <path d={path} className="signal-track" markerEnd={`url(#${marker}${active?'active':'idle'})`}/>
        {active&&moving?<g key={index} strokeLinecap="round" stroke="currentColor">
          <path className="signal-pulse" d={path} pathLength="100" strokeWidth="20" opacity=".18"/>
          <path className="signal-pulse" d={path} pathLength="100" strokeWidth="10"/>
          <path className="signal-pulse signal-core" d={path} pathLength="100" strokeWidth="4"/>
        </g>:null}
      </g>)}
    </svg>
    {routes.map(({kind,caption,active,anchor})=>{
      const text=active?row.kind==='repair'?t("已修正"):row.kind==='submit'?t("已提交"):row.kind==='review'?row.title:caption:caption
      return <span key={kind} className="signal-path-label" data-route={kind} data-selected={active} style={{left:anchor.x,top:anchor.y}}>{text}</span>
    })}
    {actors.map(actor=>{
      const point=actor===from?'sender':actor===to?'receiver':'rest'
      const touching=(entry:DiscussionHandoff)=>actorFor(entry.source,workerFor(entry,team))===actor||actorFor(entry.target,workerFor(entry,team))===actor
      const past=rows.slice(0,index+1).findLastIndex(touching)
      const choice=past<0?rows.findIndex(touching):past
      const last=rows[past]
      const own=rows.slice(0,index+1).findLast(r=>r.origin==='member'&&actorFor(r.source,workerFor(r,team))===actor)
      const task=actor.role==='Worker'?team.tasks.find(t=>t.assignee===actor.member):actor.role==='Reviewer'?team.tasks.find(t=>t.contract?.resultType==='review'):undefined
      const subject=actor.role==='Orchestrator'?tf("{0} 位 Worker · {1} 个阶段",workers.length,groupStages(rows).length):actor.role==='User'?
        (row.kind==='deliver'?row.body.split(' · ').map(p=>p.split('/').at(-1)).join(' · '):t("等待审阅通过")):actor.role==='Planner'?
        rows.find(r=>r.kind==='plan')?.body??actor.job:task?.subject??actor.job
      const status=point==='receiver'&&row.kind==='revise'?t("待修正")
        :point==='receiver'&&row.kind==='deliver'?t("已交付"):point==='receiver'&&row.active?t("进行中")
        :point==='receiver'?t("已接收"):point==='sender'&&row.origin==='member'?row.title
        :point==='sender'?row.kind==='deliver'?t("已交付"):row.kind==='review'?t("已送审"):t("已派单")
        :actor.role==='Orchestrator'&&last?t("已接收")
        :own?.title??(last?t("已派单"):t("待命"))
      const bubble=point==='sender'&&row.origin==='member'&&actor.lane===1
      return <Button key={actor.id} className="signal-node" variant="ghost" size="inline" data-point={point}
        data-role={actor.role} data-member={actor.member} data-icon={actor.icon}
        style={{width:w,height:h,left:center(actor).x,top:center(actor).y}}
        disabled={choice<0} onClick={()=>step(choice)}>
        {bubble?<span className="signal-quote" data-kind={row.kind} data-authored="1">{row.body.split('\n')[0]}</span>:null}
        <span className="signal-actor">
          <span className="signal-orb"><Icon path={glyphs[actor.icon]}/></span>
          <strong>{actor.title}</strong>
        </span>
        <span className="signal-subject" data-authored="1">{subject}</span>
        <span className="signal-state"><span>{actor.job}</span><b>{status}</b></span>
      </Button>
    })}
  </div></div>
}

function Conversation({rows,index,step}:{rows:DiscussionHandoff[];index:number;step:(i:number)=>void}) {
  const rail=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const el=rail.current
    if(!el) return
    // The native dialog is opened after the first layout effect.
    const follow=()=>{el.scrollTop=el.scrollHeight}
    follow()
    const frame=requestAnimationFrame(follow)
    return ()=>cancelAnimationFrame(frame)
  },[index])
  const previous=rows.slice(0,index).findLastIndex(r=>r.origin==='member')
  return <aside className="signal-talk">
    <div className="signal-talk-title"><strong>{t("智能体讨论")}</strong><span>{tf("{0} 条交接记录",index+1)}</span></div>
    <div className="signal-messages" ref={rail} role="log" aria-label={t("智能体讨论")}>
      {rows.slice(0,index+1).map((r,i)=>{
        const current=i===index
        return <Button key={i} variant="ghost" size="inline" className={current?'signal-message signal-current':i===previous?'signal-message signal-prior':'signal-message'}
          data-kind={r.kind} data-origin={r.origin} onClick={()=>step(i)}>
          <span className="signal-from">{discussionRoleLabel(r.source,r)} → {discussionRoleLabel(r.target,r)}
            {r.at!==undefined?<time>{new Date(r.at).toLocaleTimeString()}</time>:null}</span>
          <strong>{r.title}</strong>
          <span className="signal-body" data-authored="1">{r.body}</span>
        </Button>
      })}
    </div>
  </aside>
}

function stageDetails(rows:DiscussionHandoff[],index:number,{start,end}:Stage) {
  const first=rows[start]!,latest=rows[Math.min(end,Math.max(index,start))]!
  const name=first.kind==='plan'?t("研究方案"):first.kind==='deliver'?t("成果交付"):first.title
  const label=index<start?t("未回放"):latest.kind==='revise'?t("要求返工"):latest.kind==='block'?t("受阻")
    :latest.kind==='deliver'?t("已交付"):latest.kind==='pass'?t("审阅通过"):latest.kind==='repair'?t("已修正")
    :latest.kind==='submit'||latest.kind==='plan'?t("已提交"):latest.active?t("进行中"):t("已派单")
  return {first,latest,name,label}
}

/** A new receipt or change of owner invalidates a replay. Polling the same evidence does not. */
export function RoleSignal({snapshot,team,outcome}:Props) {
  const data = useRoleDiscussion(snapshot,team,outcome)
  if (!data.rows.length || team.captainSessionId !== snapshot.ownerSessionId || snapshot.team?.id !== team.id) return null
  const identity = JSON.stringify([snapshot.ownerSessionId,team.id,team.approvedPlan?.planId,snapshot.source,
    outcome.state,!!team.approvedPlanPaused,data.rows.map(r=>[r.kind,r.task?.id,r.task?.attemptId,r.active])])
  return <SignalPlayer key={identity} {...{snapshot,team,outcome}} {...data}/>
}

function SignalPlayer({snapshot,team,outcome,rows,shared}:Props & {rows:DiscussionHandoff[];shared?:string|undefined}) {
  const [replay,setReplay] = useState<Replay>()
  const live = snapshot.source==='live' && outcome.state==='active' && !team.finishedAt && !team.approvedPlanPaused
  const mode = replay?.mode ?? (live?'live':'idle')
  const last = rows.length-1
  const index = replay?.index ?? last
  const row = rows[index]!
  const playing = mode==='playing'
  const stages=groupStages(rows)
  useEffect(()=>{
    if (!playing) return
    const timer = setTimeout(()=>setReplay(index === last ? {mode:'ended',index} : {mode:'playing',index:index+1}),1800)
    return ()=>clearTimeout(timer)
  },[index,last,playing])
  function step(next:number){
    setReplay({mode:next===last?'ended':'paused',index:next})
  }
  const title = rows.find(r=>r.kind==='plan')?.body || team.goal
  const status = replay ? mode==='paused'?t("回放已暂停"):mode==='ended'?t("回放结束"):t("交接回放")
    : snapshot.source!=='live'?t("历史记录"):live?t("实时协作"):team.approvedPlanPaused?t("已暂停")
    : outcome.state==='accepted'?t("已交付"):outcome.state==='cancelled'?t("协作已取消")
    : outcome.state==='stopping'?t("等待执行结束"):outcome.state==='failed'?t("执行未完成"):t("待核对")
  const toggle = playing?t("暂停回放"):mode==='paused'?t("继续回放"):t("回放交接")
  const tone = row.kind==='block'?'block':row.kind==='revise'?'revise':row.kind==='repair'?'repair':'normal'
  return <section className="role-signal" aria-label={t("四角色编排")} data-mode={mode} data-kind={row.kind} data-step={index+1} data-tone={tone}>
    <div className="signal-titlebar">
      <span className="signal-mode">{status}</span>
      <strong data-authored="1" title={title}>{title}</strong>
      {shared?<small data-authored="1">{tf("同一模型分角色 · {0}",shared)}</small>:row.model?<small data-authored="1">{row.model}</small>:null}
    </div>
    <div className="signal-scene">
      <SignalMap {...{team,rows,index,step}} moving={playing||mode==='paused'||!!(live&&row.active)}/>
      <Conversation {...{rows,index,step}}/>
    </div>
    <div className="signal-stages">
      {stages.map(({start,end},i)=>{
        const {first,latest,name,label}=stageDetails(rows,index,{start,end})
        const actor=first.kind==='deliver'?'Orchestrator':first.kind==='plan'?'Planner':first.kind==='review'?'Reviewer':first.workerLabel??'Worker'
        return <Button key={start} className="signal-stage-row" variant="ghost" size="inline" data-stage={i}
          data-kind={index>=start?latest.kind:undefined} aria-current={start<=index&&index<=end?'step':undefined} onClick={()=>step(end)}>
          <span>{actor}</span><strong>{name}</strong><small>{label}</small>
        </Button>
      })}
    </div>
    <div className="signal-controls">
      <Button variant="ghost" size="sm" className="signal-toggle" onClick={()=>setReplay({mode:playing?'paused':'playing',index:replay&&mode!=='ended'?index:0})}>
        <Icon path={playing?controlGlyphs.pause:controlGlyphs.play}/>{toggle}
      </Button>
      <Button variant="ghost" size="sm" disabled={!index} aria-label={t("上一步")} onClick={()=>step(index-1)}><Icon path={controlGlyphs.back}/></Button>
      <div className="signal-steps" role="group" aria-label={t("协作交接记录")}>
        {rows.map((entry,i)=><Button key={i} variant="ghost" size="inline" data-kind={entry.kind} data-reached={i<=index}
          aria-current={index===i?'step':undefined} aria-label={tf("第 {0} 次交接 · {1}",i+1,entry.title)}
          onClick={()=>step(i)}><span/><small aria-hidden="true">{entry.title}</small></Button>)}
      </div>
      <Button variant="ghost" size="sm" disabled={index===last} aria-label={t("下一步")} onClick={()=>step(index+1)}><Icon path={controlGlyphs.next}/></Button>
      <span className="signal-index">{String(index+1).padStart(2,'0')} / {String(rows.length).padStart(2,'0')}</span>
      <Button variant="ghost" size="sm" disabled={!replay} onClick={()=>setReplay(undefined)}>{t("定位最新交接")}</Button>
    </div>
    <div className="signal-readonly">{replay?t("仅读取交接记录，不会重新执行"):null}</div>
  </section>
}
