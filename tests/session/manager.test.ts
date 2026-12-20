import { beforeEach, describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { migrate } from "../../src/store/schema.js"
import { SessionStore } from "../../src/store/sessions.js"
import { FakeRuntime } from "../../src/runtime/fake.js"
import { SessionManager } from "../../src/session/manager.js"
import { ProjectStore } from "../../src/store/projects.js"
import type { ProviderRegistry } from "../../src/config/schema.js"
import type { AgentRuntime, SessionSpec } from "../../src/runtime/types.js"

const registry: ProviderRegistry = {
  agents: {
    "ds-agent": { kind: "native", provider: "deepseek", model: "deepseek-flash", capabilities: ["exec"] },
    "claude-code": { kind: "pty", command: "claude", args: [], capabilities: ["mcp", "hooks"] },
  },
}

function makeManager() {
  const db = new Database(":memory:")
  migrate(db)
  const store = new SessionStore(db)
  const runtime = new FakeRuntime()
  const mgr = new SessionManager({
    store,
    registry,
    runtimes: { native: runtime, pty: runtime },
    workspaceRoot: "/tmp/dawn-test",
  })
  return { mgr, store, runtime, db }
}

/**
 * 完整的桩对象，不用 { ...fakeRuntimeInstance } 改写方法——
 * 展开只复制自有属性，类方法在原型上，展开后 attach/write/stop 会全部丢失。
 */
function stubRuntime(over: Partial<AgentRuntime> = {}): AgentRuntime {
  return {
    start: async (s) => ({ sessionId: s.sessionId, pid: 1 }),
    attach: () => () => {},
    write: () => {},
    stop: async () => {},
    ...over,
  }
}

describe("SessionManager · 创建与销毁", () => {
  it('普通批量停止允许再用；应用关闭则在落库前冻结创建、恢复和发送',async()=>{
    const{mgr,store,db}=makeManager()
    try{
      await mgr.create('ds-agent','/tmp/w');await mgr.stopAll()
      const second=await mgr.create('ds-agent','/tmp/w')
      await mgr.stopAll({closeAdmission:true});const count=store.list().length
      await expect(mgr.create('ds-agent','/tmp/w')).rejects.toThrow(/正在关闭/)
      await expect(mgr.resume(second.id)).rejects.toThrow(/正在关闭/)
      expect(()=>mgr.write(second.id,'late message','user')).toThrow(/正在关闭/)
      expect(store.list()).toHaveLength(count)
    }finally{await mgr.stopAll();db.close()}
  })
  for(const resume of [false,true])it(`批量停止等待${resume?'恢复':'新建'}中的会话，不能在启动完成后留下活跃绑定`,async()=>{
    const{mgr,store,db}=makeManager()
    const original=resume?await mgr.create('ds-agent','/tmp/w'):undefined
    if(original)await mgr.stop(original.id)
    let release!:()=>void,stops=0,settled=false
    const runtime=stubRuntime({start:async spec=>{await new Promise<void>(resolve=>release=resolve);return{sessionId:spec.sessionId,pid:1}},stop:async()=>{stops++}})
    const manager=new SessionManager({store,registry,runtimes:{native:runtime,pty:runtime},workspaceRoot:'/tmp/dawn-test'})
    const opening=original?manager.resume(original.id):manager.create('ds-agent','/tmp/w')
    const id=original?.id??store.list()[0]!.id
    const closing=manager.stopAll().then(()=>{settled=true})
    try{
      await new Promise<void>(resolve=>setImmediate(resolve));expect(settled).toBe(false)
      release();await Promise.all([opening,closing])
      expect(stops).toBe(1);expect(manager.isLive(id)).toBe(false);expect(store.get(id)?.state).toBe('exited')
    }finally{release();await Promise.allSettled([opening,closing]);await manager.stop(id);db.close()}
  })
  it('退出收尾模式保留逐会话失败，同时等待其他会话停止；普通批量停止仍兼容尽力收尾',async()=>{
    const{store,db}=makeManager();let failedId='',release!:()=>void,fail=true,settled=false
    const gate=new Promise<void>(resolve=>release=resolve)
    const runtime=stubRuntime({stop:async id=>{if(id===failedId&&fail)throw new Error('owned stop failed');await gate}})
    const manager=new SessionManager({store,registry,runtimes:{native:runtime,pty:runtime},workspaceRoot:'/tmp/dawn-test'})
    const first=await manager.create('ds-agent','/tmp/w'),second=await manager.create('ds-agent','/tmp/w');failedId=first.id
    const result=manager.stopAll({reportErrors:true}).then(()=>{settled=true;return undefined},error=>{settled=true;return error})
    try{
      await new Promise<void>(resolve=>setImmediate(resolve));expect(settled).toBe(false)
      release();expect(await result).toBeInstanceOf(AggregateError)
      expect(manager.isLive(second.id)).toBe(false);expect(manager.isLive(first.id)).toBe(true)
      await expect(manager.stopAll()).resolves.toBeUndefined()
    }finally{release();fail=false;await result;await manager.stopAll();db.close()}
  })
  it("恢复还未完成时删除：先等启动清理完成，不能留下孤儿运行时", async () => {
    const {mgr,store,db} = makeManager()
    const original = await mgr.create("ds-agent", "/tmp/w")
    await mgr.stop(original.id)
    let release!: () => void
    let stopped = 0
    const runtime = stubRuntime({start: async spec => { await new Promise<void>(r => release=r); return {sessionId:spec.sessionId,pid:1} },stop:async()=>{stopped++}})
    const manager = new SessionManager({store,registry,runtimes:{native:runtime,pty:runtime},workspaceRoot:"/tmp/dawn-test"})
    const resumed = manager.resume(original.id)
    const removed = manager.remove(original.id)
    release()
    await Promise.all([resumed,removed])
    expect(store.get(original.id)).toBeUndefined()
    expect(manager.isLive(original.id)).toBe(false)
    expect(stopped).toBe(1)
    db.close()
  })
  let ctx: ReturnType<typeof makeManager>
  beforeEach(() => {
    ctx = makeManager()
  })

  it("外部启动对账误写 exited：仍绑定的会话恢复 alive，不重建运行时", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    ctx.store.reconcileOnStartup()
    expect(ctx.mgr.isLive(s.id)).toBe(true)
    expect((await ctx.mgr.resume(s.id)).state).toBe("alive")
    expect(ctx.store.get(s.id)?.state).toBe("alive")
  })

  it("重启续接后的运行时退出仍落库并解绑", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    await ctx.mgr.stop(s.id)
    const runtime = new FakeRuntime()
    ctx.mgr = new SessionManager({ store: ctx.store, registry, runtimes: {native: runtime, pty: runtime}, workspaceRoot: "/tmp/dawn-test" })
    await ctx.mgr.resume(s.id)
    await runtime.stop(s.id)
    expect(ctx.store.get(s.id)?.state).toBe("exited")
    expect(ctx.mgr.isLive(s.id)).toBe(false)
  })

  it("缺少远端 PTY 运行时在落库前失败，不留下 starting 会话", async () => {
    await expect(ctx.mgr.create("claude-code", "/tmp/dawn-unused-remote", {remote:{connectionId:"remote-test",executor:{exec:async()=>({code:0,stdout:"",stderr:""}),readFile:async()=>Buffer.alloc(0),writeFile:async()=>{}},cwd:{get:()=>"/server/home",set:()=>{}}}})).rejects.toThrow("没有装配远端终端")
    expect(ctx.store.list()).toHaveLength(0)
  })

  it("创建会话：先落库，再启动运行时", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    expect(ctx.store.get(s.id)?.state).toBe("alive")
    expect(s.agentId).toBe("ds-agent")
  })

  it("pty agent 同样可创建", async () => {
    const s = await ctx.mgr.create("claude-code", "/tmp/w")
    expect(ctx.store.get(s.id)?.state).toBe("alive")
  })

  it("未知 agentId 响亮报错，且不留下任何记录", async () => {
    await expect(ctx.mgr.create("nope", "/tmp/w")).rejects.toThrow(/nope/)
    expect(ctx.store.list()).toHaveLength(0)
  })

  it("native agent 的 spec 带上 provider 与 model —— 不再是 baseUrl + apiKey", async () => {
    let seen: SessionSpec | undefined
    const db = new Database(":memory:")
    migrate(db)
    const store = new SessionStore(db)
    const rt = stubRuntime({
      start: async (s) => {
        seen = s
        return { sessionId: s.sessionId, pid: 1 }
      },
    })
    const mgr = new SessionManager({
      store, registry, runtimes: { native: rt, pty: rt }, workspaceRoot: "/tmp/x",
    })
    await mgr.create("ds-agent", "/tmp/w")
    // 连接细节与凭证都交给 pi，上层只说「哪个 provider 的哪个模型」
    expect(seen?.native).toEqual({ provider: "deepseek", model: "deepseek-flash" })
  })

  it("pty agent 的 spec 不带 native", async () => {
    let seen: SessionSpec | undefined
    const db = new Database(":memory:")
    migrate(db)
    const store = new SessionStore(db)
    const rt = stubRuntime({
      start: async (s) => {
        seen = s
        return { sessionId: s.sessionId, pid: 1 }
      },
    })
    const mgr = new SessionManager({
      store, registry, runtimes: { native: rt, pty: rt }, workspaceRoot: "/tmp/x",
    })
    await mgr.create("claude-code", "/tmp/w")
    expect(seen?.native).toBeUndefined()
  })

  it("运行时启动失败时，会话被标为 exited 而非留在 starting", async () => {
    const failing = stubRuntime({
      start: async () => {
        throw new Error("boom")
      },
    })
    const db = new Database(":memory:")
    migrate(db)
    const store = new SessionStore(db)
    const mgr = new SessionManager({
      store, registry, runtimes: { native: failing, pty: failing }, workspaceRoot: "/tmp/x",
    })
    await expect(mgr.create("ds-agent", "/tmp/w")).rejects.toThrow(/boom/)
    const rec = store.list()[0]
    expect(rec?.state).toBe("exited")
  })

  it("停止会话后状态落库为 exited", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    await ctx.mgr.stop(s.id)
    expect(ctx.store.get(s.id)?.state).toBe("exited")
  })

  it("运行时自行退出时，exitCode 被回写入库", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    await ctx.runtime.stop(s.id) // 绕过 manager，模拟进程自己死掉
    expect(ctx.store.get(s.id)?.state).toBe("exited")
    expect(ctx.store.get(s.id)?.exitCode).toBe(0)
  })

  it("list 返回落库的会话", async () => {
    await ctx.mgr.create("ds-agent", "/tmp/w")
    await ctx.mgr.create("claude-code", "/tmp/w")
    expect(ctx.mgr.list()).toHaveLength(2)
  })
})

describe("SessionManager · 写权守卫", () => {
  let ctx: ReturnType<typeof makeManager>
  beforeEach(() => {
    ctx = makeManager()
  })

  it("写入需要持有租约，无租约时抛错", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    expect(() => ctx.mgr.write(s.id, "hi", "engine")).toThrow(/租约/)
  })

  it("原生会话出队前重新核对用户租约及关闭状态", async () => {
    let check: (() => void) | undefined
    const runtime = stubRuntime({ start: async spec => {
      check = spec.assertGoalWrite
      return { sessionId: spec.sessionId, pid: 1 }
    } })
    const mgr = new SessionManager({ store: ctx.store, registry, runtimes: { native: runtime, pty: runtime }, workspaceRoot: "/tmp/dawn-test" })
    const s = await mgr.create("ds-agent", "/tmp/w")
    mgr.leases.acquire(s.id, "user")
    expect(check).toBeTypeOf("function")
    expect(() => check!()).not.toThrow()
    mgr.leases.release(s.id)
    mgr.leases.acquire(s.id, "engine")
    expect(() => check!()).toThrow(/租约/)
    await mgr.stopAll({ closeAdmission: true })
    expect(() => check!()).toThrow(/正在关闭/)
  })

  it("持有租约后可写入", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    ctx.mgr.leases.acquire(s.id, "engine")
    const seen: string[] = []
    ctx.mgr.attach(s.id, (e) => {
      if (e.kind === "output") seen.push(e.data)
    })
    ctx.mgr.write(s.id, "hi", "engine")
    expect(seen).toEqual(["echo:hi"])
  })

  it("用户抢占后，engine 无法再写入", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    ctx.mgr.leases.acquire(s.id, "engine")
    ctx.mgr.leases.acquire(s.id, "user")
    expect(() => ctx.mgr.write(s.id, "x", "engine")).toThrow(/租约/)
  })

  it("抢占后 user 自己可以写", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    ctx.mgr.leases.acquire(s.id, "engine")
    ctx.mgr.leases.acquire(s.id, "user")
    const seen: string[] = []
    ctx.mgr.attach(s.id, (e) => {
      if (e.kind === "output") seen.push(e.data)
    })
    ctx.mgr.write(s.id, "mine", "user")
    expect(seen).toEqual(["echo:mine"])
  })

  it("stop 会释放租约", async () => {
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    ctx.mgr.leases.acquire(s.id, "engine")
    await ctx.mgr.stop(s.id)
    expect(ctx.mgr.leases.current(s.id)).toBeUndefined()
  })

  it("对未在本进程活动的会话附加观察者会报错", () => {
    expect(() => ctx.mgr.attach("nope", () => {})).toThrow(/nope/)
  })
})

describe("SessionManager · 启动对账", () => {
  it("残留的 alive 记录被显式修正", () => {
    const ctx = makeManager()
    ctx.store.insert({
      id: "stale",
      agentId: "ds-agent",
      workspace: "/w",
      sessionDir: "/w/.dawn/stale",
      state: "alive",
      createdAt: "2026-08-05T00:00:00Z",
    })
    expect(ctx.mgr.reconcileOnStartup()).toBe(1)
    expect(ctx.store.get("stale")?.state).toBe("exited")
  })
})

describe("SessionManager · 按 agent 定义构造 pty runtime", () => {
  // 计划的 CLI 把 pty runtime 写死成 command:'claude'，这样 registry 里
  // 命令不同的 pty agent（如 codex）会错误地起成 claude。
  // G1 判据之一是「四个会话能并存」，混合不同 CLI 的场景必须成立。
  it("ptyRuntimeFor 优先于 runtimes.pty，且能拿到该 agent 的定义", async () => {
    const db = new Database(":memory:")
    migrate(db)
    const store = new SessionStore(db)
    const wrong = stubRuntime()
    const seen: { agentId: string; command: string }[] = []

    const mgr = new SessionManager({
      store,
      registry,
      runtimes: { native: stubRuntime(), pty: wrong },
      ptyRuntimeFor: (agentId, def) => {
        seen.push({ agentId, command: def.command })
        return stubRuntime()
      },
      workspaceRoot: "/tmp/x",
    })

    await mgr.create("claude-code", "/tmp/w")
    expect(seen).toEqual([{ agentId: "claude-code", command: "claude" }])
  })

  it("未提供 ptyRuntimeFor 时回退到 runtimes.pty", async () => {
    const db = new Database(":memory:")
    migrate(db)
    const store = new SessionStore(db)
    let used = false
    const mgr = new SessionManager({
      store,
      registry,
      runtimes: {
        native: stubRuntime(),
        pty: stubRuntime({
          start: async (s) => {
            used = true
            return { sessionId: s.sessionId, pid: 1 }
          },
        }),
      },
      workspaceRoot: "/tmp/x",
    })
    await mgr.create("claude-code", "/tmp/w")
    expect(used).toBe(true)
  })

  it("native agent 不走 ptyRuntimeFor", async () => {
    const db = new Database(":memory:")
    migrate(db)
    const store = new SessionStore(db)
    let called = false
    const mgr = new SessionManager({
      store,
      registry,
      runtimes: { native: stubRuntime(), pty: stubRuntime() },
      ptyRuntimeFor: () => {
        called = true
        return stubRuntime()
      },
      workspaceRoot: "/tmp/x",
    })
    await mgr.create("ds-agent", "/tmp/w")
    expect(called).toBe(false)
  })
})

describe("SessionManager · 项目归属", () => {
  // Part 1 发现的缺口：create() 原本不带 projectId，导致通过它建的会话
  // 不挂在任何项目下，ProjectManager.sessions() 永远返回空。
  it("create 可指定 projectId 并落库", async () => {
    const ctx = makeManager()
    // 外键约束要求项目先存在——会话不能挂到不存在的项目上
    new ProjectStore(ctx.db).insert({
      projectId: "p1", name: "w", workspace: "/tmp/w", createdAt: "2026-08-08T00:00:00Z",
    })
    const s = await ctx.mgr.create("ds-agent", "/tmp/w", { projectId: "p1" })
    expect(ctx.store.get(s.id)?.projectId).toBe("p1")
  })

  it("指向不存在的项目会被外键拒绝 —— 数据库层不允许悬空归属", async () => {
    const ctx = makeManager()
    await expect(ctx.mgr.create("ds-agent", "/tmp/w", { projectId: "nope" })).rejects.toThrow(
      /FOREIGN KEY/i,
    )
  })

  it("不指定 projectId 时留空，而不是编一个 —— 不变式 5", async () => {
    const ctx = makeManager()
    const s = await ctx.mgr.create("ds-agent", "/tmp/w")
    expect(ctx.store.get(s.id)?.projectId).toBeUndefined()
  })
})

describe("SessionManager · 凭证在建会话时解析", () => {
  // 2026-08-08 行为变更：配置加载不再因缺凭证失败（桌面应用不该起不来）。
  // 失败推迟到这里——这才是真正需要凭证的时刻，报错也才有可操作性。
  const noKeyRegistry: ProviderRegistry = {
    agents: {
      "ds-agent": { kind: "native", provider: "deepseek", model: "deepseek-flash", capabilities: ["chat"] },
      "claude-code": { kind: "pty", command: "claude", args: [], capabilities: [] },
    },
  }

  function mgrWith(over: Partial<ConstructorParameters<typeof SessionManager>[0]> = {}) {
    const db = new Database(":memory:")
    migrate(db)
    const store = new SessionStore(db)
    const rt = new FakeRuntime()
    return new SessionManager({
      store, registry: noKeyRegistry,
      runtimes: { native: rt, pty: rt },
      workspaceRoot: "/tmp/x",
      // 默认「一个都没配」。**不注入时管理器不做检查**——CLI 场景下凭证由 pi
      // 自己从环境变量解析，管理器无从知晓，那时不该抢着报错
      hasCredential: () => false,
      ...over,
    })
  }

  it("native agent 缺凭证时报错，且说清楚去哪配", async () => {
    await expect(mgrWith().create("ds-agent", "/tmp/w")).rejects.toThrow(/未配置凭证/)
  })

  it("报错点名是哪个 provider", async () => {
    await expect(mgrWith().create("ds-agent", "/tmp/w")).rejects.toThrow(/"deepseek"/)
  })

  it("凭证已配置时放行 —— app 的凭证库从这里回答有无", async () => {
    const mgr = mgrWith({ hasCredential: (id: string) => id === "deepseek" })
    const s = await mgr.create("ds-agent", "/tmp/w")
    expect(s.agentId).toBe("ds-agent")
  })

  // 「配置里写死的 apiKey 优先于解析器」一条已删除：
  // 返工 R2 之后配置文件里根本没有 apiKey 字段，凭证只有一个来源（app 的凭证库）。
  // **少一个来源就少一处「谁覆盖谁」的规则要记。**

  it("pty agent 不需要凭证，缺了也能起 —— 它用的是自己的登录态", async () => {
    const s = await mgrWith().create("claude-code", "/tmp/w")
    expect(s.agentId).toBe("claude-code")
  })
})

describe("DAWN 不该在用户的仓库里留下痕迹", () => {
  /**
   * **2026-08-09 由 e2e「外部改文件切回来」撞出来的缺陷。**
   *
   * 会话目录是 `<workspace>/.dawn/sessions/<id>`——**写在用户的仓库里**。
   * 里面是 pi 的 session jsonl、工具输出转储、mcp.json 之类的内部记录。
   * 它们对 git 是可见的未跟踪文件，于是有三层后果，第二层最严重：
   *
   *   1. 产出栏把 DAWN 自己的账本当成 agent 的产出报出来
   *   2. **用户自己的 `git status` 也脏了**——应用在别人的仓库里拉屎
   *   3. 逐次溯源的每一条差集都带着这些噪声
   *
   * 修法是让这个目录**自我忽略**（`.dawn/.gitignore` 内容 `*`）。
   * 选它而不是「在 git-facts 里过滤 `.dawn/`」，因为后者只修第 1 层，
   * 用户的 `git status` 照样脏；也不是把目录挪出工作区，
   * 那会改掉「会话数据跟着项目走」的语义，且 `sessionDir` 已经落了库。
   *
   * 它写在 `.dawn/` **里面**，所以**不碰用户根目录的 `.gitignore`**。
   */
  it("建会话时写出自忽略的 .dawn/.gitignore", async () => {
    const ws = mkdtempSync(join(tmpdir(), "dawn-mgr-"))
    await makeManager().mgr.create("ds-agent", ws)
    expect(readFileSync(join(ws, ".dawn", ".gitignore"), "utf8").trim()).toBe("*")
    rmSync(ws, { recursive: true, force: true })
  })

  it("**git 因此看不见它** —— 这才是这条规则真正要的结果", async () => {
    const ws = mkdtempSync(join(tmpdir(), "dawn-mgr-git-"))
    const git = (...args: string[]) => execFileSync("git", args, { cwd: ws, stdio: "pipe" })
    git("init", "-q")
    git("config", "user.email", "t@example.com")
    git("config", "user.name", "t")
    writeFileSync(join(ws, "seed.txt"), "seed\n")
    git("add", "-A")
    git("commit", "-qm", "seed")

    const s = await makeManager().mgr.create("ds-agent", ws)
    /**
     * **往会话目录里真写一个文件。** 少了这一步这条测试是空的——
     * `FakeRuntime` 什么都不写，`.dawn/` 于是只有 `.gitignore`，
     * 那时它会因为「本来就没东西」而绿，而不是因为忽略生效。
     * 真实运行时往这里写的是 pi 的 session jsonl、工具输出转储之类。
     */
    mkdirSync(s.sessionDir, { recursive: true })
    writeFileSync(join(s.sessionDir, "会话记录.jsonl"), "{}\n")

    // 未跟踪文件全都要，**唯独不该有 .dawn**
    const status = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: ws,
      encoding: "utf8",
    })
    expect(status).not.toContain(".dawn")
    // 而作者自己的新文件照样看得见——**别把忽略做成一把过宽的刀**
    writeFileSync(join(ws, "作者的.py"), "x\n")
    expect(
      execFileSync(
        "git",
        // **和产品用同一个标志。** 不带它的话 git 会把中文名写成八进制转义，
        // 断言会因为一个与本条规则无关的原因红——那正是 `git-facts.ts` 修过的坑
        ["-c", "core.quotePath=false", "status", "--porcelain", "--untracked-files=all"],
        { cwd: ws, encoding: "utf8" },
      ),
    ).toContain("作者的.py")
    rmSync(ws, { recursive: true, force: true })
  })

  it("已经存在的 .gitignore 不被重写 —— 不覆盖用户可能改过的东西", async () => {
    const ws = mkdtempSync(join(tmpdir(), "dawn-mgr-keep-"))
    mkdirSync(join(ws, ".dawn"), { recursive: true })
    writeFileSync(join(ws, ".dawn", ".gitignore"), "# 我自己改的\n*\n")
    await makeManager().mgr.create("ds-agent", ws)
    expect(readFileSync(join(ws, ".dawn", ".gitignore"), "utf8")).toContain("我自己改的")
    rmSync(ws, { recursive: true, force: true })
  })
})

/**
 * **上次留下的终端尸体在启动时清掉**（2026-08-21，作者报的：*「我点开终端的时候，
 * 发现有很多已经死掉的终端」*）。
 *
 * 终端（pty）没有任何可恢复的东西：进程没了，屏幕上的字节也没存。
 * 把它们标成 exited 再摆回 dock 里，人看到的是一排「已结束」的标签，
 * 而每一条都只能按 × 送走。对话会话不一样——它有转录、有账本，**只标不删**。
 */
describe("SessionManager · 启动对账", () => {
  it("终端的残留记录直接删掉；对话的只标 exited", async () => {
    const ctx = makeManager()
    const 终端 = await ctx.mgr.create("claude-code", "/tmp/w")
    const 对话 = await ctx.mgr.create("ds-agent", "/tmp/w")
    // 模拟进程换了一代：bound 清空、库里还是 alive
    const mgr2 = new SessionManager({
      store: ctx.store,
      registry,
      runtimes: { native: ctx.runtime, pty: ctx.runtime },
      workspaceRoot: "/tmp/dawn-test",
    })
    mgr2.reconcileOnStartup()
    expect(ctx.store.get(终端.id), "终端尸体还在库里").toBeUndefined()
    expect(ctx.store.get(对话.id)?.state).toBe("exited")
  })
})
