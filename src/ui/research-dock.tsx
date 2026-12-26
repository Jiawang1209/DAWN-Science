import {Button} from './primitives.js'
import {t, tf} from './i18n/index.js'

export type GraphTask = {
  id:string; title:string; subject:string; running:boolean; completed:boolean; status:string
  language?:string|undefined; issue?:boolean; waiting?:boolean
}
export type GraphBranch = {
  nodes:[GraphTask, GraphTask, GraphTask]
  round:number; final:boolean; returnTask?:string|undefined
}
type Selection = {selected:string|undefined; select:(id:string)=>void}

// Only name an interpreter if the output contract identifies it unambiguously.
export function scriptLanguage(paths:readonly string[] = []){
  const py=paths.some(p=>/\.py$/i.test(p))
  const r=paths.some(p=>/\.r$/i.test(p))
  return py===r?undefined:py?'Python':'R'
}

const glyph = {
  plan:'M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1 1-5ZM14 6l4 4M4 16l4 4M13 20h8',
  dispatch:'M12 2 22 7l-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  check:'M4 6c0-4.5 16-4.5 16 0s-16 4.5-16 0v12c0 2 4 3.5 8 3.5M4 12c0 2 4 3.5 8 3.5M20 6v6m-6 6 2.4 2.4L22 15',
  analyze:'M3 18h18M6 14V9m6 5V4m6 10v-3',
  review:'M12 2 3.5 5.5V11c0 5 3.8 9 8.5 11 4.7-2 8.5-6 8.5-11V5.5zM8.5 12l2.3 2.3 4.9-5',
  repair:'M4 10a8.25 8.25 0 1 1 .7 6M4 4v6h6',
  summary:'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 9h10m-10 4h6',
  checkmark:'m5 12 4.5 4.5L19 7',
  messages:'M16 13V5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12l4-3h8q2 0 2-1ZM20 8q2 0 2 2v11l-4-3h-8',
}
function Mark({name}:{name:keyof typeof glyph}){
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={glyph[name]}/>
  </svg>
}

/** The task owns its incoming signal. Selection cannot start or restart a transmission. */
function Wire({d,running,reverse=false,passed=false}:{d:string;running?:string|undefined;reverse?:boolean;passed?:boolean}){
  return <g data-running-task={running} data-return={reverse} data-passed={passed} stroke="currentColor" strokeLinecap="round">
    <path className="dock-track" d={d} vectorEffect="non-scaling-stroke"/>
    {running?<g>
      <path className="research-pulse" d={d} pathLength="100" strokeWidth="13" opacity=".16"/>
      <path className="research-pulse" d={d} pathLength="100" strokeWidth="6"/>
      <path className="research-pulse research-core" d={d} pathLength="100" strokeWidth="2.5"/>
    </g>:null}
  </g>
}

export function DockPlanning(){
  return <div className="dock-planning">
    <span className="dock-hub"><Mark name="dispatch"/>Orchestrator</span>
    <svg width="60" height="24" viewBox="0 0 60 24" fill="none" aria-hidden="true"><Wire d="M4 12H56" running="plan"/></svg>
    <span><Mark name="plan"/>Planner</span>
  </div>
}

function Branch({branch,index,single,selected,select}:Selection & {branch:GraphBranch;index:number;single:boolean}){
  const {nodes,round,final}=branch
  const [check,analysis,review]=nodes
  const returning=!!round&&!analysis.completed
  const flow=(task:GraphTask)=>task.running?task.id:undefined
  const stage=(task:GraphTask,icon:keyof typeof glyph,label:string,passed:boolean)=>{
    const active=task.running
    const caption=task.issue||task.waiting?task.status:label
    return <Button className="dock-stage" size="inline" variant="ghost" data-research-id={task.id}
      data-running={active} data-passed={passed} data-repair={task===analysis&&returning} data-issue={task.issue}
      aria-pressed={selected===task.id} onClick={()=>select(task.id)}
      aria-label={[task.title,label,task.subject,task.status].join(' · ')}>
      <span className="dock-medallion"><Mark name={icon}/>{passed?<i><Mark name="checkmark"/></i>:null}</span>
      <span className="dock-caption"><strong>{caption}</strong><small>{task.title}</small></span>
    </Button>
  }
  const action=round?(analysis.running?t("返工中"):t("返工")):t("分析")
  const verdict=final?(round?tf("第 {0} 次复审通过",round):t("审阅通过"))
    :round?(review.running?t("复审中"):t("复审")):t("独立审阅")
  // SVG and grid share their centres at 40% / 69% and y = 52, 130, 208.
  // Mirroring the second rail keeps the revision arcs on the inside.
  const x=single?80:138,join=single?100:200
  return <div className="dock-branch" data-branch={index+1} data-finished={final} data-round={round}>
    <svg className="dock-wires" aria-hidden="true" viewBox="0 0 200 260" preserveAspectRatio="none" fill="none">
      <Wire d={`M${join} 0 C${join} 27 ${x} 12 ${x} 52`} running={flow(check)} passed={check.completed}/>
      <Wire d={`M${x} 52V130`} running={round?undefined:flow(analysis)} passed={!!round||analysis.completed}/>
      {!returning?<Wire d={`M${x} 130V208`} running={flow(review)} passed={final}/>:
        <Wire d={`M${x} 208C${x+54} 196 ${x+54} 142 ${x} 130`} running={flow(analysis)} reverse/>}
      {returning?<path d={`M${x+35} 174l5.5-6 5.5 6`} stroke="var(--dawn-signal-return)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>:null}
      <Wire d={`M${x} 208 C${x} 248 ${join} 233 ${join} 260`} passed={final}/>
    </svg>
    {stage(check,'check',t("数据核查"),check.completed)}
    {stage(analysis,returning?'repair':'analyze',analysis.language?analysis.language+' '+action:action,analysis.completed)}
    {stage(review,'review',verdict,final)}
  </div>
}

export function DockMap({graph,selected,select,delivered,version,status,running,proposed}:Selection & {
  graph:GraphBranch[];delivered:boolean;version:number;status:string;running:boolean;proposed?:boolean
}){
  const control=(id:string)=>({variant:'ghost' as const,size:'inline' as const,'data-research-id':id,'aria-pressed':selected===id,onClick:()=>select(id)})
  return <>
    <header aria-live="polite">
      <strong data-running={running}>{status}</strong>
      {proposed?<span>{tf("方案第 {0} 版",version)}</span>:<Button {...control('log')}><Mark name="messages"/>{t("完整讨论")}</Button>}
    </header>
    <div className="dock-map" data-single={graph.length===1}>
      <Button {...control('plan')} className="dock-planner"><Mark name="plan"/>Planner<small>v{version}</small></Button>
      <Button {...control('dispatch')} className="dock-hub"><Mark name="dispatch"/>Orchestrator</Button>
      <div className="dock-fan">
        {graph.map((branch,index)=><Branch key={branch.nodes[0].id} branch={branch} index={index} single={graph.length===1} selected={selected} select={select}/>)}
      </div>
      <Button {...control('summary')} className="dock-collector">
        <Mark name={delivered?'checkmark':'summary'}/>
        <strong>{t("主会话汇总")}</strong>
        <small>{proposed?t("等待全部通过"):tf("{0}/{1} 条审阅通过",graph.filter(b=>b.final).length,graph.length)}</small>
      </Button>
    </div>
  </>
}
