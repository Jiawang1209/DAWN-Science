import type { ArtifactExecution } from "../artifacts/model.js"
import { recordAnalysisNote } from "./analysis-reports.js"
import { extractAnalysisNote } from "./analysis-summary.js"

type Call = Pick<ArtifactExecution,"id"|"workspace"|"sessionId"|"projectId"|"toolCallId">

/** Retain public findings for the associated executions. Never publish on idle. */
export class AnalysisBackground {
  private pending = new Map<string, Call[]>()
  constructor(private hooks: {
    valid: (job: {projectId:string; root:string}) => boolean
    failed: (sessionId: string, message: string) => void
  }) {}

  record(ex: ArtifactExecution) {
    if (!ex.toolCallId || ex.tool === "notebook") return
    const calls = this.pending.get(ex.sessionId) ?? []
    const {id, sessionId, projectId, workspace, toolCallId} = ex
    calls.push({id, sessionId, projectId, workspace, toolCallId})
    this.pending.set(sessionId, calls)
  }

  idle(sessionId: string, readAnswer: () => {text: string; toolIds: Set<string>} | undefined) {
    const calls = this.pending.get(sessionId)
    if (!calls?.length) return
    this.pending.delete(sessionId)
    const last = calls.at(-1)!
    let answer: ReturnType<typeof readAnswer>
    try { answer = readAnswer() } catch { /* No matching public answer available. */ }
    const executions = calls.filter(c => c.workspace === last.workspace && c.toolCallId &&
      answer?.toolIds.has(c.toolCallId)).map(c => c.id)
    if (!answer?.text || !executions.length || !this.hooks.valid({projectId:last.projectId,root:last.workspace})) return
    try {
      const note = extractAnalysisNote({executions,text:answer.text})
      if (note) recordAnalysisNote(last.workspace,note)
    } catch (error) {
      this.hooks.failed(sessionId, error instanceof Error ? error.message : String(error))
    }
  }
  dispose() { this.pending.clear() }
}
