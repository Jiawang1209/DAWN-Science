import { Worker } from "node:worker_threads"
import type { ArtifactExecution } from "../artifacts/model.js"
import { installSummary, type CompletedReport } from "./analysis-reports.js"
import type { AnalysisAnswer } from "./analysis-summary.js"

type Job = { root: string; sessionId: string; projectId: string; answers: AnalysisAnswer[] }
type Call = Pick<ArtifactExecution,"id"|"workspace"|"sessionId"|"projectId"|"toolCallId">

/** One worker at a time. Newer executions supersede a pending render, never the user's edits. */
export class AnalysisBackground {
  private pending = new Map<string, Call[]>()
  private jobs = new Map<string, Job>()
  private active?: {worker: Worker; timer: ReturnType<typeof setTimeout>} | undefined
  private closed = false

  constructor(private hooks: {
    valid: (job: Job) => boolean
    updated: (job: Job) => void
    failed: (sessionId: string, message: string) => void
  }) {}

  record(ex: ArtifactExecution) {
    if (this.closed) return
    if (!ex.toolCallId || ex.tool === "notebook") {
      this.enqueue(ex, [])
      return
    }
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
    this.enqueue(last, answer?.text && executions.length ? [{executions, text:answer.text.slice(0,16000)}] : [])
  }

  private enqueue(call: Call, answers: AnalysisAnswer[]) {
    const {workspace:root, sessionId, projectId} = call
    const prior = this.jobs.get(root)
    this.jobs.set(root, {root, sessionId, projectId, answers: [...(prior?.answers ?? []), ...answers]})
    setImmediate(() => this.next())
  }

  private next() {
    if (this.closed || this.active) return
    const job = this.jobs.values().next().value
    if (!job) return
    this.jobs.delete(job.root)
    if (!this.hooks.valid(job)) { setImmediate(() => this.next()); return }
    let settled = false
    const finish = ({report, error}: {report?: CompletedReport; error?: string}) => {
      if (this.closed || settled) return
      settled = true
      if (this.active) {
        clearTimeout(this.active.timer)
        void this.active.worker.terminate()
        this.active = undefined
      }
      try {
        if (!this.hooks.valid(job)) return
        const newer = this.jobs.get(job.root)
        if (newer) { newer.answers.unshift(...job.answers); return }
        if (error) throw Error(error)
        if (report && installSummary(job.root, report)) this.hooks.updated(job)
      } catch (e) {
        this.hooks.failed(job.sessionId, e instanceof Error ? e.message : String(e))
      } finally { setImmediate(() => this.next()) }
    }
    try {
      const worker = new Worker(new URL("../../dist/native/analysis-summary-worker.mjs", import.meta.url), {
        workerData: {root: job.root, answers: job.answers}, resourceLimits: {maxOldGenerationSizeMb: 192},
      })
      this.active = {worker, timer: setTimeout(() => finish({error: "整理超时，已保留分步记录。"}), 15000)}
      worker.once("message", finish)
      worker.once("error", e => finish({error: String(e)}))
      worker.once("exit", () => finish({error:"报告进程提前结束。"}))
    } catch (e) { finish({error: String(e)}) }
  }

  dispose() {
    this.closed = true
    this.pending.clear()
    this.jobs.clear()
    if (this.active) { clearTimeout(this.active.timer); void this.active.worker.terminate() }
  }
}
