import { useEffect, useRef, useState } from "react"
import type { TranscriptItem } from "../protocol/index.js"
import type { Cell } from "../protocol/notebook-cells.js"
import type { AnalysisExcerpt, LiteratureReference } from "../protocol/literature-window.js"
import type { CodeDocument } from "./state/code-editor.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

type Suggestion = Pick<AnalysisExcerpt, "kind" | "label" | "text">
export function analysisOptions(
  document: CodeDocument | undefined,
  cells: readonly Cell[],
  turns: readonly TranscriptItem[] = [],
): Suggestion[] {
  const choices: Suggestion[] = []
  const add = (item: Suggestion) => {
    if (!item.text.trim()) return
    const partial = item.text.length > 12_000
    choices.push({
      ...item,
      label: item.label.slice(0, 260) + (partial ? t(" · 前 12000 字符") : ""),
      text: item.text.slice(0, 12_000),
    })
  }
  if (document) {
    const basename = (document.path || document.draftPath || document.language).split(/[/\\]/).at(-1)
    const selected = document.selection
    const text =
      selected?.text && document.text.slice(selected.from, selected.to) === selected.text ? selected.text : ""
    if (text) add({ kind: "script", label: basename + " · " + t("编辑器选段"), text })
    add({ kind: "script", label: basename + " · " + t("编辑器快照（可能尚未执行）"), text: document.text })
  }
  for (const cell of cells.slice(-20).reverse()) {
    if (!cell.languageKnown || cell.orphan || cell.status !== "ok" || cell.interrupted) continue
    const label = [cell.language, "#" + cell.n, cell.startedAt && new Date(cell.startedAt).toLocaleString()]
      .filter(Boolean)
      .join(" · ")
    // No private reasoning, transcript history, stderr or HTML in this picker.
    const output = cell.outputs
      .slice(0, 120)
      .flatMap(({ output }) => {
        if (output.kind === "stream" && output.stream === "stdout") return [output.text.slice(0, 12001)]
        if (
          (output.kind === "result" || output.kind === "display") &&
          output.mediaType === "text/plain" &&
          !output.tooLarge
        )
          return [output.data.slice(0, 12001)]
        return []
      })
      .join("\n")
    add({ kind: "result", label: label + " · " + t("运行输出摘录"), text: output })
    add({ kind: "executed", label: label + " · " + t("已执行代码"), text: cell.code })
  }
  let recent = 0
  for (let i = turns.length - 1; i >= 0 && recent < 5; i--) {
    const turn = turns[i]!
    if (turn.type !== "turn" || turn.who !== "agent" || !turn.final || turn.progress || !turn.text.trim()) continue
    recent++
    const label = t("会话答复（未经运行核验）") + " · " + (turn.at ? new Date(turn.at).toLocaleString() : "#" + recent)
    add({ kind: "answer", label, text: turn.text })
  }
  return choices
}

export function ReviewAnalysis({
  item,
  choices,
  project,
  session,
  close,
  valid,
}: {
  item: LiteratureReference
  choices: Suggestion[]
  project: string
  session: string
  close: () => void
  valid: () => boolean
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [index, pick] = useState(0)
  const [range, setRange] = useState<[number, number]>()
  const [busy, send] = useState(false)
  const [error, setError] = useState("")
  const row = choices[index]
  useEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const text = range ? row?.text.slice(...range) : row?.text
  const label = row ? row.label + (range ? " · " + (range[0] + 1) + "–" + range[1] : "") : ""
  async function offer() {
    if (!row || !text?.trim() || !window.literatureHost || busy) return
    if (!valid()) return setError(t("目标会话已变化，请重新确认"))
    send(true)
    try {
      await window.literatureHost.evidence({
        kind: row.kind,
        label,
        text,
        paperId: item.paperId,
        page: item.page,
        project,
        session,
      })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      send(false)
    }
  }
  return (
    <dialog
      className="lit-review"
      ref={modal}
      aria-label={t("关联分析证据")}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <h3>{t("关联分析证据")}</h3>
      <p>
        {item.title} · {item.page ? tf("第 {0} 页", item.page) : t("文献摘要")}
      </p>
      <p>
        {project} · {session}
      </p>
      {row ? (
        <>
          <select
            className="control"
            aria-label={t("选择代码或结果")}
            value={index}
            onChange={(e) => {
              pick(Number(e.target.value))
              setRange(undefined)
            }}
          >
            {choices.map((option, i) => (
              <option key={i} value={i}>
                {option.label}
              </option>
            ))}
          </select>
          <textarea
            className="control"
            aria-label={t("分析证据预览")}
            ref={area}
            readOnly
            value={text}
            spellCheck={false}
          />
          <div className="lit-actions">
            {range ? (
              <Button onClick={() => setRange(undefined)}>{t("恢复完整摘录")}</Button>
            ) : (
              <Button
                onClick={() => {
                  const box = area.current!
                  if (box.selectionEnd > box.selectionStart) {
                    setRange([box.selectionStart, box.selectionEnd])
                    setError("")
                  } else setError(t("请先在预览中选中要保留的文本"))
                }}
              >
                {t("只保留选段")}
              </Button>
            )}
            <span>{text?.length} / 12000</span>
          </div>
          <p>{t("只将以上内容和来源标签带到本机文献窗口。请检查敏感信息，确认后仍需在文献页保存。")}</p>
        </>
      ) : (
        <p>{t("请打开当前会话的脚本，或先完成一次有文本输出的分析。")}</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="lit-actions">
        <Button onClick={close}>{t("取消")}</Button>
        <Button variant="primary" onClick={() => void offer()} disabled={!text?.trim() || busy}>
          {t("确认带入文献")}
        </Button>
      </div>
    </dialog>
  )
}
