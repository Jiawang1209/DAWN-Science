/** A read-only catalog query; no creation, execution, submission or approval authority. */
import {Type} from 'typebox'
import type {PlanningContractContext} from '../runtime/planning-contract-context.js'
import {科研契约目录工具名} from '../protocol/plan.js'
import {planningClarificationGuidance} from '../protocol/task-arrangement.js'

export function createGetPlanContractsTool(opts:{isPlanning:()=>boolean;context:()=>PlanningContractContext|undefined}){
 const text=(value:unknown,isError=false)=>({content:[{type:'text' as const,text:JSON.stringify(value)}],...(isError?{isError:true}:{}),details:undefined})
 return{name:科研契约目录工具名,label:科研契约目录工具名,description:'先出方案期间只读查询用户已确认的科研模板与精确契约引用；不会批准或启动执行。',parameters:Type.Object({}),
  async execute(_id:string,_params:Record<string,never>,signal?:AbortSignal){
   if(signal?.aborted)return text({available:false,reason:'本轮已停止，未读取目录'},true)
   if(!opts.isPlanning())return text({available:false,reason:'目录查询只在只读方案期可用'},true)
   try{
    const context=opts.context()
    if(!context)return text({available:false,reason:'尚无用户确认的科研约束。',instruction:'无需重复查询。用 execution={agent,contract} 提交完整契约。省略顶层 catalogFingerprint 和每项 contractRef，不传空字符串或 null。'})
    const s=context.source
    return text({available:true,revision:context.revision,fingerprint:context.fingerprint,template:s.template,instructions:context.instructions,independentReview:s.independentReview,catalog:context.catalog,
     confirmedFacts:{method:s.template.method,units:s.template.unitStatus==='missing'?null:s.template.units,missingValues:s.template.missingValues,inputs:s.inputs,outputRoot:s.outputRoot,independentReview:s.independentReview},missingFacts:s.template.unitStatus==='missing'?['units']:[],clarificationPolicy:planningClarificationGuidance,
     instruction:'将本次 fingerprint 原样填入 propose_plan 顶层 catalogFingerprint。每项 execution={agent,contractRef}，将对应 catalog[].reference 完整复制到 contractRef（含 @ 后缀），不同时提交 contract。按任务选用目录，保留已确认科学约束。目录不是任务数或执行批准。'})
   }catch(error){return text({available:false,reason:(error instanceof Error?error.message:String(error)).slice(0,2000)},true)}
  },
 }
}
