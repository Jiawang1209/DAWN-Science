import type {方案} from '../protocol/plan.js'
import {scientificStages} from '../protocol/review-cycle.js'
import {parseTaskArrangement} from '../protocol/task-arrangement.js'
import {t,tf} from './i18n/index.js'
export function arrangementModeLabel(mode:string){switch(mode){case'single':return t("单任务");case'parallel':return t("并行委派");case'chain':return t("串行交接");default:return t("科研流水线")}}
type ArrangementProps = {
 markdown: string
 status?: 方案['status']
 planner?: 方案['planner']
 hideQuestions?: boolean
 onLimitChange?: ((limit:number)=>void) | undefined
}
export function TaskArrangementView({markdown,status='proposed',planner,hideQuestions=false,onLimitChange}:ArrangementProps){
 const read=parseTaskArrangement(markdown)
 if(read.state==='absent')return null
 if(read.state==='invalid')return <p role="alert">{t("任务安排需要修正")}：<span data-authored="1">{read.reason}</span></p>
 const plan=read.arrangement
 const branches=plan.maxRevisions===undefined?undefined:scientificStages(plan)
 const note=status==='approved'
  ?plan.dispatch?t("方案已批准，任务与执行范围已冻结；实际执行与验收以协作记录为准。"):t("方案已批准；实际执行与验收以协作记录为准。")
  :status==='superseded'?t("这版方案已被替代；不会据此启动新的执行。")
  :status==='discarded'?t("这版方案未采用；不会据此启动执行。")
  :plan.questions.length?t("等待补充信息；当前方案不能执行。"):plan.dispatch?t("采纳后按这些任务、执行者和契约启动；当前仍为待执行方案。"):t("这是方案中的任务划分，不代表已启动这些 Agent。")
 return <section className="task-arrangement-result" data-plan-status={status} aria-label={t("任务安排结果")}>
  <header><strong><output aria-label={t("任务块数")}>{tf("{0} 个任务块",plan.tasks.length)}</output></strong><span>{arrangementModeLabel(plan.mode)}</span></header>
  {planner?.mode === 'four-role' && planner.roleModels && <div className="arrangement-role-models">
    <strong>{t("角色模型")}</strong>
    {(['orchestrator','planner','worker','reviewer'] as const).map(role=>{
      const choice = planner.roleModels?.[role]
      if(!choice)return null
      return <p key={role} data-authored="1">{role[0]!.toUpperCase() + role.slice(1)} · {choice.model} · {choice.provider}</p>
    })}
  </div>}
  {planner?<details className="arrangement-planner">
   <summary>{tf("Planner · 只读规划 · {0} 次只读调用",planner.reads.length)}</summary>
   <p data-authored="1">{planner.provider} / {planner.model} · <code>{planner.id}</code></p>
   <p className="hint">{tf("提交于 {0}",new Date(planner.submittedAt).toLocaleString())}</p>
   {planner.priorPlanId?<p>{t("上一版方案")} <code data-authored="1">{planner.priorPlanId}</code></p>:null}
   {planner.reads.length?<ul>{planner.reads.map((read,i)=><li key={i} data-authored="1">{read.tool} · <code>{read.toolCallId}</code></li>)}</ul>:null}
  </details>:null}
  <p data-authored="1">{plan.rationale}</p>
  {branches&&branches.length>1?<div className="research-proposal">
    <strong>{tf("{0} 条独立分支 · 全部审阅通过后汇总",branches.length)}</strong>
    {branches.map(({check,analyze,review},i)=><p key={check.id} data-authored="1">
      <b>{tf("分支 {0}",i+1)}</b> {check.title} → {analyze.title} → {review.title}
    </p>)}
    <small>{tf("每条分支最多返工 {0} 次。初次执行需要 {1} 个任务名额，每轮返工和复审另用 2 个。",plan.maxRevisions!,branches.length*3)}</small>
  </div>:null}
  <p className="hint task-arrangement-state">{note}</p>
  {plan.dispatch&&plan.independentReview&&status!=='discarded'&&status!=='superseded'?<div className="arrangement-review-policy">
   {status==='proposed'&&plan.maxRevisions!==undefined&&onLimitChange?
    <label>{t("自动返工上限")}
     <select className="control" value={plan.maxRevisions} onChange={event=>onLimitChange(Number(event.currentTarget.value))}>
      <option value="0">{t("不自动返工")}</option>
      {[1,2].map(limit=><option key={limit} value={limit}>{tf("最多 {0} 次",limit)}</option>)}
     </select>
    </label>:
    <strong>{plan.maxRevisions?tf("允许自动返工 {0} 次",plan.maxRevisions):t("不自动返工")}</strong>}
   {plan.maxRevisions!==undefined?<p className="hint">{plan.maxRevisions?t("Orchestrator · 主会话按批准范围安排返工，修正后由 Reviewer 独立复审。"):t("Orchestrator · 如需返工，主会话会停下等待你处理。")}</p>:null}
  </div>:null}
  <ol>{plan.tasks.map(task=><li key={task.id} data-arrangement-task={task.id}>
   <header><strong data-authored="1">{task.title}</strong>{task.execution?<span className="hint">{task.review?t("Reviewer · 独立审阅"):t("Worker · 执行")}</span>:task.review?<span>{t("独立审阅")}</span>:null}</header>
   <p data-authored="1">{task.goal}</p><p><small>{t("分工")}：</small><span data-authored="1">{task.role}</span></p>
   {task.execution?<p><small>{t("执行者")}：</small><span data-authored="1">{task.execution.agent}</span><span className="hint"> · {task.execution.contract.access==='read-only'?t("只读"):task.execution.contract.access==='workspace-write'?t("限定产物写入"):t("允许执行，受现有权限控制")}</span></p>:null}
   <small data-authored="1">{t("依赖")}：{task.dependencies.map(id=>plan.tasks.find(t=>t.id===id)?.title??id).join(' · ')||t("没有前置")}</small>
   <details><summary>{t("文件与验收条件")}</summary><dl>
    <dt>{task.review&&task.execution?t("必审文件"):t("输入")}</dt><dd data-authored="1">{task.inputs.join(' · ')||t("未声明文件")}</dd>
    <dt>{t("输出")}</dt><dd data-authored="1">{task.outputs.join(' · ')||t("未声明文件")}</dd>
    <dt>{t("验收")}</dt><dd data-authored="1">{task.acceptance}</dd>
   </dl></details>
  </li>)}</ol>
  {plan.questions.length&&!hideQuestions?<><h4>{t("待确认事项")}</h4><ul>{plan.questions.map((q,i)=><li key={i} data-authored="1">{q}</li>)}</ul></>:null}
 </section>
}
