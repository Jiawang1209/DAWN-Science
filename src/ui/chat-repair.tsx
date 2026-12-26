import { useEffect, useRef, useState } from "react"
import { useStore } from "@nanostores/react"
import type { Cell } from "../protocol/notebook-cells.js"
import type { CodeDocument, CodeSelection, CodeEditorStore } from "./state/code-editor.js"
import type { ResultLinks } from "./science-results.js"
import { commitDraft } from "./chat-edits.js"
import { CodeLines } from "./code-lines.js"
import { needsReview, reviewedRange, scriptEditDiff } from "./code-editor-ai.js"
import { unfence } from "./code-revisions.js"
import { retryable } from "./retryable.js"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"

export function correctedFragment(doc: CodeDocument, cell: Cell, raw: string) {
  const last = doc.lastRun
  if (
    !last ||
    last.cellId !== cell.id ||
    last.snapshot !== doc.text ||
    last.code !== cell.code ||
    last.language !== cell.language ||
    doc.language !== cell.language ||
    !cell.code.trim() ||
    cell.interrupted ||
    cell.status !== "error" ||
    doc.saving ||
    doc.running
  )
    return
  const fence = /^\x60{3}([^\n]*)/.exec(raw.trim())?.[1]?.trim()
  if (fence && !(cell.language === "R" ? /^r$/i : /^python3?$|^py$/i).test(fence)) return
  const newline = doc.text.includes("\r\n") ? "\r\n" : "\n"
  const code = unfence(raw).replace(/\r?\n/g, newline).trimEnd()
  if (!code.trim() || code.includes("```") || code.length > 64000 || code.trim() === last.code.trim()) return
  const from = last.selection ? last.from : 0
  if (from === undefined) return
  const offset = doc.text.replace(/\r\n/g, "\n").slice(0, from).replace(/\n/g, newline).length
  if (doc.text.slice(offset, offset + last.code.length) !== last.code) return
  const after =
    doc.text.slice(0, offset) +
    code +
    (last.code.endsWith("\n") ? newline : "") +
    doc.text.slice(offset + last.code.length)
  const range = reviewedRange(doc.text, after, from, last.code)
  const lines = scriptEditDiff(doc.text, after)
  if (!range || needsReview(lines)) return
  return { after, lines, target: last.selection ? range : ("all" as const) }
}

type Fix = { id: string; text: string; selection?: CodeSelection }
const fixes = new WeakMap<CodeEditorStore, Map<string, Fix>>()
function retained(store: CodeEditorStore) {
  let rows = fixes.get(store)
  if (!rows) {
    rows = new Map()
    fixes.set(store, rows)
  }
  return rows
}
export function ChatRepair({
  links,
  cell,
  documentId,
}: {
  links: ResultLinks
  cell: Cell
  documentId: string | undefined
}) {
  const { store, scope } = links
  const docs = useStore(store.$documents)
  const active = useStore(store.$active)[scope.key]
  const key = JSON.stringify([scope.key, cell.id])
  const [fixed, setFixed] = useState<Fix | undefined>(() => retained(store).get(key))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState("")
  const ticket = useRef("")
  function cancel() {
    const token = ticket.current
    ticket.current = ""
    if (token && scope.sessionId) void store.progress?.(scope.sessionId, token, true).catch(() => {})
  }
  useEffect(() => () => cancel(), [scope.key, cell.id])
  const error = cell.outputs.find((o) => o.output.kind === "error")?.output
  if (
    error?.kind !== "error" ||
    error.ename === "KeyboardInterrupt" ||
    cell.interrupted ||
    !cell.languageKnown ||
    !cell.language ||
    cell.orphan ||
    cell.status !== "error"
  )
    return null
  const current = active && docs[active]
  const doc = documentId ? docs[documentId] : undefined
  const rerun = fixed && docs[fixed.id]
  if (
    fixed &&
    rerun &&
    (rerun.chatOnly || active === fixed.id) &&
    rerun.text === fixed.text &&
    rerun.lastRun?.cellId === cell.id
  )
    return (
      <div className="science-diagnostic">
        <Button
          size="sm"
          disabled={rerun.running || rerun.saving}
          onClick={() => {
            if (!links.current?.(cell) || store.$documents.get()[rerun.id] !== rerun) return
            void store.run(fixed.id, fixed.selection, cell.id).catch((e) => setNotice(String(e)))
          }}
        >
          {t("运行修复后的代码")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            store.activate(scope.key, rerun.id)
            links.show()
          }}
        >
          {t("回到原脚本")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            try {
              const before = rerun.lastRun!.snapshot
              commitDraft(store, rerun, { after: before, lines: scriptEditDiff(rerun.text, before) })
              retained(store).delete(key)
              setFixed(undefined)
              setNotice("")
            } catch (e) {
              setNotice(String(e))
            }
          }}
        >
          {t("撤回本次修复")}
        </Button>
        <details className="repair-source">
          <summary>{t("查看修复片段")}</summary>
          <pre><code><CodeLines text={fixed.selection?.text ?? fixed.text} /></code></pre>
        </details>
        {notice}
      </div>
    )
  if (
    !busy &&
    (documentId
      ? !doc ||
        (!doc.chatOnly && doc !== current) ||
        doc.lastRun?.cellId !== cell.id ||
        doc.text !== doc.lastRun.snapshot
      : cell.who !== "agent")
  )
    return null
  async function repair(automatic = false) {
    if (ticket.current || !links.current?.(cell) || error?.kind !== "error" || !cell.language) return
    const token = crypto.randomUUID()
    ticket.current = token
    setBusy(true)
    setNotice("")
    try {
      if (automatic && !retryable(cell.code, cell.language)) return
      const source = doc ?? store.adoptFailure(scope, cell)
      const raw = await store.suggest(
        source.id,
        "selection",
        {
          language: cell.language,
          selection: cell.code,
          diagnostic: (error.ename + " " + error.evalue).slice(0, 2000),
          instruction:
            "Fix only the failing fragment. Preserve indentation, inputs and scientific intent. Return its complete replacement without prose.",
        },
        token,
      )
      if (ticket.current !== token || !links.current?.(cell)) return
      const change = correctedFragment(source, cell, raw)
      if (!change) throw new Error(t("请在编辑器中检查修改范围"))
      commitDraft(store, source, change)
      const fragment = change.target === "all" ? change.after : change.target.text
      if (
        automatic &&
        retryable(fragment, cell.language) &&
        store.$documents.get()[source.id]?.text === change.after &&
        links.current?.(cell)
      ) {
        await store.run(source.id, change.target === "all" ? undefined : change.target, cell.id)
        return
      }
      if (automatic) setNotice(t("修改超出自动运行范围，请检查草稿"))
      const fix: Fix = {
        id: source.id,
        text: change.after,
        ...(change.target === "all" ? {} : { selection: change.target }),
      }
      const rows = retained(store)
      rows.set(key, fix)
      if (rows.size > 8) rows.delete(rows.keys().next().value!)
      setFixed(fix)
    } catch (e) {
      if (ticket.current === token) setNotice(String(e))
    } finally {
      if (ticket.current === token) {
        ticket.current = ""
        setBusy(false)
      }
    }
  }
  return (
    <div className="science-diagnostic">
      {busy ? (
        <Button
          size="sm"
          onClick={() => {
            cancel()
            setBusy(false)
          }}
        >
          {t("终止建议")}
        </Button>
      ) : (
        <Button
          size="sm"
          disabled={!!doc?.saving || !!doc?.running}
          data-tooltip={t("将向当前模型发送失败片段和报错")}
          onClick={() => void repair()}
        >
          {t("AI 修复")}
        </Button>
      )}
      {!busy && retryable(cell.code, cell.language) && (
        <Button
          size="sm"
          variant="ghost"
          disabled={!!doc?.saving || !!doc?.running}
          data-tooltip={t("只对简单运算重跑一次")}
          onClick={() => void repair(true)}
        >
          {t("修复并重跑一次")}
        </Button>
      )}
      {notice && <span role="status">{notice}</span>}
    </div>
  )
}
