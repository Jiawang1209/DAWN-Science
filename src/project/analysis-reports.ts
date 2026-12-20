import { createHash, randomUUID } from "node:crypto"
import { lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, join, posix } from "node:path"
import { assetPath, installAssets, type ReportAsset } from "./report-assets.js"
import { z } from "zod"
import type { AnalysisStep } from "../artifacts/capture.js"
import { ArtifactPath, type ArtifactExecution, type ArtifactObservation } from "../artifacts/model.js"
import { 工作区内相对路径 } from "../files/paths.js"
import { reportText } from "../delivery/report.js"
import { 报告目录 } from "../policy/science-layout.js"
export const reportIndex = 报告目录 + "/.dawn-analysis.json"

const start = "<!-- dawn:analysis:start -->"
const end = "<!-- dawn:analysis:end -->"
export const summaryPath = 报告目录 + "/分析总报告.md"
const limit = 2 * 1024 * 1024
const noteSchema = z.object({
  model: z.string().min(1).max(240).optional(),
  executions: z.array(z.string()).max(1000),
  methods: z.string().max(1600),
  interpretation: z.string().max(2200),
  conclusion: z.string().max(1200),
  limitations: z.string().max(1000),
})
export type AnalysisNote = z.infer<typeof noteSchema>
export const indexSchema = z.object({
  version: z.literal(1),
  steps: z.array(z.object({
    key: z.string().max(64),
    title: z.string().min(1).max(100),
    execution: z.string(),
    origin: z.string().optional(),
    pending: z.string().optional(),
    attempts: z.number().int().positive(),
    time: z.string().datetime(),
    failed: z.boolean(),
    method: z.string().max(240).optional(),
    summary: z.string().max(320),
    environment: z.string().max(180),
    outputs: z.array(ArtifactPath),
    inputs: z.array(ArtifactPath).optional(),
    versions: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)).optional(),
    script: ArtifactPath.optional(),
    packages: z.array(z.string().max(120)).max(25).optional(),
  })).max(1000),
  synthesis: z.object({
    key:z.string().regex(/^[a-f0-9]{64}$/), model:z.string().min(1).max(240), text:z.string().max(16000),
  }).optional(),
  notes: z.array(noteSchema).max(100).optional(),
  remaining: z.array(z.string().max(80)).optional(),
})
export type Index = z.infer<typeof indexSchema>
type Entry = Index["steps"][number]

// Re-running a step replaces it in place. Use execution time, not array order,
// to decide which step last wrote a result consumed later in the project.
export function outputOwners(steps: Entry[]) {
  const owners = new Map<string, Entry>()
  for (const step of steps) {
    for (const path of step.outputs) {
      const previous = owners.get(path)
      if (!previous || previous.time <= step.time) owners.set(path,step)
    }
  }
  return owners
}

export function inputVersionChanged(step: Entry, owners: Map<string,Entry>) {
  return step.inputs?.some(path => {
    const producer = owners.get(path)
    const version = producer?.versions?.[path]
    return producer !== step && version && step.versions?.[path] && version !== step.versions[path]
  }) ?? false
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex")
export const clock = (iso: string) => new Date(iso).toLocaleString("sv-SE", { timeZoneName: "shortOffset" })
export const shorten = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + "…" : s
export const clean = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "").replace(/\r\n?/g, "\n")
  .replace(/^.*(?:api[_-]?key|access[_-]?key|password|passwd|authorization|bearer\s|secret|token\s*[:=]|sk-[\w-]{16,}|私钥|密码|令牌|:\/\/[^\s/]+:[^\s/]+@).*$/gim, "[敏感行已隐藏]")
  .replaceAll(start, "").replaceAll(end, "").trim()
export const inline = (s: string) => reportText(clean(s).replace(/\s+/g, " ")).replace(/([|*_~!])/g, "\\$1")
const fence = (s: string) => {
  const ticks = "`".repeat(Math.max(3, ...Array.from(s.matchAll(/`+/g), m => m[0].length + 1)))
  return [ticks, s, ticks].join("\n")
}
export function link(path: string, label = path, from = 报告目录) {
  const href = posix.relative(from || ".", path).split("/").map(s => encodeURIComponent(s)
    .replaceAll("(", "%28").replaceAll(")", "%29")).join("/")
  return "[" + inline(label) + "](" + href + ")"
}
export function stepPath(entry: Entry, i: number) {
  const slug = entry.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 46)
  return 报告目录 + "/" + String(i + 1).padStart(2, "0") + "_" + slug + ".md"
}

// Recheck prior declared inputs at capture time. Never trust paths from an editable index alone.
export function rerunInputs(root: string, path: string, load: (id: string) => ArtifactObservation[]) {
  const script = 工作区内相对路径(root, path)
  if (!script || !/\.(py|r)$/i.test(script)) return []
  const snapshot = summarySnapshot(root)
  if (!snapshot) return []
  const steps = indexSchema.parse(JSON.parse(snapshot.original.text)).steps.filter(s => s.script === script)
  if (steps.length !== 1) return []
  const files = load(steps[0]!.execution).filter(f => f.workspace === root && f.relation === "declared_input")
  if (!files.some(f => f.path === script)) return []
  return files.filter(f => f.path !== script).map(f => f.path)
}

export function capturedScript(ex: ArtifactExecution, inputs: ArtifactObservation[]) {
  if (ex.tool === "bash") return describe(ex, [])?.script
  const scripts = inputs.filter(f => /\.(py|r)$/i.test(f.path) && f.sha256 &&
    (f.sha256 === ex.codeSha256 || (ex.code && hash(ex.code + "\n") === f.sha256)))
  return scripts.length === 1 ? scripts[0]!.path : undefined
}

// Legacy scripts printed prose in addition to measurements. Retain the raw
// execution log for inspection, never promote that prose to a model answer.
export function measurements(output: string) {
  return clean(output).split("\n").filter(line =>
    !/^\s*(?:【|#{1,6}\s*|\*\*)?(?:结果解读|主要结论|结论|局限性)(?:】|[：:]|\*\*|$)/.test(line)
  ).join("\n").trim()
}

// Use the host capture, never the editable project index, a user-supplied path,
// a previous assistant answer or an arbitrary raw data file as model input.
export function readingEvidence(ex: ArtifactExecution) {
  if (ex.dispatch !== "completed" || !ex.log || ex.log.omittedBytes || ex.log.tail ||
      (ex.language !== "R" && ex.language !== "python")) return
  const output = measurements(ex.log.stdout ?? ex.log.head)
  if (!/\d/.test(output) || output.length > 3000 || /\[敏感行已隐藏\]|https?:\/\/|\/(Users|home|private|var)\/|[a-z]:\\|\S+@\S+\.\S+/i.test(output)) return
  const header = measurements(ex.code?.match(/^(?:[ \t]*#[^\n]*\n){1,3}/)?.[0] ?? "")
  const method = /\[敏感行已隐藏\]|[/\\@]/.test(header) ? "" : header.slice(0,300)
  return {output,method}
}

type ScriptResolver = (path:string) => string | undefined

function describe(ex: ArtifactExecution, outputs: ArtifactObservation[], step?: AnalysisStep, resolveScript?: ScriptResolver) {
  const raw = ex.code ?? ""
  if (ex.tool === "bash") {
    let command: unknown, description: unknown
    try { ({ command, description } = JSON.parse(raw)) } catch { return }
    if (typeof command !== "string") return
    // Only direct script invocations, never a script merely named in a shell string.
    const match = command.trim().match(/^(?:[^\s;&|]*\/)?(python(?:3(?:\.\d+)?)?|Rscript)\s+(?:--vanilla\s+)?(["']?)([^"'\n;&|<>]+?\.(?:py|r))\2(?:\s|$)/i)
    const rawPath = match?.[3]?.replace(/^\.\//, "")
    const script = rawPath && resolveScript ? resolveScript(rawPath) : rawPath
    if (!script || !ArtifactPath.safeParse(script).success || /[;&|\n]/.test(command)) return
    const title = basename(script).replace(/\.[^.]+$/, "").replace(/^\d+[_-]/, "")
    return { title, key: hash("script:" + script), script, source: command, method: typeof description === "string" ? description : "" }
  }
  if (ex.tool !== "notebook" && ex.tool !== "run_code") return
  const name = step?.plan[step.number - 1]?.trim()
  const comments = raw.split(/\r?\n/).flatMap(line => {
    const text = line.match(/^\s*#(?![!])\s*(.+)$/)?.[1]?.trim()
    return text && !/coding[:=]/.test(text) ? [text] : []
  })
  const comment = comments[0]
  const primary = outputs.find(f => /^(?:results|figures|data\/processed)\//.test(f.path))?.path ?? outputs[0]?.path
  const label = comment || (primary && basename(primary).replace(/\.[^.]+$/, ""))
  const title = name || label || (ex.language ?? "代码") + " 分析 " + (ex.sequence ?? ex.id.slice(0, 6))
  const identity = name ? ["plan", step?.number, step?.plan] : primary ? ["output", primary] : ["code", ex.codeSha256]
  return { title, key: hash(JSON.stringify(identity)), source: raw, script: undefined, method: comments.filter(c => c !== title).slice(0, 4).join(" · ") }
}

export function analysisScript(ex: ArtifactExecution, resolveScript: ScriptResolver) {
  return ex.tool === "bash" ? describe(ex, [], undefined, resolveScript)?.script : undefined
}

function environment(ex: ArtifactExecution) {
  const env = ex.environment as { version?: string; platform?: string; os?: string; arch?: string; kind?: string } | undefined
  const label = ex.language === "python" ? "Python" : ex.language ?? (ex.tool === "bash" ? "命令行" : ex.tool)
  return shorten([label, env?.version, env?.platform ?? env?.os, env?.arch, !env?.version && "解释器版本未记录"].filter(Boolean).join(" · "), 180)
}

function executionReport(ex: ArtifactExecution, info: NonNullable<ReturnType<typeof describe>>,
  inputs: ArtifactObservation[], outputs: ArtifactObservation[], entry: Entry, log: string, step?: AnalysisStep) {
  const lines = [
    "## 第 " + entry.attempts + " 次执行 · " + (entry.failed ? "失败" : "已运行"),
    "", clock(entry.time) + (step ? " · 计划第 " + step.number + " 步，共 " + step.plan.length + " 步" : ""),
    "", "### 分析过程", "",
  ]
  if (entry.method) lines.push(inline(entry.method), "")
  if (entry.script) lines.push("执行脚本 " + link(entry.script), "")
  lines.push(...inputs.map(f => "- " + link(f.path) + (f.sha256 ? " · `" + f.sha256.slice(0, 12) + "`" : " · 版本未核实")),
    inputs.length ? "\n以上为声明的输入，读取范围以实际代码为准。" : "未声明输入文件。请结合脚本或内核上下文核对数据来源。",
    "", "### " + (entry.failed ? "错误记录" : "执行结果"), "",
    log ? fence(log) : "未记录文本输出。")
  if (outputs.length) {
    lines.push("", "运行期间变动的文件", "")
    for (const f of outputs) {
      const chart = /\.(png|jpe?g|svg|webp|gif|csv|tsv|xlsx)$/i.test(f.path) && !/^data\//i.test(f.path)
      // The marker is resolved only if this exact version is available at publication.
      const name = chart ? inline(f.path) : link(f.path)
      const marker = chart && f.sha256 ? " <!-- dawn:asset:" + f.sha256 + " -->" : ""
      lines.push("- " + name + (f.sha256 ? " · `" + f.sha256.slice(0, 12) + "`" : " · 版本未核实") + marker)
    }
    lines.push("", "图表快照对应本次执行，其余文件链接指向工作区。文件名旁为执行时的 SHA-256 前 12 位。")
  }
  lines.push("", ex.tool === "bash" ? "### 调用命令" : "### 代码与参数", "",
    info.source ? fence(shorten(clean(info.source), 8000)) : "代码未完整保留。",
    "", "### 复现记录", "", "- " + inline(entry.environment))
  if (entry.packages?.length) lines.push("- 代码中同名的环境包 · " + entry.packages.map(inline).join("、"))
  lines.push("- 调用内容 SHA-256 前 12 位 `" + ex.codeSha256.slice(0, 12) + "`",
    "- 运行记录 `" + ex.id + "`",
    ...ex.gaps.slice(0, 8).map(g => "- " + inline(shorten(g, 240))),
    "- 尚未独立复现。统计解释和适用范围需结合研究设计核对。")
  return lines.join("\n")
}

function overview(index: Index) {
  const time = index.steps.map(s=>s.time).sort().at(-1)!
  const steps = index.steps
  const failed = steps.filter(s => s.failed).length
  const lines = [
    "## 分析进度", "",
    "**" + (steps.length - failed) + " 步已运行**" + (failed ? " · " + failed + " 步失败" : "") + " · 更新于 " + clock(time), "",
  ]
  if (index.remaining?.length) lines.push("本次计划待执行 · " + index.remaining.map(inline).join("、"), "")
  const environments = [...new Set(steps.map(s => s.environment))].map(inline)
  lines.push(link(summaryPath, "查看分析总报告", ""), "",
    "| 分析步骤 | 状态 | 执行次数 |", "| --- | --- | --- |")
  steps.forEach((s, i) => {
    lines.push("| " + link(stepPath(s, i), (i + 1) + ". " + s.title, "") + " | " +
      (s.failed ? "失败" : "已运行") + " | " + s.attempts + " |")
  })
  lines.push("", "运行环境 · " + environments.join("、"))
  return lines.join("\n")
}

// Automatic sections leave the surrounding Markdown byte-for-byte intact.
function replaceSection(old: string, content: string, append: boolean, history = false) {
  const a = old.indexOf(start), b = old.indexOf(end)
  const eol = old.includes("\r\n") ? "\r\n" : "\n"
  const block = (s: string) => start + eol + s.replace(/\r?\n/g, eol) + eol + end
  if (a < 0 && b < 0 && append)
    return old + (old.length ? (old.endsWith("\n") ? eol : eol + eol) : "") + block(content) + eol
  if (a < 0 || b < a || old.lastIndexOf(start) !== a || old.lastIndexOf(end) !== b)
    throw new Error("自动报告区缺失或重复，已保留原文件")
  const previous = history ? "\n\n---\n\n" + old.slice(a + start.length, b).trim() : ""
  return old.slice(0, a) + block(content + previous) + old.slice(b + end.length)
}

function inspect(root: string, path: string) {
  const file = join(root, path)
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error("不能安全更新 " + path)
  const bytes = readFileSync(file)
  const text = bytes.toString("utf8")
  if (text.includes("\0") || !bytes.equals(Buffer.from(text))) throw new Error("需要 UTF-8 文本 " + path)
  return { text, mode: stat.mode & 0o777 }
}

// Stage all files first. Recheck for external edits before replacing each file.
function publish(root: string, changes: { path: string; before: ReturnType<typeof inspect>; text: string }[]) {
  const batch = changes.map(c => ({ ...c, tmp: join(root, posix.dirname(c.path), ".dawn-" + randomUUID()) }))
  const written: typeof batch = []
  try {
    for (const c of batch) {
      if (Buffer.byteLength(c.text) > limit) throw new Error("报告超过大小上限 " + c.path)
      writeFileSync(c.tmp, c.text, {flag: "wx", mode: c.before?.mode ?? 0o600})
    }
    for (const c of batch) {
      if (inspect(root, c.path)?.text !== c.before?.text) throw new Error("文件已变化 " + c.path)
      renameSync(c.tmp, join(root, c.path))
      written.push(c)
    }
  } catch (error) {
    for (const c of written.reverse()) {
      if (inspect(root, c.path)?.text !== c.text) continue
      if (!c.before) unlinkSync(join(root, c.path))
      else {
        writeFileSync(c.tmp, c.before.text, {flag: "wx", mode: c.before.mode})
        renameSync(c.tmp, join(root, c.path))
      }
    }
    throw error
  } finally {
    for (const c of batch) {
      try { unlinkSync(c.tmp) } catch { /* already renamed or never staged */ }
    }
  }
}

/** Called synchronously after artifact capture, never from a watcher or a chat-only turn. */
export function updateAnalysisReports(ex: ArtifactExecution, files: ArtifactObservation[], step?: AnalysisStep, output?: string) {
  if (ex.dispatch !== "completed" && ex.dispatch !== "failed") return
  const root = ex.workspace
  if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) return
  for (const dir of ["results", 报告目录]) {
    if (!lstatSync(join(root, dir), {throwIfNoEntry: false})?.isDirectory()) return
  }
  const original = inspect(root, reportIndex)
  if (!original) return // Only explicitly initialized analysis projects participate.
  const index = indexSchema.parse(JSON.parse(original.text))
  if (!appendAnalysisStep(index, ex, files, step, output)) return
  writeIndex(root, original, index)
  return {filesWritten: [] as string[], filesCreated: [] as string[]}
}

// Keep the step format and rerun semantics identical across local and SFTP projects.
export function appendAnalysisStep(index: Index, ex: ArtifactExecution, files: ArtifactObservation[], step?: AnalysisStep, output?: string,
  remote?: {resolveScript: ScriptResolver; trustedHistory: (entry:Entry) => boolean}) {
  const outputs = files.filter(f => (f.relation === "changed" || f.relation === "write") &&
    f.path !== "README.md" && !f.path.startsWith(报告目录 + "/"))
  const inputs = files.filter(f => f.relation === "declared_input")
  const info = describe(ex, outputs, step, remote?.resolveScript)
  if (!info) return
  if (index.steps.some(s => s.execution === ex.id)) return
  const script = info.script ?? capturedScript(ex,inputs)
  const matches = script ? index.steps.filter(s => s.script === script) : []
  // Explicit plans can legitimately reuse one file for multiple steps.
  const candidate = ex.tool === "notebook" && matches.length === 1 ? matches[0] :
    index.steps.find(s => s.key === (script && !step ? hash("script:" + script) : info.key))
  // Re-running can replace a damaged record, but must never certify its edited history.
  const previous = candidate && (!remote || remote.trustedHistory(candidate)) ? candidate : undefined
  const key = previous?.key ?? (script && !step ? hash("script:" + script) : info.key)
  const log = shorten(clean(ex.log?.head ?? output ?? ""), 4000)
  // A table has a dedicated preview. Keep its caption, not a second flattened
  // copy of every row in the transcript, the IDE and the published report.
  const rows = measurements(output ?? log).split(/\n+/)
  const table = outputs.some(f=>/\.(?:csv|tsv|xlsx?)$/i.test(f.path))
  const result = (table && rows.length > 3 ? rows.slice(0,1) : rows).join(" · ")
  const failed = ex.dispatch === "failed"
  const time = ex.finishedAt ?? ex.createdAt
  const env = ex.environment as { packages?: {name: string; version: string}[] } | undefined
  const source = info.source.slice(0, 32000)
  // A variable named "ids" or a call to base R's png() is not a package dependency.
  const tokens = ex.language === "R"
    ? new Set(Array.from(source.matchAll(/(?:\b(?:library|require|requireNamespace)\s*\(\s*["']?([\w.]+)|\b([\w.]+)\s*::)/g), m => m[1] ?? m[2]))
    : new Set(source.match(/[A-Za-z][\w.]*/g)?.flatMap(token => [token, token.split(".")[0]]))
  const packages = env?.packages?.filter(p => tokens.has(p.name)).slice(0, 25)
    .map(p => shorten(p.name + " " + p.version, 120))
  const entry: Entry = {
    inputs: inputs.map(f => f.path),
    versions: Object.fromEntries([...inputs, ...outputs].filter(f => f.sha256).map(f => [f.path, f.sha256!])),
    ...(script ? {script} : {}),
    ...(packages?.length ? {packages} : {}),
    key, title: previous?.title ?? (shorten(clean(info.title), 100) || "分析步骤"),
    ...(previous ? {origin:previous.origin ?? previous.execution} : {}),
    execution: ex.id, attempts: (previous?.attempts ?? 0) + 1, time, failed,
    ...(info.method ? {method: shorten(clean(info.method), 240)} : {}),
    summary: shorten((failed ? log : result).replace(/\s+/g, " ") || (failed ? "未记录错误详情" :
      outputs.length ? "运行期间有 " + outputs.length + " 个文件变动" : "未记录文本输出或文件变动"), 320),
    environment: environment(ex), outputs: outputs.map(f => f.path),
  }
  const i = candidate ? index.steps.indexOf(candidate) : index.steps.length
  index.steps[i] = entry
  if (candidate && index.notes) index.notes = index.notes.filter(n => !n.executions.includes(candidate.execution))
  if (step) index.remaining = step.plan.slice(step.number).map(clean)
  // Bound unpublished history while a script is being revised. Public files are published together on request.
  const body = executionReport(ex, info, inputs, outputs, entry, log, step)
  entry.pending = previous?.pending && previous.pending.length + body.length < 64000
    ? body + "\n\n---\n\n" + previous.pending : body
  return true
}

function writeIndex(root:string, original:NonNullable<ReturnType<typeof inspect>>, index:Index) {
  publish(root, [{path:reportIndex, before:original, text:JSON.stringify(indexSchema.parse(index))+"\n"}])
}

export function recordAnalysisNote(root:string, note:AnalysisNote) {
  const snapshot = summarySnapshot(root)
  if (!snapshot) return
  const index = indexSchema.parse(JSON.parse(snapshot.original.text))
  if (!note.executions.every(id=>index.steps.some(s=>s.execution===id && !s.failed))) return
  index.notes = [...(index.notes ?? []), note].slice(-100)
  const entry = index.steps.find(s=>s.execution===note.executions[0])
  if (entry && note.model && note.executions.length===1) {
    const reading = ["### 模型解读 · " + inline(note.model) + " · 第 " + entry.attempts + " 次执行",
      inline(note.interpretation), "**主要结论**　" + inline(note.conclusion),
      "**局限性**　" + inline(note.limitations)].join("\n\n")
    entry.pending = reading + (entry.pending ? "\n\n" + entry.pending : "")
  }
  writeIndex(root, snapshot.original, index)
  return true
}

// Keep the worker read-only. Never install a result computed against an older
// execution, a different workspace or an independently edited document.
export function summarySnapshot(root: string) {
  for (const dir of [root, join(root, "results"), join(root, 报告目录)]) {
    if (!lstatSync(dir, {throwIfNoEntry: false})?.isDirectory()) return
  }
  const original = inspect(root, reportIndex)
  const readme = inspect(root, "README.md")
  const summary = inspect(root, summaryPath)
  if (!original || !readme) return
  return {
    original, readme, summary,
    revision: hash(JSON.stringify([original.text, readme.text, summary?.text])),
  }
}

export interface CompletedReport {
  revision: string
  body: string
  notes: AnalysisNote[]
  assets: ReportAsset[]
  request?: {key:string; user:string}
  synthesis?: NonNullable<Index["synthesis"]>
}

export function installSummary(root: string, result: CompletedReport) {
  const current = summarySnapshot(root)
  if (!current || current.revision !== result.revision) return false
  const { original, summary, readme } = current
  const index = indexSchema.parse(JSON.parse(original.text))
  const changes: Parameters<typeof publish>[1] = []
  index.steps.forEach((entry, i) => {
    if (!entry.pending) return
    const path = stepPath(entry, i)
    const before = inspect(root, path)
    const body = entry.pending.replace(/^(- .+) <!-- dawn:asset:([a-f0-9]{64}) -->$/gm, (_,line:string,digest:string) => {
      const asset = result.assets.find(a=>a.digest===digest && line==="- "+inline(a.path)+" · `"+digest.slice(0,12)+"`")
      if (!asset) return line + " · 未保存快照"
      const name=basename(asset.path), target=assetPath(asset)
      return line + " · " + link(target,"查看快照") +
        (/\.(png|jpe?g|svg|webp|gif)$/i.test(name) ? "\n\n!" + link(target,name) + "\n" : "")
    })
    if (body.includes(start) || body.includes(end)) throw Error("分步记录包含无效标记")
    const md = before?.text ?? "# " + inline(entry.title) + "\n"
    changes.push({path, before, text:replaceSection(md, body, !before, !!before)})
    delete entry.pending
  })
  if (result.synthesis) index.synthesis=result.synthesis
  else delete index.synthesis
  if (result.notes.length) index.notes = result.notes
  changes.push(
    {path:summaryPath, before:summary, text:replaceSection(summary?.text ?? "",result.body,!summary)},
    {path:"README.md", before:readme, text:replaceSection(readme.text, overview(index), true)},
    {path:reportIndex, before:original, text:JSON.stringify(indexSchema.parse(index))+"\n"},
  )
  installAssets(root,result.assets)
  publish(root, changes.filter(c => c.before?.text !== c.text))
  return true
}
