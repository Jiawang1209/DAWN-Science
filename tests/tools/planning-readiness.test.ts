import {expect,it,vi} from 'vitest'
import {createProposePlanTool} from '../../src/tools/propose-plan.js'
import {createGetPlanContractsTool} from '../../src/tools/get-plan-contracts.js'
import {autoArrangementPrompt,type TaskArrangement} from '../../src/protocol/task-arrangement.js'
import {TaskContractSchema} from '../../src/protocol/task-contract.js'
import {stageContract} from '../../src/protocol/science-pipeline.js'
import {buildPlanningContractContext} from '../../src/runtime/planning-contract-context.js'
import {ConfirmedPlanningSourceSchema} from '../../src/protocol/planning-contract-source.js'
const plan='## 问题与假设\nmean\n## 数据与切分\nx\n## 统计检验与模型\nmean\n## 图\nnone\n## 产物\n`out.csv`'
function arrangement():TaskArrangement{
 const task=(id:string,inputs:string[],outputs:string[],dependencies:string[])=>({id,title:id,goal:id,role:id,inputs,outputs,dependencies,acceptance:'host checks',review:false,execution:{agent:'worker',contract:TaskContractSchema.parse({submission:'tool',inputs,outputs,access:outputs.length?'workspace-write':'read-only'})}})
 return{dispatch:'team-v1',mode:'chain',rationale:'produce then consume',independentReview:false,questions:[],tasks:[task('make',['in.csv'],['out.csv'],[]),task('use',['out.csv'],[],['make'])]}
}
it.each(['dependency','contract','nested'] as const)('rejects %s before saving a proposal, then accepts its corrected version',async kind=>{
 const store=vi.fn((_id:string,_p:{title:string;plan:string})=>({version:1})),tool=createProposePlanTool({交:store}),a=arrangement()
 if(kind==='dependency')a.tasks[1]!.dependencies=[]
 if(kind==='contract')a.tasks[1]!.inputs=['in.csv']
 if(kind==='nested'){a.tasks[1]!.outputs=['out.csv/inside'];a.tasks[1]!.execution!.contract=TaskContractSchema.parse({submission:'tool',inputs:['in.csv'],outputs:['out.csv/inside'],access:'workspace-write'});a.tasks[1]!.inputs=['in.csv']}
 const bad=await tool.execute('bad',{title:'test',plan,arrangement:a})
 expect(bad.isError).toBe(true);expect(bad.terminate).toBeUndefined();expect(store).not.toHaveBeenCalled()
 const good=await tool.execute('good',{title:'test',plan,arrangement:arrangement()})
 expect(good.terminate).toBe(true);expect(store).toHaveBeenCalledTimes(1)
})
it('keeps genuine questions pending rather than removing them or authorizing an incomplete proposal',async()=>{
 const store=vi.fn((_id:string,_p:{title:string;plan:string})=>({version:1})),a=arrangement();a.questions=['输入数据与批准方法存在真实冲突，如何处理？'];a.tasks[1]!.dependencies=[]
 const r=await createProposePlanTool({交:store}).execute('q',{title:'question',plan,arrangement:a})
 expect(r.terminate).toBe(true);expect(store.mock.calls[0]![1].plan).toContain(a.questions[0])
})
it('grounds clarification in current missing information and confirmed facts across both entry points',()=>{
 for(const text of [autoArrangementPrompt('mean'),createProposePlanTool({交:()=>({version:1})}).promptGuidelines.join('\n')]){
  expect(text).toContain('已确认');expect(text).toContain('假设性');expect(text).toContain('冲突')
 }
})
it('reports confirmed requirements explicitly without making them execution approval',async()=>{
 const c=buildPlanningContractContext(ConfirmedPlanningSourceSchema.parse({version:1,ownerSessionId:'owner',revision:1,confirmedAt:1,template:{id:'tabular-ecology',version:1,language:'python',method:'mean',units:'mg/g',missingValues:'drop NA'},inputs:['in.csv'],outputRoot:'results',requireExecution:true,independentReview:true}))
 const r=await createGetPlanContractsTool({isPlanning:()=>true,context:()=>c}).execute('query',{})
 const facts=JSON.parse(r.content[0]!.text)
 expect(facts.confirmedFacts).toMatchObject({method:'mean',units:'mg/g',missingValues:'drop NA',inputs:['in.csv'],outputRoot:'results'})
 expect(facts.missingFacts).toEqual([]);expect(facts.instruction).toContain('不是任务数或执行批准')
})

function scientificPlan():TaskArrangement {
 const stages=['check','analyze','review'] as const
 return {mode:'science',dispatch:'team-v1',independentReview:true,rationale:'Independent review',questions:[],
  tasks:stages.map((stage,i)=>{
   const contract=stageContract({inputs:['data.csv'],outputs:['mean.R','mean.csv'],requireExecution:true},stage)
   return {id:stage,title:stage,role:stage,goal:stage==='analyze'?'运行 /usr/local/bin/Rscript --vanilla mean.R':'只读核查',
    acceptance:'Inspect the assigned inputs',review:stage==='review',dependencies:i?[stages[i-1]!]:[],
    inputs:contract.inputs,outputs:contract.outputs,execution:{agent:stage,contract}}
  })}
}

it('recovers an unambiguous misplaced last-task suffix without inventing tasks or replacing conflicts',async()=>{
 const store=vi.fn((_id:string,_p:{title:string;plan:string})=>({version:1}))
 const tool=createProposePlanTool({交:store,planningContext:()=>undefined})
 const {tasks,questions,...fields}=scientificPlan()
 const {id,title,goal,role,...suffix}=tasks[2]!
 const partial={id,title,goal,role}
 const raw={title:'test',plan,arrangement:{...fields,tasks:[...tasks.slice(0,2),partial]},...suffix}
 const prepared=tool.prepareArguments(raw)
 expect(prepared).toEqual({title:'test',plan,arrangement:scientificPlan()})
 expect(raw.arrangement.tasks[2]).not.toHaveProperty('execution')
 expect((await tool.execute('p',prepared as {arrangement:unknown})).terminate).toBe(true)
 expect(store.mock.calls[0]![1].plan).toContain('自动修正上限：1')
 for(const bad of [
  {...raw,arrangement:{...raw.arrangement,tasks:[...tasks.slice(0,2),{...partial,dependencies:[]}]}},
  {...raw,arrangement:{...raw.arrangement,tasks:[tasks[0],partial]}},
  {...raw,inputs:['wrong.csv']},
  {...raw,dependencies:[]},
 ]){
  expect(tool.prepareArguments(bad)).toEqual(bad)
 }
})

it('preserves clarifications, explicit path conflicts and incomplete proposals before Pi validates them',async()=>{
 const store=vi.fn(()=>({version:1}))
 const tool=createProposePlanTool({交:store,planningContext:()=>undefined})
 const {questions,tasks,...fields}=scientificPlan()
 const raw={title:'test',plan,arrangement:{...fields,tasks}}
 const pending=['缺失值的口径需要确认']
 expect(tool.prepareArguments({...raw,questions:pending})).toEqual({...raw,arrangement:{...raw.arrangement,questions:pending}})
 for(const questions of [pending,null,'[]',{}]){
  const explicit={...raw,arrangement:{...raw.arrangement,questions}}
  expect(tool.prepareArguments(explicit)).toEqual(explicit)
 }
 const conflict=scientificPlan()
 conflict.tasks[1]!.inputs=['not-declared.csv']
 const prepared=tool.prepareArguments({...raw,arrangement:conflict})
 expect((await tool.execute('p',prepared as {arrangement:unknown})).isError).toBe(true)
 const {dependencies,...incomplete}=tasks[1]!
 const bad={...raw,arrangement:{...fields,tasks:[tasks[0],incomplete,tasks[2]]}}
 expect(tool.prepareArguments(bad)).toEqual(bad)
 expect(store).not.toHaveBeenCalled()
})

it('cannot omit questions when confirmed sources explicitly lack units',async()=>{
 const context=buildPlanningContractContext(ConfirmedPlanningSourceSchema.parse({
  version:1,ownerSessionId:'owner',revision:1,confirmedAt:1,
  template:{id:'tabular-ecology',version:1,language:'python',method:'mean',units:'',unitStatus:'missing',missingValues:'block'},
  inputs:['data.csv'],outputRoot:'results',requireExecution:true,independentReview:true,
 }))
 const store=vi.fn(()=>({version:1}))
 const tool=createProposePlanTool({交:store,planningContext:()=>context})
 const {questions,tasks,...fields}=scientificPlan()
 for(const [i,stage] of (['check','analyze','review'] as const).entries()){
  const contract=context.contracts[stage]
  Object.assign(tasks[i]!,{inputs:contract.inputs,outputs:contract.outputs,execution:{agent:stage,contract}})
 }
 const raw={title:'study',plan,catalogFingerprint:context.fingerprint,arrangement:{...fields,tasks}}
 expect(tool.prepareArguments(raw)).toEqual(raw)
 expect((await tool.execute('missing',raw)).isError).toBe(true)
 expect((await tool.execute('empty',{...raw,arrangement:{...raw.arrangement,questions:[]}})).isError).toBe(true)
 expect(store).not.toHaveBeenCalled()
 expect((await tool.execute('ask',{...raw,arrangement:{...raw.arrangement,questions:['确认单位']}})).terminate).toBe(true)
})

it('pinpoints a flat execution contract or malformed questions without coercing either into an approved proposal',async()=>{
 const store=vi.fn(()=>({version:1}))
 const tool=createProposePlanTool({交:store,planningContext:()=>undefined})
 const valid=scientificPlan()
 const flat=structuredClone(valid)
 const {agent,contract}=flat.tasks[0]!.execution!
 Object.assign(flat.tasks[0]!,{execution:{agent,...contract}})
 const bad=await tool.execute('bad',{title:'test',plan,arrangement:{...flat,questions:'[]'}})
 expect(bad.isError).toBe(true)
 expect(bad.content[0]?.text).toContain('arrangement.tasks.0.execution')
 expect(bad.content[0]?.text).toContain('嵌套 contract')
 expect(bad.content[0]?.text).toContain('arrangement.questions')
 expect(bad.terminate).toBeUndefined()
 for(const questions of [null,{},[false]]){
  const result=await tool.execute('bad-questions',{title:'test',plan,arrangement:{...valid,questions}})
  expect(result.isError).toBe(true)
 }
 expect(store).not.toHaveBeenCalled()
 expect((await tool.execute('corrected',{title:'test',plan,arrangement:valid})).terminate).toBe(true)
 expect(store).toHaveBeenCalledOnce()
})

it('catches a missing read or execution tool before approval while preserving a valid roster and real questions',async()=>{
 const store=vi.fn(()=>({version:1}))
 const roster=[{name:'check',tools:['read']},{name:'analyze',tools:['write','bash']},{name:'review',tools:['read']}]
 const tool=createProposePlanTool({交:store,executionAgents:()=>roster.map(a=>({...a,description:a.name}))})
 const proposal=scientificPlan()
 const submit=()=>tool.execute('p',{title:'test',plan,arrangement:proposal})
 for(const [i,tools,reason] of [[0,['bash'],'read'],[1,['read','write'],'bash'],[2,[],'read']] as const){
  const original=roster[i]!.tools
  roster[i]!.tools=[...tools]
  const response=await submit()
  expect(response.isError).toBe(true)
  expect(response.content[0]?.text).toContain(reason)
  roster[i]!.tools=original
 }
 const execution=proposal.tasks[1]!.execution!
 execution.agent='not-in-roster'
 expect((await submit()).isError).toBe(true)
 expect(store).not.toHaveBeenCalled()
 proposal.questions=['需确认输入文件']
 expect((await submit()).terminate).toBe(true)
 execution.agent='analyze'
 proposal.questions=[]
 expect((await submit()).terminate).toBe(true)
 expect(store).toHaveBeenCalledTimes(2)
})
