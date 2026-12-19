import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import ExcelJS from "exceljs"
import { applyLayout } from "../../src/project/science-layout.js"
import { extractAnalysisNote, renderAnalysisSummary } from "../../src/project/analysis-summary.js"
import { installSummary, reportIndex, summaryPath, updateAnalysisReports } from "../../src/project/analysis-reports.js"
import type { ArtifactExecution, ArtifactObservation } from "../../src/artifacts/model.js"

describe("后台分析总报告", () => {
  let root: string
  const path = (p: string) => join(root,p)
  const read = (p: string) => readFileSync(path(p),"utf8")
  const plot = "results/figures/组别 #1.svg"
  const table = "results/tables/统计.csv"
  const answer = {executions:["v1"], text:"## 方法\n按样地汇总。\n## 结果解读\nB 组比 A 组高 0.6。\n## 结论\n两组均值不同。\n## 局限性\n仅为描述性比较。"}
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(),"dawn-summary-"))
    writeFileSync(path("README.md"), "# 示例\n\n## 研究目的\n\n比较样地多样性。\n")
    applyLayout(root)
    writeFileSync(path(plot), "<svg/>")
    writeFileSync(path(table), 'group,n,mean\n"A | B",4,2.1\n')
  })
  afterEach(() => rmSync(root, {recursive:true, force:true}))
  function record(files: string[], id = "v1", failed = false, input?: string) {
    const ex: ArtifactExecution = {
      id, workspace: root, projectId:"p", sessionId:"s", status: failed ? "failed" : "captured",
      dispatch:failed ? "failed" : "completed", createdAt: "2026-12-19T06:10:00Z",
      tool:"run_code", code:"# 按组计算平均值\nprint(mean)", language:"python", codeSha256:"0".repeat(64), gaps:[],
    }
    const observed: ArtifactObservation[] = [...files, ...(input ? [input] : [])].map(p => ({
      ...ex, fileId:p, path:p, attribution:"observed", relation:p===input?"declared_input":"changed",
      sha256:createHash("sha256").update(readFileSync(path(p))).digest("hex"),
    }))
    updateAnalysisReports(ex, observed, undefined, "mean = 2.1")
  }

  it("只复用相关执行的公开文字，表格、图片和步骤可直接阅读", async () => {
    record([table,plot])
    writeFileSync(path(summaryPath),read(summaryPath)+"\n研究者补充")
    const result = (await renderAnalysisSummary(root, [answer, {executions:["other"], text:"结论：无关信息"}]))!
    expect(result.body).toContain("比较样地多样性。")
    expect(result.body).toContain("按样地汇总。")
    expect(result.body).toContain("按组计算平均值")
    expect(result.body).toContain("| A \\| B | 4 | 2.1 |")
    expect(result.body).toContain("![组别 #1](../figures/")
    expect(result.body).toContain("%20%231.svg")
    expect(result.body).toContain("两组均值不同。")
    expect(result.body).toContain("仅为描述性比较。")
    expect(result.body).not.toContain("无关信息")
    expect(installSummary(root,result)).toBe(true)
    expect(read(summaryPath)).toContain("研究者补充")
    expect((await renderAnalysisSummary(root,[]))!.body).toContain("两组均值不同。")
    record([table,plot],"v2")
    expect((await renderAnalysisSummary(root,[]))!.body).not.toContain("两组均值不同。")
  })

  it("运行失败时不复述成功结论，也不展示失败遗留的图表", async () => {
    record([plot,table], "v1", true)
    const result = (await renderAnalysisSummary(root,[answer]))!
    expect(result.body).toContain("阶段性结果")
    expect(result.body).not.toContain("两组均值不同")
    expect(result.body).not.toContain("![")
  })

  it("截断大型表格，拒绝链接和内容已变的预览", async () => {
    writeFileSync(path(table),"id,x\n"+Array.from({length:20},(_,i)=>i+",1").join("\n"))
    record([table,plot])
    expect((await renderAnalysisSummary(root,[]))!.body).toContain("前 8 行，共 20 行")
    writeFileSync(path(table),"private,data\nA,changed\n")
    rmSync(path(plot))
    symlinkSync(path(table),path(plot))
    const result = (await renderAnalysisSummary(root,[answer]))!
    expect(result.body).not.toContain("private")
    expect(result.body).not.toContain("![")
    expect(result.body).not.toContain("两组均值不同")
    expect(result.body).toContain("核对原件")
  })

  it("Excel 只预览第一张表，不执行公式", async () => {
    const book = new ExcelJS.Workbook()
    const ws = book.addWorksheet("分组均值")
    ws.addRow(["组别","均值"])
    ws.addRow(["A",1.5])
    ws.addRow(["B",{formula:"2+3"}])
    book.addWorksheet("未选表").addRow(["其他数据"])
    const name = "results/tables/统计.xlsx"
    await book.xlsx.writeFile(path(name))
    record([name])
    const result = (await renderAnalysisSummary(root,[]))!
    expect(result.body).toContain("| A | 1.5 |")
    expect(result.body).toContain("未计算")
    expect(result.body).not.toContain("其他数据")
  })

  it("分析重跑或用户修改期间丢弃过时的后台结果", async () => {
    record([table])
    const before = (await renderAnalysisSummary(root,[answer]))!
    writeFileSync(path(summaryPath),"人工整理")
    expect(installSummary(root,before)).toBe(false)
    expect(read(summaryPath)).toBe("人工整理")
    expect(read(reportIndex)).not.toContain("两组均值不同")
  })

  it("上游数据发生变化时暂缓结论", async () => {
    record([table])
    record([plot],"v2",false,table)
    writeFileSync(path(table),"id,y\nA,4")
    record([table],"v3")
    const result = (await renderAnalysisSummary(root,[{...answer,executions:["v2"]}]))!
    expect(result.body).toContain("输入与上游最新输出版本不同")
    expect(result.body).not.toContain("两组均值不同")
  })

  it("剔除凭据、代码、外部图片和交互建议，保留小数", () => {
    const note = extractAnalysisNote({executions:["1"],text:"结果解读：\n0.60 是均值之差。\napi_key=secret123\n```py\nprint('private')\n```\n![img](https://example.com)\n如果你想继续"})
    expect(note?.interpretation).toBe("0.60 是均值之差。")
  })
})
