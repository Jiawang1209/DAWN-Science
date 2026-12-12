import { useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Cell } from '../protocol/notebook-cells.js'
import type { CodeEditorStore } from './state/code-editor.js'
import { scriptEditDiff } from './code-editor-ai.js'
import { DiffLines } from './code-editor-diff.js'
import { KernelPlotGallery } from './kernel-plot-gallery.js'
import { KernelPlotImage } from './kernel-plot-image.js'
import { collectKernelPlots, isKernelPlotOutput } from './kernel-plot-model.js'
import { runSummary } from './code-analysis.js'
import { Button } from './primitives.js'
import { 关闭图标 } from './icons.js'
import { t } from './i18n/index.js'

type Run = ReturnType<CodeEditorStore['$runs']['get']>[number]
export function comparisonPair(runs: readonly Run[], cells: readonly Cell[], current: Run) {
  const index = runs.indexOf(current)
  if (index < 0) return
  const byId = new Map(cells.map(c => [c.id, c]))
  function resolve(run: Run) {
    const cell = run.cellId && byId.get(run.cellId)
    if (!cell || cell.orphan || cell.interrupted || !cell.languageKnown || cell.language !== run.language ||
        cell.code !== run.code || cell.status === 'running') return
    return {run, cell}
  }
  const after = resolve(current)
  if (!after) return
  for (const run of runs.slice(index + 1)) {
    if (run.id !== current.id || run.language !== current.language || run.cellId === current.cellId ||
        run.selection !== current.selection || (run.selection && (run.firstLine !== current.firstLine ||
        run.from !== current.from || run.from === undefined))) continue
    const before = resolve(run)
    if (before) return [before, after] as const
  }
}

function ComparedOutput({ cell }: {cell: Cell}) {
  const plots = collectKernelPlots([cell])
  const plot = plots[0]
  const summary = runSummary({...cell, outputs: cell.outputs.filter(o => !isKernelPlotOutput(o))})
  return <>
    {summary && <pre className="code-object-preview">{summary}</pre>}
    {plots.length > 1 ? <KernelPlotGallery cells={[cell]} /> : plot &&
      <KernelPlotImage mediaType={plot.mediaType} data={plot.data} imageId={plot.id} />}
  </>
}

export type Pair = NonNullable<ReturnType<typeof comparisonPair>>
export function RunComparison({ pair, close }: {pair: Pair; close: () => void}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const diff = useMemo(() => {
    if (pair[0].run.code === pair[1].run.code) return null
    try { return scriptEditDiff(pair[0].run.code, pair[1].run.code) }
    catch { return undefined }
  }, [pair])
  return createPortal(<dialog ref={ref} className="code-editor-diff" aria-label={t("运行结果对比")} onCancel={close}>
    <header><strong>{t("运行结果对比")} · {pair[1].run.label}</strong>
      <Button size="icon" variant="ghost" aria-label={t("收起差异预览")} onClick={close}><关闭图标 /></Button>
    </header>
    {diff ? <DiffLines lines={diff} omitted={[]} /> : <span className="hint">
      {diff === null ? t("执行代码相同") : t("差异过大，请缩小修改范围后重试")}
    </span>}
    <div className="run-comparison">
      {pair.map(({run,cell},i) => <section key={cell.id}>
        <strong>{i ? t("所选执行") : t("此前执行")} #{cell.n} · {run.language} · L{run.firstLine ?? 1}</strong>
        <div className="hint">{new Date(run.at).toLocaleString()} · {cell.status} {run.elapsedMs != null && '· ' + run.elapsedMs + ' ms'}</div>
        <ComparedOutput cell={cell} />
      </section>)}
    </div>
  </dialog>, document.body)
}
