import { mkdtempSync, mkdirSync, symlinkSync, rmSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect, vi } from 'vitest'

it.each([false, true])('protects configured and resolved home paths (extra separators %s)', async extra => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dawn-home-alias-')))
  const home = join(root, 'profile')
  const alias = join(root, 'alias')
  try {
    mkdirSync(home)
    symlinkSync(home, alias, 'junction')
    const configured = extra ? root + '//alias/' : alias
    vi.doMock('node:os', async () => ({...await vi.importActual<typeof import('node:os')>('node:os'), homedir: () => configured}))
    const { 看风险, 受保护路径理由 } = await import('../../src/policy/permissions.js')
    for (const base of [alias,home]) {
      expect(受保护路径理由(base)).toBeTruthy()
      expect(看风险('bash',{command:'rm -rf ~'},{workspace:join(root,'work')})?.类别).toBe('硬拒')
      for (const path of ['.zshrc','.ssh/config','Desktop']) {
        const file = join(base,path)
        expect(受保护路径理由(file)).toBeTruthy()
        expect(看风险('write',{path:file},{workspace:join(root,'work')})?.类别).toBe('硬拒')
      }
      expect(看风险('write',{path:join(base,'work','output.csv')},{workspace:join(root,'work')})?.类别).toBe('工作区之外')
    }
  } finally {
    vi.doUnmock('node:os')
    vi.resetModules()
    rmSync(root,{recursive:true,force:true})
  }
})
