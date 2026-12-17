import { randomUUID } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SessionManager } from "@earendil-works/pi-coding-agent"
import { afterEach, expect, it } from "vitest"
import { readReplyFork, openFork } from "../../src/runtime/pi-fork.js"
import { branchRoute, 续接或新建 } from "../../src/runtime/pi-resume.js"
import { 还原历史 } from "../../src/runtime/history.js"
import { 写一段pi记录 } from "../helpers/pi-record.js"

const dirs: string[] = []
function source() {
  const dir = mkdtempSync(join(tmpdir(), "dawn-reply-fork-"))
  dirs.push(dir)
  const path = 写一段pi记录(dir, [
    { who: "user", text: "查看数据" },
    { who: "agent", text: "读取中", 调: { id: "tc", name: "read", args: {}, 出: "A = 42" } },
    { who: "agent", text: "已核对" },
  ])
  return { dir, path, sm: SessionManager.open(path) }
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("只持久化选中回答的祖先，保持原图、工具、压缩和当时模型，重启后仍能继续分支", () => {
  const { dir, path, sm } = source()
  const first = sm.getLeafId()!
  sm.appendModelChange("test", "old")
  sm.appendCompaction("之前的摘要", first, 5000)
  sm.appendMessage({ role: "user", content: [{ type: "image", mimeType: "image/png", data: "YWJj" }], timestamp: 1 })
  const selected = sm.appendMessage({ role: "assistant", content: [{ type: "text", text: "已核对" }], stopReason: "stop", timestamp: 2 } as never)
  const prefix = sm.getBranch()
  sm.appendModelChange("test", "later")
  sm.appendMessage({ role: "user", content: "不带入分支", timestamp: 3 })
  sm.appendMessage({ role: "assistant", content: [{ type: "text", text: "已核对" }], stopReason: "stop", timestamp: 4 } as never)
  const before = readFileSync(path)
  const snapshot = readReplyFork(path, selected)
  expect(snapshot.entries).toEqual(prefix)
  expect(branchRoute(snapshot.entries)).toEqual({ provider: "test", model: "old" })
  const out = join(dir, "new")
  const child = openFork(snapshot, dir, out, randomUUID())
  expect(child.getHeader()?.parentSession).toBe(path)
  expect(child.getSessionId()).not.toBe(sm.getSessionId())
  expect(child.getEntries()).toEqual(prefix)
  const resumed = 续接或新建(dir, out)
  expect(resumed.getBranch()).toEqual(prefix)
  expect(还原历史(resumed.getBranch()).at(-1)).toMatchObject({ branchEntryId: selected })
  expect(readReplyFork(resumed.getSessionFile(), first).entries).toEqual(sm.getBranch(first))
  resumed.appendMessage({ role: "user", content: "只在分支里", timestamp: 5 })
  expect(readFileSync(path)).toEqual(before)
})

it("拒绝用户发言、未完成的工具交互、被撤回的回答和不存在的记录", () => {
  const { path, sm } = source()
  const [user, progress, tool, answer] = sm.getBranch()
  sm.branch(tool!.id)
  sm.appendMessage({ role: "assistant", content: [{ type: "text", text: "已核对" }], stopReason: "stop" } as never)
  for (const id of [user!.id, progress!.id, tool!.id, answer!.id, "missing"]) {
    expect(() => readReplyFork(path, id)).toThrow("无法分支")
  }
  expect(() => readReplyFork(undefined, answer!.id)).toThrow("无法分支")
})
