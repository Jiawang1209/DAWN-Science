import type { DirectChange, ReplyStream } from "./code-direct-edit.js"
import type { CodeDocument, CodeEditorStore } from "./state/code-editor.js"
import { reviewedRange, scriptEditForReply } from "./code-editor-ai.js"
import { splitPlot } from "./plot-attachment.js"
import { plotSignature } from "./plot-redraw.js"
import { t } from "./i18n/index.js"

type Binding = { id: string; commit: (change: DirectChange) => void; report: (text: string) => void }
const views = new WeakMap<CodeEditorStore, Binding>()
export function bindEditor(store: CodeEditorStore, binding?: Binding) {
  if (binding) views.set(store, binding)
  else views.delete(store)
}

// The document owns the change. A mounted view supplies its native undo transaction.
export function commitDraft(store: CodeEditorStore, doc: CodeDocument, change: DirectChange) {
  const live = doc.chatOnly ? store.$documents.get()[doc.id] : store.current(doc.scope.key)
  if (
    !live ||
    live.id !== doc.id ||
    live.text !== doc.text ||
    live.path !== doc.path ||
    live.draftPath !== doc.draftPath ||
    live.lastRun !== doc.lastRun ||
    live.running ||
    live.saving ||
    live.language !== doc.language ||
    store.$editPreview.get()
  )
    throw new Error(t("文件内容或状态已变，请重新生成建议"))
  const view = views.get(store)
  if (view && !live.chatOnly) {
    if (view.id !== doc.id) throw new Error(t("请先回到这次修改对应的原脚本"))
    return view.commit(change)
  }
  store.checkpoint(doc.id)
  store.edit(
    doc.id,
    change.after,
    change.target && change.target !== "all" ? change.target : { from: 0, to: 0, text: "" },
  )
}

export function watchChatEdits(
  store: CodeEditorStore,
  scope: string,
  stream: ReplyStream,
  report: (message: string) => void,
) {
  const notify = (message: string) => (views.get(store)?.report ?? report)(message)
  return stream.listen((items, previous) => {
    const doc = store.current(scope)
    if (!doc) return
    const reply = items.at(-1)
    if (!previous?.length || reply?.type !== "turn" || reply.who !== "agent" || !reply.final) return
    if (previous.some((item) => item.id === reply.id && item.type === "turn" && item.final)) return
    const request = scriptEditForReply(store.$editRequests.get(), items, doc.scope.key, reply.id)
    if (!request?.source || request.source === "literature" || request.documentId !== doc.id) return
    if (request.source === "selection" || request.source === "plot") {
      const user = items.findLast(item => item.type === "turn" && item.who === "user")
      const instruction = user?.type === "turn" ? splitPlot(user.text)?.instruction : undefined
      if (instruction && /先看差异|先审阅|preview first|show (?:a |the )?diff/i.test(instruction)) return
    }
    if (request.source === "linked") {
      const user = items.findLast((item) => item.type === "turn" && item.who === "user")
      if (user?.type !== "turn" || user.text.replace(/\r\n/g, "\n") !== request.prompt.replace(/\r\n/g, "\n"))
        return
    }
    try {
      store.applyReply(request.id, doc.scope.key, reply.text, (after, lines) => {
        const target =
          request.source === "plot"
            ? reviewedRange(request.baseline, after, request.selection.from, request.selection.text)
            : undefined
        commitDraft(store, doc, { after, lines, target })
        if (!target || !request.redrawCellId) return
        const live = store.current(doc.scope.key)
        const data = plotSignature(request.selection.text, request.language)
        if (
          !data ||
          plotSignature(target.text, request.language) !== data ||
          live?.id !== request.documentId ||
          live.lastRun?.cellId !== request.redrawCellId ||
          live.text !== after
        ) {
          notify(t("已修改草稿，绘图范围或数据已改变，请手动运行"))
          return
        }
        void store.run(live.id, target, request.redrawCellId).catch((error) => notify(String(error)))
      })
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error))
    }
  })
}

// Repeated code in a later question must never inherit a previous turn's result.
export function executedInTurn(
  items: readonly import("../protocol/index.js").TranscriptItem[],
  index: ReadonlyMap<string, import("../protocol/notebook-cells.js").Cell>,
  replyId: string,
  language: string,
  code: string,
) {
  const end = items.findLastIndex((item) => item.id === replyId && item.type === "turn" && item.who === "agent")
  const lang = language === "r" ? "R" : "python"
  for (let i = end - 1; i >= 0; i--) {
    const item = items[i]!
    if (item.type === "turn" && item.who === "user") break
    if (item.type !== "tool" || item.name !== "run_code") continue
    const cell = index.get(item.id)
    if (
      cell?.languageKnown &&
      cell.language === lang &&
      cell.code.replace(/\r\n/g, "\n").trimEnd() === code.trimEnd()
    )
      return cell
  }
}

// Attach each execution once, below the last answer of its user turn.
export function analysisTools(items:readonly import("../protocol/index.js").TranscriptItem[],replyId:string,scriptTools:Set<string>) {
  const end=items.findIndex(o=>o.type==="turn" && o.id===replyId)
  const answer=items[end]
  if (answer?.type!=="turn" || answer.who!=="agent" || !answer.final) return []
  for (let i=end+1;i<items.length;i++) if (items[i]?.type==="turn") {
    if ((items[i] as typeof answer).who==="agent") return []
    break
  }
  const tools:string[]=[]
  for (let i=end-1;i>=0;i--) {
    const o=items[i]!
    if(o.type==="turn" && o.who==="user") break
    if(o.type!=="tool" || o.status==="running") continue
    const code=(o.input as {code?:string}|undefined)?.code
    if(o.name==="run_code" && typeof code==="string" && code.trim() && answer.text.includes(code.trim())) continue
    if(scriptTools.has(o.id) || o.name==="run_code") tools.push(o.id)
  }
  return tools.reverse()
}
