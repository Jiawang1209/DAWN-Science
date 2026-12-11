import { it, expect, vi } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorkbench } from '../../src/electron/wiring.js'
import { memoryCredentials } from '../helpers/credentials.js'

it.each(['conversation', 'md', 'ipynb'] as const)('preserves existing %s exports during simultaneous exports in the same second', async format => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-export-collision-'))
  const configPath = join(root, 'providers.yaml')
  writeFileSync(configPath, 'agents:\n  chat:\n    kind: native\n    provider: deepseek\n    model: deepseek-flash\n    capabilities: [chat]\n')
  const wb = createWorkbench({ configPath, dbPath: join(root, 'db.sqlite'), credentials: memoryCredentials({ deepseek: 'offline' }),
    skillsDir: join(root, 'skills'), memoriesDir: join(root, 'memories') })
  const call = async (op: any, input: any): Promise<any> => {
    const result = await wb.server.handle(op, input)
    if (!result.ok) throw Error(result.error.message)
    return result.data
  }
  try {
    const { sessionId } = await call('createTask', { agentId: 'chat', workspace: root })
    vi.spyOn(wb.events, 'peekItems').mockReturnValue([{ type: 'kernelOutput', id: 'out', kernelInstanceId: 'k', kernelRevision: 0,
      language: 'python', output: { kind: 'stream', stream: 'stdout', text: 'exported output' } }])
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-11T00:00:00Z'))
    const request = () => format === 'conversation' ? call('exportSession', { sessionId, dir: root }) : call('exportNotebook', { sessionId, dir: root, format })
    const first = await request()
    writeFileSync(first.path, 'user-edited export: preserve me')
    const next = await Promise.all(Array.from({ length: 6 }, request))
    expect(readFileSync(first.path, 'utf8')).toBe('user-edited export: preserve me')
    expect(new Set([first, ...next].map(file => file.path)).size).toBe(7)
    for (const file of next) expect(readFileSync(file.path, 'utf8').length).toBeGreaterThan(0)
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); await wb.closeAsync(3000); rmSync(root, { recursive: true, force: true }) }
})
