import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import type { ArtifactExecution, ArtifactObservation } from "../../src/artifacts/model.js"
import { applyLayout } from "../../src/project/science-layout.js"
import { reportIndex, updateAnalysisReports } from "../../src/project/analysis-reports.js"
import { analysisForSession } from "../../src/project/conversation-steps.js"

it("区分跨会话记录，验证脚本版本，重跑保留原位置且仅标记依赖数据变化的步骤", () => {
  const root = mkdtempSync(join(tmpdir(), "dawn-steps-"))
  try {
    applyLayout(root)
    const executions = new Map<string,ArtifactExecution>()
    const declared = new Map<string,ArtifactObservation[]>()
    const latest = new Map<string,ArtifactObservation>()
    const analysis = (session="s")=>analysisForSession(root,"p",session,{
      execution:(_,id)=>executions.get(id), latest:()=>[...latest.values()], analysisInputs:()=>declared,
    })
    const list = () => analysis().analysisSteps
    expect(analysis().hasProjectAnalysis).toBe(false)
    const hash = (text:string)=>createHash("sha256").update(text).digest("hex")
    function run(id:string, script:string, input:string, output:string, data:string) {
      const code = "# " + script
      const ex: ArtifactExecution = {
        id, toolCallId:"tool-"+id, runId:"run-"+id, workspace:root, projectId:"p", sessionId:"s", status:"captured",
        dispatch:"completed", createdAt:new Date().toISOString(), tool:"notebook",
        language:"R", code, codeSha256:hash(code), gaps:[],
      }
      executions.set(id,ex)
      const inputs: ArtifactObservation[] = [script,input,"other.R"].map(path=>({
        ...ex, executionId:id, path, fileId:path, relation:"declared_input", attribution:"declared",
        sha256:path===script ? hash(code) : latest.get(path)?.sha256 ?? hash(path),
      }))
      declared.set(id,inputs)
      const file: ArtifactObservation = {...ex, executionId:id, fileId:output, path:output,
        relation:"changed", attribution:"observed", sha256:hash(data)}
      latest.set(output,file)
      updateAnalysisReports(ex,[...inputs,file])
    }
    run("one","a.R","raw.csv","x.csv","1")
    run("two","b.R","x.csv","y.csv","2")
    run("three","c.R","y.csv","z.csv","3")
    run("four","d.R","raw.csv","other.csv","0")
    expect(analysis("different")).toEqual({analysisSteps:[],hasProjectAnalysis:true})
    run("again","a.R","raw.csv","x.csv","1")
    expect(list().some(s=>s.stale)).toBe(false)
    run("change","a.R","raw.csv","x.csv","5")
    expect(list()[0]).toMatchObject({tool:"tool-one",latestTool:"tool-change",run:"run-one",latestRun:"run-change",attempts:3,script:"a.R"})
    expect(list().map(s=>s.stale)).toEqual([false,true,true,false])
    run("redo","b.R","x.csv","y.csv","2")
    expect(list().some(s=>s.stale)).toBe(false)
    const file = join(root,reportIndex)
    const index = JSON.parse(readFileSync(file,"utf8"))
    index.steps[0].script = "other.R"
    writeFileSync(file,JSON.stringify(index))
    expect(list()[0]?.script).toBeUndefined()
  } finally {
    rmSync(root,{recursive:true,force:true})
  }
})
