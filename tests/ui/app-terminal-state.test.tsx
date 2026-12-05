import { beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from '../../src/ui/App.js'
import { createClient } from '../../src/ui/client.js'
import { showHome, $appPage } from '../../src/ui/state/app-page.js'
import { OPERATIONS, WORKBENCH_PROTOCOL_VERSION, type SessionSummary } from '../../src/protocol/index.js'
import { $items, $dockOpen, $dockSessionId, $dockChunks, $activeSessionId, $projects, $providers, $sessions, $tempSessions, $终端归属, $terminalAgentSessions, setActiveProjectId, setActiveSessionId, setDockOpen, setDockSessionId, setView } from '../../src/ui/state/index.js'
import {$selectionQuotes} from '../../src/ui/state/selection-quotes.js'
import {$侧边会话id} from '../../src/ui/state/side-chat.js'

// The state/navigation integration is under test; real PTYs and canvas are covered in Electron.
vi.mock('../../src/ui/terminal.js', () => ({ TerminalPane: () => <div className="term-host" /> }))
// Exercise App's async ownership, while selection capture itself is covered separately.
vi.mock('../../src/ui/selection-actions.js',()=>({SelectionActions:({onSideAsk}:any)=>onSideAsk?<button onClick={()=>void onSideAsk({id:'00000000-0000-4000-8000-000000000001',text:'SELECT_THIS_REPLY',source:{kind:'conversation',sessionId:'s1',itemId:'quote-source',label:'会话文字片段'}}).catch(()=>{})}>试验侧边提问</button>:null}))
const date = '2026-10-23T00:00:00Z'
beforeEach(() => { setDockOpen(false); setDockSessionId(undefined); $终端归属.set(new Map()); $terminalAgentSessions.set(new Map()) })
const session = (id: string, kind: 'native' | 'pty', projectId = 'p1'): SessionSummary => ({ sessionId: id, projectId, agentId: kind === 'pty' ? 'shell' : 'chat', kind, state: 'alive', title: id, pinned: false, sortOrder: 0, createdAt: date })
function harness() {
  const calls: { op: string; req: any }[] = [], entries = [session('s1', 'native'), session('s2', 'native')]
  const pending: { id: string; req: any; finish: () => void; fail: () => void }[] = []
  const modes = new Map<string, any>()
  const snapshots: ((text: string) => void)[] = []
  const modeReplies: ((value: unknown) => void)[] = []
  const modeChangeReplies: (() => void)[] = []
  const selectionReplies: (() => void)[] = []
  const sideCreations: (() => void)[] = []
  const tasks: { taskId: string; workspace: string; pinned: boolean; sortOrder: number; createdAt: string }[] = []
  let projectIds = ['p1', 'p2']
  let serial = 0, defer = false, deferSnapshots = false, holdMode = false, holdSelection = false, holdModeChange = false, rejectModeChange = false, rejectedSelection: string | undefined
  const invoke = async (op: string, req: any) => {
    calls.push({ op, req })
    let value: unknown
    switch (op) {
      case 'getCapabilities': value = { workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION, operations: Object.keys(OPERATIONS), entityTypes: [], maxPageSize: 200, readOnly: false }; break
      case 'listProjects': value = projectIds.map(projectId => ({ projectId, name: projectId, workspace: '/work/' + projectId, createdAt: date, totalRunCount: 0, totalSessionCount: 2, unresolvedProblemCount: 0 })); break
      case 'getProviders': value = { agents: [{ agentId: 'chat', kind: 'native', provider: 'deepseek', model: 'deepseek-flash' }, { agentId: 'shell', kind: 'pty', command: '/bin/bash' }], providers: [{ providerId: 'deepseek', models: ['deepseek-flash'] }] }; break
      case 'listCredentials': value = { configured: ['deepseek'], encrypted: true }; break
      case 'listSessions': if (!projectIds.includes(req.projectId)) throw Error('project no longer exists'); value = entries.filter(x => x.projectId === req.projectId); break
      case 'listTemporarySessions': value = entries.filter(x => x.projectId === 'scratch'); break
      case 'listTasks': value = tasks; break
      case 'listRuns': case 'listConnections': case 'listSchedules': value = []; break
      case 'listMcpServers': value = { servers: [], problems: [] }; break
      case 'listPlugins': value = { plugins: [] }; break
      case 'listArchivedSessions': value = { sessions: [] }; break
      case 'createTerminalSession': {
        const made = session('t' + ++serial, 'pty', req.projectId ?? entries.find(x => x.sessionId === req.ownerSessionId)?.projectId ?? 'p1')
        if (defer) await new Promise<void>((resolve, reject) => pending.push({ id: made.sessionId, req, finish: resolve, fail: () => reject(Error('terminal creation failed')) }))
        const owner = entries.find(x => x.sessionId === req.ownerSessionId)
        if (owner?.remote) {
          made.remote = owner.remote
          modes.set(made.sessionId, { mode: 'normal', sessionId: owner.sessionId, projectId: owner.projectId, remote: owner.remote })
        }
        entries.push(made); value = made; break
      }
      case 'createTask': {
        await new Promise<void>(resolve=>sideCreations.push(resolve))
        const made=session('side-created','native');entries.push(made)
        value={taskId:'side-task',sessionId:made.sessionId,workspace:'/work/p1',pinned:false,sortOrder:0,createdAt:date};break
      }
      case 'subscribeSession': {
        const kind = entries.find(x => x.sessionId === req.sessionId)?.kind ?? 'native'
        const terminal = deferSnapshots && kind === 'pty' ? await new Promise<string>(resolve => snapshots.push(resolve)) : ''
        value = { sessionId: req.sessionId, kind, revision: 0, items: [], terminal, terminalTrimmed: false, state: 'alive' }; break
      }
      case 'getTerminalAgentMode': value = holdMode
        ? await new Promise(resolve => { holdMode = false; modeReplies.push(resolve) })
        : modes.get(req.terminalId) ?? { mode: 'normal' }; break
      case 'getTerminalAgentAttachments': value = { revision: 0, pending: [] }; break
      case 'setTerminalAgentMode':
        if (rejectModeChange) throw Error('remote detach rejected')
        if (holdModeChange) await new Promise<void>(resolve => { holdModeChange = false; modeChangeReplies.push(resolve) })
        value = { ...modes.get(req.terminalId), mode: req.mode }; modes.set(req.terminalId, value); break
      case 'selectTerminal':
        if (req.terminalId === rejectedSelection) throw Error('terminal selection rejected')
        if (holdSelection) await new Promise<void>(resolve => { holdSelection = false; selectionReplies.push(resolve) })
        value = {}; break
      default: value = {}; break
    }
    // Reject unsupported fixture responses instead of leaking malformed data into App.
    ;(OPERATIONS as any)[op]?.response.parse(value)
    return { ok: true, workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION, data: value, warnings: [] }
  }
  return { client: createClient(invoke, () => () => {}, async () => null), calls, pending, modes, snapshots, modeReplies, modeChangeReplies, selectionReplies,sideCreations,
    holdNextModeChange() { holdModeChange = true },
    rejectModeChange() { rejectModeChange = true },
    rejectSelection(id: string) { rejectedSelection = id },
    holdNextSelection() { holdSelection = true },
    remoteOwner() { entries[0]!.remote = { connectionId: 'server-a', label: 'Research server', cwd: '/remote/work' } },
    temporaryOwner() { entries.push(session('temporary', 'native', 'scratch')) },
    unboundTask() { tasks.push({ taskId: 'unbound', workspace: '/work/p1', pinned: false, sortOrder: 0, createdAt: date }) },
    removeProjects() { projectIds = []; $projects.set([]) },
    defer() { defer = true },
    holdSnapshots() { deferSnapshots = true },
    holdNextMode() { holdMode = true },
    async finish(index: number) { await act(async () => { pending[index]!.finish() }) },
    async fail(index: number) { await act(async () => { pending[index]!.fail() }) },
  }
}
it('Side Ask does not reopen the workbench after Home supersedes pending creation',async()=>{
  const h=harness();await mount(h,'s1')
  await act(async()=>{setDockOpen(false);$items.set([{type:'turn',id:'quote-source',who:'agent',text:'SELECT_THIS_REPLY',final:true}])})
  fireEvent.click(screen.getByRole('button',{name:'试验侧边提问'}))
  await waitFor(()=>expect(h.sideCreations).toHaveLength(1))
  fireEvent.click(screen.getByRole('button',{name:'首页'}));expect($appPage.get()).toBe('home')
  await act(async()=>{h.sideCreations[0]!()})
  await waitFor(()=>expect($侧边会话id.get()).toBe('side-created'))
  expect($appPage.get()).toBe('home');expect($selectionQuotes.get()['side-created']).toBeUndefined()
})
async function mount(h: ReturnType<typeof harness>, owner?: string) {
  render(<App client={h.client} />)
  await waitFor(() => expect($providers.get().agents).toHaveLength(2))
  await act(async () => { setActiveProjectId('p1') })
  await waitFor(() => expect($sessions.get().some(x => x.sessionId === 's1')).toBe(true))
  if (owner) await act(async () => { setActiveSessionId(owner) })
  await act(async () => { setDockOpen(true) })
}

it('enters the workbench without creating a task or changing the selected project and conversation', async () => {
  const h = harness()
  render(<App client={h.client} />)
  await waitFor(() => expect($providers.get().agents).toHaveLength(2))
  await act(async () => { setActiveProjectId('p1'); setActiveSessionId('s1'); showHome() })
  fireEvent.click(screen.getByRole('button', { name: '进入工作台' }))
  expect($appPage.get()).toBe('workbench')
  expect($activeSessionId.get()).toBe('s1')
  expect($dockOpen.get()).toBe(false)
  expect(document.querySelectorAll('.sidebar .proj-item')).toHaveLength(2)
  expect(h.calls.some(x => ['createTask', 'createTerminalSession'].includes(x.op))).toBe(false)
})

it('enters a full terminal from home without a conversation and keeps project navigation available', async () => {
  const h = harness()
  showHome(); render(<App client={h.client} />)
  await waitFor(() => expect($providers.get().agents).toHaveLength(2))
  fireEvent.click(screen.getByRole('button', { name: '终端模式' }))
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  expect($appPage.get()).toBe('workbench')
  expect($activeSessionId.get()).toBeUndefined()
  expect(document.querySelector('.main.terminal-active .terminal-workspace')).toBeTruthy()
  expect(document.querySelector('.sidebar .proj-list')).toBeTruthy()
  expect(document.querySelectorAll('.sidebar .proj-item')).toHaveLength(2)
  expect(h.calls.some(x => x.op === 'createTask')).toBe(false)
  fireEvent.click(document.querySelectorAll('.sidebar .proj-item .row')[1]!)
  await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  expect(h.calls.filter(x => x.op === 'createTerminalSession').at(-1)!.req.projectId).toBe('p2')
  expect($dockOpen.get()).toBe(true)
})

it('starting the first conversation after choosing a project uses that project directory', async () => {
  const h = harness()
  showHome(); render(<App client={h.client} />)
  await waitFor(() => expect($providers.get().agents).toHaveLength(2))
  fireEvent.click(screen.getByRole('button', { name: '进入工作台' }))
  fireEvent.click(document.querySelectorAll('.sidebar .proj-item .row')[1]!)
  fireEvent.change(screen.getByPlaceholderText(/输入问题/), { target: { value: '分析所选项目' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(h.calls.find(x => x.op === 'createTask')?.req.workspace).toBe('/work/p2'))
})

it('expanding the selected project or browsing in bulk selection preserves the conversation terminal', async () => {
  const h = harness(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  await act(async () => { showHome() })
  fireEvent.click(screen.getByRole('button', { name: '进入工作台' }))
  fireEvent.click(document.querySelectorAll('.sidebar .proj-item .row')[0]!)
  expect($activeSessionId.get()).toBe('s1')
  expect($dockSessionId.get()).toBe('t1')
  fireEvent.click(screen.getByRole('button', { name: '多选项目' }))
  fireEvent.click(document.querySelectorAll('.sidebar .proj-item .row')[1]!)
  expect($activeSessionId.get()).toBe('s1')
  expect($dockSessionId.get()).toBe('t1')
  expect(h.calls.filter(x => x.op === 'createTerminalSession')).toHaveLength(1)
})

it('can choose the retained project while a temporary conversation is active', async () => {
  const h = harness(); h.temporaryOwner()
  render(<App client={h.client} />)
  await waitFor(() => expect($tempSessions.get().some(x => x.sessionId === 'temporary')).toBe(true))
  await act(async () => { setActiveProjectId('p1'); setActiveSessionId('temporary'); showHome() })
  fireEvent.click(screen.getByRole('button', { name: '进入工作台' }))
  fireEvent.click(document.querySelectorAll('.sidebar .proj-item .row')[0]!)
  expect($activeSessionId.get()).toBeUndefined()
  fireEvent.change(screen.getByPlaceholderText(/输入问题/), { target: { value: '在所选项目中开始' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(h.calls.find(x => x.op === 'createTask')?.req.workspace).toBe('/work/p1'))
})

it('can select a retained project whose old task has no active conversation', async () => {
  const h = harness(); h.unboundTask()
  render(<App client={h.client} />)
  await waitFor(() => expect($providers.get().agents).toHaveLength(2))
  await act(async () => { setActiveProjectId('p1'); showHome() })
  fireEvent.click(screen.getByRole('button', { name: '进入工作台' }))
  fireEvent.click(document.querySelectorAll('.sidebar .proj-item .row')[0]!)
  fireEvent.change(screen.getByPlaceholderText(/输入问题/), { target: { value: '在没有活动会话的项目中开始' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(h.calls.find(x => x.op === 'createTask')?.req.workspace).toBe('/work/p1'))
})

it('the homepage conversation entry detaches remote DAWN using the existing return lifecycle', async () => {
  const h = harness(); h.remoteOwner(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.modes.set('t1', { ...h.modes.get('t1'), mode: 'dawn' })
  await act(async () => { showHome() })
  fireEvent.click(screen.getByRole('button', { name: '会话模式' }))
  await waitFor(() => expect($appPage.get()).toBe('workbench'))
  await waitFor(() => expect($dockOpen.get()).toBe(false))
  expect($activeSessionId.get()).toBe('s1')
  expect(h.calls.filter(x => x.op === 'setTerminalAgentMode').map(x => x.req)).toEqual([{ terminalId: 't1', mode: 'normal' }])
  expect(h.calls.some(x => ['abortSession', 'stopSession', 'createTask'].includes(x.op))).toBe(false)
})

it('starting a new chat from home exposes the composer after using terminal mode', async () => {
  const h = harness(); await mount(h)
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  await act(async () => { showHome() })
  fireEvent.click(screen.getByRole('button', { name: '新建对话' }))
  await waitFor(() => expect($dockOpen.get()).toBe(false))
  expect($activeSessionId.get()).toBeUndefined()
  expect($appPage.get()).toBe('workbench')
})

it('a pending homepage conversation return cannot override a later visit to home', async () => {
  const h = harness(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.holdNextMode()
  await act(async () => { showHome() })
  fireEvent.click(screen.getByRole('button', { name: '会话模式' }))
  await waitFor(() => expect(h.modeReplies).toHaveLength(1))
  await act(async () => { showHome() })
  await act(async () => { h.modeReplies[0]!({ mode: 'dawn', sessionId: 's2', projectId: 'p1' }) })
  expect($appPage.get()).toBe('home')
  expect($activeSessionId.get()).toBe('s1')
  expect($dockOpen.get()).toBe(true)
})

it('a slow creation cannot overwrite the terminal of the conversation switched to afterwards', async () => {
  const h = harness(); h.defer(); await mount(h, 's1')
  await waitFor(() => expect(h.pending).toHaveLength(1))
  await act(async () => { setActiveSessionId('s2') })
  await waitFor(() => expect(h.pending).toHaveLength(2))
  await h.finish(1); await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  await h.finish(0)
  expect($dockSessionId.get()).toBe('t2')
  expect(h.calls.filter(x => x.op === 'selectTerminal').map(x => x.req.terminalId)).toEqual(['t2'])
})

it.each(['normal', 'dawn'])('opens a remote terminal with its original owner and returns to that owner in %s mode', async mode => {
  const h = harness(); h.remoteOwner(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  expect(h.calls.find(x => x.op === 'createTerminalSession')!.req).toEqual({ agentId: 'shell', ownerSessionId: 's1' })
  await waitFor(() => expect(h.calls.filter(x => x.op === 'selectTerminal').map(x => x.req.terminalId)).toEqual(['t1']))
  await screen.findByText('Research server:/remote/work')
  h.modes.set('t1', { ...h.modes.get('t1'), mode })
  fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await waitFor(() => expect($dockOpen.get()).toBe(false))
  expect($activeSessionId.get()).toBe('s1')
  expect(h.calls.filter(x => x.op === 'createTerminalSession')).toHaveLength(1)
  expect(h.calls.filter(x => x.op === 'setTerminalAgentMode').map(x => x.req)).toEqual(mode === 'dawn' ? [{ terminalId: 't1', mode: 'normal' }] : [])
})

it('waits for remote DAWN detach before returning to the original owner without stopping it', async () => {
  const h = harness(); h.remoteOwner(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.modes.set('t1', { ...h.modes.get('t1'), mode: 'dawn' })
  h.holdNextModeChange()
  fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await waitFor(() => expect(h.modeChangeReplies).toHaveLength(1))
  expect($dockOpen.get()).toBe(true)
  expect($dockSessionId.get()).toBe('t1')
  await act(async () => { h.modeChangeReplies[0]!() })
  await waitFor(() => expect($dockOpen.get()).toBe(false))
  expect($activeSessionId.get()).toBe('s1')
  expect(h.modes.get('t1').mode).toBe('normal')
  expect(h.calls.some(x => ['abortSession', 'stopSession', 'createTask'].includes(x.op))).toBe(false)
})

it('keeps the remote terminal visible and reports a failed DAWN detach instead of navigating away', async () => {
  const h = harness(); h.remoteOwner(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.modes.set('t1', { ...h.modes.get('t1'), mode: 'dawn' }); h.rejectModeChange()
  fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await screen.findByText(/remote detach rejected/)
  expect($dockOpen.get()).toBe(true)
  expect($dockSessionId.get()).toBe('t1')
  expect($activeSessionId.get()).toBe('s1')
  expect(h.modes.get('t1').mode).toBe('dawn')
  await waitFor(() => expect((screen.getByRole('button', { name: '返回会话' }) as HTMLButtonElement).disabled).toBe(false))
})

it('returns from local DAWN without changing its existing presentation lifecycle', async () => {
  const h = harness(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.modes.set('t1', { mode: 'dawn', sessionId: 's1', projectId: 'p1' })
  fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await waitFor(() => expect($dockOpen.get()).toBe(false))
  expect(h.calls.some(x => x.op === 'setTerminalAgentMode')).toBe(false)
  expect($activeSessionId.get()).toBe('s1')
})

it('does not create a local fallback when the remote owner terminal cannot open', async () => {
  const h = harness(); h.remoteOwner(); h.defer(); await mount(h, 's1')
  await waitFor(() => expect(h.pending).toHaveLength(1))
  await h.fail(0)
  expect(h.calls.filter(x => x.op === 'createTerminalSession').map(x => x.req)).toEqual([{ agentId: 'shell', ownerSessionId: 's1' }])
  expect(h.calls.filter(x => x.op === 'selectTerminal')).toHaveLength(0)
  expect($dockSessionId.get()).toBeUndefined()
  expect($activeSessionId.get()).toBe('s1')
  expect((screen.getByRole('button', { name: '＋ 新开一个' }) as HTMLButtonElement).disabled).toBe(false)
})

it('selects the terminal on a manual tab click without letting mode reads select it again', async () => {
  const h = harness(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  fireEvent.click(screen.getByRole('button', { name: '＋ 新开一个' }))
  await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  await waitFor(() => expect(h.calls.filter(x => x.op === 'selectTerminal').map(x => x.req.terminalId)).toEqual(['t1', 't2', 't1']))
  await waitFor(() => expect(h.calls.filter(x => x.op === 'getTerminalAgentMode' && x.req.terminalId === 't1').length).toBeGreaterThanOrEqual(2), { timeout: 1600 })
  expect(h.calls.filter(x => x.op === 'selectTerminal').map(x => x.req.terminalId)).toEqual(['t1', 't2', 't1'])
})

it('keeps the current terminal visible when selecting another terminal is rejected', async () => {
  const h = harness(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  fireEvent.click(screen.getByRole('button', { name: '＋ 新开一个' }))
  await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  h.rejectSelection('t1')
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  await waitFor(() => expect(h.calls.filter(x => x.op === 'selectTerminal')).toHaveLength(3))
  expect($dockSessionId.get()).toBe('t2')
})

it('does not navigate to an obsolete terminal selection after a newer tab choice', async () => {
  const h = harness(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  fireEvent.click(screen.getByRole('button', { name: '＋ 新开一个' }))
  await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  h.holdNextSelection()
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  await waitFor(() => expect(h.selectionReplies).toHaveLength(1))
  expect($dockSessionId.get()).toBe('t2')
  fireEvent.click(screen.getByRole('button', { name: '终端 2' }))
  await act(async () => { h.selectionReplies[0]!() })
  expect($dockSessionId.get()).toBe('t2')
})

it('returning and reopening invalidates an earlier creation even with the same owner and project', async () => {
  const h = harness(); h.defer(); await mount(h)
  await waitFor(() => expect(h.pending).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  expect($dockOpen.get()).toBe(false)
  await act(async () => { setDockOpen(true) })
  await waitFor(() => expect(h.pending).toHaveLength(2))
  await h.finish(1); await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  await h.finish(0)
  expect($dockSessionId.get()).toBe('t2')
})

it('a welcome page switches terminals by project even though neither page has an active conversation', async () => {
  const h = harness(); await mount(h)
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  await act(async () => { setActiveProjectId('p2') })
  await waitFor(() => expect(h.calls.filter(x => x.op === 'createTerminalSession')).toHaveLength(2))
  expect(h.calls.filter(x => x.op === 'createTerminalSession')[1]!.req.projectId).toBe('p2')
  await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  await act(async () => { setActiveProjectId('p1') })
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
})

it('collapse from a non-conversation page closes the panel even if its Agent has a conversation', async () => {
  const h = harness(); await mount(h, 's1')
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.modes.set('t1', { mode: 'dawn', sessionId: 's2', projectId: 'p1' })
  await act(async () => { setView('schedule') })
  fireEvent.click(screen.getByRole('button', { name: '收起面板' }))
  await waitFor(() => expect($dockOpen.get()).toBe(false))
})

it('a failed creation leaves a usable return path and allows an explicit retry', async () => {
  const h = harness(); h.defer(); await mount(h)
  await waitFor(() => expect(h.pending).toHaveLength(1))
  await h.fail(0)
  expect((screen.getByRole('button', { name: '返回会话' }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '＋ 新开一个' }))
  await waitFor(() => expect(h.pending).toHaveLength(2))
  await h.finish(1); await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
})

it('a manual tab selection is not overridden when an earlier new-terminal request finishes', async () => {
  const h = harness(); await mount(h)
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.defer(); fireEvent.click(screen.getByRole('button', { name: '＋ 新开一个' }))
  await waitFor(() => expect(h.pending).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  await h.finish(0)
  expect($dockSessionId.get()).toBe('t1')
})

it('A-to-B-to-A tab switches do not apply an obsolete A snapshot over the new A screen', async () => {
  const h = harness(); await mount(h)
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  fireEvent.click(screen.getByRole('button', { name: '＋ 新开一个' }))
  await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  h.holdSnapshots()
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  await waitFor(() => expect(h.snapshots).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: '终端 2' }))
  await waitFor(() => expect(h.snapshots).toHaveLength(2))
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  await waitFor(() => expect(h.snapshots).toHaveLength(3))
  await act(async () => { h.snapshots[2]!('CURRENT_A') })
  expect($dockChunks.get()).toEqual(['CURRENT_A'])
  await act(async () => { h.snapshots[0]!('STALE_A'); h.snapshots[1]!('LATE_B') })
  expect($dockChunks.get()).toEqual(['CURRENT_A'])
})

it('a return started before A-to-B-to-A navigation cannot close or redirect the new view', async () => {
  const h = harness(); await mount(h)
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  fireEvent.click(screen.getByRole('button', { name: '＋ 新开一个' }))
  await waitFor(() => expect($dockSessionId.get()).toBe('t2'))
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  h.holdNextMode(); fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await waitFor(() => expect(h.modeReplies).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: '终端 2' }))
  fireEvent.click(screen.getByRole('button', { name: '终端 1' }))
  expect((screen.getByRole('button', { name: '返回会话' }) as HTMLButtonElement).disabled).toBe(false)
  await act(async () => { h.modeReplies[0]!({ mode: 'dawn', sessionId: 's2', projectId: 'p1' }) })
  expect($dockOpen.get()).toBe(true)
  expect($activeSessionId.get()).toBeUndefined()
})

it('a return from a previous panel opening cannot close a newly reopened panel', async () => {
  const h = harness(); await mount(h)
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.holdNextMode(); fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await waitFor(() => expect(h.modeReplies).toHaveLength(1))
  await act(async () => { setDockOpen(false) })
  await act(async () => { setDockOpen(true) })
  await act(async () => { h.modeReplies[0]!({ mode: 'dawn', sessionId: 's2', projectId: 'p1' }) })
  expect($dockOpen.get()).toBe(true)
  expect($activeSessionId.get()).toBeUndefined()
})

it('a stale deleted project selection still opens a home terminal instead of querying the missing project', async () => {
  const h = harness()
  render(<App client={h.client} />)
  await waitFor(() => expect($providers.get().agents).toHaveLength(2))
  await act(async () => { h.removeProjects(); setActiveSessionId(undefined); setActiveProjectId('removed-project') })
  await act(async () => { setDockOpen(true) })
  await waitFor(() => expect(h.calls.filter(x => x.op === 'createTerminalSession')).toHaveLength(1))
  expect(h.calls.find(x => x.op === 'createTerminalSession')!.req).toEqual({ agentId: 'shell' })
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
})


it('an older return completion cannot clear the busy state of a newer return to the same terminal', async () => {
  const h = harness(); await mount(h)
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.holdNextMode(); fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await waitFor(() => expect(h.modeReplies).toHaveLength(1))
  await act(async () => { setDockOpen(false) })
  await act(async () => { setDockOpen(true) })
  await waitFor(() => expect($dockSessionId.get()).toBe('t1'))
  h.holdNextMode(); fireEvent.click(screen.getByRole('button', { name: '返回会话' }))
  await waitFor(() => expect(h.modeReplies).toHaveLength(2))
  await act(async () => { h.modeReplies[0]!({ mode: 'normal' }) })
  expect((screen.getByRole('button', { name: '返回会话' }) as HTMLButtonElement).disabled).toBe(true)
  await act(async () => { h.modeReplies[1]!({ mode: 'normal' }) })
  await waitFor(() => expect($dockOpen.get()).toBe(false))
})
