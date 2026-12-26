/** Host acceptance reuses analysis-route evidence and file checks. */
import {Type} from 'typebox'
import {resolve} from 'node:path'
import type {AnalysisRoute} from '../protocol/analysis-route.js'
import {TaskResultSchema,type TaskContract,type TaskReceipt} from '../protocol/task-contract.js'
export * from '../protocol/task-contract.js'
import {validateRouteEvidence,type RouteToolEvidence} from '../runtime/analysis-route-evidence.js'
import {routeDeliverableEvidence} from '../runtime/analysis-route-files.js'
import {scienceReadinessIssue} from '../protocol/science-acceptance.js'

/** Give each scientific role only the fields relevant to its frozen contract. */
function submissionGuide(contract: TaskContract) {
  const audit = contract.resultType === 'data-summary'
  const review = contract.resultType === 'review'
  const readers = contract.access === 'read-only' && contract.inputs.length > 0 && (audit || review)
  const fields = review
    ? 'data 先填必填的 verdict（pass、revise 或 blocked）和 findings 数组。只列关键依据，退回时写具体 revisionInstructions，通过时省略。'
    : audit
      ? 'data 必填 rows、columns（每列含 name，可含 type 和 unit）、issues 数组。'
      : 'data 必填 method、metrics（名称对应实测数值）、caveats 数组，样本数填 sampleCount。'
  const evidence = readers
    ? '首轮同一回复并列 read 各声明小文件和必要的对照输入。逐一成功核读后，verification 明确填写 state（reviewed 或 issues）和 note。宿主可据本轮 read 自动填引用与审阅路径，省略 execution、deliverables、reviewedPaths 和 toolCallIds。'
    : '另填 execution 和 verification，各填真实 state、note。运行完成时 execution.state=completed 并在 toolCallIds 引用本轮 execution=ran 的运行命令。verification.state=reviewed 须引用成功回读或核验调用。写入不算执行或核验。'
  return [
    '必须调用 submit_task_result 一次正式交付。先写简短必填 summary 和 blockers 数组，再写 data。只写本阶段结论，不逐行抄录文件。',
    fields, evidence,
    ...(contract.outputs.length ? ['deliverables 逐项写 {path}，只填本轮实际产物。'] : []),
    'data.kind 由宿主按冻结契约填写。显式引用优先用本轮 [task_tool_evidence] 的 shortRef 或完整 toolCallId，不能猜测或引用截断编号。文件存在或工具成功不能代替科学判断。',
    '信息齐全立即提交。仅有缺口时查 get_task_status，报错参照 fieldErrors 和 evidenceCatalog 修正参数，无需重复读取或执行。提交成功（含 blocked）后结束本轮。',
  ].join('\n')
}

export function taskPrompt(task:string,contract?:TaskContract):string {
  if(!contract)return task
  const referenceGuidance='若交付缺口不明确且工具列表提供 get_task_status，可只读查询 deliveryGuide 获取精确产物、审阅路径和科学指标字段；无须每步查询或重复执行/写入。该查询不正式提交，也不保证科学正确。证据引用分开填写：execution.state=completed 只引用实际运行成功（execution=ran）的 bash/powershell/run_code；write/edit/read 不是执行证据。verification.state=reviewed 只引用本轮成功 read/look_at_image 或可核对的代码工具，失败读取不能作为已审阅证据；写入不是审阅。标签 references 表示可用的正向声明字段，不是科学认证。正式提交请简洁填写 summary、note 和关键 findings，不要在各字段重复整份报告，以免参数输出被截断；完整细节保留在产物。review 的 data.reviewedPaths 必填且恰好等于冻结契约 inputs（顺序不限），额外读过的背景文件只在 summary/findings 说明，不加入 reviewedPaths。'
  if(contract.resultType==='data-summary')task+='\n字段语义：data.issues 和 blockers 只填阻止当前核查阶段通过的未解决问题。无阻塞时 issues=[]。已按批准方法处理的 NA、信息性发现和本阶段不承担的下游产物放 summary/columns。若明确要求先忠实复现，再独立审阅，可安全执行且不阻碍复现的算法疑点记录在 summary 中交由 Reviewer 核对。缺失必需文件、无法匹配字段或不安全的操作仍须阻塞。blocked 是正式终态，提交后冻结，不能用来表达普通说明或申请当轮重试。'
  if(contract.submission==='tool' && contract.resultType){
    const numeric = contract.acceptance?.numeric
    return [
      task, '', '任务契约（范围已冻结）：'+JSON.stringify(contract),
      ...(numeric ? ['宿主将按冻结 acceptance 规则读取真实文件复核。表格 JSON 须含 n、unit 和顶层数值指标，与 data.metrics/sampleCount 保持一致。'] : []),
      submissionGuide(contract),
    ].join('\n')
  }
  return `${task}\n\n任务契约（范围已冻结）：${JSON.stringify(contract)}\n${contract.acceptance?'宿主将按冻结 acceptance 规则读取真实文件复核；表格JSON须含 n、unit 和顶层数值指标，与 data.metrics/sampleCount 保持一致；文字自称通过不能替代宿主检查。':''}\n${contract.submission==='tool'?'必须调用 submit_task_result 提交最终结果；纯文本/JSON 不算提交。工具报错可在本轮修正参数。提交成功（含 blocked）后直接结束本轮；仅确有需要时用已提供的 get_task_status 只读查询，不能追加其他工具。':'可调用 submit_task_result 正式提交；未使用时最终答复须仅为 JSON。'}${referenceGuidance}\n格式：{summary:string,blockers:string[],deliverables:[{path:string,note?:string}],execution:{state:"not_run"|"partial"|"completed"|"failed",note:string,toolCallIds?:string[]},verification:{state:"unreviewed"|"reviewed"|"issues",note:string,toolCallIds?:string[]},data?:按 resultType 要求的数据对象}。resultType=data-summary 时 data={kind:"data-summary",rows:number,columns:[{name,type?,unit?}],issues:string[]}；model-metrics 时 data={kind:"model-metrics",method:string,metrics:{名称:number},sampleCount?:number,caveats:string[]}；review 时 data={kind:"review",verdict:"pass"|"revise"|"blocked",findings:string[],reviewedPaths:string[],revisionInstructions?:string}。执行/审阅声明须引用实际本轮工具 callId。toolCallIds 优先用标签内的 shortRef，缺省时逐字用完整 toolCallId。工具结果正文末尾的 [task_tool_evidence] 是宿主追加的本任务真实调用标签，含 toolCallId、工具状态、执行状态和路径；不是科学结论或文件内容。提交报错返回 fieldErrors、冻结契约要求和 evidenceCatalog（仅最近调用）；省略数量、截断字段均有标记。不得猜测 ID、借用其他任务 ID 或引用截断 ID；较早未列出的本任务完整 ID 仍可使用。审阅须真实读取 reviewedPaths 中的文件。文件存在、格式通过和工具执行不等于科学正确。阻塞用 blockers 交还主 agent，不得扩大权限。`
}
/** Declared inputs must be existing in-workspace files; this is readiness, not a read snapshot. */
export function taskInputReceipt(contract:TaskContract,workspace:string):TaskReceipt|undefined {
  const readiness=scienceReadinessIssue(contract.acceptance)
  if(readiness)return{version:1,state:'blocked',summary:'科研任务信息尚未就绪',reason:readiness,deliverables:[]}
  const route:AnalysisRoute={routeId:'inputs',revision:1,updatedAt:Date.now(),title:'inputs',goal:'inputs',dataContext:[],steps:[{
    id:'task',title:'inputs',purpose:'input readiness',inputs:contract.inputs,outputs:[],dependencies:[],status:'pending',blockers:[],cases:[],
    deliverables:contract.inputs.map(path=>({path})),execution:{state:'not_run',note:'preflight'},verification:{state:'unreviewed',note:'preflight'},needsReview:true,notes:[],
  }]}
  const files=routeDeliverableEvidence(route,[],workspace,false)
  const missing=files.filter(f=>f.state!=='exists')
  return missing.length?{version:1,state:'blocked',summary:'任务输入尚未就绪',reason:`声明输入不存在、越界或无法核验：${missing.map(f=>f.path).join('、')}`,deliverables:[]}:undefined
}
export function acceptTaskResult(contract:TaskContract,text:string,evidence:readonly RouteToolEvidence[],workspace:string,remote=false):TaskReceipt {
  const invalid=(reason:string):TaskReceipt=>({version:1,state:'invalid',summary:'子任务未通过契约验收',reason,deliverables:[]})
  try {
    if(remote)throw new Error('远端任务尚不支持本地契约验收，未检查本机同名路径')
    const inputProblem=taskInputReceipt(contract,workspace)
    if(inputProblem)return inputProblem
    const result=TaskResultSchema.parse(JSON.parse(text.trim()))
    const references=[...(result.execution.toolCallIds??[]),...(result.verification.toolCallIds??[])]
    if(references.some(id=>evidence.filter(tool=>tool.toolCallId===id).length!==1))throw new Error('执行/审阅引用须对应唯一的实际工具记录；不能引用缺失或重复的 ID')
    if(contract.resultType&&result.data?.kind!==contract.resultType)throw new Error('缺少契约指定的科学结果 data 类型')
    if(result.data?.kind==='data-summary'&&contract.requireReview){const ids=new Set(result.verification.toolCallIds??[]);if(contract.inputs.some(path=>!evidence.some(tool=>ids.has(tool.toolCallId)&&tool.name==='read'&&tool.status==='done'&&typeof tool.input==='object'&&tool.input!==null&&typeof (tool.input as {path?:unknown}).path==='string'&&resolve(workspace,(tool.input as {path:string}).path)===resolve(workspace,path))))throw new Error('数据核查缺少声明输入的真实 read 证据')}
    if(result.data?.kind==='review'){
      const ids=new Set(result.verification.toolCallIds??[])
      const reviewed=result.data.reviewedPaths
      if(new Set(reviewed).size!==reviewed.length||contract.inputs.some(path=>!reviewed.includes(path))||reviewed.some(path=>!contract.inputs.includes(path)))throw new Error('审阅文件须与声明输入一致且不能重复')
      if(reviewed.some(path=>!evidence.some(tool=>ids.has(tool.toolCallId)&&tool.name==='read'&&tool.status==='done'&&typeof tool.input==='object'&&tool.input!==null&&typeof (tool.input as {path?:unknown}).path==='string'&&resolve(workspace,(tool.input as {path:string}).path)===resolve(workspace,path))))throw new Error('审阅文件缺少本轮真实 read 证据')
      if(result.verification.state==='unreviewed')throw new Error('审阅结果需要实际审阅证据')
    }
    if(new Set(result.deliverables.map(d=>d.path)).size!==result.deliverables.length)throw new Error('Duplicate deliverables')
    if(result.deliverables.some(d=>!contract.outputs.includes(d.path)))throw new Error('产物未在契约 outputs 声明')
    const step={id:'task',title:'子任务',purpose:'契约验收',inputs:contract.inputs,outputs:contract.outputs,dependencies:[],status:'pending' as const,blockers:result.blockers,cases:[],deliverables:result.deliverables,execution:result.execution,verification:result.verification,needsReview:true,notes:[]}
    const route:AnalysisRoute={routeId:'task',revision:1,updatedAt:Date.now(),title:'task',goal:'task',dataContext:[],steps:[step]}
    const scoped=evidence.map(e=>({...e,stepId:'task'}))
    validateRouteEvidence(route,undefined,scoped,'')
    const physical=routeDeliverableEvidence(route,[],workspace,false)
    const deliverables=routeDeliverableEvidence(route,scoped,workspace,false)
    if(result.blockers.length||result.execution.state==='failed'||result.verification.state==='issues'||result.data?.kind==='review'&&result.data.verdict!=='pass'||result.data?.kind==='data-summary'&&result.data.issues.length>0||contract.requireExecution&&result.execution.state!=='completed'||contract.requireReview&&result.verification.state!=='reviewed')return{version:1,state:'blocked',summary:result.summary,reason:'存在阻塞、执行/审阅问题或缺少契约要求的证据，未放行下游',result,deliverables}
    if(contract.outputs.some(p=>!result.deliverables.some(d=>d.path===p)))throw new Error('缺少声明的产物回执')
    if(physical.some(d=>d.state==='missing'||d.state==='unknown'))throw new Error('声明产物不存在、不是文件或无法安全核验')
    return{version:1,state:'accepted',summary:result.summary,result,deliverables}
  }catch(error){return invalid(error instanceof Error?error.message:String(error))}
}

export const TaskContractParameters=Type.Object({submission:Type.Optional(Type.Literal('tool')),resultType:Type.Optional(Type.Union([Type.Literal('data-summary'),Type.Literal('model-metrics'),Type.Literal('review')])),requireExecution:Type.Optional(Type.Boolean()),requireReview:Type.Optional(Type.Boolean()),version:Type.Optional(Type.Literal(1)),inputs:Type.Optional(Type.Array(Type.String())),outputs:Type.Optional(Type.Array(Type.String())),access:Type.Optional(Type.Union([Type.Literal("read-only"),Type.Literal("workspace-write"),Type.Literal("workspace-exec")]))})
