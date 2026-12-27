import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppHome, type AppHomeProps } from '../../src/ui/app-home.js'
import { FolderIssues } from '../../src/ui/project-recovery.js'
import { $lang } from '../../src/ui/i18n/index.js'
import type { ProjectSummary, SessionSummary } from '../../src/protocol/index.js'

const project = (id: string, temporary?: true): ProjectSummary => ({ projectId: id, name: `Project ${id}`, workspace: `/research/${id}`, createdAt: '2026-11-01T00:00:00Z', totalRunCount: 0, totalSessionCount: 1, unresolvedProblemCount: 0, ...(temporary ? { temporary } : {}) })
const session = (id: string, pid: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({ sessionId: id, projectId: pid, agentId: 'model', kind: 'native', state: 'alive', pinned: false, sortOrder: 0, createdAt: '2026-11-01T00:00:00Z', title: `Chat ${id}`, ...extra })
function fixture(projects: ProjectSummary[], rows: Record<string, SessionSummary[]>) {
  const get = vi.fn(async (op: string, request: unknown): Promise<unknown[]> => op === 'listProjects' ? projects : rows[(request as { projectId: string }).projectId] ?? [])
  const props: AppHomeProps = { client: { get: get as AppHomeProps['client']['get'] }, projects, ready: true, onOpenProject: vi.fn(), onOpenSession: vi.fn().mockResolvedValue(undefined), onChooseProject: vi.fn().mockResolvedValue(undefined), onNewChat: vi.fn(), onEnterMode: vi.fn(), onEnterWorkbench: vi.fn() }
  return { props, get }
}

describe('App homepage', () => {
  it('removes by project ID even for a missing directory and shows a failure without opening the project', async () => {
    const { props } = fixture([project('a'), project('b')], { b: [session('recent', 'b')] })
    const onRemoveProject = vi.fn().mockRejectedValue(new Error('移除失败，项目记录仍保留'))
    render(<FolderIssues.Provider value={[{ path: '/research/b', reason: 'missing' }]}>
      <AppHome {...props} onEditProject={vi.fn()} onRemoveProject={onRemoveProject} />
    </FolderIssues.Provider>)
    const actions = await screen.findByRole('button', { name: '项目操作：Project b' })
    fireEvent.click(actions)
    fireEvent.click(screen.getByRole('menuitem', { name: '删除项目：Project b' }))
    expect((await screen.findByRole('alert')).textContent).toContain('移除失败，项目记录仍保留')
    expect(onRemoveProject).toHaveBeenCalledWith('b')
    expect(props.onOpenProject).not.toHaveBeenCalled()
    expect(screen.getByTitle('Chat recent')).toBeTruthy()
    expect(actions.hasAttribute('disabled')).toBe(false)
  })

  it('matches recent conversation titles to the folder and server, clearing the warning after recovery', async () => {
    const remote = { connectionId: 'server', label: '研究服务器', cwd: '/research/a/results', projectPath: '/research/a' }
    const { props } = fixture([project('a'), project('scratch', true)], {
      a: [session('a', 'a')],
      scratch: [session('b', 'scratch', { remote }), session('c', 'scratch', { remote: { ...remote, connectionId: 'other' } })],
    })
    const view = render(<FolderIssues.Provider value={[
      { path: '/research/a', reason: 'missing' },
      { path: '/research/a', connectionId: 'server', reason: 'missing' },
      { path: '/research/a', connectionId: 'other', reason: 'offline' },
    ]}><AppHome {...props} /></FolderIssues.Provider>)
    expect((await screen.findByTitle('Chat a')).dataset.folderIssue).toBe('missing')
    expect(screen.getByTitle('Chat b').dataset.folderIssue).toBe('missing')
    expect(screen.getByTitle('Chat c').dataset.folderIssue).toBe('offline')
    view.rerender(<FolderIssues.Provider value={[]}><AppHome {...props} /></FolderIssues.Provider>)
    expect(screen.getByTitle('Chat a').dataset.folderIssue).toBeUndefined()
    expect(screen.getByTitle('Chat b').dataset.folderIssue).toBeUndefined()
  })
  it('groups by local calendar day, keeps the latest out of the groups and identifies the same project across days', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(new Date(2027, 0, 1, 0, 15).getTime())
    try {
      const at = (day: number, hour: number, minute: number) => new Date(2027, 0, day, hour, minute).toISOString()
      const title = '核对年度样点对应表'.repeat(10)
      // a and i hash to the same palette slot. A favorite must not steal the other's color.
      const { props } = fixture([{ ...project('i'), favorite: true }, project('a')], {
        a: [session('latest', 'a', { lastActiveAt: at(1, 0, 7) }), session('prior', 'a', { lastActiveAt: at(0, 23, 58) }),
          session('early', 'a', { lastActiveAt: at(-1, 12, 0) })],
        i: [session('other', 'i', { createdAt: at(1, 0, 0), title })],
      })
      // Let the async project list mount and attach its delegated focus listener.
      // Still require a single focus event to show the project path immediately.
      await act(async () => { render(<AppHome {...props} />) })
      const list = within(screen.getByRole('region', { name: '最近会话' }))
      const resume = await list.findByRole('button', { name: /继续上次会话/ })
      expect(resume.textContent).toContain('8分钟前')
      expect(list.getAllByRole('button')).toHaveLength(4)
      expect(list.getAllByRole('heading', { level: 3 }).map(el => el.textContent)).toEqual(['今天', '昨天', '更早'])
      const today = within(list.getByRole('group', { name: '今天' })).getByRole('button')
      expect(today.querySelector('strong')?.title).toBe(title)
      expect(today.querySelector('time')?.textContent).toBe('00:00')
      const yesterday = within(list.getByRole('group', { name: '昨天' })).getByRole('button')
      expect(yesterday.querySelector('time')?.textContent).toBe('23:58')
      const early = within(list.getByRole('group', { name: '更早' })).getByRole('button')
      expect(early.querySelector('time')?.textContent).toContain('2026')
      const hue = (el: HTMLElement) => el.querySelector('[data-hue]')?.getAttribute('data-hue')
      expect(hue(yesterday)).toBeTruthy()
      expect(hue(yesterday)).toBe(hue(early))
      expect(hue(today)).not.toBe(hue(early))
      const cards = within(screen.getByRole('region', { name: '项目' }))
      const a = cards.getByRole('button', { name: /Project a/ })
      const i = cards.getByRole('button', { name: /Project i/ })
      expect(hue(a)).toBe(hue(early))
      expect(hue(i)).toBe(hue(today))
      expect(a.querySelector('time')?.dateTime).toBe(at(1, 0, 7))
      expect(i.querySelector('time')?.textContent).toBe('15分钟前')
      expect(a.textContent).not.toContain('/research/')
      fireEvent.focus(a)
      expect(screen.getByRole('tooltip').textContent).toContain('/research/a')
      fireEvent.keyDown(a, { key: 'Escape' })
      expect(screen.queryByRole('tooltip')).toBeNull()
      act(() => $lang.set('en'))
      expect(list.getAllByRole('heading', { level: 3 }).map(el => el.textContent)).toEqual(['Today', 'Yesterday', 'Earlier'])
      expect(resume.textContent).toContain('8 minutes ago')
    } finally {
      now.mockRestore()
    }
  })
  it('omits empty date groups when only the resume card is needed', async () => {
    const { props } = fixture([project('a')], { a: [session('one', 'a')] })
    render(<AppHome {...props} />)
    await screen.findByRole('button', { name: /Chat one/ })
    expect(within(screen.getByRole('region', { name: '最近会话' })).queryByRole('heading', { level: 3 })).toBeNull()
  })
  it('defaults to conversation mode and offers terminal entry alongside four work actions', async () => {
    const { props } = fixture([], {})
    render(<AppHome {...props} onCreateProject={vi.fn()} />)
    const modes = screen.getByRole('group', { name: '工作模式' })
    expect(within(modes).getByRole('button', { name: '会话模式' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(modes).getByRole('button', { name: '终端模式' }).getAttribute('aria-pressed')).toBe('false')
    expect(document.querySelectorAll('.app-home-actions button')).toHaveLength(4)
    fireEvent.click(within(modes).getByRole('button', { name: '终端模式' }))
    await waitFor(() => expect(props.onEnterMode).toHaveBeenCalledWith('terminal'))
    await waitFor(() => expect((screen.getByRole('button', { name: '进入工作台' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '进入工作台' }))
    expect(props.onEnterWorkbench).toHaveBeenCalledOnce()
  })
  it('reports the active terminal mode and exposes conversation entry', async () => {
    const { props } = fixture([], {})
    render(<AppHome {...props} workspaceMode="terminal" />)
    expect(screen.getByRole('button', { name: '终端模式' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '会话模式' }))
    await waitFor(() => expect(props.onEnterMode).toHaveBeenCalledWith('conversation'))
  })
  it('waits for connection readiness before terminal or workbench entry', () => {
    const { props } = fixture([], {})
    render(<AppHome {...props} ready={false} />)
    for (const name of ['终端模式', '进入工作台']) {
      const button = screen.getByRole('button', { name }) as HTMLButtonElement
      expect(button.disabled).toBe(true)
      fireEvent.click(button)
    }
    expect(props.onEnterMode).not.toHaveBeenCalled()
    expect(props.onEnterWorkbench).not.toHaveBeenCalled()
  })
  it('exposes project creation, metadata settings and persisted favorites', async () => {
    const a = project('a'), b = { ...project('b'), favorite: true as const, description: 'Project description' }
    const { props } = fixture([a, b], {})
    const onCreateProject = vi.fn(), onEditProject = vi.fn(), onToggleFavorite = vi.fn().mockResolvedValue(undefined)
    render(<AppHome {...props} onCreateProject={onCreateProject} onEditProject={onEditProject} onToggleFavorite={onToggleFavorite} />)
    await screen.findByText('Project description')
    expect(screen.getAllByRole('article')[0]?.textContent).toContain('Project b')
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
    expect(onCreateProject).toHaveBeenCalledOnce()
    const more = screen.getByRole('button', { name: '项目操作：Project b' })
    fireEvent.keyDown(more, { key: 'ArrowDown' })
    const settings = screen.getByRole('menuitem', { name: '项目设置：Project b' })
    expect(document.activeElement).toBe(settings)
    fireEvent.keyDown(settings, { key: 'Escape' })
    expect(document.activeElement).toBe(more)
    fireEvent.click(more)
    fireEvent.click(screen.getByRole('menuitem', { name: '项目设置：Project b' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(props.onOpenProject).not.toHaveBeenCalled()
    expect(onEditProject).toHaveBeenCalledWith(b)
    fireEvent.click(screen.getByRole('button', { name: '取消收藏项目：Project b' }))
    await waitFor(() => expect(onToggleFavorite).toHaveBeenCalledWith(b))
  })
  it('makes favorite placement explicit and keeps other projects in their own group', async () => {
    const { props } = fixture([project('a'), { ...project('b'), favorite: true }], {})
    render(<AppHome {...props} />)
    const favorites = await screen.findByRole('group', { name: '已收藏' })
    expect(within(favorites).getByText('Project b')).toBeTruthy()
    expect(within(favorites).queryByText('Project a')).toBeNull()
    expect(within(screen.getByRole('group', { name: '其他项目' })).getByText('Project a')).toBeTruthy()
  })
  it('keeps project totals and only dates visible conversations, without inventing activity for empty projects', async () => {
    const { props } = fixture([{ ...project('a'), totalSessionCount: 3 }, { ...project('b'), totalSessionCount: 0 }], {
      a: [session('real', 'a'), session('terminal', 'a', { kind: 'pty', lastActiveAt: '2026-12-03T00:00:00Z' }),
        session('past', 'a', { archivedAt: '2026-12-01T00:00:00Z', lastActiveAt: '2026-12-01T00:00:00Z' })],
    })
    render(<AppHome {...props} />)
    await screen.findByRole('button', { name: /Chat real/ })
    const cards = within(screen.getByRole('region', { name: '项目' }))
    const a = cards.getByRole('button', { name: /Project a/ })
    expect(a.textContent).toContain('3 个会话')
    expect(a.querySelector('time')?.dateTime).toBe('2026-11-01T00:00:00Z')
    const b = cards.getByRole('button', { name: /Project b/ })
    expect(b.textContent).toContain('暂无会话')
    expect(b.querySelector('time')).toBeNull()
    fireEvent.click(b)
    expect(props.onOpenProject).toHaveBeenCalledWith(props.projects[1])
  })
  it('lists remote workspaces independently of recent chat order and opens the latest matching session', async () => {
    const remote = { connectionId: 'server', label: '研究服务器', cwd: '/data/study' }
    const old = session('remote-old', 'scratch', { remote })
    const newest = session('remote-new', 'scratch', { remote, lastActiveAt: '2026-11-02T00:00:00Z' })
    const { props } = fixture([project('a'), project('scratch', true)], {
      a: Array.from({ length: 7 }, (_, i) => session(`local-${i}`, 'a', { lastActiveAt: '2026-11-25T00:00:00Z' })),
      scratch: [old, newest, session('archived', 'scratch', { remote: { ...remote, cwd: '/archive' }, archivedAt: '2026-11-03T00:00:00Z' })],
    })
    render(<AppHome {...props} />)
    const group = await screen.findByRole('group', { name: '远程工作区' })
    const button = within(group).getByRole('button', { name: /研究服务器/ })
    expect(button.textContent).toContain('/data/study')
    expect(button.textContent).toContain('2 个会话')
    expect(within(group).queryByText('/archive')).toBeNull()
    fireEvent.click(button)
    await waitFor(() => expect(props.onOpenSession).toHaveBeenCalledWith(newest))
  })
  it('prefers a registered project over a loose chat with the same cwd, including empty projects', async () => {
    const remote = { connectionId: 'host', label: '服务器', cwd: '/work/data' }
    const loose = session('loose', 'scratch', { remote, lastActiveAt: '2026-11-04T00:00:00Z' })
    const filed = session('filed', 'scratch', { remote: { ...remote, cwd: '/tmp', projectPath: remote.cwd } })
    const empty = session('another', 'scratch', { remote: { ...remote, cwd: '/work/empty' } })
    const { props } = fixture([project('scratch', true)], { scratch: [loose, filed, empty] })
    const onNew = vi.fn().mockResolvedValue(undefined)
    render(<AppHome {...props} onNewRemoteSession={onNew} connections={[{
      id: 'host', username: 'user', host: 'lab.example', port: 22,
      projects: [{ path: '/work/data', name: '已归类' }, { path: '/work/empty', name: '新项目' }],
    }]} />)
    const group = within(await screen.findByRole('group', { name: '远程工作区' }))
    expect(group.getAllByRole('button')).toHaveLength(2)
    const button = group.getByRole('button', { name: /已归类/ })
    expect(button.textContent).toContain('1 个会话')
    fireEvent.click(button)
    await waitFor(() => expect(props.onOpenSession).toHaveBeenCalledWith(filed))
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false))
    fireEvent.click(group.getByRole('button', { name: /新项目/ }))
    await waitFor(() => expect(onNew).toHaveBeenCalledWith('host', '/work/empty'))
    expect(screen.getByRole('region', { name: '最近会话' }).textContent).toContain('Chat loose')
  })

  it('keeps identical directory names on different servers separate', async () => {
    const a = session('a', 'scratch', { remote: { connectionId: 'one', label: 'Server one', cwd: '/data' } })
    const b = session('b', 'scratch', { remote: { connectionId: 'two', label: 'Server two', cwd: '/data' } })
    const { props } = fixture([project('scratch', true)], { scratch: [a, b] })
    render(<AppHome {...props} />)
    const group = await screen.findByRole('group', { name: '远程工作区' })
    expect(within(group).getAllByRole('button')).toHaveLength(2)
    fireEvent.click(within(group).getByRole('button', { name: /Server two/ }))
    await waitFor(() => expect(props.onOpenSession).toHaveBeenCalledWith(b))
  })
  it('uses separate project cards for directories on one server and shows SSH locations', async () => {
    const remote = { connectionId: 'server', label: '科研服务器', cwd: '/data/microbiome' }
    const a = session('microbiome', 'scratch', { remote })
    const b = session('soil', 'scratch', { remote: { ...remote, cwd: '/data/soil' } })
    const { props } = fixture([project('scratch', true)], { scratch: [a, b] })
    render(<AppHome {...props} connections={[{ id: 'server', username: 'research', host: 'lab.example', port: 22 }]} />)
    const group = await screen.findByRole('group', { name: '远程工作区' })
    const first = within(group).getByRole('button', { name: /microbiome/ })
    const second = within(group).getByRole('button', { name: /soil/ })
    expect(first.querySelector('strong')?.textContent).toBe('microbiome')
    expect(first.textContent).toContain('research@lab.example:/data/microbiome')
    expect(second.textContent).toContain('research@lab.example:/data/soil')
    fireEvent.click(second)
    await waitFor(() => expect(props.onOpenSession).toHaveBeenCalledWith(b))
  })
  it('includes nondefault SSH ports and brackets IPv6 hosts in the remote address', async () => {
    const { props } = fixture([project('scratch', true)], { scratch: [session('ipv6', 'scratch', { remote: { connectionId: 'ipv6', label: 'IPv6', cwd: '/data/study' } })] })
    render(<AppHome {...props} connections={[{ id: 'ipv6', username: 'user', host: '2001:db8::1', port: 2222 }]} />)
    const group = await screen.findByRole('group', { name: '远程工作区' })
    expect(group.textContent).toContain('ssh://user@[2001:db8::1]:2222/data/study')
  })
  it('keeps older conversations beyond six accessible in activity order', async () => {
    const rows = Array.from({ length: 14 }, (_, i) => session(`history-${i}`, 'a', { lastActiveAt: `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z` }))
    const { props } = fixture([project('a')], { a: rows })
    render(<AppHome {...props} />)
    await screen.findByRole('button', { name: /继续上次会话/ })
    const list = screen.getByRole('region', { name: '最近会话' })
    expect(within(list).getAllByRole('button')).toHaveLength(14)
    expect(within(list).getAllByRole('button')[0]?.textContent).toContain('Chat history-13')
    fireEvent.click(within(list).getByRole('button', { name: /Chat history-0/ }))
    await waitFor(() => expect(props.onOpenSession).toHaveBeenCalledWith(rows[0]))
  })
  it('reports a project-list read failure instead of claiming there are no projects', async () => {
    const { props, get } = fixture([], {})
    get.mockRejectedValueOnce(new Error('listProjects unavailable'))
    render(<AppHome {...props} />)
    expect((await screen.findByRole('alert')).textContent).toContain('listProjects unavailable')
    expect(screen.queryByText('还没有项目，打开一个文件夹即可开始。')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await screen.findByText('还没有项目，打开一个文件夹即可开始。')
  })
  it('sorts across all projects by activity, excluding archived and terminal sessions', async () => {
    const latest = session('latest', 'b', { lastActiveAt: '2026-11-16T00:00:00Z' })
    const { props } = fixture([project('a'), project('b'), project('scratch', true)], {
      a: [session('old', 'a')], b: [latest, session('archived', 'b', { archivedAt: '2026-11-16T00:00:00Z' }), session('terminal', 'b', { kind: 'pty' })], scratch: [session('temporary', 'scratch')],
    })
    render(<AppHome {...props} />)
    const resume = await screen.findByRole('button', { name: /继续上次会话/ })
    expect(resume.textContent).toContain('Chat latest')
    expect(screen.queryByRole('button', { name: /Chat archived|Chat terminal/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Project scratch/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Chat temporary/ }).textContent).toContain('普通对话')
    fireEvent.click(resume)
    await waitFor(() => expect(props.onOpenSession).toHaveBeenCalledWith(latest))
  })
  it('provides a useful empty state and lets chat start without projects or runtimes', async () => {
    const { props, get } = fixture([], {})
    render(<AppHome {...props} />)
    await screen.findByText('还没有会话，开始一段新对话吧。')
    expect(get.mock.calls.map(([op]) => op)).toEqual(['listProjects'])
    fireEvent.click(screen.getByRole('button', { name: '新建对话' }))
    expect(props.onNewChat).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '打开项目' }))
    await waitFor(() => expect(props.onChooseProject).toHaveBeenCalledOnce())
  })
  it('keeps partial results and can retry an actual project-read failure', async () => {
    const { props, get } = fixture([project('a'), project('b')], { b: [session('b', 'b')] })
    let failed = false
    get.mockImplementation(async (op, req) => {
      if (op === 'listProjects') return props.projects.slice()
      if ((req as { projectId: string }).projectId === 'a' && !failed) { failed = true; throw new Error('project unavailable') }
      return [session('b', 'b')]
    })
    render(<AppHome {...props} />)
    expect((await screen.findByRole('alert')).textContent).toContain('project unavailable')
    expect(screen.getByRole('button', { name: /Chat b/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(get.mock.calls.filter(([op]) => op === 'listSessions')).toHaveLength(4)
  })
  it('shows open failures on home and restores usable controls', async () => {
    const { props } = fixture([], {})
    props.onChooseProject = vi.fn().mockRejectedValue(new Error('cannot open folder'))
    render(<AppHome {...props} />)
    fireEvent.click(screen.getByRole('button', { name: '打开项目' }))
    expect((await screen.findByRole('alert')).textContent).toContain('cannot open folder')
    expect((screen.getByRole('button', { name: '打开项目' }) as HTMLButtonElement).disabled).toBe(false)
  })
  it('drops a slow old response after switching project lists', async () => {
    const { props, get } = fixture([project('old')], { new: [session('new', 'new')] })
    let finish!: (value: SessionSummary[]) => void
    get.mockImplementation((op, request) => {
      if (op === 'listProjects') return Promise.resolve(props.projects.slice())
      if ((request as { projectId: string }).projectId === 'old') return new Promise(resolve => { finish = resolve })
      return Promise.resolve([session('new', 'new')])
    })
    const ui = render(<AppHome {...props} />)
    await waitFor(() => expect(finish).toBeDefined())
    const newProjects = [project('new')]
    get.mockImplementation(async op => op === 'listProjects' ? newProjects : [session('new', 'new')])
    ui.rerender(<AppHome {...props} projects={newProjects} />)
    await screen.findByRole('button', { name: /Chat new/ })
    await act(async () => finish([session('stale', 'old')]))
    expect(screen.queryByRole('button', { name: /Chat stale/ })).toBeNull()
  })
  it('does not start detection or read sessions before connection readiness', async () => {
    const { props, get } = fixture([project('a')], {})
    render(<AppHome {...props} ready={false} />)
    expect(within(screen.getByRole('main')).getByText('正在连接…')).toBeTruthy()
    expect(get).not.toHaveBeenCalled()
  })
})
