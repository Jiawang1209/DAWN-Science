import { EditorMenu } from "./editor-menu.js"
import type { SelectionCommands } from "./code-selection-actions.js"
import { SelectionReview, StepResults } from "./editor-analysis.js"
import { ConfirmDialog, type ConfirmRequest } from './confirm.js'
import { AnalysisMemory } from './analysis-memory.js'
import { AutoRepair } from './code-auto-repair.js'
import { environmentSummary } from './science-context.js'
import { EnvironmentDock, type DockTab } from './code-environment.js'
import { updateBuffer } from './code-buffer.js'
import {displayGuides} from './code-display.js'
import {Commands} from './code-commands.js'
import {foldAll,unfoldAll} from '@codemirror/language'
import { intelligence, smartRange } from './code-intelligence.js'
import { CodeContext } from './code-context-menu.js'
import { StudioTools, type StudioActions } from './code-studio.js'
import { inlineExtension, requestInline } from './code-inline.js'
import { scriptName } from './code-revisions.js'
import { kernelIssue } from './code-navigation.js'
import { useMemo, useLayoutEffect, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useStore } from '@nanostores/react'
import { countColumn, Compartment, EditorSelection, EditorState } from '@codemirror/state'
import { EditorView, Decoration, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab, isolateHistory } from '@codemirror/commands'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { selectNextOccurrence, gotoLine, highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { codeHighlighting, codeLanguage, tidyCodeIndentation } from './code-editor-extensions.js'
import { codeCompletion } from './code-editor-completion.js'
import { Button, EmptyState, Loader } from './primitives.js'
import { 下拉图标, 关闭图标, 代码文件图标 } from './icons.js'
import { isFontCacheNotice, KernelOutputRow } from './kernel-output-row.js'
import { contextDraft } from './science-context.js'
import { KernelPlotGallery } from './kernel-plot-gallery.js'
import { isKernelPlotOutput } from './kernel-plot-model.js'
import { hasScriptEditContext } from './code-editor-ai.js'
import type { ReviewRun } from './code-editor-ai.js'
import { useDirectEdit } from './code-direct-edit.js'
import { AppliedDiff, CodeEditorDiff } from './code-editor-diff.js'
import { $lang, t, tf } from './i18n/index.js'
import type { Cell } from '../protocol/notebook-cells.js'
import { interpretResult } from "./conversation-code.js"
import { matchesScript, type CodeDocument, type CodeEditorStore } from './state/code-editor.js'

// Only keep undo state for the most recent tabs in this editor window.
type UndoCache = Map<string, { text: string; history: unknown; scroll: ReturnType<EditorView['scrollSnapshot']>; revision: number; selection: EditorSelection }>
// The store outlives the dock panel. Never share history between workbenches.
const lastLayout = new WeakMap<CodeEditorStore, {
  scopeKey: string
  pair: [string, string] | undefined
  pins: string[]
  order: string[]
  hidden: string[]
  zoom: number
}>()
const histories = new WeakMap<CodeEditorStore, UndoCache>()
function historyFor(store: CodeEditorStore) {
  let cache = histories.get(store)
  if (!cache) { cache = new Map(); histories.set(store, cache) }
  return cache
}
function CodeInput({ document, store, wordWrap, onSave, onRun, interrupt, editor, control, auto, report, errorLine, added, undoCache }: {
  undoCache: UndoCache
  control?: RefObject<(() => void) | null>
  auto?: boolean
  report?: (message: string | undefined) => void
  added?: number[] | undefined
  errorLine?: number | undefined
  document: CodeDocument; store: CodeEditorStore; wordWrap: boolean; onSave: () => void; onRun: (mode?: 'smart'|'all') => void; interrupt: (() => void) | undefined; editor: RefObject<EditorView | null>
}) {
  const host = useRef<HTMLDivElement>(null)
  const wrapping = useRef(new Compartment())
  const guides = useRef(new Compartment())
  const diagnostic = useRef(new Compartment())
  const config = useRef({ auto, report })
  config.current = { auto, report }
  const callbacks = useRef({ onSave, onRun, interrupt }); callbacks.current = { onSave, onRun, interrupt }
  useLayoutEffect(() => {
    if (!host.current) return
    const language = codeLanguage(document.language)
    const selection = document.selection
    const cached = undoCache.get(document.id)
    const restore = cached && cached.revision === (document.reloadRevision ?? 0) && cached.text === document.text ? cached : undefined
    let epoch = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let pending = false
    const cancel = () => { epoch++; clearTimeout(timer) }
    const predict = async (automatic = false) => {
      cancel()
      if (automatic && (!config.current.auto || pending || !view.hasFocus)) return
      if (!automatic) view.focus()
      const ticket = epoch
      pending = true
      try {
        await requestInline(view, document.language, payload => store.suggest(document.id, 'inline', payload), () => epoch === ticket && (!automatic || !!config.current.auto))
      } catch (error) {
        if (epoch === ticket) config.current.report?.(error instanceof Error ? error.message : String(error))
      } finally { pending = false }
    }
    if (control) control.current = () => void predict()
    let buffer=document.text
    const load = (symbol?:string) => store.objects(document.id,symbol)
    const view = new EditorView({ parent: host.current,
      ...(restore ? { scrollTo: restore.scroll } : {}),
      state: EditorState.create({
      doc: document.text,
      ...(selection ? { selection: restore && restore.selection.main.from === selection.from && restore.selection.main.to === selection.to
        ? restore.selection : EditorSelection.range(selection.from, selection.to) } : {}),
      extensions: [
        EditorState.phrases.of($lang.get() === 'zh' ? {
          Find: '查找', Replace: '替换为', next: '下一个', previous: '上一个', all: '全选',
          'match case': '区分大小写', regexp: '正则', 'by word': '全词',
          replace: '替换', 'replace all': '全部替换', close: '关闭', 'Go to line': '跳转到行', go: '跳转',
        } : {}),
        ...(restore ? [historyField.init(() => restore.history)] : []),
        diagnostic.current.of([]),guides.current.of([]),
        ...(control && document.scope.kind === 'native' ? [inlineExtension(() => void predict(), cancel)] : []),
        wrapping.current.of(wordWrap ? EditorView.lineWrapping : []),
        EditorState.lineSeparator.of(document.text.includes('\r\n') ? '\r\n' : '\n'),
        indentUnit.of(document.language === 'R' ? '  ' : '    '),
        EditorState.tabSize.of(document.language === 'R' ? 2 : 4),
        EditorState.allowMultipleSelections.of(true), lineNumbers({
          domEventHandlers: { mousedown(view, block, event) {
            const mouse = event as MouseEvent
            if (mouse.button !== 0 || mouse.ctrlKey || mouse.metaKey || mouse.altKey) return false
            const line = view.state.doc.lineAt(block.from)
            const anchor = mouse.shiftKey ? view.state.selection.main.anchor : line.from
            view.focus()
            view.dispatch({selection: {anchor, head: anchor > line.to ? line.from : line.to}, userEvent: 'select.pointer'})
            return true
          } },
        }), history(), drawSelection(), highlightActiveLine(), highlightActiveLineGutter(),
        bracketMatching(), closeBrackets(), foldGutter(), indentOnInput(), highlightSelectionMatches(),
        syntaxHighlighting(codeHighlighting), language, codeCompletion(document.language, load), intelligence(document.language, load),
        EditorView.contentAttributes.of({ role: 'textbox', 'aria-label': t("脚本代码编辑器"), 'aria-multiline': 'true', spellcheck: 'false' }),
        keymap.of([
          { key:'Mod-d', run:selectNextOccurrence },
          { key: 'Mod-s', run: () => { if (!view.composing) callbacks.current.onSave(); return true } },
          { key: 'Shift-Enter', run: () => { if (!view.composing) callbacks.current.onRun('smart'); return true } },
          { key: 'Mod-Shift-Enter', run: () => { if (!view.composing) callbacks.current.onRun('all'); return true } },
          { key: 'Escape', run: () => {
            if (!callbacks.current.interrupt || view.composing || view.dom.querySelector('.cm-panel') || !view.state.selection.main.empty) return false
            callbacks.current.interrupt(); return true
          } },
          { key: 'Mod-Enter', run: () => { if (!view.composing) callbacks.current.onRun(); return true } },
          { key: 'Mod-Shift-f', run: view => document.language === 'python' || document.language === 'R' ? tidyCodeIndentation(view) : false },
          indentWithTab, ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap,
        ]),
        EditorView.updateListener.of(update => {
          if (update.docChanged || update.selectionSet || (update.focusChanged && !update.view.hasFocus)) cancel()
          if (config.current.auto && update.docChanged && update.transactions.some(tr => tr.isUserEvent('input.type')))
            timer = setTimeout(() => void predict(true), 900)
          if(update.docChanged) {
            buffer=updateBuffer(buffer,update.changes,update.state)
            if(store.$documents.get()[document.id]?.text===buffer)return
          }
          if (update.docChanged || update.selectionSet) {
            const { from, to } = update.state.selection.main
            const line = update.state.doc.lineAt(from)
            const column = countColumn(update.state.sliceDoc(line.from, from), update.state.tabSize) + 1
            const selection={ from, to, column, text: update.state.sliceDoc(from, to), fromLine: line.number, toLine: update.state.doc.lineAt(Math.max(from, to - 1)).number }
            if(update.docChanged) store.edit(document.id,buffer,selection)
            else store.setSelection(document.id,selection)
          }
        }),
      ],
    }) })
    editor.current = view
    return () => {
      cancel()
      if (control) control.current = null
      undoCache.delete(document.id)
      undoCache.set(document.id, { text: buffer, history: view.state.field(historyField), selection: view.state.selection, scroll: view.scrollSnapshot(), revision: document.reloadRevision ?? 0 })
      let total=0
      for(const [id,entry] of [...undoCache].reverse()){
        total+=entry.text.length
        if(total>6000000) undoCache.delete(id)
      }
      if(undoCache.size>8) undoCache.delete(undoCache.keys().next().value!)
      editor.current = null
      view.destroy()
    }
    // The view owns its draft while mounted. Wrapping is reconfigured separately below;
    // changing a display preference must not reset undo or selection.
  }, [document.id, document.language, document.reloadRevision, store, editor])
  useEffect(() => {
    editor.current?.dispatch({effects:guides.current.reconfigure(displayGuides(document.savedText,document.language))})
  },[document.savedText,document.language,document.id,document.reloadRevision,editor])
  useEffect(() => {
    editor.current?.dispatch({ effects: wrapping.current.reconfigure(wordWrap ? EditorView.lineWrapping : []) })
  }, [wordWrap, editor])
  useEffect(() => {
    const view = editor.current
    if (!view) return
    const highlights = added?.filter(n => n <= view.state.doc.lines).map(n =>
      Decoration.line({ class: 'code-ai-line' }).range(view.state.doc.line(n).from))
    const mark = errorLine && errorLine <= view.state.doc.lines
      ? EditorView.decorations.of(Decoration.set([Decoration.line({ class: 'code-error-line' }).range(view.state.doc.line(errorLine).from)])) : highlights ? EditorView.decorations.of(Decoration.set(highlights)) : []
    view.dispatch({ effects: diagnostic.current.reconfigure(mark) })
  }, [editor, document.id, document.reloadRevision, errorLine, added])
  return <div className="code-editor-code" ref={host} />
}

function RemoteRunStatus({phase,since,script}:{phase:"saving"|"starting"|"checking"|"executing"|"recording";since:number;script:boolean}) {
  const [now,setNow] = useState(Date.now)
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),500)
    return ()=>clearInterval(timer)
  },[])
  const label = {
    saving:t("保存并核对脚本"),starting:t("启动远端内核"),checking:t("检查项目文件"),
    executing:script ? t("运行独立 Python 脚本") : t("在远端内核中执行"),
    recording:t("保存分析记录"),
  }[phase]
  return <p role="status" className="code-editor-note" data-run-phase={phase}>
    {label} · {Math.floor(Math.max(0,now-since)/1000)} s
  </p>
}

function RunTimer() {
  const [elapsed,setElapsed]=useState(0)
  useEffect(()=>{
    const start=performance.now()
    const timer=setInterval(()=>setElapsed(Math.floor((performance.now()-start)/1000)),1000)
    return ()=>clearInterval(timer)
  },[])
  return elapsed ? <span>{elapsed} s</span> : null
}

function runStatus(run: CodeDocument['lastRun'], remote: boolean, cells: readonly Cell[], pythonInstance?: string):
  { remoteCell?: Cell | undefined; plotWait?: 'possible' | 'confirmed' } {
  if (!run || (!remote && run.language !== 'python')) return {}
  const pending = cells.findLast(c => c.who === 'you' && c.status === 'running' &&
    c.language === run.language && c.code === run.code)
  if (remote) return { remoteCell: pending }

  // Only this execution's stderr confirms a rebuild. Stop guessing as soon as it emits anything else.
  const latest = pending?.outputs.at(-1)
  if (latest) return isFontCacheNotice(latest) ? { plotWait: 'confirmed' } : {}
  if (!/^[ \t]*(?:from|import)[ \t]+(?:matplotlib|seaborn)\b/m.test(run.code)) return {}
  // A long calculation after a previous plot in this kernel is no longer a first plot.
  if (pythonInstance && cells.findLast(c => c.language === 'python' &&
    c.outputs.some(o => o.kernelInstanceId === pythonInstance && isKernelPlotOutput(o)))) return {}
  return { plotWait: 'possible' }
}

function PlotWait({ confirmed }: { confirmed: boolean }) {
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    if (confirmed) return
    const timer = setTimeout(() => setWaiting(true), 1200)
    return () => clearTimeout(timer)
  }, [confirmed])
  if (!waiting && !confirmed) return null
  return <Loader inline label={confirmed
    ? t("Matplotlib 正在构建字体缓存…")
    : t("首次绘图可能需要准备字体，请稍候…")} />
}

export function CodeEditorPanel({ results, revealOutput, store, scopeKey, cells, pythonInstance, onClose, onAsk, onVerify, chatDraft, hasReference, onInterrupt, scriptContext }: {
  store: CodeEditorStore
  results?: import('./science-results.js').ResultLinks | undefined
  revealOutput?: (id:string)=>void
  scopeKey: string
  cells: readonly Cell[]
  pythonInstance?: string | undefined
  onClose: () => void
  scriptContext?: ReactNode
  onVerify?: ((paths:string[])=>void)|undefined
  chatDraft?: () => string
  hasReference?: () => boolean
  onAsk?: ((text: string, reference?: import('./plot-attachment.js').PlotAttachment) => void) | undefined
  onInterrupt?: ((language: 'python' | 'R') => Promise<unknown>) | undefined
}) {
  const [preparing,setPreparing]=useState<{id:string;since:number}>()
  const [overwrite, setOverwrite] = useState<ConfirmRequest>()
  const docs = useStore(store.$documents), active = useStore(store.$active)
  const wordWrap = useStore(store.$wordWrap)
  const runs=useStore(store.$runs)
  const editPreview = useStore(store.$editPreview)
  const doc = docs[active[scopeKey] ?? '']
  const activeRun = doc?.running ? doc.lastRun : undefined
  const remote = !!doc?.scope.owner.connectionId
  const { remoteCell, plotWait } = useMemo(() => runStatus(activeRun, remote, cells, pythonInstance),
    [activeRun, remote, cells, pythonInstance])
  const currentId = useRef(doc?.id); currentId.current = doc?.id
  const selectionCommands = useRef<SelectionCommands|null>(null)
  const leftView = useRef<EditorView | null>(null)
  const undoCache = historyFor(store)
  const rightView = useRef<EditorView | null>(null)
  const leftControl = useRef<(() => void) | null>(null)
  const rightControl = useRef<(() => void) | null>(null)
  const actions = useRef<StudioActions | null>(null)
  const previous = lastLayout.get(store)
  const layout = previous?.scopeKey === scopeKey ? previous : undefined
  const [pair, setPair] = useState<[string, string] | undefined>(layout?.pair)
  const [automatic, setAutomatic] = useState('')
  const [memory,setMemory] = useState(false)
  useEffect(()=>setMemory(false),[scopeKey])
  const [repairId,setRepairId] = useState<string>()
  useEffect(()=>setRepairId(undefined),[doc?.id])
  const [readingContext,setReadingContext] = useState(false)
  const [palette,setPalette]=useState(false)
  const [zoom,setZoom]=useState(layout?.zoom ?? 0)
  const [pins,setPins]=useState<string[]>(layout?.pins ?? [])
  const [order,setOrder]=useState<string[]>(layout?.order ?? [])
  const [dock,setDock] = useState<DockTab>()
  function toggleDock(tab:DockTab){setDock(current=>current===tab?undefined:tab)}
  const [hidden,setHidden]=useState<string[]>(layout?.hidden ?? [])
  useLayoutEffect(() => {
    lastLayout.set(store, { scopeKey, pair, pins, order, hidden, zoom })
  }, [store, scopeKey, pair, pins, order, hidden, zoom])
  const [external,setExternal]=useState(false)
  const sourceTab=useRef('')
  useEffect(()=>{
    setPalette(false)
    setHidden(ids=>ids.includes(doc?.id??'')?ids.filter(i=>i!==doc?.id):ids)
  },[doc?.id])
  useEffect(()=>{
    setExternal(false)
    if(!doc?.path||doc.scope.owner.connectionId)return
    let live=true
    const check=()=>void store.disk(doc.id).then(data=>{if(live)setExternal(data.version!==doc.version)}).catch(()=>{if(live)setExternal(true)})
    window.addEventListener('focus',check)
    return ()=>{live=false;window.removeEventListener('focus',check)}
  },[doc?.id,doc?.version,store])
  const scoped = useMemo(()=>{
    const rank=(id:string)=>order.includes(id)?order.indexOf(id):Number.MAX_SAFE_INTEGER
    return Object.values(docs).filter(d=>!d.chatOnly&&d.scope.key===scopeKey&&(!hidden.includes(d.id)||d.id===doc?.id))
      .sort((a,b)=>Number(pins.includes(b.id))-Number(pins.includes(a.id))||rank(a.id)-rank(b.id))
  },[docs,scopeKey,order,pins,hidden,doc?.id])
  const location=useStore(store.$location)
  const setLocation=store.$location.set
  useEffect(()=>{
    if (!location) return
    setLocation(undefined)
    const view=editor.current
    if (doc?.id!==location.id || !view || location.line>view.state.doc.lines) return
    view.dispatch({selection:{anchor:view.state.doc.line(location.line).from},scrollIntoView:true})
    view.focus()
  },[location,doc?.id])
  const split = pair && doc && pair.includes(doc.id) && pair.every(id => docs[id]?.scope.key === scopeKey) ? pair : undefined
  const onRight = !!split && split[1] === doc?.id
  const editor = onRight ? rightView : leftView
  const control = onRight ? rightControl : leftControl
  const path = doc?.draftPath ?? (doc?.language === 'R' ? 'analysis.R' : doc?.language === 'python' ? 'analysis.py' : 'script.txt')
  const [notice, setNotice] = useState<string>()
  const savedNotice = notice === t("已保存脚本")
  useEffect(() => {
    if (!savedNotice) return
    if (doc?.savedText !== doc?.text) { setNotice(undefined); return }
    const timer = setTimeout(() => setNotice(undefined), 2500)
    return () => clearTimeout(timer)
  }, [savedNotice, doc?.savedText, doc?.text])
  const [localError, setLocalError] = useState<string>()
  const direct = useDirectEdit(doc, store, editor, () => { setNotice(undefined); setLocalError(undefined) }, setLocalError)
  const [editApplyError, setEditApplyError] = useState<string>()
  useEffect(() => { setEditApplyError(undefined) }, [editPreview?.request.id, editPreview?.code])
  useEffect(() => {
    setOverwrite(undefined)
    setAutomatic('')
    setNotice(undefined); setLocalError(undefined)
  }, [doc?.id])
  useEffect(() => {
    if (editPreview && (editPreview.request.scopeKey !== scopeKey || editPreview.request.documentId !== doc?.id)) store.closeEditReview()
  }, [scopeKey, doc?.id, editPreview?.request.id, store])
  if (!doc) return <div className="code-editor-panel"><header className="code-editor-header"><span>{t("代码编辑")}</span><Button variant="ghost" size="icon" aria-label={t("收起代码编辑区")} onClick={onClose}><关闭图标 /></Button></header><EmptyState title={t("从当前对话或脚本预览打开代码")} /></div>
  const selected = Boolean(doc.selection && doc.selection.to > doc.selection.from)
  const language = doc.language === 'python' || doc.language === 'R' ? doc.language : undefined
  const runReason = doc.scope.kind !== 'native' || !doc.scope.sessionId ? t("当前会话不支持共享内核运行，可编辑和保存脚本") : !language ? t("选区运行支持 Python 和 R，其他脚本可编辑保存") : undefined
  const step = doc.path ? results?.conversation?.steps.find(s => matchesScript(doc, s.script)) : undefined
  const stale = step && (step.stale || doc.text!==doc.savedText || (step.version && step.version!==doc.version))
  const savingRun = preparing?.id===doc.id ? preparing : undefined
  const progress = remoteCell?.progress
  const cell = doc.running ? remoteCell : doc.lastRun?.cellId ? cells.find(c => c.id === doc.lastRun!.cellId) :
    step?.latestRun ? cells.find(c=>c.runId===step.latestRun) : step?.tool ? results?.cellIndex?.get(step.tool) : undefined
  const kernelOutput = cell?.outputs.filter(output => !isKernelPlotOutput(output)).map(output =>
    <KernelOutputRow key={output.id} item={output} interrupted={cell.interrupted === true} />)
  const save = async (confirmed = false) => {
    if (!confirmed && doc.path && doc.savedText !== doc.text &&
        /\.(?:csv|tsv|xlsx?|ods|parquet|feather|rds|rdata|dta|sav|gpkg|shp|tiff?|nc|h5|hdf5|sqlite3?)(?:\.gz)?$/i.test(doc.path)) {
      const original = doc.path
      const valid = () => {
        const current = store.current(scopeKey)
        if (current?.id === doc.id && current.text === doc.text && current.version === doc.version && current.path === original) return true
        setLocalError(t("文件内容或状态已变，请重新生成建议"))
        return false
      }
      setOverwrite({
        title: t("覆盖原始数据文件？"), detail: original,
        safety: t("可将修改保留到新草稿，原文件保持不变。"),
        confirmLabel: t("写回原数据文件"), onConfirm: () => { if (valid()) void save(true) },
        altLabel: t("转为副本草稿"), onAlt: () => {
          if (!valid()) return
          const id = store.openSource(doc.scope, crypto.randomUUID(), doc.text, doc.language)
          store.setDraftPath(id, 'copy-' + original.split(/[\\/]/).pop())
        },
      })
      return
    }
    setLocalError(undefined); setNotice(undefined)
    try { await store.save(doc.id, path); if (currentId.current === doc.id) setNotice(t("已保存脚本")) } catch (error) { if (currentId.current === doc.id) setLocalError(error instanceof Error ? error.message : String(error)) }
  }
  const interrupt = activeRun && onInterrupt ? () => void onInterrupt(activeRun.language).catch(e => {
    if (currentId.current === doc.id) setLocalError(String(e))
  }) : undefined
  const stopButton = interrupt && progress?.phase !== "recording"
    ? <Button size="sm" onClick={interrupt}>{t("中断")}</Button> : null
  const run = async (mode?: 'smart'|ReviewRun, acceptAndRun=false) => {
    if (doc.running || doc.saving || savingRun) return
    setLocalError(undefined); setNotice(undefined)
    try {
      const view = editor.current, state = view?.state
      if (typeof mode !== 'object' && mode!=='all' && state && state.selection.ranges.length!==1) throw new Error(t("请先保留一个光标或选区"))
      const smart = mode === 'smart' && state ? smartRange(state, doc.language) : undefined
      const range = mode === 'all' ? undefined : typeof mode === 'object' ? mode : smart?.range ?? doc.selection
      const wholeStep = !!step && !range?.text
      const newScript = !step && !range?.text && doc.path && doc.savedText===doc.text &&
        /(?:^|\/)analysis\/scripts\/[^/]+\.(?:py|r)$/i.test(doc.path)
      if ((wholeStep || newScript || acceptAndRun) && results?.conversation) {
        const api=results.conversation
        const before=store.current(scopeKey)
        if (!api.active() || before?.id!==doc.id) throw Error(t("请在当前对话空闲时操作"))
        if (!before.path && !(language==='R' ? /\.r$/i : /\.py$/i).test(path))
          throw Error(t("请使用与代码语言一致的脚本扩展名"))
        if (before.scope.owner.connectionId) setPreparing({id:doc.id,since:Date.now()})
        let disk
        try {
          if (!before.path || before.savedText!==before.text) await store.save(doc.id,path,true)
          disk=await store.disk(doc.id)
        } finally {
          if (before.scope.owner.connectionId) setPreparing(current=>current?.id===doc.id ? undefined : current)
        }
        const current=store.current(scopeKey)
        if (!api.active() || current?.id!==doc.id || current.text!==before.text ||
            current.text!==current.savedText || current.version!==disk.version)
          throw Error(t("文件内容或状态已变，请重新生成建议"))
        if (!current.outputOpen) store.toggleOutput(doc.id)
        await store.run(doc.id,undefined,undefined,true)
        const updated=(await api.refresh()).find(s=>matchesScript(current,s.script))
        if (updated && updated.execution!==step?.execution) void interpretResult(api,updated)
      } else await store.run(doc.id, range)
      if (smart && view && state && editor.current === view && view.state.doc === state.doc && view.state.selection.eq(state.selection))
        view.dispatch({selection:{anchor:smart.next},scrollIntoView:true})
    } catch (error) { if (currentId.current === doc.id) setLocalError(error instanceof Error ? error.message : String(error)) }
  }
  const ask = (action: 'edit' | 'insert') => {
    if (!onAsk) return
    if(hasReference?.() || chatDraft?.().includes('<!-- dawn-run:')) return setLocalError(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
    if (editor.current && editor.current.state.selection.ranges.length!==1) return setLocalError(t("请先保留一个光标或选区"))
    try {
      if (chatDraft && hasScriptEditContext(chatDraft())) throw new Error(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
      const request = store.prepareEdit(doc.id, path, action === 'edit' ? 'selection' : action)
      if (action === 'edit') {
        const {fromLine, toLine, text} = request.selection
        const label = request.label.split(/[\\/]/).pop() + ' · L' + fromLine + (toLine === fromLine ? '' : '–' + toLine)
        onAsk(request.prompt, { kind: 'selection', label, action: t("解释选中代码"), context: request.prompt,
          preview: text, question: contextDraft(JSON.stringify({file:request.label, fromLine, toLine, language:doc.language, text}).replaceAll('<','\\u003c') + '\n' + t("请根据引用回答，不要修改或运行代码。")) })
      } else {
        onAsk(request.prompt)
        setNotice(tf("已带入完整草稿，请在对话中填写要在 L{0} 生成的代码要求后发送", request.selection.fromLine!))
      }
      setLocalError(undefined)
    } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)) }
  }
  const applyAI = (mode: 'document' | 'selection', omitted?: number[], target?: ReviewRun) => {
    if (!editPreview) return
    try {
      store.applyEdit(editPreview.request.id, scopeKey, editPreview.code, mode, (before, after) => {
        const view = editor.current
        if (!view || view.composing || view.state.sliceDoc() !== before) throw new Error(t("编辑器内容已变化，请重新带入对话"))
        // The change uses raw source offsets, while CodeMirror counts each CRLF as one.
        let index = 0
        while (index < before.length && before[index] === after[index]) index++
        const anchor = after.slice(0, index).replace(/\r\n/g, '\n').length
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: after }, selection: { anchor },
          effects: EditorView.scrollIntoView(anchor, { y: 'center' }), annotations: isolateHistory.of('full'), userEvent: 'input.aiEdit' })
        view.focus()
      }, omitted)
      setLocalError(undefined)
      setEditApplyError(undefined)
      if (target) void run(target)
      else setNotice(t("AI 修改已应用到原脚本草稿，可撤销；保存和运行仍由你操作"))
      queueMicrotask(() => editor.current?.focus())
    } catch (error) { setEditApplyError(error instanceof Error ? error.message : String(error)) }
  }
  async function attachEnvironment() {
    if (!doc || !language || !doc.scope.sessionId || !onAsk || !store.variables || readingContext) return
    const question = chatDraft?.() ?? ''
    setReadingContext(true)
    try {
      const data = await store.variables(doc.scope.sessionId, language, undefined, 'inventory')
      const latest = store.current(scopeKey)
      if (latest?.id !== doc.id || latest.text !== doc.text || latest.language !== language ||
          latest.lastRun !== doc.lastRun || currentId.current !== doc.id || (chatDraft?.() ?? '') !== question) return
      if (!data?.supported) throw new Error(data?.reason ?? t("尚未记录"))
      if (hasScriptEditContext(question) || question.includes('<!-- dawn-run:')) throw new Error(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
      onAsk(environmentSummary(data.variables, language, question, cells, latest))
      setLocalError(undefined)
    } catch (e) { if (currentId.current === doc.id) setLocalError(e instanceof Error ? e.message : String(e)) }
    finally { setReadingContext(false) }
  }
  const commands:[string,()=>void][]=[
    [t("放大编辑字体"),()=>setZoom(z=>Math.min(10,z+1))],
    [t("缩小编辑字体"),()=>setZoom(z=>Math.max(-3,z-1))],
    [t("还原编辑字号"),()=>setZoom(0)],
    [t("折起全部代码块"),()=>{if(editor.current)foldAll(editor.current)}],
    [t("展开全部代码块"),()=>{if(editor.current)unfoldAll(editor.current)}],
    [t("项目速查"),()=>actions.current?.open('files')],
    [t("代码大纲"),()=>actions.current?.open('symbols')],
    [t("草稿版本"),()=>actions.current?.open('history')],
    [t("运行结果"),()=>store.toggleOutput(doc.id)],
    [t("上次编辑行"),()=>setLocation({id:doc.id,line:doc.lastEdit??1})],
    [pins.includes(doc.id)?t("解除标签固定"):t("固定当前标签"),()=>setPins(p=>p.includes(doc.id)?p.filter(k=>k!==doc.id):[...p,doc.id])],
  ]
  if (window.literatureHost) commands.push([t("在独立窗口打开文献模式"), () => {
    void window.literatureHost!.open().catch(error => setLocalError(error instanceof Error ? error.message : String(error)))
  }])
  if(scoped.length>1&&!pins.includes(doc.id)&&!doc.saving&&!doc.running)commands.push([t("收起当前标签"),()=>{
    setPair(undefined);setHidden(ids=>[...ids,doc.id]);store.activate(scopeKey,scoped.find(d=>d.id!==doc.id)!.id)
  }])
  for(const id of hidden)if(docs[id]?.scope.key===scopeKey)commands.push([t("重开标签")+' · '+scriptName(docs[id]!,0),()=>store.activate(scopeKey,id)])
  if(doc.path)commands.push([t("对比磁盘版本"),()=>actions.current?.open('disk')])
  const scriptList = !split && scoped.length > 1 ? <div className="studio-tabs">
      {scoped.map((d, i) =>
        <Button size="sm" variant="ghost" key={d.id} draggable onDragStart={e=>{sourceTab.current=d.id;e.dataTransfer.setData('text/plain',scriptName(d,i))}}
          onDragEnd={()=>{sourceTab.current=''}} onDragOver={e=>e.preventDefault()} onDrop={e=>{
            e.preventDefault()
            const from=sourceTab.current
            if(!from||from===d.id||!scoped.some(s=>s.id===from))return
            const ids=scoped.map(s=>s.id).filter(id=>id!==from)
            ids.splice(i,0,from);setOrder(ids)
          }} data-tooltip={d.path} aria-pressed={d.id === doc.id}
          onClick={() => store.activate(scopeKey, d.id)}>{pins.includes(d.id)?'◆ ':''}{scriptName(d, i)}{d.savedText !== d.text ? ' •' : ''}</Button>)}
      <label className="studio-split">{t("并排编辑")}
        <select className="control" aria-label={t("并排编辑")} value="" onChange={e => {
          if (e.target.value) setPair([doc.id, e.target.value])
        }}>
          <option value="">{t("单栏编辑")}</option>
          {scoped.map((d, i) => d.id === doc.id ? null : <option key={d.id} value={d.id}>{scriptName(d, i)}</option>)}
        </select>
      </label>
    </div> : null
  const review = results?.conversation && !runReason && !editPreview
  return <section style={{'--editor-zoom':zoom+'px'} as React.CSSProperties} className="code-editor-panel"  aria-label={t("代码编辑区")}>
    <header className="code-editor-header">
      <div className="code-editor-name">
        {doc.path ? <代码文件图标 /> : null}
        {!split && scoped.length > 1 ? <EditorMenu variant="scripts" label={t("切换脚本")}
          trigger={doc.path ? <span title={doc.path}>{scriptName(doc, scoped.indexOf(doc))}</span> : null}>
          {scriptList}
        </EditorMenu> : doc.path ? <span title={doc.path}>{scriptName(doc, scoped.indexOf(doc))}</span> : null}
        {!doc.path && <input className="control" aria-label={t("脚本保存路径")} data-tooltip={t("脚本保存路径")} value={path} onChange={e => store.setDraftPath(doc.id, e.target.value)} placeholder={t("未保存脚本")} />}
        {doc.text !== doc.savedText ? <span className="code-editor-dirty" aria-label={t("未保存修改")}> •</span> : null}
      </div>
      <div className="code-editor-actions">
        <EditorMenu label={t("编程工具")}>
          <div className="editor-tool-group" role="group" aria-label={t("脚本")}>
            <span aria-hidden="true">{t("脚本")}</span>
            <Button size="sm" variant="ghost" onClick={()=>setPalette(p=>!p)}>{t("脚本命令")}</Button>
            <Button size="sm" variant="ghost" onClick={() => {
              const id = store.openSource(doc.scope, crypto.randomUUID(), '', doc.language)
              store.activate(scopeKey, id)
            }}>{t("另起脚本")}</Button>
            <Button size="sm" variant="ghost" onClick={()=>actions.current?.open('files')}>{t("项目速查")}</Button>
            <Button size="sm" variant="ghost" onClick={() => actions.current?.open('symbols')}>{t("代码大纲")}</Button>
            <Button size="sm" variant="ghost" onClick={() => actions.current?.open('history')}>{t("草稿版本")}</Button>
            {doc.scope.kind==='native'&&doc.scope.sessionId&&!doc.scope.owner.connectionId?<Button size="sm" variant="ghost" onClick={()=>actions.current?.open('experiments')}>{t("实验版本")}</Button>:null}
          </div>
          <div className="editor-tool-group" role="group" aria-label={t("编辑")}>
            <span aria-hidden="true">{t("编辑")}</span>
            {language && doc.scope.sessionId && !doc.scope.owner.connectionId ? <Button size="sm" variant="ghost" onClick={()=>actions.current?.open('inspect')}>{t("解释器分析")}</Button> : null}
            {language ? <Button size="sm" variant="ghost" onClick={()=>actions.current?.open('refs')}>{t("符号引用")}</Button> : null}
            {language ? <Button size="sm" variant="ghost" onClick={()=>actions.current?.open('imports')}>{t("导入建议")}</Button> : null}
            {language && !doc.scope.owner.connectionId && doc.scope.sessionId ? <Button size="sm" variant="ghost" onClick={()=>actions.current?.open('format')}>{t("规范排版")}</Button> : null}
            <Button size="sm" variant="ghost" className="code-editor-wrap" aria-pressed={wordWrap} onClick={() => store.$wordWrap.set(!wordWrap)}>{t("自动换行")}</Button>
            <Button size="sm" variant="ghost" disabled={!language} aria-description={t("按语法整理选中行或整个脚本的缩进（Mod+Shift+F）")} onClick={() => { if (editor.current) tidyCodeIndentation(editor.current) }}>{t("整理缩进")}</Button>
          </div>
          {doc.scope.kind === 'native' && doc.scope.sessionId && <div className="editor-tool-group" role="group" aria-label={t("AI 编程")}>
            <span aria-hidden="true">{t("AI 编程")}</span>
              <Button size="sm" variant="ghost" onClick={() => actions.current?.open('inline')}>{t("行内预测")}</Button>
              <Button size="sm" variant="ghost" onClick={() => actions.current?.open('project')}>{t("多文件协作")}</Button>
          </div>}
          <div className="editor-tool-group" role="group" aria-label={t("结果与环境")}>
            <span aria-hidden="true">{t("结果与环境")}</span>
            {!step && <Button size="sm" variant="ghost" aria-expanded={doc.outputOpen} onClick={() => store.toggleOutput(doc.id)}>{t("运行结果")}</Button>}
            {!runReason ? <Button size="sm" variant="ghost" disabled={doc.running} onClick={() => toggleDock('environment')}>{t("内核对象")}</Button> : null}
            {!runReason ? <>
              {cell && revealOutput ? <Button size="sm" variant="ghost" onClick={()=>revealOutput(cell.outputs.at(-1)?.id??cell.id)}>{t("定位对话结果")}</Button> : null}
              {onAsk ? <Button size="sm" variant="ghost" onClick={()=>setMemory(!memory)}>{t("分析进度")}</Button> : null}
              {onAsk && store.variables ? <Button size="sm" variant="ghost" disabled={doc.running || readingContext} onClick={() => void attachEnvironment()}>{t("带入环境摘要")}</Button> : null}
              <Button size="sm" variant="ghost" onClick={()=>toggleDock('history')}>{t("执行记录")}</Button>
            </> : null}
          </div>
          {!runReason && <div className="editor-tool-group" role="group" aria-label={t("导出与复现")}>
            <span aria-hidden="true">{t("导出与复现")}</span>
              <Button size="sm" variant="ghost" onClick={()=>void actions.current?.bundle()}
                data-tooltip={t("仅含当前草稿、匹配的执行代码和图形。分享前请检查敏感内容。")}>{t("导出脚本与图形 ZIP")}</Button>
              {!doc.scope.owner.connectionId && <Button size="sm" variant="ghost" onClick={()=>actions.current?.open('archive')}>{t("导出科研项目")}</Button>}
              {onVerify && <Button size="sm" variant="ghost" disabled={!doc.path || doc.savedText !== doc.text || doc.saving || external}
                data-tooltip={!doc.path || doc.savedText !== doc.text ? t("独立验证需先保存到本地项目") : external ? t("磁盘文件有变化或无法访问") : undefined}
                onClick={()=>doc.path && onVerify([doc.path])}>{t("准备独立验证")}</Button>}
          </div>}
          <div className="code-editor-location"><span>{doc.scope.label}</span><span title={doc.path}>{doc.path ?? t("来自当前对话")}</span><span>{doc.text === doc.savedText ? t("已保存") : t("未保存修改")}</span></div>
          {scriptContext}
        </EditorMenu>
        <Button size="sm" variant="ghost" aria-label={t("保存脚本")} disabled={doc.saving} onClick={() => void save()}>{doc.saving ? t("保存中…") : t("保存")}</Button>
        <Button
          size="sm" variant="primary" className="code-editor-run"
          data-selection-label={t("运行选区")}
          aria-label={selected ? t("运行选区") : t("运行脚本")}
          disabled={!!repairId || !!savingRun || doc.running || !!runReason || !doc.text.trim()}
          onClick={() => void run()}
        >
          <span>{doc.running ? t("运行中…") : selected ? t("运行选区") : t("运行")}</span>
        </Button>
        {!runReason ? <EditorMenu label={t("运行选项")} variant="run">
          <Button size="sm" variant="ghost" disabled={doc.running} onClick={() => actions.current?.run('line')}>{t("执行当前行")}</Button>
          <Button size="sm" variant="ghost" disabled={doc.running} onClick={() => actions.current?.run('function')}>{t("执行函数定义")}</Button>
          <Button size="sm" variant="ghost" disabled={doc.running} onClick={() => actions.current?.run('section')}>{t("执行当前段")}</Button>
          {!doc.scope.owner.connectionId && <Button size="sm" variant="ghost" disabled={doc.running || doc.saving || !!repairId}
            data-tooltip={t("仅本次运行。出错时向模型发送执行片段和错误，最多重试三次")}
            onClick={()=>{setLocalError(undefined);setRepairId(doc.id)}}>{t("运行并自动修复")}</Button>}
          {doc.language==='python'&&doc.scope.kind==='native'&&!doc.scope.owner.connectionId?<Button size="sm" variant="ghost" onClick={()=>actions.current?.open('debug')}>{t("断点调试")}</Button>:null}
        </EditorMenu> : null}
        <Button size="icon" variant="ghost" aria-label={t("收起代码编辑区")} onClick={onClose}><关闭图标 /></Button>
      </div>
    </header>
    {palette?<Commands items={commands} close={()=>{setPalette(false);editor.current?.focus()}}/>:null}
    {external?<div className="studio-row"><span>{t("磁盘文件有变化或无法访问")}</span><Button size="sm" onClick={()=>actions.current?.open('disk')}>{t("对比磁盘版本")}</Button></div>:null}
    {split ? <div className="studio-pair">
      {split.map((id, index) => <label key={index} data-active={id === doc.id}>
        {index ? t("右栏") : t("左栏")}
        <select className="control" data-tooltip={docs[id]?.path ?? docs[id]?.draftPath} value={id} onChange={event => {
          const next = event.target.value
          if (!next) {
            setPair(undefined)
            store.activate(scopeKey, id)
          } else {
            setPair(index ? [split[0], next] : [next, split[1]])
            store.activate(scopeKey, next)
          }
        }}>
          <option value="">{t("单栏编辑")}</option>
          {scoped.map((d, i) => d.id === split[1 - index] ? null :
            <option key={d.id} value={d.id}>{scriptName(d, i)}{d.savedText !== d.text ? ' •' : ''}</option>)}
        </select>
      </label>)}
    </div> : null}
    {runReason ? <p className="code-editor-note">{runReason}</p> : null}
    {(localError ?? doc.error) ? <div className="code-editor-note"><p className="field-error" role="alert">{localError ?? doc.error}</p>{doc.path ? <Button size="sm" variant="ghost" onClick={() => void store.reload(doc.id).then(() => { if (currentId.current === doc.id) { setLocalError(undefined); setNotice(undefined) } }).catch(error => { if (currentId.current === doc.id) setLocalError(String(error)) })}>{t("放弃草稿并重读")}</Button> : null}</div> : null}
    {memory && doc.scope.sessionId && onAsk ? <div className="studio-tools">
      <Button size="icon" variant="ghost" className="studio-dismiss" aria-label={t("关闭编程工具")} onClick={()=>setMemory(false)}><关闭图标 /></Button>
      <AnalysisMemory key={doc.scope.sessionId} session={doc.scope.sessionId} cells={cells}
        labels={new Map(runs.filter(r=>r.cellId && docs[r.id]?.scope.key===scopeKey).map(r=>[r.cellId!,r.label]))}
        ask={text=>{
          const draft=chatDraft?.()??''
          if(hasScriptEditContext(draft)||draft.includes('<!-- dawn-run:'))return setLocalError(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
          onAsk(text);setMemory(false)
        }} />
    </div> : null}
    {repairId===doc.id ? <AutoRepair key={"repair-"+doc.id} doc={doc} store={store} cells={cells} commit={direct.commit} interrupt={interrupt}
      close={reason=>{setRepairId(undefined);setLocalError(reason)}} /> : null}
    <ConfirmDialog request={overwrite} onCancel={()=>setOverwrite(undefined)} />
    <StudioTools autoRepairing={!!repairId} commit={direct.commit} cells={cells} navigate={(id,line)=>setLocation({id,line})} actions={actions} key={doc.id} doc={doc} docs={scoped} store={store} editor={editor} cell={cell}
      inline={() => control.current?.()} auto={automatic === doc.id} setAuto={enabled => setAutomatic(enabled ? doc.id : '')} report={setLocalError} />
    <div className="studio-panes" onKeyDownCapture={event=>{
      if(event.nativeEvent.isComposing) return
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&doc.scope.kind==='native'&&doc.scope.sessionId){
        event.preventDefault();event.stopPropagation()
        if(selected)actions.current?.open('selection')
        else ask('insert')
        return
      }
      if((event.metaKey||event.ctrlKey)&&event.shiftKey&&event.key.toLowerCase()==='p'){
        event.preventDefault();event.stopPropagation();setPalette(p=>!p);return
      }
      const which=event.key==='F12'?'definition':event.key==='F2'?'refs':(event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='p'?'files':undefined
      if(which){event.preventDefault();event.stopPropagation();actions.current?.open(which)}
    }}>
      {(split ?? [doc.id]).map((id, index) => {
        const file = docs[id]!
        const activePane = id === doc.id
        const activate = () => { if (store.current(scopeKey)?.id !== id) store.activate(scopeKey, id) }
        return <div key={index} className={index ? 'studio-secondary' : 'studio-primary'} data-active={activePane} onFocusCapture={activate}>
          <CodeContext key={id} commands={activePane && review ? selectionCommands : undefined}
            runSelection={activePane && !repairId && !runReason && !file.running && !file.saving ? ()=>void run() : undefined}
            editor={index ? rightView : leftView}
            label={(split ? (index ? t("右栏") : t("左栏")) + ' · ' : '') + scriptName(file, scoped.indexOf(file))}
            report={setLocalError} ask={activePane && onAsk ? () => ask('edit') : undefined}
            generate={activePane && onAsk && !file.running && !file.saving ? () => ask('insert') : undefined}>
            <CodeInput undoCache={undoCache} document={file} store={store} wordWrap={wordWrap}
              editor={index ? rightView : leftView} control={index ? rightControl : leftControl}
              added={activePane ? direct.current?.added : undefined}
              errorLine={activePane ? kernelIssue(doc, cell)?.line : undefined}
              auto={automatic === id && activePane} report={setLocalError}
              onSave={() => { if (activePane) void save() }} interrupt={activePane ? interrupt : undefined} onRun={mode => { if (activePane) void run(mode) }} />
          </CodeContext>
        </div>
      })}
    </div>
    {!runReason ? <EnvironmentDock key={scopeKey} tab={dock} switchTab={setDock} doc={doc} store={store}
      cells={cells} actions={actions} report={setLocalError} askRun={onAsk?text=>{
        const draft=chatDraft?.()??''
        if(hasScriptEditContext(draft)||draft.includes('<!-- dawn-run:')) throw new Error(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
        onAsk(text)
      }:undefined} /> : null}
    <footer className="code-editor-footer">
      <Button variant="ghost" size="sm" aria-label={t("跳转到行")} onClick={() => editor.current && gotoLine(editor.current)}>
        L{doc.selection?.fromLine ?? 1}{selected && doc.selection?.toLine !== doc.selection?.fromLine ? '–' + doc.selection?.toLine : ' · C' + (doc.selection?.column ?? 1)}
      </Button>
      {review && <SelectionReview key={doc.id} doc={doc} links={results} view={editor} commands={selectionCommands}
        ask={onAsk ? ()=>ask("edit") : undefined} run={()=>run("all",true)}/>}
      <span className="editor-footer-spacer"/>
      {step && <Button variant="ghost" size="sm" aria-expanded={doc.outputOpen}
        onClick={()=>store.toggleOutput(doc.id)}>{step.stale ? t("待更新") : t("运行结果")}<下拉图标 /></Button>}
      {!runReason && !dock ? <Button size="sm" variant="ghost" aria-label={t("切换环境面板")} aria-expanded={false}
        onClick={()=>setDock('environment')}>{t("环境")}<下拉图标 /></Button> : null}
      {direct.current ? <>
        <Button variant="ghost" size="sm" onClick={() => direct.setOpen(true)}>{t("AI 变更")}</Button>
        <Button variant="ghost" size="sm" onClick={direct.revert}>{t("撤销")}</Button>
      </> : null}
      {doc.running ? <RunTimer key={doc.id} /> : null}
      {savedNotice ? <span role="status">{notice}</span> : null}
      {!step && !direct.current && !selected ? <span className="code-editor-meta">
        {language === 'python' ? 'Python' : doc.language} · UTF-8 · {language === 'R' ? t("2 空格") : t("4 空格")}
      </span> : null}
    </footer>
    {direct.current && direct.open ? <AppliedDiff lines={direct.current.lines} close={() => direct.setOpen(false)} /> : null}
    {notice && !savedNotice ? <p className="code-editor-note" role="status">{notice}</p> : null}
    {editPreview && editPreview.request.scopeKey === scopeKey && editPreview.request.documentId === doc.id ? <CodeEditorDiff key={editPreview.request.id} request={editPreview.request} code={editPreview.code} targetLabel={doc.path ?? editPreview.request.label} canRun={!runReason} onApply={applyAI} onClose={() => store.closeEditReview()} problem={store.editProblem(editPreview.request.id, scopeKey) ?? editApplyError} /> : null}
    {!direct.current && (stale || (doc.lastRun && doc.lastRun.snapshot !== doc.text)) ? <p className="code-editor-note code-editor-stale" role="status">{t("代码已修改，结果待更新")}</p> : null}
    {savingRun && <RemoteRunStatus phase="saving" since={savingRun.since} script={false}/>}
    {progress && <RemoteRunStatus phase={progress.phase} since={progress.since} script={progress.mode==="script"}/>}
    {!remote && activeRun?.language === 'python' ? <div className="code-plot-wait">
      {plotWait && <PlotWait key={doc.id} confirmed={plotWait === 'confirmed'} />}
      {stopButton}
    </div> : stopButton}
    {doc.outputOpen ? <section className="code-editor-output" aria-label={t("运行结果")}>
      {doc.running && !doc.scope.owner.connectionId ? <p role="status">{t("正在当前会话内核中执行…")}</p> : null}
      {step && results && !doc.running && !doc.lastRun?.selection && <StepResults step={step} links={results} blocked={!!stale || doc.saving}/>}
      {!step && !doc.lastRun ? <p className="hint">{t("运行后在这里查看输出")}</p> : null}
      <KernelPlotGallery results={results} key={scopeKey} cells={cells} source={cellId=>{
        const run=runs.find(r=>r.cellId===cellId && docs[r.id]?.scope.key===scopeKey)
        if (!run) return
        return ()=>{
          const target=docs[run.id]!
          if(target.text===run.snapshot){
            store.activate(scopeKey,run.id)
            setLocation({id:run.id,line:run.firstLine??1})
          }else{
            const id=store.openSource(target.scope,crypto.randomUUID(),run.snapshot,run.language)
            setLocation({id,line:run.firstLine??1})
          }
        }
      }}/>
      {step && !doc.lastRun?.selection && cell?.status==="ok" && kernelOutput?.length ? <details key={cell.id}>
        <summary>{cell.progress?.mode==="script" ? t("独立 Python 脚本输出") : tf("{0} 内核输出", language==="R" ? "R" : "Python")}</summary>
        {kernelOutput}
      </details> : kernelOutput}
      {cell?.status === 'error' ? <p className="field-error">{t("执行失败，请检查当前会话中的错误详情")}</p> : null}
      {cell?.interrupted ? <p>{t("（已中断）")}</p> : null}
      {cell?.status === 'ok' && !cell.outputs.length ? <p className="hint">{t("执行完成，无输出")}</p> : null}
      {!doc.running && doc.lastRun?.cellId && !cell ? <p className="hint">{t("执行已记录，正在同步输出")}</p> : null}
    </section> : null}
  </section>
}
