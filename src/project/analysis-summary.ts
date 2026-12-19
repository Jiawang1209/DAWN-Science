import { createHash } from "node:crypto"
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { 读成表 } from "../files/table.js"
import {
  clean, clock, indexSchema, inline, link, shorten, stepPath, summarySnapshot,
  type AnalysisNote, type CompletedReport, type Index,
} from "./analysis-reports.js"

export interface AnalysisAnswer { executions: string[]; text: string }
type Section = Exclude<keyof AnalysisNote, "executions">

// Accept only analysis prose from the public answer for these exact calls.
// Tool output, private reasoning, code fences and arbitrary Markdown stay out.
export function extractAnalysisNote(answer: AnalysisAnswer): AnalysisNote | undefined {
  const parts: Record<Section, string[]> = {methods: [], interpretation: [], conclusion: [], limitations: []}
  let section: Section | undefined
  let code = false
  for (const raw of answer.text.slice(0, 16000).split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(raw)) { code = !code; continue }
    if (code || /^\s*(?:\||>|!\[|<)/.test(raw)) continue
    const text = clean(raw.replace(/\*\*|__/g, "").replace(/^\s*(?:#{1,5}\s*|[-*+]\s+)?(?:[一二三四五六七八九\d]+[、.．](?!\d)\s*)?/, ""))
    if (!text || /\[敏感行已隐藏\]|https?:|\]\(|\/Users\/|\/home\/|^\w:\\|\b(?:README|AGENTS)\b/i.test(text)) continue
    const header = text.match(/^(分析方法|统计方法|方法|数据处理|methods?|结果解读|结果与讨论|分析结果|结果|解读|讨论|results?|interpretation|主要结论|结论|小结|conclusions?|局限性?|限制|注意事项|limitations?)(?:[：:]\s*|$)/i)
    if (header) {
      section = /方法|处理|method/i.test(header[1]!) ? "methods"
        : /结论|小结|conclusion/i.test(header[1]!) ? "conclusion"
        : /局限|限制|注意|limitation/i.test(header[1]!) ? "limitations" : "interpretation"
    } else if (/^\s*#/.test(raw)) { section = undefined; continue }
    const line = text.slice(header?.[0].length ?? 0).trim()
    if (!line || /(?:需要我|如果你|是否需要|接下来我|我可以|已保存到|已整理到|点击查看)/.test(line)) continue
    if (section) parts[section].push(line)
    else for (const sentence of line.split(/(?<=[。！？])\s*/)) {
      if (/局限|不能推断|仅供参考|不足以|无法判断/.test(sentence)) parts.limitations.push(sentence)
      else if (/综上|总体来看|综合来看|可以得出|说明了|相差|高于|低于|增加了|减少了/.test(sentence)) parts.conclusion.push(sentence)
      else if (/采用|使用.+(?:计算|检验|拟合)|按.+分组/.test(sentence)) parts.methods.push(sentence)
      else if (/均值|平均|样本|置信区间|相关系数|中位数|标准差|显著|分布|[pP]\s*[=<>]|\bn\s*=/.test(sentence)) parts.interpretation.push(sentence)
    }
  }
  if (!Object.values(parts).some(lines => lines.length)) return
  const prose = (key: Section, n: number) => shorten([...new Set(parts[key])].join(" "), n)
  return {executions: answer.executions, methods: prose("methods", 1600), interpretation: prose("interpretation", 2200),
    conclusion: prose("conclusion", 1200), limitations: prose("limitations", 1000)}
}

function purpose(readme: string) {
  const lines = readme.replace(/<!-- dawn:analysis:start -->[\s\S]*?<!-- dawn:analysis:end -->/g, "")
    .split(/\r?\n/)
  const at = lines.findIndex(s => /^#{1,4}\s*(?:研究目的|研究问题|分析目的|项目目标|objective)\s*$/i.test(s))
  if (at === -1) return
  const rest = lines.slice(at + 1)
  const stop = rest.findIndex(s => /^#/.test(s))
  const text = clean(rest.slice(0, stop < 0 ? undefined : stop).join(" "))
  if (text && !/^(?:待补充|TODO|请填写)/i.test(text)) return inline(shorten(text, 480))
}

// Only embed files whose bytes match the captured output version. Never
// follow links, or read a source data directory to populate the results.
function verifiedBytes(root: string, path: string, digest: string, budget: {left: number}) {
  let file = root
  for (const part of path.split("/")) {
    file = join(file, part)
    if (lstatSync(file).isSymbolicLink()) throw Error("路径是链接")
  }
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > Math.min(8 * 1024 * 1024, budget.left)) throw Error("超出预览范围")
    budget.left -= stat.size
    const bytes = readFileSync(fd)
    if (createHash("sha256").update(bytes).digest("hex") !== digest) throw Error("版本变化")
    return bytes
  } finally { closeSync(fd) }
}

const imageType = /\.(?:png|jpe?g|webp|svg|gif)$/i
const tableType = /\.(?:csv|tsv|xlsx)$/i
async function tablePreview(bytes: Buffer, path: string) {
  let headers: string[], rows: string[][], total: number, sheet = ""
  if (/\.xlsx$/i.test(path)) {
    if (bytes.length > 1024 * 1024) throw Error("工作簿较大")
    const {default: ExcelJS} = await import("exceljs")
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(Uint8Array.from(bytes).buffer)
    const ws = book.worksheets[0]
    if (!ws?.columnCount) throw Error("没有数据")
    const values = (n: number) => Array.from({length: Math.min(ws.columnCount, 6)}, (_, i) => {
      const cell = ws.getRow(n).getCell(i + 1)
      return cell.formula && cell.result == null ? "未计算" : cell.text
    })
    headers = values(1)
    total = ws.rowCount - 1
    rows = Array.from({length: Math.min(8, total)}, (_, i) => values(i + 2))
    sheet = "工作表 " + inline(ws.name) + " · " + ws.columnCount + " 列 · "
  } else {
    // Cap parsing work even for millions of tiny rows. Drop a partial final record.
    const complete = bytes.length <= 256 * 1024
    const text = new TextDecoder("utf-8", {fatal: true}).decode(bytes.subarray(0, 256 * 1024), {stream: !complete})
    const data = 读成表(complete ? text : text.slice(0, Math.max(0, text.lastIndexOf("\n"))), complete, 8)
    headers = data.columns.map(c => c.name)
    rows = data.rows
    total = data.totalRows ?? -1
  }
  if (!headers.length || !rows.length) throw Error("缺少表头或数据")
  const visible = headers.slice(0, 6)
  const row = (values: string[]) => "| " + visible.map((_, i) => inline(shorten(values[i] ?? "", 96))).join(" | ") + " |"
  const description = (total < 0 ? "节选 " + rows.length + " 行" : total > rows.length ? "前 " + rows.length + " 行，共 " + total + " 行" : total + " 行") +
    (headers.length > visible.length ? "，前 6 列" : "")
  const truncated = total < 0 || total > rows.length || headers.length > visible.length
  return [row(visible), row(visible.map(() => "---")), ...rows.map(row),
    ...(sheet || truncated ? ["", sheet + description] : [])]
}

export async function renderAnalysisSummary(root: string, answers: AnalysisAnswer[], deep = false, publishing = false): Promise<CompletedReport | undefined> {
  const snapshot = summarySnapshot(root)
  if (!snapshot) return
  const index = indexSchema.parse(JSON.parse(snapshot.original.text))
  const {steps} = index
  if (!steps.length) return
  if (publishing) {
    // A saved edit is not an execution. Avoid publishing results for stale code.
    for (const step of steps) {
      const path=step.script
      if (!path || !step.versions?.[path]) continue
      try { verifiedBytes(root,path,step.versions[path],{left:8*1024*1024}) }
      catch { throw Error("请核对并重新运行脚本后再生成报告 " + path) }
    }
  }
  const latest = new Map(steps.map(s => [s.execution, s]))
  const notes = (index.notes ?? []).filter(n => n.executions.every(id => latest.has(id)))
  for (const answer of answers) {
    const executions = answer.executions.filter(id => latest.has(id))
    if (!executions.length || executions.some(id => latest.get(id)?.failed)) continue
    const note = extractAnalysisNote({text: answer.text, executions})
    if (note) notes.push(note)
  }
  const body = await compose(root, index, notes, purpose(snapshot.readme.text), deep)
  if (deep && !snapshot.summary?.text.replace(/\r\n/g,"\n").includes("<!-- dawn:analysis:start -->\n" + body + "\n<!-- dawn:analysis:end -->"))
    throw Error("总报告与最新分析记录不一致，请先重新生成分析报告。")
  return {revision: snapshot.revision, body, notes: notes.slice(-100)}
}

async function compose(root: string, index: Index, notes: AnalysisNote[], objective?: string, deep = false) {
  const {steps} = index
  const successful = steps.filter(s => !s.failed)
  const unfinished = !!index.remaining?.length || successful.length !== steps.length
  const time = steps.map(s => s.time).sort().at(-1)!
  const distinct = (v: string[]) => [...new Set(v.filter(Boolean))]
  const scripts = distinct(steps.flatMap(s => [s.script ?? "", ...(s.inputs ?? []).filter(p => /\.(?:py|r)$/i.test(p))]))
  const inputs = distinct(steps.flatMap(s => s.inputs ?? []).filter(p => !scripts.includes(p) && !steps.some(s => s.outputs.includes(p))))
  const ordered = steps.map((s, i) => link(stepPath(s, i), (i + 1) + ". " + s.title))
  const lines = [
    "# 分析总报告", "",
    "**" + successful.length + " 步已运行**" + (unfinished ? " · 阶段性结果" : "") + " · 更新于 " + clock(time), "",
    "## 研究目的与数据", "",
    objective ?? "本次分析涵盖" + distinct(steps.map(s => inline(s.title))).join("、") + "。研究问题未单独记录。", "",
    ...(inputs.length ? ["声明的输入文件", "", ...inputs.map(p => "- " + link(p)), ""] : ["未声明独立输入文件，数据来源需结合代码确认。", ""]),
    "## 分析方法", "",
  ]
  const prose = (section: Section) => distinct([
    ...notes.map(n => inline(n[section])),
    ...(section === "methods" ? [] : successful.flatMap(s => s.findings ? [inline(s.findings[section])] : [])),
  ])
  for (const method of prose("methods")) lines.push(method, "")
  steps.forEach((s, i) => {
    const detail = s.method ? inline(s.method) : s.script ? "运行 " + link(s.script) : "见分步记录中的代码和参数"
    const edit = s.script ? " · " + link(s.script, "编辑脚本") : ""
    lines.push("- " + ordered[i] + edit + " · " + detail)
  })
  lines.push("", "## 分析结果", "")
  const budget = {left: 32 * 1024 * 1024}
  let figures = 0, tables = 0, changed = false
  const owners = new Map<string, Index["steps"][number]>()
  for (const s of [...steps].sort((a,b) => a.time.localeCompare(b.time))) {
    for (const p of s.outputs) owners.set(p, s)
  }
  const stale = steps.some(s => s.inputs?.some(p => {
    const producer = owners.get(p)
    return producer && producer !== s && producer.versions?.[p] && s.versions?.[p] &&
      producer.versions[p] !== s.versions[p]
  }))
  for (const s of steps) {
    lines.push("### " + inline(s.title), "", (s.failed ? "**执行失败** · " : "") + inline(s.summary), "")
    for (const path of s.outputs) {
      if (owners.get(path) !== s) continue
      const version = s.versions?.[path]
      const picture = imageType.test(path)
      const table = tableType.test(path) && !/^data\//i.test(path)
      const name = basename(path)
      const open = link(path, name)
      if (s.failed || !version || (!picture && !table) || /^data\/raw\//i.test(path) ||
          (picture && figures >= 10) || (table && tables >= 10)) {
        lines.push("- " + open, "")
        continue
      }
      try {
        const bytes = verifiedBytes(root, path, version, budget)
        const title = name.replace(/\.[^.]+$/, "")
        if (picture) {
          lines.push("!" + link(path, title), "", "**图 " + (++figures) + "**　" + open, "")
        } else {
          const preview = await tablePreview(bytes, path)
          lines.push("**表 " + (++tables) + "**　" + open, "", ...preview, "")
        }
      } catch {
        changed = true
        lines.push(open + " · 文件版本、格式或大小未满足预览条件，请核对原件。", "")
      }
    }
  }
  if (deep && (unfinished || stale || changed))
    throw Error("部分步骤尚未完成或文件版本无法核对，请先检查基础报告。")
  const pending = index.remaining?.length ? ["待执行 · " + index.remaining.map(inline).join("、")] : []
  lines.push("## 结果解读", "")
  const interpretations = prose("interpretation")
  if (stale) lines.push("部分步骤使用的输入与上游最新输出版本不同。请重跑相关步骤，再解读结果。", "")
  else if (changed) lines.push("部分结果文件无法核对，以下结论暂缓发布。", "")
  else if (!unfinished && interpretations.length) lines.push(...interpretations, "")
  else if (unfinished) lines.push("部分步骤尚未完成，当前只列出已经获得的结果。", "")
  else lines.push("当前记录只有执行输出，未提供独立的结果解读。", "")

  if (pending.length) lines.push(...pending, "")
  lines.push("## 主要结论", "")
  const conclusions = prose("conclusion")
  if (unfinished || changed || stale) lines.push("请先核对步骤状态和文件版本，再确认综合结论。", "")
  else if (conclusions.length) lines.push(...conclusions, "")
  else {
    const last = successful.findLast(s => !/^(未记录|运行期间有)/.test(s.summary))
    lines.push(last ? "可核对的末步结果为“" + inline(last.summary) + "”。尚无单独记录的综合结论。" : "现有记录不足以形成综合结论。", "")
  }
  lines.push("## 局限与复现", "", ...prose("limitations").flatMap(p => [p, ""]),
    ...(successful.some(s => s.findings) ? ["解读与结论包含分析脚本明确输出的文字。", ""] : []),
    "报告依据执行记录" + (notes.length ? "和已有分析答复" : "") + "整理，尚未独立复核。点击分析步骤可查阅代码、参数和历史记录。", "",
    ...distinct(steps.map(s => s.environment)).map(e => "- " + inline(e)),
    ...distinct(steps.flatMap(s => s.packages ?? [])).map(p => "- " + inline(p)),
    ...scripts.map(p => "- " + link(p)), "")
  return lines.join("\n")
}
