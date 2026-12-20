import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { validProjectFolderName } from "../protocol/project-name.js"
import { Button, Field } from "./primitives.js"
import { 新增文件夹图标, 关闭图标 } from "./icons.js"
import { t } from "./i18n/index.js"

export function NewFolder({ path, machine, create, unavailable, showLabel }: {
  showLabel?: boolean
  path: string
  machine: string
  create: (path: string, name: string) => Promise<void>
  unavailable?: string | undefined
}) {
  const [open, setOpen] = useState(false)
  const label = t("新建文件夹")
  return <>
    <Button variant={showLabel ? "outline" : "ghost"} size={showLabel ? "sm" : "icon"} aria-label={label} data-tooltip={unavailable || label}
      aria-disabled={!!unavailable} aria-haspopup="dialog" onClick={() => { if (!unavailable) setOpen(true) }}>
      <新增文件夹图标 />{showLabel && label}
    </Button>
    {open && <FolderDialog machine={machine} path={path} create={create} close={() => setOpen(false)} />}
  </>
}

function FolderDialog({ path, machine, create, close }: {
  path: string
  machine: string
  create: (path: string, name: string) => Promise<void>
  close: () => void
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    node.querySelector("input")?.focus()
    return () => node.close()
  }, [])
  return createPortal(<dialog className="project-dialog folder-dialog" ref={dialog} aria-labelledby={id}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <header><h2 id={id}>{t("新建文件夹")}</h2>
      <Button variant="ghost" size="icon" disabled={busy} aria-label={t("关闭弹窗")} onClick={close}><关闭图标 /></Button>
    </header>
    <form onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      if (!validProjectFolderName(name)) { setError(t("请输入有效的单个文件夹名称")); return }
      setBusy(true)
      try { await create(path, name); close() }
      catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) }
    }}>
      <div className="project-dialog-scroll">
        <Field id={id + "-name"} label={t("文件夹名称")}>
          <input id={id + "-name"} className="control" value={name} disabled={busy}
            onChange={e => { setName(e.target.value); setError("") }} />
        </Field>
        <p className="project-target">{machine} · {path}</p>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="project-dialog-actions">
        <Button variant="outline" size="sm" disabled={busy} onClick={close}>{t("取消")}</Button>
        <Button variant="primary" size="sm" type="submit" disabled={busy || !name.trim()}>{t("创建文件夹")}</Button>
      </div>
    </form>
  </dialog>, document.body)
}
