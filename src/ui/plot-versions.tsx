import { useState } from "react"
import type { Cell } from "../protocol/notebook-cells.js"
import { isKernelPlotOutput, kernelPlotSource } from "./kernel-plot-model.js"
import { plotSignature } from "./plot-redraw.js"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"

type Source = { code: string; language?: string | undefined }
export function referenceCheck(a: Source, b: Source) {
  const left = plotSignature(a.code, a.language),
    right = plotSignature(b.code, b.language)
  if (!left || !right) return t("无法核验这两版的绘图数据引用。")
  if (a.language !== b.language || left !== right) return t("数据引用或绘图方法不同，不能视为仅修改样式。")
  return t("数据引用相同，未核验内核中变量的实际值。")
}
function single(cell: Cell) {
  if (!cell.languageKnown || !cell.language || cell.orphan || cell.interrupted || cell.status !== "ok") return
  const plots = cell.outputs.filter(isKernelPlotOutput)
  if (plots.length === 1) return plots[0]
}
// Follow explicit, successful kernel guards only. Never infer a parent from order or a shared variable name.
export function plotAncestors(current: Cell, index: ReadonlyMap<string, Cell>) {
  const chain: Cell[] = []
  if (index.get(current.id) !== current || !single(current)) return chain
  let child = current
  while (child.predecessorId && chain.length < 30) {
    const parent = index.get(child.predecessorId)
    if (!parent || parent.n >= child.n || parent.language !== current.language || !single(parent)) break
    chain.push(parent)
    child = parent
  }
  return chain
}

export function PlotVersions({
  cell,
  versions,
  close,
  restore,
}: {
  cell: Cell
  versions: Cell[]
  close: () => void
  restore: (cell: Cell) => void
}) {
  const [id, select] = useState(versions[0]!.id)
  const prior = versions.find((c) => c.id === id) ?? versions[0]!
  const a = single(prior)!.output,
    b = single(cell)!.output
  return (
    <section className="result-inspector" aria-label={t("对照重绘版本")}>
      <div className="science-diagnostic">
        <label>
          {t("对照基准")}{" "}
          <select className="control" value={prior.id} onChange={(e) => select(e.target.value)}>
            {versions.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.n}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="ghost" aria-label={t("关闭版本对照")} onClick={close}>
          ×
        </Button>
      </div>
      <div className="redraw-pair">
        {[prior, cell].map((c) => {
          const o = single(c)!.output
          return (
            <div key={c.id}>
              <strong>
                #{c.n} · {c.language}
              </strong>
              <img alt={"#" + c.n} src={kernelPlotSource(o.mediaType, o.data)} />
              <pre>{c.code}</pre>
            </div>
          )
        })}
      </div>
      <div>
        {a.mediaType === b.mediaType && a.data === b.data ? t("两版图像内容相同") : t("两版图像内容不同")}
      </div>
      <p className="hint">{referenceCheck(prior, cell)}</p>
      <Button size="sm" variant="ghost" onClick={() => restore(prior)}>
        {t("从基准版新建草稿")}
      </Button>
    </section>
  )
}
