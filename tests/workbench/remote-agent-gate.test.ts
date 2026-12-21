/**
 * 远端建任务，只收「手能到服务器」的 agent（T3，2026-08-21）。
 *
 * 此前 `createTask({agentId, connectionId})` 什么 agent 都收：codex-acp、cli、kernel
 * 的运行时都不认 `spec.remote`，于是任务上标着「远端」，活跑在本机——静默错位。
 * 这道门在**连服务器之前**就拒，拒绝的话要说清为什么。
 */
import { ArtifactStore } from "../../src/artifacts/store.js"
import { beginRemoteAnalysis } from "../../src/project/remote-analysis.js"
import { applyRemoteLayout, previewRemoteLayout } from "../../src/project/remote-layout.js"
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

function 起一套(ssh = 假客户端, beforeSessionWrite = (_id: string): (() => void) | undefined => undefined) {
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
  const events = new SessionTranscripts({ terminalMaxChars: 10_000 })
  let readMain: ((id: string) => string | undefined) | undefined
  const artifactStore = new ArtifactStore(db)
  const backend = createWorkbenchBackend({
    artifactStore,
    projects,
    projectStore,
    runs,
    sessions,
    registry,
    events, beforeSessionWrite,
    挂上读主对话: read => { readMain = read },
    credentials: memoryCredentials(),
    tasks: new TaskStore(db),
    scratchRoot: mkdtempSync(join(tmpdir(), "dawn-scratch-")),
    remote: { store, manager },
  })
  return { server: new WorkbenchServer(backend), backend, artifactStore, sessions, projects, manager, runtime, events, readMain: (id: string) => readMain?.(id) }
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

  it("会话重新归类后不能读取原项目主对话，也不能从另一台同路径服务器读取", async () => {
    const { backend, events, readMain } = 起一套(造一台假服务器)
    const add = async (label: string) =>
      (await backend.saveConnection({ label, host: label + ".example", username: "dawn" }) as ResponseOf<"saveConnection">).id
    const connectionId = await add("one"), path = "/home/dawn/数据"
    const create = async (id: string) =>
      (await backend.createTask({ connectionId: id, agentId: "ds-chat", remoteProjectPath: path }) as ResponseOf<"createTask">).sessionId!
    const mainSessionId = await create(connectionId), sideSessionId = await create(connectionId)
    const other = await create(await add("two"))
    events.userTurn(mainSessionId, "属于原项目的内容")
    await backend.setSideSession({ mainSessionId, sideSessionId })
    expect(readMain(sideSessionId)).toContain("属于原项目的内容")
    await backend.assignRemoteProject({ connectionId, sessionId: sideSessionId, path: null, expectedProject: path })
    expect(readMain(sideSessionId)).toBeUndefined()
    await backend.setSideSession({ mainSessionId, sideSessionId })
    expect(readMain(sideSessionId)).toBeUndefined()
    await backend.setSideSession({ mainSessionId, sideSessionId: other })
    expect(readMain(other)).toBeUndefined()
  })

  it("准备发送时阻止归类和整组移除，失败后释放已取得的保护", async () => {
    let pending: string | undefined
    const locked = new Set<string>()
    const { backend, server, sessions } = 起一套(造一台假服务器, id => {
      if (id === pending) throw new Error("正在准备输入")
      locked.add(id)
      return () => { locked.delete(id) }
    })
    const { id: connectionId } = await backend.saveConnection({ label: "test", host: "fake.example", username: "dawn" }) as ResponseOf<"saveConnection">
    const path = "/home/dawn/数据"
    const create = async () => (await backend.createTask({ agentId: "ds-chat", connectionId, remoteProjectPath: path }) as ResponseOf<"createTask">).sessionId!
    const first = await create(), second = await create()
    pending = second
    const move = { sessionId: second, connectionId, expectedProject: path, path: null }
    expect(await server.handle("assignRemoteProject", move)).toMatchObject({ ok: false })
    expect(await server.handle("removeRemoteProject", { connectionId, path })).toMatchObject({ ok: false })
    expect(locked.size).toBe(0)
    expect([first, second].map(id => sessions.get(id)?.remoteProjectPath)).toEqual([path, path])
    pending = undefined
    expect(await server.handle("assignRemoteProject", move)).toMatchObject({ ok: true })
    expect(await server.handle("removeRemoteProject", { connectionId, path })).toMatchObject({ ok: true })
    expect(locked.size).toBe(0)
  })

  it("按服务器独立登记项目，离线归类只改项目归属，移除保留会话、目录和另一台的同名项目", async () => {
    const { server, backend, sessions } = 起一套(造一台假服务器)
    const create = async (label: string) => {
      const { id: connectionId } = await backend.saveConnection({ label, host: label + ".example", username: "dawn" }) as ResponseOf<"saveConnection">
      const task = await backend.createTask({ connectionId, agentId: "ds-chat", remoteProjectPath: "/home/dawn/数据" }) as ResponseOf<"createTask">
      return { connectionId, sessionId: task.sessionId! }
    }
    const a = await create("one"), b = await create("two")
    const path = "/home/dawn/数据", target = { connectionId: a.connectionId, path }
    const plain = await backend.createTask({ connectionId: a.connectionId, agentId: "ds-chat" }) as ResponseOf<"createTask">
    const move = { ...target, sessionId: plain.sessionId!, expectedProject: null }
    await backend.disconnectRemote({ id: a.connectionId })
    expect(await server.handle("assignRemoteProject", { ...move, connectionId: b.connectionId })).toMatchObject({ ok: false })
    expect(await server.handle("assignRemoteProject", move)).toMatchObject({ ok: true })
    expect(await server.handle("assignRemoteProject", move)).toMatchObject({ ok: false })
    expect(sessions.get(plain.sessionId!)).toMatchObject({ remoteProjectPath: path, remoteCwd: "/home/dawn" })
    expect(await server.handle("updateRemoteProject", { ...target, name: "一号", description: "实验" })).toMatchObject({ ok: true })
    const rows = await backend.listConnections({}) as ResponseOf<"listConnections">
    expect(rows[0]?.projects).toEqual([{ path, name: "一号", description: "实验" }])
    expect(rows[1]?.projects).toEqual([{ path }])
    expect(await server.handle("removeRemoteProject", target)).toMatchObject({ ok: true })
    expect(sessions.get(a.sessionId)?.remoteProjectPath).toBeUndefined()
    expect(sessions.get(plain.sessionId!)?.remoteCwd).toBe("/home/dawn")
    expect(sessions.get(b.sessionId)?.remoteProjectPath).toBe(path)
    await backend.connectRemote({ id: a.connectionId })
    expect(await server.handle("previewScienceLayout", target)).toMatchObject({ ok: false })
    expect(await server.handle("previewScienceLayout", { connectionId: b.connectionId, path })).toMatchObject({ ok: true, data: { root: path } })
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
    const stale = { remoteSessionId: sessionId, revision: "previous" }
    expect(await server.handle("initScienceLayout", stale)).toMatchObject({
      ok: false, error: { details: { i18n: { msgid: "请先选择服务器上的项目工作目录" } } },
    })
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
    expect(await server.handle("initScienceLayout", stale)).toMatchObject({
      ok: false, error: { details: { i18n: { msgid: "项目内容已变化，请重新预览。" } } },
    })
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

it("服务器断线只保留该会话最近的结果路径，不复用为步骤记录或跨会话展示", async () => {
  const { backend, sessions, manager, artifactStore } = 起一套(造一台假服务器)
  const { id: connectionId } = await backend.saveConnection({label:"plots",host:"plot.example",username:"dawn"}) as ResponseOf<"saveConnection">
  await backend.connectRemote({id:connectionId})
  const executor = manager.executorOf(connectionId)!
  const root = "/home/dawn/chart-project"
  await executor.mkdir(root)
  await applyRemoteLayout(executor,root,(await previewRemoteLayout(executor,root)).revision)
  const create = async () => (await backend.createTask({agentId:"ds-chat", connectionId, remoteProjectPath:root}) as ResponseOf<"createTask">).sessionId!
  const sessionId = await create(), other = await create()
  const projectId = sessions.get(sessionId)!.projectId!
  const capture = await beginRemoteAnalysis({
    executor, connectionId, root, sessionId, projectId, store:artifactStore, valid:()=>true,
  },{tool:"run_code",language:"python",code:"print(1)",toolCallId:"plot"},vi.fn())
  capture!.dispatched()
  const path="figures/plot.svg"
  await executor.writeFile(root+"/"+path,'<svg xmlns="http://www.w3.org/2000/svg"/>')
  await capture!.finish({failed:false})
  expect(await backend.listArtifacts({sessionId})).toMatchObject({analysisSteps:[{outputs:[path]}]})
  await backend.disconnectRemote({id:connectionId})
  const offline = await backend.listArtifacts({sessionId})
  expect(offline).toMatchObject({offlineResults:[path]})
  expect(offline).not.toHaveProperty("analysisSteps")
  expect(await backend.listArtifacts({sessionId:other})).toMatchObject({offlineResults:[]})
})
