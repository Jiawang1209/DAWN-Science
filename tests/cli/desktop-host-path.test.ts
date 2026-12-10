import { expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DesktopCliHost } from '../../src/cli/desktop-host.js'
import { connectDesktopCli } from '../../src/cli/desktop-client.js'
import type { DesktopDescriptor } from '../../src/cli/desktop-wire.js'

it.skipIf(process.platform === 'win32').each(['ascii', 'unicode', 'short'] as const)(
  'keeps authenticated desktop sockets usable and private under a %s TMPDIR', async kind => {
    const root = mkdtempSync('/tmp/dawn-cli-path-test-')
    const temp = kind === 'short' ? root : join(root, kind === 'unicode' ? '长'.repeat(30) : 'deep-'.repeat(40))
    const hosts: DesktopCliHost[] = []
    const clients: Awaited<ReturnType<typeof connectDesktopCli>>[] = []
    const sockets: string[] = []
    const idleCalls = [0, 0]
    try {
      mkdirSync(temp, { recursive: true })
      vi.stubEnv('TMPDIR', temp)
      if (kind !== 'short') expect(Buffer.byteLength(join(temp, 'dawn-cli-XXXXXX', 's'))).toBeGreaterThan(103)
      if (kind === 'unicode') expect(join(temp, 'dawn-cli-XXXXXX', 's').length).toBeLessThan(103)
      for (let i = 0; i < 2; i++) {
        const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath,
          descriptor: join(root, `discovery-${i}.json`), launch: async () => {},
          open: async () => ({ sessionId: `owner-${i}`, model: 'test/model', directory: root,
            call: async () => ({}), attach: () => () => {}, close: async () => {},
            waitForIdle: async () => { idleCalls[i]!++ } }) })
        hosts.push(host)
        const env = await host.environment(`terminal-${i}`)
        const descriptor = JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')) as DesktopDescriptor
        sockets.push(descriptor.socket)
        expect(Buffer.byteLength(descriptor.socket)).toBeLessThanOrEqual(103)
        expect(statSync(dirname(descriptor.socket)).mode & 0o777).toBe(0o700)
        expect(statSync(descriptor.socket).mode & 0o777).toBe(0o600)
        if (kind === 'short') expect(dirname(dirname(descriptor.socket))).toBe(temp)
        const client = await connectDesktopCli(descriptor, root, `terminal-${i}`)
        clients.push(client)
        expect(client.sessionId).toBe(`owner-${i}`)
        await client.waitForIdle()
      }
      expect(new Set(sockets).size).toBe(2)
      expect(idleCalls).toEqual([1, 1])
    } finally {
      try {
        for (const client of clients) await client.close().catch(() => {})
      } finally {
        const disposals = await Promise.allSettled(hosts.map(host => host.dispose()))
        vi.unstubAllEnvs()
        const leftovers = sockets.map(dirname).filter(path => existsSync(path))
        rmSync(root, { recursive: true, force: true })
        // Retain the failure assertion while cleaning only directories created by these hosts.
        for (const path of leftovers) rmSync(path, { recursive: true, force: true })
        expect(disposals.every(result => result.status === 'fulfilled')).toBe(true)
        expect(leftovers).toEqual([])
      }
    }
  },
)
