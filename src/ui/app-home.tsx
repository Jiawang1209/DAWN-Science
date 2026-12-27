import { useContext, useEffect, useMemo, useState } from 'react'
import { useStore } from '@nanostores/react'
import type { ProjectSummary, SessionSummary, RemoteConnection } from '../protocol/index.js'
import type { WorkbenchClient } from './client.js'
import { Button } from './primitives.js'
import { LiteratureIcon } from './literature-handoff.js'
import { 项目文件夹图标, 加号图标, 返回图标, 收藏图标, 对话描边图标, 服务器图标, 文件夹描边图标, 终端图标, 概览图标, 时钟描边图标, 上箭头图标 } from './icons.js'
import { FolderBadge, FolderIssues } from "./project-recovery.js"
import { ProjectActions } from './project-actions.js'
import { ButtonHints } from './topbar.js'
import rpIcon from '../../packaging/icon.svg'
import { 色号 } from './team-dag.js'
import { $lang, t, tf } from './i18n/index.js'

export interface AppHomeProps {
  client: Pick<WorkbenchClient, 'get'>
  projects: readonly ProjectSummary[]
  connections?: readonly Pick<RemoteConnection, 'id' | 'username' | 'host' | 'port' | 'projects'>[] | undefined
  onProjectsLoaded?: ((projects: readonly ProjectSummary[]) => void) | undefined
  ready: boolean
  onOpenProject: (project: ProjectSummary) => void
  onNewRemoteSession?: ((connectionId: string, path: string) => Promise<void>) | undefined
  onOpenSession: (session: SessionSummary) => Promise<void>
  onChooseProject: () => Promise<void>
  onNewChat: () => void
  workspaceMode?: 'conversation' | 'terminal' | undefined
  onEnterMode: (mode: 'conversation' | 'terminal') => void | Promise<void>
  onEnterWorkbench: () => void
  onCreateProject?: (() => void) | undefined
  onEditProject?: ((project: ProjectSummary) => void) | undefined
  onRemoveProject?: ((projectId: string) => Promise<void>) | undefined
  onToggleFavorite?: ((project: ProjectSummary) => Promise<void>) | undefined
}

const activity = (session: SessionSummary) => session.lastActiveAt ?? session.createdAt
const activityTime = (session: SessionSummary) => {
  const ms = Date.parse(activity(session))
  return Number.isFinite(ms) ? ms : -Infinity
}

// Resolve collisions in creation order, independent of favorites and recent activity.
function projectHues(projects: readonly ProjectSummary[]) {
  const hues = new Map<string, number>()
  const used = new Set<number>()
  const formal = projects.filter(p => !p.temporary)
  formal.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.projectId.localeCompare(b.projectId))
  for (const project of formal) {
    if (used.size === 8) used.clear()
    let hue = 色号(project.projectId)
    while (used.has(hue)) hue = (hue + 3) % 8
    used.add(hue)
    hues.set(project.projectId, hue)
  }
  return hues
}

function resumeTime(session: SessionSummary, now: number, relative: Intl.RelativeTimeFormat) {
  const minutes = Math.floor((now - activityTime(session)) / 60_000)
  if (!Number.isFinite(minutes)) return t("时间不明")
  if (minutes < 1) return t("刚刚")
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour')
  return relative.format(-Math.floor(minutes / 1440), 'day')
}

function sessionCount(count: number) {
  if (!count) return t("暂无会话")
  return count === 1 ? t("1 个会话") : tf("{0} 个会话", count)
}

function HomeProjectCard({ project, hue, last, busy, onOpen, onFavorite, onEdit, onRemove }: {
  project: ProjectSummary
  hue: number | undefined
  last: { iso: string; label: string } | undefined
  busy: boolean
  onOpen: () => void
  onFavorite: (() => void) | undefined
  onEdit: (() => void) | undefined
  onRemove: (() => void) | undefined
}) {
  const { name, favorite, workspace, description, totalSessionCount } = project
  return <article className="app-home-project-card">
    <Button variant="ghost" size="inline" className="app-home-project" disabled={busy}
      data-tooltip={description ? `${workspace}\n${description}` : workspace} onClick={onOpen}>
      <span className="app-home-folder" data-hue={hue}><项目文件夹图标 /></span>
      <span className="app-home-details">
        <strong>{name}</strong>
        <span className="app-home-project-meta">
          <span className="app-home-session-count">{sessionCount(totalSessionCount)}</span><FolderBadge path={workspace}/>
          {last && <time dateTime={last.iso}>{last.label}</time>}
        </span>
        {description && <span className="app-home-description">{description}</span>}
      </span>
    </Button>
    {onFavorite && <Button variant="ghost" size="row-action" disabled={busy} aria-pressed={!!favorite}
      aria-label={favorite ? tf("取消收藏项目：{0}", name) : tf("收藏项目：{0}", name)}
      onClick={onFavorite}><收藏图标 /></Button>}
    {(onEdit || onRemove) && <ProjectActions name={name} path={workspace} disabled={busy} onEdit={onEdit} onDelete={onRemove} />}
  </article>
}

// Use local calendar boundaries, including days on which the UTC offset changes.
function sessionDays(sessions: readonly SessionSummary[], now: number, locale: string) {
  const today = new Date(now)
  const midnight = today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime()
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const date = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  const fullDate = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' })
  const groups = new Map<string, { session: SessionSummary; time: string }[]>()
  for (const session of sessions) {
    const ms = activityTime(session)
    const day = ms >= midnight ? t("今天") : ms >= yesterday ? t("昨天") : t("更早")
    const format = ms >= yesterday ? clock : new Date(ms).getFullYear() === today.getFullYear() ? date : fullDate
    const rows = groups.get(day) ?? []
    rows.push({ session, time: Number.isFinite(ms) ? format.format(ms) : t("时间不明") })
    groups.set(day, rows)
  }
  return [...groups]
}

const contours = <svg className="app-home-contours" aria-hidden="true" viewBox="0 0 260 120" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth=".8">
  {Array.from({ length: 22 }, (_, i) => <path key={i} d={`M${3+i*7} 130 C${95+i*5} ${108-i*2} ${59+i*6} ${62-i*4} ${144+i*5} ${75-i*4} S${221+i*3} ${20-i*4} 300 ${41-i*5}`} />)}
</svg>

/** Backend summaries are not written into the active project's session store. */
export function AppHome({ client, projects: knownProjects, connections = [], onProjectsLoaded, ready, onOpenProject, onOpenSession, onNewRemoteSession, onChooseProject, onNewChat, workspaceMode = 'conversation', onEnterMode, onEnterWorkbench, onCreateProject, onEditProject, onRemoveProject, onToggleFavorite }: AppHomeProps) {
  const locale = useStore($lang) === 'zh' ? 'zh-CN' : 'en-US'
  const relative = useMemo(() => new Intl.RelativeTimeFormat(locale), [locale])
  const [projects, setProjects] = useState<readonly ProjectSummary[]>([])
  const [projectsLoaded, setProjectsLoaded] = useState(false)
  const [projectProblem, setProjectProblem] = useState<string>()
  const [allSessions, setAllSessions] = useState<readonly SessionSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [problem, setProblem] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actionProblem, setActionProblem] = useState<string>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    let cancelled = false
    if (!ready) { setLoading(true); return }
    setLoading(true); setAllSessions([]); setProblem(undefined); setProjectProblem(undefined)
    void (async () => {
      let projects: readonly ProjectSummary[]
      try {
        projects = await client.get<ProjectSummary[]>('listProjects', {})
        if (cancelled) return
        setProjects(projects); setProjectsLoaded(true)
        onProjectsLoaded?.(projects)
      } catch (error) {
        if (!cancelled) { setProjectProblem(error instanceof Error ? error.message : String(error)); setProjectsLoaded(false); setLoading(false) }
        return
      }
      const rows: SessionSummary[] = []
      const errors: string[] = []
      let index = 0
      await Promise.all(Array.from({ length: Math.min(4, projects.length) }, async () => {
        while (!cancelled && index < projects.length) {
          const project = projects[index++]!
          try { rows.push(...await client.get<SessionSummary[]>('listSessions', { projectId: project.projectId })) }
          catch (error) { errors.push(error instanceof Error ? error.message : String(error)) }
        }
      }))
      if (cancelled) return
      setAllSessions([...new Map(rows.map(row => [row.sessionId, row])).values()]
        .filter(row => row.kind !== 'pty' && !row.archivedAt)
        .sort((a, b) => activityTime(b) - activityTime(a) || a.sessionId.localeCompare(b.sessionId)))
      setProblem(errors.length ? errors[0] : undefined)
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [client, knownProjects, onProjectsLoaded, ready, retry])
  const act = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setActionProblem(undefined)
    try { await action() }
    catch (error) { setActionProblem(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const formal = projects.filter(project => !project.temporary)
  const recent = allSessions
  const remoteGroups = new Map<string, { connectionId: string; root: string; session?: SessionSummary; count: number }>()
  // The first visible conversation per project is already the most recent one.
  const projectActivity = new Map<string, { iso: string; label: string }>()
  const today = new Date(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).toDateString()
  for (const session of allSessions) {
    if (!projectActivity.has(session.projectId)) {
      const iso = activity(session)
      const label = new Date(iso).toDateString() === yesterday ? t("昨天") : resumeTime(session, now, relative)
      projectActivity.set(session.projectId, { iso, label })
    }
    if (!session.remote) continue
    const { connectionId, projectPath, cwd } = session.remote
    const root = projectPath ?? cwd
    const key = JSON.stringify([connectionId, root])
    const existing = remoteGroups.get(key)
    // A cd-only conversation stays in recent chats. It must not take over an
    // explicitly selected project's card or inflate its conversation count.
    if (existing?.session?.remote?.projectPath && !projectPath) continue
    if (existing && !!existing.session?.remote?.projectPath === !!projectPath) existing.count++
    else remoteGroups.set(key, { connectionId, root, session, count: 1 })
  }
  if (onNewRemoteSession) {
    for (const connection of connections) for (const project of connection.projects ?? []) {
      const key = JSON.stringify([connection.id, project.path])
      if (!remoteGroups.get(key)?.session?.remote?.projectPath) {
        remoteGroups.set(key, { connectionId: connection.id, root: project.path, count: 0 })
      }
    }
  }
  const projectById = useMemo(() => new Map(projects.map(project => [project.projectId, project])), [projects])
  const hues = useMemo(() => projectHues(projects), [projects])
  const days = useMemo(() => sessionDays(recent.slice(1), now, locale), [recent, now, locale])
  const sessionProject = (session: SessionSummary) => projectById.get(session.projectId)
  const issues = useContext(FolderIssues)
  const sessionTitle = (session: SessionSummary) => {
    const { remote } = session
    const path = remote ? remote.projectPath ?? remote.cwd : sessionProject(session)?.workspace
    const issue = issues.find(row => row.path === path && row.connectionId === remote?.connectionId)
    return <strong title={title(session)} data-folder-issue={issue?.reason}>{title(session)}</strong>
  }
  const context = (session: SessionSummary) => {
    const project = sessionProject(session)
    return session.remote?.label ?? (project && !project.temporary ? project.name : t("普通对话"))
  }
  const latest = recent[0]
  const title = (session: SessionSummary) => session.title?.trim() || t("新会话")
  return <main className="app-home" aria-label={t("首页")}><div className="app-home-content">
    <div className="app-home-hero">
      <div className="app-home-brand"><img src={rpIcon} alt="" /><div><h1>DAWN Science</h1><p>{t("让想法，在研究中生长。")}</p></div></div>
      <div className="app-home-entry">
      <div className="app-home-modes" role="group" aria-label={t("工作模式")}>
        <Button variant="ghost" size="sm" aria-pressed={workspaceMode === 'conversation'} disabled={busy} onClick={() => void act(async () => onEnterMode('conversation'))}><对话描边图标 />{t("会话模式")}</Button>
        <Button variant="ghost" size="sm" aria-pressed={workspaceMode === 'terminal'} disabled={!ready || busy} onClick={() => void act(async () => onEnterMode('terminal'))}><终端图标 />{t("终端模式")}</Button>
        {window.literatureHost && <Button variant="ghost" size="sm" disabled={busy} data-tooltip={t("在独立窗口打开文献模式")}
          onClick={() => void act(async () => window.literatureHost!.open())}><LiteratureIcon/>{t("文献模式")}</Button>}
      </div>
      <div className="app-home-actions">
        <Button variant="secondary" size="action" disabled={busy} onClick={onNewChat}><对话描边图标 />{t("新建对话")}</Button>
        <Button variant="secondary" size="action" disabled={!ready || busy} onClick={() => void act(onChooseProject)}><文件夹描边图标 />{t("打开项目")}</Button>
        {onCreateProject ? <Button variant="secondary" size="action" disabled={!ready || busy} onClick={onCreateProject}><加号图标 />{t("新建项目")}</Button> : null}
        <Button variant="secondary" size="action" disabled={!ready || busy} onClick={onEnterWorkbench}><概览图标 />{t("进入工作台")}</Button>
      </div>
      </div>
    </div>
    {actionProblem ? <p className="caveat" role="alert">{actionProblem}</p> : null}
    <div className="app-home-columns">
      <section aria-labelledby="app-home-projects">
        <h2 id="app-home-projects" className="app-home-section-heading"><span className="app-home-section-icon"><文件夹描边图标 /></span>{t("项目")}{projectsLoaded && !projectProblem ? <span className="app-home-count" aria-hidden="true">{formal.length + (!loading ? remoteGroups.size : 0)}</span> : null}</h2>
        {projectProblem ? <div className="app-home-problem" role="alert"><p>{t("项目列表读取失败，请重试。")}</p><p className="hint">{projectProblem}</p><Button variant="text" size="inline" onClick={() => setRetry(value => value + 1)}>{t("重试")}</Button></div> : !ready || !projectsLoaded ? <p role="status" className="hint">{t("正在连接…")}</p> : formal.length ? <ButtonHints className="app-home-list" active={!busy}>{[true, false].map(favorite => {
          const group = formal.filter(project => !!project.favorite === favorite)
          if (!group.length) return null
          const label = favorite ? t("已收藏") : formal.some(project => project.favorite) ? t("其他项目") : t("本地项目")
          return <div key={String(favorite)} role="group" aria-label={label} className="app-home-project-group">
            <h3>{label}</h3>
            {group.map(project => <HomeProjectCard key={project.projectId} project={project} busy={busy}
              hue={hues.get(project.projectId)} last={projectActivity.get(project.projectId)}
              onOpen={() => onOpenProject(project)}
              onFavorite={onToggleFavorite && (() => void act(() => onToggleFavorite(project)))}
              onEdit={onEditProject && (() => onEditProject(project))}
              onRemove={onRemoveProject && (() => void act(() => onRemoveProject(project.projectId)))}
            />)}
          </div>
        })}</ButtonHints> : <p className="hint">{t("还没有项目，打开一个文件夹即可开始。")}</p>}
        {!loading && remoteGroups.size ? <div role="group" aria-label={t("远程工作区")} className="app-home-project-group app-home-remotes">
          <h3>{t("远程工作区")}</h3>
          {[...remoteGroups].map(([key, { connectionId, root, session, count }]) => {
            const connection = connections.find(row => row.id === connectionId)
            const host = connection?.host.includes(':') && !connection.host.startsWith('[') ? `[${connection.host}]` : connection?.host
            const address = connection
              ? connection.port === 22 ? `${connection.username}@${host}:${root}` : `ssh://${connection.username}@${host}:${connection.port}${root}`
              : `${tf("服务器配置不可用：{0}", session?.remote?.label ?? connectionId)} · ${root}`
            const owner = session && sessionProject(session)
            const folder = !session || session.remote?.projectPath ? connection?.projects?.find(p => p.path === root) : undefined
            const name = folder?.name ?? (owner && !owner.temporary ? owner.name : root.split('/').filter(Boolean).at(-1) ?? '/')
            return <Button key={key} variant="ghost" size="card" className="app-home-project app-home-remote-card" disabled={busy} onClick={() => void act(() => session ? onOpenSession(session) : onNewRemoteSession!(connectionId, root))}>
              <span className="app-home-folder" data-hue={(session && hues.get(session.projectId)) ?? 色号(connectionId)}><服务器图标 /></span><span className="app-home-details"><strong>{name}</strong><span className="app-home-path" title={address}>{address}</span><span className="hint"><span className="app-home-session-count">{sessionCount(count)}</span> <FolderBadge path={root} connectionId={connectionId}/> · {session ? t("继续远程会话") : t("开始对话")}</span></span><返回图标 className="app-home-forward" />
            </Button>
          })}
        </div> : null}
      </section>
      <section aria-labelledby="app-home-sessions" aria-busy={loading}>
        <h2 id="app-home-sessions" className="app-home-section-heading"><span className="app-home-section-icon"><对话描边图标 /></span>{t("最近会话")}{!loading ? <span className="app-home-count" aria-hidden="true">{recent.length}</span> : null}</h2>
        {loading ? <p role="status" className="hint">{t("正在读取最近会话…")}</p> : null}
        {problem ? <div className="app-home-problem" role="alert"><p>{t("部分会话未能读取，请重试。")}</p><p className="hint">{problem}</p><Button variant="text" size="inline" onClick={() => setRetry(value => value + 1)}>{t("重试")}</Button></div> : null}
        {!loading && projectsLoaded && !recent.length && !problem ? <p className="hint">{t("还没有会话，开始一段新对话吧。")}</p> : null}
        {!loading && latest ? <div className="app-home-history">
          <Button variant="ghost" size="card" className="app-home-session app-home-resume" disabled={busy} onClick={() => void act(() => onOpenSession(latest))}>
            {contours}
            <span className="app-home-resume-label"><时钟描边图标 />{t("继续上次会话")}</span>
            {sessionTitle(latest)}
            <span className="app-home-resume-meta"><span title={context(latest)}>{context(latest)}</span> · <time dateTime={activity(latest)}>{resumeTime(latest, now, relative)}</time></span>
            <span className="app-home-continue">{t("继续")}<上箭头图标 /></span>
          </Button>
          {days.map(([day, rows]) =>
            <div key={day} className="app-home-day" role="group" aria-label={day}>
              <h3>{day}</h3>
              {rows.map(({ session, time }) =>
                <Button key={session.sessionId} variant="ghost" size="list-item" className="app-home-session app-home-history-row" disabled={busy} onClick={() => void act(() => onOpenSession(session))}>
                  {sessionTitle(session)}
                  <span className="app-home-context" data-hue={hues.get(session.projectId) ?? (session.remote ? 色号(session.remote.connectionId) : undefined)}>
                    <span title={context(session)}>{context(session)}</span>
                  </span>
                  <time dateTime={activity(session)}>{time}</time>
                </Button>
              )}
            </div>
          )}
        </div> : null}
      </section>
    </div>
    <p className="app-home-hint hint">{!formal.length ? t("新建对话即可开始，不必先创建项目或配置本地环境。") : null}</p>
    </div>
  </main>
}

export function HomeButton({ onClick }: { onClick: () => void }) {
  return <Button variant="ghost" size="icon" className="home-button" aria-label={t("首页")} data-tooltip={t("返回首页")} onClick={onClick}><返回图标 /></Button>
}
