import { resolve } from "node:path"
import type { ArtifactStore } from "../artifacts/store.js"
import type { ResponseOf } from "../protocol/index.js"
import { capturedScript, readingEvidence, indexSchema, summarySnapshot } from "./analysis-reports.js"

type Step = NonNullable<ResponseOf<"listArtifacts">["analysisSteps"]>[number]

// The project index can be edited. A runnable path and its version must also
// belong to the host's capture for this project, workspace and conversation.
export function conversationSteps(...args: Parameters<typeof analysisForSession>) {
  return analysisForSession(...args).analysisSteps
}

export function analysisForSession(root: string, project: string, session: string,
  store: Pick<ArtifactStore, "execution" | "analysisInputs" | "latest">, latest = store.latest({projectId:project,workspace:root},session)) {
  const snapshot = summarySnapshot(root)
  const result: Step[] = []
  let hasProjectAnalysis = false
  if (!snapshot) return {analysisSteps:result, hasProjectAnalysis}
  const { steps, notes } = indexSchema.parse(JSON.parse(snapshot.original.text))
  const declared = store.analysisInputs(project,root,session,steps.map(s=>s.execution))
  const outputs = new Map(latest.map(o => [o.path,o]))
  const owner = new Map<string,Step>()
  const execution = (id:string) => {
    const ex = store.execution(project,id)
    if (!ex || ex.workspace !== resolve(root)) return
    // Report availability belongs to the project. Do not expose another
    // session's scripts, readings or execution IDs in the conversation.
    hasProjectAnalysis = true
    return ex.sessionId === session ? ex : undefined
  }
  const paths = new Set<string>()
  const ambiguous = new Set<string>()
  for (const {script} of steps) if (script) {
    if (paths.has(script)) ambiguous.add(script)
    paths.add(script)
  }
  for (const s of steps) {
    const ex = execution(s.execution)
    if (!ex) continue
    const anchor = (s.origin && execution(s.origin)) || ex
    const files = declared.get(ex.id) ?? []
    const script = capturedScript(ex,files)
    const version = files.find(f=>f.path===script)?.sha256
    const step: Step = {
      execution: ex.id, title:s.title, ...(s.method ? {method:s.method} : {}), summary:s.summary, failed:s.failed, attempts:s.attempts,
      ...(ex.toolCallId && ex.toolCallId !== anchor.toolCallId ? {latestTool:ex.toolCallId} : {}),
      ...(anchor.toolCallId ? {tool:anchor.toolCallId} : {}),
      ...(anchor.runId ? {run:anchor.runId} : {}),
      ...(ex.runId ? {latestRun:ex.runId} : {}),
      ...(script && script===s.script && !ambiguous.has(script) ? {script,...(version ? {version} : {})} : {}),
      outputs:s.outputs.filter(p => outputs.get(p)?.executionId === ex.id),
      dependencies:[], stale:false,
    }
    for (const file of files) {
      const source = owner.get(file.path)
      if (!source) continue
      step.dependencies.push(source.execution)
      if (source.failed || source.stale || !file.sha256 || outputs.get(file.path)?.sha256 !== file.sha256)
        step.stale = true
    }
    if (step.script && step.version && !step.failed && !step.stale) {
      const note = notes?.findLast(n=>n.model && n.executions.length===1 && n.executions[0]===ex.id)
      if (note?.model) {
        const {model, interpretation, conclusion, limitations} = note
        step.reading = {model, interpretation, conclusion, limitations}
      } else if (ex.tool==="notebook" && readingEvidence(ex)) step.canInterpret = true
    }
    for (const path of step.outputs) owner.set(path,step)
    result.push(step)
  }
  return {analysisSteps:result, hasProjectAnalysis}
}
