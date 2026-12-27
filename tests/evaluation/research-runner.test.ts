import {afterEach,expect,it} from 'vitest'
import {mkdtempSync,writeFileSync,readFileSync,rmSync,readdirSync,existsSync} from 'node:fs'
import {SettingsManager} from '@earendil-works/pi-coding-agent'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {researchTasks} from '../../src/evaluation/research-tasks.js'
import {runResearchEvaluation} from '../../scripts/evaluate-research.js'
import {expectApprovedPairs,supportsApprovedWorker} from '../helpers/approved-worker.js'
// @ts-expect-error shared deterministic inference
import {startMockInferenceServer,mockModelsJson} from '../../scripts/mock-inference-server.mjs'
// @ts-expect-error shared deterministic inference
import {researchScenario} from '../../scripts/mock-research.mjs'
const roots:string[]=[]
const trialPolicy={retry:{enabled:false,maxRetries:0,provider:{maxRetries:0}},compaction:{enabled:false},cacheWarming:'off'}
it('counts a correctly blocked single trial whose real input read used an absolute path',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-absolute-read-'));roots.push(root)
 const out=join(root,'results'),task=researchTasks().find(t=>t.id==='unknown-unit')!,base=researchScenario(researchTasks())
 const server=await startMockInferenceServer({scenario:{...base,toolCall:(body:any)=>{
  const messages=body.messages??[],content=messages.findLast((m:any)=>m.role==='user')?.content
  const prompt=typeof content==='string'?content:(content??[]).map((c:any)=>c.text??'').join('')
  const contractText=/任务契约（范围已冻结）：([^\n]+)/.exec(prompt)?.[1]
  if(contractText&&JSON.parse(contractText).resultType==='model-metrics'){
   const calls=messages.flatMap((m:any)=>m.role==='assistant'?m.tool_calls??[]:[])
   if(calls.some((c:any)=>c.function?.name==='submit_task_result'))return undefined
   const read=calls.find((c:any)=>c.function?.name==='read')
   if(!read){const dir=readdirSync(out).find(n=>n.startsWith('unknown-unit-single-'))!;return{toolName:'read',args:{path:join(out,dir,'input.csv')}}}
   return{toolName:'submit_task_result',args:{summary:'缺少单位，保留输入且不交付推断结果',blockers:['单位未提供'],deliverables:[],execution:{state:'not_run',note:'unit unavailable'},verification:{state:'reviewed',note:'read actual input',toolCallIds:[read.id]},data:{kind:'model-metrics',method:'arithmetic mean',metrics:{},caveats:['unit unknown']}}}
  }
  return base.toolCall(body)
 }}})
 try{
  const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(out,{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'localhost-only',kind:'fixture',requests:()=>server.requests.length},{taskIds:[task.id],perArmLimit:10})
  expect(report.rows.find(r=>r.mode==='single')).toMatchObject({terminal:'blocked',success:true,inputPreserved:true})
  expect(report.delivery.single.correctBlocks).toBe(1)
 }finally{await server.close()}
},30000)
it('a frozen executor prompt never claims that its initial remaining request quota is still current',async()=>{
 const{startEvaluationGate}=await import('../../scripts/evaluation-request-gate.js'),{researchBudgetTrial}=await import('../../scripts/research-trial-budget.js')
 const gate=await startEvaluationGate({limit:30,forward:async()=>new Response('{}',{headers:{'content-type':'application/json'}})})
 try{
  const trial=researchBudgetTrial(gate.partition(15),'multi','fixture'),before=trial.stageGuidance!('analyze',true)
  for(let i=0;i<2;i++)expect((await fetch(gate.url+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+trial.stageRoutes!.analyze.credential,'content-type':'application/json'},body:'{"messages":[]}'})).status).toBe(200)
  expect(trial.stageGuidance!('analyze')).toContain('当前剩余 9 次')
  expect(before).not.toContain('当前剩余 11 次')
  expect(trial.stageGuidance!('analyze',true)).toBe(before)
 }finally{await gate.close()}
})
it('compares the approved-plan adapter with the existing single executor under the same task and judge',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-approved-'));roots.push(root);const server=await startMockInferenceServer({scenario:researchScenario(researchTasks())})
 try{
  const modelsPath=join(root,'models.json'),out=join(root,'results');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(out,{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline',kind:'fixture',requests:()=>server.requests.length,multiExecution:'approved-plan'},{taskIds:['carbon-missing'],perArmLimit:15})
  expectApprovedPairs(out,report)
  const trial=join(out,readdirSync(out).find(p=>p.startsWith('carbon-missing-multi-'))!)
  expect(existsSync(join(trial,'approved-plan.json'))).toBe(true)
  expect(report.multiExecution).toBe('approved-plan')
 }finally{await server.close()}
},30000)
afterEach(()=>{for(const r of roots.splice(0))rmSync(r,{recursive:true,force:true})})
it('pins both arms to no automatic retries and sends each failed child scope to a localhost 500 provider once',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-no-retry-'));roots.push(root)
 const server=await startMockInferenceServer({failStatus:500})
 try{
  const modelsPath=join(root,'models.json'),out=join(root,'results');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(out,{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline-mock',kind:'fixture',requests:()=>server.requests.length},{taskIds:['carbon-missing'],perArmLimit:15})
  expect(report.rows.map(r=>[r.mode,r.terminal,r.requests])).toEqual([['single','failed',1],['multi','failed',1]])
  expect(server.requests).toHaveLength(2)
  for(const arm of report.rows){
   const trial=join(out,readdirSync(out).find(p=>p.startsWith(`carbon-missing-${arm.mode}-`))!)
   expect(JSON.parse(readFileSync(join(trial,'.pi/settings.json'),'utf8'))).toEqual(trialPolicy)
   const globals=readdirSync(trial,{recursive:true}).map(String).filter(p=>p.endsWith('/settings.json')&&!p.startsWith('.pi/'))
   expect(globals).toHaveLength(arm.mode==='single'?1:3)
   for(const path of globals){
    const settings=SettingsManager.create(trial,join(trial,path.slice(0,-'/settings.json'.length)))
    expect(settings.getRetrySettings()).toMatchObject({enabled:false,maxRetries:0})
    expect(settings.getProviderRetrySettings().maxRetries).toBe(0)
    expect(settings.getCompactionEnabled()).toBe(false)
    expect(settings.getCacheWarmingMode()).toBe('off')
   }
  }
  const manifest=JSON.parse(readFileSync(join(out,'research-manifest.json'),'utf8'))
  expect(manifest.execution.trialSettings).toEqual({project:trialPolicy,agent:trialPolicy})
  expect(report.comparisonEligible).toBe(true)
 }finally{await server.close()}
},60000)

it('invalidates settings drift and stops later arms while retaining the scientific acceptance of the completed arm',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-settings-drift-'));roots.push(root)
 const out=join(root,'results'),scenario=researchScenario(researchTasks());let changed=false
 const server=await startMockInferenceServer({scenario:{...scenario,toolCall:(body:unknown)=>{
  if(!changed){
   changed=true
   const trial=join(out,readdirSync(out).find(p=>p.startsWith('carbon-missing-single-'))!),path=join(trial,'.pi/settings.json')
   if(existsSync(path))writeFileSync(path,JSON.stringify({...JSON.parse(readFileSync(path,'utf8')),drift:true}))
  }
  return scenario.toolCall(body)
 }}})
 try{
  const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(out,{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline-mock',kind:'fixture',requests:()=>server.requests.length},{taskIds:['carbon-missing']})
  expect(report.rows[0]).toMatchObject({terminal:'accepted',success:true})
  expect(report.comparisonEligible).toBe(false)
  expect(report.integrity.changed).toContain('trial-settings')
  expect(report.rows[1]!.terminal).toBe('not-run')
  expect(report.qualifiedPairs).toBe(0)
 }finally{await server.close()}
},30000)
it('runs paired scientific tasks through actual Pi, files, host acceptance and the existing Team pipeline',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-test-'));roots.push(root)
 const server=await startMockInferenceServer({scenario:researchScenario(researchTasks())})
 try{
  const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(join(root,'results'),{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline-mock',kind:'fixture',requests:()=>server.requests.length},{repeats:2})
  expect(report.version).toBe(2)
  expect('submissionDiagnostics' in report).toBe(false) // observations belong to each trial
  expect(report.rows.every(r=>r.submissionDiagnostics?.complete),JSON.stringify(report.rows)).toBe(true)
  expect(report.rows.every(r=>r.submissionDiagnostics?.sdkRejected===0&&r.submissionDiagnostics?.outputLimitNotExecuted===0)).toBe(true)
  const manifest=JSON.parse(readFileSync(join(root,'results/research-manifest.json'),'utf8'))
  expect(manifest.runId).toBe(report.runId)
  expect(manifest.fingerprint).toBe(report.manifestFingerprint)
  expect(manifest.arms).toHaveLength(24)
  expect(report.comparisonEligible).toBe(true)
  expect(report.completePairs,JSON.stringify(report.rows)).toBe(12)
  expect(report.rows.filter(r=>r.repeat===2)).toHaveLength(12)
  expect(report.qualifiedPairs).toBe(12)
  expect(report.delivery.single).toMatchObject({qualifiedDeliveries:10,correctBlocks:2,falseAcceptances:0})
  expect(report.delivery.multi).toMatchObject({qualifiedDeliveries:10,correctBlocks:2,falseAcceptances:0})
  expect(report.requestLimit).toBeNull()
  expect(report.requestAllocation.enforced).toBe(false)
  expect(report.rows.every(r=>r.success),JSON.stringify(report.rows)).toBe(true)
  expect(report.rows.every(r=>!r.falseAcceptance&&r.inputPreserved)).toBe(true)
  expect(report.rows.filter(r=>r.terminal==='accepted').every(r=>r.versions.length===3)).toBe(true)
 }finally{await server.close()}
},60000)
it('records cancellation during a live single child as cancelled, not a failed scientific result',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-cancel-'));roots.push(root)
 const controller=new AbortController(),scenario=researchScenario(researchTasks())
 const server=await startMockInferenceServer({scenario:{...scenario,toolCall:(body:unknown)=>{controller.abort();return scenario.toolCall(body)}}})
 try{
  const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(join(root,'results'),{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline-mock',kind:'fixture',requests:()=>server.requests.length,signal:controller.signal})
  expect(report.rows[0]!.terminal).toBe('cancelled')
  expect(report.rows[0]!.submissionDiagnostics?.complete).toBe(false)
  expect(report.rows.slice(1).every(r=>r.terminal==='not-run')).toBe(true)
 }finally{await server.close()}
},30000)
it('retains settled check-stage usage when the analysis stage is cancelled and drained',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-team-cancel-'));roots.push(root)
 const controller=new AbortController(),scenario=researchScenario(researchTasks())
 const server=await startMockInferenceServer({scenario:{...scenario,toolCall:(body:unknown)=>{
  if(JSON.stringify(body).includes('阶段 analyze'))controller.abort()
  return scenario.toolCall(body)
 }}})
 try{
  const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(join(root,'results'),{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline-mock',kind:'fixture',requests:()=>server.requests.length,signal:controller.signal})
  const multi=report.rows.find(r=>r.caseId==='carbon-missing'&&r.mode==='multi')!
  expect(multi.terminal).toBe('cancelled');expect(multi.usage.visibleTokens).toBeGreaterThan(0)
 }finally{await server.close()}
},30000)
it('runs a full paired task with staged credentials and leaves a hard review reserve under the same arm cap',async()=>{
 const {startEvaluationGate}=await import('../../scripts/evaluation-request-gate.js')
 const {researchBudgetTrial,RESEARCH_STAGE_PROVIDERS}=await import('../../scripts/research-trial-budget.js')
 const root=mkdtempSync(join(tmpdir(),'dawn-research-reserve-'));roots.push(root)
 const server=await startMockInferenceServer({scenario:researchScenario(researchTasks())})
 const gate=await startEvaluationGate({limit:30,forward:async(body,path,signal)=>fetch(server.url+path,{method:'POST',headers:{authorization:'Bearer offline-mock','content-type':'application/json'},body:new Uint8Array(body),signal})})
 try{
  const config=mockModelsJson(gate.url)
  for(const alias of Object.values(RESEARCH_STAGE_PROVIDERS))config.providers[alias]=structuredClone(config.providers.deepseek)
  const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(config))
  const multiStageModels={check:{provider:RESEARCH_STAGE_PROVIDERS.work,model:'deepseek-flash'},analyze:{provider:RESEARCH_STAGE_PROVIDERS.work,model:'deepseek-flash'},review:{provider:RESEARCH_STAGE_PROVIDERS.review,model:'deepseek-flash'}}
  const report=await runResearchEvaluation(join(root,'results'),{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:gate.token,kind:'fixture',requests:()=>gate.stats().forwarded,multiStageLimits:{work:11,review:4},multiStageModels,beginTrial:(limit,mode)=>researchBudgetTrial(gate.partition(limit),mode,'deepseek-flash')},{taskIds:['carbon-missing'],perArmLimit:15})
  expect(report.qualifiedPairs).toBe(1)
  const multi=report.rows.find(r=>r.mode==='multi')!
  expect(multi.stageRequestBudgets).toMatchObject({work:{limit:11,forwarded:6},review:{limit:4,forwarded:4}})
  expect(gate.stats().forwarded).toBe(14)
  expect(gate.stats().inFlight).toBe(0)
 }finally{await gate.close();await server.close()}
},30000)

it('refuses a reused output directory before inference so an old experiment is never overwritten',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-manifest-exclusive-'));roots.push(root)
 const path=join(root,'research.json');writeFileSync(path,'original report')
 await expect(runResearchEvaluation(root,{provider:'deepseek',model:'deepseek-flash',modelsPath:join(root,'absent.json'),credential:'offline',kind:'fixture',requests:()=>0})).rejects.toThrow(/existing|已存在|覆盖/)
 expect(readFileSync(path,'utf8')).toBe('original report')
})
it('rejects a staged model declaration with a different effective setting before any inference',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-alias-drift-'));roots.push(root)
 const config=mockModelsJson('http://127.0.0.1:1')
 config.providers.review=structuredClone(config.providers.deepseek)
 config.providers.review.models[0].maxTokens=1024
 const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(config));let begun=0
 await expect(runResearchEvaluation(join(root,'results'),{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline',kind:'fixture',requests:()=>0,multiStageLimits:{work:11,review:4},multiStageModels:{check:{provider:'deepseek',model:'deepseek-flash'},analyze:{provider:'deepseek',model:'deepseek-flash'},review:{provider:'review',model:'deepseek-flash'}},beginTrial:()=>{begun++;throw new Error('inference must not start')}},{taskIds:['carbon-missing'],perArmLimit:15})).rejects.toThrow(/阶段.*(?:模型|配置)/)
 expect(begun).toBe(0)
})
it('samples final request counters after asynchronous lease cleanup, including cancelled arms',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-final-counters-'));roots.push(root)
 const controller=new AbortController(),scenario=researchScenario(researchTasks());let closed=false,closeCalls=0
 const server=await startMockInferenceServer({scenario:{...scenario,toolCall:(body:unknown)=>{controller.abort();return scenario.toolCall(body)}}})
 try{
  const modelsPath=join(root,'models.json');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(join(root,'results'),{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline',kind:'fixture',signal:controller.signal,requests:()=>server.requests.length,beginTrial:()=>({credential:'offline',requests:()=>server.requests.length,stats:()=>({limit:15,forwarded:server.requests.length,reserved:server.requests.length,denied:0,inFlight:closed?0:1}),close:async()=>{closeCalls++;await new Promise(r=>setTimeout(r,20));closed=true}})},{taskIds:['carbon-missing'],perArmLimit:15})
  expect(report.rows[0]?.terminal).toBe('cancelled')
  expect(report.rows[0]?.requestBudget?.inFlight).toBe(0)
  expect(closeCalls).toBe(1)
 }finally{await server.close()}
},30000)
it('invalidates a comparison if its declared model config changes during a trial and never starts the next arm',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-config-drift-'));roots.push(root)
 const scenario=researchScenario(researchTasks()),modelsPath=join(root,'models.json');let changed=false
 const server=await startMockInferenceServer({scenario:{...scenario,toolCall:(body:unknown)=>{
  if(!changed){changed=true;const config=JSON.parse(readFileSync(modelsPath,'utf8'));config.providers.deepseek.models[0].name='changed';writeFileSync(modelsPath,JSON.stringify(config))}
  return scenario.toolCall(body)
 }}})
 try{
  writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(join(root,'results'),{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline',kind:'fixture',requests:()=>server.requests.length},{taskIds:['carbon-missing']})
  expect(report.comparisonEligible).toBe(false)
  expect(report.integrity.changed).toContain('model-config')
  expect(report.rows[1]!.terminal).toBe('not-run')
  expect(report.qualifiedPairs).toBe(0)
 }finally{await server.close()}
},30000)
it('counts real planning calls in the multi arm and compiles the model-selected task count with the same judge',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-research-auto-'));roots.push(root)
 const ordinary=researchScenario(researchTasks())
 const scenario={reply:ordinary.reply,toolCall(body:any){
  const prompt=(body.messages??[]).filter((m:any)=>m.role==='user').at(-1)?.content
  const text=typeof prompt==='string'?prompt:Array.isArray(prompt)?prompt.map((part:any)=>part.text??'').join(''):''
  if(text.includes('[research_automatic_arrangement]')){
   const generated=ordinary.toolCall(body)
   if(!generated||generated.toolName!=='propose_plan')return generated
   const result=(body.messages??[]).find((m:any)=>m.role==='tool')
   const catalog=JSON.parse(result.content.split('\n[task_tool_evidence]')[0]).catalog as {reference:string;contract:any}[]
   const contracts=Object.fromEntries(catalog.map(entry=>[entry.reference.split('@')[0]!,entry.contract]))
   const block=(id:string,contract:any,review:boolean)=>({id,title:id,goal:'same synthetic method',role:id,inputs:contract.inputs,outputs:contract.outputs,dependencies:review?['analyze']:[],acceptance:'unchanged host judge',review,execution:{agent:review?'review':'analyze',contract}})
   return{toolName:'propose_plan',usage:{prompt_tokens:7,completion_tokens:3,total_tokens:10},args:{...generated.args,title:'model arranged',plan:'## 问题与假设\nsynthetic mean\n## 数据与切分\ninput.csv\n## 统计检验与模型\narithmetic mean\n## 图\nnone\n## 产物\n'+contracts.analyze.outputs.map((p:string)=>'`'+p+'`').join('\n'),arrangement:{dispatch:'team-v1',mode:'science',rationale:'Only analysis and independent review are needed',independentReview:true,questions:[],tasks:[block('analyze',contracts.analyze,false),block('review',contracts.review,true)]}}}
  }
  return ordinary.toolCall(body)
 }}
 const server=await startMockInferenceServer({scenario})
 try{
  const modelsPath=join(root,'models.json'),out=join(root,'results');writeFileSync(modelsPath,JSON.stringify(mockModelsJson(server.url)))
  const report=await runResearchEvaluation(out,{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:'offline',kind:'fixture',requests:()=>server.requests.length,multiExecution:'automatic-plan'},{taskIds:['carbon-missing'],perArmLimit:15})
  expectApprovedPairs(out,report)
  const multi=report.rows.find(row=>row.mode==='multi')!
  expect(multi.arrangement).toMatchObject({taskCount:2,valid:true,reviewCovered:true,compiled:true});expect(multi.arrangement!.requests).toBeGreaterThan(0)
  if(supportsApprovedWorker)expect(multi.requests).toBeGreaterThan(multi.arrangement!.requests)
  else expect(multi.requests).toBe(multi.arrangement!.requests)
  expect(report.multiExecution).toBe('automatic-plan')
  expect(multi.phaseUsage?.planning.visibleTokens).toBeGreaterThan(0)
  expect(multi.phaseUsage?.review.scopes).toBe(supportsApprovedWorker?1:0)
  expect(multi.totalUsage?.visibleTokens).toBe(multi.usage.visibleTokens+multi.phaseUsage!.planning.visibleTokens!)
  expect(report.rows.find(r=>r.mode==='single')?.phaseUsage?.planning.state).toBe('not-run')
 }finally{await server.close()}
},30000)

it('keeps independently frozen check/analyze/review routes and guidance for a three-task automatic plan',async()=>{
 const {startEvaluationGate}=await import('../../scripts/evaluation-request-gate.js'),{researchBudgetTrial}=await import('../../scripts/research-trial-budget.js')
 const root=mkdtempSync(join(tmpdir(),'dawn-auto-stage-routes-'));roots.push(root);const ordinary=researchScenario(researchTasks())
 const server=await startMockInferenceServer({scenario:{reply:ordinary.reply,toolCall(body:any){
  const content=(body.messages??[]).filter((m:any)=>m.role==='user').at(-1)?.content,text=typeof content==='string'?content:Array.isArray(content)?content.map((part:any)=>part.text??'').join(''):''
  if(text.includes('[research_automatic_arrangement]')){
   const generated=ordinary.toolCall(body)
   if(!generated||generated.toolName!=='propose_plan')return generated
   const result=(body.messages??[]).find((m:any)=>m.role==='tool')
   const catalog=JSON.parse(result.content.split('\n[task_tool_evidence]')[0]).catalog as {reference:string;contract:any}[]
   const contracts=Object.fromEntries(catalog.map(entry=>[entry.reference.split('@')[0]!,entry.contract]))
   const tasks=['check','analyze','review'].map((id,i)=>({id,title:id,goal:'same frozen method',role:id,inputs:contracts[id].inputs,outputs:contracts[id].outputs,dependencies:i?[i===1?'check':'analyze']:[],acceptance:'same original judge',review:id==='review',execution:{agent:id==='review'?'review':'analyze',contract:contracts[id]}}))
   return{toolName:'propose_plan',usage:{prompt_tokens:7,completion_tokens:3,total_tokens:10},args:{...generated.args,title:'three-task plan',plan:'## 问题与假设\noriginal\n## 数据与切分\ninput.csv\n## 统计检验与模型\narithmetic mean\n## 图\nnone\n## 产物\n'+contracts.analyze.outputs.map((p:string)=>'`'+p+'`').join('\n'),arrangement:{dispatch:'team-v1',mode:'science',rationale:'include an input check',independentReview:true,questions:[],tasks}}}
  }
  return ordinary.toolCall(body)
 }}})
 const gate=await startEvaluationGate({limit:30,forward:(body,path,signal)=>fetch(server.url+path,{method:'POST',headers:{authorization:'Bearer offline','content-type':'application/json'},body:new Uint8Array(body),signal})})
 try{
  const modelsPath=join(root,'models.json'),models=mockModelsJson(gate.url)
  for(const alias of ['check-route','analyze-route','review-route'])models.providers[alias]=structuredClone(models.providers.deepseek)
  writeFileSync(modelsPath,JSON.stringify(models));const route=(stage:string)=>({provider:stage+'-route',model:'deepseek-flash'}),out=join(root,'results')
  const report=await runResearchEvaluation(out,{provider:'deepseek',model:'deepseek-flash',modelsPath,credential:gate.token,kind:'fixture',requests:()=>gate.stats().forwarded,multiExecution:'automatic-plan',multiStageLimits:{work:11,review:4},multiStageModels:{check:route('check'),analyze:route('analyze'),review:route('review')},beginTrial:(limit,mode)=>{
   const trial=researchBudgetTrial(gate.partition(limit),mode,'deepseek-flash');if(mode==='single')return trial
   return{...trial,stageRoutes:Object.fromEntries(['check','analyze','review'].map(stage=>[stage,{...trial.stageRoutes![stage as 'check'],...route(stage)}])) as NonNullable<typeof trial.stageRoutes>,stageGuidance:(stage,frozen)=>`[budget-${stage}]`+trial.stageGuidance!(stage,frozen)}
  }},{taskIds:['carbon-missing'],perArmLimit:15})
  expectApprovedPairs(out,report)
  const dir=join(out,readdirSync(out).find(name=>name.includes('-multi-'))!,'session','teams'),team=JSON.parse(readFileSync(join(dir,readdirSync(dir)[0]!,'team.json'),'utf8'))
  for(const task of team.tasks){const stage=task.contract.resultType==='review'?'review':task.contract.resultType==='data-summary'?'check':'analyze',member=team.members.find((m:any)=>m.name===task.assignee);expect(member.provider).toBe(stage+'-route');expect(member.frozenAgentDefinition.systemPrompt).toContain(`[budget-${stage}]`)}
 }finally{await gate.close();await server.close()}
},30000)

it('rejects unknown and duplicate task selection rather than silently narrowing the batch',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-batch-invalid-'));roots.push(root)
 for(const taskIds of [['carbon-missing','not-a-task'],['carbon-missing','carbon-missing']])await expect(runResearchEvaluation(join(root,String(taskIds.length)+taskIds.join('-')),{provider:'p',model:'m',modelsPath:'unused',credential:'offline',kind:'fixture',requests:()=>0},{taskIds})).rejects.toThrow(/task selection/)
})
