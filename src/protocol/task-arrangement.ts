/** Model-proposed task structure encoded in the existing plan Markdown, never execution state. */
import {z} from 'zod'
import {WorkspaceRelativePathSchema} from './analysis-route.js'
import {TaskContractSchema} from './task-contract.js'
import {scientificStages} from './review-cycle.js'
export const autoArrangementRequestPrefix='请为以下具体任务自动安排。'
export type ArrangementMode = 'four-role'
const fourRoleHeader = autoArrangementRequestPrefix + '已选择四角色科研协作。'
const previousFourRoleInstructions = '主会话 Orchestrator 负责协调，由独立 Planner 提案。按 mode="science"、dispatch="team-v1"、independentReview=true 提交三项任务。先只读核查 data-summary，再由 Worker 做分析 model-metrics，最后由 Reviewer 独立只读审阅 review。分析依赖核查，审阅依赖分析，审阅输入正好是全部分析产物。使用已确认的契约目录时分别引用 check、analyze、review。信息不全可先提交 questions，不能省略核查或审阅来代替澄清。'
const fourRoleInstructions = '主会话 Orchestrator 负责协调，由独立 Planner 按目标决定分工。使用 mode="science"、dispatch="team-v1"、independentReview=true。一个目标用一组任务；两个可分别完成和验收的独立目标用两组，共 3 或 6 项任务。在理由中解释分组依据。每组先只读核查 data-summary，再由 Worker 做分析 model-metrics，最后由 Reviewer 独立只读审阅 review。分析只依赖本组核查，审阅只依赖本组分析，审阅输入正好是本组全部分析产物。可共享只读源文件，各组任务 ID 和产物必须独立。已确认单组契约目录时只用一组，分别引用 check、analyze、review。信息不全可先提交 questions，不能省略核查或审阅来代替澄清。'
/** Read only the host-generated header. Task descriptions and adjustments can quote any mode. */
export function isFourRoleRequest(text:string):boolean {
 return [fourRoleInstructions,previousFourRoleInstructions].some(instructions=>text.startsWith(fourRoleHeader+'\n\n'+instructions+'\n\n'))
}
export const planningClarificationGuidance='已确认的方法、单位、缺失值规则、输入和交付要求直接采用，不重复请求确认。questions只询问会改变当前方案的真实缺失信息或冲突，并点明缺少哪项及其影响；假设性文件缺失、未来失败或已约定的异常处理不追加确认，交给原输入预检和blockers。不得猜测缺失单位、替用户修改科学方法或把已有确认当执行批准。'
/** Shared planning request for the UI and isolated scenario evaluation. No execution authority. */
export function autoArrangementPrompt(task:string,adjustment='',mode?:ArrangementMode):string {
 return[mode==='four-role'?fourRoleHeader:autoArrangementRequestPrefix+'先只读理解目标、数据和已有会话约束，再用 propose_plan 的 arrangement 提交任务划分、分工、输入输出、依赖、验收与理由。',
  mode==='four-role'?fourRoleInstructions:'任务数量是方案结果，由实际任务决定；简单单结果任务优先一个任务块，不能固定拆成三块，也不要让用户预填数字。只有依赖、独立输入、权限边界或明确审阅要求才增加分工；请在理由里解释额外分工的实际作用。并行仅用于独立任务且不能共写；用户要求独立审阅时必须保留不同执行角色的审阅任务。缺信息放入 questions，不编造数据或启动执行。',
  '科研独立审阅优先安排三个阶段：只读核查 data-summary → 分析 model-metrics → 独立只读 review。核查与分析输入一致，核查与审阅 requireReview=true。分析与审阅选择不同专业定义，审阅覆盖全部产物。在这一结构中用 maxRevisions 明示同一方法内允许修正并复审的次数（0–2，默认 1）。改变研究方法需重新提案。',
  planningClarificationGuidance,'任务目标：\n'+task.trim(),adjustment.trim()?'调整要求：\n'+adjustment.trim():'',
  '原有冻结契约、证据、产物版本、预算、产物锁和恢复要求继续适用。请交可调整的方案，等待用户采纳；这次只规划，不写科研产物、不派子 Agent。'].filter(Boolean).join('\n\n')
}

/** Only unwrap exact, host-generated envelopes for display. Preserve edits, the goal and all adjustments. */
export function arrangementRequestContent(text:string):string | undefined {
 if(!text.startsWith(autoArrangementRequestPrefix))return
 if(text.startsWith(fourRoleHeader+'\n\n'+previousFourRoleInstructions+'\n\n'))
  text=text.replace(previousFourRoleInstructions,fourRoleInstructions)
 const mode=isFourRoleRequest(text)?'four-role':undefined
 const marker='__dawn_task__'
 const [prefix,suffix]=autoArrangementPrompt(marker,'',mode).split(marker)
 if(!prefix||!suffix||!text.startsWith(prefix)||!text.endsWith(suffix))return
 const goal=text.slice(prefix.length,-suffix.length)
 if(goal&&autoArrangementPrompt(goal,'',mode)===text)return goal
 return
}

const line=z.string().trim().min(1).max(2000).refine(s=>!/[\r\n\u0000]/.test(s),'字段必须是单行文本')
const id=z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
const path=WorkspaceRelativePathSchema.pipe(line).refine(s=>s.length<=512)
const executionHint='仅含 agent（名册 name）和嵌套对象 contract。access、submission、resultType、inputs、outputs、requireExecution、requireReview 均放入 contract。'
const task=z.object({
 id,title:line,goal:line,role:line,inputs:z.array(path).max(24),outputs:z.array(path).max(24),
 dependencies:z.array(id).max(12),acceptance:line.describe('本任务单行验收标准。只读核查和审阅不检查运行环境或执行代码。'),
 review:z.boolean().describe('仅独立审阅任务为 true。'),
 execution:z.object({agent:line,contract:TaskContractSchema}).strict().describe(executionHint).optional(),
}).strict()
export const TaskArrangementSchema=z.object({maxRevisions:z.number().int().min(0).max(2).optional(),dispatch:z.literal('team-v1').optional(),mode:z.enum(['single','parallel','chain','science']),rationale:line,independentReview:z.boolean(),tasks:z.array(task).min(1).max(12),
 questions:z.array(line).max(12).describe('必填字符串数组。无待确认项写 []，有问题写 ["问题正文"]，不能写成字符串、对象或 null。'),
}).strict().superRefine((p,ctx)=>{
 const fail=(message:string)=>ctx.addIssue({code:'custom',message})
 if(p.maxRevisions!==undefined&&(!p.dispatch||p.mode!=='science'))fail('自动修正仅适用于可执行的科研流程')
 if(p.dispatch&&p.tasks.some(t=>!t.execution))fail('可执行安排必须为每个任务声明执行者与契约')
 if(!p.dispatch&&p.tasks.some(t=>t.execution))fail('执行信息需要显式的可执行安排版本')
 if((p.mode==='science'||p.tasks.some(t=>t.review))&&!p.independentReview)fail('独立审阅标记与任务安排不一致')
 const ids=new Set(p.tasks.map(t=>t.id));if(ids.size!==p.tasks.length)fail('任务 ID 重复')
 for(const t of p.tasks){
  if(new Set(t.dependencies).size!==t.dependencies.length)fail('任务依赖重复')
  if(t.dependencies.some(d=>!ids.has(d)))fail('任务依赖不存在')
 }
 const seen=new Set<string>();for(let i=0;i<p.tasks.length;i++)for(const t of p.tasks)if(t.dependencies.every(d=>seen.has(d)))seen.add(t.id)
 if(seen.size!==ids.size)fail('任务依赖存在环或缺失节点')
 if(p.mode==='single'&&p.tasks.length!==1)fail('单任务方式只能包含一个任务块')
 if(p.mode==='parallel'){
  if(p.tasks.some(t=>t.dependencies.length))fail('并行任务不能包含前后依赖')
  const outputs=p.tasks.flatMap(t=>t.outputs);if(new Set(outputs).size!==outputs.length)fail('并行任务不能共用写入目标')
 }
 if(p.independentReview||p.mode==='science'){
  const workers=p.tasks.filter(t=>!t.review),reviews=p.tasks.filter(t=>t.review)
  if(!workers.length||!reviews.length)fail('独立审阅需要执行任务和单独的审阅任务')
  if(reviews.some(t=>workers.some(w=>w.role===t.role)))fail('审阅分工不能与执行角色相同')
  if(reviews.some(t=>!t.dependencies.length))fail('独立审阅必须依赖待审结果')
 }
})
/** Input-only host references are expanded before the ordinary arrangement is persisted. */
export const TaskArrangementInputSchema=z.object({...TaskArrangementSchema.shape,tasks:z.array(task.extend({
 execution:z.object({agent:line,contract:TaskContractSchema.optional(),contractRef:z.string().max(160).optional()}).strict()
  .refine(e=>!!e.contract!==!!e.contractRef,'执行契约和引用必须且只能提供一个')
  .describe(executionHint+'有精确目录引用时可用 contractRef 代替整个 contract，二者不可同时提交。').optional(),
})).min(1).max(12)}).strict()
export type TaskArrangementInput=z.infer<typeof TaskArrangementInputSchema>
export type TaskArrangement=z.infer<typeof TaskArrangementSchema>
export const arrangementHeading='## 任务安排（自动安排）'
const modes={single:'单任务',parallel:'并行委派',chain:'串行交接',science:'科研流水线'} as const
/** Canonical readable fields are persisted with the original plan and its approval fingerprint. */
export function serializeTaskArrangement(input:TaskArrangement):string{
 const p=TaskArrangementSchema.parse(input)
 return[arrangementHeading,`执行方式：${modes[p.mode]}`,`安排理由：${p.rationale}`,`保留独立审阅：${p.independentReview||p.mode==='science'?'是':'否'}`,...(p.dispatch?[`执行绑定：${p.dispatch}`]:[]),
 ...(p.maxRevisions!==undefined?[`自动修正上限：${p.maxRevisions}`]:[]),
 ...p.questions.map(q=>`待确认：${q}`),
 ...p.tasks.flatMap(t=>['',`### ${t.id} · ${t.title}`,`- 目标：${t.goal}`,`- 分工：${t.role}`,...t.inputs.map(x=>`- 输入：${x}`),...t.outputs.map(x=>`- 输出：${x}`),...t.dependencies.map(x=>`- 依赖：${x}`),`- 验收：${t.acceptance}`,`- 独立审阅：${t.review?'是':'否'}`,...(t.execution?[`- 执行者：${t.execution.agent}`,`- 执行契约：${JSON.stringify(t.execution.contract)}`]:[])])].join('\n')
}
export type ArrangementRead={state:'absent'}|{state:'invalid';reason:string}|{state:'valid';arrangement:TaskArrangement;start:number;end:number}
/** Parsing displays/validates an existing proposal; it does not decide task semantics. */
export function parseTaskArrangement(markdown:string):ArrangementRead{
 const lines=markdown.split(/\r?\n/),structural=new Set<number>()
 let fence:{char:string;width:number}|undefined
 for(let i=0;i<lines.length;i++){
  const l=lines[i]!
  if(fence){if(new RegExp('^ {0,3}'+fence.char+'{'+fence.width+',}\\s*$').test(l))fence=undefined;continue}
  const opening=/^ {0,3}(`{3,})([^`]*$)|^ {0,3}(~{3,})(.*)$/.exec(l)
  if(opening){const marker=opening[1]??opening[3]!;fence={char:marker[0]!,width:marker.length};continue}
  if(/^(?: {4}|\t)/.test(l))continue
  structural.add(i)
 }
 const starts=lines.flatMap((l,i)=>structural.has(i)&&l.trim()===arrangementHeading?[i]:[])
 if(!starts.length)return{state:'absent'}
 if(starts.length!==1)return{state:'invalid',reason:'任务安排节重复'}
 const start=starts[0]!,next=lines.findIndex((l,i)=>i>start&&structural.has(i)&&/^ {0,3}##\s/.test(l)),end=next<0?lines.length:next
 try{
  const fields:Record<string,unknown>={tasks:[],questions:[]},tasks=fields.tasks as Record<string,unknown>[],questions=fields.questions as string[]
  let current:Record<string,unknown>|undefined
  const put=(target:Record<string,unknown>,key:string,value:unknown)=>{if(key in target)throw new Error('字段重复：'+key);target[key]=value}
  const bool=(s:string)=>{if(s!=='是'&&s!=='否')throw new Error('是否字段必须为是或否');return s==='是'}
  for(const raw of lines.slice(start+1,end)){
   const l=raw.trim();if(!l)continue
   const heading=/^### ([A-Za-z][A-Za-z0-9_-]{0,63}) · (.+)$/.exec(l)
   if(heading){current={id:heading[1],title:heading[2],inputs:[],outputs:[],dependencies:[]};tasks.push(current);continue}
   if(!current){
    if(l.startsWith('执行方式：')){const value=l.slice(5),mode=Object.entries(modes).find(([,name])=>name===value)?.[0];if(!mode)throw new Error('执行方式无效');put(fields,'mode',mode)}
    else if(l.startsWith('安排理由：'))put(fields,'rationale',l.slice(5))
    else if(l.startsWith('保留独立审阅：'))put(fields,'independentReview',bool(l.slice(7)))
    else if(l.startsWith('执行绑定：'))put(fields,'dispatch',l.slice(5))
    else if(/^自动修正上限：[012]$/.test(l))put(fields,'maxRevisions',Number(l.at(-1)))
    else if(l.startsWith('待确认：'))questions.push(l.slice(4))
    else throw new Error('无法识别安排字段')
   }else{
    if(l.startsWith('- 执行者：')){put(current,'agent',l.slice(6));continue}
    if(l.startsWith('- 执行契约：')){put(current,'contract',JSON.parse(l.slice(7)));continue}
    const m=/^- (目标|分工|输入|输出|依赖|验收|独立审阅)：(.*)$/.exec(l);if(!m)throw new Error('无法识别任务字段')
    const keys:Record<string,string>={'目标':'goal','分工':'role','输入':'inputs','输出':'outputs','依赖':'dependencies','验收':'acceptance','独立审阅':'review'},key=keys[m[1]!]!,value=m[2]!
    if(['inputs','outputs','dependencies'].includes(key))(current[key] as string[]).push(value)
    else put(current,key,key==='review'?bool(value):value)
   }
  }
  for(const task of tasks)if('agent' in task||'contract' in task){task.execution={agent:task.agent,contract:task.contract};delete task.agent;delete task.contract}
  const parsed=TaskArrangementSchema.safeParse(fields)
  if(!parsed.success)return{state:'invalid',reason:parsed.error.issues.map(i=>i.message).join('；')}
  return{state:'valid',arrangement:parsed.data,start,end}
 }catch(error){return{state:'invalid',reason:error instanceof Error?error.message:String(error)}}
}
/** The user's explicit mode belongs to the Planner receipt, never model-writable Markdown. */
export function assertFourRoleArrangement(markdown:string,allowQuestions=false):void{
 const parsed=parseTaskArrangement(markdown)
 if(parsed.state==='valid'){
  if(parsed.arrangement.questions.length){
   if(allowQuestions)return
   throw Error('请先补齐待确认项，再生成四角色科研方案')
  }
  if(scientificStages(parsed.arrangement)&&parsed.arrangement.maxRevisions!==undefined)return
 }
 throw Error('四角色科研协作需要一组或两组完整三阶段方案：只读核查 data-summary → 分析 model-metrics → 独立只读审阅 review。各组独立依赖、独立产物，明确每组共用的 maxRevisions（0–2）。请修正后重新提交。')
}
export function validateArrangementEdit(original:string,edited:string):void{
 const before=parseTaskArrangement(original),after=parseTaskArrangement(edited)
 if(before.state==='valid'&&after.state!=='valid')throw new Error('请保留有效的任务安排；可修改任务内容、分工和依赖后再采纳')
 if(after.state==='invalid')throw new Error('任务安排无效：'+after.reason)
 if(before.state==='valid'&&before.arrangement.dispatch&&after.state==='valid'&&!after.arrangement.dispatch)throw new Error('不能通过编辑删除已声明的执行绑定')
 if(before.state==='valid'&&before.arrangement.independentReview&&after.state==='valid'&&!after.arrangement.independentReview)throw new Error('不能通过修改方案取消原有独立审阅要求')
 if(after.state==='valid'&&after.arrangement.questions.length)throw new Error('请先补齐待确认项，再更新并采纳任务安排')
}
export function withoutTaskArrangement(markdown:string,read:ArrangementRead):string{
 if(read.state!=='valid')return markdown
 const lines=markdown.split(/\r?\n/);return[...lines.slice(0,read.start),...lines.slice(read.end)].join('\n')
}
