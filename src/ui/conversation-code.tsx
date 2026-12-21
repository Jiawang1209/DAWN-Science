import { ResultPreviews } from "./result-previews.js"
import { isKernelPlotOutput } from "./kernel-plot-model.js"
import { useContext, useState, type ReactNode } from "react"
import { matchesScript } from "./state/code-editor.js"
import { CodeEditingContext } from "./code-editing-context.js"
import type { ResultLinks } from "./science-results.js"
import type { ResponseOf } from "../protocol/index.js"
import type { Cell } from "../protocol/notebook-cells.js"
import { Button } from "./primitives.js"
import { atom } from "nanostores"
import { useStore } from "@nanostores/react"
import { ServiceMark } from "./service-mark.js"
import { t, tf } from "./i18n/index.js"
import { 代码文件图标, 分析报告图标 } from "./icons.js"

export function PublishAnalysis({disabled, unavailable}:{disabled:boolean; unavailable?:string | undefined}) {
  const links = useContext(CodeEditingContext)?.results
  const api = links?.conversation
  const jobs = useStore($readings)
  const [pending,setPending] = useState(false)
  const [error,setError] = useState("")
  const label = t("生成报告")
  if (!api || unavailable) {
    const reason = unavailable ?? t("请在本机科研项目中生成报告。")
    return <div className="files-publish">
      <Button variant="ghost" size="icon" aria-disabled="true" aria-label={label} aria-description={reason}
        data-tooltip={label + " · " + reason}><分析报告图标 /></Button>
    </div>
  }
  const stale = api.steps.some(s=>s.stale)
  const reading = api.steps.some(s=>jobs[s.execution]?.pending)
  const description=stale ? t("请先更新受影响的分析步骤") : t("用当前模型综合分析摘要和结果表，更新报告与 README。内容未变时复用已有报告。")
  const blocked = pending || disabled || stale || reading
  const hint = pending ? t("正在生成报告…") : stale ? label + " · " + t("步骤待更新") :
    reading ? label + " · " + t("正在解读…") : disabled ? label + " · " + t("请等待会话就绪") : label
  return <div className="files-publish">
    <Button type="button" variant="ghost" size="icon" aria-busy={pending} aria-disabled={blocked}
      aria-label={label} aria-description={description} data-tooltip={hint}
      onClick={async()=>{
        if (blocked || !api.active() || !links) return
        const drafts=Object.values(links.store.$documents.get()).filter(d=>d.scope.key===links.scope.key)
        if (drafts.some(d=>d.running || d.saving || (d.path && d.text!==d.savedText &&
          api.steps.some(s=>matchesScript(d,s.script))))) {
          setError(t("代码或输入已修改，结果待更新"))
          return
        }
        setPending(true);setError("")
        try { await api.report() }
        catch (e) { setError(e instanceof Error ? e.message : String(e)) }
        finally { setPending(false) }
      }}>{pending ? <span className="enhance-spin" aria-hidden="true" /> : <分析报告图标 />}</Button>
    {error && <span className="ce-error" role="alert">{error}</span>}
  </div>
}

export type AnalysisStep = NonNullable<ResponseOf<"listArtifacts">["analysisSteps"]>[number]

// Transient only. The authoritative reading is tied to an execution by the host.
const $readings = atom<Record<string,{pending?:boolean; error?:string}>>({})
export async function interpretResult(api: NonNullable<ResultLinks["conversation"]>, step:AnalysisStep) {
  const id=step.execution
  if (!step.canInterpret || step.stale || step.failed || !api.active() || $readings.get()[id]?.pending) return
  $readings.set({...$readings.get(),[id]:{pending:true}})
  let error:string|undefined
  try { await api.interpret(id) }
  catch(e) { error=e instanceof Error ? e.message : String(e) }
  const jobs={...$readings.get()}
  if(error) jobs[id]={error}
  else delete jobs[id]
  $readings.set(jobs)
}

export function Reading({step,links,inReport=false}:{step:AnalysisStep;links:ResultLinks;inReport?:boolean}) {
  const job=useStore($readings)[step.execution]
  const docs=useStore(links.store.$documents)
  const api=links.conversation
  if(!api || step.failed) return null
  if(!step.script) return null
  const dirty=Object.values(docs).some(d=>d.scope.key===links.scope.key && matchesScript(d,step.script) &&
    (d.text!==d.savedText || d.version!==step.version || d.running))
  if(step.stale || dirty) return <p className="ce-summary">{t("重跑后更新解读")}</p>
  if(!step.reading) return step.canInterpret ? <div className="ce-bar">
    <Button size="sm" variant="ghost" disabled={job?.pending || (inReport && !api.active())} onClick={()=>void interpretResult(api,step)}
      title={t("使用当前模型解读本次统计输出")}>
      {job?.pending ? t("正在解读…") : job?.error ? t("重新解读") : inReport ? t("用 AI 解读本步") : t("解读结果")}
    </Button>
    {job?.error && <span role="alert" className="ce-error">{job.error}</span>}
  </div> : null
  return <SavedReading step={step}/>
}

export function SavedReading({step}:{step:AnalysisStep}) {
  if (!step.reading || step.stale || step.failed) return null
  const {model,interpretation,conclusion,limitations}=step.reading
  const [provider,...name]=model.split("/")
  return <div className="ce-reading">
    <div className="ce-byline"><ServiceMark provider={provider} label={model}/>{name.join("/")||model}<span>{tf("第 {0} 次执行",step.attempts)}</span></div>
    <p><strong>{t("结果解读")}</strong>{interpretation}</p>
    <p><strong>{t("主要结论")}</strong>{conclusion}</p>
    <p><strong>{t("局限性")}</strong>{limitations}</p>
  </div>
}

function ScriptRow({step,cell}: {step?:AnalysisStep | undefined;cell?:Cell | undefined}) {
  const editing=useContext(CodeEditingContext)
  const language = step?.script ? (/\.r$/i.test(step.script)?"R":"python") : cell?.language
  if (!editing || !language || (!step?.script && !cell?.code)) return null
  const title = step?.script?.split("/").pop() ?? (step?.title || cell?.code.split("\n").find(line=>line.trim())?.slice(0,75))
  const label = step?.stale ? t("待更新") : (step ? step.failed : cell?.status==="error") ? t("运行失败") :
    cell?.status==="running" ? t("运行中") : t("已运行")
  function open() {
    if (step?.script) editing?.openFile(step.script)
    else if (cell?.code && language) editing?.openCode({source:"cell:"+cell.id,language,code:cell.code})
  }
  return <section className="conversation-script turn-cellnote" data-cell-id={cell?.id}>
    <Button className="conversation-script-head" variant="ghost" onClick={open}>
      <代码文件图标/><strong>{title}</strong>
      <span>{label}</span><span>{t("打开脚本")}</span>
    </Button>
    {step && <p className="ce-summary">{step.summary}</p>}
    {step && editing.results && <Reading step={step} links={editing.results}/>}
  </section>
}

export function CellScript({id,children}:{id:string;children:ReactNode}) {
  const links=useContext(CodeEditingContext)?.results
  const cell=links?.cellIndex?.get(id)
  if (!links?.conversation || !cell?.languageKnown || !cell.code || cell.status==="running") return children
  const step=cell.runId ? links.conversation.steps.find(s=>s.run===cell.runId && !s.tool) : undefined
  if (!step && groupedRun(links,cell)) return null
  if (!step && (links.store.$runs.get().some(run=>run.cellId===id && run.stepRun) ||
    links.conversation.steps.some(s=>s.latestRun && s.latestRun===cell.runId))) return children
  return <ScriptRow step={step} cell={cell}/>
}

export function ReplyScripts({id}:{id:string}) {
  const links=useContext(CodeEditingContext)?.results
  if (!links?.conversation) return null
  const tools=links.conversation.tools(id)
  const inReply=new Set(tools)
  // Keep a corrected step at its original position, using the successful
  // attempt's code and status. Other turns retain their own script entries.
  const retries=new Map<string,string>()
  for (const {tool,latestTool} of links.conversation.steps) {
    if (tool && latestTool && inReply.has(tool) && inReply.has(latestTool)) retries.set(tool,latestTool)
  }
  const merged=new Set(retries.values())
  return <>{tools.map(tool=>{
    if (merged.has(tool)) return null
    const step=links.conversation!.steps.find(s=>s.tool===tool)
    const cell=links.cellIndex?.get(retries.get(tool) ?? tool)
    if (!step?.script && (!cell?.languageKnown || cell.status==="running" || cell.orphan)) return null
    return <ScriptRow key={tool} step={step} cell={cell}/>
  })}</>
}

// Intervening reruns have their own notebook cells, but a single step in chat.
function groupedRun(links:ResultLinks,cell:Cell){
  if(!cell.runId || !links.conversation || cell.status!=="ok")return false
  const run=links.store.$runs.get().find(r=>r.cellId===cell.id && r.stepRun && !r.selection)
  const draft=run && links.store.$documents.get()[run.id]
  return links.conversation.steps.some(s=>s.script && (s.run || s.tool) &&
    (s.latestRun===cell.runId || s.run===cell.runId ||
      (draft?.scope.key===links.scope.key && matchesScript(draft,s.script))))
}

// These outputs already live inside their bound analysis step. Leave unrelated
// kernels and incomplete runs alone. Search and the notebook retain the events.
export function StepOutputRow({id,children}:{id:string;children:ReactNode}) {
  const links=useContext(CodeEditingContext)?.results
  const cell=links?.outputs.get(id)
  const preview=useContext(ResultPreviews)
  if (preview?.open && cell?.outputs.some(o=>o.id===id && isKernelPlotOutput(o))) return null
  if (cell && links && groupedRun(links,cell)) return null
  return children
}
