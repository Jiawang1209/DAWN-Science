import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RemoteExecutor } from '../../src/remote/ssh.js'
import { 假口令, 造一台假服务器, 重置假机器 } from '../../src/remote/fake-ssh.js'
import { previewRemoteLayout, applyRemoteLayout } from '../../src/project/remote-layout.js'
import { createRemoteDirectory } from '../../src/files/create-directory.js'

const home = '/home/dawn'
let remote: RemoteExecutor
beforeEach(async () => {
  重置假机器()
  remote = new RemoteExecutor({ config: { host: 'h', username: 'u', password: 假口令 }, createClient: 造一台假服务器 })
  await remote.connect()
})
afterEach(() => remote.close())

it('只补指定的项目目录，预览不写入，保留原说明和已有约定，重复运行无新增', async () => {
  await remote.writeFile(home + '/README.md', 'keep')
  await remote.writeFile(home + '/CLAUDE.md', 'custom')
  await remote.mkdir(home + '/figures')
  const plan = await previewRemoteLayout(remote, home)
  expect(plan.existing).toEqual(expect.arrayContaining(['figures', 'README.md', 'CLAUDE.md']))
  expect(plan.missing).toContain('analysis/scripts')
  expect(plan.missing).not.toContain('results/figures')
  await expect(remote.lstat(home + '/analysis')).rejects.toThrow()
  await applyRemoteLayout(remote, home, plan.revision)
  expect((await remote.lstat(home + '/analysis/scripts')).kind).toBe('directory')
  expect((await remote.readFile(home + '/README.md')).toString()).toBe('keep')
  expect((await remote.readFile(home + '/CLAUDE.md')).toString()).toBe('custom')
  expect((await previewRemoteLayout(remote, home)).missing).toEqual([])
})
it('预览后出现新文件、父路径冲突或符号链接时拒绝创建，禁止在服务器根目录初始化', async () => {
  const plan = await previewRemoteLayout(remote, home)
  await remote.writeFile(home + '/README.md', 'new')
  await expect(applyRemoteLayout(remote, home, plan.revision)).rejects.toThrow(/重新预览/)
  await remote.writeFile(home + '/analysis', 'keep')
  const conflict = await previewRemoteLayout(remote, home)
  expect(conflict.conflicts).toContain('analysis')
  await expect(applyRemoteLayout(remote, home, conflict.revision)).rejects.toThrow(/冲突/)
  await expect(previewRemoteLayout(remote, '/')).rejects.toThrow()
  vi.spyOn(remote, 'realpath').mockResolvedValueOnce(home + '/数据')
  await expect(previewRemoteLayout(remote, home)).rejects.toThrow()
  const original = remote.lstat.bind(remote)
  vi.spyOn(remote, 'lstat').mockImplementation(p => p === home + '/results'
    ? Promise.resolve({ kind: 'other', size: 0, mtime: 0, mode: 0 }) : original(p))
  expect((await previewRemoteLayout(remote, home)).conflicts).toContain('results')
  await expect(remote.lstat(home + '/data')).rejects.toThrow()
})
it('创建远端单个文件夹，拒绝重名或路径穿越，在新目录初始化缺失文档', async () => {
  const root = home + '/图表'
  await createRemoteDirectory(remote, home, '图表')
  await expect(createRemoteDirectory(remote, home, '图表')).rejects.toThrow()
  await expect(createRemoteDirectory(remote, home, '../escape')).rejects.toThrow()
  const plan = await previewRemoteLayout(remote, root)
  await applyRemoteLayout(remote, root, plan.revision)
  expect((await remote.readFile(root + '/AGENTS.md')).toString()).toContain('产物落位')
  expect((await remote.readFile(root + '/README.md')).toString()).toContain('数据分析项目')
  expect((await previewRemoteLayout(remote, root)).missing).toEqual([])
})

it('发布说明前如有其他人创建同名文件，保留其内容并清理本次临时文件', async () => {
  const plan = await previewRemoteLayout(remote, home)
  const final = home + '/README.md'
  const write = remote.writeFileExclusive.bind(remote)
  const staged: string[] = []
  vi.spyOn(remote, 'writeFileExclusive').mockImplementationOnce(async (path, bytes) => {
    staged.push(path)
    await write(path, bytes)
    await remote.writeFile(final, 'concurrent author')
  })
  await expect(applyRemoteLayout(remote, home, plan.revision)).rejects.toThrow(/重新检查/)
  expect((await remote.readFile(final)).toString()).toBe('concurrent author')
  expect(staged[0]).not.toBe(final)
  await expect(remote.lstat(staged[0]!)).rejects.toThrow()
  await expect(remote.lstat(home + '/AGENTS.md')).rejects.toThrow()
})
