import { composeDeep, deepReport, evidenceText } from "../../src/project/deep-report.js"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import ExcelJS from "exceljs"
import { applyLayout } from "../../src/project/science-layout.js"
import { extractAnalysisNote, renderAnalysisSummary } from "../../src/project/analysis-summary.js"
import { installSummary, rerunInputs, reportIndex, summaryPath, updateAnalysisReports } from "../../src/project/analysis-reports.js"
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

  it("保存后重跑同一脚本更新原计划，只有明确标记的输出进入解读，旧结论失效", async () => {
    const script = "analysis/scripts/分析.R", data = "data/raw/input.csv"
    function run(id: string, code: string, output: string) {
      const ex: ArtifactExecution = {
        id, workspace:root, projectId:"p", sessionId:"s", status:"captured", dispatch:"completed",
        createdAt:"2026-12-19T06:10:00Z", tool:id==="first"?"run_code":"notebook", language:"R", code,
        codeSha256:createHash("sha256").update(code).digest("hex"), gaps:[],
      }
      const inputs: ArtifactObservation[] = [script,data].map(p => ({
        ...ex, path:p, fileId:p, relation:"declared_input", attribution:"declared",
        sha256:p===script?ex.codeSha256:"1".repeat(64),
      }))
      updateAnalysisReports(ex,inputs,id==="first"?{plan:["按产地比较"],number:1}:undefined,output)
      return inputs
    }
    const inputs = run("first", "# 以植株为单位\nx <- 1", "n=3\n【结果解读】组间存在差异。\n【主要结论】旧的组间比较。")
    writeFileSync(path(script), "x <- 999")
    await expect(renderAnalysisSummary(root,[],false,true)).rejects.toThrow("重新运行脚本")
    expect(rerunInputs(root,path(script),() => inputs)).toEqual([data])
    expect(rerunInputs(root,script,() => inputs.slice(1))).toEqual([])
    const first = (await renderAnalysisSummary(root,[]))!
    expect(first.body).toContain("[编辑脚本](")
    expect(first.body).toContain("## 结果解读\n\n组间存在差异。")
    expect(first.body).toContain("## 主要结论\n\n旧的组间比较。")
    run("again","# 新样本\nx <- 2","n=6\n【结果解读】两组均值一致。\n【主要结论】比较结果已更新。")
    const next = (await renderAnalysisSummary(root,[]))!
    expect(next.body).not.toContain("旧的组间比较")
    expect(next.body).toContain("## 结果解读\n\n两组均值一致。")
    expect(next.body).toContain("## 主要结论\n\n比较结果已更新。")
    const index = JSON.parse(read(reportIndex))
    expect(index.steps).toHaveLength(1)
    expect(index.steps[0]).toMatchObject({attempts:2,title:"按产地比较"})
    expect(installSummary(root,next)).toBe(true)
    expect(read("results/reports/01_按产地比较.md")).toContain("第 1 次执行")
    run("last","x <- 3","n=9")
    const latest = (await renderAnalysisSummary(root,[]))!
    expect(latest.body).not.toContain("比较结果已更新")
    expect(latest.body).toContain("未提供独立的结果解读")
  })

  const draft = "## 分析方法\n以样地为单位。\n## 结果解读\n组间差值为 0.6。\n## 主要结论\n两组均值不同。\n## 局限性\n限于样本。"
  const load = async () => (await renderAnalysisSummary(root,[],true))!
  async function prepare() {
    record([table,plot])
    expect(installSummary(root,(await renderAnalysisSummary(root,[answer]))!)).toBe(true)
    writeFileSync(path(summaryPath),read(summaryPath)+"\n研究者私有备忘")
    return (await load()).revision
  }

  it("深度撰写只发可预览的摘要，保留原文、图表及用户编辑，重复点击直接复用", async () => {
    const revision = await prepare()
    const original = read(summaryPath)
    let calls = 0
    const preview = await deepReport(root,undefined,async()=>{throw Error("预览不应调用模型")},()=>true,load)
    if (!preview.evidence) throw Error("缺少预览")
    expect(preview.evidence).toContain("2.1")
    expect(preview.evidence).not.toMatch(/研究者私有备忘|svg|results\/|figures\/|<svg|Python|print\(/)
    const generate = () => deepReport(root,revision,async req=>{
      ++calls
      expect(req.user).toBe(preview.evidence)
      req.onUsage({input:60,output:25})
      return {model:"model", text:draft}
    },()=>true,load)
    const result = await generate()
    if (!result.path) throw Error("缺少深度报告")
    const deep = read(result.path)
    expect(deep).toContain("![组别 #1](../figures/")
    expect(deep).toContain("查看基础版")
    expect(deep).toContain("输入 60 / 输出 25 token")
    expect(deep).toContain("组间差值为 0.6。")
    expect(deep).not.toContain("研究者私有备忘")
    expect(read(summaryPath)).toBe(original)
    writeFileSync(path(result.path),deep+"补充")
    expect(await generate()).toEqual({path:result.path,cached:true})
    expect(read(result.path)).toBe(deep+"补充")
    expect(calls).toBe(1)
    writeFileSync(path(result.path),"同名用户文件")
    await expect(generate()).rejects.toThrow("已有同名文件")
    expect(calls).toBe(1)
  })

  it("保留原始图表，去除跨章节重复句，校验表号并以结论收束", async () => {
    await prepare()
    const body = (await load()).body
    const evidence = evidenceText(body)
    expect(evidence).toContain("表 1")
    const render = (text:string) => composeDeep(body,evidence,text,"model")
    const report = render(draft.replace("限于样本。","两组均值不同。限于样本。"))
    expect(report.match(/两组均值不同。/g)).toHaveLength(1)
    expect(report.indexOf("## 局限性")).toBeLessThan(report.indexOf("## 主要结论"))
    expect(report.split("## 分析结果")[1]?.split("## 结果解读")[0]).toBe(body.split("## 分析结果")[1]?.split("## 结果解读")[0])
    expect(() => composeDeep(body,evidence+"\n| A | 1.2 | 3.4 | 5.6 |",draft.replace("组间差值为 0.6。","A 组分别为1.2、3.4和5.6。"),"m")).toThrow("重复整行")
    expect(composeDeep(body,evidence.replace("两组均值不同。","两次结果一致。"),draft.replace("组间差值为 0.6。","排序发生变化。"),"m")).toContain("请复核")
    const repeated = draft.replace("组间差值为 0.6。","表1显示两组均值不同，且另一批样本的结果一致。")
    expect(render(repeated)).toContain("另一批样本的结果与表 1 一致。")
    expect(render(repeated).match(/两组均值不同。/g)).toHaveLength(1)
    expect(render(repeated.replace("显示两组均值不同","显示两组均值接近"))).toContain("显示两组均值接近")
    expect(() => render(draft.replace("限于样本。","两组均值不同。"))).toThrow("重复章节")
    expect(() => render(draft.replace("组间差值","表 4 的组间差值"))).toThrow("未提供的表格")
  })

  it("限制单项目并发，在提交前和返回后同时检查版本", async () => {
    const revision = await prepare()
    await expect(deepReport(root,revision,async()=>{
      await expect(deepReport(root,revision,async()=>{throw Error("不应再次调用")},()=>true,load)).rejects.toThrow("正在撰写")
      writeFileSync(path(table),"x\n8\n")
      return {model:"model", text:draft}
    },()=>true,load)).rejects.toThrow("无法核对")
    await expect(deepReport(root,revision,async()=>{throw Error("不应发送")},()=>true,load)).rejects.toThrow("无法核对")
  })

  it("拒绝多余数值、不完整回复、超出长度的摘要和失效的确认", async () => {
    const revision = await prepare()
    const generate = (text:string) => deepReport(root,revision,async()=>({model:"m",text}),()=>true,load)
    await expect(generate(draft.replace("0.6","0.91"))).rejects.toThrow("数值")
    await expect(generate("## 分析方法")).rejects.toThrow("章节")
    expect(()=>evidenceText("## 分析方法\n"+"测".repeat(8001))).toThrow("8000")
    writeFileSync(path(summaryPath),read(summaryPath)+"新备注")
    await expect(generate(draft)).rejects.toThrow("已变化")
  })

  it("只复用相关执行的公开文字，表格、图片和步骤可直接阅读", async () => {
    record([table,plot])
    expect(installSummary(root,(await renderAnalysisSummary(root,[]))!)).toBe(true)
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
