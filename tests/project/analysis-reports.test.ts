import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ArtifactExecution, ArtifactObservation } from "../../src/artifacts/model.js"
import { applyLayout, previewLayout } from "../../src/project/science-layout.js"
import { renderAnalysisSummary } from "../../src/project/analysis-summary.js"
import { installSummary, updateAnalysisReports, reportIndex } from "../../src/project/analysis-reports.js"

describe("手动发布分析报告", () => {
  let root: string, ex: ArtifactExecution
  const dir = "results/reports/"
  const read = (file: string) => readFileSync(join(root, file), "utf8")
  const write = (file: string, text: string) => writeFileSync(join(root, file), text)
  const reports = () => readdirSync(join(root, dir)).filter(path => path.endsWith(".md"))
  const summary = dir + "分析总报告.md"
  const generate = async () => installSummary(root,(await renderAnalysisSummary(root,[]))!)
  const plan = ["质量检查", "计算均值"]
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dawn-analysis-"))
    ex = {
      workspace: root, projectId: "p", sessionId: "s", id: "one",
      createdAt: "2026-12-19T06:10:00Z", status: "partial", dispatch: "completed",
      language: "python", tool: "run_code", code: "# 核对样本量\nprint(7)", codeSha256: "a".repeat(64), gaps: [],
      log: {head: "7", tail: "", bytes: 1, omittedBytes: 0},
    }
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it("只记录已经执行的分析，跳过普通工作区、读写文件、环境查询和未提交的调用", () => {
    updateAnalysisReports(ex, [])
    expect(readdirSync(root)).toEqual([])
    applyLayout(root)
    const original = read("README.md")
    for (const tool of ["read", "write", "inspect_data", "bash"])
      expect(updateAnalysisReports({ ...ex, tool, code: JSON.stringify({ command: "ls data" }) }, [])).toBeUndefined()
    updateAnalysisReports({ ...ex, dispatch: "not_dispatched" }, [])
    expect(read("README.md")).toBe(original)
    expect(reports()).toEqual([])
  })

  it("按声明保留输入和图表，重跑同一步保留历史、手写文档及其换行", async () => {
    const notes = "# 研究目的\r\n手写内容\r\n"
    write("README.md", notes)
    applyLayout(root)
    const files: ArtifactObservation[] = (["declared_input", "changed"] as const).map((relation, i) => ({
      ...ex, relation, id: String(i), fileId: String(i), sha256: "1".repeat(64),
      attribution: "ambiguous", path: i ? "results/figures/分组 #1.png" : "data/raw/input.csv",
    }))
    const first = updateAnalysisReports(ex, files, {number:1, plan})!
    const path = dir + "01_质量检查.md"
    expect(first.filesCreated).toEqual([])
    expect(reports()).toEqual([])
    expect(read("README.md")).toBe(notes)
    expect(await generate()).toBe(true)
    expect(read(summary)).toContain("待执行 · 计算均值")
    expect(read(path)).toContain("../../data/raw/input.csv")
    expect(read(path)).toContain("![分组 #1.png](../figures/")
    expect(read(path)).toContain("%20%231.png")
    write(path, read(path) + "\n研究者备注")
    write(summary, read(summary) + "\n总报告备注")
    write("README.md", read("README.md") + "补充信息")
    expect(updateAnalysisReports(ex, files, {number:1, plan})).toBeUndefined()
    updateAnalysisReports({ ...ex, id: "two" }, files, {number:1, plan})
    updateAnalysisReports({ ...ex, id: "three" }, [], {number:2, plan})
    expect(read(path)).not.toContain("第 2 次执行")
    expect(read(summary)).toContain("待执行")
    expect(await generate()).toBe(true)
    const once = read(path)
    expect(await generate()).toBe(true)
    expect(read(path)).toBe(once)
    expect(reports()).toHaveLength(3)
    expect(read(summary)).not.toContain("待执行")
    expect(read(summary)).toContain("总报告备注")
    expect(read(path)).toContain("研究者备注")
    expect(read(path)).toContain("第 2 次执行")
    expect(read(path)).toContain("第 1 次执行")
    expect(read("README.md").startsWith(notes)).toBe(true)
    expect(read("README.md")).toContain("补充信息")
    expect(read("README.md").match(/## 分析进度/g)).toHaveLength(1)
  })

  it("屏蔽凭据、隔离代码围栏，结果摘要不混入诊断日志", async () => {
    applyLayout(root)
    const code = "api_key = 'private-value'\nprint(7)\n# ```\n# <!-- dawn:analysis:end -->"
    updateAnalysisReports({ ...ex, code, log: { ...ex.log!, head:"warning\npassword=private-value\n7" } }, [], {number:1,plan}, "7")
    await generate()
    expect(read(summary)).not.toContain("warning")
    expect(read(dir + "01_质量检查.md")).toContain("warning")
    for (const file of [...reports().map(p => dir + p), "README.md", reportIndex])
      expect(read(file)).not.toContain("private-value")
    expect(read(dir + "01_质量检查.md").match(/dawn:analysis:end/g)).toHaveLength(1)
  })

  it("直接调用脚本时同路径的新参数沿用原步骤", async () => {
    applyLayout(root)
    for (const id of ["1","2"]) {
      const code = JSON.stringify({command: "Rscript --vanilla analysis/scripts/01_检查.R " + id})
      updateAnalysisReports({...ex, id, tool:"bash", code}, [])
    }
    await generate()
    expect(reports()).toHaveLength(2)
    expect(read(dir + "01_检查.md")).toContain("第 2 次执行")
    expect(read(dir + "01_检查.md")).toContain("Rscript --vanilla")
  })

  it("已有同名手写总报告或损坏索引时预检给出冲突", () => {
    applyLayout(root)
    rmSync(join(root, reportIndex))
    write(summary, "手写报告")
    expect(previewLayout(root).conflicts).toContain(summary)
    write(reportIndex, "broken")
    expect(previewLayout(root).conflicts).toContain(reportIndex)
    expect(read(summary)).toBe("手写报告")
  })

  it.each(["冲突", "损坏标记", "符号链接"])("遇到%s时不覆盖原有文档或写一半", async mode => {
    applyLayout(root)
    if (mode === "冲突") write(summary, "手工总结")
    if (mode === "损坏标记") write("README.md", "正文\n<!-- dawn:analysis:start -->")
    if (mode === "符号链接") symlinkSync(join(root, "README.md"), join(root, summary))
    updateAnalysisReports(ex, [], {number:1, plan})
    const original = read("README.md"), before = read(reportIndex), list = reports()
    await expect(generate()).rejects.toThrow()
    expect(read("README.md")).toBe(original)
    expect(read(reportIndex)).toBe(before)
    expect(reports()).toEqual(list)
    if (mode === "冲突") expect(read(summary)).toBe("手工总结")
  })
})
