import {Experiments} from './code-experiments.js'
import {DebugPanel} from './code-debug.js'
import {Inspect} from './code-inspect.js'
import { relatedDefinitions, selectionContext } from './code-buffer.js'
import { runtimeWarnings } from './code-analysis.js'
import { scriptBundle, type ProjectInput } from './code-bundle.js'
import { ProjectSearch, imports, identifiers } from './code-project.js'
import { recoverable, discardRecovery } from './code-recovery.js'
import { useLayoutEffect, useMemo, useImperativeHandle, useEffect, useRef, useState, type RefObject } from 'react'
import { useStore } from '@nanostores/react'
import type { EditorView } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { 关闭图标 } from './icons.js'
import { Button } from './primitives.js'
import { t, tf } from './i18n/index.js'
import { RevisionReview } from './code-editor-diff.js'
import type { DirectChange } from './code-direct-edit.js'
import { needsReview, reviewedRange, type ReviewRun, scriptEditDiff } from './code-editor-ai.js'
import { projectRevisions, scriptName, unfence, type PreparedRevision, type Revision } from './code-revisions.js'
import { missingName, nearNames, executionRange, kernelIssue, outline, type SymbolRange } from './code-navigation.js'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
import type { Cell } from '../protocol/notebook-cells.js'

type Tool = 'archive'|'debug'|'experiments'|'disk'|'inspect'|'definition'|'refs'|'files'|'imports'|'format'|'symbols' | 'selection' | 'project' | 'history' | 'inline' | 'repair'
type Preview = { target?: ReviewRun | undefined; range?: {from:number;to:number}; changes: PreparedRevision[]; sources: CodeDocument[]; title: string }

export type StudioActions = { bundle:()=>Promise<void>; review:(text:string,title:string)=>void; jump:(line:number)=>void; open: (tool: Tool) => void; run: (kind: 'line' | 'function' | 'section') => void }

export function StudioTools({ autoRepairing, commit, cells, navigate, actions, store, doc, docs, editor, cell, inline, auto, setAuto, report }: {
  autoRepairing: boolean
  commit: (change: DirectChange) => void
  cells:readonly Cell[]
  navigate:(id:string,line:number)=>void
  actions: RefObject<StudioActions | null>
  store: CodeEditorStore; doc: CodeDocument; docs: CodeDocument[]; editor: RefObject<EditorView | null>
  cell: Cell | undefined; inline: () => void; auto: boolean; setAuto: (value: boolean) => void
  report: (message: string | undefined) => void
}) {
  const [refs,setRefs]=useState<ReturnType<typeof identifiers>>([])
  const [chosenRefs,setChosenRefs]=useState<number[]>([])
  const [tool, setTool] = useState<Tool>()
  const [instruction, setInstruction] = useState('')
  const [chosen, setChosen] = useState([doc.id])
  const [recovered, setRecovered] = useState<Awaited<ReturnType<typeof recoverable>>>([])
  useEffect(() => {
    if (tool !== 'history' || typeof indexedDB === 'undefined' || doc.scope.owner.connectionId) return
    let live = true
    void recoverable(doc.scope.key).then(rows=>{if(live)setRecovered(rows)}).catch(e=>{if(live)fail(e)})
    return () => { live=false }
  }, [tool,doc.scope.key])
  const [preview, setPreview] = useState<Preview>()
  const [symbols, setSymbols] = useState<SymbolRange[]>([])
  const [busy, setBusy] = useState(false)
  const [anchor,setAnchor]=useState<{left:number;top:number;width:number}>()
  useEffect(()=>{
    if(tool!=='selection')return
    const view=editor.current
    if(!view)return
    const place=()=>{
      const rect=view.dom.getBoundingClientRect()
      if(!rect.width)return
      const pos=view.coordsAtPos(view.state.selection.main.head)
      const width=Math.min(480,rect.width)
      setAnchor({left:Math.min(rect.right-width,Math.max(rect.left,pos?.left??rect.left)),width,
        top:Math.max(rect.top,Math.min(rect.bottom-175,(pos?.bottom??rect.top)+4))})
    }
    place()
    const observer=new ResizeObserver(place)
    observer.observe(view.dom)
    window.addEventListener('resize',place)
    view.scrollDOM.addEventListener('scroll',place)
    return ()=>{observer.disconnect();window.removeEventListener('resize',place);view.scrollDOM.removeEventListener('scroll',place)}
  },[tool,editor,doc.selection])
  const [partial,setPartial]=useState('')
  const cancel=useRef<()=>void>(()=>{})
  function stop(){
    token.current++
    cancel.current()
    setPartial('')
    setBusy(false)
  }
  const token = useRef(0)
  const runs=useStore(store.$runs).filter(r=>r.id===doc.id)
  const versions = useStore(store.$versions)[doc.id] ?? []
  const warnings = useMemo(() => runtimeWarnings(doc, cell), [doc.lastRun, doc.text, doc.language, cell])
  const error = kernelIssue(doc, cell)
  const issue = error ?? (warnings.length ? { message: warnings.join('\n'), line: undefined } : undefined)
  const outputId = error ? cell?.outputs.find(o => o.output.kind === 'error')?.id : cell?.outputs.findLast(o => o.output.kind === 'stream' && o.output.stream === 'stderr')?.id
  const [hints,setHints]=useState<string[]>([])
  useEffect(()=>{
    let live=true
    setHints([])
    const msg=issue?.message
    if(msg && missingName(msg))void store.objects(doc.id).then(rows=>{
      if(live)setHints(nearNames(msg,rows))
    })
    return ()=>{live=false}
  },[issue?.message,doc.id,doc.running,cell?.id,store])
  function sectionStatus(s:SymbolRange){
    if(s.kind!=='section')return ''
    const match=(r:NonNullable<CodeDocument['lastRun']>)=>r.selection&&r.firstLine===s.line+1
    if(doc.running&&doc.lastRun&&match(doc.lastRun))return ' …'
    const run=runs.find(match)
    if(!run)return ''
    if(run.snapshot!==doc.text)return ' · '+t("历史稿")
    const result=cells.find(c=>c.id===run.cellId)
    return ' · '+(run.error?'×':result?.status??'–')+' · '+run.elapsedMs+' ms'
  }
  const selected = !!doc.selection?.text
  useEffect(() => () => { token.current++;cancel.current() }, [])
  useEffect(() => { if (tool === 'symbols'||tool==='refs') setTool(undefined) }, [doc.text])
  function fail(e: unknown) { report(e instanceof Error ? e.message : String(e)) }
  function open(which: Tool) {
    stop()
    setInputs([])
    if (tool !== which) setInstruction('')
    setBusy(false)
    report(undefined)
    const state=editor.current?.state
    if(which==='disk'&&doc.path){
      const ticket=token.current
      void store.disk(doc.id).then(r=>{if(token.current===ticket)review(r.text,t("对比磁盘版本"))}).catch(fail)
      return
    }
    if(state && which==='format' && store.formatScript && doc.scope.sessionId && (doc.language==='R'||doc.language==='python')){
      const ticket=token.current
      setTool(undefined)
      report(t("正在调用本机格式化器…"))
      void store.formatScript(doc.scope.sessionId,doc.language,doc.text).then(text=>{
        if(ticket!==token.current) return
        report(undefined)
        if(editor.current?.state.doc!==state.doc) throw new Error(t("文件内容或状态已变，请重新生成建议"))
        review(text,t("规范排版"))
      }).catch(e=>{if(ticket===token.current) fail(e)})
      return
    }
    if(state) try{
      if(which==='imports'){review(imports(state,doc.language),t("导入建议"));return}
      if(which==='refs'||which==='definition'){
        const pos=state.selection.main.head
        const all=identifiers(state,doc.language)
        const current=all.find(n=>n.from<=pos && pos<=n.to)
        if(!current) throw new Error(t("请把光标放到变量名或函数名上"))
        if(which==='definition'){
          const defs=outline(state,doc.language).filter(n=>n.name===current.name)
          const target=defs.filter(n=>n.line<=current.line).at(-1)??defs[0]
          if(target){jump(target.line);return}
          throw new Error(t("当前稿未找到此定义"))
        }
        const hits=all.filter(n=>n.name===current.name)
        if(hits.indexOf(current)>=200) hits.unshift(...hits.splice(hits.indexOf(current),1))
        setRefs(hits)
        setChosenRefs([current.from])
      }
    } catch(e){fail(e);return}
    if (which === 'symbols' && editor.current) {
      try { setSymbols(outline(editor.current.state, doc.language)) } catch (e) { fail(e); return }
    }
    setTool(tool === which ? undefined : which)
  }
  function jump(line: number) {
    const view = editor.current
    if (!view || line > view.state.doc.lines) return
    view.dispatch({ selection: { anchor: view.state.doc.line(line).from }, scrollIntoView: true })
    view.focus()
    setTool(undefined)
  }
  async function run(kind: 'line' | 'function' | 'section') {
    if (!editor.current) return
    report(undefined)
    try { await store.run(doc.id, executionRange(editor.current.state, doc.language, kind)) }
    catch (error) { if (store.current(doc.scope.key)?.id === doc.id) fail(error) }
  }
  const sources = docs.filter(d => chosen.includes(d.id))
  const filePicker = useRef<HTMLInputElement>(null)
  const [inputs, setInputs] = useState<ProjectInput[]>([])
  const [packing, setPacking] = useState(false)
  async function bundle(project = false) {
    if (packing) return
    setPacking(true)
    const ticket = token.current
    try {
      const bytes = await scriptBundle(doc,runs,cells,project ? {
        sessionId:doc.scope.sessionId!, inputs, environment:store.environment,
      } : undefined)
      if (project && ticket !== token.current) return
      if (project && store.current(doc.scope.key)?.text !== doc.text) throw Error(t("文件内容或状态已变，请重新生成建议"))
      downloadBlob(new Blob([bytes.buffer as ArrayBuffer], {type:'application/zip'}), (project ? 'dawn-project-' : 'dawn-script-') + Date.now() + '.zip')
      if (project) { setInputs([]); setTool(undefined) }
    } catch (e) { fail(e) }
    finally { setPacking(false) }
  }
  function download(text: string, at: number) {
    downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), at + '-' + scriptName(doc, docs.indexOf(doc)))
  }
  function downloadBlob(blob:Blob, name:string) {
    const anchor = document.createElement('a')
    const url = URL.createObjectURL(blob)
    anchor.href = url
    anchor.download = name
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
  async function compareFile(file: File) {
    const next = ++token.current
    try {
      if (file.size > 1024 * 1024) throw new Error()
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
      if (text.includes('\0')) throw new Error()
      if (next === token.current) {
        try { review(text, t("对比历史草稿")) } catch (e) { fail(e) }
      }
    } catch { if (next === token.current) report(t("请选择不超过 1 MiB 的 UTF-8 脚本")) }
  }
  function review(after: string, title: string, target?: ReviewRun) {
    if (doc.text === after) throw new Error(t("代码没有变化"))
    const lines = scriptEditDiff(doc.text, after)
    setPreview({ target, sources: [doc], changes: [{ lines, id: doc.id, before: doc.text, after, label: doc.path ?? scriptName(doc, docs.indexOf(doc)) }], title })
  }
  async function generate(mode = tool, requirement = instruction) {
    const ticket = ++token.current
    const view = editor.current
    if (!view || busy) return
    setBusy(true)
    const id=crypto.randomUUID()
    let pending=false
    const poll=setInterval(()=>{
      if(!store.progress||!doc.scope.sessionId||pending)return
      pending=true
      void store.progress(doc.scope.sessionId,id,false).then(r=>{if(ticket===token.current&&r.text)setPartial(r.text)}).catch(()=>{}).finally(()=>{pending=false})
    },180)
    cancel.current=()=>{
      clearInterval(poll)
      if(doc.scope.sessionId)void store.progress?.(doc.scope.sessionId,id,true).catch(()=>{})
      cancel.current=()=>{}
    }
    report(undefined)
    try {
      if (mode === 'project') {
        const files = sources.map((d, id) => ({ id, name: scriptName(d, docs.indexOf(d)), language: d.language, text: d.text }))
        const raw = await store.suggest(doc.id, 'project', { instruction, files },id)
        if (ticket !== token.current) return
        const changes = projectRevisions(raw, sources)
        if (!changes.length) throw new Error(t("代码没有变化"))
        setPreview({ sources, changes, title: t("审阅多文件变更") })
      } else {
        const repair = mode === 'repair'
        if (repair && !issue) return
        const state = view.state
        const selection = state.selection.main
        if (!repair && state.selection.ranges.length!==1) throw new Error(t("请先保留一个光标或选区"))
        if (!repair && selection.empty) throw new Error(t("请先选择要修改的代码"))
        const from = repair ? 0 : selection.from, to = repair ? state.doc.length : selection.to
        const raw = await store.suggest(doc.id, 'selection', {
          language: doc.language, instruction: repair ? requirement || 'Correct this kernel error or warning and return the complete script. Preserve the analysis intent. Do not suppress warnings or silently drop data.' : requirement,
          ...selectionContext(state,from,to),
          ...(repair?{}:{related:relatedDefinitions(state,from,to,doc.language)}),
          ...(repair ? { diagnostic: issue?.message, line: issue?.line, executed: doc.lastRun?.selection ? doc.lastRun.code : undefined } : {}),
        },id)
        if (ticket !== token.current) return
        if (repair && (store.current(doc.scope.key)?.id !== doc.id || store.current(doc.scope.key)?.lastRun !== doc.lastRun))
          throw new Error(t("文件内容或状态已变，请重新生成建议"))
        if (view.state.doc !== state.doc) throw new Error(t("文件内容或状态已变，请重新生成建议"))
        const fence = raw.trim().match(/^```([^\n]*)\n/)
        const ambiguous = raw.includes('```') && (!fence || !raw.trim().endsWith('```') ||
          unfence(raw).includes('```') || (fence[1]!.trim() && fence[1]!.trim().toLowerCase() !== doc.language.toLowerCase()))
        let fragment = unfence(raw).replace(/\r\n/g, '\n')
        if (!fragment.trim()) throw new Error(t("没有可插入的代码"))
        const trailing = state.sliceDoc(from, to).endsWith('\n')
        if (trailing && !fragment.endsWith('\n')) fragment += '\n'
        if (!trailing && fragment.endsWith('\n')) fragment = fragment.slice(0, -1)
        const replacement = fragment.replace(/\n/g, state.lineBreak)
        const finish = (change: DirectChange) => {
          commit(change)
          setInstruction('')
          setTool(undefined)
          view.focus()
        }
        // A large unchanged prefix must not exhaust the whole-file diff budget.
        if (!repair && (state.doc.lines > 9000 || state.doc.length > 250000)) {
          const before = state.sliceDoc(from, to)
          if (before === replacement) throw new Error(t("代码没有变化"))
          const label = (doc.path ?? scriptName(doc, docs.indexOf(doc))) + ' · L' +
            state.doc.lineAt(from).number + '–' + state.doc.lineAt(Math.max(from,to-1)).number
          const lines = scriptEditDiff(before, replacement)
          if (!ambiguous && !needsReview(lines)) return finish({ after: replacement, range: {from, to}, lines })
          setPreview({ sources: [doc], range: {from, to}, title: t("审阅编辑建议"),
            changes: [{id:doc.id, label, before, after:replacement, lines}] })
        } else {
          const after = state.sliceDoc(0, from) + replacement + state.sliceDoc(to)
          const last = doc.lastRun
          let target: ReviewRun | undefined
          if (doc.scope.kind === 'native' && doc.scope.sessionId && (doc.language === 'python' || doc.language === 'R')) {
            if (!repair) target = reviewedRange(doc.text, after, from, state.sliceDoc(from, to))
            else if (last?.selection) target = reviewedRange(doc.text, after, last.from, last.code)
            else if (last) target = 'all'
          }
          if (after === doc.text) throw new Error(t("代码没有变化"))
          const lines = scriptEditDiff(doc.text, after)
          if (!ambiguous && !needsReview(lines) && !(repair && last?.selection && !target)) return finish({ after, lines, target })
          setPreview({ target, title: t("审阅编辑建议"), sources: [doc],
            changes: [{ lines, id: doc.id, before: doc.text, after, label: doc.path ?? scriptName(doc, docs.indexOf(doc)) }] })
        }
      }
    } catch (error) { if (ticket === token.current) fail(error) }
    finally { clearInterval(poll);if (ticket === token.current){cancel.current=()=>{};setPartial('');setBusy(false)} }
  }
  function rename(){
    try{
      const state=editor.current!.state
      const valid=doc.language==='R'?/^(?:[\p{L}]|\.(?!\d))[\p{L}\d_.]*$/u:/^[\p{L}_][\p{L}_\d]*$/u
      if(!valid.test(instruction) || identifiers(state,doc.language).some(n=>n.name===instruction) ||
        /^(?:def|class|import|from|return|function|for|in|if|else|while|try|except|with|None|True|False|and|or|not|as|break|continue|pass|del|global|nonlocal|lambda|yield|async|await|assert|finally|is|raise|repeat|next|TRUE|FALSE|NULL|Inf|NaN|NA)$/.test(instruction))
        throw new Error(t("请用合法且未占用的名称"))
      if(state.sliceDoc()!==doc.text) throw new Error(t("文件内容或状态已变，请重新生成建议"))
      const changes=refs.filter(n=>chosenRefs.includes(n.from)).map(n=>({from:n.from,to:n.to,insert:instruction}))
      review(state.update({changes}).state.sliceDoc(),t("符号引用"))
    }catch(e){fail(e)}
  }
  function apply(changes: Revision[], target?: ReviewRun) {
    if (!preview) return
    if (preview.sources.length === 1 && preview.sources[0]?.id === doc.id) {
      const view = editor.current, change = changes[0]!
      if (!view || view.composing || doc.saving || doc.running || view.state.sliceDoc() !== preview.sources[0].text || doc.path !== preview.sources[0].path || doc.draftPath !== preview.sources[0].draftPath)
        throw new Error(t("文件内容或状态已变，请重新生成建议"))
      if (target && (store.current(doc.scope.key)?.id !== doc.id || doc.lastRun !== preview.sources[0].lastRun || doc.language !== preview.sources[0].language))
        throw new Error(t("文件内容或状态已变，请重新生成建议"))
      store.checkpoint(doc.id)
      view.dispatch({ changes: { from: preview.range?.from ?? 0, to: preview.range?.to ?? view.state.doc.length, insert: change.after }, annotations: isolateHistory.of('full'), userEvent: 'input.aiEdit' })
      if (target) {
        if (store.current(doc.scope.key)?.text !== change.after) throw new Error(t("文件内容或状态已变，请重新生成建议"))
        void store.run(doc.id, target === 'all' ? undefined : target).catch(e => {
          if (store.current(doc.scope.key)?.id === doc.id) fail(e)
        })
      }
    } else store.applyBatch(doc.scope.key, preview.sources, changes)
    setTool(undefined)
    setInstruction('')
    report(undefined)
  }
  useImperativeHandle(actions, () => ({ open, run, review, jump, bundle }))
  useLayoutEffect(() => {
    if (!issue || !cell || !outputId || cell.status === 'running' || cell.interrupted || cell.orphan ||
        !cell.languageKnown || cell.language !== doc.language || cell.language !== doc.lastRun?.language ||
        cell.code !== doc.lastRun.code || doc.running || autoRepairing) return
    const action = {
      scope: doc.scope.key, cellId: cell.id, outputId, warnings, hints, line: issue.line,
      busy: busy && tool === 'repair', disabled: busy || doc.saving || !!preview,
      repair(custom: boolean) {
        const current = store.current(doc.scope.key)
        if (store.$diagnostic.get() !== action || action.disabled || current?.id !== doc.id ||
            current.lastRun !== doc.lastRun || current.text !== doc.text || current.running || current.saving ||
            editor.current?.state.sliceDoc() !== doc.text) return
        if (custom) { open('repair'); return }
        setTool('repair')
        setInstruction('')
        void generate('repair', '')
      },
      stop,
    }
    store.$diagnostic.set(action)
    return () => { if (store.$diagnostic.get() === action) store.$diagnostic.set(undefined) }
  }, [store, doc, cell, outputId, warnings, hints, busy, tool, preview, autoRepairing])
  if ((!tool || (tool === 'repair' && (!issue || busy))) && !preview) return null
  return <div className={tool==='selection'&&anchor?'studio-tools studio-floating':'studio-tools'} style={tool==='selection'?anchor:undefined}>
    {tool && !preview ? <Button className="studio-dismiss" size="icon" variant="ghost" aria-label={t("关闭编程工具")} onClick={() => open(tool)}><关闭图标 /></Button> : null}
    {tool === 'archive' && <div className="studio-list">
      <span>{t("仅附所选文件的当前副本。分享前请检查数据和脚本。")}</span>
      <div className="studio-row">
        <Button size="sm" disabled={packing} onClick={()=>filePicker.current?.click()}>{t("选择项目附件")}</Button>
        <input hidden ref={filePicker} className="control" type="file" multiple disabled={packing} aria-label={t("选择项目附件")}
          onChange={e => {
            const added = Array.from(e.currentTarget.files ?? [], file => ({path:file.name,file}))
            setInputs(old => [...old,...added])
            e.currentTarget.value = ''
          }} />
        <Button size="sm" disabled={packing} onClick={()=>void bundle(true)}>{packing ? t("正在打包…") : t("生成项目包")}</Button>
      </div>
      {inputs.map(({path,file},index) => <div className="studio-row" key={index}>
        <span>{file.name}</span>
        <input className="control" aria-label={t("包内相对路径")} disabled={packing} value={path}
          onChange={e=>setInputs(inputs.map((v,i)=>i===index ? {...v,path:e.target.value} : v))} />
        <Button size="sm" disabled={packing} onClick={()=>setInputs(inputs.filter((_,i)=>i!==index))}>{t("移出项目包")}</Button>
      </div>)}
    </div>}
    {tool==='experiments'?<Experiments key={doc.id} doc={doc} cells={cells} runs={runs} store={store}/>:null}
    {tool==='debug'?<DebugPanel key={doc.id} doc={doc} store={store} editor={editor}/>:null}
    {tool==='inspect'?<Inspect key={doc.id} doc={doc} docs={docs} store={store} editor={editor} go={(id,line)=>{setTool(undefined);navigate(id,line)}} review={(sources,changes)=>setPreview({sources,changes,title:t("检查跨文件改名")})}/>:null}
    {tool==='files'?<ProjectSearch doc={doc} docs={docs} store={store} fail={fail} go={(id,line)=>{setTool(undefined);navigate(id,line)}}/>:null}
    {tool==='refs'?<>
      <div className="studio-row">
        <input className="control" placeholder={t("新名称")} value={instruction} onChange={e=>setInstruction(e.target.value)}/>
        <Button size="sm" disabled={!chosenRefs.length||!instruction} onClick={rename}>{t("预览换名")}</Button>
      </div>
      <div className="studio-list">
        <span>{t("仅当前稿内同名项，请核对作用域后逐项勾选")}</span>
        {refs.slice(0,200).map(n=><div className="studio-row" key={n.from}>
          <input type="checkbox" aria-label={n.name+' L'+n.line+' @'+n.from} checked={chosenRefs.includes(n.from)} onChange={e=>setChosenRefs(e.target.checked?[...chosenRefs,n.from]:chosenRefs.filter(p=>p!==n.from))}/>
          <Button size="sm" variant="ghost" onClick={()=>jump(n.line)}>L{n.line} · {editor.current && n.line<=editor.current.state.doc.lines?editor.current.state.doc.line(n.line).text.slice(0,120):null}</Button>
        </div>)}
        {refs.length>200?t("只展示部分匹配，部分文件可能已跳过"):null}
      </div>
    </>:null}
    {tool === 'symbols' ? <div className="studio-list">
      {!symbols.length ? t("未找到函数、变量或代码段") : symbols.map((s, i) =>
        <Button size="sm" variant="ghost" key={i} onClick={() => jump(s.line)}>L{s.line} · {s.kind === 'function' ? 'ƒ ' : ''}{s.name}{sectionStatus(s)}</Button>)}
    </div> : null}
    {tool === 'history' ? <div className="studio-list">
      <Button size="sm" onClick={() => store.checkpoint(doc.id)}>{t("记录当前版本")}</Button>
      <Button size="sm" variant="ghost" onClick={() => download(doc.text, Date.now())}>{t("导出当前草稿")}</Button>
      <span>{t("仅本次窗口，最多保留 20 版")}</span>
      <label>{t("从文件对比")}
        <input type="file" className="control" onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void compareFile(file)
        }} />
      </label>
      {recovered.length ? <span>{t("本机恢复副本 · 保留 7 天")}</span> : null}
      {recovered.map(r => <div className="studio-row" key={r.key}>
        <span>{r.name} · {new Date(r.at).toLocaleString()}</span>
        <Button size="sm" variant="ghost" disabled={r.text===doc.text} onClick={()=>{
          try { review(r.text, t("对比恢复副本")) } catch (e) { fail(e) }
        }}>{t("对比恢复副本")}</Button>
        <Button size="sm" onClick={() => {
          const id = store.openSource(doc.scope,crypto.randomUUID(),r.text,r.language)
          store.activate(doc.scope.key,id)
        }}>{t("恢复为新草稿")}</Button>
        <Button size="sm" variant="ghost" onClick={() => void discardRecovery(r.key).then(()=>setRecovered(rows=>rows.filter(x=>x.key!==r.key))).catch(fail)}>{t("移除恢复副本")}</Button>
      </div>)}
      {versions.map((v, i) => <div className="studio-row" key={i}>
        <Button size="sm" variant="ghost" onClick={() => download(v.text, v.at)}>{t("导出此版")}</Button>
        <Button size="sm" variant="ghost" disabled={v.text === doc.text} onClick={() => {
        try { review(v.text, t("对比历史草稿")) } catch (e) { fail(e) }
      }}>{new Date(v.at).toLocaleTimeString()} · {v.text.length} · {v.text.trim().slice(0, 48)}</Button></div>)}
    </div> : null}
    {tool === 'inline' ? <div className="studio-row">
      <span>{t("当前模型将收到光标附近代码，可能计费。Tab 接受，Esc 取消。")}</span>
      <label>
          <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />{t("输入停顿后自动预测")}</label>
      <Button size="sm" onClick={inline}>{t("预测一次")}</Button>
    </div> : null}
    {tool === 'selection' || tool === 'project' || (tool === 'repair' && issue) ? <>
      {tool === 'project' ? <div className="studio-list">{docs.map((d, i) =>
        <label key={d.id}>
          <input type="checkbox" checked={chosen.includes(d.id)} onChange={e =>
          setChosen(e.target.checked ? [...chosen, d.id] : chosen.filter(id => id !== d.id))} />{d.path ?? scriptName(d, i)}</label>)}</div> : null}
      <p className="hint">{tool === 'project' ? t("将向当前模型发送勾选的完整草稿") : tool === 'repair' ? t("将向当前模型发送完整草稿与报错") : t("发送选区、两侧各最多 4,000 字符和相关定义，只替换选区")}</p>
      <div className="studio-row">
        <input className="control" autoFocus onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Enter'&&(instruction.trim()||tool==='repair')&&!busy&&!doc.running&&!doc.saving){e.preventDefault();void generate()}
          if(e.key==='Escape'){if(busy)stop();else open(tool);editor.current?.focus()}
        }} aria-label={t("代码要求")} placeholder={tool === 'repair' ? t("补充要求（可选），回车请求修复") : t("代码要求")} value={instruction} onChange={e => setInstruction(e.target.value)} />
        <Button size="sm" variant="primary" onClick={() => void generate()} disabled={busy || doc.running || doc.saving ||
          (tool !== 'repair' && !instruction.trim()) || (tool === 'selection' && !selected) || (tool === 'project' && !sources.length)}>
          {busy ? t("正在生成建议…") : tool === 'repair' ? t("直接修复") : tool === 'selection' ? t("直接改写") : t("请求代码建议")}
        </Button>
        {busy?<Button size="sm" onClick={stop}>{t("终止建议")}</Button>:null}
      </div>
    </> : null}
    {busy&&partial?<pre className="code-object-preview">{partial}</pre>:null}
    {preview ? <RevisionReview {...preview} close={() => setPreview(undefined)} apply={apply} /> : null}
  </div>
}
