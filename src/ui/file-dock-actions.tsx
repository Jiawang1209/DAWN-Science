import { externalDropFile } from "./transfer-files.js"
import { useStore } from "@nanostores/react"
import { $fileClipboard, FileOperationItems, type FileItem as Item } from "./file-operation-items.js"
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react"
import { useFileDrag, FileExportHint } from "./file-drag.js"
import type { DockFileCommand } from "../protocol/file-browser.js"
import { relativeFilePath, parentFilePath } from "./file-navigation.js"
import { 云上传图标, 文件夹描边图标 } from "./icons.js"
import { FolderDialog } from "./new-folder.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

export type ManageEntry = (command: DockFileCommand) => Promise<{ path?: string; cancelled?: boolean }>
type Options = {
  manage: ManageEntry | undefined
  scope: string
  project: string
  current: string
  upload: ((directory: string, files: readonly File[], folders: readonly File[]) => void) | undefined
  download: ((path: string, folder: boolean) => void) | undefined
  machine: string
  note: (text: string) => void
  paths: (files: File[]) => { 有: string[]; 没有: number }
  expand: ((path: string, open: boolean) => void) | undefined
}

export function useDockActions({
  manage,
  scope,
  project,
  current,
  upload,
  download,
  machine,
  note,
  paths,
  expand,
}: Options) {
  const remote = !!upload
  const shared = useStore($fileClipboard)
  const clipboard = shared?.scope === scope ? shared : undefined
  const [rename, setRename] = useState<Item>()
  const { start, cancel, updateCancelZone, outgoing, setOutgoing, overlays } = useFileDrag()
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const hovered = useRef<HTMLElement | null>(null)
  const belongs = (path: string) => relativeFilePath(project, path) !== undefined
  const movable = (path: string) => path !== current && !!relativeFilePath(project, path)
  const report = (error: unknown) => note(error instanceof Error ? error.message : String(error))
  const run = async (command: DockFileCommand) => {
    if (!manage || busy.current) throw new Error(t("请等待当前文件操作完成"))
    busy.current = true
    const progress = window.setTimeout(() => setPending(true), 350)
    try {
      const result = await manage(command)
      if (result.cancelled) return false
      if (command.action === "move" || command.action === "rename") {
        const previous = $fileClipboard.get()
        if (previous?.scope === scope && relativeFilePath(command.source, previous.item.path) !== undefined)
          $fileClipboard.set(undefined)
      }
      if (result.path && command.action !== "import") {
        const name = result.path.split("/").at(-1)!
        const destination = relativeFilePath(project, result.path) || name
        note(
          command.action === "copy"
            ? tf("已复制到 {0}", destination)
            : command.action === "saveAs"
              ? tf("已另存为 {0}", name)
              : command.action === "move"
                ? tf("已移动到 {0}", destination)
                : tf("已重命名为 {0}", name),
        )
      }
      return true
    } finally {
      window.clearTimeout(progress)
      setPending(false)
      busy.current = false
    }
  }
  const perform = (command: DockFileCommand) => void run(command).catch(report)
  const copy = (item: Item, cut: boolean) => {
    $fileClipboard.set({ scope, item, cut })
    note(cut ? tf("已剪切 {0}，请在目标目录粘贴", item.name) : tf("已复制 {0}，请在目标目录粘贴", item.name))
  }
  const paste = (directory: string) => {
    if (clipboard && belongs(directory))
      perform({ action: clipboard.cut ? "move" : "copy", source: clipboard.item.path, directory })
  }
  const highlight = (target: HTMLElement | null) => {
    if (hovered.current === target) return
    hovered.current?.removeAttribute("data-dock-hover")
    hovered.current = target
    target?.setAttribute("data-dock-hover", "")
  }
  useEffect(
    () => () => {
      cancel()
      highlight(null)
    },
    [project, current, cancel],
  )
  const destination = (node: Element | null, container: HTMLElement) => {
    const target = node?.closest<HTMLElement>("[data-dock-dir]")
    return target && container.contains(target) && belongs(target.dataset.dockDir!) ? target : null
  }
  // Use a pointer gesture inside the tree. Hand off to the native drag manager
  // only when leaving this window, so an internal move never exports a file.
  const pointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const row = (event.target as Element).closest<HTMLElement>(".tree-row[data-dock-path]")
    if (busy.current || !row) return
    const source = row.dataset.dockPath!
    if (source === project || source === current) return
    const container = event.currentTarget
    const name = source.split("/").at(-1)!
    const origin = parentFilePath(source)
    let timer: number | undefined
    const targetAt = (el: Element | null) => {
      const target = destination(el, container)
      if (
        !target ||
        (origin && relativeFilePath(origin, target.dataset.dockDir!) === "") ||
        el?.closest<HTMLElement>(".tree-row")?.dataset.dockPath === source ||
        relativeFilePath(source, target.dataset.dockDir!) !== undefined
      )
        return null
      return target
    }
    const copying = (e: PointerEvent) => !movable(source) || e.altKey || e.ctrlKey
    start(event, {
      row, container, name,
      exportCopy: remote ? undefined : () => run({ action: "dragOut", source }).catch(report),
      download: remote && download ? () => download(source, row.dataset.dockKind === "dir") : undefined,
      cleanup: () => {
        window.clearTimeout(timer)
        highlight(null)
      },
      inside: (e, el, cancelTop) => {
        const dest = targetAt(el)
        if (dest !== hovered.current) {
          window.clearTimeout(timer)
          highlight(dest)
          if (dest?.dataset.dockKind === "dir")
            timer = window.setTimeout(() => expand?.(dest.dataset.dockDir!, true), 650)
        }
        const tree = container.querySelector(".file-tree")
        if (tree && tree.contains(el)) {
          const rect = tree.getBoundingClientRect()
          if (e.clientY < rect.top + 22) tree.scrollTop -= 12
          if (e.clientY > Math.min(rect.bottom, cancelTop ?? rect.bottom) - 22) tree.scrollTop += 12
        }
        if (dest) return copying(e) ? tf("复制 {0}", name) : tf("移动 {0}", name)
      },
      drop: (e, el) => {
        const directory = targetAt(el)?.dataset.dockDir
        if (directory) perform({ action: copying(e) ? "copy" : "move", source, directory })
      },
    })
  }
  // The dashed frame and the actual drop share one destination. Only the
  // floating hint moves on each dragover, so the tree never shifts under the cursor.
  // undefined = idle, null = over the cancel strip, string = target directory.
  const [incoming, setIncoming] = useState<string | null>()
  const hint = useRef<HTMLDivElement>(null)
  const clearDrop = () => {
    setIncoming(undefined)
    updateCancelZone()
  }
  useEffect(() => {
    clearDrop()
    setOutgoing(undefined)
  }, [project, current])
  useEffect(() => {
    // Escape may arrive before React has painted the first dragover.
    const reset = () => {
      clearDrop()
      setOutgoing(undefined)
    }
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") reset()
    }
    window.addEventListener("dragend", reset, true)
    window.addEventListener("blur", reset)
    window.addEventListener("keydown", cancel, true)
    return () => {
      window.removeEventListener("dragend", reset, true)
      window.removeEventListener("blur", reset)
      window.removeEventListener("keydown", cancel, true)
    }
  }, [])
  const external = (e: DragEvent<HTMLDivElement>) => {
    const panel = e.currentTarget
    if (!panel.contains(e.target as Node) || !e.dataTransfer.types.includes("Files")) return
    e.preventDefault()
    e.stopPropagation()
    const entry = (e.target as Element).closest<HTMLElement>("[data-dock-dir]")
    const directory = entry?.dataset.dockDir ?? current
    // A server upload still goes through the existing confirmation dialog.
    if (outgoing || !directory || (!remote && !belongs(directory))) {
      e.dataTransfer.dropEffect = "none"
      clearDrop()
      return
    }
    const zone = updateCancelZone(e)
    if (zone?.active) {
      e.dataTransfer.dropEffect = "none"
      if (e.type === "drop") clearDrop()
      else setIncoming(null)
      return
    }
    e.dataTransfer.dropEffect = "copy"
    if (e.type !== "drop") {
      setIncoming(directory)
      if (hint.current) {
        const rect = panel.getBoundingClientRect()
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top
        hint.current.style.left = `clamp(12px, ${x + 14}px, 100% - var(--hint-width) - 12px)`
        const bottom = (zone?.top ?? rect.bottom) - rect.top
        hint.current.style.top = y + 108 < bottom ? `${Math.max(12, y + 26)}px` : `${Math.max(12, y - 96)}px`
      }
      return
    }
    clearDrop()
    if (upload) {
      // FileList alone cannot distinguish a folder from a zero-byte file.
      // Read the drop entries synchronously, before the drag store expires.
      const items = Array.from(e.dataTransfer.items).filter((item) => item.kind === "file")
      const files: File[] = [],
        folders: File[] = []
      Array.from(e.dataTransfer.files).forEach((file, index) => {
        if (!externalDropFile(file)) return
        const folder = items[index]?.webkitGetAsEntry?.()?.isDirectory
        if (folder) folders.push(file)
        else files.push(file)
      })
      if (files.length || folders.length) upload(directory, files, folders)
      return
    }
    const { 有, 没有 } = paths(Array.from(e.dataTransfer.files))
    void (async () => {
      let imported = 0,
        failed = 没有,
        first = ""
      for (const source of 有) {
        try {
          if (await run({ action: "import", source, directory })) imported++
        } catch (e) {
          failed++
          first ||= e instanceof Error ? e.message : String(e)
        }
      }
      note(
        failed
          ? tf("有 {0} 项未导入：{1}", failed, first || t("无法读取本机路径"))
          : imported
            ? tf("已导入 {0} 项，原件已保留", imported)
            : t("已取消拖放"),
      )
    })()
  }
  const keyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && clipboard) {
      $fileClipboard.set(undefined)
      return
    }
    const row = (e.target as Element).closest<HTMLElement>(".tree-row[data-dock-path]")
    if (!row || e.shiftKey || e.altKey) return
    const path = row.dataset.dockPath!,
      file = row.dataset.dockKind === "file"
    const item = { path, name: path.split("/").at(-1)!, file }
    const key = e.key.toLowerCase()
    if (key === "f2" && movable(path)) setRename(item)
    else if (e.metaKey || e.ctrlKey) {
      if (key === "v" && clipboard) paste(file ? (parentFilePath(path) ?? current) : path)
      else if (key === "c" || (key === "x" && movable(path))) copy(item, key === "x")
      else return
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  if (!manage) return undefined
  return {
    incoming: incoming !== undefined,
    dropDirectory: incoming ?? undefined,
    outgoing,
    revealCurrent: !remote && current && parentFilePath(current) ? () => perform({ action: "reveal", source: current }) : undefined,
    pending: pending ? t("正在处理文件…") : undefined,
    handlers: {
      "data-file-drop-target": "files",
      onPointerDown: pointerDown,
      onKeyDown: keyDown,
      onDragEnterCapture: external,
      onDragOverCapture: external,
      onDropCapture: external,
      onDragLeaveCapture: (e: DragEvent<HTMLDivElement>) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) clearDrop()
      },
    },
    menu: (item: Item, close: () => void) => {
      const source = item.path
      return (
        <FileOperationItems
          item={item}
          remote={remote}
          close={close}
          copy={() => copy(item, false)}
          cut={movable(source) ? () => copy(item, true) : undefined}
          paste={!item.file && clipboard && belongs(source) ? () => paste(source) : undefined}
          rename={movable(source) ? () => setRename(item) : undefined}
          perform={(action) => perform({ action, source })}
        />
      )
    },
    paste:
      clipboard && belongs(current) ? (
        <Button
          variant="ghost"
          size="sm"
          data-tooltip={tf("粘贴到当前目录：{0}", clipboard.item.name)}
          onClick={() => paste(current)}
        >
          {t("粘贴到此处")}
        </Button>
      ) : null,
    overlays: (
      <>
        <div className="file-drop-layer" hidden={incoming === undefined && !outgoing}>
          {outgoing ? (
            <FileExportHint name={outgoing} remote={remote} />
          ) : (
            <div key="import" ref={hint} hidden={incoming === null} className="file-drop-hint" role="status">
              {remote ? <云上传图标 /> : <文件夹描边图标 />}
              <div>
                <strong>{remote ? t("松开后确认上传到") : t("松开复制到")}</strong>
                <span>
                  {incoming ? relativeFilePath(project, incoming) || incoming.split("/").at(-1) || "/" : ""}
                </span>
              </div>
            </div>
          )}
        </div>
        {overlays}
        {rename && (
          <FolderDialog
            path={rename.path}
            machine={machine}
            rename={rename}
            close={() => setRename(undefined)}
            create={async (source, name) => { await run({ action: "rename", source, name }) }}
          />
        )}
      </>
    ),
  }
}
