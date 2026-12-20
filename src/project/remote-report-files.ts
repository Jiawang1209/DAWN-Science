import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import { TextDecoder } from 'node:util'
import { ArtifactPath } from '../artifacts/model.js'
import type { RemoteExecutor } from '../remote/ssh.js'
import { missingFile } from '../remote/transfer-io.js'
import { indexSchema, reportIndex } from './analysis-reports.js'

export interface RemoteReportTarget {
  executor: RemoteExecutor
  connectionId: string
  root: string
  valid: () => boolean
}

export const reportLimit = 2 * 1024 * 1024
export const assetLimit = 8 * 1024 * 1024
export const scopeKey = (target: RemoteReportTarget) => JSON.stringify([target.connectionId, target.root])
const queues = new Map<string, Promise<void>>()

// Concurrent sessions on the same host and project must merge into the latest index.
export async function withReportLock<T>(target: RemoteReportTarget, job: () => Promise<T>) {
  const key = scopeKey(target)
  const previous = queues.get(key)
  let release!: () => void
  const done = new Promise<void>(resolve => { release = resolve })
  queues.set(key, done)
  try {
    await previous
    checkTarget(target)
    return await job()
  } finally {
    release()
    if (queues.get(key) === done) queues.delete(key)
  }
}

export function checkTarget(target: RemoteReportTarget) {
  const {root} = target
  if (!target.valid() || root === '/' || !posix.isAbsolute(root) || root !== posix.normalize(root))
    throw Error('服务器连接或项目已变化，请重新打开项目。')
}

function absolute(target: RemoteReportTarget, path: string) {
  checkTarget(target)
  if (path !== reportIndex) ArtifactPath.parse(path)
  return posix.join(target.root, path)
}

export async function checkDirectory(target: RemoteReportTarget, directory: string) {
  checkTarget(target)
  if (await target.executor.realpath(directory) !== directory) throw Error('项目目录已变化或包含链接，请重新检查。')
}

export type Snapshot = { bytes: Buffer; mode: number }
export function decode(file: Snapshot) {
  return new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(file.bytes)
}

export async function readSnapshot(target: RemoteReportTarget, path: string, limit = reportLimit): Promise<Snapshot | undefined> {
  const file = absolute(target, path)
  const remote = target.executor
  const [stat,canonical] = await Promise.all([
    remote.lstat(file).catch(error => { if (!missingFile(error)) throw error }),
    remote.realpath(file).catch(error => { if (!missingFile(error)) throw error }),
  ])
  if (!stat) return
  if (stat.kind !== 'file' || stat.size > limit || canonical !== file)
    throw Error('文件不是普通文件、含有链接或超出大小限制：' + path)
  const bytes = await remote.readFileBounded(file, limit)
  if (bytes.length !== stat.size || bytes.length > limit || await remote.realpath(file) !== file)
    throw Error('文件已变化，请重新检查：' + path)
  return {bytes, mode:stat.mode & 0o777}
}

export async function readIndex(target: RemoteReportTarget) {
  const original = await readSnapshot(target, reportIndex)
  return original && parseIndex(original)
}

export function parseIndex(original: Snapshot) {
  const index = indexSchema.safeParse(JSON.parse(decode(original)))
  if (!index.success) throw Error('无法读取服务器项目的分析记录，请检查项目文件夹。')
  return {original, index:index.data}
}

export type Change = {path:string; before:Snapshot | undefined; bytes:Buffer}

export async function unchanged(target: RemoteReportTarget, path: string, before: Snapshot | undefined) {
  const now = await readSnapshot(target, path, assetLimit)
  if (before ? !now?.bytes.equals(before.bytes) || now.mode !== before.mode : !!now)
    throw Error('文件已变化，请重新检查：' + path)
}

// Stage beside the destination. Never delete a destination to emulate an overwrite.
async function replace(target: RemoteReportTarget, change: Change) {
  const {path, before, bytes} = change
  const remote = target.executor
  const file = absolute(target, path)
  const directory = posix.dirname(file)
  const temp = posix.join(directory, '.dawn-report-' + randomUUID())
  await checkDirectory(target, directory)
  await remote.writeFileExclusive(temp, bytes, before?.mode ?? 0o600)
  try {
    await unchanged(target, path, before)
    await checkDirectory(target, directory)
    checkTarget(target)
    if (before) await remote.replaceFileAtomic(temp, file)
    else await remote.rename(temp, file)
  } catch (error) {
    if (await remote.realpath(directory).catch(() => null) === directory) await remote.unlink(temp).catch(() => {})
    throw error
  }
}

export async function commitReports(target: RemoteReportTarget, changes: Change[]) {
  const edits = changes.filter(c => !c.before?.bytes.equals(c.bytes))
  if (edits.some(c => c.bytes.length > reportLimit)) throw Error('报告或分析记录超过 2 MiB，未写入。')
  const installed: Change[] = []
  try {
    for (const edit of edits) {
      await replace(target, edit)
      installed.push(edit)
    }
  } catch (error) {
    let partial = false
    for (const edit of installed.reverse()) {
      try {
        const before = {bytes:edit.bytes,mode:edit.before?.mode ?? 0o600}
        if (edit.before) await replace(target, {path:edit.path, before, bytes:edit.before.bytes})
        else {
          await unchanged(target, edit.path, before)
          await target.executor.unlink(absolute(target, edit.path))
        }
      } catch { partial = true }
    }
    if (partial) throw Error('远端写入中断，部分文件可能已更新，请复核后重试。' + String(error))
    throw error
  }
}

export async function installSnapshot(target: RemoteReportTarget, path: string, bytes: Buffer) {
  const directory = posix.dirname(absolute(target, path))
  const remote = target.executor
  await checkDirectory(target, posix.dirname(directory))
  const stat = await remote.lstat(directory).catch(error => { if (!missingFile(error)) throw error })
  if (!stat) await remote.mkdir(directory)
  else if (stat.kind !== 'directory') throw Error('报告图表目录不可用。')
  const before = await readSnapshot(target, path, assetLimit)
  if (!before) await replace(target, {path, before, bytes})
  else if (!before.bytes.equals(bytes)) throw Error('服务器上的图表快照已变化。')
}
