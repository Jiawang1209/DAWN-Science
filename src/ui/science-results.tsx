import { outputText, outputExtension, downloadResult } from './result-check.js'
import { ExecutionPack } from './execution-pack.js'
import { createPortal } from "react-dom"
import { ChatRepair } from './chat-repair.js'
import { plotSignature } from './plot-redraw.js'
import { exportPlot, copyPlot } from './kernel-plot-image.js'
import { computed } from 'nanostores'
import { useLayoutEffect, useMemo, useContext, useState, useRef, type ReactNode } from 'react'
import { useStore } from '@nanostores/react'
import type { Cell } from '../protocol/notebook-cells.js'
import type { CodeEditorStore, EditorScope } from './state/code-editor.js'
import { CodeEditingContext } from './code-editing-context.js'
import { isKernelPlotOutput } from './kernel-plot-model.js'
import { requestsChange, withPlot } from './plot-attachment.js'
import { contextDraft } from './science-context.js'
import { runSummary } from './code-analysis.js'
import { kernelIssue } from './code-navigation.js'
import { SessionMenu } from './session-menu-items.js'
import { Button } from './primitives.js'
import { t, tf } from './i18n/index.js'

export interface ResultLinks {
  conversation?: {
    steps:import("./conversation-code.js").AnalysisStep[]
    tools:(reply:string)=>string[]
    read:(path:string)=>Promise<import("./files.js").FileContent>
    refresh:()=>Promise<import("./conversation-code.js").AnalysisStep[]>
    active:()=>boolean
    interrupt:(language:"python"|"R")=>Promise<unknown>
    report:()=>Promise<void>
  } | undefined
  scope: EditorScope
  store: CodeEditorStore
  outputs: Map<string, Cell>
  current?: (cell:Cell)=>boolean
  projectKey?: string|undefined
  cells?: readonly Cell[]
  cellIndex?: ReadonlyMap<string,Cell>
  insertNote?: (text:string)=>boolean
  editing?: boolean
  reveal?: (output:string)=>void
  executed?: (replyId:string,language:string,code:string)=>Cell|undefined
  runBlock?: (source:string,language:string,code:string)=>Promise<void>
  show: () => void
  ask: (cell: Cell, outputId: string, mode?: 'edit' | 'explain' | 'redraw') => void
}

export function outputIndex(cells: readonly Cell[]) {
  const map = new Map<string, Cell>()
  for (const cell of cells)
    if (cell.languageKnown && !cell.orphan && cell.code)
      for (const output of cell.outputs) map.set(output.id, cell)
  return map
}

export function plotRequest(cell: Cell, outputId: string) {
  const images = cell.outputs.filter(isKernelPlotOutput)
  const index = images.findIndex((o) => o.id === outputId)
  const plot = images[index]?.output
  const image =
    plot && plot.mediaType !== 'image/svg+xml' && plot.data.length <= 4 * 1024 * 1024
      ? { from: 'bytes' as const, mimeType: plot.mediaType, data: plot.data }
      : undefined
  const title = plot
    ? tf("仅修改第 {0} 次执行的第 {1} 张图的绘图代码，保留原始数据和处理步骤", cell.n, index + 1)
    : tf("继续分析第 {0} 次执行的结果", cell.n)
  const hint = plot && !image ? t("仅附绘图代码，未附图片") : ''
  return { image, title: [title, hint].filter(Boolean).join('\n') }
}

// Do not fall through to another linked file when a recent figure is ambiguous.
export function recentPlotMessage(links: ResultLinks, instruction: string) {
  if (instruction.includes('<!-- dawn-') ||
      !/刚才那张图|上一张图|刚才的图|\b(?:last|previous) (?:plot|figure|chart)\b/i.test(instruction)) return
  const cell = links.cells?.at(-1)
  const plots = cell?.outputs.filter(isKernelPlotOutput)
  const doc = links.store.current(links.scope.key)
  if (!cell || cell.status !== 'ok' || cell.interrupted || plots?.length !== 1 ||
      links.outputs.get(plots[0]!.id) !== cell || !links.current?.(cell) ||
      doc?.lastRun?.cellId !== cell.id || doc.text !== doc.lastRun.snapshot ||
      doc.lastRun.code !== cell.code || doc.language !== cell.language) return instruction
  const draft = resultDraft(links.store, links.scope, cell, plots[0]!.id,
    requestsChange(instruction) ? 'redraw' : 'explain')
  const label = doc.path ?? doc.draftPath ?? doc.language
  return links.store.prepareLinkedEdit(links.scope.key, withPlot(instruction, { label, action:'', context:draft.text }))
}

export function resultDraft(store: CodeEditorStore, scope: EditorScope, cell: Cell, outputId: string, mode: 'edit' | 'explain' | 'redraw' = 'edit') {
  const { image, title } = plotRequest(cell, outputId)
  const output = cell.outputs.find((o) => o.id === outputId)
  const plot = output && isKernelPlotOutput(output)
  if (!plot && output && mode==='explain')return {text:contextDraft(t("请解释本次输出及其局限，不要修改或执行代码。")+'\n'+JSON.stringify({execution:cell.n,language:cell.language,output:runSummary({...cell,outputs:[output]})}).replaceAll('<','\\u003c'))}
  if (plot && mode === 'explain') {
    const index = cell.outputs.filter(isKernelPlotOutput).findIndex(o => o.id === outputId)
    const question = tf("请解释第 {0} 次执行的第 {1} 张图，不要修改代码或运行工具。", cell.n, index + 1)
    return {image, text:contextDraft([question, image ? '' : t("仅附绘图代码，未附图片"),
      JSON.stringify({language:cell.language,code:cell.code.slice(0,32000)}).replaceAll('<','\\u003c')].filter(Boolean).join('\n'))}
  }
  const prompt =
    output && !plot
      ? title +
        '\n' +
        JSON.stringify({ output: runSummary({ ...cell, outputs: [output] }) }).replaceAll('<', '\\u003c')
      : title
  const run = store.$runs
    .get()
    .find((r) => r.cellId === cell.id && store.$documents.get()[r.id]?.scope.key === scope.key)
  const original = run && store.$documents.get()[run.id]
  if (
    run &&
    original &&
    run.snapshot === original.text &&
    run.code === cell.code &&
    original.language === cell.language &&
    original.text.length <= 32000
  ) {
    const from = run.from ?? 0
    const selection = { from, to: from + run.code.replace(/\r\n/g, '\n').length, text: run.code }
    const redraw = plot && mode === 'redraw' && cell.outputs.filter(isKernelPlotOutput).length === 1 &&
      plotSignature(run.code, cell.language)
    const request = store.prepareEdit(original.id, run.label, plot ? 'plot' : 'edit', selection, redraw ? cell.id : undefined)
    return { image, text: prompt + '\n\n' + request.prompt, documentId: plot ? original.id : undefined }
  }
  if (cell.code.length > 32000) throw new Error(t("代码上下文过大，请减少文件或缩小范围"))
  return {
    image,
    text: contextDraft(
      prompt +
        '\n' +
        t("以下是历史执行代码，不代表当前草稿。") +
        '\n' +
        JSON.stringify({ language: cell.language, code: cell.code }).replaceAll('<', '\\u003c'),
    ),
  }
}

export function ResultActions({ id, children }: { id: string; children: ReactNode }) {
  const links = useContext(CodeEditingContext)?.results
  const cell = links?.outputs.get(id)
  if (!links || !cell) return children
  return (
    <LinkedOutput links={links} cell={cell} id={id}>
      {children}
    </LinkedOutput>
  )
}

function LinkedOutput({
  links,
  cell,
  id,
  children,
}: {
  links: ResultLinks
  cell: Cell
  id: string
  children: ReactNode
}) {
  const { store, scope } = links
  const runs = useStore(store.$runs)
  const run = runs.find((r) => r.cellId === cell.id && store.$documents.get()[r.id]?.scope.key === scope.key)
  const stale = useStore(
    useMemo(
      () => computed(store.$documents, (docs) => !!run && docs[run.id]?.text !== run.snapshot),
      [store, run],
    ),
  )
  const diagnostic = useStore(useMemo(() => computed(store.$diagnostic, action =>
    action?.scope === scope.key && action.cellId === cell.id && action.outputId === id ? action : undefined
  ), [store, scope.key, cell.id, id]))
  const output = cell.outputs.find((o) => o.id === id)
  const plot = output && isKernelPlotOutput(output)
  const text=output && outputText(output)
  const [packing, setPacking] = useState(false)
  const [menu, setMenu] = useState<{ top: number; left: number }>()
  const [notice, setNotice] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current
    if (!el || !packing) return
    el.showModal()
    return () => el.close()
  }, [packing])
  function locate() {
    const current = run && store.$documents.get()[run.id]
    const exact = run && current && current.text === run.snapshot
    const target = exact
      ? run.id
      : store.openSource(scope, crypto.randomUUID(), run?.snapshot ?? cell.code, cell.language!)
    const line =
      run && current
        ? (kernelIssue({ ...current, text: run.snapshot, lastRun: run }, cell)?.line ?? run.firstLine)
        : undefined
    store.activate(scope.key, target)
    store.$location.set({ id: target, line: line ?? 1 })
    links.show()
    setMenu(undefined)
  }
  const label = stale || !run ? t("打开执行快照") : t("定位源代码")
  return (
    <div
      className="science-output"
      ref={root}
      onContextMenu={(e) => {
        if (window.getSelection()?.toString() || e.shiftKey) return
        e.preventDefault()
        e.stopPropagation()
        setNotice('')
        setMenu({ left: e.clientX, top: e.clientY })
      }}
    >
      {children}
      {!diagnostic && output?.output.kind==='error' && links.current?.(cell) && !cell.code.startsWith('# inspect_data') && (!links.editing || !run || store.$documents.get()[run.id]?.chatOnly) &&
        <ChatRepair key={cell.id} links={links} cell={cell} documentId={run?.id}/>}
      {diagnostic && <div className="science-diagnostic">
        {diagnostic.warnings.map(message => <span key={message}>{message}</span>)}
        {diagnostic.line && <Button size="sm" variant="ghost" onClick={locate}>L{diagnostic.line}</Button>}
        {diagnostic.hints.length > 0 && <span>{t("相近名称")} · {diagnostic.hints.join(', ')}</span>}
        {diagnostic.busy
          ? <Button size="sm" onClick={diagnostic.stop}>{t("终止建议")}</Button>
          : <Button size="sm" disabled={diagnostic.disabled} data-tooltip={t("将向当前模型发送完整草稿与报错")}
              onClick={() => diagnostic.repair(false)}>{t("AI 修复")}</Button>}
      </div>}
      <div className="science-result-actions">
        {stale ? <span className="hint">{t("历史稿")}</span> : null}
        <Button variant="ghost" size="sm" onClick={locate}>
          {label}
        </Button>
        <Button variant="ghost" size="sm" aria-label={t("结果操作")} aria-haspopup="menu" aria-expanded={!!menu}
          onClick={event=>{
            const rect=event.currentTarget.getBoundingClientRect()
            setMenu({left:rect.left,top:rect.bottom})
          }}>⋯</Button>
      </div>
      {packing && createPortal(
        <dialog ref={dialog} className="result-dialog" aria-label={t("打包本次执行")}
          onKeyDown={event => event.stopPropagation()}
          onContextMenu={event => event.stopPropagation()}
          onCancel={() => setPacking(false)}>
          <ExecutionPack key={cell.id} cell={cell} links={links} close={()=>setPacking(false)}/>
        </dialog>, document.body)}
      {notice ? <span role="status" className="hint">{notice}</span> : null}
      {menu ? (
        <SessionMenu
          label={t("结果操作")}
          position={menu}
          onClose={() => setMenu(undefined)}
          restoreFocus={() => root.current?.querySelector<HTMLButtonElement>('.science-result-actions [aria-haspopup]')?.focus()}
        >
          <div className="result-menu-items">
            {text && <>
              <Button size="sm" variant="ghost" role="menuitem" onClick={()=>{setMenu(undefined);links.ask(cell,id,'explain')}}>{t("解释本次输出")}</Button>
              <Button size="sm" variant="ghost" role="menuitem" onClick={()=>{
                setMenu(undefined)
                void navigator.clipboard.writeText(text).then(()=>setNotice(t("已复制输出文本")),()=>setNotice(t("复制失败，请导出文本")))
              }}>{t("复制输出文本")}</Button>
              <Button size="sm" variant="ghost" role="menuitem" onClick={()=>{
                setMenu(undefined)
                downloadResult(new Blob([text],{type:'text/plain;charset=utf-8'}),'result-'+cell.n+'.'+outputExtension(text))
              }}>{t("导出当前输出")}</Button>
            </>}
            {diagnostic && <Button size="sm" variant="ghost" role="menuitem" disabled={diagnostic.disabled}
              onClick={() => { setMenu(undefined); diagnostic.repair(true) }}>{t("补充修复要求")}</Button>}

            <Button
              size="sm"
              variant="ghost"
              role="menuitem"
              onClick={() => {
                setMenu(undefined)
                links.ask(cell, id)
              }}
            >
              {plot ? t("添加到对话") : t("询问这条结果")}
            </Button>
            {plot && <>
              <Button size="sm" variant="ghost" role="menuitem" onClick={()=>{
                setMenu(undefined)
                void copyPlot(output.output.mediaType,output.output.data).then(()=>setNotice(t("图片已复制")),()=>setNotice(t("复制失败，请导出图片")))
              }}>{t("复制图片")}</Button>
              <Button size="sm" variant="ghost" role="menuitem" onClick={()=>{setMenu(undefined);exportPlot(output.output.mediaType,output.output.data,id)}}>{t("导出图片")}</Button>
            </>}
            {cell.status!=='running' && !cell.interrupted && !cell.code.startsWith('# inspect_data') && <Button size="sm" variant="ghost" role="menuitem"
              onClick={()=>{setMenu(undefined);setPacking(true)}}>{t("打包本次执行")}</Button>}
            <Button size="sm" variant="ghost" role="menuitem" onClick={locate}>{label}</Button>
          </div>
        </SessionMenu>
      ) : null}
    </div>
  )
}
