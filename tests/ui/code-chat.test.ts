import { it, expect, vi } from "vitest"
import { createCodeEditorStore, type EditorScope } from "../../src/ui/state/code-editor.js"
import { correctedFragment } from "../../src/ui/chat-repair.js"
import { commitDraft } from "../../src/ui/chat-edits.js"
import type { Cell } from "../../src/protocol/notebook-cells.js"

const scope: EditorScope = {
  key: "session",
  label: "local",
  owner: { sessionId: "s" },
  sessionId: "s",
  kind: "native",
}
function fixture() {
  let i = 0
  return createCodeEditorStore({ read: vi.fn(), save: vi.fn(), run: async () => ({ cellId: "cell-" + ++i }) })
}
it("bounds 500 background runs without evicting the edited or linked document", async () => {
  const store = fixture()
  const active = store.openSource(scope, "active", "print(1)", "python")
  store.linkScript(active, "analysis.py")
  const changed = store.openSource(scope, "changed", "x=1", "python", false)
  await store.run(changed)
  store.edit(changed, "x=2")
  for (let i = 0; i < 500; i++)
    await store.run(store.openSource(scope, String(i), "print(" + i + ")", "python", false))
  expect(store.current(scope.key)?.id).toBe(active)
  expect(store.$linkedScripts.get()[scope.key]?.documentId).toBe(active)
  expect(store.$documents.get()[changed]?.text).toBe("x=2")
  expect(Object.keys(store.$documents.get())).toHaveLength(32)
  expect(store.$runs.get()).toHaveLength(30)
})
it("repairs only the exact CRLF selection, rejects stale drafts and mismatched replies", async () => {
  const store = fixture()
  const code = "print(x)"
  const id = store.openSource(scope, "original", code + "\r\n" + code + "\r\nprint(99)", "python")
  const cellId = await store.run(id, { from: 9, to: 17, text: code, fromLine: 2 })
  const doc = store.current(scope.key)!
  const cell: Cell = {
    id: cellId!,
    n: 1,
    who: "you",
    languageKnown: true,
    code,
    language: "python",
    status: "error",
    outputs: [],
  }
  expect(correctedFragment(doc, cell, "```R\nprint(2)\n```")).toBeUndefined()
  expect(correctedFragment(doc, { ...cell, interrupted: true }, "print(2)")).toBeUndefined()
  const change = correctedFragment(doc, cell, "print(2)")!
  expect(change.after).toBe("print(x)\r\nprint(2)\r\nprint(99)")
  expect(change.target).toMatchObject({ from: 9, text: "print(2)" })
  store.edit(id, "manual edit")
  expect(() => commitDraft(store, doc, change)).toThrow()
  expect(store.current(scope.key)?.text).toBe("manual edit")
})
it("rejects a delayed response after switching scripts, including an identical draft", () => {
  const store = fixture()
  store.openSource(scope, "a", "x=1", "python")
  const doc = store.current(scope.key)!
  store.openSource(scope, "b", "x=1", "python")
  expect(() => commitDraft(store, doc, { after: "x=2", lines: [] })).toThrow()
  expect(store.current(scope.key)?.text).toBe("x=1")
})

import { executedInTurn } from "../../src/ui/chat-edits.js"
import type { TranscriptItem } from "../../src/protocol/index.js"
it("links only matching language and code before the same agent reply", () => {
  const c: Cell = {
    id: "call",
    language: "R",
    languageKnown: true,
    who: "agent",
    n: 1,
    status: "ok",
    code: "print(2)",
    outputs: [],
  }
  const index = new Map([[c.id, c]])
  const items = [
    { type: "tool", id: "call", name: "run_code", status: "ok" },
    { type: "turn", who: "agent", id: "reply", text: "ok", final: true },
    { type: "turn", who: "user", id: "next", text: "next", final: true },
    { type: "turn", who: "agent", id: "later", text: "ok", final: true },
  ] as TranscriptItem[]
  expect(executedInTurn(items, index, "reply", "r", c.code)).toBe(c)
  expect(executedInTurn(items, index, "reply", "python", c.code)).toBeUndefined()
  expect(executedInTurn(items, index, "reply", "r", "print(3)")).toBeUndefined()
  expect(executedInTurn(items, index, "later", "r", c.code)).toBeUndefined()
})
