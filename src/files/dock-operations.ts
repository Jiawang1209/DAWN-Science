import { randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { copyFile, lstat, mkdir, readdir, realpath, rename, rm } from "node:fs/promises"
import { basename, dirname, extname, isAbsolute, join, posix, relative, resolve, sep } from "node:path"
import type { DockFileCommand } from "../protocol/file-browser.js"
import type { RemoteExecutor } from "../remote/ssh.js"
import { missingFile } from "../remote/transfer-io.js"
import { validProjectFolderName } from "../protocol/project-name.js"
import { serializeCodeSave } from "./code-document.js"
import { UserFacingError } from "../errors.js"

export interface DockDesktop {
  chooseSavePath(name: string, directory: boolean): Promise<string | undefined>
  reveal(path: string): void
  openFolder(path: string): Promise<string>
  isDragExport?(path: string): boolean
  dragCopy(name: string, prepare: (path: string) => Promise<void>): Promise<void>
}

type Remote = Pick<
  RemoteExecutor,
  "realpath" | "lstat" | "readdir" | "mkdir" | "rename" | "rmdir" | "unlink" | "copyFileExclusive" | "download"
>
const invalid = () => new UserFacingError("路径已变化、包含链接或超出项目范围，请刷新后重试")
const collision = () => new UserFacingError("已存在同名文件或文件夹，请换一个名称")
function inside(root: string, path: string, remote: boolean) {
  const api = remote ? posix : { relative, isAbsolute, sep }
  const rel = api.relative(root, path)
  return !api.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + api.sep)
}
async function kind(path: string, remote?: Remote) {
  if (remote) return (await remote.lstat(path)).kind
  const stat = await lstat(path)
  return stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other"
}
async function exists(path: string, remote?: Remote) {
  try {
    await kind(path, remote)
    return true
  } catch (e) {
    if (missingFile(e)) return false
    throw e
  }
}
async function checked(path: string, remote?: Remote) {
  if (remote) {
    if (!posix.isAbsolute(path) || posix.normalize(path) !== path || (await remote.realpath(path)) !== path)
      throw invalid()
    return path
  }
  if (!isAbsolute(path) || relative(resolve(path), await realpath(path))) throw invalid()
  return resolve(path)
}

// Serialize the existence check and rename against other dock moves and editor
// saves. Local rename alone can replace an existing destination on POSIX.
async function moveExclusive(source: string, target: string, remote?: Remote) {
  if (remote) {
    if (await exists(target, remote)) throw collision()
    return remote.rename(source, target)
  }
  return serializeCodeSave("local:" + target, async () => {
    if (await exists(target)) throw collision()
    await rename(source, target)
  })
}

// Keep incomplete folder copies out of the requested destination. Track only
// entries we created so a failed remote transfer never deletes unrelated data.
async function copyEntry(source: string, target: string, remote?: Remote) {
  if ((await kind(source, remote)) !== "directory") return copyTree(source, target, [], remote)
  const api = remote ? posix : { dirname, join }
  const stage = api.join(api.dirname(target), ".dawn-copy-" + randomUUID())
  const created: { path: string; folder: boolean }[] = []
  try {
    await copyTree(source, stage, created, remote)
    await moveExclusive(stage, target, remote)
  } catch (error) {
    if (remote) {
      for (const entry of created.reverse()) {
        await (entry.folder ? remote.rmdir(entry.path) : remote.unlink(entry.path)).catch(() => {})
      }
    } else if (created.length) await rm(stage, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}
async function copyTree(
  source: string,
  target: string,
  created: { path: string; folder: boolean }[],
  remote?: Remote,
) {
  const type = await kind(source, remote)
  if (type === "other") throw invalid()
  if (type === "file") {
    if (remote) await remote.copyFileExclusive(source, target)
    else await copyFile(source, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
    if (remote) created.push({ path: target, folder: false })
    return
  }
  const api = remote ? posix : { join }
  const children = remote ? (await remote.readdir(source)).map((e) => e.name) : await readdir(source)
  if (remote) await remote.mkdir(target)
  else await mkdir(target)
  if (remote || !created.length) created.push({ path: target, folder: true })
  for (const name of children) {
    if (!name || name === "." || name === ".." || name.includes("/")) throw invalid()
    await copyTree(api.join(source, name), api.join(target, name), created, remote)
  }
}

export async function manageDockEntry(
  root: string,
  command: DockFileCommand,
  desktop?: DockDesktop,
  remote?: Remote,
) {
  const api = remote ? posix : { basename, dirname, extname, join }
  const { action } = command
  const base = remote ? await checked(root, remote) : await realpath(root)
  if (action === "import" && remote) throw invalid()
  // Before the first directory listing, chat can use the session's original
  // root (e.g. /var instead of /private/var). Rebase only that trusted prefix.
  // Keep checked() on the entire suffix to reject links inside the project.
  const readOnly = action === "copy" || action === "reveal" || action === "parent" || action === "dragOut" || action === "saveAs"
  const input = !remote && readOnly && isAbsolute(command.source) && inside(root, command.source, false)
    ? join(base, relative(root, command.source))
    : command.source
  // Finder and Windows Explorer can provide a path with a canonical parent alias.
  const source =
    action === "import" && isAbsolute(command.source)
      ? join(await realpath(dirname(command.source)), basename(command.source))
      : await checked(input, remote)
  const type = await kind(source, remote)
  if (type === "other" || !api.basename(source)) throw invalid()
  const name = api.basename(source),
    folder = type === "directory"
  const projectEntry = inside(base, source, !!remote) && !inside(source, base, !!remote)
  if (action === "reveal" || action === "parent" || action === "dragOut" || action === "saveAs") {
    if (!desktop || (remote && (action !== "saveAs" || folder))) throw new UserFacingError("此操作需要本机桌面")
    if (action === "reveal") {
      desktop.reveal(source)
      return {}
    }
    if (action === "parent") {
      const problem = await desktop.openFolder(dirname(source))
      if (problem) throw new UserFacingError(problem)
      return {}
    }
    const prepare = async (path: string) => {
      if (remote) await remote.download(source, path, { noReplace: true })
      else {
        if (folder && inside(source, join(await realpath(dirname(path)), basename(path)), false)) throw invalid()
        await copyEntry(source, path)
      }
    }
    if (action === "dragOut") {
      await desktop.dragCopy(name, prepare)
      return {}
    }
    const saved = await desktop.chooseSavePath(name, folder)
    if (!saved) return { cancelled: true }
    const target = join(await realpath(dirname(saved)), basename(saved))
    if (await exists(target)) throw collision()
    await prepare(target)
    return { path: target.split(sep).join("/") }
  }
  if ((action === "move" || action === "rename") && !projectEntry) throw invalid()
  const directory = "directory" in command ? await checked(command.directory, remote) : api.dirname(source)
  if (!inside(base, directory, !!remote) || (await kind(directory, remote)) !== "directory") throw invalid()
  if (folder && inside(source, directory, !!remote)) throw new UserFacingError("不能将文件夹放入自身或其子目录")
  if (command.action === "rename" && !validProjectFolderName(command.name)) throw invalid()
  let target = api.join(directory, command.action === "rename" ? command.name : name)
  // A native drag can return with the temporary export path instead of the original.
  // An explicit clipboard copy, in contrast, may intentionally duplicate an entry.
  if (action === "import" && (!relative(source, target) || desktop?.isDragExport?.(source)))
    return { cancelled: true }
  if (action === "copy" || action === "import") {
    const ext = folder ? "" : api.extname(name)
    let n = 2
    while (await exists(target, remote)) {
      target = api.join(directory, name.slice(0, name.length - ext.length) + " (" + n++ + ")" + ext)
    }
    await copyEntry(source, target, remote)
  } else {
    if (target === source) return { path: command.source }
    await moveExclusive(source, target, remote)
  }
  return { path: remote ? target : target.split(sep).join("/") }
}
