import { Worker } from "node:worker_threads"
import { withSynthesis, synthesisPrompt } from "./report-writing.js"
import { installSummary, summarySnapshot, summaryPath, type CompletedReport } from "./analysis-reports.js"

export type ReportUsage = {input:number; output:number; cacheRead?:number; model?:string}
export type Ask = (req: {system:string; user:string; temperature:null; maxTokens:number; signal:AbortSignal}) => Promise<{text:string; model:string}>

function loadSource(root:string): Promise<CompletedReport> {
  return new Promise((resolve,reject) => {
    const worker = new Worker(new URL("../../dist/native/analysis-summary-worker.mjs", import.meta.url), {
      workerData:{root,answers:[]},resourceLimits:{maxOldGenerationSizeMb:192},
    })
    const timer = setTimeout(() => { reject(Error("核对分析记录超时。")); void worker.terminate() }, 15000)
    worker.once("message", ({report,error}) => {
      if (report) resolve(report)
      else reject(Error(error || "没有可用于报告的分析步骤。"))
    })
    worker.once("error",reject)
    worker.once("exit",() => {clearTimeout(timer);reject(Error("核对分析记录未完成。"))})
  })
}

const busy = new Set<string>()
// Lock per project and recheck the inputs after inference, before writing.
export async function publishAnalysis(root:string, ask:Ask, valid:()=>boolean,
  load:(root:string)=>Promise<CompletedReport>=loadSource) {
  if (busy.has(root)) throw Error("当前项目正在生成报告，请稍后查看。")
  busy.add(root)
  try {
    let report=await load(root)
    const check=()=>{
      if (!valid() || summarySnapshot(root)?.revision!==report.revision) throw Error("分析记录已变化，请重新生成。")
    }
    check()
    let called=false
    if (report.request && !report.synthesis) {
      const {key,user}=report.request
      const reply=await ask({system:synthesisPrompt,user,temperature:null,maxTokens:1600,
        signal:AbortSignal.timeout(120000)})
      called=true
      check()
      const latest=await load(root)
      if (latest.revision!==report.revision || latest.body!==report.body || latest.request?.key!==key)
        throw Error("图表或分析内容已变化，请重新核对。")
      report=withSynthesis(latest,{key,text:reply.text,model:reply.model})
    }
    check()
    if (!installSummary(root,report)) throw Error("项目或分析记录已变化，请重新生成。")
    return {path:summaryPath,called}
  } finally { busy.delete(root) }
}
