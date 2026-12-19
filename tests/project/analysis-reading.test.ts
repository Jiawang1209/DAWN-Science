import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it, vi } from "vitest"
import type { ArtifactExecution, ArtifactObservation } from "../../src/artifacts/model.js"
import { applyLayout } from "../../src/project/science-layout.js"
import { interpretStep, parseReading } from "../../src/project/analysis-reading.js"
import { installSummary, readingEvidence, reportIndex, updateAnalysisReports } from "../../src/project/analysis-reports.js"
import { renderAnalysisSummary } from "../../src/project/analysis-summary.js"
import { conversationSteps } from "../../src/project/conversation-steps.js"

const model="deepseek/deepseek-flash"
const text="## 结果解读\n各组的均值可用于描述组间差异。\n## 主要结论\n本样本乙组均值较低。\n## 局限性\n缺少组内变异，无法评估精度。"

it("核对模型答复，拒绝不存在的统计值和无检验的显著性断言",()=>{
  for(const claim of ["下降 42%","显著低于甲组","差异取决于地理位置"])
    expect(()=>parseReading("a","a=5 b=3",{model,text:text.replace("较低",claim)})).toThrow()
  expect(()=>parseReading("a","a=5 b=3",{model,text:"结果解读：资料不全。"})).toThrow()
})

it.each(["R","python"])("%s 只采集本次计算，模型解读随重跑失效，拒绝迟到的答复", async language=>{
  const root=mkdtempSync(join(tmpdir(),"dawn-reading-"))
  try {
    applyLayout(root)
    const script="analysis/scripts/mean."+(language==="R"?"R":"py")
    const code="# 均值\nprint(3)"
    writeFileSync(join(root,script),code)
    const hash=createHash("sha256").update(code).digest("hex")
    const store={
      execution:(_project:string,id:string)=>ex.id===id?ex:undefined,
      latest:()=>[],
      analysisInputs:()=>new Map([[ex.id,[file]]]),
    }
    const output="甲 5 乙 3\n【主要结论】不采信脚本结论"
    const ex:ArtifactExecution={
      id:"a",runId:"a",workspace:root,projectId:"p",sessionId:"s",tool:"notebook",language,
      createdAt:new Date().toISOString(),dispatch:"completed",status:"captured",code,codeSha256:hash,gaps:[],
      log:{head:output,tail:"",bytes:Buffer.byteLength(output),omittedBytes:0},
    }
    const file:ArtifactObservation={...ex,path:script,fileId:"f",relation:"declared_input",attribution:"declared",sha256:hash}
    expect(readingEvidence({...ex,log:{...ex.log!,head:"password=secret\nx=5"}})).toBeUndefined()
    expect(readingEvidence({...ex,log:{...ex.log!,head:"warning 42",stdout:"均值 3"}})?.output).toBe("均值 3")
    updateAnalysisReports(ex,[file],undefined,output)
    const ask=vi.fn(async ({user}:{user:string})=>{
      expect(user).toContain("甲 5 乙 3")
      expect(user).not.toContain("不采信")
      expect(user).not.toContain("print")
      return {text,model}
    })
    const read=(id:string)=>interpretStep(root,"p","s",id,store,()=>true,ask)
    await expect(interpretStep(root,"p","other","a",store,()=>true,ask)).rejects.toThrow()
    expect(await read("a")).toEqual({cached:false})
    expect(await read("a")).toEqual({cached:true})
    expect(ask).toHaveBeenCalledTimes(1)
    expect(conversationSteps(root,"p","s",store)[0]?.reading?.model).toBe(model)
    const report=(await renderAnalysisSummary(root,[]))!
    expect(report.body).toContain("本样本乙组均值较低")
    expect(report.body).not.toContain("不采信")
    expect(installSummary(root,report)).toBe(true)
    const rerun=(id:string)=>{
      ex.id=id
      updateAnalysisReports(ex,[file],undefined,output)
    }
    rerun("b")
    expect(conversationSteps(root,"p","s",store)[0]?.reading).toBeUndefined()
    const pending=read("b")
    rerun("c")
    await expect(pending).rejects.toThrow("已变化")
    expect(JSON.parse(readFileSync(join(root,reportIndex),"utf8")).notes).toEqual([])
    writeFileSync(join(root,script),code+"\n# edit")
    await expect(read("c")).rejects.toThrow("脚本已变化")
  } finally { rmSync(root,{recursive:true,force:true}) }
})
