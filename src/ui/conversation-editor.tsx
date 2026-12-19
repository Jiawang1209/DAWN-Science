import { useEffect, useMemo, useRef, useState } from "react"
import { computed } from "nanostores"
import { useStore } from "@nanostores/react"
import type { EditorView } from "@codemirror/view"
import { isolateHistory } from "@codemirror/commands"
import { CodeInput, historyFor } from "./code-editor.js"
import { selectionContext, relatedDefinitions } from "./code-buffer.js"
import { scriptEditDiff, type ScriptDiffLine } from "./code-editor-ai.js"
import { unfence } from "./code-revisions.js"
import { smartRange } from "./code-intelligence.js"
import type { CodeDocument, CodeSelection } from "./state/code-editor.js"
import type { AnalysisStep, ConversationSource } from "./conversation-code.js"
import type { ResultLinks } from "./science-results.js"
import type { FileContent } from "./files.js"
import { KernelOutputRow } from "./kernel-output-row.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

type Props = {links:ResultLinks; entry:ConversationSource; close:()=>void}
type Proposal = {baseline:string;version:string|null;from:number;to:number;first:number;replacement:string;lines:ScriptDiffLine[]}
const message=(e:unknown)=>e instanceof Error ? e.message : String(e)

export default function ConversationEditor(props:Props) {
  const {entry,links:{store,scope}}=props
  const [id,setId]=useState<string>()
  const [error,setError]=useState("")
  const script=entry.step?.script
  useEffect(()=>{
    let live=true
    async function load(){
      try {
        const id=script ? await store.openFile(scope,script) : store.openSource(scope,entry.source,entry.code,entry.language)
        if(!live)return
        if(!store.$documents.get()[id])throw Error(t("脚本状态已改变，请重试"))
        setId(id)
      }catch(e){if(live)setError(message(e))}
    }
    void load()
    return ()=>{live=false}
  },[store,scope.key,script,entry.source])
  const doc=useStore(useMemo(()=>computed(store.$documents,docs=>id ? docs[id] : undefined),[id,store]))
  return doc ? <EditorBody {...props} doc={doc}/> :
    <p className="hint" role="status">{error || t("正在加载编辑器…")}</p>
}

function EditorBody({links,entry,close,doc}: Props & {doc:CodeDocument}) {
  const {store,scope}=links
  const api=links.conversation!
  const view=useRef<EditorView|null>(null)
  const complete=useRef<(()=>void)|null>(null)
  const wrap=useStore(store.$wordWrap)
  const versions=useStore(useMemo(()=>computed(store.$versions,v=>v[doc.id]),[store,doc.id]))
  const [history,setHistory]=useState(false)
  const [question,setQuestion]=useState<string>()
  const [answer,setAnswer]=useState("")
  const [proposal,setProposal]=useState<Proposal>()
  const [error,setError]=useState("")
  const [status,setStatus]=useState("")
  const [pending,setPending]=useState(false)
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const changed=doc.savedText!==undefined ? doc.text!==doc.savedText : doc.text!==entry.code
  const last=doc.lastRun
  const step=entry.step
  const cell=last?.cellId ? links.cellIndex?.get(last.cellId) : step?.latestRun && step.latestRun!==entry.cell?.runId
    ? links.cells?.find(c=>c.runId===step.latestRun) : entry.cell
  const selection=doc.selection && doc.selection.from!==doc.selection.to ? doc.selection : undefined
  const busy=doc.running||doc.saving||pending
  const stale=step?.stale || (step?.version && step.version!==doc.version) ||
    (last && !last.selection ? last.snapshot!==doc.text : changed)
  const current=()=>store.$documents.get()[doc.id]!
  function check() {
    if(!mounted.current || !api.active())throw Error(t("请在当前对话空闲时操作"))
  }
  async function perform(action:()=>Promise<void>){
    if(busy)return
    setPending(true);setError("");setStatus("")
    try {check(); await action()}catch(e){setError(message(e))}finally{setPending(false)}
  }
  async function save(){
    const d=current()
    if(d.path && d.text===d.savedText)return
    const filename=d.path ?? d.draftPath ?? ""
    if(!(d.language==="R"?/\.r$/i:/\.py$/i).test(filename))throw Error(t("请使用与代码语言一致的脚本扩展名"))
    await store.save(d.id,filename)
    setStatus(t("已保存脚本"))
  }
  async function run(range?:CodeSelection, persist=false){
    const before=current()
    if(!range && (persist || before.path))await save()
    check()
    const d=current()
    if(d.text!==before.text || (d.path && !range && (await store.disk(d.id)).version!==d.version))
      throw Error(t("文件内容或状态已变，请重新生成建议"))
    check()
    if(current().text!==d.text)throw Error(t("脚本状态已改变，请重试"))
    await store.run(d.id,range,undefined,true)
    await api.refresh()
    setStatus("")
  }
  function execute(mode?:"smart"|"all"){
    void perform(async()=>{
      const state=view.current?.state
      if(!state || (mode!=="all" && state.selection.ranges.length!==1))throw Error(t("请先保留一个光标或选区"))
      const smart=mode==="smart" ? smartRange(state,doc.language) : undefined
      await run(mode==="all"?undefined:smart?.range ?? selection)
      if(smart && view.current?.state.doc===state.doc)view.current.dispatch({selection:{anchor:smart.next},scrollIntoView:true})
    })
  }
  function request(explain=false){
    void perform(async()=>{
      const state=view.current?.state
      if(!state || state.selection.ranges.length!==1)throw Error(t("请先保留一个光标或选区"))
      const range=state.selection.main
      const from=range.from,to=range.to
      if(from===to)throw Error(t("请先选择要修改的代码"))
      const context=selectionContext(state,from,to)
      setProposal(undefined);setAnswer("")
      const response=await store.suggest(doc.id,explain?"explain":"selection",{
        language:doc.language,instruction:explain?t("请解释选中代码的作用、输入和输出。"):question?.trim(),
        ...context,related:relatedDefinitions(state,from,to,doc.language)
      })
      check()
      if(view.current?.state.doc!==state.doc || current().version!==doc.version)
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
    setProposal(undefined);setQuestion(undefined);setHistory(false);setAnswer("")
  }
  function accept(execute:boolean){
    void perform(async()=>{
      if(!proposal || current().text!==proposal.baseline || current().version!==proposal.version ||
         (doc.path && (await store.disk(doc.id)).version!==proposal.version))
        throw Error(t("文件内容或状态已变，请重新生成建议"))
      check()
      if(current().text!==proposal.baseline)throw Error(t("脚本状态已改变，请重试"))
      replace(proposal.from,proposal.to,proposal.replacement)
      if(execute)await run(undefined,true)
    })
  }
  const range=selection && ("L"+selection.fromLine+(selection.fromLine===selection.toLine?"":"–"+selection.toLine))
  return <div className="conversation-editor" onKeyDown={event=>event.stopPropagation()}>
    <div className="ce-bar">
      {doc.path ? <span className="ce-name" title={doc.path}>{step?.script ? doc.language : doc.path.split("/").pop()}</span> :
        <input className="control" aria-label={t("脚本保存路径")} value={doc.draftPath??""} onChange={e=>store.setDraftPath(doc.id,e.target.value)}/>}
      {changed && <span className="hint">{t("未保存")}</span>}
      <Button size="sm" variant="ghost" disabled={!versions?.length} onClick={()=>setHistory(!history)}>{t("版本记录")}</Button>
      <Button size="sm" variant="ghost" disabled={busy||!!doc.path&&!changed} onClick={()=>void perform(save)}>{t("保存")}</Button>
      {doc.running ? <Button size="sm" onClick={()=>void api.interrupt(doc.lastRun!.language).catch(e=>setError(message(e)))}>{t("中断")}</Button> :
        <Button size="sm" variant="primary" disabled={busy} onClick={()=>execute()}>{selection ? t("运行选区"):t("运行脚本")}</Button>}
      {entry.embedded && <Button size="sm" variant="ghost" onClick={close}>{t("折叠脚本")}</Button>}
    </div>
    {history && <div className="ce-history">{versions?.map((v,i)=><details key={i}>
      <summary>{new Date(v.at).toLocaleTimeString()} · {v.text.split("\n")[0]?.slice(0,60)}</summary>
      <pre>{v.text}</pre>
      <Button size="sm" disabled={busy} onClick={()=>void perform(async()=>replace(0,view.current!.state.doc.length,v.text))}>{t("恢复到草稿")}</Button>
    </details>)}</div>}
    <CodeInput document={doc} store={store} editor={view} control={complete} wordWrap={wrap} undoCache={historyFor(store)}
      report={msg=>setError(msg??"")} onRun={execute} onSave={()=>void perform(save)} interrupt={undefined}/>
    {selection && !proposal && <div className="ce-bar ce-selection">
      <span>{range}</span>
      <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setQuestion("")}>{t("AI 重写")}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={()=>request(true)}>{t("解释代码")}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setQuestion(t("保持结果和接口不变，优化选中代码的可读性和效率。"))}>{t("优化选区")}</Button>
    </div>}
    {selection && question!==undefined && !proposal && <form className="ce-bar" onSubmit={e=>{e.preventDefault();if(question.trim())request()}}>
      <input className="control" autoFocus value={question} onChange={e=>setQuestion(e.target.value)} placeholder={t("描述希望如何修改选中代码")} disabled={busy}/>
      <Button variant="ghost" size="sm" onClick={()=>setQuestion(undefined)}>{t("取消")}</Button>
      <Button type="submit" size="sm" disabled={!question.trim()||busy}>{t("生成建议")}</Button>
    </form>}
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
    {stale && <p className="ce-stale">{t("代码或输入已修改，结果待更新")}</p>}
    {!doc.running && <div className="ce-results">
      {step && !last?.selection && !step.failed && <>
        <p>{step.summary}</p>
        <StepOutputs step={step} links={links}/>
      </>}
      {cell && cell.outputs.length>0 && <details open={!step || last?.selection || cell.status==="error"}>
        <summary>{tf("{0} 内核输出", cell.language === "R" ? "R" : "Python")}</summary>
        {cell.outputs.map(item=><KernelOutputRow key={item.id} item={item} interrupted={!!cell.interrupted}/>)}
      </details>}
    </div>}
    {step && <Dependencies step={step} links={links} blocked={!!stale || busy || step.failed}/>}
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
        const id=await store.openFile(scope,next.script)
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
