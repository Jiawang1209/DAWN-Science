import { createConnection } from 'node:net'
import type { DesktopCliEvent, CliHistory, CliHistoryEntry } from './desktop-wire.js'
import { frames, send, type DesktopDescriptor } from './desktop-wire.js'
import type { CliUsage } from './usage.js'
import type { SessionPermission, SessionPermissionValue } from '../protocol/permissions.js'
import type { SessionPlan } from '../protocol/planning.js'

export async function connectDesktopCli(descriptor: DesktopDescriptor, workspace: string, terminalId?: string, agentId?: string, resumeSessionId?: string) {
  if (!descriptor || descriptor.version !== 1 || typeof descriptor.socket !== 'string' || typeof descriptor.token !== 'string') throw new Error('无效的 DAWN 连接文件')
  const socket = createConnection(descriptor.socket)
  const sinks = new Set<(event: DesktopCliEvent) => void>(), exits = new Set<() => void>()
  const pending = new Map<number, { resolve: (v: any) => void; reject: (error: Error) => void }>()
  let sequence = 0, expectedClose = false
  let ready!: (v: { sessionId: string; model: string; provider?: string; directory: string; resumed?: boolean; shared?: boolean }) => void, rejectReady!: (e: Error) => void
  const connected = new Promise<{ sessionId: string; model: string; provider?: string; directory: string; resumed?: boolean; shared?: boolean }>((resolve, reject) => { ready = resolve; rejectReady = reject })
  const timer = setTimeout(() => socket.destroy(new Error('连接 DAWN 超时')), 15_000)
  socket.once('connect', () => send(socket, { ...descriptor, workspace, terminalId, agentId, resumeSessionId }))
  socket.on('error', error => rejectReady(error))
  socket.once('close', () => {
    clearTimeout(timer); const error = new Error('DAWN 桌面连接已断开')
    rejectReady(error); for (const p of pending.values()) p.reject(error); pending.clear()
    if (!expectedClose) for (const exit of exits) exit()
  })
  frames(socket, frame => {
    if (frame.ready) { clearTimeout(timer); ready(frame.ready) }
    else if (frame.event) for (const sink of sinks) sink(frame.event)
    else if (frame.exit) for (const exit of exits) exit()
    else if (frame.id) {
      const p = pending.get(frame.id); pending.delete(frame.id)
      if (frame.error) p?.reject(new Error(frame.error)); else p?.resolve(frame.result)
    } else if (frame.error) { rejectReady(new Error(frame.error)); socket.destroy() }
  })
  const call = <T = unknown>(operation: string, input?: unknown): Promise<T> => {
    if (socket.destroyed) return Promise.reject(new Error('DAWN 桌面连接已断开'))
    return new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); send(socket, { id, operation, input }) })
  }
  let metadata
  try { metadata = await connected } catch (error) { socket.destroy(); throw error }
  return { ...metadata, call,
    history: () => call<CliHistory>('$history'),
    suggest: () => call<{ text: string }>('$suggest'),
    usage: () => call<CliUsage>('$usage'),
    planning: (enabled?: boolean) => call<SessionPlan>('$plan', enabled === undefined ? undefined : { action: 'set', enabled }),
    answerPlan: (planId: string, decision: 'approve' | 'discard') => call<{ savedPath?: string; executionTeamId?:string }>('$plan', { action: 'answer', planId, decision }),
    executePlan: (planId: string) => call('$plan', { action: 'execute', planId }),
    permissions: (value?: SessionPermissionValue) => call<SessionPermission>('$permissions', value === undefined ? undefined : { value }),
    attach: (sink: (event: DesktopCliEvent) => void) => { sinks.add(sink); return () => { sinks.delete(sink) } },
    waitForIdle: async () => { await call('$wait') },
    onExit: (callback: () => void) => { exits.add(callback); return () => { exits.delete(callback) } },
    close: async () => { expectedClose = true; try { await call('$close') } finally { socket.end(); socket.destroy() } },
  }
}

export async function listDesktopHistory(descriptor: DesktopDescriptor, workspace: string): Promise<CliHistoryEntry[]> {
  return desktopRequest(descriptor, { workspace, history: true }, frame => Array.isArray(frame.history) ? frame.history : undefined)
}

export async function showServerPicker(name: string): Promise<string> {
  const { DAWN_TERMINAL_ID: terminalId, DAWN_CLI_DESCRIPTOR: file } = process.env
  if (!terminalId || !file) throw new Error('请在 DAWN 内置终端中选择服务器')
  const { readFile } = await import('node:fs/promises')
  const descriptor = JSON.parse(await readFile(file, 'utf8'))
  await desktopRequest(descriptor, { workspace: process.cwd(), terminalId, ssh: name }, frame => frame.picker === true ? true : undefined)
  return '请在 SSH 菜单确认服务器，在新标签中连接。'
}

async function desktopRequest<T>(descriptor: DesktopDescriptor, request: object, parse: (frame: Record<string, unknown>) => T | undefined): Promise<T> {
  if (!descriptor || descriptor.version !== 1 || typeof descriptor.socket !== 'string' || typeof descriptor.token !== 'string') throw new Error('无效的 DAWN 连接文件')
  const socket = createConnection(descriptor.socket)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => socket.destroy(new Error('桌面请求超时')), 15_000)
    socket.once('connect', () => send(socket, { ...descriptor, ...request }))
    socket.on('error', reject)
    socket.once('close', () => { clearTimeout(timer); reject(new Error('桌面连接已断开')) })
    frames(socket, frame => {
      const value = parse(frame)
      if (value !== undefined) { resolve(value); socket.end() }
      else if (frame.error) { reject(new Error(frame.error)); socket.destroy() }
    })
  })
}
