import { closeSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { 报告目录, pi会读的指令文件, 我们写的指令文件, 科研目录, 图目录, 旧图目录, 项目约定, 项目说明模板 } from "../policy/science-layout.js"
import { reportIndex, summaryPath, indexSchema } from "./analysis-reports.js"

function inspect(root: string, path: string) {
  return lstatSync(join(root, path), { throwIfNoEntry: false })
}

/** Only inspect known names, without descending through links or conflicting parents. */
export function previewLayout(workspace: string) {
  const root = realpathSync(workspace)
  const conflicts = new Set<string>()
  const existing: string[] = [], missing: string[] = []
  const legacy = inspect(root, 旧图目录)
  if (legacy && !legacy.isDirectory()) conflicts.add(旧图目录)
  const plots = legacy?.isDirectory() ? 旧图目录 : 图目录
  const snippet = 项目约定(plots)
  const readme = 项目说明模板(plots)
  for (const entry of 科研目录) {
    const path = entry === 图目录 ? plots : entry
    let prefix = ""
    for (const part of path.split("/")) {
      prefix = prefix ? prefix + "/" + part : part
      const stat = inspect(root, prefix)
      if (!stat) { missing.push(path); break }
      if (!stat.isDirectory()) { conflicts.add(prefix); break }
      if (prefix === path) existing.push(path)
    }
  }
  const index = existing.includes(报告目录) ? inspect(root, reportIndex) : undefined
  if (index) {
    try {
      if (!index.isFile() || index.nlink !== 1 || index.size > 2 * 1024 * 1024 ||
          !indexSchema.safeParse(JSON.parse(readFileSync(join(root, reportIndex), "utf8"))).success)
        conflicts.add(reportIndex)
    } catch { conflicts.add(reportIndex) }
  }
  if (existing.includes(报告目录)) {
    const summary = inspect(root, summaryPath)
    if (summary && (!index || !summary.isFile() || summary.nlink !== 1)) conflicts.add(summaryPath)
  }
  const enableReports = !index
  const original = pi会读的指令文件.find(name => inspect(root, name))
  const guide = original ?? 我们写的指令文件
  const docs = ["README.md", guide]
  for (const name of docs) {
    const stat = inspect(root, name)
    if (!stat) missing.push(name)
    else if (!stat.isFile()) conflicts.add(name)
    else existing.push(name)
  }
  const stat = inspect(root, guide)
  const matches = stat?.isFile() && stat.size < 65536 &&
    readFileSync(join(root, guide), "utf8").replace(/\r\n/g, "\n").includes(snippet.trim())
  const instructions = !original ? "new" as const : matches ? "ready" as const : "custom" as const
  const plan = { root, enableReports, missing, existing, conflicts: [...conflicts], guide, instructions, snippet, readme }
  return { ...plan, revision: JSON.stringify([root, enableReports, missing, existing, plan.conflicts, instructions, plots]) }
}

/** All targets are derived again on the host. Only remove entries created by this attempt. */
export function applyLayout(workspace: string, expected?: string, extra?: string) {
  const plan = previewLayout(workspace)
  const { root, conflicts, missing, snippet, guide } = plan
  if (conflicts.length) throw new Error("目录或文件冲突，未写入任何内容。请检查 " + conflicts.join("、"))
  if (expected !== undefined && expected !== plan.revision) throw new Error("项目内容已变化，请重新预览。")
  const created = missing.filter(path => path !== "README.md" && path !== guide)
  const undo: (() => void)[] = []
  const rollback = () => {
    const errors: unknown[] = []
    for (const remove of undo.reverse()) {
      try { remove() } catch (e) { errors.push(e) }
    }
    if (errors.length) throw new Error("部分内容已有变化，已保留在 " + root)
  }
  const write = (name: string, text: string) => {
    const file = join(root, name)
    const fd = openSync(file, "wx")
    try {
      const original = fstatSync(fd)
      const bytes = Buffer.from(text)
      let complete = false
      // Register before writing so a short write can be cleaned up too.
      undo.push(() => {
        const current = lstatSync(file)
        if (!current.isFile() || current.dev !== original.dev || current.ino !== original.ino ||
          current.size > bytes.length || (complete && current.size !== bytes.length) ||
          !readFileSync(file).equals(bytes.subarray(0, current.size))) throw new Error(name)
        unlinkSync(file)
      })
      writeFileSync(fd, bytes)
      complete = true
    } finally { closeSync(fd) }
  }
  try {
    for (const path of created) {
      let dir = root
      for (const part of path.split("/")) {
        dir = join(dir, part)
        const current = dir
        const stat = lstatSync(current, { throwIfNoEntry: false })
        if (stat?.isDirectory()) continue
        if (stat) throw new Error("路径已变化 " + current)
        mkdirSync(current)
        undo.push(() => rmdirSync(current))
      }
    }
    if (plan.enableReports) write(reportIndex, JSON.stringify({ version: 1, steps: [] }) + "\n")
    if (missing.includes("README.md")) write("README.md", plan.readme)
    if (plan.instructions === "new") write(guide, extra?.trim() ? snippet + "\n" + extra.trim() + "\n" : snippet)
  } catch (e) {
    rollback()
    throw e
  }
  const result = plan.instructions === "new"
    ? { created, instructions: "written" as const, file: guide }
    : { created, instructions: "skipped" as const, existingFile: guide, snippet,
        reason: plan.instructions === "ready" ? "项目约定已就绪。" : "已保留现有的 " + guide + "，可查看并复制建议约定。" }
  return { result, rollback }
}
