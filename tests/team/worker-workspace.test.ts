import { afterEach, beforeEach, expect, it } from 'vitest'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureFileVersions } from '../../src/artifacts/task-versions.js'
import { isolatedWorkerReservation, localTaskOutputReservation } from '../../src/bot/output-locks.js'
import { prepareWorkerWorkspace, workerExecutionBrief } from '../../src/team/worker-workspace.js'

let project: string
let signal: AbortSignal
const outputs = ['results/estimate.csv', 'results/analysis.py']
const read = (base: string, file: string) => readFileSync(join(base, file), 'utf8')
const put = (base: string, value: string) => outputs.forEach(file => writeFileSync(join(base, file), value))
const copies: Awaited<ReturnType<typeof prepareWorkerWorkspace>>[] = []
const spawn = async (revision = false) => {
  const inputs = await captureFileVersions(project, ['x.csv'])
  const prior = revision ? await captureFileVersions(project, outputs) : undefined
  const copy = await prepareWorkerWorkspace(project, inputs, outputs, prior, signal)
  copies.push(copy)
  return copy
}

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'dawn-worker-test-'))
  signal = new AbortController().signal
  mkdirSync(join(project, 'results'))
  writeFileSync(join(project, 'x.csv'), '0,1')
  writeFileSync(join(project, 'unrelated.csv'), 'private')
})
afterEach(() => {
  for (const c of copies.splice(0)) c.dispose()
  rmSync(project, { recursive: true, force: true })
})

it('reports verified staging facts for each attempt without exposing private paths or inferring execution', async () => {
  put(project, 'rejected')
  const first = await spawn()
  expect(first.prepared).toEqual({ inputCount: 1, inputBytes: 3, revisionCount: 0 })
  const brief = workerExecutionBrief(first.prepared)
  expect(brief).toContain('首次运行')
  expect(brief).toContain('无需另起 pwd')
  expect(brief).toContain('用户明确要求、契约要求或遇到实际错误')
  expect(brief).not.toContain(first.root)
  expect(brief).not.toContain(project)
  expect(brief).not.toContain('0,1')
  const revision = await spawn(true)
  const next = workerExecutionBrief(revision.prepared)
  expect(next).toContain('2 个可写产物副本')
  expect(next).not.toContain('首次运行')
  expect(next).not.toContain('rejected')
})

it('preserves a stand-alone invocation for controlled Python evidence', async () => {
  const { prepared } = await spawn()
  const brief = workerExecutionBrief(prepared, {
    version: 1, kind: 'tabular-ecology', scriptPath: 'analysis.py', resultPath: 'result.json',
    reportPath: 'report.md', environment: { language: 'python', state: 'unknown' },
  })
  expect(brief).toContain('单独调用 python3 -I')
  expect(brief).not.toContain('&&')
  expect(workerExecutionBrief(prepared)).toContain('&&')
})

it('copies only frozen inputs, publishes declared bytes only and seeds revisions from the rejected version', async () => {
  put(project, 'old')
  const a = await spawn()
  expect(existsSync(join(a.root, 'unrelated.csv'))).toBe(false)
  expect(existsSync(join(a.root, outputs[0]!))).toBe(false)
  expect(statSync(join(a.root,'x.csv')).ino).not.toBe(statSync(join(project,'x.csv')).ino)
  put(a.root,'first')
  writeFileSync(join(a.root,'scratch.tmp'),'discard')
  const versions = await captureFileVersions(a.root,outputs)
  await a.publish(versions,()=>true)
  expect(existsSync(join(project,'scratch.tmp'))).toBe(false)
  const b = await spawn(true)
  expect(a.root).not.toBe(b.root)
  expect(read(b.root,outputs[0]!)).toBe('first')
  put(b.root,'corrected')
  await b.publish(await captureFileVersions(b.root,outputs),()=>true)
  for (const file of outputs) expect(read(project,file)).toBe('corrected')
  a.dispose()
  expect(existsSync(a.root)).toBe(false)
})

it.each(['working copy','project input','existing result','cancel','after install'])('does not overwrite prior files on conflict with %s', async reason => {
  put(project,'initial')
  const a = await spawn(true)
  put(a.root,'out')
  const versions = await captureFileVersions(a.root,outputs)
  if (reason === 'project input') writeFileSync(join(project,'x.csv'),'changed')
  if (reason === 'working copy') writeFileSync(join(a.root,outputs[1]!),'changed')
  if (reason === 'existing result') writeFileSync(join(project,outputs[1]!),'user edit')
  let checks = 0
  await expect(a.publish(versions,()=>reason !== 'cancel' && (reason !== 'after install' || ++checks < 3))).rejects.toThrow()
  expect(read(project,outputs[0]!)).toBe('initial')
  expect(read(project,outputs[1]!)).toBe(reason==='existing result'?'user edit':'initial')
})

it('restores a user save made between the version check and the first install', async () => {
  put(project, 'initial')
  const worker = await spawn(true)
  put(worker.root, 'replacement')
  const versions = await captureFileVersions(worker.root, outputs)
  let checks = 0
  await expect(worker.publish(versions, () => {
    if (++checks === 2) writeFileSync(join(project, outputs[0]!), 'my edit')
    return true
  })).rejects.toThrow()
  expect(read(project, outputs[0]!)).toBe('my edit')
  expect(read(project, outputs[1]!)).toBe('initial')
})

it('refuses aliases, escape through output directories, hard links and internal files', async () => {
  const a = await spawn()
  linkSync(join(a.root,'x.csv'),join(a.root,outputs[0]!))
  writeFileSync(join(a.root,outputs[1]!),'x')
  const versions = await captureFileVersions(a.root,outputs)
  await expect(a.publish(versions,()=>true)).rejects.toThrow(/链接/)
  symlinkSync(join(project,'results'),join(project,'shortcut'),'dir')
  for (const path of ['shortcut/file', '../x', '.dawn/state', '.git/config','X.csv']) {
    await expect(prepareWorkerWorkspace(project, await captureFileVersions(project,['x.csv']),[path],undefined,signal)).rejects.toThrow()
  }
})

it('shares input reservations but excludes same-output, input-writer and full workspace writers', async () => {
  const a = await isolatedWorkerReservation(project,['x.csv'],['left.py'],signal)
  const b = await isolatedWorkerReservation(project,['x.csv'],['right.R'],signal)
  try {
    for (const path of ['LEFT.py','x.csv','right.R',undefined]) {
      const controller = new AbortController()
      const pending = localTaskOutputReservation(project,path?[path]:undefined,controller.signal)
      controller.abort()
      await expect(pending).rejects.toThrow(/停止/)
    }
  } finally { a(); b() }
  const release = await localTaskOutputReservation(project,undefined,signal)
  release()
})
