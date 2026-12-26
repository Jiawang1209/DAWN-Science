import { useMemo, useState } from 'react'
import { CodeLines } from './code-lines.js'
import { Button } from './primitives.js'
import { KernelPlotImage } from './kernel-plot-image.js'
import { collectKernelPlots } from './kernel-plot-model.js'
import { t, tf } from './i18n/index.js'
import type { Cell } from '../protocol/notebook-cells.js'

/** Mount with key={scopeKey} to isolate selection and open dialogs between conversations. */
export function KernelPlotGallery({ cells, source, results, resultPanel = false }: { resultPanel?: boolean; results?: import('./science-results.js').ResultLinks | undefined; cells: readonly Cell[]; source?:(cellId:string)=>(()=>void)|undefined }) {
  const plots = useMemo(() => collectKernelPlots(cells), [cells])
  // null follows the live tail. An explicitly selected older identity stays pinned as output streams in.
  const [selected, setSelected] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [compare,setCompare]=useState<string>()
  const previous=compare?plots.find(p=>p.id===compare):undefined
  const pinned = selected === null ? -1 : plots.findIndex(plot => plot.id === selected)
  const index = pinned < 0 ? plots.length - 1 : pinned
  const plot = plots[index]
  if (!plot) return null
  const origin=results?.outputs.get(plot.outputId)
  const locate=source?.(plot.cellId)
  function attach(item: typeof plots[number]) {
    const cell = results?.outputs.get(item.outputId)
    return resultPanel && results && cell ? () => results.ask(cell, item.outputId) : undefined
  }
  const select = (next: number) => {
    const item = plots[next]
    if (item) setSelected(next === plots.length - 1 ? null : item.id)
  }
  const caption = tf("会话图形 · 执行 {0} · {1}", plot.n, plot.language ?? t("语言未记录"))
  const navigation = <>
    <Button size="sm" variant="ghost" aria-keyshortcuts="ArrowLeft" disabled={index === 0} onClick={() => select(index - 1)}>{t("上一张图")}</Button>
    <span className="kernel-plot-count" aria-live="polite">{index + 1} / {plots.length}</span>
    <Button size="sm" variant="ghost" aria-keyshortcuts="ArrowRight" disabled={index === plots.length - 1} onClick={() => select(index + 1)}>{t("下一张图")}</Button>
  </>
  return <section className="kernel-plot-gallery" aria-label={t("会话图形历史")}>
    <header><span>{caption}</span><Button size="sm" variant="ghost" aria-expanded={historyOpen} onClick={() => setHistoryOpen(value => !value)}>{t("图形列表")}</Button></header>
    <KernelPlotImage onAttach={attach(plot)} mediaType={plot.mediaType} data={plot.data} imageId={plot.id} caption={caption}
      navigation={navigation} onBrowse={plots.length > 1 ? delta => select(index + delta) : undefined} />
    {historyOpen ? <select className="control" aria-label={t("选择历史图形")} value={plot.id} onChange={event => select(plots.findIndex(plot => plot.id === event.target.value))}>
      {plots.map((plot, index) => <option key={plot.id} value={plot.id}>{tf("图形 {0} · 执行 {1} · {2}", index + 1, plot.n, plot.language ?? t("语言未记录"))}</option>)}
    </select> : null}
    {source || (origin && (!resultPanel || plots.length>1))?<div className="studio-row">
      {!resultPanel && origin && results ? <Button size="sm" variant="ghost" onClick={()=>results.ask(origin,plot.outputId)}>{t("添加到对话")}</Button> : null}
      {locate?<Button size="sm" variant="ghost" onClick={locate}>{t("定位绘图片段")}</Button>:null}
      {plots.length>1?<Button size="sm" variant="ghost" aria-pressed={!!previous} onClick={()=>setCompare(previous?undefined:plot.id)}>{previous?t("结束图形对照"):t("固定此图以对照")}</Button>:null}
    </div>:null}
    {previous && previous.id!==plot.id?<KernelPlotImage onAttach={attach(previous)} mediaType={previous.mediaType} data={previous.data} imageId={previous.id} caption={tf("会话图形 · 执行 {0} · {1}",previous.n,previous.language??t("语言未记录"))} />:null}
    {plot.code ? <details className="kernel-plot-code"><summary>{t("查看绘图代码")}</summary><pre data-wrap="true"><code><CodeLines text={plot.code} /></code></pre></details> : null}
  </section>
}
