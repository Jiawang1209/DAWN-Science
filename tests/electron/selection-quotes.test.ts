import { it, expect, vi } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createWorkbench } from '../../src/electron/wiring.js'
import { connectDesktopCli } from '../../src/cli/desktop-client.js'
import { memoryCredentials } from '../helpers/credentials.js'

it('passes selected terminal context through authenticated host, backend, native prompt and conversation transcript', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawn-quotes-wiring-')), configPath = join(dir, 'providers.yaml')
  writeFileSync(configPath, 'agents:\n  chat:\n    kind: native\n    provider: deepseek\n    model: deepseek-flash\n    capabilities: [chat]\n  shell:\n    kind: pty\n    command: /bin/bash\n    args: ["--noprofile", "--norc"]\n    capabilities: [exec]\n')
  const wb = createWorkbench({ configPath, dbPath: join(dir, 'db.sqlite'), credentials: memoryCredentials({ deepseek: 'offline' }), skillsDir: join(dir, 'skills'), memoriesDir: join(dir, 'memories'),
    desktopCli: { entry: '/unused', executable: process.execPath, descriptor: join(dir, 'desktop.json') } })
  const call = async (op: any, input: any) => {
    const response = await wb.server.handle(op, input)
    if (!response.ok) throw Error(response.error.message)
    return response.data as any
  }
  let cli: Awaited<ReturnType<typeof connectDesktopCli>> | undefined
  try {
    const task = await call('createTask', { agentId: 'chat', workspace: dir })
    const project = (await call('listProjects', {})).find((p: any) => p.workspace === dir)
    const terminal = await call('createTerminalSession', { agentId: 'shell', projectId: project.projectId, ownerSessionId: task.sessionId })
    const q = { id: randomUUID(), text: 'measured output\nvalue = 42', source: { kind: 'terminal', label: '终端', terminalId: terminal.sessionId } }
    const add = { terminalId: terminal.sessionId, sessionId: task.sessionId, action: 'add', quote: q }
    await expect(call('updateTerminalAgentQuotes', add)).rejects.toThrow()
    cli = await connectDesktopCli(JSON.parse(readFileSync(join(dir, 'desktop.json'), 'utf8')), dir, terminal.sessionId, undefined, task.sessionId)
    const before = await call('getTerminalControl', { terminalId: terminal.sessionId })
    await call('updateTerminalAgentQuotes', add)
    const pending = await call('getTerminalAgentQuotes', { terminalId: terminal.sessionId })
    expect(pending.pending).toEqual([q])
    expect(await call('getTerminalAgentQuotes', { terminalId: terminal.sessionId, afterRevision: pending.revision })).not.toHaveProperty('pending')
    await expect(call('updateTerminalAgentQuotes', { terminalId: terminal.sessionId, sessionId: 'stale', action: 'remove', quoteId: q.id })).rejects.toThrow()
    const state = (wb.nativeRuntime as any).sessions.get(task.sessionId)
    const prompt = vi.spyOn(state.session, 'prompt').mockResolvedValue(undefined)
    await cli.call('writeToSession', { sessionId: task.sessionId, as: 'user', data: '说明结果' })
    await cli.waitForIdle()
    const expected = '引用（来源：终端）：\n> measured output\n> value = 42\n\n说明结果'
    expect(prompt.mock.calls[0]?.[0]).toContain(expected)
    const transcript = await call('subscribeSession', { sessionId: task.sessionId })
    expect(transcript.items).toContainEqual(expect.objectContaining({ type: 'turn', who: 'user', text: expected }))
    expect((await call('getTerminalAgentQuotes', { terminalId: terminal.sessionId })).pending).toEqual([])
    const after = await call('getTerminalControl', { terminalId: terminal.sessionId })
    expect(after.pid).toBe(before.pid)
    expect(after.revision).toBe(before.revision)
    await expect(call('getTerminalAgentQuotes', { terminalId: randomUUID() })).rejects.toThrow()
    await cli.close(); cli = undefined
    await vi.waitFor(async () => expect((await call('getTerminalAgentMode', { terminalId: terminal.sessionId })).mode).toBe('normal'))
    expect((await call('getTerminalAgentQuotes', { terminalId: terminal.sessionId })).pending).toEqual([])
    await expect(call('updateTerminalAgentQuotes', add)).rejects.toThrow()
    await call('stopSession', { sessionId: terminal.sessionId })
    const ended = await call('getTerminalControl', { terminalId: terminal.sessionId })
    expect(ended.alive).toBe(false)
    await expect(call('updateTerminalAgentQuotes', add)).rejects.toThrow(/终端已经结束/)
  } finally { await cli?.close(); await wb.closeAsync(3000); rmSync(dir, { recursive: true, force: true }) }
})
