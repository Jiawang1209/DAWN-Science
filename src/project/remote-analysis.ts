import { createHash, randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import type { CaptureHandle, CaptureRequest } from '../artifacts/capture.js'
import { ArtifactPath, type ArtifactExecution, type ArtifactObservation } from '../artifacts/model.js'
import type { ArtifactStore } from '../artifacts/store.js'
import { missingFile } from '../remote/transfer-io.js'
import { analysisScript, appendAnalysisStep, indexSchema, inputVersionChanged, outputOwners, reportIndex, type Index } from './analysis-reports.js'
import {
  assetLimit, checkDirectory, checkTarget, commitReports, readIndex, readSnapshot, scopeKey,
  withReportLock, type RemoteReportTarget,
} from './remote-report-files.js'

export interface RemoteAnalysisScope extends RemoteReportTarget {
  cwd?: string
  projectId: string
  sessionId: string
  store: Pick<ArtifactStore, 'putExecution' | 'execution'>
}

const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const chart = /\.(csv|tsv|xlsx|png|jpe?g|svg|webp|gif)$/i

// Only observe result locations. Never walk the server home, raw inputs, or previous reports.
async function outputs(target: RemoteReportTarget) {
  const files = new Map<string, {stamp:string; size:number; sha256?:string}>()
  const remote = target.executor
  let directories = 32
  async function scan(path: string) {
    if (--directories < 0) return
    const directory = posix.join(target.root, path)
    const stat = await remote.lstat(directory).catch(error => { if (!missingFile(error)) throw error })
    if (stat?.kind !== 'directory') return
    await checkDirectory(target, directory)
    const children = await remote.readdir(directory)
    for (const child of children) {
      const name = path + '/' + child.name
      if (child.name.includes('/') || !ArtifactPath.safeParse(name).success || name === 'results/reports') continue
      if (child.directory) {
        if (directories > 0) await scan(name)
      } else if (files.size < 512) {
        files.set(name, {stamp:child.size + ':' + child.mtimeMs, size:child.size})
      }
    }
  }
  await Promise.all(['results', 'figures', 'data/processed'].map(scan))
  // SFTP time stamps can have only second precision. Bound both reads and bytes,
  // and keep the time stamp for an identical result rewritten in a later run.
  let remaining = 32 * 1024 * 1024
  const candidates = [...files].filter(([path,file]) =>
    chart.test(path) && !path.startsWith('data/') && file.size <= assetLimit)
  candidates.sort(([a],[b]) => a.localeCompare(b))
  const queue = candidates.slice(0,32).filter(([,file]) => {
    if (file.size > remaining) return false
    remaining -= file.size
    return true
  })
  async function fingerprint() {
    for (let item; (item = queue.shift());) {
      const [path,meta] = item
      const file = await readSnapshot(target,path,meta.size)
      if (file) meta.sha256 = digest(file.bytes)
    }
  }
  await Promise.all(Array.from({length:Math.min(4,queue.length)},fingerprint))
  return files
}

function relativeInput(target: RemoteAnalysisScope, input: string) {
  const path = posix.relative(target.root, posix.resolve(target.cwd ?? target.root, input))
  return ArtifactPath.safeParse(path).success ? path : undefined
}

// A mutable project file alone must not authorize reads on behalf of a model.
function evidence(step: Index['steps'][number]) {
  const {pending, ...record} = step
  return digest(JSON.stringify(record))
}

export function recordedExecution(target: RemoteAnalysisScope, step: Index['steps'][number]) {
  const ex = target.store.execution(target.projectId, step.execution)
  const receipt = ex?.environment as {remoteEvidence?:string; pending?:string} | undefined
  if (ex?.workspace !== scopeKey(target) || receipt?.remoteEvidence !== evidence(step) ||
      (step.pending !== undefined && receipt.pending !== digest(step.pending))) return
  return ex
}

export async function remoteAnalysisForSession(target: RemoteAnalysisScope) {
  const snapshot = await readIndex(target)
  if (!snapshot) return
  const verified = snapshot.index.steps.flatMap(step => {
    const ex = recordedExecution(target, step)
    return ex ? [{step,ex}] : []
  })
  const owners = outputOwners(verified.map(row => row.step))
  const visible = verified.filter(row => row.ex.sessionId === target.sessionId)
  const ids = new Set(visible.map(row => row.ex.id))
  const analysisSteps = visible.map(({step,ex}) => {
    const dependencies = new Set<string>()
    for (const input of step.inputs ?? []) {
      const source = owners.get(input)
      if (source && source !== step && ids.has(source.execution)) dependencies.add(source.execution)
    }
    const version = step.script && step.versions?.[step.script]
    const origin = step.origin && target.store.execution(target.projectId,step.origin)
    const anchor = origin && origin.workspace === ex.workspace && origin.sessionId === ex.sessionId ? origin : ex
    return {
      execution:ex.id, title:step.title, summary:step.summary, attempts:step.attempts, failed:step.failed,
      ...(anchor.toolCallId ? {tool:anchor.toolCallId} : {}), ...(anchor.runId ? {run:anchor.runId} : {}),
      ...(ex.runId ? {latestRun:ex.runId} : {}),
      // The file editor uses the terminal cwd for relative paths, which may have moved.
      ...(step.script ? {script:posix.join(target.root,step.script)} : {}), ...(version ? {version} : {}),
      outputs:step.outputs.filter(path => owners.get(path) === step),
      dependencies:[...dependencies], stale:inputVersionChanged(step,owners),
    }
  })
  return {analysisSteps, hasProjectAnalysis:verified.length > 0}
}

export async function beginRemoteAnalysis(target: RemoteAnalysisScope, request: CaptureRequest,
  notify: (error?: unknown) => void): Promise<CaptureHandle | undefined> {
  if (request.inspection || !['bash','run_code','notebook'].includes(request.tool)) return
  if (target.cwd && target.cwd !== target.root &&
      (!posix.isAbsolute(target.cwd) || !relativeInput(target, target.cwd))) return
  const {projectId, sessionId} = target
  const scope = {projectId, sessionId, workspace:scopeKey(target)}
  const ex: ArtifactExecution = {
    ...scope, id:randomUUID(), createdAt:new Date().toISOString(), tool:request.tool,
    code:request.code, codeSha256:digest(request.code), gaps:[], status:'pending', dispatch:'not_dispatched',
    ...(request.language ? {language:request.language} : {}),
    ...(request.sequence ? {sequence:request.sequence} : {}),
    ...(request.runId ? {runId:request.runId} : {}),
    ...(request.toolCallId ? {toolCallId:request.toolCallId} : {}),
  }
  const resolveScript = (input:string) => relativeInput(target,input)
  const script = analysisScript(ex,resolveScript)
  if (ex.tool === 'bash' && !script) return
  if (!await readIndex(target)) return
  const files: ArtifactObservation[] = []
  function record(path:string, input:boolean, version?:string) {
    files.push({...scope,id:randomUUID(),fileId:path,path,createdAt:new Date().toISOString(),
      executionId:ex.id, relation:input?'declared_input':'changed', attribution:input?'declared':'observed', gaps:[],
      ...(version?.length === 64 ? {sha256:version} : {})})
  }
  const inputs = new Set<string>()
  if (script) inputs.add(script)
  for (const raw of (request.inputPaths ?? []).slice(0,64)) {
    const path = relativeInput(target,raw)
    if (path) inputs.add(path)
  }
  const before = await outputs(target)
  for (const path of inputs) {
    // A declared result table can reuse the pre-execution fingerprint.
    // Never download raw input data to calculate a version.
    const bytes = /\.(py|r)$/i.test(path) && !path.startsWith('data/') ? (await readSnapshot(target,path,assetLimit))?.bytes : undefined
    record(path, true, bytes ? digest(bytes) : before.get(path)?.sha256)
  }
  let finished = false
  return {
    dispatched() { ex.dispatch='dispatched' },
    async finish(result) {
      if (finished || ex.dispatch !== 'dispatched') return
      finished = true
      try {
        checkTarget(target)
        ex.finishedAt = new Date().toISOString()
        ex.dispatch = result.failed ? 'failed' : 'completed'
        ex.status = result.failed ? 'failed' : 'captured'
        const after = await outputs(target)
        for (const [path,file] of after) {
          const prior = before.get(path)
          if (prior?.stamp !== file.stamp || (prior.sha256 && file.sha256 && prior.sha256 !== file.sha256))
            record(path,false,file.sha256)
        }
        await withReportLock(target, async () => {
          const snapshot = await readIndex(target)
          if (!snapshot) throw Error('项目分析记录已移除。')
          const {original,index} = snapshot
          const output = (result.reportOutput ?? result.logText)?.slice(0,16384)
          if (!appendAnalysisStep(index, ex, files, request.analysisStep, output, {
            resolveScript, trustedHistory: previous => !!recordedExecution(target,previous),
          })) return
          const parsed = indexSchema.parse(index)
          const step = parsed.steps.find(s=>s.execution===ex.id)!
          // Keep the host receipt separate from the server-editable ledger. No remote paths go to the local filesystem probe.
          const {code, ...receipt} = ex
          target.store.putExecution({...receipt,environment:{remoteEvidence:evidence(step), pending:digest(step.pending ?? '')}})
          await commitReports(target,[{path:reportIndex,before:original,bytes:Buffer.from(JSON.stringify(parsed)+'\n')}])
        })
        notify()
      } catch (error) { notify(error) }
    },
  }
}
