import { expect, it, vi } from 'vitest'
import { DesktopCliHost } from '../../src/cli/desktop-host.js'
import { connectDesktopCli } from '../../src/cli/desktop-client.js'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { AgentEvent } from '../../src/runtime/types.js'
it.each([true, false])('keeps remote filesystem image paths separate from local shared image paths (remote=%s)', async remote => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-remote-image-wire-'))
  const path = join(root, 'private-local.png')
  writeFileSync(path, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGO4o6YGRAwQCgAjRgSh7v9IEwAAAABJRU5ErkJggg==', 'base64'))
  let publish!: (event: AgentEvent) => void
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', shared: true, remote, model: 'desktop/model', directory: root,
      history: async () => [{ kind: 'text' as const, who: 'agent' as const, text: `![历史图](${path})` }],
      call: async () => ({}), attach: sink => { publish = sink; return () => {} }, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t')
    const client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    const events: unknown[] = []
    client.attach(event => events.push(event))
    publish({ kind: 'tool_files', sessionId: 'owned', toolCallId: 'files', filesCreated: [path], filesWritten: [], filesRead: [], mayIncludeUserEdits: false })
    await vi.waitFor(() => expect(events).toHaveLength(2))
    if (remote) {
      expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: expect.stringMatching(/远端.*图片/) }))
      expect(events).not.toContainEqual(expect.objectContaining({ kind: 'desktop_image' }))
    } else expect(events).toContainEqual(expect.objectContaining({ kind: 'desktop_image', name: 'private-local.png' }))
    const history = await client.history()
    if (remote) {
      expect(history.pictures).toEqual([])
      expect(history.warnings).toEqual([expect.stringMatching(/远端.*图片/)])
    } else expect(history.warnings).toEqual([])
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it.each([
  { shared: true, resumed: true, request: undefined, expectedResumed: true },
  { shared: true, resumed: false, request: 'owned', expectedResumed: false },
  { shared: false, resumed: undefined, request: 'owned', expectedResumed: true },
  { shared: undefined, resumed: undefined, request: undefined, expectedResumed: false },
])('forwards authoritative shared/resumed scope metadata (%j)', async ({ shared, resumed, request, expectedResumed }) => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-shared-cli-wire-'))
  const close = vi.fn(async () => {}), call = vi.fn(async () => ({}))
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: '/remote/分析',
      ...(shared === undefined ? {} : { shared }), ...(resumed === undefined ? {} : { resumed }),
      call, attach: () => () => {}, waitForIdle: async () => {}, close }) })
  try {
    const env = await host.environment('t')
    const client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't', undefined, request)
    expect(client.resumed).toBe(expectedResumed)
    expect(client.directory).toBe('/remote/分析')
    if (shared) expect(client).toHaveProperty('shared', true)
    else expect(client).not.toHaveProperty('shared')
    await client.close()
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce())
    expect(call).not.toHaveBeenCalled()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('executing an approved plan keeps unrelated pending image attachments in the composer', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-plan-images-'))
  const data = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGO4o6YGRAwQCgAjRgSh7v9IEwAAAABJRU5ErkJggg=='
  const plan = { type: 'plan', id: 'plan:p1', planId: 'p1', version: 1, title: '方案', markdown: '## 图\n绘图', status: 'approved', savedPath: 'analysis/plans/a.md' }
  const call = vi.fn(async (op: string) => op === 'getSessionPlan' ? { planning: false, plan } : {})
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, call, attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    await host.updateAttachments({ terminalId: 't', sessionId: 'owned', action: 'add', images: [{ name: 'draft.png', mimeType: 'image/png', data }] })
    await client.executePlan('p1')
    expect(host.attachments('t').pending).toHaveLength(1)
    expect(call.mock.calls.at(-1)?.[0]).toBe('writeToSession')
    expect((call.mock.calls.at(-1) as unknown as [string, any])[1].images).toBeUndefined()
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('scopes planning reads, toggles and versioned answers to the authenticated session only', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-plan-wire-'))
  const call = vi.fn(async (operation: string) => operation === 'getSessionPlan' ? { planning: true } : { savedPath: 'analysis/plans/a.md' })
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, call, attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    expect(await client.call('$plan')).toEqual({ planning: true })
    expect(call).toHaveBeenLastCalledWith('getSessionPlan', { sessionId: 'owned' })
    await client.call('$plan', { action: 'set', enabled: true })
    expect(call).toHaveBeenCalledWith('setSessionConfigOption', { sessionId: 'owned', configId: 'dawn.plan', value: '1' })
    expect(await client.call('$plan', { action: 'answer', planId: 'p1', decision: 'approve' })).toEqual({ savedPath: 'analysis/plans/a.md' })
    expect(call).toHaveBeenCalledWith('answerPlan', { sessionId: 'owned', planId: 'p1', action: 'approve' })
    call.mockClear()
    for (const value of [{ action: 'set', enabled: true, sessionId: 'other' }, { action: 'set', enabled: '1' }, { action: 'answer', planId: '', decision: 'approve' }, { action: 'answer', planId: 'p', decision: 'approve', text: 'override' }, { action: 'answer', planId: 'p', decision: 'execute' }]) await expect(client.call('$plan', value)).rejects.toThrow()
    await expect(client.call('answerPlan', { sessionId: 'other', planId: 'p', action: 'approve' })).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('reads and changes only the bound session permission with strict values and no global/config escape', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-permission-wire-'))
  const call = vi.fn(async () => ({ current: 'ask-risky', effective: 'ask-risky' }))
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, call, attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    expect(await client.call('$permissions')).toEqual({ current: 'ask-risky', effective: 'ask-risky' })
    expect(call).toHaveBeenLastCalledWith('getSessionPermission', { sessionId: 'owned' })
    await client.call('$permissions', { value: 'deny-risky' })
    expect(call).toHaveBeenCalledWith('setSessionConfigOption', { sessionId: 'owned', configId: 'dawn.permission', value: 'deny-risky' })
    call.mockClear()
    for (const input of [{ value: 'allow-all', sessionId: 'other' }, { value: 'bad' }, { configId: 'dawn.plan', value: 'allow-all' }, { value: 'allow-all', global: true }, null]) {
      await expect(client.call('$permissions', input)).rejects.toThrow()
    }
    await expect(client.call('setSessionConfigOption', { sessionId: 'owned', configId: 'dawn.permission', value: 'allow-all' })).rejects.toThrow()
    await expect(client.call('setPermissionMode', { mode: 'allow-all' })).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('loads suggestions only for the authenticated bound session without exposing generic desktop operations', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-suggest-wire-'))
  const suggest = vi.fn(async () => ({ text: '检查缺失值' })), call = vi.fn(async () => ({}))
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, suggest, call, attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    expect(await client.suggest()).toEqual({ text: '检查缺失值' })
    expect(await client.call('$suggest', { sessionId: 'another' })).toEqual({ text: '检查缺失值' })
    expect(suggest).toHaveBeenCalledTimes(2); expect(call).not.toHaveBeenCalled()
    await expect(client.call('suggestNextPrompt', { sessionId: 'another', turnId: 'a' })).rejects.toThrow()
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('keeps large kernel images out of the bounded CLI socket and sends only a scoped image ID', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-image-wire-'))
  let publish!: (event: AgentEvent) => void
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, call: async () => ({}), attach: sink => { publish = sink; return () => {} }, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    const images: string[] = []
    client.attach(event => { if (event.kind === 'desktop_image') images.push(event.id) })
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGO4o6YGRAwQCgAjRgSh7v9IEwAAAABJRU5ErkJggg==', 'base64')
    const data = Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]).toString('base64')
    publish({ kind: 'kernel_output', sessionId: 'owned', entry: { kind: 'display', mediaType: 'image/png', data, bytes: data.length, alsoAvailable: [], provenance: {} as never } })
    await vi.waitFor(() => expect(images).toHaveLength(1))
    await expect(client.call('acquireLease', { sessionId: 'owned', holder: 'user' })).resolves.toEqual({})
    expect(host.image('t', images[0]!).thumbnail).toMatch(/^data:image\/png;base64,/)
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('binds staged pictures to the authenticated CLI and sends them only with its next successful message', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-image-host-'))
  const call = vi.fn(async () => ({})), host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, call, attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    const data = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGO4o6YGRAwQCgAjRgSh7v9IEwAAAABJRU5ErkJggg=='
    await expect(host.updateAttachments({ terminalId: 't', sessionId: 'another', action: 'add', images: [{ name: 'a.png', data, mimeType: 'image/png' }] })).rejects.toThrow()
    await host.updateAttachments({ terminalId: 't', sessionId: 'owned', action: 'add', images: [{ name: 'a.png', data, mimeType: 'image/png' }] })
    expect(host.attachments('t').pending).toHaveLength(1)
    await client.call('writeToSession', { sessionId: 'owned', data: '分析原图', as: 'user' })
    expect(call.mock.calls.at(-1)).toEqual(['writeToSession', { sessionId: 'owned', data: '分析原图', as: 'user', images: [{ from: 'bytes', data, mimeType: 'image/png' }] }])
    expect(host.attachments('t').pending).toHaveLength(0)
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('authenticates local clients, exposes only a scoped session, never sends credentials, and cleans up on disconnect', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-host-test-'))
  const close = vi.fn(async () => {}), call = vi.fn(async () => ({}))
  const host = new DesktopCliHost({ entry: '/unused/cli.js', executable: process.execPath, descriptor: join(root, 'desktop.json'),
    launch: async () => {}, open: async () => ({ sessionId: 'owned', model: 'existing/model', directory: root,
      call, attach: () => () => {}, waitForIdle: async () => {}, close }) })
  try {
    const env = await host.environment('terminal')
    const descriptor = JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8'))
    await expect(connectDesktopCli({ ...descriptor, token: 'wrong' }, root, 'terminal')).rejects.toThrow()
    const client = await connectDesktopCli(descriptor, root, 'terminal')
    expect(client.model).toBe('existing/model')
    expect(host.state('terminal')).toEqual({ mode: 'dawn', sessionId: 'owned' })
    await expect(client.call('setCredential', { secret: 'must-not-arrive' })).rejects.toThrow()
    await expect(client.call('writeToSession', { sessionId: 'another', data: 'bad', as: 'user' })).rejects.toThrow()
    await client.call('writeToSession', { sessionId: 'owned', data: 'hello', as: 'user' })
    expect(call).toHaveBeenCalledWith('writeToSession', { sessionId: 'owned', data: 'hello', as: 'user' })
    await client.close()
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce())
    expect(host.state('terminal')).toEqual({ mode: 'normal', sessionId: 'owned' })
    host.forgetTerminal('terminal')
    expect(host.state('terminal')).toEqual({ mode: 'normal' })
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('switches through authenticated exit without sending keys to the shell, and removes its private discovery file', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-mode-test-'))
  const launch = vi.fn(async () => {})
  const descriptorFile = join(root, 'desktop.json')
  const host = new DesktopCliHost({ entry: '/unused/cli.js', executable: process.execPath, descriptor: descriptorFile, launch,
    open: async () => ({ sessionId: 'cli', model: 'desktop/selected', directory: root,
      call: vi.fn(async () => ({})), attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    await host.environment('t')
    const descriptor = JSON.parse(readFileSync(descriptorFile, 'utf8'))
    const client = await connectDesktopCli(descriptor, root, 't')
    client.onExit(() => { void client.close() })
    expect(await host.setMode('t', 'dawn')).toEqual({ mode: 'dawn', sessionId: 'cli' })
    expect(launch).not.toHaveBeenCalled()
    expect(await host.setMode('t', 'normal')).toEqual({ mode: 'normal', sessionId: 'cli' })
    await host.dispose()
    expect(() => readFileSync(descriptorFile)).toThrow()
  } finally { rmSync(root, { recursive: true, force: true }) }
})

it('keeps each terminal bound to its own desktop even when another host updates discovery', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-two-hosts-'))
  const make = (id: string) => new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'discovery.json'), launch: async () => {},
    open: async () => ({ sessionId: id, model: id, directory: root, call: async () => ({}), attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  const first = make('first'), second = make('second')
  try {
    const a = await first.environment('a'), b = await second.environment('b')
    expect(a.DAWN_CLI_DESCRIPTOR).not.toBe(b.DAWN_CLI_DESCRIPTOR)
    const ca = await connectDesktopCli(JSON.parse(readFileSync(a.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 'a')
    const cb = await connectDesktopCli(JSON.parse(readFileSync(b.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 'b')
    expect(ca.model).toBe('first'); expect(cb.model).toBe('second')
    await ca.close(); await cb.close()
  } finally { await first.dispose(); await second.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('returns only the current terminal context and replaces it only after a new authenticated CLI connects', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-context-return-'))
  let next = 0
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: `cli-${++next}`, model: 'desktop/model', directory: root, call: async () => ({}), attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('a'), descriptor = JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8'))
    expect(host.state('a')).toEqual({ mode: 'normal' })
    const a = await connectDesktopCli(descriptor, root, 'a'), b = await connectDesktopCli(descriptor, root, 'b')
    expect(host.state('a').sessionId).toBe('cli-1'); expect(host.state('b').sessionId).toBe('cli-2')
    await a.close(); await vi.waitFor(() => expect(host.state('a').mode).toBe('normal'))
    const replacement = await connectDesktopCli(descriptor, root, 'a')
    expect(host.state('a').sessionId).toBe('cli-3'); expect(host.state('b').sessionId).toBe('cli-2')
    await replacement.close(); await b.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('preserves the authoritative project and last model after the CLI disconnects', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-target-selection-'))
  let selection = { provider: 'existing', model: 'first' }
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'cli', projectId: 'project', model: 'existing/first', get selection() { return selection }, directory: root,
      call: async () => ({}), attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t')
    const client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    expect(host.state('t')).toEqual({ mode: 'dawn', sessionId: 'cli', projectId: 'project', selection })
    selection = { provider: 'another-configured', model: 'current' }
    await client.close(); await vi.waitFor(() => expect(host.state('t').mode).toBe('normal'))
    expect(host.state('t')).toEqual({ mode: 'normal', sessionId: 'cli', projectId: 'project', selection })
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('scopes pending quotes to DAWN connections, serializes user input, and restores quotes and images after failed delivery', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-quote-host-'))
  const call = vi.fn(async (_op: string, _input: any) => ({}))
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, call, attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  const q = { id: '11111111-1111-4111-8111-111111111111', text: 'result\nline2', source: { kind: 'terminal' as const, label: '终端 1' } }
  const add = { terminalId: 't', sessionId: 'owned', action: 'add' as const, quote: q }
  try {
    await expect(host.updateQuotes(add)).rejects.toThrow()
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    await host.updateQuotes(add)
    await expect(host.updateQuotes({ terminalId: 't', sessionId: 'stale', action: 'remove', quoteId: q.id })).rejects.toThrow()
    expect(host.quotes('other').pending).toEqual([])
    expect(host.quotes('t', host.quotes('t').revision)).not.toHaveProperty('pending')
    expect(call).not.toHaveBeenCalled()
    await client.call('writeToSession', { sessionId: 'owned', as: 'agent', data: 'internal' })
    expect(host.quotes('t').pending).toEqual([q])
    const data = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGO4o6YGRAwQCgAjRgSh7v9IEwAAAABJRU5ErkJggg=='
    await host.updateAttachments({ terminalId: 't', sessionId: 'owned', action: 'add', images: [{ name: 'a.png', mimeType: 'image/png', data }] })
    call.mockRejectedValueOnce(new Error('offline'))
    await expect(client.call('writeToSession', { sessionId: 'owned', as: 'user', data: '解释' })).rejects.toThrow('offline')
    expect(host.quotes('t').pending).toEqual([q]); expect(host.attachments('t').pending).toHaveLength(1)
    await client.call('writeToSession', { sessionId: 'owned', as: 'user', data: '解释' })
    expect(call).toHaveBeenLastCalledWith('writeToSession', expect.objectContaining({ data: '引用（来源：终端 1）：\n> result\n> line2\n\n解释', images: [{ from: 'bytes', data, mimeType: 'image/png' }] }))
    expect(host.quotes('t').pending).toEqual([]); expect(host.attachments('t').pending).toEqual([])
    await host.updateQuotes(add); await client.close()
    await vi.waitFor(() => expect(host.state('t').mode).toBe('normal'))
    expect(host.quotes('t').pending).toEqual([])
    await expect(host.updateQuotes(add)).rejects.toThrow()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})

it('ends pending quote ownership immediately when its terminal is forgotten before the socket closes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-forgotten-quotes-'))
  const host = new DesktopCliHost({ entry: '/unused', executable: process.execPath, descriptor: join(root, 'desktop.json'), launch: async () => {},
    open: async () => ({ sessionId: 'owned', model: 'desktop/model', directory: root, call: async () => ({}), attach: () => () => {}, waitForIdle: async () => {}, close: async () => {} }) })
  try {
    const env = await host.environment('t'), client = await connectDesktopCli(JSON.parse(readFileSync(env.DAWN_CLI_DESCRIPTOR!, 'utf8')), root, 't')
    const quote = { id: '11111111-1111-4111-8111-111111111111', text: 'selected', source: { kind: 'terminal' as const, label: '终端' } }
    const add = { terminalId: 't', sessionId: 'owned', action: 'add' as const, quote }
    await host.updateQuotes(add)
    host.forgetTerminal('t')
    expect(host.quotes('t').pending).toEqual([])
    await expect(host.updateQuotes(add)).rejects.toThrow()
    await client.close()
  } finally { await host.dispose(); rmSync(root, { recursive: true, force: true }) }
})
