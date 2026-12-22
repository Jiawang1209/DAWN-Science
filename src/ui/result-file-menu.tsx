import { useEffect, useState, type MouseEvent, type ReactNode } from "react"
import type { BrowserDirectory } from "./state/file-navigation.js"
import type { FigureMenuProps } from "./figure-menu.js"
import type { ManageEntry } from "./file-dock-actions.js"
import { $fileClipboard, FileOperationItems } from "./file-operation-items.js"
import { absoluteFilePath, isAbsoluteFilePath } from "./file-navigation.js"
import { resultRelative } from "./result-locations.js"
import { FolderDialog } from "./new-folder.js"
import { SessionMenu } from "./session-menu-items.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

export type ResultFileActions = {
  root: string
  scope: string
  machine: string
  remote: boolean
  directory?: (path: string) => Promise<BrowserDirectory>
  manage: ManageEntry
  remove?: ((absolute: string, done: () => void) => void) | undefined
  insert: (absolute: string) => void
  notify: (message: string) => void
}
type Selection = {
  target: HTMLElement
  top: number
  left: number
  path: string
  attach: (() => void) | undefined
}

export function useResultFileMenu(
  actions: ResultFileActions | undefined,
  locate: (path: string) => void,
  download: ((path: string) => void) | undefined,
  // Commands that mutate the source require a consumer that tracks path changes.
  changed?: (path: string, next?: string) => void,
) {
  const [selection, setSelection] = useState<Selection>()
  const [rename, setRename] = useState<string>()
  useEffect(() => {
    setSelection(undefined)
    setRename(undefined)
  }, [actions?.scope, actions?.root])
  const close = () => setSelection(undefined)
  const available = (path: string) => actions && resultRelative(actions.root, path)
  const bind = (path: string, attach?: () => void): FigureMenuProps => {
    if (!available(path)) return {}
    return {
      "aria-haspopup": "menu",
      onContextMenu: (e: MouseEvent<HTMLElement>) => {
        e.preventDefault()
        e.stopPropagation()
        setSelection({ path, attach, target: e.currentTarget, left: e.clientX, top: e.clientY })
      },
      onKeyDown: (e) => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return
        e.preventDefault()
        e.stopPropagation()
        const { left, bottom } = e.currentTarget.getBoundingClientRect()
        setSelection({ path, attach, target: e.currentTarget, left, top: bottom })
      },
    }
  }
  const more = (path: string, attach?: () => void, preview = false, icon: ReactNode = "⋯") =>
    available(path) ? (
      <Button
        className="result-file-more"
        size="icon"
        variant="ghost"
        data-tooltip={t("文件操作")}
        aria-haspopup="menu"
        aria-label={preview ? t("文件操作") : tf("文件操作：{0}", path)}
        aria-expanded={selection?.path === path}
        onClick={(e) => {
          const target = e.currentTarget
          const { left, bottom } = target.getBoundingClientRect()
          setSelection({ path, attach, target, left, top: bottom })
        }}
      >
        {icon}
      </Button>
    ) : null
  function menu() {
    if (!actions || !selection) return null
    const { remove } = actions
    const { path, attach, target } = selection
    const relative = resultRelative(actions.root, path)
    if (!relative) return null
    const source = absoluteFilePath(relative, actions.root)
    const name = relative.split("/").at(-1)!
    const item = { path: source, name, file: true }
    const dialog = target.closest("dialog")
    const finish = () => {
      close()
      if (dialog?.open) dialog.dispatchEvent(new Event("cancel", { cancelable: true }))
    }
    const action = (label: string, run: () => void, danger = false) => (
      <Button
        size="inline"
        variant="ghost"
        role="menuitem"
        className={danger ? "menu-danger" : ""}
        onClick={() => {
          finish()
          run()
        }}
      >
        {label}
      </Button>
    )
    const fail = (error: unknown) => actions.notify(error instanceof Error ? error.message : String(error))
    const copyPath = (value: string) =>
      void navigator.clipboard.writeText(value).then(() => actions.notify(t("已复制")), fail)
    return (
      <SessionMenu
        label={t("结果操作")}
        position={selection}
        portalRoot={dialog ?? document.body}
        onClose={close}
        restoreFocus={() => target.focus({ preventScroll: true })}
      >
        <div className="result-menu-items result-file-menu">
          {action(t("添加到对话"), attach ?? (() => actions.insert(source)))}
          {action(t("在文件里定位"), () => locate(path))}
          <div role="separator" />
          <FileOperationItems
            item={item}
            remote={actions.remote}
            close={finish}
            copy={() => {
              $fileClipboard.set({ scope: actions.scope, item, cut: false })
              actions.notify(tf("已复制 {0}，请在文件坞粘贴", name))
            }}
            rename={changed ? () => setRename(path) : undefined}
            perform={(op) =>
              void actions.manage({ action: op, source }).then((result) => {
                if (result.path) actions.notify(tf("已另存为 {0}", result.path))
              }, fail)
            }
          />
          {download && action(t("下载"), () => download(path))}
          {action(t("复制相对路径"), () => copyPath(relative))}
          {action(t("复制绝对路径"), () => copyPath(source))}
          {changed && remove && action(t("删除"), () => remove(source, () => changed(path)), true)}
        </div>
      </SessionMenu>
    )
  }
  return {
    bind,
    more,
    available,
    overlays: (
      <>
        {menu()}
        {changed && rename && actions && (
          <FolderDialog
            machine={actions.machine}
            path={absoluteFilePath(rename, actions.root)}
            rename={{ name: rename.split("/").at(-1)!, file: true }}
            close={() => setRename(undefined)}
            create={async (source, name) => {
              const result = await actions.manage({ action: "rename", source, name })
              if (result.path) {
                changed(
                  rename,
                  isAbsoluteFilePath(rename) ? result.path : resultRelative(actions.root, result.path),
                )
                actions.notify(tf("已重命名为 {0}", name))
              }
            }}
          />
        )}
      </>
    ),
  }
}
