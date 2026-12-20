import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import type { RemoteExecutor } from '../remote/ssh.js'
import { missingFile } from '../remote/transfer-io.js'
import { indexSchema, reportIndex, summaryPath } from './analysis-reports.js'
import { checkLayoutPreview } from './layout-preview.js'
import { 科研目录, 图目录, 旧图目录, 项目约定, 项目说明模板, pi会读的指令文件, 我们写的指令文件 } from '../policy/science-layout.js'

async function inspect(remote: RemoteExecutor, path: string) {
  try { return await remote.lstat(path) }
  catch (error) { if (!missingFile(error)) throw error }
}

// Always derive the target from the host's session record, never the browsing location.
export async function previewRemoteLayout(remote: RemoteExecutor, cwd: string) {
  const root = posix.normalize(await remote.realpath(cwd))
  if (root !== cwd || !posix.isAbsolute(root) || root === '/' || (await remote.lstat(root)).kind !== 'directory')
    throw new Error('请先选择服务器上的项目工作目录')
  const names = new Set([...科研目录.map(p => posix.dirname(p)), 旧图目录, 'README.md', ...pi会读的指令文件])
  const entries = new Map(await Promise.all([...names].map(async name =>
    [name, await inspect(remote, posix.join(root, name))] as const)))
  const conflicts = new Set<string>()
  const missing: string[] = [], existing: string[] = []
  const legacy = entries.get(旧图目录)
  if (legacy && legacy.kind !== 'directory') conflicts.add(旧图目录)
  const plots = legacy?.kind === 'directory' ? 旧图目录 : 图目录
  // Never follow a symlink or descend through a non-directory parent.
  const dirs = 科研目录.map(p => p === 图目录 ? plots : p)
  const stats = await Promise.all(dirs.map(async path => {
    if (path === 旧图目录) return legacy
    const parent = entries.get(posix.dirname(path))
    if (parent?.kind === 'directory') return inspect(remote, posix.join(root, path))
    if (parent) conflicts.add(posix.dirname(path))
    return undefined
  }))
  dirs.forEach((path, i) => {
    if (conflicts.has(posix.dirname(path))) return
    if (stats[i] && stats[i]?.kind !== 'directory') conflicts.add(path)
    else (stats[i] ? existing : missing).push(path)
  })
  const original = pi会读的指令文件.find(name => entries.get(name))
  const guide = original ?? 我们写的指令文件
  for (const name of ['README.md', guide]) {
    const stat = entries.get(name)
    if (stat && stat.kind !== 'file') conflicts.add(name)
    else (stat ? existing : missing).push(name)
  }
  const [index, summary] = existing.includes(posix.dirname(reportIndex))
    ? await Promise.all([reportIndex, summaryPath].map(path => inspect(remote, posix.join(root, path)))) : []
  if (index) {
    try {
      const limit = 2 * 1024 * 1024
      if (index.kind !== 'file' || index.size > limit ||
          !indexSchema.safeParse(JSON.parse((await remote.readFileBounded(posix.join(root, reportIndex), limit)).toString('utf8'))).success)
        conflicts.add(reportIndex)
    } catch { conflicts.add(reportIndex) }
  }
  if (summary && (summary.kind !== 'file' || !index)) conflicts.add(summaryPath)
  const enableReports = !index
  const snippet = 项目约定(plots)
  const readme = 项目说明模板(plots)
  const stat = entries.get(guide)
  const matches = stat?.kind === 'file' && stat.size < 65536 &&
    (await remote.readFileBounded(posix.join(root, guide), 65536)).toString('utf8').replace(/\r\n/g, '\n').includes(snippet.trim())
  const instructions = !original ? 'new' as const : matches ? 'ready' as const : 'custom' as const
  const revision = JSON.stringify([root, missing, existing, [...conflicts], instructions, plots, enableReports])
  return { root, enableReports, missing, existing, conflicts: [...conflicts], instructions, guide, snippet, readme, revision }
}

export async function applyRemoteLayout(remote: RemoteExecutor, cwd: string, expected: string) {
  const plan = await previewRemoteLayout(remote, cwd)
  checkLayoutPreview(plan, expected)
  const { root, guide, snippet, missing } = plan
  const created = missing.filter(p => p !== 'README.md' && p !== guide)
  const check = async (path: string) => {
    if (await remote.realpath(path) !== path) throw new Error('目录已变化，请重新预览。')
  }
  try {
    for (const path of created) {
      let parent = root
      for (const part of path.split('/')) {
        await check(parent)
        const target = posix.join(parent, part)
        const stat = await inspect(remote, target)
        if (!stat) await remote.mkdir(target)
        else if (stat.kind !== 'directory') throw new Error('路径已变化 ' + target)
        parent = target
      }
    }
    const files = new Map([['README.md', plan.readme], [guide, snippet]])
    if (plan.enableReports) files.set(reportIndex, JSON.stringify({version:1, steps:[]}) + '\n')
    for (const [name, content] of files) {
      if (name !== reportIndex && !missing.includes(name)) continue
      const parent = posix.dirname(posix.join(root, name))
      await check(parent)
      // Only the temporary name is ours to clean up. Standard SFTP rename refuses to replace a concurrent writer.
      const target = posix.join(root, name)
      const staged = posix.join(parent, '.dawn-layout-' + randomUUID() + '.tmp')
      await remote.writeFileExclusive(staged, Buffer.from(content))
      try {
        await check(parent)
        if (await inspect(remote, target)) throw new Error('路径已存在 ' + target)
        await remote.rename(staged, target)
      } catch (error) {
        try { await remote.unlink(staged) } catch (cleanup) {
          if (!missingFile(cleanup)) throw new Error(String(error) + '。临时文件清理失败 ' + staged + ' ' + String(cleanup))
        }
        throw error
      }
    }
  } catch (error) {
    // SFTP does not supply a stable inode for rollback. Never remove another writer's work.
    throw new Error('远端补齐未完成，已创建的内容会保留。请重新检查。' + (error instanceof Error ? error.message : String(error)))
  }
  return plan.instructions === 'new'
    ? { created, instructions: 'written' as const, file: guide }
    : { created, instructions: 'skipped' as const, existingFile: guide, snippet,
      reason: plan.instructions === 'ready' ? '项目约定已就绪。' : '已保留现有的 ' + guide }
}
