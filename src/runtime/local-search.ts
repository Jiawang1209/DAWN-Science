import { constants } from "node:fs"
import { lstat, open, opendir, realpath } from "node:fs/promises"
import { basename, isAbsolute, join, matchesGlob, relative, resolve, sep } from "node:path"
import { Script } from "node:vm"
import { createFindToolDefinition, createGrepToolDefinition } from "@earendil-works/pi-coding-agent"
import ignore from "ignore"
import { DEFAULT_IGNORED } from "../files/access.js"
import { 不自己下载 } from "./no-tool-download.js"

type Query = {
  pattern: string; path?: string | undefined; glob?: string | undefined
  ignoreCase?: boolean | undefined; literal?: boolean | undefined
  context?: number | undefined; limit?: number | undefined
}
type Rule = { dir: string; matcher: ReturnType<typeof ignore> }
const fileLimit = 4 * 1024 * 1024
const outputLimit = 50 * 1024

// The source is constant. Neither a pattern nor file contents become code.
// A pathological expression must not hang the desktop or the child agent.
const scan = new Script(`{
  const re = new RegExp(pattern, flags)
  const hits = []
  for (let i = 0; i < lines.length && hits.length < limit; i++)
    if (re.test(lines[i])) hits.push(i)
  hits
}`)

function within(root: string, path: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)
}

async function textFile(path: string, cap: number) {
  const before = await lstat(path)
  if (!before.isFile() || before.nlink !== 1 || before.size > cap) return
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.dev !== before.dev || stat.ino !== before.ino || stat.size > cap) return
    const buf = Buffer.alloc(stat.size)
    const { bytesRead } = await file.read(buf)
    if (bytesRead !== stat.size || buf.includes(0)) return
    return buf.toString("utf8")
  } finally { await file.close() }
}

const result = (text: string, error = false) => ({
  content: [{ type: "text" as const, text }], ...(error ? { isError: true } : {}), details: undefined,
})

async function addRules(dir: string, rules: Rule[]) {
  for (const name of [".gitignore", ".ignore"]) {
    const data = await textFile(join(dir, name), 128 * 1024).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") throw err
      return null
    })
    if (data === undefined) throw Error("无法核对忽略规则，已停止搜索")
    if (data) rules.push({ dir, matcher: ignore().add(data) })
  }
}

function ignored(rules: Rule[], path: string, directory: boolean) {
  return rules.some(r => r.matcher.ignores(relative(r.dir, path).split(sep).join("/") + (directory ? "/" : "")))
}

/** Offline, read-only fallback for local Pi tools. Do not use for remote sessions
 * or give isolated shell workers access to any additional tools. */
export async function localSearch(cwd: string, kind: "grep" | "find", query: Query, signal?: AbortSignal) {
  const finding = kind === "find"
  const max = finding ? 1000 : 100
  const limit = Math.min(max, Math.max(1, Math.floor(query.limit ?? max)))
  const context = Math.max(0, Math.min(10, Math.floor(query.context ?? 0)))
  const glob = finding ? query.pattern : query.glob
  const inlineCase = !query.literal && query.pattern.startsWith("(?i)")
  const pattern = query.literal ? query.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : inlineCase ? query.pattern.slice(4) : query.pattern
  const flags = inlineCase || query.ignoreCase ? "i" : ""
  const out: string[] = []
  let matches = 0, bytes = 0, skipped = 0, visited = 0, remaining = 32 * 1024 * 1024
  const deadline = Date.now() + 4000
  const finish = (reason?: string) => {
    const note = [reason, skipped ? `跳过 ${skipped} 个二进制、超限或不可读文件` : ""].filter(Boolean).join("；")
    const text = out.join("\n") || (finding ? "No files found matching pattern" : "No matches found")
    return result(note ? `${text}\n[${note}，可用 read 核对指定文件]` : text)
  }
  const append = (line: string) => {
    const short = line.length > 500 ? line.slice(0, 500) + "… [截断]" : line
    bytes += Buffer.byteLength(short) + 1
    if (bytes > outputLimit - 256) return false
    out.push(short)
    return true
  }
  try {
    signal?.throwIfAborted()
    if (query.pattern.length > 2000 || (glob && glob.length > 512)) return result("搜索表达式过长", true)
    const root = await realpath(cwd)
    const start = await realpath(resolve(cwd, query.path || "."))
    if (!within(root, start) || relative(root, start).split(sep).some(name => DEFAULT_IGNORED.has(name)))
      return result("只允许搜索工作区内的项目文件", true)
    const single = (await lstat(start)).isFile()
    const base = single ? root : start
    // A search scoped to a subdirectory must still respect project ignore rules.
    const ancestors: Rule[] = []
    let parent = root
    for (const part of relative(root, start).split(sep).filter(Boolean)) {
      signal?.throwIfAborted()
      await addRules(parent, ancestors)
      parent = join(parent, part)
      if (ignored(ancestors, parent, parent !== start || !single)) return finish("路径被项目忽略规则排除")
    }
    const queue: { path: string; rules: Rule[] }[] = [{ path: start, rules: ancestors }]
    for (const item of queue) {
      signal?.throwIfAborted()
      if (Date.now() > deadline || remaining <= 0) return finish("达到搜索时间或读取上限，结果不完整")
      const { path, rules } = item
      const stat = await lstat(path)
      if (stat.isSymbolicLink() || !within(root, await realpath(path))) continue
      if (stat.isDirectory()) {
        const children = [...rules]
        await addRules(path, children)
        for await (const entry of await opendir(path)) {
          signal?.throwIfAborted()
          if (++visited > 20_000 || Date.now() > deadline) return finish("达到目录搜索上限，结果不完整")
          if (DEFAULT_IGNORED.has(entry.name) || !(entry.isDirectory() || entry.isFile())) continue
          const target = join(path, entry.name)
          if (ignored(children, target, entry.isDirectory())) continue
          queue.push({ path: target, rules: children })
        }
        continue
      }
      if (!stat.isFile()) continue
      const rel = relative(base, path).split(sep).join("/")
      if (glob && !matchesGlob(glob.includes("/") ? rel : basename(rel), glob)) continue
      if (finding) {
        if (!append(rel) || ++matches >= limit) return finish("达到结果上限")
        continue
      }
      const text = await textFile(path, Math.min(fileLimit, remaining)).catch((err: NodeJS.ErrnoException) => {
        if (single || !["EACCES", "EPERM", "ENOENT", "ELOOP"].includes(err.code ?? "")) throw err
        return undefined
      })
      if (stat.size <= fileLimit) remaining -= stat.size
      if (text === undefined) { skipped++; continue }
      const lines = text.split(/\r?\n/)
      if (lines.at(-1) === "") lines.pop()
      const hits = scan.runInNewContext({ pattern, flags, lines, limit: limit - matches }, { timeout: 150 }) as number[]
      let shown = -1
      for (const i of hits) {
        for (let j = Math.max(0, i - context, shown + 1); j <= Math.min(i + context, lines.length - 1); j++) {
          if (!append(`${rel}${hits.includes(j) ? ":" : "-"}${j + 1}${hits.includes(j) ? ":" : "-"} ${lines[j]}`)) return finish("达到输出上限")
          shown = j
        }
      }
      matches += hits.length
      if (matches >= limit) return finish("达到匹配上限")
    }
    return finish()
  } catch (error) {
    signal?.throwIfAborted()
    return result(error instanceof Error ? error.message : String(error), true)
  }
}

export function localSearchTools(cwd: string) {
  return [
    不自己下载(createGrepToolDefinition(cwd), "rg", (_id, args, signal) => localSearch(cwd, "grep", args, signal)),
    不自己下载(createFindToolDefinition(cwd), "fd", (_id, args, signal) => localSearch(cwd, "find", args, signal)),
  ]
}
