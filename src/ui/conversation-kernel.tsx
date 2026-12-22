import { useState } from "react"
import type { KernelState, TranscriptItem } from "../protocol/index.js"
import { cells, type Cell } from "../protocol/notebook-cells.js"
import { StepOutputRow } from "./conversation-code.js"
import { t, tf } from "./i18n/index.js"
import { 三角图标 } from "./icons.js"
import { KernelOutputRow } from "./kernel-output-row.js"
import { Button } from "./primitives.js"
import { ResultActions } from "./science-results.js"

type Output = Cell["outputs"][number]

export function sameExecution(a: Output, b: Output) {
  return a.language === b.language && a.kernelInstanceId === b.kernelInstanceId &&
    a.kernelRevision === b.kernelRevision && a.runId === b.runId
}

// Only raw text belongs with the tool. Keep figures, rendered Markdown,
// exceptions and oversized-output notices at their original positions.
function rawText({ output }: Output) {
  if (output.kind === "stream") return output.text
  if (output.kind !== "error" && !output.tooLarge && !output.mediaType.startsWith("image/") &&
      output.mediaType !== "text/markdown") return output.data
}

function stderr({ output }: Output) {
  return output.kind === "stream" && output.stream === "stderr"
}

/** Use the notebook's ownership rules, including interleaved R/Python executions.
 * Never hide a row behind a process outside the visible history window. */
export function conversationKernelText(
  items: readonly TranscriptItem[], processes: ReadonlyMap<string, string>, reveal?: string,
) {
  if (!items.some(item => item.type === "kernelOutput")) return
  const byTool = new Map<string, Output[]>()
  const folded = new Map<string, Output[]>()
  const hidden = new Set<string>()
  for (const cell of cells(items)) {
    if (cell.who !== "agent" || cell.orphan || !processes.has(cell.id)) continue
    const outputs = cell.outputs.filter(o => o.id !== reveal && !stderr(o) && rawText(o) !== undefined)
    if (!outputs.length) continue
    byTool.set(cell.id, outputs)
    for (const o of outputs) hidden.add(o.id)
  }

  // Manual runs, warnings and history without a visible tool still need an
  // inline entry. Group adjacent chunks from one execution, never across errors.
  let group: Output[] = []
  let length = 0
  let lines = 0
  function flush() {
    if (group.length && (length > 400 || lines > 5)) {
      folded.set(group[0]!.id, group)
      for (const o of group.slice(1)) hidden.add(o.id)
    }
    group = []
    length = lines = 0
  }
  for (const item of items) {
    if (item.type !== "kernelOutput" || item.id === reveal || hidden.has(item.id)) {
      if (group.length) flush()
      continue
    }
    const text = rawText(item)
    const first = group[0]
    if (first && (text === undefined || !sameExecution(first, item) || stderr(first) !== stderr(item))) flush()
    if (text === undefined) continue
    group.push(item)
    length += text.length
    if (length <= 400) lines += text.replace(/\n$/, "").split("\n").length
  }
  flush()
  return { byTool, folded, hidden }
}

export function ConversationKernelText({ outputs, currentKernel, currentKernels, inline = false }: {
  outputs: Output[]
  currentKernel?: string | undefined
  currentKernels?: readonly KernelState[] | undefined
  inline?: boolean
}) {
  const [open, setOpen] = useState(false)
  const first = outputs[0]!
  const content = (!inline || open) && outputs.map((item, i) =>
    <ResultActions key={item.id} id={item.id}>
      <KernelOutputRow item={item} currentKernel={currentKernel} currentKernels={currentKernels}
        showSource={!inline && (!i || !sameExecution(outputs[i - 1]!, item))} />
    </ResultActions>)
  if (!inline) return content

  const source = first.language ? tf("{0} 内核输出", first.language === "R" ? "R" : "Python") : t("内核输出")
  return <StepOutputRow id={first.id}>
    <div className="kernel-text-fold">
      <Button variant="ghost" size="inline" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <三角图标 className={`caret${open ? " open" : ""}`} />
        {source}{stderr(first) ? " · stderr" : ""}
      </Button>
      {open && <div className="kernel-text-body">{content}</div>}
    </div>
  </StepOutputRow>
}
