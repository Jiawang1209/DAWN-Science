import {PlanningContractSourceForm} from './planning-contract-source-form.js'
import type {WorkbenchClient} from './client.js'
import type {PlanningContractSelection} from '../protocol/planning-contract-source.js'
import {PlanClarification} from './plan-clarification.js'
import {parseTaskArrangement,type ArrangementMode} from '../protocol/task-arrangement.js'
import type {RoleModel,RoleModels} from '../protocol/planner.js'
import {RoleModelPicker,useRoleModelDraft} from './role-model-picker.js'
import {useEffect,useRef,useState} from 'react'
import type {TranscriptItem} from '../protocol/index.js'
import {TaskArrangementView} from './task-arrangement-view.js'
import {Button} from './primitives.js'
import {下拉图标} from './icons.js'
import {t,tf} from './i18n/index.js'
type Plan=Extract<TranscriptItem,{type:'plan'}>
export function OrchestrationAdvisor({task,plan,busy=false,planning=false,replyVersion,unsupported,onGenerate,onStop,ownerSessionId,client,modelChoices=[],sessionModel}:{
 client?:WorkbenchClient|undefined;ownerSessionId?:string|undefined;task:string;plan?:Plan|undefined;busy?:boolean;planning?:boolean;replyVersion?:string|undefined;unsupported?:string|undefined
 modelChoices?:readonly RoleModel[]|undefined;sessionModel?:RoleModel|undefined
 onGenerate:(task:string,adjustment:string,signal:AbortSignal,mode?:ArrangementMode,roleModels?:RoleModels)=>Promise<void>
 onStop?:(()=>Promise<void>)|undefined
}){
 const[goal,setGoal]=useState(task),[adjustment,setAdjustment]=useState(''),[sending,setSending]=useState(false),[stopping,setStopping]=useState(false),[sent,setSent]=useState(false),[error,setError]=useState('')
 const[cancelVersion,setCancelVersion]=useState(0)
 const {enabled:fourRole,models,options,missing,change}=useRoleModelDraft(ownerSessionId,plan,modelChoices)
 const unavailable=fourRole&&missing
 const locked=sending||stopping||busy||!!unsupported
 const configure=(enabled:boolean,roles:RoleModels)=>{change(enabled,roles);setSent(false);setError('')}
 const generateFourRoles=(task:string,adjustment:string,signal:AbortSignal)=>
  Object.keys(models).length?onGenerate(task,adjustment,signal,'four-role',models):onGenerate(task,adjustment,signal,'four-role')
 const stopPending=useRef(false),scope=useRef(0)
 const edited=useRef(false),request=useRef<AbortController|undefined>(undefined)
 const baseline=useRef<{reply:string|undefined;plan:string|undefined}|undefined>(undefined)
 useEffect(()=>{if(!edited.current)setGoal(task)},[task])
 useEffect(()=>{
  edited.current=false;setGoal(task);setAdjustment('')
 },[ownerSessionId])
 useEffect(()=>{
  scope.current++;stopPending.current=false;setStopping(false);setSending(false);setSent(false);setError('');baseline.current=undefined
  return()=>{scope.current++;request.current?.abort();request.current=undefined}
 },[client,ownerSessionId])
 useEffect(()=>{
  if(baseline.current&&plan?.planId!==baseline.current.plan&&parseTaskArrangement(plan?.markdown??'').state==='valid'){
   setSent(false);setError(previous=>previous===t("本轮没有提交新的有效任务安排，请查看对话中的原因后重试。")?'':previous);return
  }
  if(sent&&!busy&&baseline.current&&replyVersion!==baseline.current.reply&&(plan?.planId===baseline.current.plan||parseTaskArrangement(plan?.markdown??'').state!=='valid')){setSent(false);setError(t("本轮没有提交新的有效任务安排，请查看对话中的原因后重试。"))}
 },[sent,busy,replyVersion,plan])
 const confirmSource=async(selection:PlanningContractSelection|null,revision:number,signal:AbortSignal)=>{
  if(!client||!ownerSessionId||signal.aborted||request.current||stopPending.current||busy||unsupported)throw Error(t("会话正在处理，请稍后确认约束。"))
  const controller=new AbortController(),abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true})
  request.current=controller;setSending(true);setError('')
  const active=()=>{if(controller.signal.aborted)throw Error(t("约束确认已取消；请重新查看当前会话状态。"))}
  try{
   active();await client.get('acquireLease',{sessionId:ownerSessionId,holder:'user'});active()
   const state=await client.get<import('../protocol/planning-contract-source.js').PlanningSourceState>('confirmPlanningContractSource',{sessionId:ownerSessionId,expectedRevision:revision,selection});active()
   return state
  }finally{signal.removeEventListener('abort',abort);if(request.current===controller){request.current=undefined;setSending(false)}}
 }
 const generate=async()=>{
  if(request.current||stopPending.current||busy||unsupported||unavailable||!goal.trim())return
  baseline.current={reply:replyVersion,plan:plan?.planId}
  const controller=new AbortController();request.current=controller;edited.current=true;setSending(true);setSent(false);setError('')
  try{
   if(fourRole)await generateFourRoles(goal.trim(),adjustment.trim(),controller.signal)
   else await onGenerate(goal.trim(),adjustment.trim(),controller.signal)
   if(!controller.signal.aborted)setSent(true)
  }
  catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:String(e))}
  finally{if(request.current===controller){request.current=undefined;setSending(false)}}
 }
 const clarify=async(task:string,answers:string,signal:AbortSignal)=>{
  if(signal.aborted||request.current||stopPending.current||busy||unsupported)throw Error(t("会话已切换或规划已取消，未发送到其他会话。"))
  // Share admission and cancellation with ordinary replanning, including pre-send RPCs.
  const controller=new AbortController(),abort=()=>controller.abort()
  // Keep the origin's abort linked after acknowledgement too: a plan/owner remount
  // invalidates this generation even when the transport promise has already settled.
  signal.addEventListener('abort',abort,{once:true})
  request.current=controller;setSending(true);setError('')
  try{
   if(plan?.planner?.mode==='four-role')await generateFourRoles(task,answers,controller.signal)
   else await onGenerate(task,answers,controller.signal)
  }
  finally{if(request.current===controller){request.current=undefined;setSending(false)}}
 }
 const stop=async()=>{if(stopPending.current)return;const generation=scope.current;stopPending.current=true;setCancelVersion(v=>v+1);setStopping(true);baseline.current=undefined;request.current?.abort();request.current=undefined;setSending(false);setSent(false);setError('');try{await onStop?.()}catch(e){if(scope.current===generation)setError(e instanceof Error?e.message:String(e))}finally{if(scope.current===generation){stopPending.current=false;setStopping(false)}}}
 const arrangement=plan?parseTaskArrangement(plan.markdown):undefined
 const awaiting=plan?.status==='proposed'&&arrangement?.state==='valid'&&arrangement.arrangement.questions.length>0
 const clarifyWithRoles=awaiting&&plan.planner?.mode==='four-role'
 const form=<div className="auto-arrangement-form">
  <div className="arrangement-review-policy">
   <label>
    <input className="control" type="checkbox" checked={fourRole} disabled={locked}
      onChange={e=>configure(e.target.checked,models)}/>{t("四角色科研协作")}
   </label>
   {!fourRole?<p className="hint">{t("默认沿用当前模型，各角色独立工作，无需新建 Bot。")}</p>:null}
   {fourRole?<RoleModelPicker models={models} options={options} sessionModel={sessionModel} disabled={locked} onChange={roles=>configure(true,roles)}/>:null}
   {fourRole?<details className="role-model-help">
    <summary>{t("四个角色如何分工")}<下拉图标/></summary>
    <p><strong>Orchestrator</strong> · {t("按你批准的方案调度、停止、重新派发和交付。")}</p>
    <p><strong>Planner</strong> · {t("设计研究方法，拆解任务，按反馈修订方案。")}</p>
    <p><strong>Worker</strong> · {t("核查数据，在授权范围内执行代码和修正产物。")}</p>
    <p><strong>Reviewer</strong> · {t("独立核对方法、代码和结果，可否决、退回并复审。")}</p>
    <p className="hint">{t("Planner 按任务拆分独立分支。可在方案卡调整返工上限。批准后并行推进，只返工被退回的分支，全部审阅通过后汇总。")}</p>
   </details>:null}
  </div>
  <label>{t("任务目标")}
   <textarea className="control" aria-label={t("任务目标")} placeholder={fourRole?t("请写明输入文件、分析方法和预期产物"):undefined} value={goal} maxLength={16000} rows={3} onChange={e=>{edited.current=true;setGoal(e.target.value);setSent(false)}} disabled={sending||stopping}/>
  </label>
  <label>{t("调整要求（可选）")}
   <textarea className="control" aria-label={t("调整要求（可选）")} value={adjustment} maxLength={4000} rows={2} placeholder={t("例如：合并前两步，保留独立审阅")} onChange={e=>{setAdjustment(e.target.value);setSent(false)}} disabled={sending||stopping}/>
  </label>
  <div className="orchestration-advisor-actions">
   <Button variant="primary" size="sm" disabled={locked||unavailable||!goal.trim()} onClick={()=>{void generate()}}>{plan?t("重新安排"):t("生成安排")}</Button>
  </div>
 </div>
 return <section className="orchestration-advisor" aria-label={t("自动安排")}>
  <h4>{t("自动安排")}</h4>
   {(sending||stopping||busy&&planning)&&onStop?<Button variant="ghost" size="sm" disabled={stopping} onClick={()=>{void stop()}}>{t("中止规划")}</Button>:null}
  {client&&ownerSessionId?<PlanningContractSourceForm cancelVersion={cancelVersion} client={client} ownerSessionId={ownerSessionId} disabled={sending||stopping||busy||!!unsupported} onConfirm={confirmSource}/>:null}
  {!plan?<p className="hint">{t("描述具体任务，DAWN 会根据目标、数据和依赖决定怎样拆分与分工。无需预先填写任务数量。")}</p>:null}
  {plan?<>
   <p>{tf("方案第 {0} 版",plan.version)} · {plan.status==='proposed'?t("等你看"):plan.status==='approved'?t("已批准"):plan.status==='discarded'?t("没采用"):t("已被新的一版取代")}</p>
   {clarifyWithRoles&&!fourRole?<p className="hint">{t("补充信息仍沿用四角色方案和角色模型。若要改为普通安排，请点「重新安排」。")}</p>:null}
   {awaiting?<PlanClarification key={JSON.stringify([plan.planId,plan.version,plan.markdown])} plan={plan} ownerSessionId={ownerSessionId} goal={goal.trim()||plan.title} cancelVersion={cancelVersion} busy={busy} replyVersion={replyVersion} disabled={locked||(missing&&clarifyWithRoles)} onGenerate={clarify}/>:null}
   <TaskArrangementView markdown={plan.markdown} status={plan.status} planner={plan.planner} hideQuestions={!!awaiting}/>
   <details><summary>{t("调整任务与分工")}</summary>{form}</details>
   <p className="hint">{plan.status==='proposed'?t("可在对话中的方案卡修改并采纳，或补充调整要求后重新安排。"):t("如需调整分工，请补充调整要求并重新安排；原有任务不会自动重跑。")}</p>
  </>:form}
  {missing&&(fourRole||clarifyWithRoles)?<p role="alert">{t("有角色的模型已不可用，请在「角色模型」中重新选择或恢复默认。")}</p>:null}
  <p className="hint">{t("先出方案期间只读查看；采纳后才进入原有执行与验收流程。")}</p>
  {unsupported?<p className="hint">{unsupported}</p>:null}
  {sent&&!plan?<p className="hint" role="status">{t("规划请求已发送；结果由模型提交后显示。")}</p>:null}
  {busy?<p className="hint" role="status">{t("会话当前有任务运行，请等待完成或停止后再安排。")}</p>:null}
  {error?<p role="alert">{error}</p>:null}
 </section>
}
