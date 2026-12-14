import type { Cell } from "../protocol/notebook-cells.js"
import { runSummary } from "./code-analysis.js"

export type ReportEntry = {
  number: number
  status: string
  source: string
  plots: string[]
  record?: string
  environment?: string | null
  tables?: string[]
}
function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}
// Paths of generated entries only. User-supplied filenames are never URL targets.
function link(path: string) {
  return '<a href="' + escape(path) + '">' + escape(path) + "</a>"
}
export function reportStep(cell: Cell, entry: ReportEntry) {
  const partial = cell.outputs.some(
    ({ output: o }) => ("truncated" in o && o.truncated) || ("tooLarge" in o && o.tooLarge),
  )
  const summary = entry.record ? runSummary(cell) : ""
  return [
    "<section><h2>#" + entry.number + " · " + escape(entry.status) + "</h2>",
    "<p>代码 " +
      link(entry.source) +
      " · 环境 " +
      (entry.environment ? link(entry.environment) : "未记录") +
      "</p>",
    entry.record ? "<p>执行记录 " + link(entry.record) + "</p>" : "",
    partial ? "<p>部分输出已截断或超限，不能据此还原全部结果。</p>" : "",
    summary ? "<h3>输出摘要</h3><pre>" + escape(summary) + "</pre>" : "",
    ...(entry.tables ?? []).map((file) => "<p>表格 " + link(file) + "</p>"),
    ...entry.plots.map(
      (file) =>
        '<figure><img loading="lazy" alt="图形" src="' +
        escape(file) +
        '"><figcaption>' +
        link(file) +
        "</figcaption></figure>",
    ),
    "</section>",
  ].join("\n")
}
export function researchReport(script: string, inputs: string[], sections: string[], notes: string[]) {
  return [
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>DAWN Science · 执行报告</title>
    <style>body{margin:3em auto;max-width:52em;padding:0 1em;font:16px/1.65 system-ui;color:#213739;overflow-wrap:anywhere}a{color:#126755}section{border-top:1px solid #cadad8;margin-top:2em}pre{white-space:pre-wrap;padding:1em;background:#f3f7f6}img{max-width:100%}figure{margin:1em 0}</style>
    <body><h1>DAWN Science · 执行报告</h1>`,
    "<p>" + link(script) + " · " + link("manifest.json") + " · " + link("SHA256SUMS") + "</p>",
    "<p>仅整理匹配的执行记录，未独立重跑。环境为内核启动时的快照，内存对象与后续依赖变化可能未记录。</p>",
    "<h2>导出时选择的输入</h2>",
    inputs.length
      ? "<ul>" + inputs.map((s) => "<li>" + escape(s) + "</li>").join("") + "</ul>"
      : "<p>未附加输入文件。</p>",
    ...notes.map((note) => "<p>" + escape(note) + "</p>"),
    ...(sections.length ? sections : ["<p>没有匹配的执行记录。</p>"]),
    "</body></html>",
  ].join("\n")
}
