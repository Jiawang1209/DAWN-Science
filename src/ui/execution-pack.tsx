import { useState, useRef, useEffect } from "react"
import type { Cell } from "../protocol/notebook-cells.js"
import type { ResultLinks } from "./science-results.js"
import { scriptBundle, type ProjectInput } from "./code-bundle.js"
import { downloadResult } from "./result-check.js"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"

export async function packExecution(cell: Cell, links: ResultLinks, inputs: ProjectInput[]) {
  const { scope, store } = links
  if (
    !scope.sessionId ||
    !cell.languageKnown ||
    !cell.language ||
    cell.orphan ||
    cell.interrupted ||
    cell.status === "running" ||
    !cell.code.trim() ||
    cell.code.startsWith("# inspect_data") ||
    !cell.outputs.length ||
    cell.outputs.some((o) => links.outputs.get(o.id) !== cell)
  )
    throw Error(t("执行记录不完整，无法导出"))
  // The executed fragment is authoritative even after the source file has changed.
  const run = store.$runs
    .get()
    .find(
      (r) =>
        r.cellId === cell.id && r.code === cell.code && store.$documents.get()[r.id]?.scope.key === scope.key,
    )
  const doc = { id: cell.id, text: cell.code, language: cell.language }
  return scriptBundle(
    doc,
    [
      {
        id: cell.id,
        cellId: cell.id,
        language: cell.language,
        code: cell.code,
        snapshot: cell.code,
        selection: false,
        firstLine: run?.firstLine ?? 1,
        at: run?.at ?? cell.startedAt ?? Number.NaN,
        ...(run?.elapsedMs === undefined ? {} : { elapsedMs: run.elapsedMs }),
      },
    ],
    [cell],
    { sessionId: scope.sessionId, environment: store.environment, inputs, recordOutputs: true },
  )
}

export function ExecutionPack({ cell, links, close }: { cell: Cell; links: ResultLinks; close: () => void }) {
  const [inputs, setInputs] = useState<ProjectInput[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState("")
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  async function create() {
    setBusy(true)
    setNotice("")
    try {
      const bytes = await packExecution(cell, links, inputs)
      if (!live.current) return
      downloadResult(
        new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" }),
        "dawn-execution-" + cell.n + ".zip",
      )
      setNotice(t("复现包已生成"))
    } catch (e) {
      if (live.current) setNotice(e instanceof Error ? e.message : String(e))
    } finally {
      if (live.current) setBusy(false)
    }
  }
  return (
    <section className="result-inspector" aria-label={t("打包本次执行")}>
      <div className="science-diagnostic">
        <strong>
          {t("打包本次执行")} · #{cell.n}
        </strong>
        <Button size="sm" variant="ghost" aria-label={t("关闭结果工具")} onClick={close}>
          ×
        </Button>
      </div>
      <p>{t("包含本次执行的代码、文本输出、图形和可用环境信息。请检查敏感内容。")}</p>
      <label>
        {t("附加输入文件")}
        <input
          type="file"
          className="control"
          multiple
          disabled={busy}
          onChange={(event) => {
            setInputs(Array.from(event.target.files ?? [], (file) => ({ path: file.name, file })))
            setNotice("")
          }}
        />
      </label>
      <p className="hint">{t("仅打包本次执行，未独立重跑。依赖的上游变量需另行准备。")}</p>
      <Button size="sm" disabled={busy} onClick={() => void create()}>
        {busy ? t("正在打包…") : t("生成复现 ZIP")}
      </Button>
      <span role="status">{notice}</span>
    </section>
  )
}
