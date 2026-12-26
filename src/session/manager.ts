/**
 * 会话生命周期管理（Task 1.6）。
 *
 * **核心约束：状态先落库再改内存。**
 * 任何持久化失败都不得留下「内存说活着、库里没有」的裂缝——那种裂缝在进程崩溃后
 * 无法分辨，UI 会拿着一个不存在的会话去连一个不存在的进程。
 *
 * 责任边界：本类知道 registry、store、lease，但**不知道任何 provider 细节**——
 * 「怎么跟进程说话」全部委托给 AgentRuntime。
 */
import { randomUUID } from "node:crypto"
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { AgentDef, ProviderRegistry } from "../config/schema.js"
import type { RoleModels } from "../protocol/planner.js"
import { isFourRoleRequest } from "../protocol/task-arrangement.js"
import type { NewSessionRecord, SessionRecord, SessionStore } from "../store/sessions.js"
import type {
  AgentRuntime,
  EventSink,
  ImageAttachment,
  SessionId,
  SessionSpec,
  送法,
  调整的那句,
  回退的那句,
  回退做法,
  回退回执,
} from "../runtime/types.js"
import { UserFacingError } from "../errors.js"
import { LeaseManager, type Holder } from "./lease.js"
import { readReplyFork } from "../runtime/pi-fork.js"
import { branchRoute, 读最后模型切换, 读会话模型, 续接哪份 } from "../runtime/pi-resume.js"

export type PtyAgentDef = Extract<AgentDef, { kind: "pty" }>

/**
 * **打算给用户看的失败。**
 *
 * 定义搬到了 `src/errors.ts`——`runtime/` 也要用它，而 `runtime/` 不能
 * 反向依赖 `session/`。这里留一个别名，老调用点不必全改。
 */
export { UserFacingError as SessionSetupError }

/**
 * 让 `<workspace>/.dawn/` 对 git 隐形。
 *
 * **2026-08-09 由 e2e「外部改文件切回来」撞出来的缺陷。** 会话目录写在用户的
 * 仓库里（`<workspace>/.dawn/sessions/<id>`），装的是 pi 的 session jsonl、
 * 工具输出转储、mcp.json 这些**内部记录**。它们对 git 是可见的未跟踪文件，后果三层：
 *
 *   1. 产出栏把 DAWN 自己的账本当成 agent 的产出报出来
 *   2. **用户自己的 `git status` 也脏了** —— 应用在别人的仓库里留下东西
 *   3. 逐次溯源的每一条差集都带着这些噪声
 *
 * 修在这里而不是「`git-facts` 里过滤掉 `.dawn/`」：后者只修第 1 层，
 * 第 2 层照旧；也不是把目录挪出工作区，那会改掉「会话数据跟着项目走」的语义，
 * 而且 `sessionDir` 已经落了库。
 *
 * **两条边界**：
 * - `.gitignore` 写在 `.dawn/` **里面**，不碰用户根目录的那一份
 * - **已存在就不动** —— 用户可能改过它，覆盖等于替他做决定
 */
function ensureDawnDirIgnored(workspace: string): void {
  const dir = join(workspace, ".dawn")
  const file = join(dir, ".gitignore")
  if (existsSync(file)) return
  try {
    mkdirSync(dir, { recursive: true })
    // `*` 连 .gitignore 自己一并忽略——它是 DAWN 的东西，不是用户仓库的内容
    writeFileSync(file, "*\n")
  } catch {
    /**
     * **写不出来不该拦住建会话。** 只读工作区、权限不足都可能走到这里，
     * 而那时唯一的后果是产出栏多几行噪声——比「打不开会话」轻得多。
     * 这不是静默回退掩盖失败：真正的失败（工作区不可写）会在
     * agent 第一次写文件时以更准确的方式报出来。
     */
  }
}

/**
 * 在 `.dawn/` 里放一份**子 agent 的样例**（2026-08-10）。
 *
 * ## 为什么需要它
 *
 * 子 agent 的能力早就具备了，但一个新用户打开 DAWN**不知道该往哪写什么**——
 * `.dawn/agents/` 是空的，格式也没有任何地方提示。
 *
 * ## 为什么后缀是 `.md.example` 而不是 `.md`
 *
 * **加载器把 `.dawn/agents/` 下的每一个 `.md` 都当成一个子 agent**
 * （`definitions.ts` 里 `names.filter((n) => n.endsWith(".md"))`）。
 * 所以样例若叫 `scout.md`，它就不是样例，是一个**我们替用户装上的 agent**——
 * 那是替他做决定；叫 `README.md` 更糟：它会变成一个 frontmatter 缺失的坏定义，
 * 每次建会话都报一次问题。
 *
 * `.md.example` 加载器不认，于是它只是一份可读的样板，**改个名才生效**。
 * 怎么改名写在 `.dawn/README.txt` 里——那个文件在 `agents/` 外面，
 * 同样不会被当成定义。
 *
 * **已存在就不动**：与 `.gitignore` 同一条规矩，覆盖等于替用户做决定。
 */
export function seedSubagentExample(workspace: string): void {
  const dir = join(workspace, ".dawn", "agents")
  const example = join(dir, "scout.md.example")
  const readme = join(workspace, ".dawn", "README.txt")
  try {
    if (!existsSync(example)) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(example, SCOUT_EXAMPLE, "utf8")
    }
    if (!existsSync(readme)) writeFileSync(readme, DAWN_README, "utf8")
  } catch {
    // 与 `.gitignore` 同一条理由：写不出来不该拦住建会话
  }
}

/**
 * 送出去的那份样例。
 *
 * **内容与 `examples/agents/scout.md` 逐字一致，由测试守着**——
 * 我第一版在这里自己另写了一个 scout，那就是同一份东西两个家：
 * 改了仓库里那份，用户拿到的还是旧的，而且没有任何东西会说不一致。
 * 这个项目今天已经在别处栽过一次（`layout-constants.ts`）。
 */
const SCOUT_EXAMPLE = `---
name: scout
description: 快速踏勘代码库或数据目录，返回压缩后的要点，不做修改
tools: read, bash
---
你是踏勘员。

你的任务是**快速摸清情况并压缩成要点**，不是把全文搬回去。
调用你的人只有很小的上下文预算，所以：

- 先用 bash（\`ls\` / \`grep\` / \`head\`）定位，再用 read 精读少数关键文件
- 回答控制在 20 行以内，列出**文件路径 + 一句话说明**
- 拿不准的地方明说「没查到」，**不要猜**

**只读不写。** 你没有被授予写文件的工具。
`

const DAWN_README = `这个目录是 DAWN Science 建的，放这个项目的会话数据与子 agent 定义。
整个目录已经自我忽略（.dawn/.gitignore 里是一个 *），不会进你的 git。

agents/
    子 agent 定义。**这里每一个 .md 文件都会成为一个子 agent**，
    格式是 YAML frontmatter（name / description）+ 正文提示词。

    目录里有一份 scout.md.example —— 去掉 .example 后缀就能用：

        mv .dawn/agents/scout.md.example .dawn/agents/scout.md

    带 .example 的文件加载器不认，所以它现在只是样例，不是一个 agent。

改完不用重启：子 agent 定义是**每次建会话时**读的。
`

export interface SessionManagerOptions {
  store: SessionStore
  registry: ProviderRegistry
  runtimes: { native: AgentRuntime; pty: AgentRuntime; cli?: AgentRuntime; kernel?: AgentRuntime; acp?: AgentRuntime }
  /** 配置好的解释器路径。**没配就返回 undefined**——不猜一个 */
  interpreterOf?: (language: "python" | "R") => string | undefined
  /**
   * 按 agent 定义构造 pty runtime。给出时优先于 `runtimes.pty`。
   *
   * 存在的理由：pty agent 的**命令由 registry 逐个定义**（claude / codex / …），
   * 单一共享的 pty runtime 只能起一种命令。没有这个钩子，配置里的 `codex`
   * 会被错误地起成 claude——而进程照样起得来，失效方式很隐蔽。
   */
  remotePtyRuntime?: AgentRuntime
  ptyRuntimeFor?: (agentId: string, def: PtyAgentDef) => AgentRuntime
  /**
   * 某个 provider 配没配凭证。**只问有无，不取值**——
   * 真正的取值发生在 pi 内部（`ModelRuntime` 持有我们的 `CredentialStore`），
   * 会话管理器不该经手凭证明文。
   *
   * 不注入时不做检查（CLI 与测试场景）。
   */
  hasCredential?: (providerId: string) => boolean
  workspaceRoot: string
  leaseTtlSeconds?: number
}

export class SessionManager {
  readonly leases: LeaseManager
  private readonly store: SessionStore
  private readonly registry: ProviderRegistry
  private readonly runtimes: { native: AgentRuntime; pty: AgentRuntime; cli?: AgentRuntime; kernel?: AgentRuntime; acp?: AgentRuntime }
  private readonly interpreterOf: ((language: "python" | "R") => string | undefined) | undefined
  private readonly remotePtyRuntime: AgentRuntime | undefined
  private readonly ptyRuntimeFor: ((agentId: string, def: PtyAgentDef) => AgentRuntime) | undefined
  private readonly hasCredential: ((providerId: string) => boolean) | undefined
  /** 本进程内活动的会话 → 它绑定的 runtime。重启后为空，靠 reconcileOnStartup 对账。 */
  private readonly bound = new Map<SessionId, AgentRuntime>()
  /** Fresh and resumed starts stay visible until their runtime binding settles. */
  private readonly resuming = new Map<SessionId, Promise<SessionRecord>>()
  /** Read the current directory only after the preceding move has finished. */
  private readonly rehoming = new Map<SessionId, Promise<SessionRecord>>()
  private readonly exitListeners = new Map<SessionId, () => void>()
  private admissionClosed=false

  private assertAdmission():void {
    if(this.admissionClosed)throw new UserFacingError('应用正在关闭，不能启动或发送新任务')
  }

  constructor(opts: SessionManagerOptions) {
    this.store = opts.store
    this.registry = opts.registry
    this.runtimes = opts.runtimes
    this.remotePtyRuntime = opts.remotePtyRuntime
    this.ptyRuntimeFor = opts.ptyRuntimeFor
    this.interpreterOf = opts.interpreterOf
    this.hasCredential = opts.hasCredential
    this.leases = new LeaseManager({ ttlSeconds: opts.leaseTtlSeconds ?? 300 })
  }

  /**
   * @param opts.projectId 会话归属的项目。**不提供时留空而非编一个**——
   *   没有归属依据时填一个等于伪造事实（不变式 5）。
   */
  async create(
    agentId: string,
    workspace: string,
    opts: {
      projectId?: string
      bot?: SessionSpec["bot"]
      /** 从同一 native agent 的会话分叉到指定回复或末尾，不复用会话目录。 */
      contextFromSessionId?: string
      contextThroughEntryId?: string
      /**
       * 这段对话长在一台远端服务器上（②-B · R4′）。
       *
       * **`connectionId` 只给库用，不进 `SessionSpec`**：运行时不需要知道
       * 「这是名单上的哪一条」，它只要一个执行器和一个当前目录。
       * 把它塞进 spec 等于让运行时认识名单——那是另一层的事。
       */
      remote?: { connectionId: string } & NonNullable<SessionSpec["remote"]>
    } = {},
  ): Promise<SessionRecord> {
    this.assertAdmission()
    const def = this.registry.agents[agentId]
    // 无静默回退：未知 agent 立即失败，且在落库之前失败——不留半截记录
    if (!def) throw new UserFacingError(`未知的 agent "${agentId}"，请检查 providers.yaml 的 agents 段`)
    if (def.kind === "pty" && opts.remote && !this.remotePtyRuntime) throw new UserFacingError("本次运行没有装配远端终端")

    const source = opts.contextFromSessionId ? this.store.get(opts.contextFromSessionId) : undefined
    if (opts.contextFromSessionId && !source) throw new UserFacingError("要继承的会话已经不存在")
    if (source) {
      const sourceDef = this.registry.agents[source.agentId]
      if (def.kind !== "native" || sourceDef?.kind !== "native" || source.agentId !== agentId) {
        throw new UserFacingError("新增会话只能继承同一个 native agent 的对话")
      }
      if ((source.connectionId ?? undefined) !== (opts.remote?.connectionId ?? undefined)) {
        throw new UserFacingError("新增会话必须沿用原会话的本地或服务器运行环境")
      }
    }

    if (opts.projectId && !existsSync(workspace)) throw new UserFacingError("项目文件夹不可用，请重新定位后继续")
    const id = randomUUID()
    const sessionDir = join(workspace, ".dawn", "sessions", id)
    const sourcePath = source ? 续接哪份(join(source.sessionDir, "pi", "sessions")) : undefined
    const forkTranscript = opts.contextThroughEntryId ? readReplyFork(sourcePath, opts.contextThroughEntryId) : sourcePath
    ensureDawnDirIgnored(workspace)
    seedSubagentExample(workspace)
    const remoteProjectPath = opts.remote?.cwd.getProject?.()
    const rec: NewSessionRecord = {
      id,
      agentId,
      workspace,
      sessionDir,
      state: "starting",
      createdAt: new Date().toISOString(),
      ...(opts.projectId ? { projectId: opts.projectId } : {}),
      /**
       * **远端会话把「在哪台机器、在哪个目录」也落库**（②-B · R4′）。
       * 不是为了持久化（会话活不过重启），是为了列表能显示它。
       */
      ...(opts.remote ? { connectionId: opts.remote.connectionId, remoteCwd: opts.remote.cwd.get() } : {}),
      ...(remoteProjectPath ? { remoteProjectPath } : {}),
    }
    this.store.insert(rec) // 先落库
    if (opts.bot) {
      mkdirSync(sessionDir, {recursive: true})
      writeFileSync(join(sessionDir, "bot-context.json"), JSON.stringify(opts.bot), {mode: 0o600})
    }

    const spec: SessionSpec = {
      sessionId: id,
      workspace,
      sessionDir,
      ...(opts.bot ? {bot: opts.bot} : {}),
      ...(opts.remote ? { remote: { ...opts.remote } } : {}),
      ...(forkTranscript ? { forkFrom: forkTranscript } : {}),
    }
    if (def.kind === "native") {
      const route = (typeof forkTranscript === "string" ? 读最后模型切换(forkTranscript)
        : forkTranscript ? branchRoute(forkTranscript.entries) : undefined) ?? { provider: def.provider, model: def.model }
      // 凭证的有无在这里检查，而不是加载配置时：**桌面应用不该因为还没填 key 就起不来**，
      // 但也不该带着空 key 去发请求。这里是真正要用它的时刻，报错也才有可操作性。
      if (this.hasCredential && !this.hasCredential(route.provider)) {
        // 已落库的记录要收尾，不能留在 starting
        this.store.updateState(id, "exited", { exitCode: -1 })
        throw new UserFacingError(
          `provider "${route.provider}" 未配置凭证——请在设置里填写它的 API key`,
        )
      }
      // provider 的合法性已由 config/loader 的 assertProviders 在加载期保证
      spec.native = route
      spec.assertGoalWrite = () => this.assertGoalWrite(id)
    }

    /**
     * **按 kind 显式分支，不用「非 native 即 pty」。**
     *
     * ①-C 加了第三种 `cli`。原来那个三元是「native ? native : pty」——
     * 加一种 kind 之后它会让 `cli` **悄悄落进 PTY 运行时**：进程照样起得来，
     * 用户看到一个终端，而他配的是一个对话式 agent。
     * **那正是本项目反复栽的静默回退**（规格 7.5）。
     *
     */
    let runtime: AgentRuntime
    if (def.kind === "native") {
      runtime = this.runtimes.native
    } else if (def.kind === "cli") {
      const cli = this.runtimes.cli
      // 没装配 CLI 运行时的场景（部分单测）**明确失败**，不退回 pty
      if (!cli) {
        this.store.updateState(id, "exited", { exitCode: 1 })
        throw new UserFacingError(
          `agent "${agentId}" 的 kind 是 cli，但本次运行没有装配 CLI 运行时`,
        )
      }
      runtime = cli
      /**
       * **续接凭据从库里来**：codex 一轮一个进程，重开应用后靠 `thread_id`
       * 接上上一次的对话。claude 用不上它（长驻进程），那时库里恒为空。
       */
      const prior = this.store.get(id)?.cliThreadId
      if (prior) spec.cli = { threadId: prior }
    } else if (def.kind === "kernel") {
      /**
       * **必须是显式分支。** 落进下面那个 `else` 的话，一个内核会话会
       * 悄悄变成一个 PTY——进程起得来、界面画出个终端，
       * 而用户配的是一个执行器。**那正是上面那段注释说的静默回退。**
       */
      const kernel = this.runtimes.kernel
      if (!kernel) {
        this.store.updateState(id, "exited", { exitCode: 1 })
        throw new UserFacingError(
          `agent "${agentId}" 的 kind 是 kernel，但本次运行没有装配内核运行时`,
        )
      }
      runtime = kernel
      /**
       * **优先按语言取配置好的解释器路径。**
       *
       * 作者 2026-08-10 定的机制：*「只有配置了，我们才能调用。」*
       * 没配就响亮失败并指向设置——**不退回扫描出来的某个 kernelspec**，
       * 那正是「跑在了另一个环境里而不自知」的来源。
       */
      if (def.language) {
        const path = this.interpreterOf?.(def.language)
        if (!path) {
          this.store.updateState(id, "exited", { exitCode: 1 })
          throw new UserFacingError(
            `还没有配置 ${def.language === "python" ? "Python" : "R"} 解释器路径——到「设置 → 内核」填一个。`,
          )
        }
        spec.kernel = { language: def.language, interpreterPath: path }
      } else {
        spec.kernel = { kernelName: def.command! }
      }
    } else if (def.kind === "acp") {
      /**
       * **ACP（A1，2026-08-16）。显式一支，绝不落进 pty。**
       *
       * 这段代码上面那条注释写着：加一种 kind 而不加分支的话，
       * 它会**悄悄落进 PTY 运行时**——进程照样起得来，用户看到一个终端，
       * 而他配的是一个会跟他商量权限的 agent。
       * 编译器这次替我们指出了这一处（union 一变就报），**但下一次未必**。
       */
      const acp = this.runtimes.acp
      if (!acp) {
        this.store.updateState(id, "exited", { exitCode: 1 })
        throw new UserFacingError(
          `agent "${agentId}" 的 kind 是 acp，但本次运行没有装配 ACP 运行时`,
        )
      }
      runtime = acp
    } else {
      runtime = opts.remote ? this.remotePtyRuntime! : this.ptyRuntimeFor?.(agentId, def) ?? this.runtimes.pty
    }
    const opening=(async()=>{
      try {
        const handle = await runtime.start(spec)
        this.bound.set(id, runtime)
        this.store.updateState(id, "alive", { pid: handle.pid })
        // 进程自行退出时把退出码回写入库——否则库里会永远停在 alive
        this.watchExit(id, runtime)
        /**
         * **从库里读回来**，不拿内存里那份拼一个。
         * `sortOrder` 是入库那一刻由数据库定的（`MAX + 1`）。
         */
        const saved = this.store.get(id)
        if (!saved) throw new Error(`会话 ${id} 刚入库就读不到了`)
        return saved
      } catch (err) {
        this.store.updateState(id, "exited", { exitCode: -1 })
        throw err
      }
    })()
    this.resuming.set(id,opening)
    try{return await opening}finally{this.resuming.delete(id)}
  }

  private watchExit(id: SessionId, runtime: AgentRuntime): void {
    this.exitListeners.get(id)?.()
    this.exitListeners.set(id, runtime.attach(id, (e) => {
      if (e.kind === "exited") {
        if (this.bound.get(id) !== runtime) return
        // 测试收摊先关库、pty 随后才报 exited——库关了就没什么可记的（2026-08-28 CI 上抓到）
        if (this.store.isOpen()) this.store.updateState(id, "exited", { exitCode: e.exitCode })
        // 运行时自己退了就解绑、放租约（2026-08-23 审查抓的：此前 `isLive()` 仍 true、`resume()` 见 bound 就不重拉，再发话落到死 runtime）
        if (this.bound.get(id) === runtime) this.bound.delete(id)
        this.leases.release(id)
        this.exitListeners.get(id)?.()
        this.exitListeners.delete(id)
      }
    }))
  }

  attach(sessionId: SessionId, sink: EventSink): () => void {
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动，无法附加观察者`)
    return rt.attach(sessionId, sink)
  }

  /**
   * **接着上一次聊**（会话续接，2026-08-11）。
   *
   * 作者：*「之前聊过的，也无法连续上。」*
   *
   * 关掉应用之后，agent 进程没了，而对话内容只活在内存里——重开之后那段
   * 会话是「已退出」，点进去既没有历史也不能说话。
   *
   * ## 它与 `create` 的区别只有两点
   *
   * 1. **不新建记录**：会话 id、工作目录、归属项目、标题全都沿用原来那条。
   *    新建一条的话，侧栏上会多出一个双胞胎，而账本还挂在老的那条上。
   * 2. **带 `resume`**：pi 从这个会话自己的记录目录里把上一段读回来。
   *
   * **已经活着的直接返回**——重复点开一段对话不该把它掐掉重来。
   */
  async resume(
    sessionId: SessionId,
    remote?: NonNullable<Parameters<SessionManager["create"]>[2]>["remote"],
  ): Promise<SessionRecord> {
    this.assertAdmission()
    const pending = this.resuming.get(sessionId)
    if (pending) return pending
    const p = this.resumeOnce(sessionId, remote)
    this.resuming.set(sessionId, p)
    try { return await p } finally { this.resuming.delete(sessionId) }
  }

  private async resumeOnce(
    sessionId: SessionId,
    remote?: NonNullable<Parameters<SessionManager["create"]>[2]>["remote"],
  ): Promise<SessionRecord> {
    const rec = this.store.get(sessionId)
    if (!rec) throw new UserFacingError(`没有这个会话：${sessionId}`)
    if (this.bound.has(sessionId)) {
      if (rec.state !== "alive") this.store.updateState(sessionId, "alive")
      return this.store.get(sessionId)!
    }

    const def = this.registry.agents[rec.agentId]
    if (!def) throw new UserFacingError(`未知的 agent "${rec.agentId}"，请检查 providers.yaml 的 agents 段`)
    /**
     * **只有 native 续得上。**
     *
     * CLI 那条各有各的续接凭据（codex 的 `thread_id`），PTY 是一个 shell、
     * 内核是一个进程——它们的「上一次」在语义上根本不是一回事。
     * 说清楚，不假装续上了。
     */
    if (def.kind !== "native") {
      throw new UserFacingError(`「${rec.agentId}」这类会话还不支持接着上一次聊`)
    }
    if (!existsSync(rec.workspace)) throw new UserFacingError("项目文件夹不可用，请重新定位后继续")
    const route = 读会话模型(rec.sessionDir) ?? {provider:def.provider,model:def.model}
    if (this.hasCredential && !this.hasCredential(route.provider)) {
      throw new UserFacingError(`provider "${route.provider}" 未配置凭证——请在设置里填写它的 API key`)
    }

    const botPath = join(rec.sessionDir, "bot-context.json")
    const bot: SessionSpec["bot"] = existsSync(botPath) ? JSON.parse(readFileSync(botPath, "utf8")) : undefined
    if (bot && (typeof bot.instructions !== "string" || typeof bot.member !== "boolean")) throw new UserFacingError("Bot 会话配置损坏，无法恢复")
    const spec: SessionSpec = {
      sessionId,
      ...(bot ? {bot} : {}),
      workspace: rec.workspace,
      sessionDir: rec.sessionDir,
      native: route,
      assertGoalWrite: () => this.assertGoalWrite(sessionId),
      resume: true,
      ...(remote ? { remote: { ...remote } } : {}),
    }
    const handle = await this.runtimes.native.start(spec)
    this.bound.set(sessionId, this.runtimes.native)
    this.store.updateState(sessionId, "alive", { pid: handle.pid })
    this.watchExit(sessionId, this.runtimes.native)
    return this.store.get(sessionId)!
  }

  /** 这个会话此刻在本进程里活着吗。**重启之后一律 false**——那是实话 */
  isLive(sessionId: SessionId): boolean {
    return this.bound.has(sessionId)
  }

  /** 上一次聊到哪儿了。**运行时不支持就给空** */
  async history(sessionId: SessionId) {
    return (await this.bound.get(sessionId)?.history?.(sessionId)) ?? []
  }

  /** 写入前必须持有租约。这是规格 7.1 的守卫点——写权可追责的唯一入口。 */
  /**
   * @param behavior 上一轮**还在跑**时这一条怎么进去：只有 `followUp` 排队（2026-09-25 起；调整方向走 `redirect`）。
   *   不忙时无意义；忙时缺席读作 `followUp`。**这一层只负责传，不判断忙不忙**——那件事只有运行时知道。
   */
  write(
    sessionId: SessionId,
    data: string,
    as: Holder,
    images?: readonly ImageAttachment[],
    behavior?: 送法,
    /** 进待发单时的 id（2026-09-23）。只在 `supportsQueue` 为真时给 */
    queueId?: string,
    directUser = false,
    roleModels?: RoleModels,
  ): void {
    this.assertAdmission()
    const record = this.store.get(sessionId)
    if (record?.projectId && !record.connectionId && !existsSync(record.workspace)) throw new UserFacingError("项目文件夹不可用，请重新定位后继续")
    const lease = this.leases.current(sessionId)
    if (!lease || lease.holder !== as) {
      throw new Error(
        `写入被拒：${as} 未持有会话 "${sessionId}" 的租约（当前持有者：${lease?.holder ?? "无"}）`,
      )
    }
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (roleModels !== undefined) {
      if (!record || record.connectionId || this.registry.agents[record.agentId]?.kind !== "native" ||
          as !== 'user' || !queueId || behavior || directUser || images?.length || !isFourRoleRequest(data))
        throw new UserFacingError("请在本地内置模型会话的四角色科研协作中选择角色模型")
      rt.write(sessionId, data, undefined, queueId, false, roleModels)
      return
    }
    if (!images || images.length === 0) {
      if (directUser && as === 'user' && queueId && !behavior) rt.write(sessionId, data, behavior, queueId, true)
      else rt.write(sessionId, data, behavior, queueId)
      return
    }
    /**
     * **收不下图片就报错，绝不静默丢掉**（协议 4.12，2026-08-13）。
     *
     * 一段 pty 会话没有「消息」这个概念，外部 CLI 的 headless 模式也没有
     * 把图片喂进去的入口。悄悄把图丢了的表现是
     * **「我明明附了图，它却说没看见」**——而那种 bug 会被归咎到模型头上，
     * 人会去换模型、去怀疑自己的 key，唯独不会怀疑这一行。
     */
    if (typeof rt.writeWithImages !== "function") {
      throw new Error(`这类会话不能附图片（${images.length} 张已被拒绝，一张都没有送出去）`)
    }
    rt.writeWithImages(sessionId, data, images, behavior, queueId)
  }

  /**
   * 停掉本进程里所有活着的会话（2026-08-11，退出时用）。
   *
   * ## 为什么退出时非停不可
   *
   * 内核会话背后是 zeromq 的 socket。**进程带着未关闭的 socket 退出，
   * 它的 native 析构会抛 `Napi::Error`——那是从 C++ 里抛的，
   * JS 一个 try/catch 都接不住，整个进程 SIGABRT。**
   *
   * 症状离原因非常远：e2e 全量跑时随机一条报
   * `electronApplication.firstWindow: Timeout 30000ms`——
   * 上一个进程崩了，macOS 的崩溃上报把下一次启动拖过了 30 秒。
   * 这笔账挂了两天，直到把主进程的 stderr 接进测试输出才看见那一行。
   *
   * **每个都单独兜底**：一个停不下来不该拖住其余的（退出路径上尤其如此）。
   */
  /**
   * 本进程里有没有**内核**会话（2026-08-11）。
   *
   * zeromq 的 socket 必须在退出前关闭；本地 PTY 的原生回调由
   * workbench 通过 TerminalControl 注册表另行判断，不按可变 agent 配置猜测。
   */
  hasLiveKernelSessions(): boolean {
    const kernel = this.runtimes.kernel
    if (!kernel) return false
    for (const rt of this.bound.values()) if (rt === kernel) return true
    return false
  }

  hasPendingStarts():boolean {return this.resuming.size>0}

  async stopAll(options?:{reportErrors?:boolean;closeAdmission?:boolean}): Promise<void> {
    if(options?.closeAdmission)this.admissionClosed=true
    const ids=new Set([...this.bound.keys(),...this.resuming.keys()])
    const results=await Promise.allSettled([...ids].map(id=>this.stop(id)))
    // Keep best-effort callers compatible; shutdown must not report failures as drained.
    const errors=results.flatMap(result=>result.status==='rejected'?[result.reason]:[])
    if(options?.reportErrors&&errors.length)throw new AggregateError(errors,'Session shutdown failed')
  }

  /** 本进程内该会话绑定的 runtime。调用方需要区分 runtime 类型时用它。 */
  runtimeOf(sessionId: SessionId): AgentRuntime | undefined {
    return this.bound.get(sessionId)
  }

  /**
   * 中止当前回合。**只有 native runtime 实现**——PTY 的中止是送 Ctrl-C，走 `write`。
   * 不支持时明确抛错，不静默成功（规格 7.5）。
   */
  /**
   * 回答一次权限询问（A2）。**只有 acp 的运行时有这个能力**——
   * 别的运行时压根不会问，所以这里静静地什么都不做是对的
   * （与「能力缺席」那条一致：**没有这个能力不是错误**）。
   */
  stepQuestion(sessionId: SessionId, requestId: string, questionId: string, action: import("../protocol/questions.js").QuestionAction): void {
    const runtime = this.bound.get(sessionId)
    if (!runtime?.stepQuestion) throw new Error("该运行时不支持逐题作答")
    runtime.stepQuestion(sessionId, requestId, questionId, action)
  }

  answerQuestion(sessionId: SessionId, requestId: string, answer?: import("../protocol/questions.js").QuestionAnswer): void {
    const runtime = this.bound.get(sessionId)
    if (!runtime?.answerQuestion) throw new Error("该运行时不支持结构化提问")
    runtime.answerQuestion(sessionId, requestId, answer)
  }

  answerPermission(sessionId: SessionId, requestId: string, optionId?: string): void {
    this.bound.get(sessionId)?.answerPermission?.(sessionId, requestId, optionId)
  }

  /**
   * 改一个会话开关（A3）。**只有 acp 的运行时有**——
   * 别的运行时没有这回事，静静不做是对的（能力缺席不是错误）。
   */
  async setConfigOption(sessionId: SessionId, configId: string, value: string): Promise<void> {
    await this.bound.get(sessionId)?.setConfigOption?.(sessionId, configId, value)
  }

  /** 这段会话有没有待发单（2026-09-23）。**只有 native 有**；其余照旧在写的那一刻进转录 */
  supportsQueue(sessionId: SessionId): boolean {
    return typeof this.bound.get(sessionId)?.editQueue === "function"
  }

  /** 这段能不能在 DAWN 里压缩上下文（2026-09-27）。**有无即判据**：只有 native 运行时有 `compact` */
  supportsCompact(sessionId: SessionId): boolean {
    return typeof this.runtimeForSession(sessionId)?.compact === "function"
  }

  /**
   * 撤回一条 / 调整方向（2026-09-23；2026-09-25 改插队换成调整方向）。写权规则与 `write` 相同：动待发单就是在改「接下来要说什么」。
   * 返回调整方向时没能重排上的 id（撤回时是空的）。
   */
  async editQueue(sessionId: SessionId, id: string, action: "remove" | "redirect", as: Holder): Promise<string[]> {
    if (action === "redirect") this.assertAdmission()
    const lease = this.leases.current(sessionId)
    if (!lease || lease.holder !== as) {
      throw new Error(`写入被拒：${as} 未持有会话 "${sessionId}" 的租约（当前持有者：${lease?.holder ?? "无"}）`)
    }
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.editQueue) throw new Error("这类会话没有待发单")
    if (action === "remove") {
      rt.editQueue(sessionId, id)
      return []
    }
    if (!rt.redirect) throw new Error("这类会话不能调整方向")
    return rt.redirect(sessionId, { queueId: id })
  }

  /**
   * 调整方向，Cmd/Ctrl+回车那条路（2026-09-25）：这句不经待发单。写权规则与 `write` 相同。
   * 返回没能重排上的 id——调用方交回界面放回输入框。
   */
  async redirect(sessionId: SessionId, as: Holder, 那句: 调整的那句): Promise<string[]> {
    this.assertAdmission()
    const lease = this.leases.current(sessionId)
    if (!lease || lease.holder !== as) {
      throw new Error(`写入被拒：${as} 未持有会话 "${sessionId}" 的租约（当前持有者：${lease?.holder ?? "无"}）`)
    }
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.redirect) throw new Error("这类会话不能调整方向")
    if (那句.objective !== undefined && (as !== "user" || !rt.goalCommand)) throw new Error("持续目标仅支持原生 API 主会话")
    return rt.redirect(sessionId, 那句)
  }

  private assertGoalWrite(sessionId: SessionId) {
    this.assertAdmission()
    if(this.leases.current(sessionId)?.holder!=='user') throw new Error('未持有当前会话的写入租约')
  }

  goalCommand(sessionId:SessionId,command:import('../protocol/session-progress.js').GoalCommand,queueId?:string,initial?:string) {
    this.assertGoalWrite(sessionId)
    const rt=this.bound.get(sessionId)
    if(!rt?.goalCommand) throw new Error('持续目标仅支持活动的原生 API 主会话')
    rt.goalCommand(sessionId,command,queueId,initial)
  }

  getAnalysisRoute(sessionId: SessionId, includeHistory = false): import('../protocol/analysis-route.js').AnalysisRouteReadResult {
    const record = this.store.get(sessionId)
    if (!record) throw Object.assign(new Error('没有这段会话'), { routeCode: 'SESSION_NOT_FOUND' })
    const runtime = this.runtimeForSession(sessionId)
    if (!runtime?.getAnalysisRoute || this.registry.agents[record.agentId]?.kind !== 'native') {
      return { supported: false, reason: '分析路线仅支持普通原生 API 主会话；Bot、子 Agent、ACP 和 CLI 暂不支持' }
    }
    return runtime.getAnalysisRoute(sessionId, record.sessionDir, includeHistory)
  }

  actOnAnalysisRoute(
    sessionId: SessionId,
    request: import('../protocol/analysis-route.js').AnalysisRouteActionRequest,
    as: Holder,
  ): import('../protocol/analysis-route.js').AnalysisRouteActionResult {
    const record = this.store.get(sessionId)
    if (!record) throw Object.assign(new Error('没有这段会话'), { routeCode: 'SESSION_NOT_FOUND' })
    const lease = this.leases.current(sessionId)
    if (!lease || lease.holder !== as) throw Object.assign(new Error('未持有当前会话的写入租约'), { routeCode: 'LEASE_CONFLICT' })
    const runtime = this.bound.get(sessionId)
    if (!runtime) throw Object.assign(new Error('路线写入需要活动会话'), { routeCode: 'SESSION_INACTIVE' })
    if (!runtime.actOnAnalysisRoute || this.registry.agents[record.agentId]?.kind !== 'native') {
      throw Object.assign(new Error('此会话不支持分析路线'), { routeCode: 'UNSUPPORTED' })
    }
    return runtime.actOnAnalysisRoute(sessionId, request)
  }

  planningSource(sessionId:SessionId) {
    if (!this.store.get(sessionId)) throw new Error('没有这段会话')
    const runtime=this.bound.get(sessionId)
    if (!runtime?.planningSource) throw new Error('此活动会话不支持科研任务约束')
    return runtime.planningSource(sessionId)
  }

  confirmPlanningSource(sessionId:SessionId,value:unknown,expectedRevision:number,as:Holder) {
    const lease=this.leases.current(sessionId)
    if (!lease || lease.holder!==as) throw new Error('未持有当前会话的写入租约')
    if (!this.store.get(sessionId)) throw new Error('没有这段会话')
    const runtime=this.bound.get(sessionId)
    if (!runtime?.confirmPlanningSource) throw new Error('此活动会话不支持科研任务约束')
    return runtime.confirmPlanningSource(sessionId,value,expectedRevision)
  }

  /** 这段会话有没有先出方案（2026-09-27）。**只有 native 有，有无即判据** */
  supportsPlan(sessionId: SessionId): boolean {
    return typeof this.bound.get(sessionId)?.answerPlan === "function"
  }

  /**
   * 回答一版方案（先出方案，2026-09-27）。写权规则与 `write` 相同：批准之后界面要替人发那句执行话，
   * 而存档这件事本身也是在改这段会话「接下来做什么」。
   */
  async answerPlan(
    sessionId: SessionId,
    planId: string,
    action: "approve" | "discard" | "execute" | "stop" | "finish",
    as: Holder,
    text?: string,
  ): Promise<{ savedPath?: string; executionTeamId?:string }> {
    const lease = this.leases.current(sessionId)
    if (!lease || lease.holder !== as) {
      throw new Error(`写入被拒：${as} 未持有会话 "${sessionId}" 的租约（当前持有者：${lease?.holder ?? "无"}）`)
    }
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.answerPlan) throw new Error("这类会话没有先出方案")
    return rt.answerPlan(sessionId, planId, action, text)
  }

  /** 回退这一轮 · 预览（2026-09-27）。只读，不要求租约。没有这回事的会话抛 */
  async previewRewind(sessionId: SessionId, 那句: 回退的那句) {
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.previewRewind) throw new Error("这类会话不能回退")
    return rt.previewRewind(sessionId, 那句)
  }

  /** 回退这一轮 · 执行。写权规则与 `write` 相同：改工作区、改对话，都是在改「接下来从哪儿说」 */
  async rewind(sessionId: SessionId, as: Holder, 那句: 回退的那句, 做法: 回退做法, 内核们: readonly string[]): Promise<回退回执> {
    const lease = this.leases.current(sessionId)
    if (!lease || lease.holder !== as) {
      throw new Error(`写入被拒：${as} 未持有会话 "${sessionId}" 的租约（当前持有者：${lease?.holder ?? "无"}）`)
    }
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.rewind) throw new Error("这类会话不能回退")
    return rt.rewind(sessionId, 那句, 做法, 内核们)
  }

  /**
   * 手动压缩上下文（2026-09-27）。写权规则与 `write` 相同：压缩改的是「模型接下来读什么」。
   * 不等压完——结果经转录里那条 `compaction` 项说。
   */
  compact(sessionId: SessionId, as: Holder, instructions?: string): void {
    const lease = this.leases.current(sessionId)
    if (!lease || lease.holder !== as) {
      throw new Error(`写入被拒：${as} 未持有会话 "${sessionId}" 的租约（当前持有者：${lease?.holder ?? "无"}）`)
    }
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.compact) throw new Error("只有内置对话能压缩上下文——外部 agent 自己管它的上下文")
    rt.compact(sessionId, instructions)
  }

  /**
   * 这段会话看不看得见主对话（2026-09-24，侧边对话）。**有无即判据**：acp / cli / pty 没有 `setSideTool`，
   * 坞格据此写「这个 agent 看不见主对话」。还没绑运行时的 native 会话也算有——它一起来就装着。
   */
  canReadMain(sessionId: SessionId): boolean {
    return typeof this.runtimeForSession(sessionId)?.setSideTool === "function"
  }

  /**
   * 侧边对话的工具启停。**不要求租约**——这是界面布局的后果，不是写入。
   * 会话还没绑运行时也要能记下（重启后界面先配对、会话后起）：native 运行时自己按 id 记着。
   */
  setSideTool(sessionId: SessionId, on: boolean): void {
    this.runtimeForSession(sessionId)?.setSideTool?.(sessionId, on)
  }

  /** 接着问一个子 agent（2026-09-27）。**不要求租约**，理由见协议 `askSubagent`。没有这件能力的运行时直接抛 */
  controlSubagent(sessionId:SessionId,toolCallId:string,index:number,action:import('../protocol/subagent-control.js').SubagentControlAction):Promise<import('../protocol/subagent-control.js').SubagentControlState>{
    const runtime=this.runtimeForSession(sessionId)
    if(!runtime?.controlSubagent){if(action.action==='inspect')return Promise.resolve({canSteer:false,canInterrupt:false,reason:'当前后端不支持实时纠偏',receipts:[]});throw new Error('当前后端不支持子任务控制')}
    return runtime.controlSubagent(sessionId,toolCallId,index,action)
  }

  askSubagent(sessionId: SessionId, toolCallId: string, index: number, agent: string, text: string): Promise<void> {
    const rt = this.runtimeForSession(sessionId)
    if (!rt?.askSubagent) throw new Error("这类会话没有子 agent，不能接着问")
    return rt.askSubagent(sessionId, toolCallId, index, agent, text)
  }

  /** 停掉正在答的那一问（2026-09-27 审查）。没有这件能力的运行时 → false（它本来也起不了续问） */
  abortSubagentFollowUp(sessionId: SessionId, toolCallId: string, index: number): boolean {
    return this.runtimeForSession(sessionId)?.abortSubagentFollowUp?.(sessionId, toolCallId, index) ?? false
  }

  /**
   * 这段会话归哪个运行时：绑着的就是绑着的那个；没绑的只认 native——
   * 与 `resume` 同一条口径（只有 native 续得上，起来时走的就是 `runtimes.native`）。
   * 其余 kind 没绑就是没活着，没有「那一份」可找。
   */
  private runtimeForSession(sessionId: SessionId): AgentRuntime | undefined {
    const rt = this.bound.get(sessionId)
    if (rt) return rt
    const rec = this.store.get(sessionId)
    if (!rec) return undefined
    return this.registry.agents[rec.agentId]?.kind === "native" ? this.runtimes.native : undefined
  }

  /** 撤下全部待发，返回 id（原先后）。没有这回事的会话返回空 */
  clearQueue(sessionId: SessionId): string[] {
    return this.bound.get(sessionId)?.clearQueue?.(sessionId) ?? []
  }

  async abort(sessionId: SessionId): Promise<void> {
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.abort) throw new Error(`该会话的运行时不支持中止——外部 CLI 请在终端里按 Ctrl-C`)
    await rt.abort(sessionId)
  }

  /**
   * 上下文用量。只有 native 有；**拿不到就返回 undefined**——
   * 编一个零出来会让界面显示「上下文是空的」，那是假话。
   */
  contextUsage(sessionId: SessionId) {
    return this.bound.get(sessionId)?.contextUsage?.(sessionId)
  }

  /** 这一段现在有哪些开关（没有这一问的运行时给 undefined） */
  configOptions(sessionId: SessionId) {
    return this.bound.get(sessionId)?.configOptions?.(sessionId)
  }

  /**
   * 这个会话现在有哪些变量（②-A · K5 · S14）。**只有内核会话有。**
   *
   * 与 `contextUsage` 同一个形状：能力是运行时可选的，
   * **拿不到就是 `undefined`**，由调用方决定怎么说。
   */
  /**
   * 这个会话准入时的环境快照（S17）。
   *
   * **同一条透传写法**：运行时有这个能力就问，没有就 `undefined`——
   * 「这个运行时不认识环境」与「这个环境是空的」是两回事。
   */
  environment(sessionId: SessionId): unknown {
    const rt = this.bound.get(sessionId) as
      | { environmentOf?: (id: SessionId) => unknown }
      | undefined
    return rt?.environmentOf ? rt.environmentOf(sessionId) : undefined
  }

  async variables(sessionId: SessionId) {
    const rt = this.bound.get(sessionId) as { variables?: (id: SessionId) => Promise<unknown> } | undefined
    return rt?.variables ? await rt.variables(sessionId) : undefined
  }

  /**
   * 换模型。只有 native 有。
   *
   * **不查写权租约**：换模型不是往会话里写内容，它改的是「下一轮用谁」。
   * 「这一轮还没说完不许换」由运行时自己把（它跟踪着 pending），
   * 见 `NativeRuntime.setModel` 的注释。
   */
  async setModel(sessionId: SessionId, provider: string, model: string): Promise<void> {
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动`)
    if (!rt.setModel) throw new Error("该会话的运行时不支持换模型——外部 CLI 的模型由它自己管")
    await rt.setModel(sessionId, provider, model)
  }

  async refreshSkills(sessionId: SessionId) {
    const rt = this.bound.get(sessionId)
    if (!rt) throw new Error(`会话 "${sessionId}" 未在本进程中活动，请先打开会话`)
    if (!rt.refreshSkills) throw new Error('当前会话的运行时不支持刷新技能；外部 agent 的技能由它自己管理')
    return rt.refreshSkills(sessionId)
  }

  /** 转发终端尺寸变化。只有 pty runtime 实现了 resize，其余是空操作。 */
  resize(sessionId: SessionId, cols: number, rows: number): void {
    this.bound.get(sessionId)?.resize?.(sessionId, cols, rows)
  }

  /**
   * **把这段对话搬到另一个工作目录**（T3-b，2026-08-12）。
   *
   * 作者：*「在对话窗口选择文件夹之后，就属于是一个项目管理。」*
   * 以及更早那句定调的：*「先聊起来，需要换地方再换。」*
   *
   * ## 为什么必须重开运行时
   *
   * 本地工具的 cwd 是**建会话那一刻焊死的**——
   * `createBashToolDefinition(cwd, …)` 收的是一个字符串，不是一个 getter
   * （远端那条才有活接口 `{get,set}`，因为那几个工具是我们自己包的）。
   * 所以「改一个字段」不可能让 agent 的手挪过去。**只有重开。**
   *
   * ## 为什么历史不会丢
   *
   * pi 的记录 jsonl 住在 `<workspace>/.dawn/sessions/<id>`——**它在工作目录里面**。
   * 所以搬家要把那个目录一起搬走，`resume` 才找得到（它走 `续接或新建`）。
   * header 里的 `cwd` 还是旧目录——续接不按它过滤（`pi-resume.ts`；2026-09-29 之前按它过滤，搬完就续成空的）。
   * 只改库不搬目录的话，症状是**它忘了刚才聊过什么，但界面上还显示着**——
   * 一种最难查的失忆。
   *
   * 顺序是：**停 → 搬目录 → 改库 → 重新拉起**。
   * 先搬后停的话，进程还开着那个目录，搬到一半会是什么样没人说得准。
   */
  async rehome(sessionId: SessionId, workspace: string, projectId?: string): Promise<SessionRecord> {
    const previous = this.rehoming.get(sessionId) ?? Promise.resolve()
    const moving = previous.catch(() => {}).then(() => this.rehomeOnce(sessionId, workspace, projectId))
    this.rehoming.set(sessionId, moving)
    try { return await moving } finally { if (this.rehoming.get(sessionId) === moving) this.rehoming.delete(sessionId) }
  }

  private async rehomeOnce(sessionId: SessionId, workspace: string, projectId?: string): Promise<SessionRecord> {
    const rec = this.store.get(sessionId)
    if (!rec) throw new UserFacingError(`没有这个会话：${sessionId}`)
    if (rec.connectionId) {
      /**
       * **远端那条不走这里。** 它的当前目录是活的（`{get,set}`），
       * 而且换法是直接跟它说——那是作者定的：
       * *「自然语言告诉我跳到哪个文件夹之类的不就好了？」*
       */
      throw new UserFacingError("这段对话长在远端服务器上——换目录直接跟它说就行，不必在这里设")
    }
    if (rec.workspace === workspace) return rec
    // **停之前先判能不能续**（2026-08-23 审查抓的：此前 stop → 搬 → 改库 → `resume` 才抛「不支持续接」，会话已死、路径没改）
    if (this.registry.agents[rec.agentId]?.kind !== "native") {
      throw new UserFacingError("这种会话换了目录续不上——只有内置对话支持换工作目录；另起一段吧")
    }

    await this.stop(sessionId)

    const 新目录 = join(workspace, ".dawn", "sessions", sessionId)
    ensureDawnDirIgnored(workspace)
    seedSubagentExample(workspace)
    /**
     * **搬得动就搬，搬不动就说**。
     *
     * 跨盘 `rename` 会抛 `EXDEV`；旧目录不存在（还没说过话）则无事可做。
     * **不静默吞掉别的错**——搬失败却继续往下走，等于把历史丢了还不出声。
     */
    if (existsSync(rec.sessionDir)) {
      mkdirSync(join(workspace, ".dawn", "sessions"), { recursive: true })
      try {
        renameSync(rec.sessionDir, 新目录)
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        if (code !== "EXDEV") throw e
        cpSync(rec.sessionDir, 新目录, { recursive: true })
        rmSync(rec.sessionDir, { recursive: true, force: true })
      }
    }

    this.store.rehome(sessionId, {
      workspace,
      sessionDir: 新目录,
      ...(projectId ? { projectId } : {}),
    })
    return await this.resume(sessionId)
  }

  async stop(sessionId: SessionId): Promise<void> {
    // resume may still be creating the runtime before it can be found in bound.
    // Wait for its settlement before stopping/deleting; its caller retains errors.
    const pending = this.resuming.get(sessionId)
    if (pending) await pending.catch(() => {})
    const rt = this.bound.get(sessionId)
    if (rt) await rt.stop(sessionId)
    this.store.updateState(sessionId, "exited")
    this.bound.delete(sessionId)
    this.exitListeners.get(sessionId)?.()
    this.exitListeners.delete(sessionId)
    this.leases.release(sessionId)
  }

  /**
   * 删掉一个会话：**先停进程，再删记录**。
   *
   * 顺序不能反——先删记录的话，进程还活着而我们已经忘了它是谁的，
   * 那就成了一个**没人认领的孤儿进程**，只有重启才收得回来。
   *
   * @returns 是否真的删掉了
   */
  async remove(sessionId: SessionId): Promise<boolean> {
    await this.stop(sessionId)
    return this.store.delete(sessionId)
  }

  reorder(projectId: string, orderedIds: readonly string[]): number {
    return this.store.reorder(projectId, orderedIds)
  }

  rename(sessionId: SessionId, title: string): boolean {
    return this.store.rename(sessionId, title)
  }

  setPinned(sessionId: SessionId, pinned: boolean): boolean {
    return this.store.setPinned(sessionId, pinned)
  }

  /** 归档 / 取消归档（2026-08-22）：藏，不是删；进程不动 */
  setArchived(sessionId: SessionId, archived: boolean): boolean {
    return this.store.setArchived(sessionId, archived)
  }

  listArchived(): SessionRecord[] {
    return this.store.listArchived()
  }

  countArchived(): number {
    return this.store.countArchived()
  }

  move(sessionId: SessionId, direction: "up" | "down"): boolean {
    return this.store.move(sessionId, direction)
  }

  /** 取一条会话记录。**没有就是 undefined**，不抛 */
  get(sessionId: SessionId): SessionRecord | undefined {
    return this.store.get(sessionId)
  }

  listByProject(projectId: string): SessionRecord[] {
    return this.store.listByProject(projectId)
  }

  countByProject(projectId: string): number {
    return this.store.countByProject(projectId)
  }

  /** 删掉一个项目名下的全部会话记录。**调用方负责先把进程停掉** */
  deleteByProject(projectId: string): number {
    return this.store.deleteByProject(projectId)
  }

  list(): SessionRecord[] {
    return this.store.list()
  }

  /**
   * 进程启动时调用：上次遗留的 starting/alive 显式转 exited（见 store 的同名方法）。
   *
   * **终端（pty）的残留记录直接删掉**（2026-08-21，作者报的：*「我点开终端的时候，
   * 发现有很多已经死掉的终端」*）。终端没有任何可恢复的东西——进程没了，
   * 屏幕上的字节也没存；标成 exited 再摆回 dock 里，人看到的是一排「已结束」，
   * 每一条都只能按 × 送走。对话会话有转录、有账本，**只标不删**。
   */
  reconcileOnStartup(): number {
    const n = this.store.reconcileOnStartup()
    for (const rec of this.store.list()) {
      if (rec.state === "exited" && this.registry.agents[rec.agentId]?.kind === "pty") {
        this.store.delete(rec.id)
        this.删掉的终端.push(rec.id)
      }
    }
    return n
  }

  /** 启动时删掉的终端会话 id（2026-08-23 审查抓的：它们的任务行要跟着删，否则每次重启留一排孤儿「新任务」） */
  readonly 删掉的终端: string[] = []
}
