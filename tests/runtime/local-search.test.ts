import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { localSearch, localSearchTools } from "../../src/runtime/local-search.js"
import { TaskContractSchema } from "../../src/orchestration/task-contract.js"
import { createTaskTools, resolveTaskSettings } from "../../src/subagent/task-tools.js"

let dir: string, cwd: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dawn-search-"))
  cwd = join(dir, "project")
  mkdirSync(cwd)
  vi.stubEnv("PATH", join(dir, "empty"))
  vi.stubEnv("PI_CODING_AGENT_DIR", join(dir, "agent"))
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("unexpected download") }))
  writeFileSync(join(cwd, "data.csv"), "block,value\r\nB01,草地.*\r\nB02,草地02\r\n")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

it("keeps Pi tool names and completes an evidence-bearing read-only search without a download", async () => {
  const settings = resolveTaskSettings(TaskContractSchema.parse({ inputs: ["data.csv"] }), "allow-all", ["grep", "find", "read"])
  const task = createTaskTools(cwd, settings)
  const grep = task.tools.find(t => t.name === "grep")!
  const res = await grep.execute("g", { pattern: "^block", path: "data.csv" })
  expect(res.isError).toBeFalsy()
  expect(res.content[0]?.text).toBe("data.csv:1: block,value")
  expect(res.content[1]?.text).toContain("[task_tool_evidence]")
  expect(task.evidence()).toHaveLength(1)
  expect((await task.tools.find(t => t.name === "find")!.execute("f", { pattern: "*.csv" })).content[0]?.text).toBe("data.csv")
  expect((await grep.execute("x", { pattern: "^block", path: "../" })).isError).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
  expect(localSearchTools(cwd).map(t => t.name)).toEqual(["grep", "find"])
  expect(createTaskTools(cwd, resolveTaskSettings(TaskContractSchema.parse({}), "allow-all", ["read"])).tools.some(t => t.name === "grep")).toBe(false)
})

it("handles literal matches, UTF-8, case, glob filters, context and result limits", async () => {
  writeFileSync(join(cwd, "other.R"), "B99,草地.*\n")
  const search = async (query: Parameters<typeof localSearch>[2]) => (await localSearch(cwd, "grep", query)).content[0]?.text
  expect(await search({ pattern: "草地.*", literal: true, glob: "*.csv", context: 1 })).toBe("data.csv-1- block,value\ndata.csv:2: B01,草地.*\ndata.csv-3- B02,草地02")
  const limited = await search({ pattern: "^b[0-9]+", ignoreCase: true, path: "data.csv", limit: 1 })
  expect(limited).toContain("达到匹配上限")
  expect(limited).not.toContain("B02")
  expect(await search({ pattern: "(?i)^b99" })).toBe("other.R:1: B99,草地.*")
  expect(await search({ pattern: "absent" })).toBe("No matches found")
})

it("honours ignore files and excludes private directories, binary files and links", async () => {
  const outside = join(dir, "else.csv")
  writeFileSync(outside, "secret")
  mkdirSync(join(cwd, ".dawn"))
  mkdirSync(join(cwd, "sub"))
  writeFileSync(join(cwd, ".dawn", "state.csv"), "secret")
  writeFileSync(join(cwd, ".gitignore"), "sub/a.csv\n")
  writeFileSync(join(cwd, "sub", ".ignore"), "b.csv\n")
  for (const name of ["a.csv", "b.csv"]) writeFileSync(join(cwd, "sub", name), "secret")
  writeFileSync(join(cwd, "binary"), "secret\0")
  if (process.platform !== "win32") symlinkSync(outside, join(cwd, "alias.csv"))
  linkSync(outside, join(cwd, "hardlink"))
  expect((await localSearch(cwd, "find", { pattern: "*.csv" })).content[0]?.text).toBe("data.csv")
  expect((await localSearch(cwd, "find", { pattern: "*.csv", path: "sub" })).content[0]?.text).toContain("No files found")
  expect((await localSearch(cwd, "grep", { pattern: "secret", path: "sub/a.csv" })).content[0]?.text).toContain("忽略规则")
  expect((await localSearch(cwd, "grep", { pattern: "secret" })).content[0]?.text).toContain("No matches found")
  for (const path of ["../else.csv", ".dawn/state.csv", ...(process.platform !== "win32" ? ["alias.csv"] : [])])
    expect((await localSearch(cwd, "grep", { pattern: "secret", path })).isError).toBe(true)
})

it("bounds pathological searches and reports invalid patterns and cancellation", async () => {
  writeFileSync(join(cwd, "large.txt"), "a".repeat(2000) + "!")
  for (const pattern of ["(", "^(a+)+$"]) {
    const res = await localSearch(cwd, "grep", { pattern, path: "large.txt" })
    expect(res.isError).toBe(true)
  }
  await expect(localSearch(cwd, "find", { pattern: "*" }, AbortSignal.abort())).rejects.toThrow()
})
