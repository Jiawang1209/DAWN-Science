import { mkdtempSync, mkdirSync, symlinkSync, rmSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect, vi } from 'vitest'

it('protects local home files through both the configured and resolved home directory', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dawn-home-alias-')))
  const home = join(root, 'profile')
  const alias = join(root, 'alias')
  try {
    mkdirSync(home)
    symlinkSync(home, alias, 'junction')
    vi.doMock('node:os', async () => ({...await vi.importActual<typeof import('node:os')>('node:os'), homedir: () => alias}))
    const { 看风险, 受保护路径理由 } = await import('../../src/policy/permissions.js')
    for (const base of [alias,home]) {
      for (const path of ['.zshrc','.ssh/config','Desktop']) {
        const file = join(base,path)
        expect(受保护路径理由(file)).toBeTruthy()
        expect(看风险('write',{path:file},{workspace:join(root,'work')})?.类别).toBe('硬拒')
      }
      expect(看风险('write',{path:join(base,'work','output.csv')},{workspace:join(root,'work')})?.类别).toBe('工作区之外')
    }
  } finally {
    vi.doUnmock('node:os')
    rmSync(root,{recursive:true,force:true})
  }
})
