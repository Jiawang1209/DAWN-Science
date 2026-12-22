import { app, BrowserWindow, dialog, nativeImage, shell } from "electron"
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
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    if (!win) throw new Error("没有可用窗口")
    const dir = await mkdtemp(join(await realpath(app.getPath("temp")), "dawn-export-"))
    exportsInUse.add(dir)
    const cleanup = async () => {
      await rm(dir, { recursive: true, force: true })
      exportsInUse.delete(dir)
    }
    try {
      const file = join(dir, name)
      await prepare(file)
      const icon = await app.getFileIcon(file).catch(() => nativeImage.createFromDataURL(托盘图标))
      if (win.isDestroyed()) {
        await cleanup()
        return
      }
      // Let the originating window recognize a native drag that comes back
      // over the chat. Its temporary copy must not become a pending attachment.
      win.webContents.send("dawn:drag-export", file)
      win.webContents.startDrag({ file, icon })
      // The receiving app may still read asynchronously after startDrag returns.
      setTimeout(() => void cleanup().catch(() => {}), 30 * 60_000).unref()
    } catch (error) {
      await cleanup()
      throw error
    }
  },
}
