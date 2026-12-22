import { app, BrowserWindow, dialog, nativeImage, shell, type WebContents } from "electron"
import { AsyncLocalStorage } from "node:async_hooks"
import { rmSync } from "node:fs"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { DockDesktop } from "../files/dock-operations.js"
import { 托盘图标 } from "./tray-icon.js"

// Finder may move a same-volume drag. Only ever offer it a disposable copy.
const exportsInUse = new Set<string>()
app.once("will-quit", () => {
  for (const dir of exportsInUse) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      /* OS temp cleanup */
    }
  }
})

// Listen before the workbench starts its async session and path checks. A
// quick release can otherwise reach the main process before dragCopy starts.
const dragGesture = new AsyncLocalStorage<{ contents: WebContents; cancelled: boolean }>()

export async function withDragGesture<T>(contents: WebContents, dispatch: () => Promise<T>) {
  const win = BrowserWindow.fromWebContents(contents)
  const gesture = { contents, cancelled: false }
  const cancel = () => { gesture.cancelled = true }
  const ipc = contents.ipc
  ipc.once("dawn:cancel-drag-export", cancel)
  win?.once("blur", cancel)
  try {
    return await dragGesture.run(gesture, dispatch)
  } finally {
    ipc.off("dawn:cancel-drag-export", cancel)
    win?.off("blur", cancel)
  }
}

export const dockDesktop: DockDesktop = {
  reveal: (path) => shell.showItemInFolder(path),
  openFolder: (path) => shell.openPath(path),
  async chooseSavePath(name) {
    const result = await dialog.showSaveDialog({
      defaultPath: join(app.getPath("downloads"), name),
      properties: ["createDirectory"],
    })
    return result.canceled ? undefined : result.filePath
  },
  isDragExport: (path) => exportsInUse.has(dirname(path)),
  async dragCopy(name, prepare) {
    const gesture = dragGesture.getStore()
    if (!gesture || gesture.cancelled || gesture.contents.isDestroyed()) return
    const { contents } = gesture
    let dir: string | undefined
    const cleanup = async () => {
      if (!dir) return
      await rm(dir, { recursive: true, force: true })
      exportsInUse.delete(dir)
    }
    try {
      dir = await mkdtemp(join(await realpath(app.getPath("temp")), "dawn-export-"))
      exportsInUse.add(dir)
      if (gesture.cancelled) return cleanup()
      const file = join(dir, name)
      await prepare(file)
      if (gesture.cancelled) return cleanup()
      const icon = await app.getFileIcon(file).catch(() => nativeImage.createFromDataURL(托盘图标))
      if (gesture.cancelled || contents.isDestroyed()) return cleanup()
      // Let the originating window recognize a native drag that comes back
      // over the chat. Its temporary copy must not become a pending attachment.
      contents.send("dawn:drag-export", file)
      contents.startDrag({ file, icon })
      // The receiving app may still read asynchronously after startDrag returns.
      setTimeout(() => void cleanup().catch(() => {}), 30 * 60_000).unref()
    } catch (error) {
      await cleanup()
      throw error
    }
  },
}
