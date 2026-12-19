import { lazy, Suspense, useContext, useState, type ReactNode } from "react"
import { CodeEditingContext } from "./code-editing-context.js"
import type { ResultLinks } from "./science-results.js"
import type { ResponseOf } from "../protocol/index.js"
import type { Cell } from "../protocol/notebook-cells.js"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"
import { 下拉图标, 代码文件图标 } from "./icons.js"

export function PublishAnalysis({disabled}:{disabled:boolean}) {
  const links = useContext(CodeEditingContext)?.results
  const api = links?.conversation
  const [pending,setPending] = useState(false)
  const [error,setError] = useState("")
  if (!api?.steps.length) return null
  const stale = api.steps.some(s=>s.stale)
  return <div className="ce-publish">
    <Button type="button" variant="ghost" size="sm" disabled={pending || disabled || stale}
      aria-description={stale ? t("请先更新受影响的分析步骤") : t("生成分步报告、总报告并更新 README")}
      onClick={async()=>{
        if (!api.active() || !links) return
        const drafts=Object.values(links.store.$documents.get()).filter(d=>d.scope.key===links.scope.key)
        if (drafts.some(d=>d.running || d.saving || (d.path && d.text!==d.savedText &&
          api.steps.some(s=>s.script && d.path===links.scope.cwd+"/"+s.script)))) {
          setError(t("代码或输入已修改，结果待更新"))
          return
        }
        setPending(true);setError("")
        try { await api.report() }
        catch (e) { setError(e instanceof Error ? e.message : String(e)) }
        finally { setPending(false) }
      }}>{pending ? t("正在生成报告…") : stale ? t("步骤待更新") : t("生成报告")}</Button>
    {error && <span className="ce-error" role="alert">{error}</span>}
  </div>
}

const Editor = lazy(() => import("./conversation-editor.js"))
export type AnalysisStep = NonNullable<ResponseOf<"listArtifacts">["analysisSteps"]>[number]
export interface ConversationSource {
  embedded?:boolean
  source:string
  code:string
  language:string
  step?:AnalysisStep | undefined
  cell?:Cell | undefined
}

export function InlineCode({links, entry, close}: {links:ResultLinks;entry:ConversationSource;close:()=>void}) {
  return <Suspense fallback={<p className="hint">{t("正在加载编辑器…")}</p>}>
    <Editor key={JSON.stringify([links.scope.key,entry.source])} links={links} entry={entry} close={close}/>
  </Suspense>
}

function ScriptRow({links,step,cell}: {links:ResultLinks;step?:AnalysisStep | undefined;cell?:Cell | undefined}) {
  const [open,setOpen]=useState(false)
  const language = step?.script ? (/\.r$/i.test(step.script)?"R":"python") : cell?.language
  if (!language || (!step?.script && !cell?.code)) return null
  const title = step?.script?.split("/").pop() ?? (step?.title || cell?.code.split("\n").find(line=>line.trim())?.slice(0,75))
  const label = step?.stale ? t("待更新") : step?.failed || cell?.status==="error" ? t("运行失败") :
    cell?.status==="running" ? t("运行中") : t("已运行")
  return <section className="conversation-script turn-cellnote" data-cell-id={cell?.id}>
    <Button className="conversation-script-head" variant="ghost" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <代码文件图标/><strong>{title}</strong>
      <span>{label}</span><span>{open?t("折叠脚本"):t("打开脚本")}</span><下拉图标/>
    </Button>
    {!open && step && <p className="ce-summary">{step.summary}</p>}
    {open && <InlineCode links={links} entry={{source:step?.script ?? "cell:"+cell?.id,language,step,cell,code:cell?.code??""}} close={()=>setOpen(false)}/>}
  </section>
}

export function CellScript({id,children}:{id:string;children:ReactNode}) {
  const links=useContext(CodeEditingContext)?.results
  const cell=links?.cellIndex?.get(id)
  if (!links?.conversation || !cell?.languageKnown || !cell.code || cell.status==="running") return children
  const step=cell.runId ? links.conversation.steps.find(s=>s.run===cell.runId && !s.tool) : undefined
  if (!step && groupedRun(links,cell)) return null
  if (!step && (links.store.$runs.get().some(run=>run.cellId===id && run.inline) ||
    links.conversation.steps.some(s=>s.latestRun && s.latestRun===cell.runId))) return children
  return <ScriptRow links={links} step={step} cell={cell}/>
}

export function ReplyScripts({id}:{id:string}) {
  const links=useContext(CodeEditingContext)?.results
  if (!links?.conversation) return null
  return <>{links.conversation.tools(id).map(tool=>{
    const step=links.conversation!.steps.find(s=>s.tool===tool)
    const cell=links.cellIndex?.get(tool)
    if (!step?.script && (!cell?.languageKnown || cell.status==="running" || cell.orphan)) return null
    return <ScriptRow key={tool} links={links} step={step} cell={cell}/>
  })}</>
}

// Intervening reruns have their own notebook cells, but a single step in chat.
function groupedRun(links:ResultLinks,cell:Cell){
  if(!cell.runId || !links.conversation || cell.status!=="ok")return false
  const run=links.store.$runs.get().find(r=>r.cellId===cell.id && r.inline && !r.selection)
  const draft=run && links.store.$documents.get()[run.id]
  return links.conversation.steps.some(s=>s.script && (s.run || s.tool) &&
    (s.latestRun===cell.runId || s.run===cell.runId ||
      (draft?.scope.key===links.scope.key && (draft.path===s.script || draft.path===links.scope.cwd+"/"+s.script))))
}

// These outputs already live inside their bound analysis step. Leave unrelated
// kernels and incomplete runs alone. Search and the notebook retain the events.
export function StepOutputRow({id,children}:{id:string;children:ReactNode}) {
  const links=useContext(CodeEditingContext)?.results
  const cell=links?.outputs.get(id)
  if (cell && links && groupedRun(links,cell)) return null
  return children
}
