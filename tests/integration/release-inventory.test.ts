import { expect, it } from 'vitest'
import { parse } from 'yaml'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { publish } = createRequire(import.meta.url)('../../scripts/release/publish.mjs')

// 来自 v0.0.42 实际发布附件，独立于工作流的匹配规则。
// https://github.com/Jiawang1209/DAWN-Science/releases/tag/v0.0.42
// electron-builder 对 Linux x64 的 AppImage/deb 分别使用 x86_64/amd64。
const assets = [
  ['mac-arm64.dmg', 'macOS arm64 dmg'],
  ['mac-arm64.zip', 'macOS arm64 zip'],
  ['mac-x64.dmg', 'macOS x64 dmg'],
  ['mac-x64.zip', 'macOS x64 zip'],
  ['win-x64.exe', 'Windows installer x64'],
  ['win-x64-portable.exe', 'Windows portable x64'],
  ['linux-x86_64.AppImage', 'Linux x64 AppImage'],
  ['linux-amd64.deb', 'Linux x64 deb'],
  ['linux-arm64.AppImage', 'Linux arm64 AppImage'],
  ['linux-arm64.deb', 'Linux arm64 deb'],
] as const

async function inventory(files: readonly string[], version = '0.0.42') {
  const tag = 'v' + version
  const sha = 'a'.repeat(40)
  const release = { id: 1, tag_name: tag, body: '' }
  const remote = files.map(name => ({ name: `DAWN-Science-${version}-${name}`, state: 'uploaded', size: 100 }))
  const status = await publish({
    tag, sha, version, dir: 'not-a-real-artifact-directory',
    api: async (method: string, path: string, data?: { body: string }) => {
      if (method === 'GET' && path.startsWith('/git/ref/')) return { object: { type: 'commit', sha } }
      if (method === 'GET' && (path === '/releases/1' || path === '/releases/tags/' + tag)) return release
      if (method === 'GET' && path.startsWith('/releases/1/assets?')) return remote
      if (method === 'PATCH' && path === '/releases/1' && data) return Object.assign(release, data)
      throw new Error(`Unexpected ${method} ${path}`)
    },
  })
  return { complete: status.complete, note: release.body }
}

it('v0.0.42 的十个真实文件名全部存在时，不误报 Linux x64 缺包', async () => {
  const result = await inventory(assets.map(([file]) => file))
  expect(result.complete).toBe(true)
  expect(result.note).toContain('预期的10份安装包与便携归档均已收到。')
  expect(result.note).not.toContain('缺')
})

it.each(assets)('真实缺少 %s 时，只报告 %s，保留部分平台发布策略', async (missingFile, label) => {
  const result = await inventory(assets.filter(([file]) => file !== missingFile).map(([file]) => file))
  expect(result.complete).toBe(false)
  expect(result.note).toContain(`这次发布**缺**这些平台的包： ${label} ——`)
  expect(result.note).not.toContain('打包 job 失败')
  for (const [file, otherLabel] of assets) if (file !== missingFile) expect(result.note).not.toContain(otherLabel)
})

it('一个产物都没有时不宣称交付成功，不输出可发布的说明', async () => {
  expect(await inventory([])).toEqual({ complete: false, note: '' })
})

it('不把其他架构或错误命名的 Linux 文件算成 x64 安装包', async () => {
  const files = assets.filter(([file]) => !file.startsWith('linux-x86_64') && !file.startsWith('linux-amd64')).map(([file]) => file)
  const result = await inventory([...files, 'linux-x64.AppImage', 'linux-x64.deb'])
  expect(result.note).toContain('Linux x64 AppImage')
  expect(result.note).toContain('Linux x64 deb')
  expect(result.note).not.toContain('Linux arm64')
})

it('文件名中的版本取自当前标签，不固定为回归样例版本', async () => {
  const result = await inventory(assets.map(([file]) => file), '1.2.3')
  expect(result.note).toContain('预期的10份安装包与便携归档均已收到。')
})

function workflow(name: string) {
  return parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8'))
}

it('只在标签推送并通过凭据检查后发布，构建作业只有读取权限', () => {
  const parent = workflow('release')
  const build = workflow('release-build')
  const review = workflow('release-publish')
  expect(parent.permissions).toEqual({ contents: 'read' })
  expect(parent.jobs.package.needs).toBe('secrets')
  expect(parent.jobs.release.if).toContain("needs.secrets.result == 'success'")
  expect(parent.jobs.release.if).toContain("github.event_name == 'push'")
  expect(review.jobs.reconcile.if).toContain("startsWith(github.ref, 'refs/tags/v')")
  expect(build.permissions).toEqual({ contents: 'read' })
  expect(build.jobs.package.strategy['fail-fast']).toBe(false)
  expect(JSON.parse(build.on.workflow_call.inputs.platforms.default)).toEqual(['mac', 'win', 'linux-x64', 'linux-arm64'])
  expect(build.jobs.package.name).toBe('installer-r${{ inputs.round }}-${{ matrix.platform }}')
  const upload = build.jobs.package.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/upload-artifact@'))
  expect(upload.with.name).toContain('${{ github.run_attempt }}-r${{ inputs.round }}-${{ matrix.platform }}')
  expect(review.jobs.reconcile.outputs.next).toBe('${{ steps.plan.outputs.next }}')
  expect(review.on.workflow_call.outputs.next.value).toBe('${{ jobs.reconcile.outputs.next }}')
})

it('三轮均由独立的 Linux 核对作业控制，只补传时跳过构建，失败后仍可核对', () => {
  const { jobs } = workflow('release')
  expect(Object.keys(jobs).filter(id => id.startsWith('retry'))).toHaveLength(3)
  for (const round of [1, 2, 3]) {
    const previous = round === 1 ? 'release' : 'release' + (round - 1)
    const retry = jobs['retry' + round]
    const review = jobs['release' + round]
    expect(retry.needs).toBe(previous)
    expect(retry.with.platforms).toContain(`needs.${previous}.outputs.next`)
    expect(retry.with.round).toBe(round)
    expect(retry.if).toContain("outputs.next != '[]'")
    expect(review.needs).toEqual([previous, 'retry' + round])
    expect(review.if).toContain('!cancelled()')
    expect(review.if).toContain(`needs.${previous}.outputs.next != ''`)
    expect(review.if).not.toContain("'[]'")
    expect(review.with.round).toBe(round)
    expect(review.permissions).toEqual({ contents: 'write', actions: 'read', checks: 'read' })
  }
})
