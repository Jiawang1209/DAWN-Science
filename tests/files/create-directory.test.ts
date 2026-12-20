import { expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalDirectory } from '../../src/files/create-directory.js'
it('只在本地工作区的指定目录下创建单层文件夹，不覆盖、不越界', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dawn-folder-')))
  try {
    const root = join(dir, 'project')
    mkdirSync(root)
    const wire = root.replaceAll('\\', '/')
    createLocalDirectory(root, wire, '分析 01')
    expect(existsSync(join(root, '分析 01'))).toBe(true)
    for (const name of ['分析 01', '../other', '..', 'a/b', 'x\\y', '']) {
      expect(() => createLocalDirectory(root, wire, name)).toThrow()
    }
    symlinkSync(dir, join(root, 'link'), 'junction')
    expect(() => createLocalDirectory(root, wire + '/link', 'outside')).toThrow()
    expect(() => createLocalDirectory(root, dir, 'outside')).toThrow()
    expect(existsSync(join(dir, 'outside'))).toBe(false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
