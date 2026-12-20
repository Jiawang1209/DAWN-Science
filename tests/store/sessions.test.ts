import { beforeEach, describe, expect, it } from "vitest"
import Database from "better-sqlite3"
import { migrate, SCHEMA_VERSION } from "../../src/store/schema.js"
import { ConnectionStore } from "../../src/store/connections.js"
import { SessionStore } from "../../src/store/sessions.js"

function makeDb(): Database.Database {
  const db = new Database(":memory:")
  migrate(db)
  return db
}

function makeStore(): SessionStore {
  return new SessionStore(makeDb())
}

const base = {
  agentId: "a",
  workspace: "/w",
  state: "starting" as const,
  createdAt: "2026-08-06T00:00:00Z",
}

describe("migrate", () => {
  it("升级旧库不会把上次 cd 的位置当作已选项目", () => {
    const db = makeDb()
    new SessionStore(db).insert({ ...base, id: "legacy", sessionDir: "/w/legacy", connectionId: "host", remoteCwd: "/tmp" })
    db.exec("ALTER TABLE sessions DROP COLUMN remote_project_path; UPDATE schema_meta SET value = '21' WHERE key = 'version'")
    migrate(db)
    const saved = new SessionStore(db).get("legacy")
    expect(saved?.remoteCwd).toBe("/tmp")
    expect(saved?.remoteProjectPath).toBeUndefined()
  })

  it("从 v22 按服务器和已选目录恢复项目，去重且忽略普通工作目录", () => {
    const db = makeDb()
    const connections = new ConnectionStore(db)
    const sessions = new SessionStore(db)
    for (const id of ["alpha", "beta"]) {
      connections.insert({ id, host: id, username: "dawn", label: id, port: 22, sortOrder: 0, createdAt: base.createdAt })
      for (const suffix of ["a", "b", "loose"]) {
        sessions.insert({
          ...base, id: id + suffix, connectionId: id, sessionDir: "/w/" + id + suffix, remoteCwd: "/tmp",
          ...(suffix === "loose" ? {} : { remoteProjectPath: "/work/data" }),
        })
      }
    }
    db.exec("DROP TABLE remote_projects; UPDATE schema_meta SET value = '22' WHERE key = 'version'")
    migrate(db)
    for (const id of ["alpha", "beta"]) {
      expect(connections.projects(id).map(p => p.path)).toEqual(["/work/data"])
    }
    expect(sessions.get("alphaloose")?.remoteProjectPath).toBeUndefined()
  })

  it("记录 schema 版本", () => {
    const db = makeDb()
    const row = db.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get() as
      | { value: string }
      | undefined
    expect(row?.value).toBe(String(SCHEMA_VERSION))
  })

  it("可重复执行而不报错（幂等）", () => {
    const db = makeDb()
    expect(() => migrate(db)).not.toThrow()
    expect(() => migrate(db)).not.toThrow()
  })

  it("CHECK 约束拒绝非法 state —— 数据库自己也要防线，不只靠应用层", () => {
    const db = makeDb()
    expect(() =>
      db
        .prepare(
          `INSERT INTO sessions (id, agent_id, workspace, session_dir, state, created_at)
           VALUES ('x','a','/w','/w/.dawn/x','zombie','2026-08-06T00:00:00Z')`,
        )
        .run(),
    ).toThrow()
  })
})

describe("SessionStore", () => {
  let store: SessionStore
  beforeEach(() => {
    store = makeStore()
  })

  it("远端会话移动只与同一个项目的邻居换位", () => {
    for (const id of ["first", "other", "loose", "last"]) {
      store.insert({
        ...base, id, sessionDir: "/w/" + id, connectionId: "host", remoteCwd: "/tmp",
        ...(id === "loose" ? {} : { remoteProjectPath: id === "other" ? "/beta/data" : "/alpha/data" }),
      })
    }
    const rank = (id: string) => store.get(id)!.sortOrder
    const before = ["first", "other", "loose", "last"].map(rank)
    expect(store.move("first", "up")).toBe(true)
    expect(["last", "other", "loose", "first"].map(rank)).toEqual(before)
    expect(store.move("other", "down")).toBe(false)
    expect(store.move("loose", "up")).toBe(false)
  })

  it("远端项目跨重载保留，后续 cd 只更新工作目录，同机的其他会话不受影响", () => {
    const db = makeDb()
    for (const id of ["one", "two"]) new SessionStore(db).insert({
      ...base, id, sessionDir: "/w/" + id, connectionId: "host", remoteCwd: "/home/user",
    })
    store = new SessionStore(db)
    store.setRemoteProject("one", "/work/研究")
    expect(store.get("one")).toMatchObject({remoteCwd: "/work/研究", remoteProjectPath: "/work/研究"})
    store.setRemoteCwd("one", "/tmp")
    migrate(db)
    expect(new SessionStore(db).get("one")).toMatchObject({remoteCwd: "/tmp", remoteProjectPath: "/work/研究"})
    expect(store.get("two")?.remoteCwd).toBe("/home/user")
    expect(store.get("two")?.remoteProjectPath).toBeUndefined()
  })

  it("插入后可按 id 读回", () => {
    store.insert({ ...base, id: "s1", agentId: "claude-code", workspace: "/tmp/w", sessionDir: "/tmp/w/.dawn/s1" })
    const got = store.get("s1")
    expect(got?.agentId).toBe("claude-code")
    expect(got?.state).toBe("starting")
  })

  it("读取不存在的会话返回 undefined", () => {
    expect(store.get("nope")).toBeUndefined()
  })

  it("未提供的可选字段不出现在记录里（而非为 null）", () => {
    store.insert({ ...base, id: "s1", sessionDir: "/w/.dawn/s1" })
    const got = store.get("s1")!
    expect("pid" in got).toBe(false)
    expect("exitCode" in got).toBe(false)
  })

  it("更新状态与退出码", () => {
    store.insert({ ...base, id: "s1", sessionDir: "/w/.dawn/s1" })
    store.updateState("s1", "exited", { exitCode: 3 })
    const got = store.get("s1")
    expect(got?.state).toBe("exited")
    expect(got?.exitCode).toBe(3)
  })

  it("updateState 不覆盖本次未提供的既有字段", () => {
    store.insert({ ...base, id: "s1", sessionDir: "/w/.dawn/s1" })
    store.updateState("s1", "alive", { pid: 4242 })
    store.updateState("s1", "exited", { exitCode: 0 }) // 没传 pid
    const got = store.get("s1")!
    expect(got.pid).toBe(4242) // pid 必须还在
    expect(got.exitCode).toBe(0)
  })

  it("列出所有会话", () => {
    for (const id of ["s1", "s2"]) {
      store.insert({ ...base, id, state: "alive", sessionDir: `/w/.dawn/${id}` })
    }
    expect(store.list().map((s) => s.id).sort()).toEqual(["s1", "s2"])
  })

  it("重启恢复：把残留的 starting/alive 显式标为 exited，而非静默沿用", () => {
    store.insert({ ...base, id: "s1", state: "alive", sessionDir: "/w/.dawn/s1" })
    const n = store.reconcileOnStartup()
    expect(n).toBe(1)
    expect(store.get("s1")?.state).toBe("exited")
  })

  it("重启恢复：starting 与 alive 都要处理，且不碰已 exited 的", () => {
    store.insert({ ...base, id: "s1", state: "starting", sessionDir: "/w/.dawn/s1" })
    store.insert({ ...base, id: "s2", state: "alive", sessionDir: "/w/.dawn/s2" })
    store.insert({ ...base, id: "s3", state: "exited", sessionDir: "/w/.dawn/s3" })
    store.updateState("s3", "exited", { exitCode: 7 })

    expect(store.reconcileOnStartup()).toBe(2)
    expect(store.get("s1")?.state).toBe("exited")
    expect(store.get("s2")?.state).toBe("exited")
    expect(store.get("s3")?.exitCode).toBe(7) // 原有退出码不被抹掉
  })

  it("重启恢复：无残留时返回 0", () => {
    expect(store.reconcileOnStartup()).toBe(0)
  })
})

describe("codex 的续接凭据（①-C · v5）", () => {
  /**
   * **`thread_id` 丢了等于会话断了。**
   *
   * codex 一轮一个进程，多轮全靠 `codex exec resume <thread_id>`。
   * 进程随时会退出，所以它**一拿到就落库**，不留在内存里。
   */
  it("写得进、读得出", () => {
    const store = makeStore()
    const rec = { ...base, id: "s1", sessionDir: "/w/.dawn/s1" }
    store.insert(rec)
    store.setCliThreadId(rec.id, "线程-42")
    expect(store.get(rec.id)?.cliThreadId).toBe("线程-42")
  })

  it("**没设过就是缺省，不是空串** —— claude 会话恒为缺省（它用不上）", () => {
    const store = makeStore()
    const rec = { ...base, id: "s1", sessionDir: "/w/.dawn/s1" }
    store.insert(rec)
    expect("cliThreadId" in (store.get(rec.id) as object)).toBe(false)
  })

  it("可以更新 —— 同一个会话换了线程时要盖掉旧的", () => {
    const store = makeStore()
    const rec = { ...base, id: "s1", sessionDir: "/w/.dawn/s1" }
    store.insert(rec)
    store.setCliThreadId(rec.id, "旧")
    store.setCliThreadId(rec.id, "新")
    expect(store.get(rec.id)?.cliThreadId).toBe("新")
  })
})
