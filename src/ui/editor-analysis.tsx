import { CodeSelectionActions, type SelectionCommands } from "./code-selection-actions.js"
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import type { EditorView } from "@codemirror/view"
import { isolateHistory } from "@codemirror/commands"
import { selectionContext, relatedDefinitions } from "./code-buffer.js"
import { scriptEditDiff, type ScriptDiffLine } from "./code-editor-ai.js"
import { unfence } from "./code-revisions.js"
import type { CodeDocument } from "./state/code-editor.js"
import { interpretResult, type AnalysisStep } from "./conversation-code.js"
import type { ResultLinks } from "./science-results.js"
import type { FileContent } from "./files.js"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"

type Proposal = {baseline:string;version:string|null;from:number;to:number;first:number;replacement:string;lines:ScriptDiffLine[]}
const message=(e:unknown)=>e instanceof Error ? e.message : String(e)

// Attach to the active IDE view; the transcript never mounts an editor.
export function SelectionReview({links,doc,view,run,ask,commands}:{
  commands:RefObject<SelectionCommands|null>
  links:ResultLinks
  doc:CodeDocument
  view:RefObject<EditorView|null>
  run:()=>Promise<void>
  ask:(()=>void)|undefined
}) {
  const {store}=links
  const api=links.conversation!
  const [question,setQuestion]=useState<string>()
  const [answer,setAnswer]=useState("")
  const [proposal,setProposal]=useState<Proposal>()
  const [error,setError]=useState("")
  const [status,setStatus]=useState("")
  const [pending,setPending]=useState(false)
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const selection=doc.selection && doc.selection.from!==doc.selection.to ? doc.selection : undefined
  useEffect(()=>{
    setAnswer("")
    setStatus("")
    setError("")
    setQuestion(undefined)
  },[selection?.from,selection?.to,selection?.text])
  const busy=doc.running||doc.saving||pending
  const current=()=>store.$documents.get()[doc.id]!
  function check() {
    if(!mounted.current || !api.active() || store.current(doc.scope.key)?.id!==doc.id)throw Error(t("请在当前对话空闲时操作"))
  }
  async function perform(action:()=>Promise<void>){
    if(busy)return
    setPending(true);setError("");setStatus("")
    try {check(); await action()}catch(e){setError(message(e))}finally{setPending(false)}
  }
  function request(explain=false, instruction=question?.trim()){
    void perform(async()=>{
      const state=view.current?.state
      if(!state || state.selection.ranges.length!==1)throw Error(t("请先保留一个光标或选区"))
      const range=state.selection.main
      const from=range.from,to=range.to
      if(from===to)throw Error(t("请先选择要修改的代码"))
      const context=selectionContext(state,from,to)
      setProposal(undefined);setAnswer("")
      const response=await store.suggest(doc.id,explain?"explain":"selection",{
        language:doc.language,instruction:explain?t("请解释选中代码的作用、输入和输出。"):instruction,
        ...context,related:relatedDefinitions(state,from,to,doc.language)
      })
      check()
      if(view.current?.state.doc!==state.doc || current().version!==doc.version || !view.current.state.selection.eq(state.selection))
        throw Error(t("文件内容或状态已变，请重新生成建议"))
      if(explain){setAnswer(response);return}
      let replacement=unfence(response)
      if(!replacement.trim() || replacement.includes("```"))throw Error(t("请缩小选区后重试"))
      if(!context.selected.endsWith("\n"))replacement=replacement.trimEnd()
      else if(!replacement.endsWith("\n"))replacement+=state.lineBreak
      if(replacement===context.selected){setStatus(t("代码没有变化"));return}
      setProposal({baseline:doc.text,version:doc.version,from,to,first:state.doc.lineAt(from).number,
        replacement,lines:scriptEditDiff(context.selected,replacement)})
    })
  }
  function replace(from:number,to:number,insert:string){
    const editor=view.current
    if(!editor || editor.composing || editor.state.sliceDoc()!==current().text)throw Error(t("脚本状态已改变，请重试"))
    store.checkpoint(doc.id)
    editor.dispatch({changes:{from,to,insert},selection:{anchor:from},annotations:isolateHistory.of("full"),userEvent:"input.aiEdit"})
    setProposal(undefined);setQuestion(undefined);setAnswer("")
  }
  function accept(execute:boolean){
    void perform(async()=>{
      if(!proposal || current().text!==proposal.baseline || current().version!==proposal.version ||
         (doc.path && (await store.disk(doc.id)).version!==proposal.version))
        throw Error(t("文件内容或状态已变，请重新生成建议"))
      check()
      if(current().text!==proposal.baseline)throw Error(t("脚本状态已改变，请重试"))
      replace(proposal.from,proposal.to,proposal.replacement)
      if(execute)await run()
    })
  }
  const actions:SelectionCommands={
    rewrite:()=>{setAnswer("");setStatus("");setError("");setQuestion("")},
    explain:()=>{setQuestion(undefined); request(true)},
    optimize:()=>{setQuestion(undefined); request(false,t("保持结果和接口不变，优化选中代码的可读性和效率。"))},
  }
  useLayoutEffect(()=>{
    commands.current=selection?.text.trim() && !busy && !proposal ? actions : null
    return ()=>{commands.current=null}
  })
  if(!selection && !proposal && !pending && !answer && !error && !status)return null
  const cancel=()=>setQuestion(undefined)
  return <>
    {selection?.text.trim() && view.current && !proposal && !busy &&
      <CodeSelectionActions view={view.current} editing={question!==undefined} dismiss={cancel}>
        {question===undefined ? <>
          <Button variant="ghost" size="sm" onClick={actions.rewrite}>{t("改写选区")}</Button>
          <Button variant="ghost" size="sm" onClick={actions.explain}>{t("解释代码")}</Button>
          <Button variant="ghost" size="sm" onClick={actions.optimize}>{t("优化选区")}</Button>
          {ask && <Button variant="ghost" size="sm" onClick={ask}>{t("添加到对话")}</Button>}
        </> : <form onSubmit={e=>{e.preventDefault();if(question.trim()){request();cancel()}}}>
          <input className="control" autoFocus value={question} onChange={e=>setQuestion(e.target.value)}
            placeholder={t("描述希望如何修改选中代码")}/>
          <Button variant="ghost" size="sm" onClick={()=>{cancel();view.current?.focus()}}>{t("取消")}</Button>
          <Button type="submit" size="sm" disabled={!question.trim()}>{t("生成建议")}</Button>
        </form>}
      </CodeSelectionActions>}
    <section className="studio-tools selection-review">
      {answer && <details open className="ce-answer"><summary>{t("代码说明")}</summary>{answer}</details>}
      {proposal && <div className="ce-review">
        <div className="code-editor-diff-lines">{proposal.lines.map((line,i)=><div key={i} className="code-editor-diff-line" data-kind={line.kind}>
          <span>{line.oldLine && line.oldLine+proposal.first-1}</span><span>{line.newLine && line.newLine+proposal.first-1}</span>
          <span>{line.kind==="add"?"+":line.kind==="del"?"−":" "}</span><code>{line.text}</code>
        </div>)}</div>
        <div className="ce-bar"><span>{t("审阅修改")}</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setProposal(undefined)}>{t("拒绝")}</Button>
          <Button size="sm" disabled={busy} onClick={()=>accept(false)}>{t("仅接受")}</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={()=>accept(true)}>{t("接受并运行")}</Button>
        </div>
      </div>}
      {error && <p className="ce-error" role="alert">{error}</p>}
      {pending && !doc.running && <p role="status">{t("处理中…")}</p>}
      {status && <p className="hint">{status}</p>}
    </section>
  </>
}

export function StepResults({step,links,blocked}:{step:AnalysisStep;links:ResultLinks;blocked:boolean}) {
  return <div className="ce-results">
    {!step.failed && <StepOutputs step={step} links={links}/>}
    <Dependencies step={step} links={links} blocked={blocked || step.failed || step.stale}/>
  </div>
}

function StepOutputs({step,links}:{step:AnalysisStep;links:ResultLinks}) {
  const read=links.conversation!.read
  const [files,setFiles]=useState<FileContent[]>([])
  useEffect(()=>{
    let live=true
    setFiles([])
    const paths=step.outputs.filter(p=>/\.(csv|tsv|png|jpe?g|svg|webp)$/i.test(p)).slice(0,3)
    void Promise.all(paths.map(p=>read(p).catch(()=>undefined))).then(list=>{
      if(live)setFiles(list.filter((v):v is FileContent=>!!v))
    })
    return ()=>{live=false}
  },[step.execution,read])
  if (!files.some(f=>f.kind==="table" || f.kind==="image")) return <p>{step.summary}</p>
  return <>{files.map((f,i)=>f.kind==="image" ? <img key={i} src={"data:"+f.mediaType+";base64,"+f.base64} alt={step.title}/> :
    f.kind==="table" ? <div key={i} className="table-scroll"><table className="data-table">
      <thead><tr>{f.table.columns.map((c,j)=><th key={j}>{c.name}</th>)}</tr></thead>
      <tbody>{f.table.rows.slice(0,8).map((row,k)=><tr key={k}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
    </table>{(f.table.rows.length>8||f.table.truncated) && <p className="hint">{t("仅展示部分数据")}</p>}</div> : null)}</>
}

function Dependencies({step,links,blocked}:{step:AnalysisStep;links:ResultLinks;blocked:boolean}){
  const {store,scope}=links
  const api=links.conversation!
  const [running,setRunning]=useState(false)
  const [error,setError]=useState("")
  const affected=new Set([step.execution])
  const pending=api.steps.filter(s=>{
    if(!s.stale || !s.dependencies.some(id=>affected.has(id)))return false
    affected.add(s.execution)
    return true
  })
  async function update(){
    setRunning(true);setError("")
    try{
      let steps=await api.refresh()
      for(const next of pending){
        const current=steps.find(s=>s.execution===next.execution)
        if(!current || current.script!==next.script || current.version!==next.version)
          throw Error(t("下游脚本已修改，请先核对并单独运行"))
        // An intermediate step can regenerate exactly the same data.
        if(!current.stale)continue
        if(steps.some(s=>current.dependencies.includes(s.execution) && (s.stale || s.failed)))
          throw Error(t("步骤未完成，已停止后续更新"))
        if(!api.active() || !next.script || !next.version)throw Error(t("请在当前对话空闲时操作"))
        const id=await store.openFile(scope,next.script,false)
        const doc=store.$documents.get()[id]
        if(!doc || doc.version!==next.version || doc.text!==doc.savedText || doc.running || doc.saving ||
          (await store.disk(id)).version!==next.version || store.$documents.get()[id]?.text!==doc.text)
          throw Error(t("下游脚本已修改，请先核对并单独运行"))
        if(!api.active())throw Error(t("请在当前对话空闲时操作"))
        await store.run(id,undefined,undefined,true)
        steps=await api.refresh()
        const updated=steps.find(s=>s.script===next.script)
        if(!updated || updated.execution===next.execution || updated.failed || updated.stale)
          throw Error(t("步骤未完成，已停止后续更新"))
        void interpretResult(api,updated)
      }
    }catch(e){setError(message(e))}finally{setRunning(false)}
  }
  if (!pending.length && !error && !running) return null
  return <div className="ce-deps">
    {pending.length>0 && <>
      <strong>{t("待更新")}</strong>
      {pending.map(s=><div key={s.execution}>{s.script??s.title}</div>)}
      <Button size="sm" disabled={blocked||running||pending.some(s=>!s.script || !s.version)} onClick={()=>void update()}>{running?t("正在更新步骤…"):t("更新受影响的步骤")}</Button>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>
}
