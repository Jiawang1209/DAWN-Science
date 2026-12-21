import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { RemoteConnection, SessionSummary } from "../protocol/index.js"
import type { WorkbenchClient } from "./client.js"
import { Button } from "./primitives.js"
import { 上箭头图标, 关闭图标, 文件夹图标, 服务器描边图标, 返回图标 } from "./icons.js"
import { t, tf } from "./i18n/index.js"
import { NewFolder } from "./new-folder.js"
import { useDirectoryNavigation, type BrowserDirectory } from "./state/file-navigation.js"
import { 在组词 } from "./ime.js"

export type RemoteProjectTarget = NonNullable<SessionSummary["remote"]> & {
  sessionId: string
  start: string
  preview: boolean
  newSessionAgent?: string
}

export function RemoteProjectDialog({ client, target, onClose, onSaved }: {
  client: Pick<WorkbenchClient, "get">
  target: RemoteProjectTarget | {
    purpose: "project" | "parent" | "relocate"
    previous?: string
    connectionId: string
    label: string
    start: string
  }
  onClose: () => void
  onSaved: (path: string, preview: boolean) => Promise<void>
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const { connectionId, label, start } = target
  const selection = "purpose" in target ? target.purpose : undefined
  const active = "sessionId" in target ? target : undefined
  const { projectPath, newSessionAgent } = active ?? {}
  const [draft, setDraft] = useState(start)
  const [preview, setPreview] = useState(active?.preview ?? false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const navigation = useDirectoryNavigation({
    identity: active?.sessionId ?? connectionId, enabled: true, initialPath: start, homePath: start,
    readDirectory: path => client.get<BrowserDirectory>("browseDirectory", { connectionId, path, initialPath: path }),
    onDirectory: path => { setDraft(path); setError("") },
  })
  const { directory, busy, navigate } = navigation
  const folders = directory?.entries.filter(e => e.kind === "dir") ?? []
  const path = directory?.path
  const checked = !!path && draft === path && !busy && !navigation.error
  const canSelect = checked && (selection === "parent" || path !== "/") && !saving
  const go = () => {
    if (!draft.startsWith("/")) { setError(t("请输入服务器上的绝对路径")); return }
    void navigate(draft)
  }
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  const save = async () => {
    if (!canSelect) return
    setSaving(true)
    try {
      await onSaved(path, preview)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setSaving(false)
    }
  }
  return createPortal(<dialog ref={dialog} className="project-dialog remote-project-dialog" aria-labelledby={id}
    onCancel={e => { e.preventDefault(); if (e.target === e.currentTarget && !saving) onClose() }}>
    <header><h2 id={id}>{selection==="relocate"?t("重新定位项目文件夹"):selection === "parent" ? t("选择保存位置") : selection ? t("选择项目文件夹") : t("设置项目文件夹")}</h2>
      <Button variant="ghost" size="icon" aria-label={t("关闭弹窗")} disabled={saving} onClick={onClose}><关闭图标 /></Button>
    </header>
    <div className="project-dialog-scroll">
      <div className="remote-project-server"><服务器描边图标 /><span>{label}</span></div>
      <div className="project-folder-row">
        <Button variant="ghost" size="icon" aria-label={t("上一级")} disabled={saving || busy || !directory?.parentPath}
          onClick={() => directory?.parentPath && void navigate(directory.parentPath)}><上箭头图标 /></Button>
        <input className="control" aria-label={t("服务器目录路径")} value={draft} disabled={saving || busy}
          onChange={e => { setDraft(e.target.value); setError("") }}
          onKeyDown={e => { if (e.key === "Enter" && !在组词(e)) { e.preventDefault(); go() } }} />
        <Button variant="outline" size="sm" disabled={saving || busy || !draft} onClick={go}>{t("打开路径")}</Button>
        <NewFolder showLabel={!!selection} key={path} path={path ?? ""} machine={label} unavailable={!checked || saving ? t("请先前往目标目录") : undefined}
          create={async (parent, name) => {
            await client.get("createBrowserDirectory", { connectionId, path: parent, name })
            await navigate(parent.replace(/\/$/, "") + "/" + name)
          }} />
      </div>
      <div className="remote-project-folders" key={path} aria-busy={busy}>
        {busy ? <p className="hint" role="status">{t("正在读目录")}</p> :
          folders.map(folder => <Button key={folder.name} variant="ghost" size="sm" disabled={saving}
            onClick={() => void navigate(path!.replace(/\/$/, "") + "/" + folder.name)}>
            <文件夹图标 /><span>{folder.name}</span><返回图标 />
          </Button>)}
        {!busy && directory && !folders.length && <p className="hint">{t("这里没有子文件夹")}</p>}
      </div>
      {"previous" in target && target.previous && <p className="field-hint">{tf("当前项目：{0}",target.previous)}<br/>{t("将重新关联此项目的全部会话和分析结果，磁盘上的文件保持原样。")}</p>}
      {active && <>
      {projectPath && <p className="project-target">{tf("当前项目：{0}", projectPath)}</p>}
      <p className="field-hint">{newSessionAgent
        ? t("此适配器需要在所选文件夹新开会话，原会话保持不变。")
        : t("仅切换本会话的工作目录。已启动的内核保持原目录。")}</p>
      <label className="remote-project-preview">
        <input type="checkbox" checked={preview} disabled={saving}
        onChange={e => setPreview(e.target.checked)} />{t("设置后预览要补齐的分析目录")}</label>
      </>}
      {checked && selection !== "parent" && path === "/" && <p className="field-hint">{t("请选择服务器根目录以外的有效文件夹")}</p>}
      {!busy && path && draft !== path && <p className="field-hint">{t("请先前往目标目录")}</p>}
      {(error || navigation.error) && <p className="field-error" role="alert">{error || navigation.error}</p>}
    </div>
    <div className="project-dialog-actions">
      <Button variant="outline" size="sm" disabled={saving} onClick={onClose}>{t("取消")}</Button>
      <Button variant="primary" size="sm" disabled={!canSelect} onClick={() => void save()}>
        {selection==="relocate"?t("重新定位"):selection ? t("选择此文件夹") : newSessionAgent ? t("在这里新开会话") : preview ? t("设置并预览") : t("设为项目文件夹")}
      </Button>
    </div>
  </dialog>, document.body)
}


// An existing project can be selected with no SSH connection. Only browsing needs the server.
export function FileRemoteSessionDialog({ client, session, server, onClose, onSaved }: {
  client: Pick<WorkbenchClient, "get">
  session: SessionSummary
  server: RemoteConnection
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const current = session.remote?.projectPath ?? ""
  const [path, setPath] = useState(current)
  const [start, setStart] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const folders = server.projects ?? []
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  const browse = async () => {
    setBusy(true)
    setError("")
    try {
      const connection = server.state.kind === "ready" && server.home ? server
        : await client.get<RemoteConnection>("connectRemote", { id: server.id })
      const root = path || connection.home
      if (!root) throw new Error(tf("问不出 {0} 上的家目录，没法决定从哪儿开始", server.label))
      setStart(root)
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }
  const save = async () => {
    if (busy || path === current) return
    setBusy(true)
    try {
      await client.get("assignRemoteProject", { sessionId: session.sessionId, connectionId: server.id, path: path || null, expectedProject: current || null })
      await onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }
  return createPortal(<dialog ref={dialog} className="project-dialog" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); if (event.target === event.currentTarget && !busy && !start) onClose() }}>
    <header><h2 id={heading}>{t("归入项目文件夹")}</h2>
      <Button variant="ghost" size="icon" aria-label={t("关闭弹窗")} disabled={busy} onClick={onClose}><关闭图标 /></Button>
    </header>
    <div className="project-dialog-scroll">
      <div className="remote-project-server"><服务器描边图标 /><span>{server.label} · {session.title || t("新对话")}</span></div>
      <div className="project-folder-row">
        <select className="control" aria-label={t("项目文件夹")} disabled={busy} value={path}
          onChange={e => { setPath(e.target.value); setError("") }}>
          <option value="">{t("不归入项目")}</option>
          {folders.map(p => <option key={p.path} value={p.path}>{p.name ? p.name + " · " : ""}{p.path}</option>)}
          {path && !folders.some(p => p.path === path) && <option value={path}>{path}</option>}
        </select>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void browse()}><文件夹图标 />{t("选择文件夹")}</Button>
      </div>
      <p className="field-hint">{t("只更改会话归属，保留当前工作目录和原有文件。")}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
    <div className="project-dialog-actions">
      <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>{t("取消")}</Button>
      <Button variant="primary" size="sm" disabled={busy || current === path} onClick={() => void save()}>{t("确认归类")}</Button>
    </div>
    {start && <RemoteProjectDialog client={client} target={{ connectionId: server.id, label: server.label, start, purpose: "project" }}
      onSaved={async next => { setStart(undefined); setPath(next) }} onClose={() => setStart(undefined)} />}
  </dialog>, document.body)
}
