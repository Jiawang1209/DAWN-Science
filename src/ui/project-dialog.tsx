import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ProjectSummary, RemoteConnection } from '../protocol/index.js'
import { validProjectFolderName } from '../protocol/index.js'
import type { WorkbenchClient } from './client.js'
import { Button, Field } from './primitives.js'
import { LayoutNotes } from './analysis-layout-dialog.js'
import { 科研目录 } from '../policy/science-layout.js'
import { 关闭图标, 文件夹图标, 文件夹描边图标, 新增文件夹图标, 勾图标, 下拉图标, 服务器描边图标, 电脑图标 } from './icons.js'
import { t, tf } from './i18n/index.js'
import { RemoteProjectDialog } from './remote-project-dialog.js'

export interface ProjectDialogProps {
  client: Pick<WorkbenchClient, 'get' | 'pickDirectory'>
  project?: ProjectSummary | undefined
  serverProject?: {
    name: string; description?: string | undefined; workspace: string; label: string
    save: (name: string, description: string) => Promise<void>
  } | undefined
  defaultParent?: string | undefined
  creation?: {
    task: boolean
    connections: readonly RemoteConnection[]
    initialServer?: string | undefined
    addedServer?: string | undefined
    unavailable?: string | undefined
    onAddServer: () => void
    onLocalTask: (workspace?: string) => Promise<void>
    onRemote: (server: RemoteConnection, path: string | undefined, scienceLayout: boolean, description: string) => Promise<void>
  } | undefined
  onSaved: (project: ProjectSummary) => void
  onClose: () => void
}

export function ProjectDialog({ client, project: localProject, serverProject, defaultParent, creation, onSaved, onClose }: ProjectDialogProps) {
  const project = serverProject ?? localProject
  const dialog = useRef<HTMLDialogElement>(null)
  const busyRef = useRef(false), live = useRef(true)
  const [name, setName] = useState(project?.name ?? '')
  const task = !!creation?.task
  const [parent, setParent] = useState(task ? '' : defaultParent ?? '')
  const [remote, setRemote] = useState(!!creation?.initialServer)
  const [serverId, setServerId] = useState(creation?.initialServer ?? (creation?.connections.length === 1 ? creation.connections[0]?.id : undefined))
  const [remotePath, setRemotePath] = useState('')
  const [picker, setPicker] = useState<{connectionId: string; label: string; start: string}>()
  const server = creation?.connections.find(row => row.id === serverId)
  const location = remote ? remotePath : parent
  const selectServer = (id: string) => {
    setServerId(id)
    setRemotePath('')
    setProblem(undefined)
  }
  useEffect(() => {
    if (creation?.addedServer) selectServer(creation.addedServer)
  }, [creation?.addedServer])
  const [description, setDescription] = useState(project?.description ?? '')
  const [scienceLayout, setScienceLayout] = useState(false)
  const [showScienceLayout, setShowScienceLayout] = useState(false)
  const sciencePreviewId = useId()
  const scienceButton = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false), [picking, setPicking] = useState(false)
  const [problem, setProblem] = useState<string>()
  useEffect(() => {
    live.current = true
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    const node = dialog.current
    node?.showModal()
    node?.querySelector<HTMLInputElement>('input')?.focus()
    return () => { live.current = false; node?.close(); if (opener?.isConnected) opener.focus() }
  }, [])
  const connected = async (connection: RemoteConnection) => {
    if (connection.state.kind === 'ready' && connection.home) return connection
    return client.get<RemoteConnection>('connectRemote', { id: connection.id })
  }
  const choose = async () => {
    if (busyRef.current || picking) return
    setPicking(true); setProblem(undefined)
    try {
      if (remote) {
        if (!server) return
        const current = await connected(server)
        if (!current.home) throw new Error(tf("问不出 {0} 上的家目录，没法决定从哪儿开始", current.label))
        if (live.current) setPicker({connectionId: current.id, label: current.label, start: remotePath || current.home})
      } else {
        const path = await client.pickDirectory(parent || defaultParent)
        if (live.current && path) setParent(path)
      }
    } catch (error) { if (live.current) setProblem(error instanceof Error ? error.message : String(error)) }
    finally { if (live.current) setPicking(false) }
  }
  const save = async () => {
    if (busyRef.current || picking || picker) return
    const trimmed = name.trim()
    if (!task && (!trimmed || (!project && !validProjectFolderName(trimmed)))) { setProblem(t("项目名称必须是有效的单个文件夹名称")); return }
    if (!project && !remote && (!task || parent.trim()) && !/^(\/|[A-Za-z]:[\\/])/.test(parent.trim())) { setProblem(t("请选择保存位置或粘贴绝对路径。")); return }
    busyRef.current = true; setBusy(true); setProblem(undefined)
    try {
      if (serverProject) {
        await serverProject.save(trimmed, description.trim())
      } else if (remote && creation) {
        if (!server || creation.unavailable) return
        let path = remotePath || undefined
        if (!task) {
          const current = await connected(server)
          const root = path || current.home
          if (!root) throw new Error(tf("问不出 {0} 上的家目录，没法决定从哪儿开始", current.label))
          await client.get('createBrowserDirectory', {connectionId: server.id, path: root, name: trimmed})
          path = root.replace(/\/$/, '') + '/' + trimmed
        }
        try { await creation.onRemote(server, path, !task && scienceLayout, task ? '' : description.trim()) }
        catch (error) {
          if (!task && path) throw new Error(tf("已创建 {0}，但会话未能打开。请从「新建任务」选择该文件夹。{1}", path, error instanceof Error ? error.message : String(error)))
          throw error
        }
      } else if (task && creation) {
        await creation.onLocalTask(parent.trim() || undefined)
      } else {
        const saved = localProject
          ? await client.get<ProjectSummary>('updateProject', { projectId: localProject.projectId, name: trimmed, description: description.trim() })
          : await client.get<ProjectSummary>('createProject', { name: trimmed, parentDirectory: parent.trim(), description: description.trim(), scienceLayout })
        if (live.current) onSaved(saved)
      }
    } catch (error) { if (live.current) setProblem(error instanceof Error ? error.message : String(error)) }
    finally { busyRef.current = false; if (live.current) setBusy(false) }
  }
  const root = remote ? remotePath || server?.home : parent.trim()
  const target = project?.workspace ?? (root && name.trim() ? `${root.replace(/[\\/]$/, '')}${!remote && root.includes('\\') ? '\\' : '/'}${name.trim()}` : '')
  const unavailable = remote && (!server || !!creation?.unavailable)
  return createPortal(<dialog ref={dialog} className="project-dialog" aria-labelledby="project-dialog-title" onCancel={event => { event.preventDefault(); if (event.target === event.currentTarget && !busyRef.current && !picking && !picker) onClose() }}>
    <header><h2 id="project-dialog-title">{project ? t("项目设置") : task ? t("新建任务") : t("新建项目")}</h2><Button variant="ghost" size="icon" aria-label={t("关闭弹窗")} disabled={busy || picking} onClick={onClose}><关闭图标 /></Button></header>
    <form onSubmit={event => { event.preventDefault(); void save() }}>
      <div className="project-dialog-scroll">
      <fieldset disabled={busy || picking}>
        {creation && <div className="project-location" role="group" aria-label={t("项目位置")}>
          <Button size="sm" variant="ghost" aria-pressed={!remote} onClick={() => { setRemote(false); setProblem(undefined) }}>
            <电脑图标 />{t("本地项目")}
          </Button>
          <Button size="sm" variant="ghost" aria-pressed={remote} onClick={() => { setRemote(true); setProblem(undefined) }}>
            <服务器描边图标 />{t("服务器项目")}
          </Button>
        </div>}
        {remote && creation && <Field id="project-server" label={t("服务器")}>
          <div className="project-folder-row">
            <select id="project-server" className="control" value={server?.id ?? ''} onChange={e => selectServer(e.target.value)}>
              <option value="" disabled>{t("选择服务器")}</option>
              {creation.connections.map(c => <option key={c.id} value={c.id}>{c.label}{c.label !== c.username + '@' + c.host ? ' · ' + c.username + '@' + c.host : ''}{c.port === 22 ? '' : ':' + c.port}</option>)}
            </select>
            <Button variant="outline" size="sm" onClick={creation.onAddServer}>{t("添加服务器")}</Button>
          </div>
          {creation.unavailable && <p className="field-error" role="alert">{creation.unavailable}</p>}
        </Field>}
        {serverProject && <div className="remote-project-server"><服务器描边图标 /><span>{serverProject.label}</span></div>}
        {!task && <Field id="project-name" label={t("项目名称")}>
          <input id="project-name" className="control" value={name} maxLength={120} autoComplete="off" placeholder={t("例如：植物基因组分析")} onChange={event => setName(event.target.value)} /></Field>}
        {project ? <div className="field"><span className="field-label">{t("项目目录")}</span><p className="project-target">{project.workspace}</p><p className="field-hint">{t("修改名称只改变显示名称，不会重命名文件夹。")}</p></div> : <Field id="project-parent" label={task ? t("项目文件夹（可选）") : t("保存位置")}>
          <div className="project-folder-row">
            <input id="project-parent" className="control" value={location} readOnly={remote} disabled={remote && !server}
              placeholder={remote ? server?.home || t("家目录") : task ? t("默认工作目录") : t("选择文件夹，或粘贴绝对路径")}
              onChange={event => { if (!remote) setParent(event.target.value) }} />
            <Button variant="outline" size="sm" disabled={remote && !server} onClick={() => void choose()}><文件夹图标 />{t("选择文件夹")}</Button>
          </div>
          {remote && (remotePath
            ? <Button variant="text" size="inline" className="project-reset" onClick={() => { setRemotePath(''); setProblem(undefined) }}>{t("使用家目录")}</Button>
            : <p className="field-hint">{task ? t("可选择或新建文件夹，留空时使用服务器家目录。") : t("默认在服务器家目录下新建项目文件夹。")}</p>)}
          {task && !remote && <p className="field-hint">{t("不选文件夹时，开始普通对话。")}</p>}
          {target && !task ? <p className="project-target" aria-live="polite">{t("将创建")} <span>{target}</span></p> : null}
        </Field>}
        {!task && <Field id="project-description" label={t("项目说明（可选）")} hint={t("方便自己识别项目，不会发送给 AI。") }>
          <textarea id="project-description" className="control" rows={2} maxLength={4000} value={description} placeholder={t("记录这个项目要做什么")} onChange={event => setDescription(event.target.value)} /></Field>}
        {!task && !project ? <div>
          <Button ref={scienceButton} variant="outline" size="sm" className="project-science-trigger"
            aria-pressed={scienceLayout} aria-expanded={showScienceLayout} aria-controls={sciencePreviewId}
            onClick={() => {
              if (!scienceLayout) { setScienceLayout(true); setShowScienceLayout(true) }
              else setShowScienceLayout(value => !value)
            }}>
            {scienceLayout ? <勾图标 /> : <新增文件夹图标 />}
            {scienceLayout ? t("已选择数据分析项目") : t("数据分析项目")}
            <下拉图标 className={showScienceLayout ? "project-science-chevron expanded" : "project-science-chevron"} />
          </Button>
          <section id={sciencePreviewId} className="project-science-preview" role="region" aria-label={t("科研目录预览")} hidden={!showScienceLayout}>
            <div className="project-science-preview-head"><span>{t("创建以下目录和说明文件")}</span>
              <Button variant="text" size="inline" onClick={() => { setScienceLayout(false); setShowScienceLayout(false); scienceButton.current?.focus() }}>{t("取消添加")}</Button>
            </div>
            <dl className="project-science-tree">{[
              { folder: 'data', detail: t("原始数据与处理后数据") },
              { folder: 'analysis', detail: t("可复现的分析脚本") },
              { folder: 'results', detail: t("图形、统计表与分析报告") },
            ].map(({ folder, detail }) => {
              const paths = 科研目录.filter(path => path === folder || path.startsWith(folder + '/'))
              return <div className="project-science-tree-row" key={folder}>
                <dt data-path={paths.some(path => path === folder) ? folder : undefined}><文件夹描边图标 />{folder}/</dt>
                <dd>{paths.some(path => path.includes('/')) ? <div className="project-science-children">{paths.map((path, index) => <span key={path} data-path={path}>{index ? ' · ' : ''}{path.slice(folder.length + 1)}/</span>)}</div> : null}
                  <div className="project-science-detail">{detail}</div></dd>
              </div>
            })}</dl>
            <LayoutNotes remote={remote} />
            {!remote && <p className="field-hint">{t("点击「生成报告」时更新 README、分步报告与总报告。")}</p>}
          </section>
          {!showScienceLayout ? <p className="field-hint project-science-hint">{scienceLayout ? t("将添加分析目录、README.md 和 AGENTS.md。") : t("可选。也可以稍后在项目菜单中选择「项目文件夹」。")}</p> : null}
        </div> : null}
      </fieldset>
      </div>
      {problem ? <p className="field-error" role="alert">{problem}</p> : null}
      <div className="project-dialog-actions"><Button variant="outline" size="sm" disabled={busy || picking} onClick={onClose}>{t("取消")}</Button><Button variant="primary" size="sm" type="submit" disabled={busy || picking || unavailable}>{busy ? t("正在保存…") : project ? t("保存设置") : task ? t("开始对话") : t("创建项目")}</Button></div>
    </form>
    {picker && <RemoteProjectDialog client={client} target={{...picker, purpose: task ? "project" : "parent"}}
      onClose={() => setPicker(undefined)}
      onSaved={async path => { setRemotePath(path); setPicker(undefined) }} />}
  </dialog>, document.body)
}
