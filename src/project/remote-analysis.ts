import { createHash, randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import type { CaptureHandle, CaptureRequest } from '../artifacts/capture.js'
import { ArtifactPath, type ArtifactExecution, type ArtifactObservation } from '../artifacts/model.js'
import type { ArtifactStore } from '../artifacts/store.js'
import { missingFile } from '../remote/transfer-io.js'
import { chartExtensions, remoteRunFiles, type RemoteOutput } from './remote-run-files.js'
import { analysisScript, appendAnalysisStep, indexSchema, inputVersionChanged, outputOwners, reportIndex, type Index } from './analysis-reports.js'
import {
  assetLimit, checkTarget, commitReports, parseIndex, readIndex, readSnapshot, scopeKey,
  withReportLock, type RemoteReportTarget,
} from './remote-report-files.js'

export interface RemoteAnalysisScope extends RemoteReportTarget {
  python?: string | undefined
  cwd?: string
  projectId: string
  sessionId: string
  store: Pick<ArtifactStore, 'putExecution' | 'execution'>
}

const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

// Only observe result locations. Never walk the server home, raw inputs, or previous reports.
async function outputs(target: RemoteReportTarget) {
  const files = new Map<string, RemoteOutput>()
  const remote = target.executor
  let directories = 32
  async function scan(path: string) {
    const directory = posix.join(target.root, path)
    const [stat,canonical] = await Promise.all([
      remote.lstat(directory).catch(error=>{ if (!missingFile(error)) throw error }),
      remote.realpath(directory).catch(error=>{ if (!missingFile(error)) throw error }),
    ])
    if (stat?.kind !== 'directory') return []
    checkTarget(target)
    if (canonical !== directory) throw Error('项目目录已变化或包含链接，请重新检查。')
    const folders: string[] = []
    const children = await remote.readdir(directory)
    for (const child of children) {
      const name = path + '/' + child.name
      if (child.name.includes('/') || !ArtifactPath.safeParse(name).success || name === 'results/reports') continue
      if (child.directory) {
        if (folders.length < directories) folders.push(name)
      } else if (files.size < 512) {
        files.set(name, {stamp:child.size + ':' + child.mtimeMs, size:child.size})
      }
    }
    return folders
  }
  // Traverse siblings together, keeping the original directory and file limits.
  const pending = ['results', 'figures', 'data/processed']
  while (pending.length && directories > 0) {
    const batch = pending.splice(0, Math.min(4, directories))
    directories -= batch.length
    for (const children of await Promise.all(batch.map(scan))) pending.push(...children)
  }
  // SFTP time stamps can have only second precision. Bound both reads and bytes,
  // and keep the time stamp for an identical result rewritten in a later run.
  let remaining = 32 * 1024 * 1024
  const candidates = [...files].filter(([path,file]) =>
    chartExtensions.includes(posix.extname(path).toLowerCase()) && !path.startsWith('data/') && file.size <= assetLimit)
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
      execution:ex.id, title:step.title, ...(step.method ? {method:step.method} : {}), summary:step.summary, attempts:step.attempts, failed:step.failed,
      ...(ex.toolCallId && ex.toolCallId !== anchor.toolCallId ? {latestTool:ex.toolCallId} : {}),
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
  notify: (error?: unknown) => void,
  runtime?: {scriptVersion?:string; environment:{version?:string}}): Promise<CaptureHandle | undefined> {
  if (request.inspection || !['bash','run_code','notebook'].includes(request.tool)) return
  if (target.cwd && target.cwd !== target.root &&
      (!posix.isAbsolute(target.cwd) || !relativeInput(target, target.cwd))) {
    if (runtime?.scriptVersion) throw Error('内核工作目录已变化，请重新打开项目。')
    return
  }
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
  // Read only declared scripts, concurrently with the output scan. No raw data downloads.
  async function scriptVersions() {
    const versions = new Map<string,string>()
    for (const path of inputs) {
      if (!/\.(py|r)$/i.test(path) || path.startsWith('data/')) continue
      const file = await readSnapshot(target,path,assetLimit)
      if (file) versions.set(path,digest(file.bytes))
    }
    return versions
  }
  const single = inputs.size === 1 ? [...inputs][0] : undefined
  const expected = runtime?.scriptVersion
  function verifyScript(version?:string) {
    if (!expected) return
    checkTarget(target)
    if (!single || version !== expected || ex.codeSha256 !== expected)
      throw Error('远端脚本已变化，请重新打开后再运行')
  }
  const batch = single && request.tool === 'notebook' && request.language === 'python' && !request.toolCallId
    ? remoteRunFiles(target,target.python) : undefined
  const start = await batch?.scan(single)
  if (start) parseIndex(start.original)
  else if (!await readIndex(target)) {
    // An ordinary project without a report index still needs the same version guard.
    if (expected && single) verifyScript((await scriptVersions()).get(single))
    else verifyScript()
    return
  }
  const [before, versions] = start && single && start.version
    ? [start.files, new Map([[single,start.version]])] as const
    : await Promise.all([outputs(target), scriptVersions()])
  verifyScript(single ? versions.get(single) : undefined)
  for (const path of inputs) record(path,true,versions.get(path) ?? before.get(path)?.sha256)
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
        const observed = start ? undefined : await outputs(target)
        await withReportLock(target, async () => {
          // The post-run batch reads the latest ledger *inside* the project lock.
          const end = start && await batch?.scan()
          const after = end?.files ?? observed ?? await outputs(target)
          for (const [path,file] of after) {
            const prior = before.get(path)
            if (prior?.stamp !== file.stamp || (prior.sha256 && file.sha256 && prior.sha256 !== file.sha256))
              record(path,false,file.sha256)
          }
          const snapshot = end ? parseIndex(end.original) : await readIndex(target)
          if (!snapshot) throw Error('项目分析记录已移除。')
          const {original,index} = snapshot
          const output = (result.reportOutput ?? result.logText)?.slice(0,16384)
          if (runtime?.environment.version) ex.environment = {version:runtime.environment.version}
          if (!appendAnalysisStep(index, ex, files, request.analysisStep, output, {
            resolveScript, trustedHistory: previous => !!recordedExecution(target,previous),
          })) return
          const parsed = indexSchema.parse(index)
          const step = parsed.steps.find(s=>s.execution===ex.id)!
          // Keep the host receipt separate from the server-editable ledger. No remote paths go to the local filesystem probe.
          const {code, ...receipt} = ex
          target.store.putExecution({...receipt,environment:{remoteEvidence:evidence(step), pending:digest(step.pending ?? '')}})
          const bytes = Buffer.from(JSON.stringify(parsed)+'\n')
          if (end && batch) await batch.replace(reportIndex,bytes,digest(original.bytes),original.mode)
          else await commitReports(target,[{path:reportIndex,before:original,bytes}])
        })
        notify()
      } catch (error) { notify(error) }
    },
  }
}
