import { chmodSync, constants, copyFileSync, linkSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { assertFileVersions, captureFileVersions } from '../artifacts/task-versions.js'
import { sameFileVersions, type FileVersion } from '../protocol/file-versions.js'
import { WorkspaceRelativePathSchema } from '../protocol/analysis-route.js'
import { outputReservationKey } from '../bot/output-locks.js'

/** Resolve every component without following links, including broken symlinks.
 * Host control files and shared inodes must never be publication targets. */
function checkedPath(root: string, relative: string, output = false) {
  const parts = WorkspaceRelativePathSchema.parse(relative).split('/')
  let path = root
  for (const [index, part] of parts.entries()) {
    if (['.git', '.dawn', '.pi'].includes(outputReservationKey(part)))
      throw Error('不允许将项目内部配置作为 Worker 文件')
    path = join(path, part)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) continue
    const leaf = index === parts.length - 1
    if (stat.isSymbolicLink() || (leaf ? !stat.isFile() || (output && stat.nlink !== 1) : !stat.isDirectory()))
      throw Error(`Worker 文件必须是安全的普通文件，不能通过链接交付：${relative}`)
  }
  return path
}

function copy(source: string, destination: string, mode: number) {
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
  copyFileSync(source, destination, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
  chmodSync(destination, mode)
}

interface PendingFile {
  dir: string
  path: string
  destination: string
  previous: boolean
  installed?: {dev: number; ino: number; size: number; mtimeMs: number}
}

/** One private filesystem tree per execution attempt. Only the host can import
 * inputs or publish outputs. The scheduler holds read/write reservations until
 * the final versions have been checked in the original workspace. */
export async function prepareWorkerWorkspace(
  workspace: string, inputs: readonly FileVersion[], outputs: readonly string[],
  revision: readonly FileVersion[] | undefined, signal: AbortSignal,
) {
  signal.throwIfAborted()
  const project = realpathSync(workspace)
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dawn-worker-')))
  const dispose = () => rmSync(root, { recursive: true, force: true })
  const present = () => outputs.filter(path => lstatSync(checkedPath(project, path, true), { throwIfNoEntry: false }))
  try {
    const occupied = inputs.map(file => outputReservationKey(file.path))
    for (const path of outputs) {
      const key = outputReservationKey(path)
      if (occupied.some(x => x === key || x.startsWith(key + '/') || key.startsWith(x + '/')))
        throw Error('Worker 输入和各项产物必须使用独立的文件路径')
      occupied.push(key)
      mkdirSync(dirname(checkedPath(root, path, true)), { recursive: true, mode: 0o700 })
    }
    const previous = await captureFileVersions(project, present(), signal)
    if (revision && (!sameFileVersions(revision, previous) || revision.length !== outputs.length))
      throw Error('被退回的版本已变化，未开始返工')
    for (const file of inputs)
      copy(checkedPath(project, file.path), checkedPath(root, file.path), 0o400)
    // A fresh task cannot pass off a pre-existing result as a new calculation.
    for (const file of revision ?? [])
      copy(checkedPath(project, file.path, true), checkedPath(root, file.path, true), 0o600)
    await assertFileVersions(root, [...inputs, ...(revision ?? [])], signal)

    const publish = async (accepted: readonly FileVersion[], stillCurrent: () => boolean) => {
      if (accepted.length !== outputs.length || outputs.some(path => !accepted.some(file => file.path === path)))
        throw Error('Worker 待交付版本与声明产物不一致')
      signal.throwIfAborted()
      if (!stillCurrent()) throw Error('任务已失效，放弃交付')
      const staged: PendingFile[] = []
      const retained = new Set<string>()
      try {
        for (const file of accepted) {
          const destination = checkedPath(project, file.path, true)
          const source = checkedPath(root, file.path, true)
          mkdirSync(dirname(destination), { recursive: true })
          const dir = mkdtempSync(join(dirname(destination), '.dawn-publish-'))
          staged.push({ dir, path: file.path, destination, previous: false })
          copy(source, join(dir, 'next'), 0o600)
          await assertFileVersions(dir, [{ ...file, path: 'next' }], signal)
        }
        // Do not overwrite edits made by a user while the model was running.
        await assertFileVersions(project, inputs, signal)
        if (!sameFileVersions(previous, await captureFileVersions(project, present(), signal)))
          throw Error('原工作区已有产物发生变化，未覆盖用户文件')
        signal.throwIfAborted()
        if (!stillCurrent()) throw Error('任务已取消或转派，未写回产物')
        // No awaits between installs. Keep the old files until the whole set
        // is verified. Link is no-clobber if a new target appeared meanwhile.
        for (const entry of staged) {
          checkedPath(project, entry.path, true)
          if (previous.some(f => f.path === entry.path)) {
            renameSync(entry.destination, join(entry.dir, 'previous'))
            entry.previous = true
          }
          linkSync(join(entry.dir, 'next'), entry.destination)
          entry.installed = lstatSync(entry.destination)
          unlinkSync(join(entry.dir, 'next'))
        }
        await assertFileVersions(project, [...inputs, ...accepted], signal)
        signal.throwIfAborted()
        if (!stillCurrent()) throw Error('任务已停止，撤销本轮交付')
      } catch (error) {
        for (const entry of staged.reverse()) {
          try {
            if (!entry.installed && !entry.previous) continue
            checkedPath(project, entry.path, true)
            if (entry.installed) {
              const now = lstatSync(entry.destination)
              const before = entry.installed
              if (now.dev !== before.dev || now.ino !== before.ino || now.size !== before.size || now.mtimeMs !== before.mtimeMs)
                throw Error('产物在发布时被外部修改')
              unlinkSync(entry.destination)
            }
            if (entry.previous) {
              linkSync(join(entry.dir, 'previous'), entry.destination)
              unlinkSync(join(entry.dir, 'previous'))
            }
          } catch {
            retained.add(entry.dir)
          }
        }
        if (retained.size) throw Error(`交付发生冲突，保留恢复目录：${[...retained].join('、')}`)
        throw error
      } finally {
        for (const {dir} of staged) if (!retained.has(dir)) rmSync(dir, { recursive: true, force: true })
      }
    }
    return { root, publish, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
