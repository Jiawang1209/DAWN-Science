import { afterEach, expect, it, vi } from "vitest"
import Database from "better-sqlite3"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ArtifactStore } from "../../src/artifacts/store.js"
import { ProjectManager } from "../../src/project/manager.js"
import { SessionManager } from "../../src/session/manager.js"
import { SessionStore } from "../../src/store/sessions.js"
import { ConnectionStore } from "../../src/store/connections.js"
import { ProjectStore } from "../../src/store/projects.js"
import { RunStore } from "../../src/store/runs.js"
import { TaskStore } from "../../src/store/tasks.js"
import { migrate } from "../../src/store/schema.js"
import { FakeRuntime } from "../../src/runtime/fake.js"
import { SessionTranscripts } from "../../src/workbench/events.js"
import { createWorkbenchBackend } from "../../src/workbench/backend.js"
import { memoryCredentials } from "../helpers/credentials.js"
import { reportIndex, updateAnalysisReports } from "../../src/project/analysis-reports.js"
import { RemoteExecutor } from "../../src/remote/ssh.js"
import { 假口令, 造一台假服务器, 重置假机器 } from "../../src/remote/fake-ssh.js"
import { applyRemoteLayout, previewRemoteLayout } from "../../src/project/remote-layout.js"
import { beginRemoteAnalysis } from "../../src/project/remote-analysis.js"

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const f of cleanup.splice(0)) await f()
})
const hash = (s: string) => createHash("sha256").update(s).digest("hex")
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "dawn-relocate-")))
  const db = new Database(":memory:")
  migrate(db)
  const projectStore = new ProjectStore(db),
    store = new SessionStore(db),
    runs = new RunStore(db),
    tasks = new TaskStore(db),
    artifactStore = new ArtifactStore(db)
  const registry = { agents: { chat: { kind: "native" as const, provider: "p", model: "m", capabilities: [] } } }
  const runtime = new FakeRuntime()
  const sessions = new SessionManager({
    store,
    registry,
    runtimes: { native: runtime, pty: runtime },
    workspaceRoot: root,
  })
  const projects = new ProjectManager({ projects: projectStore, sessions: store, runs, registry })
  const events = new SessionTranscripts({ terminalMaxChars: 1000 })
  const connections = new ConnectionStore(db)
  let executor: RemoteExecutor | undefined
  const backend = createWorkbenchBackend({
    projects,
    projectStore,
    sessions,
    registry,
    events,
    runs,
    tasks,
    artifactStore,
    scratchRoot: join(root, "temporary"),
    credentials: memoryCredentials(),
    remote: { store: connections, manager: { executorOf: () => executor } as never },
  })
  cleanup.push(async () => {
    await sessions.stopAll()
    executor?.close()
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const record = projects.create({ name: "原项目", parentDirectory: root, scienceLayout: true })
  return {
    root,
    record,
    backend,
    store,
    connections,
    tasks,
    artifactStore,
    cache: projectStore.recovery,
    connect: (ex: RemoteExecutor) => (executor = ex),
  }
}

it("文件夹移走后只读，错选目录不会改变会话，恢复后步骤、脚本、文件历史和后续版本仍属于原项目", async () => {
  const { root, record, backend, store, cache, tasks, artifactStore } = setup()
  const { projectId, workspace } = record
  const { sessionId } = (await backend.createTask({ workspace, agentId: "chat" })) as { sessionId: string }
  const scope = { projectId, workspace, sessionId }
  const dir = store.get(sessionId)!.sessionDir
  mkdirSync(join(dir, "pi", "sessions"), { recursive: true })
  writeFileSync(
    join(dir, "pi", "sessions", "1.jsonl"),
    JSON.stringify({ type: "session", id: "test", cwd: workspace }) + "\n",
  )
  const script = "analysis/scripts/test.R",
    output = "results/tables/result.csv"
  const code = "print(1)"
  const ex = {
    ...scope,
    id: "e",
    status: "captured" as const,
    dispatch: "completed" as const,
    createdAt: new Date().toISOString(),
    tool: "notebook",
    language: "R",
    code,
    codeSha256: hash(code),
    gaps: [],
  }
  artifactStore.putExecution(ex)
  const input = artifactStore.observe(scope, {
    path: script,
    relation: "declared_input",
    attribution: "declared",
    executionId: ex.id,
    gaps: [],
    sha256: hash(code),
    bytes: code.length,
  })
  const result = artifactStore.observe(scope, {
    path: output,
    relation: "changed",
    attribution: "observed",
    executionId: ex.id,
    gaps: [],
    sha256: hash("a\n1"),
    bytes: 3,
  })
  writeFileSync(join(workspace, script), code)
  writeFileSync(join(workspace, output), "a\n1")
  updateAnalysisReports(ex, [input, result])
  const before = await backend.listArtifacts({ sessionId })
  expect(before).toMatchObject({ analysisSteps: [{ script, version: hash(code), outputs: [output] }] })
  await backend.readFile({ sessionId, path: output })
  cache.rememberTurns(sessionId, [{ id: "u", type: "turn", text: "之前的问题", who: "user", final: true }])
  const destination = join(root, "移动后")
  renameSync(workspace, destination)
  expect(await backend.projectFolderIssues({})).toEqual([{ path: workspace, reason: "missing" }])
  expect(await backend.subscribeSession({ sessionId })).toMatchObject({
    state: "exited",
    items: [{ text: "之前的问题" }],
  })
  expect(await backend.projectHistoryFiles({ sessionId, path: output })).toMatchObject({
    paths: [output],
    preview: { kind: "table" },
  })
  await expect(backend.writeToSession({ sessionId, as: "user", data: "test" })).rejects.toThrow("项目文件夹不可用")
  await expect(backend.createTask({ agentId: "chat", contextFromSessionId: sessionId })).rejects.toThrow(
    "项目文件夹不可用",
  )
  await expect(backend.createTask({ agentId: "chat", workspace })).rejects.toThrow("项目文件夹不可用")
  await expect(backend.relocateProjectFolder({ path: workspace, destination: root })).rejects.toThrow()
  expect(store.get(sessionId)!.workspace).toBe(workspace)
  expect(existsSync(workspace)).toBe(false)
  mkdirSync(workspace)
  expect(await backend.projectFolderIssues({})).toMatchObject([{ reason: "history" }])
  await expect(backend.createTask({ agentId: "chat", workspace })).rejects.toThrow()
  expect(existsSync(join(workspace, ".dawn"))).toBe(false)
  await backend.relocateProjectFolder({ path: workspace, destination })
  expect(store.get(sessionId)).toMatchObject({
    projectId,
    workspace: destination,
    sessionDir: join(destination, ".dawn", "sessions", sessionId),
  })
  expect(tasks.list()[0]?.workspace).toBe(destination)
  expect(await backend.projectFolderIssues({})).toEqual([])
  expect(await backend.listArtifacts({ sessionId })).toEqual(before)
  const moved = { ...scope, workspace: destination }
  const next = artifactStore.observe(moved, {
    path: output,
    relation: "changed",
    attribution: "observed",
    gaps: [],
    sha256: hash("a\n2"),
    bytes: 3,
  })
  expect(next.fileId).toBe(result.fileId)
  expect(artifactStore.history(moved, output, 10)).toMatchObject([
    { id: next.id },
    { id: result.id, workspace: destination },
  ])
  expect(existsSync(join(workspace, ".dawn"))).toBe(false)
})

it("同一台服务器重新定位后保留执行凭据、脚本版本和子目录，服务器离线时只读", async () => {
  const { record, backend, store, connections, artifactStore, connect } = setup()
  const { projectId, workspace } = record
  const sessionId = "remote",
    connectionId = "server",
    root = "/home/dawn/project",
    to = "/home/dawn/新位置"
  const createdAt = new Date().toISOString()
  connections.insert({
    id: connectionId,
    host: "fake",
    username: "test",
    port: 22,
    label: "demo",
    sortOrder: 1,
    createdAt,
  })
  connections.rememberProject(connectionId, root)
  const sessionDir = join(workspace, ".dawn", "sessions", sessionId)
  store.insert({
    id: sessionId,
    agentId: "chat",
    state: "exited",
    workspace,
    projectId,
    sessionDir,
    connectionId,
    remoteProjectPath: root,
    remoteCwd: root + "/results",
    createdAt,
  })
  expect(await backend.projectFolderIssues({})).toEqual([{ path: root, connectionId, reason: "offline" }])
  await expect(backend.writeToSession({ sessionId, as: "user", data: "new" })).rejects.toThrow("项目文件夹不可用")
  重置假机器()
  const executor = connect(
    new RemoteExecutor({ config: { host: "h", username: "u", password: 假口令 }, createClient: 造一台假服务器 }),
  )
  await executor.connect()
  expect(await backend.projectFolderIssues({})).toMatchObject([{ reason: "missing" }])
  const script = "analysis/scripts/01_test.py",
    file = "results/tables/result.csv"
  const layout = async (path: string) => {
    await executor.mkdir(path)
    await applyRemoteLayout(executor, path, (await previewRemoteLayout(executor, path)).revision)
  }
  await layout(root)
  await executor.writeFile(root + "/" + script, "print(4)")
  const capture = await beginRemoteAnalysis(
    { executor, connectionId, root, sessionId, projectId, store: artifactStore, valid: () => true },
    {
      tool: "bash",
      code: JSON.stringify({ command: "python3 " + script, description: "数值" }),
      toolCallId: "tool",
    },
    vi.fn(),
  )
  capture!.dispatched()
  await executor.writeFile(root + "/" + file, "a\n4")
  await capture!.finish({ failed: false, reportOutput: "4" })
  const files = await Promise.all(
    [reportIndex, script, file].map(async (path) => ({ path, data: await executor.readFile(root + "/" + path) })),
  )
  重置假机器()
  await layout(to)
  for (const { path, data } of files) await executor.writeFile(to + "/" + path, data.toString())
  await backend.relocateProjectFolder({ path: root, destination: to, connectionId })
  expect(connections.projects(connectionId)).toEqual([{ path: to }])
  expect(store.get(sessionId)).toMatchObject({ remoteProjectPath: to, remoteCwd: to + "/results", sessionDir })
  expect(await backend.listArtifacts({ sessionId })).toMatchObject({
    analysisSteps: [{ script: to + "/" + script, outputs: [file], version: hash("print(4)") }],
  })
})
