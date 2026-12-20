/**
 * 远端建任务，只收「手能到服务器」的 agent（T3，2026-08-21）。
 *
 * 此前 `createTask({agentId, connectionId})` 什么 agent 都收：codex-acp、cli、kernel
 * 的运行时都不认 `spec.remote`，于是任务上标着「远端」，活跑在本机——静默错位。
 * 这道门在**连服务器之前**就拒，拒绝的话要说清为什么。
 */
import type { ResponseOf } from "../../src/protocol/index.js"
import { 造一台假服务器, 假口令 } from "../../src/remote/fake-ssh.js"
import { describe, expect, it, vi } from "vitest"
import Database from "better-sqlite3"
import { EventEmitter } from "node:events"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { migrate } from "../../src/store/schema.js"
import { ProjectStore } from "../../src/store/projects.js"
import { RunStore } from "../../src/store/runs.js"
import { SessionStore } from "../../src/store/sessions.js"
import { TaskStore } from "../../src/store/tasks.js"
import { ConnectionStore } from "../../src/store/connections.js"
import { ProjectManager } from "../../src/project/manager.js"
import { SessionManager } from "../../src/session/manager.js"
import { FakeRuntime } from "../../src/runtime/fake.js"
import { RemoteConnections } from "../../src/remote/connections.js"
import { SessionTranscripts } from "../../src/workbench/events.js"
import { createWorkbenchBackend } from "../../src/workbench/backend.js"
import { WorkbenchServer } from "../../src/workbench/server.js"
import { memoryCredentials } from "../helpers/credentials.js"
import type { ProviderRegistry } from "../../src/config/schema.js"
import type { SshClientLike } from "../../src/remote/ssh.js"

const registry: ProviderRegistry = {
  agents: {
    "codex-acp": { kind: "acp", command: "npx", args: [], capabilities: ["chat"], remoteCapable: false },
    "ds-chat": { kind: "native", provider: "deepseek", model: "deepseek-flash", capabilities: ["chat"] },
    "claude-acp": { kind: "acp", command: "npx", args: [], capabilities: ["chat"], remoteCapable: true },
  },
}

/** 一台会握手、会报家目录的假机器（与 remote-resume.test.ts 同一台） */
function 假客户端(): SshClientLike {
  const c = new EventEmitter() as EventEmitter & SshClientLike
  c.connect = (() => setTimeout(() => c.emit("ready"), 1)) as SshClientLike["connect"]
  c.exec = ((_cmd: string, cb: (e: Error | undefined, ch: unknown) => void) => {
    const ch = new EventEmitter() as EventEmitter & { stderr: EventEmitter }
    ch.stderr = new EventEmitter()
    cb(undefined, ch)
    setTimeout(() => {
      ch.emit("data", Buffer.from("DAWNENV_HOME=/home/user\nDAWNENV_PATH=/usr/bin\n"))
      ch.emit("close", 0, undefined)
    }, 1)
  }) as SshClientLike["exec"]
  c.end = (() => setTimeout(() => c.emit("close"), 1)) as SshClientLike["end"]
  return c
}

function 起一套(ssh = 假客户端) {
  const db = new Database(":memory:")
  migrate(db)
  const sessionStore = new SessionStore(db)
  const runtime = new FakeRuntime()
  const sessions = new SessionManager({
    store: sessionStore,
    registry,
    runtimes: { native: runtime, pty: runtime, acp: runtime },
    workspaceRoot: tmpdir(),
  })
  const projectStore = new ProjectStore(db)
  const runs = new RunStore(db)
  const projects = new ProjectManager({ projects: projectStore, sessions: sessionStore, runs, registry })
  const store = new ConnectionStore(db)
  const manager = new RemoteConnections({ createClient: ssh, secretFor: () => 假口令 })
  const backend = createWorkbenchBackend({
    projects,
    projectStore,
    runs,
    sessions,
    registry,
    events: new SessionTranscripts({ terminalMaxChars: 10_000 }),
    credentials: memoryCredentials(),
    tasks: new TaskStore(db),
    scratchRoot: mkdtempSync(join(tmpdir(), "dawn-scratch-")),
    remote: { store, manager },
  })
  return { server: new WorkbenchServer(backend), backend, sessions, projects, manager, runtime }
}

describe("远端建任务的准入", () => {
  it("codex 类 acp（不借手）→ 拒绝，并说清它会在本机跑", async () => {
    const { server, backend } = 起一套()
    const c = (await backend.saveConnection({ label: "gs", host: "gs.example", username: "u" })) as { id: string }
    const r = await server.handle("createTask", { agentId: "codex-acp", connectionId: c.id })
    expect(r.ok).toBe(false)
    const 话 = JSON.stringify(r)
    expect(话).toContain("到不了服务器")
    expect(话).toContain("codex-acp")
  })

  it("native 与标了 remoteCapable 的 acp → 建得成", async () => {
    const { server, backend } = 起一套()
    const c = (await backend.saveConnection({ label: "gs", host: "gs.example", username: "u" })) as { id: string }
    for (const agentId of ["ds-chat", "claude-acp"]) {
      const r = await server.handle("createTask", { agentId, connectionId: c.id })
      expect(r.ok, `${agentId}：${JSON.stringify(r)}`).toBe(true)
    }
  })

  it("仅在连接就绪后返回登录家目录，浏览它不创建任务", async () => {
    const { server, backend } = 起一套(造一台假服务器)
    const { id } = await backend.saveConnection({ label: "test", host: "fake.example", username: "dawn" }) as ResponseOf<"saveConnection">
    const [idle] = await backend.listConnections({}) as ResponseOf<"listConnections">
    expect(idle?.home).toBeUndefined()
    await expect(server.handle("connectRemote", {id})).resolves.toMatchObject({ok:true, data:{id, home:"/home/dawn"}})
    await expect(server.handle("listConnections", {})).resolves.toMatchObject({ok:true, data:[{id, home:"/home/dawn"}]})
    await expect(server.handle("browseDirectory", {connectionId:id, initialPath:"/home/dawn"})).resolves.toMatchObject({ok:true, data:{path:"/home/dawn"}})
    await expect(server.handle("createBrowserDirectory", { connectionId: id, path: "/home/dawn", name: "数据" })).resolves.toMatchObject({
      ok: false, error: { code: "conflict", details: { i18n: { msgid: "已存在同名文件或文件夹" } } },
    })
    await expect(server.handle("listTasks", {})).resolves.toMatchObject({ok:true, data:[]})
    await backend.disconnectRemote({id})
    const [disconnected] = await backend.listConnections({}) as ResponseOf<"listConnections">
    expect(disconnected?.home).toBeUndefined()
  })

  it("连接中或已有会话的服务器不能改指向，避免把项目建到另一台机器或账号", async () => {
    const { server, backend } = 起一套(造一台假服务器)
    const target = { label: "A", host: "fake.example", username: "dawn" }
    const { id } = await backend.saveConnection(target) as ResponseOf<"saveConnection">
    const connect = backend.connectRemote({ id })
    await expect(server.handle("saveConnection", { ...target, id, host: "b.example" })).resolves.toMatchObject({ ok: false })
    await connect
    for (const change of [{ host: "b.example" }, { port: 2022 }, { username: "another" }]) {
      expect(await server.handle("saveConnection", { ...target, id, ...change })).toMatchObject({ ok: false })
    }
    expect(await backend.saveConnection({ ...target, id, label: "别名", group: "研究组" })).toMatchObject({ id, label: "别名", home: "/home/dawn" })
    await backend.createTask({ agentId: "ds-chat", connectionId: id, remoteProjectPath: "/home/dawn/数据" })
    await backend.disconnectRemote({ id })
    expect(await server.handle("saveConnection", { ...target, id, host: "b.example" })).toMatchObject({ ok: false })
    expect(await backend.listConnections({})).toMatchObject([{ id, ...target, label: "别名", group: "研究组" }])
  })

  it("服务器 ACP 用选定的项目目录启动，拒绝根目录、文件和混用本机路径", async () => {
    const { server, backend, sessions, runtime } = 起一套(造一台假服务器)
    const { id } = await backend.saveConnection({ label: "test", host: "fake.example", username: "dawn" }) as ResponseOf<"saveConnection">
    const request = {agentId: "claude-acp", connectionId: id, remoteProjectPath: "/home/dawn/数据"}
    const start = vi.spyOn(runtime, "start")
    for (const bad of [{workspace: "/tmp"}, {connectionId: undefined}, {remoteProjectPath: "/"}, {remoteProjectPath: "/home/dawn/读我.md"}])
      expect(await server.handle("createTask", {...request, ...bad})).toMatchObject({ok:false})
    expect(start).not.toHaveBeenCalled()
    const task = await backend.createTask(request) as ResponseOf<"createTask">
    expect(sessions.get(task.sessionId!)).toMatchObject({remoteCwd: request.remoteProjectPath, remoteProjectPath: request.remoteProjectPath})
    expect(start.mock.calls[0]![0].remote?.cwd.get()).toBe(request.remoteProjectPath)
  })

  it("切换项目须校验连接、会话写权、忙碌状态和目录，目录变化时保留原项目", async () => {
    const { server, backend, sessions, projects, manager, runtime } = 起一套(造一台假服务器)
    const { id } = await backend.saveConnection({ label: "test", host: "fake.example", username: "dawn" }) as ResponseOf<"saveConnection">
    const start = vi.spyOn(runtime, "start")
    const task = await backend.createTask({agentId:"ds-chat", connectionId:id}) as ResponseOf<"createTask">
    const sessionId = task.sessionId!
    const remote = start.mock.calls[0]![0].remote!
    const request = {sessionId, connectionId:id, path:"/home/dawn/数据", expectedCwd:"/home/dawn", expectedProject:null}
    const busy = vi.fn(() => false)
    Object.assign(runtime, {remoteContextOf:()=>remote, canControlTerminal:()=>true, remoteProjectBusy:busy})
    expect(await server.handle("previewScienceLayout", {remoteSessionId:sessionId})).toMatchObject({ok:false})
    sessions.leases.release(sessionId)
    expect(await server.handle("setRemoteProject", request)).toMatchObject({ok:false})
    sessions.leases.acquire(sessionId, "user")
    for (const bad of [{connectionId:"other"}, {expectedCwd:"/old"}, {path:"/"}, {path:"/home/dawn/读我.md"}])
      expect(await server.handle("setRemoteProject", {...request, ...bad})).toMatchObject({ok:false})
    busy.mockReturnValueOnce(true)
    expect(await server.handle("setRemoteProject", request)).toMatchObject({ok:false})
    expect(remote.cwd.get()).toBe(request.expectedCwd)
    expect(await server.handle("setRemoteProject", request)).toMatchObject({ok:true, data:{path:request.path}})
    remote.cwd.set("/home/dawn")
    expect(projects.toSummary("p", sessions.get(sessionId)!).remote).toMatchObject({cwd:"/home/dawn",projectPath:request.path})
    expect(await server.handle("previewScienceLayout", {remoteSessionId:sessionId})).toMatchObject({ok:true,data:{root:request.path}})
    expect(await server.handle("setRemoteProject", request)).toMatchObject({ok:false})
    const executor = manager.executorOf(id)!
    const list = executor.readdir.bind(executor)
    vi.spyOn(executor, "readdir").mockImplementationOnce(path => { remote.cwd.set("/"); return list(path) })
    expect(await server.handle("setRemoteProject", {...request, path:"/home/dawn", expectedProject: request.path})).toMatchObject({ok:false})
    expect(remote.cwd.get()).toBe("/")
    expect(remote.cwd.getProject?.()).toBe(request.path)
  })

  it("本机任务不受影响：codex 类 acp 照建", async () => {
    const { server } = 起一套()
    const r = await server.handle("createTask", { agentId: "codex-acp" })
    expect(r.ok, JSON.stringify(r)).toBe(true)
  })
})
