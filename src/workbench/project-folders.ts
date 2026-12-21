import { accessSync, constants, lstatSync, realpathSync, statSync } from "node:fs"
import { isAbsolute, join, parse, relative, posix } from "node:path"
import type { SessionRecord } from "../store/sessions.js"
import type { WorkbenchBackendOptions } from "./backend.js"
import type { ResponseOf } from "../protocol/operations.js"
import { deadline, missingFile } from "../remote/transfer-io.js"
import { 最新记录, 读记录 } from "../runtime/pi-record.js"
import { 还原成条目 } from "./restored-items.js"
import { fault } from "./server.js"
import { 续接哪份 } from "../runtime/pi-resume.js"

type Issue = ResponseOf<"projectFolderIssues">[number]
type Reason = Issue["reason"]
export const unavailable = () => fault("conflict", "项目文件夹不可用，当前只能查看历史。请重新定位或重新检测。")

function directory(path: string): Reason | undefined {
  try {
    if (!statSync(path).isDirectory()) return "missing"
    accessSync(path, constants.R_OK | constants.X_OK)
  } catch (error) {
    return missingFile(error) || (error as NodeJS.ErrnoException).code === "ENOTDIR" ? "missing" : "inaccessible"
  }
}

export function projectFolders({
  sessions,
  projectStore,
  remote,
  registry,
  events,
  readOnly,
}: WorkbenchBackendOptions) {
  const cache = projectStore.recovery
  const moving = new Set<string>()
  const key = (path: string, connectionId?: string) => JSON.stringify([connectionId, path])
  const members = (path: string, connectionId?: string) =>
    sessions
      .list()
      .filter((s) =>
        connectionId
          ? s.connectionId === connectionId && s.remoteProjectPath === path
          : !s.connectionId && s.workspace === path,
      )
  const localIssue = (path: string, rows: SessionRecord[]) => {
    const issue = directory(path)
    if (issue) return issue
    // A name may have been reused. A saved native conversation must travel with the folder.
    for (const s of rows) {
      if (registry.agents[s.agentId]?.kind !== "native" || s.state === "starting") continue
      const dir = join(path, ".dawn", "sessions", s.id)
      try {
        if (
          !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() &&
          (!sessions.isLive(s.id) || directory(join(path, ".dawn"))) &&
          (s.title || cache.hasTurns(s.id))
        )
          return "history"
      } catch {
        return "inaccessible"
      }
    }
  }
  const remoteIssue = async (path: string, connectionId: string): Promise<Reason | undefined> => {
    const ex = remote?.manager.executorOf(connectionId)
    if (!ex) return "offline"
    try {
      const check = async () => {
        if ((await ex.lstat(path)).kind !== "directory") return "missing" as const
        if ((await ex.realpath(path)) !== path) return "inaccessible" as const
        return remote?.manager.executorOf(connectionId) === ex ? undefined : ("offline" as const)
      }
      return await deadline(check(), 5000, "检查服务器项目")
    } catch (e) {
      return missingFile(e) ? "missing" : "inaccessible"
    }
  }
  const issue = async (s: SessionRecord) => {
    if (s.connectionId)
      return s.remoteProjectPath && s.projectId ? remoteIssue(s.remoteProjectPath, s.connectionId) : undefined
    if (!s.projectId || projectStore.get(s.projectId)?.temporary) return
    return localIssue(s.workspace, [s])
  }
  const check = (id: string) => {
    const s = sessions.get(id)
    if (!s) return
    const path = s.remoteProjectPath ?? s.workspace
    if (moving.has(key(path, s.connectionId))) throw unavailable()
    if (!s.connectionId) {
      if (s.projectId && !projectStore.get(s.projectId)?.temporary && localIssue(path, [s])) throw unavailable()
      return
    }
    if (s.remoteProjectPath)
      return issue(s).then((reason) => {
        if (reason || moving.has(key(path, s.connectionId)) || sessions.get(id)?.remoteProjectPath !== path)
          throw unavailable()
      })
  }
  const list = async () => {
    const issues: Issue[] = []
    const all = sessions.list()
    for (const p of projectStore.list()) {
      if (p.temporary) continue
      const reason = localIssue(
        p.workspace,
        all.filter((s) => s.projectId === p.projectId && !s.connectionId && s.workspace === p.workspace),
      )
      if (reason) issues.push({ path: p.workspace, reason })
    }
    if (remote)
      await Promise.all(
        remote.store.list().flatMap(({ id }) =>
          remote.store.projects(id).map(async ({ path }) => {
            const reason = await remoteIssue(path, id)
            if (reason) issues.push({ connectionId: id, path, reason })
          }),
        ),
      )
    return issues
  }
  const history = async (s: SessionRecord) => {
    let items = events.peek(s.id)?.items ?? []
    if (!items.length && s.connectionId) {
      const record = await 最新记录(s.sessionDir)
      if (record)
        try {
          items = (await 读记录(record.path, s.sessionDir)).map(还原成条目)
        } catch {
          /* fall back to the preview */
        }
    }
    if (!items.length) items = cache.turns(s.id)
    if (!items.length)
      items = [
        { type: "notice", id: "no-preview", text: "还没有可用的对话预览。重新定位项目文件夹后可读取原始记录。" },
      ]
    return {
      sessionId: s.id,
      kind: registry.agents[s.agentId]?.kind ?? "native",
      revision: 0,
      items,
      state: "exited" as const,
      terminal: "",
      terminalTrimmed: false,
    }
  }
  const assertLocal = (path: string) => {
    if (directory(path) || moving.has(key(path))) throw unavailable()
    const project = projectStore.findByWorkspace(path)
    if (project && !project.temporary && localIssue(path, members(path))) throw unavailable()
  }
  const relocate = async (
    path: string,
    destination: string,
    connectionId: string | undefined,
    stop: (ids: string[]) => Promise<void>,
  ) => {
    if (readOnly || !path || path === destination || moving.has(key(path, connectionId))) throw unavailable()
    const rows = members(path, connectionId)
    const ids = rows.map((s) => s.id)
    let to = destination
    const server = connectionId ? remote?.manager.executorOf(connectionId) : undefined
    const validate = async () => {
      if (connectionId) {
        if (
          !server ||
          !remote?.store.hasProject(connectionId, path) ||
          remote.store.hasProject(connectionId, to) ||
          !posix.isAbsolute(to) ||
          to === "/" ||
          (await remoteIssue(to, connectionId)) ||
          remote.manager.executorOf(connectionId) !== server
        )
          throw fault("invalid_request", "请选择同一台服务器上可访问、尚未关联的项目文件夹")
        await server.readdir(to)
      } else {
        if (
          !isAbsolute(to) ||
          directory(to) ||
          !projectStore.findByWorkspace(path) ||
          projectStore.findByWorkspace(path)?.temporary
        )
          throw unavailable()
        to = realpathSync(to)
        if (to === parse(to).root || projectStore.findByWorkspace(to))
          throw fault("conflict", "该文件夹已属于另一个项目或不能作为项目目录")
        if (localIssue(to, rows)) throw fault("conflict", "未找到原会话，请选择包含原 .dawn 文件夹的项目目录")
        for (const s of rows) {
          const dir = join(to, ".dawn", "sessions", s.id)
          if (registry.agents[s.agentId]?.kind !== "native") continue
          if (
            !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() ||
            realpathSync(dir) !== dir ||
            (cache.hasTurns(s.id) && !续接哪份(join(dir, "pi", "sessions")))
          )
            throw fault("conflict", "未找到原会话，请选择包含原 .dawn 文件夹的项目目录")
        }
      }
    }
    moving.add(key(path, connectionId))
    try {
      await validate()
      await stop(ids)
      await validate()
      if (JSON.stringify(members(path, connectionId).map((s) => s.id)) !== JSON.stringify(ids)) throw unavailable()
      cache.relocate(path, to, ids, connectionId)
      return { path: to }
    } finally {
      moving.delete(key(path, connectionId))
    }
  }
  const remember = (id: string) => {
    if (readOnly || !cache) return
    try {
      const s = sessions.get(id)
      if (
        !s?.projectId ||
        s.connectionId ||
        registry.agents[s.agentId]?.kind !== "native" ||
        projectStore.get(s.projectId)?.temporary
      )
        return
      const snapshot = events.peek(id)
      if (snapshot) cache.rememberTurns(id, snapshot.items)
    } catch (error) {
      console.warn("[历史预览]", error)
    }
  }
  const rememberFile = (id: string, path: string, value: unknown) => {
    if (readOnly || !cache) return
    try {
      const s = sessions.get(id)
      if (!s?.projectId || (!s.connectionId && projectStore.get(s.projectId)?.temporary)) return
      const root = s.connectionId ? s.remoteProjectPath : s.workspace
      if (!root) return
      const rel = s.connectionId
        ? path.startsWith("/")
          ? posix.relative(root, path)
          : path
        : isAbsolute(path)
          ? relative(root, path)
          : path
      if (!rel || isAbsolute(rel) || rel.split(/[\\/]/).some((p) => !p || p.startsWith("."))) return
      cache.rememberFile(id, rel, value)
    } catch (error) {
      console.warn("[文件预览]", error)
    }
  }
  return {
    list,
    check,
    issue,
    history,
    relocate,
    assertLocal,
    remember,
    rememberFile,
    moving: (path: string, id?: string) => moving.has(key(path, id)),
  }
}
