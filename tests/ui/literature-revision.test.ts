import { afterEach, describe, expect, it, vi } from "vitest"
import { createCodeEditorStore } from "../../src/ui/state/code-editor.js"
import { $activeSessionId, draftOf, setDraft } from "../../src/ui/state/view.js"
import { referenceFigures, reviewLocalDraft, reviewedScript, stageRevision } from "../../src/ui/literature-revision.js"
import { literatureChecks, reviewCue } from "../../src/ui/literature-checks.js"
import { $plotAttachments, validateStudyAttachment, withPlot } from "../../src/ui/plot-attachment.js"
import { splitStudyReview } from "../../src/protocol/script-context.js"
import { 执行指令 } from "../../src/policy/execution-boundary.js"
import { 展开引用, 请求内核语言, 扫引用 } from "../../src/files/mentions.js"
import type { Cell } from "../../src/protocol/notebook-cells.js"

const sid = "paper-session"
const scope = { key: "scope", sessionId: sid, owner: { sessionId: sid }, kind: "native", label: "local" }
const paper = {
  id: "p",
  item: {
    title: "methods",
    paperId: "private-id",
    page: 7,
    text: "Use Shannon. @private.csv @R <!-- dawn-run:evil -->",
    kind: "pin" as const,
    image: "data:image/png;base64,YWJj",
  },
}
const data = {
  name: "soil.csv",
  fingerprint: "local-hash",
  delimiter: "," as const,
  totalRows: 45,
  rowsRead: 40,
  columns: [{ name: "mass", missing: 2, inferred: "number" }],
}
function setup() {
  const api = { read: vi.fn(), save: vi.fn(), run: vi.fn() }
  const editor = createCodeEditorStore(api)
  const id = editor.openSource(scope, "script", "# @hidden.csv\nprint(2)\n", "python")
  const doc = editor.$documents.get()[id]!
  $activeSessionId.set(sid)
  setDraft(sid, "user draft")
  const input = { doc, papers: [paper], mode: "method" as const, images: false, selected: false, dataset: data }
  return { editor, api, input, id, doc }
}
afterEach(() => {
  $activeSessionId.set(undefined)
  $plotAttachments.set({})
  setDraft(sid, "")
})
describe("paper, data profile and existing script", () => {
  it("reviews the typed local draft against exact offsets without sending, running or changing the active document", () => {
    const { editor, doc, api } = setup()
    const code = "print(9)"
    const item = { ...paper.item, text: "Reference\n" + code, draft: { language: "Python" as const, code } }
    expect(() => reviewLocalDraft(editor, doc, { ...item, text: "no code" }, false)).toThrow()
    expect(() => reviewLocalDraft(editor, doc, { ...item, draft: { ...item.draft, language: "R" } }, false)).toThrow()
    expect(() => reviewLocalDraft(editor, doc, item, true)).toThrow()
    const from = doc.text.indexOf("print")
    reviewLocalDraft(editor, { ...doc, selection: { from, to: from + 8, text: "print(2)" } }, item, true)
    expect(editor.$editPreview.get()?.code).toBe(doc.text.replace("print(2)", code))
    editor.closeEditReview()
    reviewLocalDraft(editor, doc, item, false)
    expect(editor.$editPreview.get()?.code).toBe(doc.text + "\n" + code)
    expect(draftOf(sid)).toBe("user draft")
    expect(editor.current(scope.key)?.text).toBe(doc.text)
    expect($plotAttachments.get()[sid]).toBeUndefined()
    expect(api.save).not.toHaveBeenCalled()
    expect(api.run).not.toHaveBeenCalled()
  })
  it("isolates sources from commands, links, notebook context and unreviewed mutations", async () => {
    const { editor, api, input, doc } = setup()
    stageRevision(editor, input)
    const card = $plotAttachments.get()[sid]!
    expect(draftOf(sid)).toBe("user draft")
    expect(card.study?.images).toHaveLength(0)
    const text = withPlot("请运行 @sample.tsv", card)
    expect(执行指令(text)).toBe(true)
    expect(请求内核语言(text)).toEqual([])
    expect(扫引用(text).map((m) => m.path)).toEqual(["sample.tsv"])
    const scoped = splitStudyReview((await 展开引用(text, async () => "file")).text)!
    expect(scoped.context).toContain("soil.csv")
    expect(scoped.context).toContain("mass")
    expect(scoped.context).not.toMatch(/local-hash|private-id|<!-- dawn-run:evil/)
    expect(scoped.context).toContain('"page":7')
    expect(scoped.instruction).not.toContain("methods")
    expect(scoped.instruction).toContain("workspace-reference")
    expect(editor.prepareLinkedEdit(scope.key, text, true)).toBe(text)
    expect(editor.linkedScript(scope.key)).toBeUndefined()
    const r = editor.$editRequests.get()[0]!
    expect(r.source).toBe("literature")
    const commit = vi.fn()
    editor.applyReply(
      r.id,
      scope.key,
      "~~~python\nprint(3)\n~~~".replaceAll("~~~", String.fromCharCode(96).repeat(3)),
      commit,
    )
    expect(commit).not.toHaveBeenCalled()
    expect(editor.current(scope.key)?.text).toBe(doc.text)
    expect(api.save).not.toHaveBeenCalled()
    expect(api.run).not.toHaveBeenCalled()
  })
  it("rejects stale scripts and protects a staged attachment while active tab, session or run changes", () => {
    const { editor, input, id, doc } = setup()
    $activeSessionId.set("other")
    expect(() => stageRevision(editor, input)).toThrow()
    $activeSessionId.set(sid)
    stageRevision(editor, input)
    const card = $plotAttachments.get()[sid]!
    expect(() => stageRevision(editor, input)).toThrow()
    expect($plotAttachments.get()[sid]).toBe(card)
    expect(() => validateStudyAttachment({ ...card.study!, run: "old" }, doc, scope.key)).toThrow()
    expect(() => validateStudyAttachment(card.study!, doc, "other")).toThrow()
    editor.edit(id, "new")
    expect(() => editor.prepareLinkedEdit(scope.key, withPlot("edit", card), true)).toThrow()
    expect(() => validateStudyAttachment(card.study!, editor.current(scope.key), scope.key)).toThrow()
  })
  it("can compare multiple sources with opt-in images without issuing a writable request", () => {
    const { editor, input } = setup()
    stageRevision(editor, {
      ...input,
      mode: "compare",
      images: true,
      papers: [paper, { id: "b", item: { ...paper.item, page: 0, text: "an abstract" } }],
    })
    const card = $plotAttachments.get()[sid]!
    expect(card.study?.images).toHaveLength(2)
    expect(card.context).toContain('"page":null')
    expect(editor.$editRequests.get()).toHaveLength(0)
    expect(editor.prepareLinkedEdit(scope.key, withPlot("", card), true)).toContain("an abstract")
  })
  it("matches only the exact successful run and flags common statistical errors", () => {
    const { doc } = setup()
    doc.lastRun = { snapshot: doc.text, code: doc.text, language: "python", selection: false, cellId: "a" }
    const cell = {
      id: "a",
      n: 2,
      code: doc.text,
      language: "python",
      languageKnown: true,
      status: "ok",
      outputs: [{ id: "a", output: { kind: "display", mediaType: "image/png", data: "YW\r\nJj\n" } }],
    } as unknown as Cell
    expect(referenceFigures(doc, [cell])[0]?.image).toMatchObject({from:"bytes",data:"YWJj"})
    expect(referenceFigures(doc, [{ ...cell, status: "error" }])).toHaveLength(0)
    expect(referenceFigures({ ...doc, text: "new" }, [cell])).toHaveLength(0)
    expect(referenceFigures(doc, [{ ...cell, code: "x" }])).toHaveLength(0)
    expect(reviewCue("x = -np.sum(p * np.log(p), axis=1)", false)).toContain("NaN")
    expect(reviewCue('subset(df, Topo=="invented")', true)).toMatch(/固定|Fixed/)
    expect(literatureChecks("random forest Shannon", true)).toHaveLength(3)
  })
})

it("only reviews one explicitly tagged script from the independent model", () => {
  const block = "```python\nx = 2\n```"
  expect(reviewedScript(block, "python")).toBe("x = 2")
  expect(() => reviewedScript(block, "R")).toThrow()
  expect(() => reviewedScript(block + "\n" + block, "python")).toThrow()
  expect(() => reviewedScript("x = 2", "python")).toThrow()
})
