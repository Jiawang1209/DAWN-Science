import { loadSkillCatalog } from "../skills/catalog.js"
import { normalizeSkillTags } from "../skills/installed.js"
import { UniProtClient } from "../science/uniprot.js"
import { SraClient } from "../science/sra.js"
import { GeoClient } from "../science/geo.js"
import { CrossrefClient } from "../literature/crossref.js"
import type { LiteratureReport, LiteratureSource } from "../literature/model.js"
import { OpenAlexClient } from "../literature/client.js"
import { pluginEnabled } from "../tools/plugins.js"
import { suggestLatestPrompt } from '../cli/next-prompt.js'
import { desktopWorkspace } from '../cli/workspace.js'
import { sessionActivity } from '../shared/session-activity.js'
import type { ResponseOf } from '../protocol/index.js'
import { DesktopCliHost } from '../cli/desktop-host.js'
import { BotStore } from "../store/bots.js"
/**
 * 装配层（Task 2.7）。
 *
 * **本文件不 import electron。** 把 store / manager / server 拼起来是纯逻辑，
 * 应当能脱离 Electron 单独验证——与 Task 2.3 让服务端不认识 Electron 是同一手法。
 * `main.ts` 只剩窗口与 IPC 注册两件事。
 */
import { homedir } from "node:os"
import { randomBytes, randomUUID } from "node:crypto"
import Database from "better-sqlite3"
import { writeModelsJson } from "../config/models-json.js"
import { EnvironmentStore } from "../store/environments.js"
import { ArtifactStore } from '../artifacts/store.js'
import { ArtifactCapture } from '../artifacts/capture.js'
import { ArtifactRetention } from '../artifacts/retention.js'
import { accessSync, constants, existsSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { loadRegistryOrDefault } from "../config/loader.js"
import { migrate } from "../store/schema.js"
import { ProjectStore } from "../store/projects.js"
import { RunStore } from "../store/runs.js"
import { SessionStore } from "../store/sessions.js"
import { ProjectManager } from "../project/manager.js"
import { RunRecorder } from "../project/run-recorder.js"
import { diffSince, snapshot, type GitBaseline } from "../project/git-facts.js"
import { 开网关 } from "../acp/gateway.js"
import { 工具清单, 建调用 } from "../acp/tools.js"
import { 建跑内核 } from "../acp/kernel.js"
import { 造门, 造MCP门, type 权限档 } from "../policy/permissions.js"
import { MCP池 } from "../mcp/客户端.js"
import { 合名单 } from "../mcp/名单.js"
import { SessionManager, type PtyAgentDef } from "../session/manager.js"
import { NativeRuntime } from "../runtime/native.js"
import { CliRuntime } from "../runtime/cli/runtime.js"
import { AcpRuntime } from "../runtime/acp/runtime.js"
import { RemoteTerminalRuntime } from "../runtime/remote-terminal.js"
import { PtyRuntime } from "../runtime/pty.js"
import { TerminalControl } from '../terminal/control.js'
import { KernelRuntime } from "../runtime/kernel.js"
import type { EnvironmentSnapshot } from "../kernel/environment.js"
import { 对话内核, type 内核状态变化 } from "../kernel/挂载.js"
import { familyOf } from "../runtime/family.js"
import { createWorkbenchBackend, type CredentialsPort } from "../workbench/backend.js"
import { LocalToolExecution } from '../env/local-tool-execution.js'
import type { LiteratureModels, LiteratureModel, LiteratureMedia } from '../protocol/literature-window.js'
import { literatureModels } from './literature-models.js'
import { SettingsStore } from "../store/settings.js"
import { createPiCredentialStore } from "../workbench/credential-store.js"
import { SessionTranscripts } from "../workbench/events.js"
import { Client as SshClient } from "ssh2"
import { ConnectionStore } from "../store/connections.js"
import { TaskStore } from "../store/tasks.js"
import { ScheduleStore } from "../store/schedules.js"
import { RemoteConnections } from "../remote/connections.js"
import { 没探明白后缀, 探测远端解释器, 选定 } from "../remote/interpreters.js"
import { 扫残留 } from "../remote/kernel-launch.js"
import { KERNEL_PACKAGE } from "../protocol/kernel-package.js"
import { 造一台假服务器 } from "../remote/fake-ssh.js"
import type { RemoteState, SshClientLike } from "../remote/ssh.js"
import type { SessionId } from "../runtime/types.js"
import { AnalysisBackground } from "../project/analysis-background.js"
import { beginRemoteAnalysis } from "../project/remote-analysis.js"
import type { CaptureRequest } from "../artifacts/capture.js"
import { rerunInputs, updateAnalysisReports } from "../project/analysis-reports.js"
import { WorkbenchServer } from "../workbench/server.js"
import { MemoryStore, gitBranch } from "../memory/store.js"
import { GITHUB_LATEST, github发布源 } from "../update/发布源.js"
import { 更新状态存储 } from "../update/状态存储.js"
import { 更新管家 } from "../update/检查.js"
import { 建更新服务 } from "../update/服务.js"
import { 假安装器, 本机安装器 } from "../update/本机安装器.js"
import { 渲染快照 } from "../memory/snapshot.js"
import { SuggestionQueue } from "../memory/queue.js"
import { 待装技能 } from "../memory/pending-skills.js"

/**
 * 每会话事件缓冲的字符上限。
 *
 * 取值依据 Spike C：xterm 的 5000 行 scrollback 是 20 万行输入下内存仍稳在
 * 526 MB 的原因，而 scrollback 是内存的主控参数。20 万字符约合数千行，
 * 与该量级同阶。**它是内存预算，不是显示偏好**——调大之前先算会话数 × 上限。
 */
export const DEFAULT_TERMINAL_SCROLLBACK_CHARS = 200_000

export interface CreateWorkbenchOptions {
  onLocalPythonActivity?: (session: string, running: boolean) => void
  /**
   * 临时会话的目录根。**测试必须给**——不给就落到开发机的 `~/DAWN/scratch`。
   */
  scratchRoot?: string
  /**
   * 全局技能目录。**测试必须给**——不给就落到开发机的 `~/DAWN/skills`，
   * 与 `scratchRoot` 同一条理由（那条已经为此栽过：往家目录里写）。
   */
  skillsDir?: string
  /**
   * 自带技能的目录（随应用发布，**只读**）。
   *
   * **不往用户目录里偷偷写**：拷一份过去的话，应用升级时那份是旧的，
   * 而人根本不知道自己手上是哪一版。放在这儿，它永远跟着应用走。
   * 想改？把那个文件夹复制到 `~/DAWN/skills` 下再改——那是显式的。
   */
  builtinSkillsDir?: string
  /** 自带的子 agent（随应用发布，只读）；全局的在 `~/DAWN/agents`（或 `DAWN_AGENTS_DIR`） */
  builtinAgentsDir?: string
  agentsDir?: string
  /** 全局记忆根（USER.md/MEMORY.md/队列/待装技能）。**测试必须给**——不给就落到开发机的 `~/DAWN/memories` */
  memoriesDir?: string
  configPath: string
  dbPath: string
  artifactStoreDir?: string
  readOnly?: boolean
  onInternalError?: (operation: string, err: unknown) => void
  sessionDiagnostic?: (line: string) => void
  /** 凭证库。**app 自己管凭证**，不要求用户手写进配置文件 */
  credentials: CredentialsPort
  /**
   * 交给系统打开一个绝对路径（②-A′ · F3）。
   *
   * **参数传进来，不在这里 import electron**——wiring 是纯逻辑，
   * 要能在没有 Electron 的测试里跑起来。主进程传 `shell.openPath`。
   */
  openPath?: (absolutePath: string) => Promise<string>
  dockDesktop?: import("../files/dock-operations.js").DockDesktop
  /** 窗口在不在前台（远程助理的通知据此闭嘴） */
  isForeground?: () => boolean
  /** 桌面通知的出口（2026-09-27）。**参数传进来，不在这里 import electron**——与上面几条同一个理由 */
  desktopNotify?: import("../workbench/desktop-notify.js").桌面通知出口
  /** 取走「点了通知、还没回到的那段」（读了就清）。主进程拿着 */
  takePendingOpenSession?: () => string | undefined
  /** 扔进废纸篓。**只有主进程碰得到 `shell.trashItem`** */
  trashItem?: (absolutePath: string) => Promise<void>
  /** 系统的下载目录。**只有主进程问得到 `app.getPath("downloads")`** */
  downloadsDir?: string
  /**
   * 应用内更新（2026-09-06，规格 `2026-09-06-应用内更新-design.md`）。
   *
   * **不给就是这套壳里没有更新这件事**（无头、测试）：六个操作如实拒，
   * 界面上少一行——**不假装「已是最新」**，那句话是假的。
   *
   * 版本与路径都由主进程给：`app.getVersion()` 读的是包里的 `package.json`
   * （2026-09-06 在真的 0.0.2 包上量过），wiring 这一层不 import electron。
   */
  更新?: {
    当前版本: string
    /** `userData/update.json` */
    状态文件: string
    /** macOS：`.app` 的路径；换包动的是它的父目录。AppImage：`$APPIMAGE` 那个文件 */
    应用路径?: string
    /** 下下来的包放哪儿（`userData/update/`） */
    下载目录: string
    /**
     * 换完包重启。**只有主进程做得到**（`app.relaunch()` + `app.exit()`）——
     * wiring 是纯逻辑，不 import electron。
     */
    重启?: () => void
    /**
     * 换包**之前**把凭证交给下一版（规格 U5）。主进程给——
     * 它手里才有 `CredentialStore` 与钥匙串。
     */
    交接?: (到版本: string) => void
    /** 更新出事时记一行（主进程写进 `startup.log`） */
    记?: (话: string) => void
  }
  /** 每会话事件缓冲上限（字符）。默认 `DEFAULT_TERMINAL_SCROLLBACK_CHARS` */
  terminalScrollbackChars?: number
  /** 写权租约的 TTL（秒）。**默认 300**；e2e 调小它来验过期那条路 */
  leaseTtlSeconds?: number
  /** pi 压缩时保留最近多少 token（2026-09-27，测试旋钮）。不给 = 照 pi 的默认 */
  compactKeepRecentTokens?: number
  /**
   * 用假服务器代替真 SSH（②-B · R3）。**mock 模式与 e2e 用**。
   *
   * 准入规则 1：新增的协议操作要在同一次改动里有 mock 分支，
   * 否则「添加服务器 → 连接」这条路径在 mock 模式下走不通，
   * 于是它只能靠人拿真机试——那意味着**它几乎不会被试**。
   */
  fakeSsh?: boolean
  /**
   * 一个项目都没有时使用的默认工作区。
   *
   * 给出时启动阶段会保证至少存在一个项目——**「打开文件夹」因此不再是准入门槛**。
   * 已经有项目时这个值不生效，目录也不会被创建。
   */
  defaultWorkspace?: string
  /**
   * pi 的 `models.json` 路径。给出时可覆盖内置 provider 的 baseUrl 与凭证。
   *
   * **这是 mock 模式的入口**：`scripts/dev-mock.mjs` 写一份指向本地假推理
   * 服务器的 models.json，于是整条真链路照跑、只有模型是假的。
   */
  modelsPath?: string
  /**
   * 子 agent 入口的绝对路径。**给了才注册 `subagent` 工具**（①-B″ · S1）。
   *
   * 由 `main.ts` 按 `import.meta.dirname` 算出来——那是 `dist/electron/`，
   * 子侧入口就打在它旁边。**不在这里算**：本模块不该知道构建产物的布局。
   */
  subagentChildEntry?: string
  /**
   * 我们那台 MCP 服务器的入口（B1 路线 B）。
   *
   * **给了才把工具递给 ACP agent**；不给就退回「客人模式」（路线 C）。
   * 与 `subagentChildEntry` 同一条规矩：**路径由 `main.ts` 算**，
   * 本模块不该知道构建产物的布局。
   */
  dawnMcpEntry?: string
  /** Desktop-owned CLI transport; omitted in standalone and service-only hosts. */
  desktopCli?: { entry: string; executable: string; descriptor: string }
  /**
   * 去哪找外部 CLI 自己的配置（codex 的 `models_cache.json`）。
   * **不给时读真实家目录**；e2e 指向隔离目录，理由见 `backend.ts` 的同名字段。
   */
  cliHome?: string
  /**
   * 跳过「建会话前检查凭证」这道自有守卫。
   *
   * **只在 mock 模式下为真**：那时凭证由 models.json 提供，我们的守卫
   * （它的存在理由是「不要带着空 key 去发请求」）就成了多余的阻拦。
   */
  skipCredentialGate?: boolean
}

export interface Workbench {
  canSyncZotero(write: boolean): boolean
  searchLiterature(source: LiteratureSource, query: string, doi: boolean, signal: AbortSignal): Promise<LiteratureReport>
  literatureModels(sessionId: string | null, choice?: unknown): Promise<LiteratureModels>
  askLiterature(prompt: string, target: LiteratureModel, signal: AbortSignal, media?: LiteratureMedia): Promise<string>
  server: WorkbenchServer
  db: Database.Database
  sessions: SessionManager
  /**
   * 装配好的内置运行时。**只为让「权限门接上了没有」可被验证**（2026-08-13）。
   *
   * 不导出它，那句 `gate: 权限门` 就没有任何测试盯得住：
   * 直接 `new NativeRuntime({gate})` 的用例验的是运行时那一层，
   * **摘掉接线它们照样绿**（变异验证当场发现）。
   */
  nativeRuntime: NativeRuntime
  sessionUsage: (sessionId: string) => import('../cli/usage.js').CliUsage
  /** 事件中枢。`main.ts` 把它的推送接到 webContents */
  events: SessionTranscripts
  /**
   * 远端连接状态的推送口（②-B · R3）。**只有一个听众**——`main.ts`。
   *
   * 它与会话那条通道分开的理由：**一台服务器不属于任何会话**。
   * 塞进 `SessionUpdate` 就得给它编一个假的 `sessionId`，
   * 而编出来的 id 迟早会被人当真。
   */
  onRemoteState(cb: (u: { connectionId: string; state: RemoteState }) => void): () => void
  /**
   * 服务器名单里某条记录变了（远程内核，2026-09-03）。**同一个听众、同一条 IPC 通道，另一种载荷。**
   *
   * 与 `onRemoteState` 分开：那条推的是「连着没有」，这条推的是「库里那行字变了」
   * （目前只有解释器路径）。**改它的人可能根本不是界面**——`run_code` 探到唯一那条时
   * 会自己写进去；不推的话屏上一直显示「还没选」而内核已经在用了。
   */
  onRemoteListChanged(cb: () => void): () => void
  onTerminalSSH(cb: (terminalId: string, name: string) => void): () => void
  /**
   * 更新状态变了（2026-09-06）：**推的是整份状态**，界面照它画。
   * 下载进度靠它，不靠界面轮询——轮询会在两次之间显示一个停住的进度条。
   */
  onUpdatePush(
    cb: (回执: { 状态: import("../protocol/entities.js").更新状态; 自动检查: boolean }) => void,
  ): () => void
  /**
   * **网页那一格里的下载落一条 Run**（批 4，2026-08-18，作者选的乙）。
   *
   * ## 为什么下载在这里要记，而 SFTP 那条不记
   *
   * `远端文件` spec 第七节把「下载」判成不记，理由是*「只读，不改变任何东西」*
   * ——**对 SFTP 那是对的**：源头是一台已经在账本里的机器（连接 + 绝对路径）。
   *
   * 网页里的下载差两点：**①它是数据进入这个项目的入口**，而那个 URL
   * 在别的任何地方都不出现；**②这个 URL 是观察，不是转述**——
   * 请求是我们自己发的，`will-download` 上那个 URL 与 `git status` 算出来的
   * 文件差集同一个性质。`agent的浏览器` 那份 spec 里「URL 验不了」那条禁令
   * 拦的是**模型自述**，在这里不成立。
   *
   * ## 它为什么长在 `Workbench` 上，而不是新开一条「主进程 → 账本」的路
   *
   * `will-download` 事件只有主进程看得见。但**给它一条通用的写账本的路，
   * 以后什么都能顺着它写**。所以这里给的是**一个名字写死、形状写死的函数**
   * ——与 `openPath` / `trashItem` 反方向的同一条缝。
   */
  记一次网页下载(入: { projectId?: string; url: string; 落点: string; 字节: number; 出错?: string }): void
  /** 启动对账修正的残留会话条数 */
  reconciled: number
  close(): void
  /** 退出前的收摊：**先停会话再关库**（否则 zeromq 的析构会让进程 SIGABRT） */
  closeAsync(timeoutMs?: number,observe?:(state:'drained'|'deadline'|'failed')=>void): Promise<void>
  /** 主任务、启动/停止、MCP、PTY、内核或传输活跃时，需要有界等待收尾。 */
  needsGracefulShutdown(): boolean
}

/**
 * 内核起 / 退出在转录里出声（spec 笔记本 §3/§6，审查 2026-08-26）。
 *
 * 胶囊只在坞的笔记本格里，人多半在看对话区——第一次跑代码等好几秒没回音、
 * 或者变量突然全没了，对话里得有一行说清发生了什么。`收掉` 的不喊：那是会话自己在收摊。
 */
export function 内核变化出声(events: SessionTranscripts, 对话: SessionId, 变化: 内核状态变化): void {
  const 名 = 变化.language === "R" ? "R" : "Python"
  if (变化.state === "starting") {
    // 远端要点名是哪台（定案 2，审查 2026-09-04）：一句「正在起 Python 内核…」
    // 在一段远端会话里读起来像是在本机起——而这两件事的等待时长、失败原因完全不同
    events.notice(对话, 变化.服务器 ? `正在为 ${变化.服务器} 启动 ${名} 内核…` : `正在起 ${名} 内核…`)
  } else if (变化.起来了) {
    /**
     * **起来了要有下文**（定案 2，审查 2026-09-04）。只说「正在起…」而不说「起来了」，
     * 那句话就永远悬着；而这一句同时是**唯一**说清「代码到底在哪台机器、哪个目录、
     * 用哪个解释器跑」的地方——远端会话里这三件事全都不是默认值。
     */
    const 起 = 变化.起来了
    events.notice(
      对话,
      起.服务器
        ? `内核已在 ${起.服务器} 的 ${起.cwd ?? "工作目录"} 起来（${起.解释器}）`
        : `内核已起来（${起.解释器}）`,
    )
  } else if (变化.起失败) events.notice(对话, `${名} 内核起不来：${变化.reason ?? "原因不明"}`)
  else if (变化.state === "detached") {
    // 掉线 = 分离（定案 6）：进程多半还在服务器上，别说「变量没了」
    events.notice(对话, `与 ${变化.服务器 ?? "服务器"} 断开；${名} 内核可能还在服务器上活着，重新连上后会试着接回`)
  } else if (变化.接回了) {
    /**
     * 认领回来了（定案 10）：同一个进程、变量都在。**「掉线时在飞」那半句必须说**——
     * 那段代码多半在服务器上跑完了，只是输出发给了一条已经不在的通道；
     * 不说的话，人看到的是「命令消失了」，然后会再跑一遍（副作用做两次）。
     */
    const 接 = 变化.接回了
    events.notice(
      对话,
      `重新连上 ${接.服务器 ?? "服务器"}，${名} 内核还活着，变量都在${接.掉线时在飞 ? "；掉线时正在跑的那段可能已经跑完，输出没收到" : ""}`,
    )
  } else if (变化.reason === "silent") {
    // 5 分钟静默兜底改成先确认（定案 5）：进程还在就不 reject，只说一声——每段执行只说一次
    events.notice(对话, `${名} 内核 5 分钟没有动静，进程还在，继续等；可以中断`)
  } else if (变化.state === "exited" && !变化.收掉) {
    /**
     * **退出的四种理由要说成四句不同的话**（定案 4/6/10/14）。
     * 运行时自己的那条 notice 在这条路上到不了转录——`转发` 只放 `kernel_output`——
     * 所以这里是唯一能说话的地方。断线那条不接「再跑一次」：得先把那台服务器连回来。
     */
    switch (变化.reason) {
      case "disconnected":
        events.notice(对话, `${名} 内核退出了：与服务器断开，内核里的变量已经不在了；重新连接后再跑会起新的一台`)
        break
      case "died":
        events.notice(
          对话,
          `${名} 内核在 ${变化.服务器 ?? "服务器"} 上没了（可能是内存耗尽或被集群杀掉）；这一段没跑完，变量已经不在了；再跑会起新的一台`,
        )
        break
      case "lost":
        events.notice(对话, `${名} 内核没撑过这次断线，变量已经不在了；再跑会起新的一台`)
        break
      case "abandoned":
        events.notice(对话, `${名} 内核退出了：已放弃接回；服务器上那台由下次连上时清掉`)
        break
      default:
        events.notice(对话, `${名} 内核退出了${变化.reason ? "：" + 变化.reason : ""}；再跑一次会起新的一台`)
    }
  }
}

/**
 * 内核这一次的变化要不要落进账本（远程内核，审查 2026-09-04 · 定案 3 的另一半）。
 *
 * **断线要在账本上留下名字。** 运行时发的那条 `exited` 带的是内核会话 id（`c1::python`），
 * 而 `runRecorder.ingest` 只挂在对话会话上——它一辈子收不到那条事件，
 * 于是正在飞的 `run_code` 在历史栏里收成一次「失败的工具调用」，**为什么失败没了**。
 *
 * 这里是唯一一处**已经做过 id 映射**的缝：`挂载.ts` 用 `反查` 把内核会话换回了对话。
 * 与 `内核变化出声` 并排、同样导出，理由也一样——装配层那一行接线本身要能被盯住。
 */
export function 内核变化记账(
  recorder: { 远端断了(sessionId: SessionId, reason: string): void },
  对话: SessionId,
  变化: 内核状态变化,
): void {
  // 分离也算（定案 6）：账本上那一笔说的是「这段 run_code 的结果我们没收到」——
  // 对它来说「进程还在等接回」与「进程没了」是同一件事，而 `detached` 才是掉线的第一现场
  if (变化.state === "detached" || (变化.state === "exited" && 变化.reason === "disconnected"))
    recorder.远端断了(对话, "disconnected")
}

export function createWorkbench(opts: CreateWorkbenchOptions): Workbench {
  // 缺配置就写一份带注释的默认模板，**不是抛 ENOENT**——见 loader.ts 的说明
  const registry = loadRegistryOrDefault(opts.configPath)

  mkdirSync(dirname(opts.dbPath), { recursive: true })
  const db = new Database(opts.dbPath)
  migrate(db)

  const projectStore = new ProjectStore(db)
  const sessionStore = new SessionStore(db)
  const runStore = new RunStore(db)
  const artifactStore = new ArtifactStore(db)
  const kernelEnvironmentIds=new Map<string,{snapshotId:string;instanceId:string|undefined}>()
  artifactStore.recover()
  const artifactRetention = new ArtifactRetention({store:artifactStore,directory:opts.artifactStoreDir ?? join(dirname(opts.dbPath),'artifact-store')})
  const analysisReports = new AnalysisBackground({
    valid: ({projectId, root}) => {
      const project = projectStore.get(projectId)
      return !opts.readOnly && !!project && !project.temporary && resolve(project.workspace) === root
    },
    failed: (sessionId, reason) => events.notice(sessionId, "分析解读未能记录。" + reason),
  })
  const artifactCapture = new ArtifactCapture({store:artifactStore,
    report: (execution, files, step, output) => {
      const project = projectStore.get(execution.projectId)
      if (!project || project.temporary || resolve(project.workspace) !== execution.workspace) return
      try {
        const result = updateAnalysisReports(execution, files, step, output)
        if (result) analysisReports.record(execution)
        return result
      }
      catch (error) {
        events.notice(execution.sessionId as SessionId, "分析步骤未能记录。" + (error instanceof Error ? error.message : String(error)))
        return
      }
    },
    scope:sessionId=>{const rec=sessionStore.get(sessionId);return !opts.readOnly&&rec?.projectId&&!rec.connectionId&&registry.agents[rec.agentId]?.kind==='native'?{projectId:rec.projectId,workspace:rec.workspace,sessionId}:undefined},
    environment:(sessionId,request)=>{if(request.language){const inner=`${sessionId}::${request.language}` as SessionId,entry=kernelEnvironmentIds.get(inner),instanceId=内核运行时.kernelInstanceId(inner);return instanceId&&entry?.instanceId===instanceId?environments.get(entry.snapshotId):undefined}const id=会话环境.get(sessionId);return id?environments.get(id):undefined},
    changed:(sessionId,facts,execution)=>{const environment=execution?.environment as{id?:string;kind?:string}|undefined;if(execution?.runId&&execution.language&&environment?.kind==='kernel'&&environment.id)runStore.patchEnvironment(execution.runId,environment.id);if(facts?.toolCallId)nativeRuntime.recordArtifactFiles(sessionId as SessionId,facts.toolCallId,facts);else if(facts?.runId)runStore.patchFiles(facts.runId,{filesWritten:facts.filesWritten,filesCreated:facts.filesCreated,mayIncludeUserEdits:facts.mayIncludeUserEdits});const rec=sessionStore.get(sessionId);if(rec?.projectId)for(const s of sessionStore.listByProject(rec.projectId))events.invalidateArtifacts(s.id as SessionId)},
  })
  // 应用级设置：两个解释器路径住在这里（②-A 后续）
  const settingsStore = new SettingsStore(db)
  const localToolExecution = new LocalToolExecution(() => settingsStore.localTools())
  const localToolEnvironment = (env: NodeJS.ProcessEnv) => localToolExecution.environment(env)

  /**
   * 装机 id（远程内核，2026-09-03）：远端 connection.json 的文件名里带它，
   * **两台电脑共用一个服务器账号时互不误杀**——「扫残留」按这个 id 匹配，
   * 少了它，我这台一连上就把同事那台正在用的内核清了。
   *
   * **第一次要用时才生成**：没用过远端内核的人库里就不该多这一行。
   */
  const 装机id = (): string => {
    const 有 = settingsStore.get("install.id")
    if (有) return 有
    const id = randomBytes(4).toString("hex")
    settingsStore.set("install.id", id, new Date().toISOString())
    return id
  }

  /**
   * 每台服务器这一轮的「扫残留 + 接回」（远程内核，审查 2026-09-04）。**连上时开始，起内核前要等它。**
   *
   * 扫的动作是对每个 `dawn-<装机id>-*.json` 逐文件 `pkill -9 -f "[d]${b#d}"` 再 `rm`，它**认不出刚起的那一台**——
   * 不等的话，「连上就跑一段代码」会稳定地把自己刚起的内核杀掉。
   * 两个字段都是**永不 reject** 的 promise：这是一道闸，不是一件要人处理的事。
   *
   * - `等`：起内核前要等的那道闸。**断线/断开时置空**——它是「这一次连接扫过且接回过了没有」，
   *   不是「这台服务器这辈子」。留着的话，重连之后等到的是上一条连接那条早就 settle 的 promise。
   * - `链`：这台服务器上最后一条链（不管还在不在飞）。新一轮**接在它后面跑**。
   *
   * 为什么要串起来（审查 2026-09-04）：「断→连→断→连」快来一遍时，`ready` 会写下第二条链，
   * 而第一条还在飞——于是同一台服务器上两次扫残留、两次 `接回远端` 互相踩（一条正在重建隧道，
   * 另一条看到同一条 `分离的` 记录也去认领同一个 pid）。**串比发代号小**：给每条链发个代号只能让
   * 过期那条的接回变成空操作，挡不住「上一条的接回还在飞、新一条就开跑」。
   */
  const 扫过 = new Map<string, { 等: Promise<void> | undefined; 链: Promise<void> }>()

  // pi 的凭证接口。加密仍由我们负责，**缓存是必需的**——见 credential-store.ts
  const piCredentials = createPiCredentialStore(opts.credentials)

  /**
   * provider 的连接设置 → pi 认的 `models.json`（2026-08-10）。
   *
   * pi 自带 40 个 provider 的地址，**有 8 个不自带**（Bedrock / Azure / Vertex /
   * Cloudflare 两个 / opencode 两个 / radius）——它们的地址跟账号、区域、项目走。
   * pi 读这些的入口只有 `modelsPath` 指的那份 json，而生产环境**从来没传过**。
   *
   * **每次启动重新生成**：以 `providers.yaml` 为唯一事实来源。
   * 那个路径同时是 pi 缓存远端目录的地方，可能被它覆盖——
   * 不重新生成的话，用户的覆盖会某天悄悄消失而没有任何迹象。
   */
  /**
   * **写到一个跟基底不同名的文件里**（`models.generated.json`）。
   *
   * 同名会让「基底」和「产物」变成同一个文件，于是删掉一条连接设置之后，
   * 下一次生成又会从上一次的产物里把它读回来——**删不掉，且没有任何迹象**。
   * 开发/测试时基底是假服务器那份目录，正好会撞上这个。
   */
  const 生成的模型目录 = writeModelsJson(
    join(dirname(opts.dbPath), "models.generated.json"),
    registry.providers,
    opts.modelsPath,
  )

  /** **提出来复用**：模型目录端口要问的就是这一个实例（它持有 ModelRuntime 缓存） */
  /**
   * **工具权限门**（2026-08-13）。
   *
   * 此前 `NativeRuntime` 一直没收到 gate——`native.ts` 里那道门写得很认真、
   * 注释还写着*「授权门静默失效比没有还危险」*，而它**从来没被接上过**。
   * `providers.yaml` 里那行 `capabilities: [chat, exec]` 至今没有任何东西在执行。
   *
   * **档位是每次调用现取的**（`settings.get`），不是建会话时读一次：
   * 读一次的话，在设置里改完档要等下次建会话才生效，
   * 那是「设置里改了、界面上没反应」的经典形状。
   */
  /** 定时任务的会话按它自己存的档（2026-08-22）；别的会话跟全局设置 */
  const 按会话的档 = new Map<string, 权限档>()
  /** 设置里存的档（2026-08-23 起三档）；不认识的值当全放行，**但要能认出 ask-risky**——此前这里把它折成了全放行 */
  const 读全局档 = (): 权限档 => {
    const v = settingsStore.get("permission.mode")
    return v === "deny-risky" || v === "ask-risky" ? v : "allow-all"
  }
  const 权限门 = 造门((sessionId) => (sessionId && 按会话的档.get(sessionId)) || 读全局档())

  /**
   * Jupyter 内核的运行时。**提出来命名，因为现在有两个用处**（②，2026-08-14）：
   * `kind: kernel` 那条既有的会话类型，以及**普通对话挂的内核**。
   * 各造一个的话，两边会各起各的进程，而「这段对话的 df 在哪台里」就说不清了。
   */
  const 内核运行时 = new KernelRuntime({ installId: 装机id,onEnvironment:(inner,snapshot)=>{const snapshotId=environments.put(snapshot,new Date().toISOString());kernelEnvironmentIds.set(inner,{snapshotId,instanceId:内核运行时.kernelInstanceId(inner)})} })

  // 远端路径只通过该连接读取，不能交给本机的工作区探针。
  const captureRemoteAnalysis = async (sessionId:string, request:CaptureRequest, kernelCwd?:string, snapshot?:EnvironmentSnapshot, scriptVersion?:string) => {
    const session = sessionStore.get(sessionId)
    if (opts.readOnly || !session?.projectId || !session.connectionId || !session.remoteProjectPath ||
        registry.agents[session.agentId]?.kind !== 'native') {
      if (scriptVersion) throw Error("服务器项目已变化，请重新打开脚本。")
      return
    }
    const { connectionId, remoteProjectPath:root, projectId } = session
    const executor = remoteConnections.executorOf(connectionId)
    const cwd = kernelCwd ?? session.remoteCwd
    if (!executor || !cwd) {
      if (scriptVersion) throw Error("服务器已断开，请重新连接。")
      return
    }
    const valid = () => {
      const current = sessionStore.get(sessionId)
      return current?.connectionId === connectionId && current.remoteProjectPath === root &&
        current.projectId === projectId && remoteConnections.executorOf(connectionId) === executor
    }
    const notify = (error?:unknown) => {
      if (error) events.notice(sessionId as SessionId, "分析步骤未能记录。" + (error instanceof Error ? error.message : String(error)))
      else for (const row of connectionStore.projectSessions(connectionId,root)) events.invalidateArtifacts(row.id as SessionId)
    }
    try {
      // Reuse the version captured at admission. Never infer it from a configured path.
      const environment = snapshot?.where?.connectionId === connectionId && snapshot.language === request.language
        ? {version:snapshot.version} : {}
      const python = connectionStore.get(connectionId)?.interpreters?.python
      return await beginRemoteAnalysis({executor,connectionId,root,cwd,projectId,sessionId,store:artifactStore,valid,python},
        request,notify,{environment,...(scriptVersion ? {scriptVersion} : {})})
    } catch (error) {
      if (scriptVersion) throw error
      notify(error)
      return
    }
  }
  /**
   * 对话的内核（②）。**每种语言一台、各自懒起**——
   * 没人跑代码时它一个进程都不占。
   */
  const 对话的内核 = new 对话内核({
    captureExecution: async request => {
      const snapshot = await 内核运行时.waitForEnvironment(`${request.sessionId}::${request.language}` as SessionId)
      let inputPaths = request.inputPaths
      if (!request.toolCallId && !request.inspection && inputPaths?.length === 1) {
        const session = sessionStore.get(request.sessionId)
        if (session?.projectId && !session.connectionId) {
          try {
            const prior = rerunInputs(resolve(session.workspace), inputPaths[0]!, id => artifactStore.executionInputs(session.projectId!, id).filter(o => o.sessionId === request.sessionId))
            inputPaths = [...inputPaths, ...prior]
          } catch { /* A missing or damaged index cannot prevent a kernel run. */ }
        }
      }
      const capture: CaptureRequest = {
        tool: request.toolCallId ? "run_code" : "notebook", code: request.code, language: request.language,
        kernelId: request.kernelId, sequence: request.sequence, toolCallId: request.toolCallId, runId: request.runId,
        inputPaths, analysisStep: request.analysisStep, inspection: request.inspection, snapshotOutputs: true,
      }
      return request.scriptVersion || sessionStore.get(request.sessionId)?.connectionId
        ? captureRemoteAnalysis(request.sessionId,capture,request.remoteCwd,snapshot,request.scriptVersion) : artifactCapture.begin(request.sessionId, capture)
    },
    runtime: 内核运行时,
    // **工作区从会话表取**：代码总得有个地方跑，取不到就起不了（那时如实报错）
    workspaceOf: (对话) => sessionStore.get(对话)?.workspace,
    // 每台内核一个隔离目录，与 per-session 隔离同一条纪律
    // 挂在数据库同级（与 `models.generated.json` 同一条惯例），**每台一个目录**
    sessionDirOf: (对话, 语言) => join(dirname(opts.dbPath), "kernels", 对话, 语言),
    /**
     * 解释器路径**每次现取**（与 `interpreterOf` 那条同一个理由）：
     * 缓存住的表现是「我在设置里改了，起内核还是用旧的」。
     *
     * **只配一门是常态**（作者点出来的：有人只用 R，有人只用 Python），
     * 所以另一门返回 undefined 不是异常——挂载层会如实说「还没配」。
     */
    /**
     * **远端会话走那台服务器自己的那一份**（远程内核，定案 1）。本机的路径在这台电脑上有意义，
     * 送到服务器上就是一条不存在的路径——那时报的错会是「起不来」，而真正的原因是「配错了地方」。
     *
     * 没配就现探一次，三条路（定案 1）：
     *   - 唯一装了内核包的 → 用它，**并写进这台服务器的配置**、在转录里说一声；
     *   - 多个 → **不替人挑**（挑错了变量都在另一台里），让用户去笔记本格选；
     *   - 零个 → 说清装法，不猜一条路径去试。
     */
    interpreterOf: async (语言, 对话) => {
      const rec = sessionStore.get(对话)
      const cid = rec?.connectionId
      if (!cid) return settingsStore.get(语言 === "python" ? "interpreter.python" : "interpreter.r")
      const conn = connectionStore.get(cid)
      if (!conn) throw new Error(`没有这台服务器：${cid}`)
      /**
       * **先等这台的扫残留跑完**（审查，2026-09-04）。`扫残留` 对每个 `dawn-<装机id>-*.json` 逐文件
       * `pkill -9 -f "[d]${b#d}"`，只放过「别动」名单上的，**分不出「上次留下的」与「这一秒刚起的」**——连上之后立刻跑一段代码，
       * 内核起来的那一刻正撞在扫的窗口里，它会被自己人杀掉，症状是「第一次跑必挂、再跑就好」。
       *
       * `interpreterOf` 是每一次起内核的必经之路，闸设在这里最省：
       * 扫完了就是一个已经 settle 的 promise，`await` 不花时间。扫失败也不拦（那条链自己吞了错）。
       */
      await 扫过.get(cid)?.等
      const 已配 = 语言 === "python" ? conn.interpreters?.python : conn.interpreters?.r
      if (已配) return 已配
      const ex = remoteConnections.executorOf(cid)
      // **不在这里顺手连**：起内核是一次很具体的动作，替人拨一条要输口令的连接会把它变成一件说不清的事
      if (!ex) throw new Error(`服务器「${conn.label}」没连着——在侧栏按「连接」再试`)
      const 名 = 语言 === "R" ? "R" : "Python"
      const 包 = 语言 === "R" ? "IRkernel" : "ipykernel"
      // 探测要跑十几条命令、好几秒——**不出声的话，人看到的是「按了没反应」**
      events.notice(对话, `${conn.label} 上还没选 ${名}，正在探测…`)
      const 候选 = await 探测远端解释器(ex.exec.bind(ex), 语言, conn.interpreters ?? {})
      const 定 = 选定(候选)
      if (定.kind === "one") {
        connectionStore.setInterpreter(cid, 语言, 定.path)
        events.notice(对话, `${conn.label} 上用的是 ${定.path}（唯一装了 ${包} 的 ${名}），已记进这台服务器的设置`)
        远端名单变了?.()
        return 定.path
      }
      if (定.kind === "many") {
        throw new Error(`${conn.label} 上找到 ${定.n} 个装了 ${包} 的 ${名}，请用户在右侧笔记本面板里选一个；选定后再试`)
      }
      /**
       * **「没有」与「没探明白」要分开说**（审查，2026-09-04）。后者是起了它一次但判不出包在不在
       * （八秒没应答、退出码怪、报了句不认识的错）——那时一句干脆的「没有装 ipykernel」
       * 会把人支去装一个**可能早就装好了**的包，而真正坏掉的是那条路径本身。
       */
      throw new Error(
        `${conn.label} 上没有装了 ${包} 的 ${名}。装法：${KERNEL_PACKAGE[语言].how}。装好后再试${没探明白后缀(定.unknown)}`,
      )
    },
    /**
     * 这段对话的内核起在哪台服务器上（远程内核）。**给的是句柄不是执行器**：
     * 断线重连之后这段会话还要能接着用（`handleOf` 的说明）。
     *
     * 工作目录取会话此刻在的那个目录——会话表里存的是绝对路径；
     * 取不到才退回家目录（`~` 送到远端会被当成字面目录名）。
     */
    remoteOf: (对话) => {
      const rec = sessionStore.get(对话)
      if (!rec?.connectionId) return undefined
      const conn = connectionStore.get(rec.connectionId)
      if (!conn) return undefined
      const 家 = remoteConnections.executorOf(rec.connectionId)?.loginEnv()["HOME"]
      return {
        executor: remoteConnections.handleOf(rec.connectionId, conn.label),
        cwd: rec.remoteCwd ?? 家 ?? "~",
        connectionId: rec.connectionId,
        label: conn.label,
      }
    },
    /**
     * **把内核的输出送进对话的转录**（②，2026-08-14）。
     *
     * 内核事件带的是内核自己的 sessionId（`c1::python`），
     * 直接 ingest 会落到一段不存在的会话上——所以换成对话的 id，
     * **并带上是哪门语言**（协议 5.5），否则两台内核的输出混在一起没有判据。
     *
     * **只转发内核输出这一种**：`started` / `idle` 那些是内核会话自己的
     * 生命周期事件，混进对话的转录会让「这一轮说完了没有」凭空多出几个边界。
     */
    转发: (对话, 语言, 事件) => {
      const e = 事件 as { kind?: string }
      if (e.kind !== "kernel_output") return
      events.ingest(对话, { ...(事件 as object), sessionId: 对话, language: 语言 } as never)
    },
    // 执行前的接回门（定案 9）：与 `interpreterOf` 里那句 `await 扫过.get(cid)?.等` 同一道闸——扫残留 + 接回都在这条 promise 里
    接回门: (对话) => {
      const cid = sessionStore.get(对话)?.connectionId
      return cid ? 扫过.get(cid)?.等 : undefined
    },
    /**
     * 内核状态变了 → 整份重发给订阅者（笔记本，2026-08-26）。
     * `events` 在下面才建，但与上面的 `转发` 一样只在回调里引用——第一次有内核起来时它早就在了；
     * 不另加 setter、也不挪构造顺序，改动最小。
     */
    状态变了: (对话, 变化) => {
      events.setKernels(对话, 对话的内核.状态列表(对话).map(k => {
        const id = 内核运行时.kernelInstanceId(`${对话}::${k.language}` as SessionId)
        return { ...k, ...(id ? { kernelInstanceId: id } : {}) }
      }))
      内核变化记账(runRecorder, 对话, 变化)
      内核变化出声(events, 对话, 变化)
      if (变化.language === "python") opts.onLocalPythonActivity?.(对话, 变化.state === "busy" && 变化.服务器 === undefined)
    },
  })

  /**
   * MCP（2026-08-15）。**一池子连接跟着应用走**，不跟着会话走：
   * 一段会话结束就关掉的话，下一段又要重起一遍（有些服务器起来要好几秒）。
   *
   * 密钥从钥匙串取，键是 `mcp:<服务器名>:<变量名>`——
   * **`providers.yaml` 里只有变量名**，那份文件会被分享、会进 git。
   */
  const mcp池 = new MCP池({
    取密: (服务器名, 变量名) => opts.credentials.get(`mcp:${服务器名}:${变量名}`),
    可用: (名, 配, 工作区) => {
      const current = 合名单(registry.mcp, 工作区).服务器.find(server => server.名 === 名)
      return settingsStore.get(`mcp.off.${名}`) !== '1' && !!current && JSON.stringify(current.服务器) === JSON.stringify(配)
    },
  })

  const mcp门 = 造MCP门(
    // 与 native 那道门同一套取档(审查 debug A8):定时任务/会话级档也管得住 MCP 工具,不再只看全局
    (sessionId) => (sessionId && 按会话的档.get(sessionId)) || 读全局档(),
    /**
     * **信任读本机的设置库，不读配置文件。**
     * 项目级名单住在 `.dawn/mcp.yaml`，会跟着仓库被 clone——
     * 让它声明自己可信，门就等于不存在。
     */
    // 信任按「名字 + 命令指纹」记(审查 debug G6):同名但命令不同 = 另一台,不继承信任
    (服务器名, 指纹) => settingsStore.get(`mcp.trusted.${服务器名}:${指纹}`) === "1",
  )

  /**
   * 这段会话能用哪几台、各有哪些工具。
   *
   * **一台起不来不拖垮其余的**：`备好` 从不抛异常，失败会变成一条 `问题`，
   * 由运行时在对话里留一句话（规格 7.5：不静默）。
   */
  const 取MCP工具 = async (工作区: string | undefined) => {
    const 名单 = 合名单(registry.mcp, 工作区)
    // 关掉哪几台同样是本机的事（同一个理由）
    const 能用的 = 名单.服务器.filter((x) => settingsStore.get(`mcp.off.${x.名}`) !== "1")
    const 问题 = [...名单.问题]
    const 工具: import("../mcp/客户端.js").MCP工具[] = []
    for (const 台 of 能用的) {
      const r = await mcp池.备好(台.名, 台.服务器, 工作区)
      if (r.失败) 问题.push(`「${台.名}」没连上：${r.失败}`)
      else 工具.push(...r.工具)
    }
    return { 工具, 名单: 能用的.map((x) => ({ 名: x.名, 服务器: x.服务器 })), 问题 }
  }

  /**
   * 技能的两个位置（S20，2026-08-15）。
   *
   * **全局那个放在看得见的地方**（`~/DAWN/skills`，与 `~/DAWN/scratch` 同一个家）：
   * 技能是**用文件夹装的**（一个 `SKILL.md` + 可能带的脚本），
   * 人要能在访达里把它拖进去。藏进应用数据目录的话，
   * 「怎么装一个技能」就只能靠文档——而那正是「看不见的能力等于不存在」。
   *
   * **项目级用 `.dawn/skills`**，与 `.dawn/agents/`、`.dawn/mcp.yaml` 同一个家；
   * pi 默认那个是 `.pi/skills`，我们不跟——一个项目里两套隐藏目录更难解释。
   */
  /**
   * 记忆的家（2026-08-25，学自 dsh-memory-evolve；规格 `2026-08-25-记忆-design.md`）。
   * 与技能同一条理由放在看得见的地方：`~/DAWN/memories`——记忆文件是给人直接
   * 编辑的（drift guard 兜着），藏进应用数据目录就没人编辑得了。
   * key 轨**不在这儿**：它落各项目工作区的 `.dawn/memory/`（可进 git）。
   */
  const 记忆根 = opts.memoriesDir ?? join(homedir(), "DAWN", "memories")
  const 记忆库 = new MemoryStore(记忆根)
  const 记忆依赖 = {
    memoriesDir: 记忆根,
    skillsDir: opts.skillsDir ?? join(homedir(), "DAWN", "skills"),
  }
  const 记忆队列 = new SuggestionQueue(join(记忆根, "SUGGESTIONS.jsonl"))
  const 待装技能库 = new 待装技能(join(记忆根, "pending-skills"), () => 记忆依赖.skillsDir)

  const 技能位置 = {
    全局目录: opts.skillsDir ?? join(homedir(), "DAWN", "skills"),
    项目目录名: join(".dawn", "skills"),
    ...(opts.builtinSkillsDir ? { 自带目录: opts.builtinSkillsDir } : {}),
    /** Personal tags share the installed catalog setting; [] deliberately clears package tags. */
    tagOverride: (filePath: string): readonly string[] | undefined => {
      const raw = settingsStore.get(`skill.tags.${resolve(filePath)}`)
      if (raw === undefined) return undefined
      try {
        const value: unknown = JSON.parse(raw)
        return Array.isArray(value) && value.every(tag => typeof tag === "string") ? normalizeSkillTags(value) : undefined
      } catch { return undefined }
    },
    /** 自带技能的档位：设置里那把键（2026-08-23）。没记过 = 按文件 */
    自带档: (name: string) => {
      const v = settingsStore.get(`skill.mode.${name}`)
      return v === "model" || v === "manual" || v === "off" ? v : undefined
    },
  }

  /** 子 agent 与技能同一套三层（2026-08-22）：`~/DAWN/agents` 你写的、自带的随应用、项目 `.dawn/agents` */
  const 子agent位置 = {
    全局目录: opts.agentsDir ?? join(homedir(), "DAWN", "agents"),
    ...(opts.builtinAgentsDir ? { 自带目录: opts.builtinAgentsDir } : {}),
    /** 自带的停没停：设置里那把键（2026-08-23）。运行时与设置屏共用这一个闭包 */
    自带停用: (name: string) => settingsStore.get(`subagent.off.${name}`) === "1",
  }

  /** 侧边对话（2026-09-24）：「读主对话」在后端里，后端在下面才建——先留个位子，建好后由它登记进来 */
  let 读主对话: ((sid: string) => string | undefined) | undefined
  let cliHost: DesktopCliHost | undefined
  const cliEnvironment = async (spec: import("../runtime/types.js").SessionSpec) => cliHost ? cliHost.environment(spec.sessionId) : {}
  const terminalControl = new TerminalControl()
  const remoteTerminals = new RemoteTerminalRuntime({
    terminalControl,
    environment: async spec => {
      if (!cliHost) throw new Error("本次运行没有装配桌面 DAWN CLI，不能启动远端呈现")
      const env = await cliHost.environment(spec.sessionId)
      // Both the Shell's dawn function and the mode button reach this serialized launch.
      if (!remoteTerminals.ownerOf(spec.sessionId)) await attachRemoteAgent(spec.sessionId)
      return env
    },
    onExit: id => cliHost?.forgetTerminal(id),
  })
  const literatureServices = {
    /** 文献插件按需启用；本地固定 API 只供隔离开发与 Electron 验收。 */
    literatureEnable: () => ({
      off: !pluginEnabled("literature", settingsStore.get("plugin.literature.off")),
      read: settingsStore.get("plugin.literature.read") !== "0",
      save: settingsStore.get("plugin.literature.save") !== "0",
    }),
    literatureClient: () => new OpenAlexClient({
      ...(process.env.DAWN_FAKE_OPENALEX ? {fetch: async (input: string | URL | Request, init?: RequestInit) => {
        const target = new URL(process.env.DAWN_FAKE_OPENALEX!)
        if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || target.username || target.password) throw new Error("OpenAlex test fixture must use loopback HTTP")
        const original = new URL(String(input))
        if (original.origin !== "https://api.openalex.org") throw new Error("Unexpected literature request origin")
        return fetch(new URL(original.pathname + original.search, target), init)
      }} : {}),
    }),
    crossrefEnable: () => ({
      off: !pluginEnabled("crossref", settingsStore.get("plugin.crossref.off")),
      read: settingsStore.get("plugin.crossref.read") !== "0",
      save: settingsStore.get("plugin.crossref.save") !== "0",
    }),
    crossrefClient: () => new CrossrefClient({
      ...(process.env.DAWN_FAKE_CROSSREF ? {fetch: async (input: string | URL | Request, init?: RequestInit) => {
        const target = new URL(process.env.DAWN_FAKE_CROSSREF!)
        if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || target.username || target.password) throw new Error("Crossref test fixture must use loopback HTTP")
        const original = new URL(String(input))
        if (original.origin !== "https://api.crossref.org") throw new Error("Unexpected literature request origin")
        return fetch(new URL(original.pathname + original.search, target), init)
      }} : {}),
    }),
  }
  const nativeRuntime = new NativeRuntime({
    planningCountdown: true,
    pdfLibraryPath:join(dirname(opts.configPath),'pdf-research.sqlite'),
    localToolEnvironment,
    artifactCapture, captureRemoteAnalysis,
    analysisReports,
    terminals: terminalControl,
    credentials: piCredentials,
    /** 压缩参数（2026-09-27）：只有测试旋钮会给；只在内存里覆盖，不写 pi 的 settings.json */
    ...(opts.compactKeepRecentTokens ? { compaction: { keepRecentTokens: opts.compactKeepRecentTokens } } : {}),
    /** 侧边对话（2026-09-24）：后端在下面才建，这里晚绑定。**总是给**——给了运行时才装 `read_main_session` */
    读主对话: (sid) => 读主对话?.(sid),
    /** 输入卡上的权限档（codex-polish 第二档）：与上面那道门**读同一张表**，两处不会分家 */
    permissionTier: {
      取: (sid) => 按会话的档.get(sid),
      设: (sid, 档) => {
        if (档) 按会话的档.set(sid, 档)
        else 按会话的档.delete(sid)
      },
      全局: 读全局档,
    },
    /**
     * 视觉服务（2026-08-20）。**现取现用**：读的是被 `saveVision` 原地更新的
     * 那一个 registry 对象与钥匙串，设置里改完不用重启。
     * 三样缺一样就是 undefined——**缺失不等于能用**。
     */
    vision: () => {
      const v = registry.vision
      const key = opts.credentials.get("vision:apiKey")
      return v?.enabled && v.baseUrl && v.model && key
        ? { baseUrl: v.baseUrl, model: v.model, apiKey: key }
        : undefined
    },
    gate: 权限门,
    /** 浏览器插件（2026-08-25，学自 dsh-reef）：同一套「没记过 = 开着」 */
    browserEnable: () => ({
      off: settingsStore.get("plugin.browser.off") === "1",
      browse: settingsStore.get("plugin.browser.browse") !== "0",
      read: settingsStore.get("plugin.browser.read") !== "0",
      act: settingsStore.get("plugin.browser.act") !== "0",
      artifact: settingsStore.get("plugin.browser.artifact") !== "0",
    }),
    /** Office 插件的族开关（2026-08-25，学自 dsh-office）：设置键没记过 = 开着——插件卡上写明这个默认 */
    officeEnable: () => ({
      off: settingsStore.get("plugin.office.off") === "1",
      xlsx: settingsStore.get("plugin.office.xlsx") !== "0",
      pdf: settingsStore.get("plugin.office.pdf") !== "0",
      ppt: settingsStore.get("plugin.office.ppt") !== "0",
      docx: settingsStore.get("plugin.office.docx") !== "0",
    }),
    ...literatureServices,
    geoEnable: () => ({
      off: !pluginEnabled("geo", settingsStore.get("plugin.geo.off")),
      read: settingsStore.get("plugin.geo.read") !== "0",
      save: settingsStore.get("plugin.geo.save") !== "0",
    }),
    geoClient: () => new GeoClient({
      ...(process.env.DAWN_FAKE_SCIENCE ? {fetch: async (input: string | URL | Request, init?: RequestInit) => {
        const target = new URL(process.env.DAWN_FAKE_SCIENCE!)
        if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || target.username || target.password) throw new Error("Science fixture must use loopback HTTP")
        const original = new URL(String(input))
        if (!["https://eutils.ncbi.nlm.nih.gov", "https://www.ncbi.nlm.nih.gov"].includes(original.origin)) throw new Error("Unexpected research request origin")
        return fetch(new URL(original.pathname + original.search, target), init)
      }} : {}),
    }),
    sraEnable: () => ({
      off: !pluginEnabled("sra", settingsStore.get("plugin.sra.off")),
      read: settingsStore.get("plugin.sra.read") !== "0",
      save: settingsStore.get("plugin.sra.save") !== "0",
    }),
    sraClient: () => new SraClient({
      ...(process.env.DAWN_FAKE_SCIENCE ? {fetch: async (input: string | URL | Request, init?: RequestInit) => {
        const target = new URL(process.env.DAWN_FAKE_SCIENCE!)
        if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || target.username || target.password) throw new Error("Science fixture must use loopback HTTP")
        const original = new URL(String(input))
        if (!["https://eutils.ncbi.nlm.nih.gov", "https://www.ncbi.nlm.nih.gov"].includes(original.origin)) throw new Error("Unexpected research request origin")
        return fetch(new URL(original.pathname + original.search, target), init)
      }} : {}),
    }),
    uniprotEnable: () => ({
      off: !pluginEnabled("uniprot", settingsStore.get("plugin.uniprot.off")),
      read: settingsStore.get("plugin.uniprot.read") !== "0",
      save: settingsStore.get("plugin.uniprot.save") !== "0",
    }),
    uniprotClient: () => new UniProtClient({
      ...(process.env.DAWN_FAKE_SCIENCE ? {fetch: async (input: string | URL | Request, init?: RequestInit) => {
        const target = new URL(process.env.DAWN_FAKE_SCIENCE!)
        if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || target.username || target.password) throw new Error("Science fixture must use loopback HTTP")
        const original = new URL(String(input))
        if (!["https://rest.uniprot.org"].includes(original.origin)) throw new Error("Unexpected research request origin")
        return fetch(new URL(original.pathname + original.search, target), init)
      }} : {}),
    }),
    memoryEnable: () => ({
      off: settingsStore.get("plugin.memory.off") === "1",
      propose: settingsStore.get("plugin.memory.propose") !== "0",
      read: settingsStore.get("plugin.memory.read") !== "0",
      skill: settingsStore.get("plugin.memory.skill") !== "0",
    }),
    memoryDeps: () => 记忆依赖,
    /** 记忆快照：建会话时渲染（当前 git 分支实时取；确认的记忆下一段会话生效） */
    memorySnapshot: (ws) => 渲染快照(记忆库, ws, gitBranch(ws)),
    // 给了才认这两个位置；不给就完全是 pi 的原样
    skills: 技能位置,
    subagents: 子agent位置,
    // 给了才有那些外部工具；不给的装配一个字不受影响
    mcp: { 取工具: 取MCP工具, 池: mcp池, 门: mcp门 },
    // 给了才有 `run_code`；不给的装配（CLI、测试替身）一个字不受影响
    kernels: 对话的内核,
    ...(生成的模型目录 ? { modelsPath: 生成的模型目录 } : {}),
    ...(opts.subagentChildEntry ? { subagentChildEntry: opts.subagentChildEntry } : {}),
  })

  const sessions = new SessionManager({
    remotePtyRuntime: remoteTerminals,
    store: sessionStore,
    /**
     * 写权租约的 TTL（秒）。**默认 300**（`SessionManager` 里）。
     *
     * **可注入的唯一理由是可测**：作者报的那个「切回旧对话就写不进去了」
     * 只在租约过期之后才出现，而按默认值验一次要等五分钟——
     * 那种测试没人会跑，于是这条路等于没人看。
     */
    ...(opts.leaseTtlSeconds ? { leaseTtlSeconds: opts.leaseTtlSeconds } : {}),
    registry,
    runtimes: {
      native: nativeRuntime,
      pty: new PtyRuntime({ command: "sh", terminalControl, environment: cliEnvironment, localToolEnvironment, onExit: id => cliHost?.forgetTerminal(id) }),
      /**
       * Jupyter 内核（②-A · K4）。
       *
       * **必须装配**——不装的话 `kind: kernel` 的 agent 会在建会话时
       * 响亮失败（`SessionManager` 里那条显式分支），而不是悄悄变成一个 PTY。
       */
      kernel: 内核运行时,
      /**
       * 外部 CLI 的对话模式（①-C）。
       *
       * 命令来自 registry 的 agent 定义，**由 `commandOf` 现查**——
       * 与 `ptyRuntimeFor` 同一个理由：写死一个命令的话，
       * 配置里的 `codex` 会被起成 claude，**而进程照样起得来**。
       *
       * `onThreadId` **一拿到就落库**：codex 一轮一个进程，
       * 进程随时会退出，留在内存里等于随时会丢。
       */
      cli: new CliRuntime({
        commandOf: (spec) => {
          const rec = sessionStore.get(spec.sessionId)
          const def = rec ? registry.agents[rec.agentId] : undefined
          if (!def || def.kind !== "cli") {
            throw new Error(`会话 "${spec.sessionId}" 不是 cli agent，无法起外部 CLI`)
          }
          const family = familyOf(def.command)
          return { command: def.command, args: def.args, ...(family ? { family } : {}) }
        },
        onThreadId: (sessionId, threadId) => sessionStore.setCliThreadId(sessionId, threadId),
      }),
      /**
       * ACP 适配器（A1，2026-08-16）。
       *
       * 命令**由 registry 现查**——与 `cli` / `ptyRuntimeFor` 同一个理由：
       * 写死一个命令的话，配置里的 codex 适配器会被起成 claude 的，
       * **而进程照样起得来**。
       */
      acp: new AcpRuntime({
        commandOf: (spec) => {
          const rec = sessionStore.get(spec.sessionId)
          const def = rec ? registry.agents[rec.agentId] : undefined
          if (!def || def.kind !== "acp") {
            throw new Error(`会话 "${spec.sessionId}" 不是 acp agent，无法起 ACP 适配器`)
          }
          return { command: def.command, args: def.args }
        },
        /**
         * 上一次那段 ACP 会话（A3）。**两样都取到才给**——
         * 只有 id 没有指纹时不敢用它（见 schema 里那段）。
         */
        // **现查，不缓存**：与 `commandOf` 同一条理由
        agentIdOf: (spec) => sessionStore.get(spec.sessionId)?.agentId,
        /**
         * **把我们自己的工具递给它**（B1 路线 B）。
         *
         * 那台服务器由 **agent** 拉起，所以给的是命令 + 环境变量。
         * `node` 是记号（`launch.ts` 里那条）——它会被换成 Electron 自己
         * 那个二进制，于是**用户不必装 Node**。
         *
         * **令牌只走 `env`**：路径在进程列表里就看得见，令牌不能落盘。
         *
         * 网关没起来时不给（返回 undefined）——那时退回「客人模式」（路线 C），
         * **而不是给一台连不上的服务器**：后者对 agent 来说是
         * 「工具都在、每次调用都失败」，比没有更坏。
         */
        mcp: (spec) =>
          网关
            ? {
                name: "dawn",
                command: "node",
                args: [opts.dawnMcpEntry!],
                env: {
                  DAWN_GATEWAY_PATH: 网关.地址.path,
                  DAWN_GATEWAY_TOKEN: 网关.地址.token,
                  DAWN_SESSION_ID: spec.sessionId,
                },
              }
            : undefined,
        priorOf: (spec) => {
          const rec = sessionStore.get(spec.sessionId)
          return rec?.acpSessionId && rec.acpFingerprint
            ? { acpSessionId: rec.acpSessionId, fingerprint: rec.acpFingerprint }
            : undefined
        },
        // **一拿到就落库**：进程随时会退，留在内存里等于随时会丢
        onSessionId: (sessionId, acpSessionId, fingerprint) =>
          sessionStore.setAcpSession(sessionId, acpSessionId, fingerprint),
      }),
    },
    // pty agent 的命令逐个由 registry 定义，不能共用一个写死的 runtime
    /**
     * 解释器路径**每次现取**。
     *
     * 缓存住的表现是「我在设置里改了，建会话还是用旧的」——
     * 而那看起来像改动没保存。
     */
    interpreterOf: (language) =>
      settingsStore.get(language === "python" ? "interpreter.python" : "interpreter.r"),
    ptyRuntimeFor: (_id: string, def: PtyAgentDef) => {
      const family = familyOf(def.command)
      return new PtyRuntime({
        localToolEnvironment,
        terminalControl,
        environment: cliEnvironment,
        onExit: id => cliHost?.forgetTerminal(id),
        command: def.command,
        args: def.args,
        ...(family ? { family } : {}),
      })
    },
    // 只问有无，取值由 pi 内部经 piCredentials 完成。
    // 开口说话是人主动的动作——这一刻先核验（进钥匙串），免得启动 5 秒内开口撞上「还没核验」被 pi 说 not configured
    ...(opts.skipCredentialGate
      ? {}
      : {
          hasCredential: (providerId: string) => {
            opts.credentials.warm?.()
            return opts.credentials.configured().includes(providerId)
          },
        }),
    workspaceRoot: process.cwd(),
  })

  // 上次进程留下的 starting/alive 不可能仍然存活，显式转 exited（规格 7.5）
  terminalControl.setHost({
    grant: id => { sessions.leases.release(id); sessions.leases.acquire(id, 'engine') },
    reclaim: id => { sessions.leases.release(id); sessions.leases.acquire(id, 'user') },
    valid: id => sessions.isLive(id) && sessions.leases.current(id)?.holder === 'engine',
    renew: id => { sessions.leases.acquire(id, 'engine') },
    write: (id, input) => sessions.write(id, input, 'engine'),
  })
  const reconciled = sessions.reconcileOnStartup()
  const taskStore = new TaskStore(db)
  // 删掉的终端会话，任务行一起走（2026-08-23）
  if (sessions.删掉的终端.length) taskStore.removeBySessions(sessions.删掉的终端)

  const projects = new ProjectManager({
    projects: projectStore,
    sessions: sessionStore,
    runs: runStore,
    registry,
  })

  // **打开就能说话**：一个项目都没有时建一个默认工作区。
  // 已经有项目时什么都不做，也不创建那个目录
  if (opts.defaultWorkspace) {
    // 默认项目与临时会话根**不许同路径**（2026-08-28）：同路径 = 第一段临时会话撞 UNIQUE、第一句话就失败。装配时就拦，不等到有人开口
    const 临时根 = opts.scratchRoot ?? join(homedir(), "DAWN", "scratch")
    if (resolve(opts.defaultWorkspace) === resolve(临时根)) {
      throw new Error(`默认项目目录与临时会话目录不能是同一个：${opts.defaultWorkspace}（改 DAWN_DEFAULT_WORKSPACE 或 DAWN_SCRATCH_ROOT 其中一个）`)
    }
    projects.ensureDefault(opts.defaultWorkspace)
  }

  /**
   * Run 记账员。**不变式 3 的落地点**——每条执行路径在诞生时就记账。
   *
   * `projectOf` 走会话表：**取不到就不记，绝不猜**。Rho 的教训是
   * 猜 project 归属会让整个运行对比功能失去依据（run-recorder.ts 有原文）。
   */
  /**
   * 会话 → 它准入时那份环境快照的 id（②-B · R5，2026-08-13）。
   *
   * **后端往里写，记账员往外读**——单向。记账员比后端先造出来，
   * 反过来让它去问后端就得延迟绑定，而延迟绑定的接线出错时不出声。
   */
  const 会话环境 = new Map<string, string>()

  const runRecorder = new RunRecorder({
    runs: runStore,
    projectOf: (sessionId) => sessionStore.get(sessionId)?.projectId,
    // **取不到就不记**：缺这一格读作「不知道这次跑在什么环境里」
    environmentOf: (sessionId) => 会话环境.get(sessionId),
    /**
     * **外部 agent 干的活，文件事实从 git 算**（B1 路线 C，2026-08-16）。
     *
     * ## 只给外部 agent 用
     *
     * 内置对话的事实来自我们自己的工具包装器（`tool_files`），
     * **两套一起上会打架**：包装器算的是「这次工具调用改了什么」，
     * git 算的是「这一整轮改了什么」——后者会把前者覆盖成一个更粗的答案。
     *
     * 所以这里只认 `kind: acp` 与 `kind: cli`：它们用的是**自己的**读写工具，
     * 那些调用根本不经过我们，账本上此前只有「跑了一轮」。
     *
     * ## 拿不到就什么都不补
     *
     * 不是 git 仓库、没有工作区、git 出错——一律留 NULL。
     * **「不知道」与「确认没改」是两回事**（不变式 5）。
     */
    外部文件事实: {
      拍基线: (sessionId) => {
        if (!外部agent(sessionId)) return
        const ws = 会话工作区(sessionId)
        if (!ws) return
        void snapshot(ws)
          .then((b) => 回合基线.set(sessionId, b))
          .catch(() => 回合基线.delete(sessionId))
      },
      比一次: async (sessionId) => {
        const 基 = 回合基线.get(sessionId)
        const ws = 会话工作区(sessionId)
        if (!基 || !ws) return undefined
        const f = await diffSince(ws, 基)
        return {
          filesWritten: [...f.files],
          /**
           * **`filesRead` 不给**——git 只知道「改了什么」，读了什么它一无所知。
           * 给一个空数组等于宣称「确认一个文件都没读」，那是编造（不变式 5）。
           * 缺省时那一列原样不动，读作「不知道」。
           */
          // **共用目录时分不清谁改的**，如实标注（与内置那条同一口径）
          mayIncludeUserEdits: f.mayIncludeUserEdits,
        }
      },
    },
  })

  /** 每个外部会话上一轮开始时的工作区基线（B1 路线 C） */
  const 回合基线 = new Map<string, GitBaseline>()
  /** 这个会话是不是「用自己工具的外部 agent」——只有它们需要从 git 反推 */
  const 外部agent = (sessionId: string): boolean => {
    const rec = sessionStore.get(sessionId)
    const kind = rec ? registry.agents[rec.agentId]?.kind : undefined
    return kind === "acp" || kind === "cli"
  }
  const 会话工作区 = (sessionId: string): string | undefined => {
    const rec = sessionStore.get(sessionId)
    if (!rec) return undefined
    const p = rec.projectId ? projectStore.get(rec.projectId) : undefined
    return p?.workspace ?? rec.workspace
  }

  const events = new SessionTranscripts({
    terminalMaxChars: opts.terminalScrollbackChars ?? DEFAULT_TERMINAL_SCROLLBACK_CHARS,
  })
  events.onAnyUpdate((u) => {
    if (u.type === "state") opts.sessionDiagnostic?.(`会话 ${u.sessionId} 状态=${u.state}${u.exitCode === undefined ? "" : ` exitCode=${u.exitCode}`}`)
  })

  // 环境快照落库（S17）。**内容寻址**：同一个环境反复开会话只存一行
  const environments = new EnvironmentStore(db)

  /**
   * 远端连接（②-B · R3/R4）。**名单在库里，谁连着在管理器里。**
   *
   * ## `fakeSsh` 是准入规则 1 要求的那个 mock
   *
   * `dev:mock` 与 e2e **没有一台真服务器可连**。没有假的那份，
   * 「添加服务器 → 连接 → 它连上了」这条主路径在 mock 模式下根本走不通，
   * 于是它只能靠人拿真机试——而那意味着**它几乎不会被试**。
   *
   * 换掉的只有**「另一端是谁」**：`RemoteExecutor` 里真正要紧的那些
   * （环境捕获、单引号转义、退出码、断线不重连）走的仍是真代码。
   */
  const connectionStore = new ConnectionStore(db)
  const remoteConnections = new RemoteConnections({
    createClient: opts.fakeSsh
      ? 造一台假服务器
      : () => new SshClient() as unknown as SshClientLike,
    // **口令从钥匙串取，与模型 key 同一个库**，键上带 `ssh:` 前缀免得撞名
    secretFor: (id) => opts.credentials.get(`ssh:${id}`),
    ...(process.env["SSH_AUTH_SOCK"] ? { agentSock: process.env["SSH_AUTH_SOCK"] } : {}),
    // **主机公钥记事本(审查 debug A6，TOFU)**:首次自动信任、之后比对,变了就拒。落本机设置库(公钥不是秘密)
    knownHosts: {
      get: (hostKey) => settingsStore.get(`ssh.hostkey.${hostKey}`) || undefined,
      set: (hostKey, fp) => settingsStore.set(`ssh.hostkey.${hostKey}`, fp, new Date().toISOString()),
    },
    onState: (connectionId, state) => {
      /**
       * **连上的那一刻盖一个时间戳**（2026-08-19）。
       *
       * 作者：*「远端服务器也需要激活的时候 alive，非 alive 的话，
       * 就是显示时间。」* 那个「时间」就是这里盖的。
       *
       * 盖在**这里**，因为 `onState` 是所有状态变化的唯一必经之路——
       * 按钮连的、`造远端参数` 顺手连的、断线后重连的，全都从这儿过。
       * 盖在「按下连接按钮」那一处的话，**按了没连上也会被记成连上过**。
       */
      if (state.kind === "ready") {
        connectionStore.记下连上(connectionId, new Date().toISOString())
        /**
         * **连上就扫一次残留、再接回**（远程内核定案 3 · 接回定案 9）。上次留下的内核进程杀不掉
         * （连接没了），它会一直占着内存等下去——下一次连上是我们唯一还能收拾它的时机。
         * 而这一轮**等着接回的那几台不能被扫掉**：名单从运行时来，扫残留照名单跳过。
         *
         * fire-and-forget：扫不动不该拦住「连上了」。**真清掉东西才出声**——
         * 每次连接都打一行「清了 0 份」等于把这条日志训练成噪声。
         */
        const ex = remoteConnections.executorOf(connectionId)
        /**
         * **这一格无条件登记**（审查 2026-09-04 #10）。起内核前那句 `await 扫过.get(cid)?.等`
         * 是一道闸；只在 `ex` 拿得到时才登记的话，拿不到的那次会让闸**根本不存在**——
         * `get` 回 undefined，`await undefined` 立刻过，于是「连上就跑」又撞回扫的窗口里。
         * 拿不到执行器（理论上不该发生：`ready` 就意味着连上了）要**响亮**：
         * 记一条仍然成立的闸，同时把这件事喊出来。
         *
         * **接在上一条链后面**（审查 2026-09-04）：上一条可能还在飞（扫残留几百毫秒、接回的握手
         * 最长 20 秒），而「断→连→断→连」只要几秒。串起来之后，同一台服务器上永远只有一条链在跑。
         */
        const 上一条 = 扫过.get(connectionId)?.链 ?? Promise.resolve()
        /** 这条链还是这台服务器当前那条吗——又断了（`等` 被置空）或又连上一次（换了新链）都算不是 */
        const 还算数 = () => 扫过.get(connectionId)?.等 === 这一轮
        // **记下这一轮**：起内核前要等它。这条 promise **永不 reject**——它是一道闸，不是一件要人处理的事
        const 这一轮: Promise<void> = 上一条.then(async () => {
          // 轮到我们时已经过期了：名单、执行器都属于那一条连接，扫与接回都不该再拿它们去做
          if (!还算数() || !ex) return
          try {
            // 名单**这时候才取**：上一条链可能刚接回了几台，早取会把已经回来的那几台也护住
            const r = await 扫残留(ex.exec.bind(ex), 装机id(), 内核运行时.等着接回的文件(connectionId))
            if (r.清了) console.error(`[远端内核] ${connectionId} 上清掉了 ${r.清了} 份上次留下的内核`)
          } catch {
            // 扫不动不拦着接回，更不拦这道闸
          }
          /**
           * 扫的那几秒里又断了 → **不接**。接回要走 SSH 认领（`kill -0`），链路没了那一问只会失败，
           * 而 `接回远端` 把「问不到」当「没了」——一台还活着的内核会被判成 `lost` 并被停掉。
           * 下一次 `ready` 自然会再来一条链接它。
           */
          if (!还算数()) return
          // 扫完才接回（定案 9）：扫残留认不出「等着接回的」以外的任何东西，名单已经把它们护住；接回失败也不拦这道闸
          await 内核运行时
            .接回远端(connectionId)
            .catch((e) =>
              console.error(`[远端内核] ${connectionId} 接回时出错：${e instanceof Error ? e.message : String(e)}`),
            )
        })
        扫过.set(connectionId, { 等: 这一轮, 链: 这一轮 })
        if (!ex) console.error(`[远端内核] ${connectionId} 说连上了却取不到执行器，这一轮没能扫残留`)
      }
      /**
       * **意外掉线 = 分离，人按断开 = 收掉**（接回，定案 6/7/14）。这两件事从此分两条路：
       * 掉线时远端进程多半还活着（隧道那头没了，进程没有），记录留着等重连来接；
       * 而人已经说了「不要这台服务器」，那就不替他留。
       *
       * **收摊失败要出声**：这条链里关的是本地 socket 与五条隧道，静默失败的形状是
       * 「端口一直占着，而屏上一切正常」。
       */
      /**
       * **这一轮的闸跟着连接作废**（审查 2026-09-04 #10）：`扫过` 是「这一次连接
       * 扫过了没有」，不是「这台服务器这辈子扫过了没有」。留着它，重连之后
       * `await 扫过.get(cid)?.等` 等到的是上一条连接的旧 promise（早就 settle 了），
       * 于是新连接那一轮的扫残留 + 接回形同虚设。删掉这台的服务器（`removeConnection`）
       * 也从这里过——`manager.disconnect` 一定会推一次状态。
       *
       * **只作废闸，`链` 留着**（审查 2026-09-04）：那条链可能还在飞，下一次 `ready` 要接在它后面，
       * 才不会有两条链对着同一台服务器跑。链自己看见 `等` 空了就知道自己过期了，剩下的步骤不做。
       */
      const 作废这一轮的闸 = () => {
        const 现 = 扫过.get(connectionId)
        if (现) 现.等 = undefined
      }
      if (state.kind === "disconnected") {
        作废这一轮的闸()
        // 掉线 = 分离（定案 6）：本地收摊、记录留着等接回
        void 内核运行时
          .连接断了(connectionId)
          .catch((e) =>
            console.error(`[远端内核] ${connectionId} 掉线后收不干净：${e instanceof Error ? e.message : String(e)}`),
          )
      } else if (state.kind === "idle") {
        作废这一轮的闸()
        // 人主动断开（定案 7/14）：`beforeRemoteDisconnect` 已经停过远端；这里兜底把停不掉的标死、等着接回的放弃
        void 内核运行时
          .断开了(connectionId)
          .catch((e) =>
            console.error(`[远端内核] ${connectionId} 断开后收不干净：${e instanceof Error ? e.message : String(e)}`),
          )
      }
      远端状态变了?.({ connectionId, state })
    },
  })
  /** 状态推给界面的出口。**装配层接上之后才有值**——接不上就只是没人听 */
  let 远端状态变了: ((u: { connectionId: string; state: RemoteState }) => void) | undefined
  /**
   * 服务器名单里那行字变了（解释器路径）的出口，与 `远端状态变了` 同一个模式。
   * **两条分开**：一条说「连着没有」，一条说「库里那行变了」，界面对它们的反应不一样
   * （前者只换一台的状态，后者要重拉名单）。
   */
  let showSSH: ((terminalId: string, name: string) => void) | undefined
  let 远端名单变了: (() => void) | undefined
  /**
   * 更新状态推给界面的出口（2026-09-06）。与 `远端状态变了` 同一个模式：
   * **装配层接上之后才有值**——接不上就只是没人听。
   */
  let 更新推送: ((回执: { 状态: import("../protocol/entities.js").更新状态; 自动检查: boolean }) => void) | undefined

  /**
   * DAWN 工具网关（B1 路线 B，2026-08-17）。**每次运行一台。**
   *
   * 它必须在 `backend` 之后建——`dawn_list_skills` 走的是
   * **与「Agent Skills」那一屏同一条路**（`listAgentSkills`）。
   * 两处分家就会「屏上是这个、agent 拿到的是那个」。
   *
   * 声明在这里、用在下面 `acp` 那台运行时的 `mcp` 钩子里。
   */
  let 网关: import("../acp/gateway.js").网关句柄 | undefined

  /** 退出时要收的：定时调度器、微信轮询（backend 登记进来） */
  const 收摊们: Array<() => Promise<void> | void> = [() => remoteTerminals.closeLocalPresentations()]
  const 退出等待们: Array<() => boolean> = [() => remoteTerminals.hasLocalPresentationWork()]
  /**
   * 更新那一套（2026-09-06）。**假 feed 与真 GitHub 只差一个端点**：
   * `DAWN_UPDATE_FEED` 一给，`dev:mock` 与 e2e 走的就是同一份解析器（准入规则 1）。
   */
  const 更新服务 = (() => {
    if (!opts.更新) return undefined
    /** e2e / dev:mock：真的下、假装换（不能真去换开发者机器上那个 `.app`） */
    const 假装换包 = process.env.DAWN_FAKE_UPDATE_INSTALL === "1"
    // 假装模式下那个 `.app` 的父目录得真的存在——「能不能自装」是拿它的写权限判的
    if (假装换包) mkdirSync(opts.更新.下载目录, { recursive: true })
    const 存储 = new 更新状态存储(opts.更新.状态文件)
    const 管家 = new 更新管家({
      当前版本: opts.更新.当前版本,
      源: github发布源({ 端点: process.env.DAWN_UPDATE_FEED ?? GITHUB_LATEST }),
      事实: {
        platform: process.platform,
        arch: process.arch,
        // 这两个都是 electron-builder 自己设的：**「能不能自装」由环境说了算，不由猜测**
        ...(process.env.APPIMAGE ? { appImage: process.env.APPIMAGE } : {}),
        ...(process.env.PORTABLE_EXECUTABLE_FILE ? { portableExe: process.env.PORTABLE_EXECUTABLE_FILE } : {}),
        /**
         * **假装模式下也要有一个 `.app` 路径**（`DAWN_FAKE_UPDATE_INSTALL=1`）：
         * 没有它，「能不能自装」会答「开发模式下换不了包」，于是
         * 下载那条路在 e2e 里根本走不到——而那正是要验的东西。
         * 指向下载目录里一个不存在的名字：假安装器不碰它。
         */
        ...(opts.更新.应用路径
          ? { appPath: opts.更新.应用路径 }
          : 假装换包
            ? { appPath: join(opts.更新.下载目录, "DAWN Science.app") }
            : {}),
        可写: (路径) => {
          try {
            accessSync(路径, constants.W_OK)
            return true
          } catch {
            return false
          }
        },
      },
      读状态: () => 存储.读(),
      写状态: (下) => 存储.写(下),
      // 上次下好的那个包还在的话，直接进 ready——别让人再下一遍 200 MB
      包还在: (路径) => existsSync(路径),
    })
    /**
     * **能不能装，由环境说了算**：没打包（没有 `.app`）时 `安装器` 不给，
     * 下载与安装如实拒。`DAWN_FAKE_UPDATE_INSTALL=1` 走假的那份——
     * e2e 里不能真换掉开发者机器上的 `.app`。
     */
    const 下载目录 = opts.更新.下载目录
    const 安装器 =
      假装换包
        ? 假安装器({
            下载目录,
            标记文件: join(下载目录, "假装换包了.json"),
            记: (话) => console.log(`[更新] ${话}`),
          })
        : opts.更新.重启
          ? 本机安装器({
              下载目录,
              // **这一行漏过一次**：漏了它，真机上点「重启并更新」什么都不会发生
              ...(opts.更新.应用路径 ? { 应用路径: opts.更新.应用路径 } : {}),
              重启: opts.更新.重启,
            })
          : undefined
    return 建更新服务({
      管家,
      读盘: () => 存储.读(),
      ...(安装器 ? { 安装器 } : {}),
      ...(opts.更新.交接 ? { 交接: opts.更新.交接 } : {}),
      记: (话) => {
        opts.更新?.记?.(话)
        console.error(`[更新] ${话}`)
      },
      推: (回执) => 更新推送?.(回执),
    })
  })()

  const preparingRemoteTurns = new Map<string, number>()
  const remoteOwnerBusy = (owner: string) => Boolean(preparingRemoteTurns.get(owner)) || nativeRuntime.terminalBusy(owner)
  function remoteTerminalContext(owner: string) {
    if (remoteOwnerBusy(owner)) throw new Error("当前会话仍在执行，请等待完成后打开终端")
    const remote = nativeRuntime.remoteContextOf(owner)
    const record = sessionStore.get(owner)
    if (!remote || !record?.connectionId) throw new Error('当前服务器会话不可用')
    remote.executor.execInTerminal = (command, options) => remoteTerminals.executeForOwner(owner, command, options)
    return { ...remote, connectionId: record.connectionId }
  }

  async function attachRemoteAgent(id: string): Promise<void> {
    const terminal = sessionStore.get(id)
    const connectionId = terminal?.connectionId
    if (!connectionId || remoteTerminals.connectionId(id) !== connectionId || !remoteTerminals.isReady(id))
      throw new Error('远端终端已经结束或断开')
    const providers = await backend.getProviders({}) as ResponseOf<'getProviders'>
    const selected = providers.agents.find(a => a.kind === 'native')
    if (!selected) throw new Error('请先在 DAWN 中选择已配置的 API 模型')
    if (!remoteTerminals.isReady(id)) throw new Error('远端终端已经结束或断开')
    const task = await backend.createTask({
      agentId: selected.agentId, connectionId,
      ...(terminal.remoteProjectPath ? { remoteProjectPath: terminal.remoteProjectPath } : {}),
    }, remoteTerminals.currentDirectory(id)) as ResponseOf<'createTask'>
    try {
      const owner = task.sessionId
      if (!owner || !remoteTerminals.isReady(id)) throw new Error('远端终端已经结束或断开')
      const remote = remoteTerminalContext(owner)
      if (remote.connectionId !== connectionId) throw new Error('终端与当前对话不属于同一个服务器会话')
      remoteTerminals.bindOwner(id, owner, remote.cwd)
      terminalControl.bind(owner, id)
      远端名单变了?.()
    } catch (error) {
      await backend.deleteTask({taskId: task.taskId})
      throw error
    }
  }

  // Invalidate approval even when a service keeps its ID but changes its endpoint or account.
  let literatureGeneration = 0
  const backend = createWorkbenchBackend({
    readOnly: opts.readOnly,
    beforeSessionWrite: (id, as) => {
      if (as !== 'user' || !nativeRuntime.remoteContextOf(id)) return undefined
      if (preparingRemoteTurns.has(id)) throw new Error('当前会话正在准备输入，请稍后再发送')
      preparingRemoteTurns.set(id, (preparingRemoteTurns.get(id) ?? 0) + 1)
      return () => { const left = (preparingRemoteTurns.get(id) ?? 1) - 1; if (left) preparingRemoteTurns.set(id, left); else preparingRemoteTurns.delete(id) }
    },
    terminalQuotes: {
      read: (id, revision) => cliHost?.quotes(id, revision) ?? { revision: 0, pending: [] },
      update: async request => { if (!cliHost) throw new Error('本次运行没有装配 DAWN CLI'); return cliHost.updateQuotes(request) },
    },
    terminalImages: {
      read: (id, revision) => cliHost?.attachments(id, revision) ?? { revision: 0, pending: [] },
      update: async request => { if (!cliHost) throw new Error('本次运行没有装配 DAWN CLI'); return cliHost.updateAttachments(request) },
      image: (id, imageId) => { if (!cliHost) throw new Error('本次运行没有装配 DAWN CLI'); return cliHost.image(id, imageId) },
    },
    remoteTerminalContext,
    terminalInput: id => {
      const owner = remoteTerminals.ownerOf(id)
      const presenting = remoteTerminals.isPresenting(id)
      if (owner && !presenting && remoteOwnerBusy(owner)) throw new Error('当前会话仍在执行，请等待完成后操作 Shell')
      return { presenting }
    },
    terminalBound: (id, owner) => { if (remoteTerminals.has(id)) { if (remoteOwnerBusy(owner)) throw new Error("原会话已开始执行，请完成后重新打开终端"); remoteTerminals.bindOwner(id, owner); remoteTerminals.select(id) } },
    terminalAgentMode: {
      select: id => { if (remoteTerminals.has(id)) { const owner = remoteTerminals.ownerOf(id); if (owner && remoteOwnerBusy(owner)) throw new Error('当前会话仍在执行，请等待完成后再切换终端'); remoteTerminals.select(id) } },
      history: async id => {
        const owner = remoteTerminals.ownerOf(id)
        if (owner) return (await backend.listSessions({ projectId: sessionStore.get(owner)!.projectId!, pageSize: 200 }) as ResponseOf<'listSessions'>).filter(s => s.sessionId === owner)
        if (remoteTerminals.has(id)) return []
        return cliHost?.history(await terminalControl.currentDirectory(id)) ?? []
      },
      state: id => {
        terminalControl.state(id)
        const state = cliHost?.state(id) ?? { mode: 'normal' as const }
        const owner = remoteTerminals.ownerOf(id)
        const sessionId = owner ?? state.sessionId
        const session = sessionId ? sessionStore.get(sessionId) : undefined
        const selection = sessionId ? nativeRuntime.currentModel(sessionId) : undefined
        const connectionId = remoteTerminals.connectionId(id)
        const remote = connectionId ? {connectionId, label: connectionStore.get(connectionId)?.label} : undefined
        return { ...state, ...(sessionId ? { sessionId } : {}), ...(session ? { projectId: session.projectId } : {}), ...(selection ? { selection } : {}), ...(remote?.connectionId ? { remote: { connectionId: remote.connectionId, label: remote.label ?? remote.connectionId, cwd: remoteTerminals.currentDirectory(id) } } : {}) }
      },
      setMode: async (id, mode, resumeSessionId) => {
        if (!terminalControl.state(id).alive) throw new Error("终端已经结束，请新开终端")
        if (remoteTerminals.has(id) && mode === "dawn") {
          const owner = remoteTerminals.ownerOf(id)
          if (resumeSessionId && resumeSessionId !== owner) throw new Error("远端终端必须使用原服务器会话和模型")
          if (owner && remoteOwnerBusy(owner)) throw new Error("当前会话仍在执行，请等待完成后进入 DAWN 模式")
          if (!remoteTerminals.isReady(id)) throw new Error("请先回到空闲 Shell 提示符，并清除未提交输入")
          remoteTerminals.select(id)
        }
        if (!cliHost) throw new Error("本次运行没有装配 DAWN CLI")
        return cliHost.setMode(id, mode, resumeSessionId)
      },
    },
    terminals: terminalControl,
    terminalOwnerAllowed: id => nativeRuntime.canControlTerminal(id),
    terminalPrompt: (owner, terminal, text, mode, queueId) => {
      if (remoteTerminals.has(terminal)) {
        if (nativeRuntime.terminalBusy(owner)) throw new Error('当前对话仍在执行，请等待完成')
        if (!remoteTerminals.isReady(terminal)) throw new Error('远端 Shell 仍在运行或有未提交输入')
        remoteTerminals.select(terminal)
        sessions.leases.acquire(owner, 'user')
        sessions.write(owner, text, 'user', undefined, undefined, queueId)
        return
      }
      nativeRuntime.promptTerminal(owner, terminal, text, () => {
      sessions.leases.acquire(owner, 'user')
      const previous = terminalControl.state(terminal)
      terminalControl.grant(owner, terminal, mode)
      try { sessions.write(owner, text, 'user', undefined, undefined, queueId) }
      catch (error) { if (!previous.controlled) terminalControl.reclaim(terminal); throw error }
      })
    },
    transferDirectory: join(dirname(opts.dbPath), "transfers"),
    bots: new BotStore(db),
    configureBots: bridge => nativeRuntime.configureBots(bridge),
    sessionDiagnostic: opts.sessionDiagnostic,
    ...(更新服务 ? { 更新: 更新服务 } : {}),
    // 笔记本的 runInKernel / interruptKernel、普通对话的 listVariables 都走这一台（与 run_code 同一台）
    kernels: 对话的内核,
    注册收摊: (f) => 收摊们.push(f),
    注册退出等待: (check) => 退出等待们.push(check),
    挂上读主对话: (读) => {
      读主对话 = 读
    },
    onEnvironmentFrozen: (sessionId, snapshotId) => 会话环境.set(sessionId, snapshotId),
    artifactStore, artifactRetention,
    remote: { store: connectionStore, manager: remoteConnections },
    // 后端改了某台服务器的解释器路径 → 让界面重拉名单（与 `远端状态变了` 同一条出口的两个用途）
    remoteListChanged: () => 远端名单变了?.(),
    // 人按「断开」/「删除」：连接还活着，先停那台上的内核（e2e 2026-09-04 抓的缺口）
    beforeRemoteDisconnect: (id) => 内核运行时.服务器要断了(id),
    // 测试开关 `fakeSshControl` 只在假 SSH 那条路上存在（7.31）——真机上它不该是一个能调的操作
    ...(opts.fakeSsh ? { fakeSsh: true } : {}),
    // MCP 那一屏要能问「这台连上了没有、有哪些工具」——**问的是同一个池子**，
    // 另开一个的话，设置屏说「连着」而对话里用的是另一条连接
    mcp: { 池: mcp池 },
    // **与运行时同一份**：两处各写各的，屏上列的与实际跑的会分家
    skills: 技能位置,
    subagents: 子agent位置,
    // 记忆（2026-08-25）：**与运行时同一份**（同一个 记忆库 实例），屏上确认的就是会话里注入的
    memory: { store: 记忆库, queue: 记忆队列, pending: 待装技能库 },
    tasks: taskStore,
    schedules: new ScheduleStore(db),
    // 给 undefined = 会话没了，把它那一档忘掉（2026-08-23 审查抓的：这张表只增不删）
    设会话权限: (sessionId, 档) => (档 ? 按会话的档.set(sessionId, 档) : 按会话的档.delete(sessionId)),
    projects, projectStore, runs: runStore, sessions, credentials: opts.credentials, registry, events,
    settings: settingsStore,
    configPath: opts.configPath,
    pdfTranslationModel: id=>nativeRuntime.currentModel(id),
    /**
     * 临时会话的目录根。**默认 `~/DAWN/scratch`**——
     * ASCII、不带空格：agent 会自己写 shell 命令去操作这个目录，
     * 一个带空格或中文的路径只要它有一次忘了加引号就散架。
     * e2e 必须覆盖它（`DAWN_SCRATCH_ROOT`），否则会往开发机的家目录里写。
     */
    scratchRoot: opts.scratchRoot ?? join(homedir(), "DAWN", "scratch"),
    /**
     * 连接设置改了：**重新生成 `models.json`，并丢掉缓存的目录**。
     * 不做的话地址写进了配置却要重启才生效，而界面会说「已保存」——半真的话。
     */
    onProvidersChanged: (providers) => {
      literatureGeneration++
      const 新路径 = writeModelsJson(
        join(dirname(opts.dbPath), "models.generated.json"),
        providers,
        opts.modelsPath,
      )
      /**
       * **把新路径交给运行时，不只是重置目录**（2026-08-11 修）。
       *
       * 只重置的话，启动时没有任何 `providers:` 覆盖的那种情况就永远好不了：
       * 那时 `writeModelsJson` 返回 undefined，运行时拿到的是「不落盘」，
       * **后来生成的这份文件它永远不会去读**。作者加完 `kimi-k3`
       * 在模型选择器里找不到它，就是这个。
       */
      nativeRuntime.useModelsPath(新路径)
    },
    environments,
    runRecorder,
    // 界面里改完 key 要立刻生效——缓存不失效的话，刚填的 key 读不到
    invalidateCredentials: (providerId) => {
      literatureGeneration++
      return piCredentials.invalidate(providerId)
    },
    // 模型选择器要问「这个 provider 能用哪些模型」——那份目录只有运行时知道
    models: {
      available: (providerId) => nativeRuntime.availableModels(providerId),
      // **「我能配谁」的来源是 pi 的模型目录**，不是一份手打的清单
      known: () => nativeRuntime.knownProviders(),
      endpointDefaults: () => nativeRuntime.providerEndpointDefaults(),
      needsBaseUrl: () => nativeRuntime.providersNeedingBaseUrl(),
      anthropicProtocol: () => nativeRuntime.providersSpeakingAnthropic(),
      // 显示名同样**来自 pi 的表**，不是一份我们手打的对照表
      names: () => nativeRuntime.providerNames(),
    },
    ...(opts.cliHome ? { cliHome: opts.cliHome } : {}),
    ...(opts.dockDesktop ? { dockDesktop: opts.dockDesktop } : {}),
    ...(opts.openPath ? { openPath: opts.openPath } : {}),
    ...(opts.downloadsDir ? { downloadsDir: opts.downloadsDir } : {}),
    ...(opts.trashItem ? { trashItem: opts.trashItem } : {}),
    ...(opts.isForeground ? { isForeground: opts.isForeground } : {}),
    ...(opts.desktopNotify ? { desktopNotify: opts.desktopNotify } : {}),
    ...(opts.takePendingOpenSession ? { takePendingOpenSession: opts.takePendingOpenSession } : {}),
    // 提示词增强：用会话此刻的模型问一句
    askOnce: (目标, req) => nativeRuntime.问一句(目标, req),
    probeKey: (目标, req) => nativeRuntime.试一次key(目标, req),
    /** 归档 / 取消归档各落一条 Run（7.18），挂在那段会话自己的项目下 */
    记一次会话: (event, projectId, sessionId) => {
      if (!projectId) return
      const 此刻 = new Date().toISOString()
      runStore.insert({
        runId: `run-${randomUUID()}`,
        projectId,
        sessionId,
        origin: "user",
        requestType: `session_${event}`,
        status: "completed",
        startedAt: 此刻,
        finishedAt: 此刻,
        hasError: false,
      })
    },
    /** 技能的启停 / 导入 / 删除各落一条 Run（7.17）。挂在当前活着的本地会话的项目下；没有就不记 */
    记一次技能: (event, 路径, 详情) => {
      const 那段 = sessionStore.list().find((s) => s.state === "alive" && !s.connectionId)
      if (!那段?.projectId) return
      const 此刻 = new Date().toISOString()
      runStore.insert({
        runId: `run-${randomUUID()}`,
        projectId: 那段.projectId,
        sessionId: 那段.id,
        origin: "user",
        requestType: `skill_${event}:${路径}${详情 ? `:${详情}` : ""}`,
        status: "completed",
        startedAt: 此刻,
        finishedAt: 此刻,
        hasError: false,
      })
    },
    /** **删除也落一条 Run**（批 5 · 不变式 5）。删除不可逆，比上传更该留痕 */
    记一次删除: (connectionId, 路径, 进了废纸篓) => {
      const 那段 = connectionId
        ? sessionStore.list().find((s) => s.connectionId === connectionId && s.state === "alive")
        : sessionStore.list().find((s) => s.state === "alive" && !s.connectionId)
      if (!那段?.projectId) return
      const 此刻 = new Date().toISOString()
      runStore.insert({
        runId: `run-${randomUUID()}`,
        projectId: 那段.projectId,
        sessionId: 那段.id,
        origin: "user",
        // **进没进废纸篓写在类型里**：可恢复与不可恢复在账本上不能长得一样
        requestType: `file_delete${进了废纸篓 ? ":trash" : ":permanent"}:${路径}`,
        status: "completed",
        startedAt: 此刻,
        finishedAt: 此刻,
        hasError: false,
      })
    },
    /** 回退这一轮落一条 Run（2026-09-27）：`rewind:<做法>`，动过的文件记进 filesWritten。临时会话没有项目，与删除同一个口径不记 */
    记一次回退: (sessionId, 做法, 动过的, 出错) => {
      const 那段 = sessionStore.get(sessionId)
      if (!那段?.projectId) return
      const 此刻 = new Date().toISOString()
      runStore.insert({
        runId: `run-${randomUUID()}`,
        projectId: 那段.projectId,
        sessionId,
        origin: "user",
        requestType: `rewind:${做法}`,
        status: "completed",
        startedAt: 此刻,
        finishedAt: 此刻,
        // 做完了但不全顺（对话没撤掉 / 有文件没退成 / 给模型的话没留成）：如实记错，不粉饰成干净的一次
        hasError: 出错,
        filesWritten: [...动过的],
        mayIncludeUserEdits: false,
      })
    },
    /**
     * **上传落一条 Run**（批 4b · 不变式 5）。
     *
     * 它是对那台机器的一次写入，与 agent 改一个文件在性质上没有区别。
     * 不记的话账本上有个洞：**数据是什么时候、从哪儿进去的，只有你自己记得**。
     * 下载不记——它只读，不改变任何东西。
     *
     * 挂在那台服务器**当前那段活着的会话**上；找不到就不记，
     * **不硬挂**：把 A 的账算到 B 头上比不记更坏。
     */
    记一次上传: (connectionId, 目标, 字节, 出错) => {
      const 那段 = sessionStore.list().find((s) => s.connectionId === connectionId && s.state === "alive")
      if (!那段?.projectId) return
      const 此刻 = new Date().toISOString()
      runStore.insert({
        runId: `run-${randomUUID()}`,
        projectId: 那段.projectId,
        sessionId: 那段.id,
        origin: "user",
        // **路径写进类型后面那半**：账本上要查得到传的是什么
        requestType: `file_upload:${目标}`,
        status: 出错 ? "failed" : "completed",
        startedAt: 此刻,
        finishedAt: 此刻,
        hasError: Boolean(出错),
        ...(出错 ? { terminalReason: 出错 } : {}),
      })
    },
  })
  /**
   * 网页那一格里的下载（批 4）。**挂在那个项目当前活着的会话上**；
   * 找不到就不记，**不硬挂**——与上面两条同一条规矩：
   * 把 A 的账算到 B 头上比不记更坏。
   */
  const 记一次网页下载 = (入: {
    projectId?: string
    url: string
    落点: string
    字节: number
    出错?: string
  }): void => {
    if (!入.projectId) return
    const 那段 = sessionStore.list().find((s2) => s2.projectId === 入.projectId && s2.state === "alive")
    if (!那段) return
    const 此刻 = new Date().toISOString()
    runStore.insert({
      runId: `run-${randomUUID()}`,
      projectId: 入.projectId,
      sessionId: 那段.id,
      origin: "user",
      /**
       * **URL 与落点都写进类型里**：账本要答的是「这份数据从哪儿来、落到哪儿」，
       * 少一半都答不出。字节数跟在后面——**一个 0 字节的「成功」是要看得出来的**。
       */
      requestType: `web_download:${入.url} → ${入.落点} (${入.字节}B)`,
      status: 入.出错 ? "failed" : "completed",
      startedAt: 此刻,
      finishedAt: 此刻,
      hasError: Boolean(入.出错),
      ...(入.出错 ? { terminalReason: 入.出错 } : {}),
    })
  }

  /**
   * 开那台网关（B1 路线 B）。**每次运行一台**，会话身份由连接时报上来。
   *
   * 四件工具的实现都在 `acp/tools.ts`；这里只负责把它需要的能力接上——
   * 那个文件不认识数据库，也不认识 Electron。
   */
  // **没给入口就不起网关**：起了也没人连得上（那台服务器脚本不在）
  /**
   * **有没有内核 agent，是现查的**（B1·B′）。
   *
   * 查不到就**不把 `dawn_run_in_kernel` 摆出来**——摆一个「点了说没配」
   * 的工具，比不摆更坏：模型会围着它规划，然后在最后一步撞墙。
   */
  const 内核agent = (language: "python" | "R"): string | undefined =>
    Object.entries(registry.agents).find(
      ([, def]) => def.kind === "kernel" && def.language === language,
    )?.[0]

  const 跑内核 = 建跑内核({
    找内核: 内核agent,
    归属: (sessionId) => {
      const rec = sessionStore.get(sessionId)
      // **用这段 ACP 会话自己的工作目录**：agent 正在那里干活，内核也该在那里
      return rec?.projectId ? { projectId: rec.projectId, workspace: rec.workspace } : undefined
    },
    /**
     * **走 backend 那条创建路径，不直接 `sessions.create`。**
     *
     * 那条路上挂着一串东西：环境快照、事件接线、记账员、git 基线。
     * 自己 `create` 一下的话每一样都要重接一遍，而**漏掉哪一样都不出声**
     * ——正是 backend 里那段注释（「每多一份复制粘贴的接线代码……」）说的事。
     * 于是这段内核会话与用户自己手建的那种**完全一样**，界面里也看得见它。
     *
     * `createTerminalSession` 这个名字说的是入口，不是 PTY：
     * 它就是「在这个项目里用这个 agent 起一段会话」。
     */
    开一段: async (agentId, _workspace, projectId) => {
      const r = (await backend.createTerminalSession({ agentId, projectId })) as {
        sessionId: string
      }
      return r.sessionId
    },
    还活着: (id) => sessions.isLive(id),
    订: (id, 收) =>
      sessions.attach(id, (e) => {
        if (e.kind === "kernel_output") 收(e.entry as never)
      }),
    发: (id, code) => {
      /**
       * **账本上这一条是「执行了一段代码」，不是「聊了一句」。**
       *
       * 与 `writeToSession` 里那条同一个理由（2026-08-11）：
       * 一段 R 代码不该和一次模型对话长得一模一样。这条路绕开了
       * 那个入口，所以回合要在这里自己开——不开的话，环境快照与
       * 文件事实都没有地方可挂，而那正是这件工具存在的理由。
       */
      const def = registry.agents[sessionStore.get(id)?.agentId ?? ""]
      const lang = def?.kind === "kernel" ? def.language : undefined
      runRecorder.beginTurn(
        id,
        lang === "R" ? "execute_r" : lang === "python" ? "execute_python" : "kernel_execute",
      )
      sessions.leases.acquire(id, "engine")
      sessions.write(id, code, "engine")
    },
  })

  if (opts.dawnMcpEntry) 网关 = 开网关({
    工具们: () => 工具清单(Boolean(内核agent("python") ?? 内核agent("R"))),
    调用: 建调用({
      跑内核,
      项目of: (sessionId) => sessionStore.get(sessionId)?.projectId,
      技能目录: (sessionId) => {
        const rec = sessionStore.get(sessionId)
        if (!rec) throw new Error(`没有这段会话：${sessionId}`)
        // A remote cwd belongs to another filesystem; only host global/builtin roots apply.
        const workspace = rec.projectId && !rec.connectionId ? rec.workspace : undefined
        return loadSkillCatalog({
          roots: [
            ...(workspace ? [{ path: join(workspace, 技能位置.项目目录名), scope: "project" as const }] : []),
            { path: 技能位置.全局目录, scope: "global" as const },
            ...(技能位置.自带目录 ? [{ path: 技能位置.自带目录, scope: "builtin" as const }] : []),
          ],
          ...(workspace ? { workspace } : {}),
          builtinMode: 技能位置.自带档,
          tagsOverride: 技能位置.tagOverride,
          authorize: (tool, params) => {
            const decision = 权限门(tool, params, { workspace: rec.workspace, sessionId, ...(rec.connectionId ? { remote: true } : {}) })
            return decision.kind === "allow" ? undefined : decision.reason
          },
        })
      },
      记录技能读取: (sessionId, skillRead, toolCallId) => {
        events.ingest(sessionId, { kind: "tool_end", sessionId, toolCallId, toolName: "acp_skill_read", skillRead,
          text: "", isError: false, truncated: false, bytes: 0 })
      },
      查溯源: (resourceId) => runStore.getProvenance(resourceId),
      /**
       * **每一次调用都落一条 Run**，父账挂在那一轮 ACP 回合上。
       *
       * 这是路线 B 与「能力网关」的实质区别：我们不是在裁剪能力
       * （裁不动——它有自己的 bash），而是在**延伸账本**。
       *
       * 取不到当前回合时**不硬挂**（它在两轮之间调的）——
       * 那是把 A 的账算到 B 头上。
       */
      /** 子 agent 名册的第二级：按当前会话的项目读三层，停用的不列 */
      列子agent: async (sessionId) => {
        const rec = sessionStore.get(sessionId)
        const r = (await backend.listSubagents(rec?.projectId ? { projectId: rec.projectId } : {})) as { agents: { name: string; description: string; group?: string; disabled: boolean }[] }
        return r.agents.filter((a) => !a.disabled).map((a) => ({ name: a.name, description: a.description, ...(a.group ? { group: a.group } : {}) }))
      },
      /** 定时任务（第二档）：跑在当前会话所在处、用同一个 agent；「拦危险的」档建成暂停的 */
      定时: {
        建: async (sessionId, req) => {
          const rec = sessionStore.get(sessionId)
          if (!rec) throw new Error(`没有这段会话：${sessionId}`)
          const 档 = 按会话的档.get(sessionId) ?? 读全局档()
          const d = (await backend.createSchedule({
            name: req.name, prompt: req.prompt, schedule: req.schedule as never, agentId: rec.agentId,
            ...(rec.connectionId ? { connectionId: rec.connectionId } : { workspace: rec.workspace }),
            permission: 档,
          })) as { id: string; name: string; status: string; nextAt?: string; where: string }
          if (档 === "deny-risky") {
            const 停 = (await backend.updateSchedule({ id: d.id, status: "paused" })) as typeof d
            return 停
          }
          return d
        },
        列: async () => ((await backend.listSchedules({})) as { schedules: never[] }).schedules,
        删: async (id) => { await backend.deleteSchedule({ id }) },
      },
      记一笔: (sessionId, requestType, 详情) => {
        const rec = sessionStore.get(sessionId)
        if (!rec?.projectId) return
        const 父 = runRecorder.当前回合(sessionId)
        const 此刻 = new Date().toISOString()
        const runId = `run-${randomUUID()}`
        runStore.insert({
          runId,
          projectId: rec.projectId,
          sessionId,
          ...(父 ? { parentRunId: 父 } : {}),
          origin: "agent",
          requestType,
          status: 详情.出错 ? "failed" : "completed",
          startedAt: 此刻,
          finishedAt: 此刻,
          hasError: 详情.出错,
          ...(详情.说明 ? { terminalReason: 详情.说明 } : {}),
          // ACP has no host transcript history() port. Keep typed evidence in the existing durable ledger.
          ...(详情.skillRead ? {
            terminalReason: JSON.stringify({ skillRead: 详情.skillRead }),
            filesRead: [resolve(dirname(详情.skillRead.manifestPath), 详情.skillRead.resourcePath)],
            filesWritten: [],
          } : {}),
          ...(详情.toolCallId ? { toolCallId: 详情.toolCallId } : {}),
        })
      },
    }),
  })

  const server = new WorkbenchServer(backend, {
    ...(opts.readOnly === undefined ? {} : { readOnly: opts.readOnly }),
    ...(opts.onInternalError ? { onInternalError: opts.onInternalError } : {}),
  })

  const cliUsage = (sessionId: string) => {
    const context = nativeRuntime.contextUsage(sessionId)
    return { ...nativeRuntime.sessionUsage(sessionId), ...(context ? { context } : {}),
      ...sessionActivity(events.peek(sessionId)?.items ?? [], runStore.toolTimingsOf(sessionId)) }
  }
  if (opts.desktopCli) {
    const cliHistory = async (workspace: string) => {
      const canonical = desktopWorkspace(workspace, projectStore.list())
      const project = projectStore.list().find(p => p.workspace === canonical)
      if (!project) return []
      const summaries = await backend.listSessions({ projectId: project.projectId, pageSize: 200 }) as ResponseOf<'listSessions'>
      const tasks = await backend.listTasks({}) as ResponseOf<'listTasks'>
      const roots = new Set(tasks.map(t => t.sessionId))
      return summaries.filter(s => s.kind === 'native' && !s.remote && !s.archivedAt && roots.has(s.sessionId))
        .sort((a, b) => (b.lastActiveAt ?? b.createdAt).localeCompare(a.lastActiveAt ?? a.createdAt)).slice(0, 100)
    }
    cliHost = new DesktopCliHost({ ...opts.desktopCli,
      history: cliHistory,
      showSSH: (id, name) => {
        if (!showSSH || !terminalControl.has(id)) throw new Error('请在 DAWN 内置终端中选择服务器')
        showSSH(id, name)
      },
      launch: (id, resumeSessionId) => remoteTerminals.has(id) ? remoteTerminals.launchCli(id) : terminalControl.launchCli(id, resumeSessionId),
      open: async (terminalId, workspace, agentId, resumeSessionId) => {
        const sharedOwner = terminalId ? remoteTerminals.ownerOf(terminalId) : undefined
        if (terminalId && (remoteTerminals.has(terminalId) || sessionStore.get(terminalId)?.connectionId)
          && (!sharedOwner || !remoteTerminals.isPresenting(terminalId))) throw new Error('远端终端尚未绑定或已断开')
        const shared = Boolean(sharedOwner)
        workspace = sharedOwner ? remoteTerminals.currentDirectory(terminalId!) : desktopWorkspace(workspace, projectStore.list())
        let sessionId: string
        if (sharedOwner) {
          const record = sessionStore.get(sharedOwner)
          if (!record || record.archivedAt || !record.connectionId || !nativeRuntime.canControlTerminal(sharedOwner)) throw new Error('原服务器会话已结束')
          if (resumeSessionId && resumeSessionId !== sharedOwner || agentId && agentId !== record.agentId) throw new Error('远端终端必须使用原服务器会话和模型')
          if (remoteOwnerBusy(sharedOwner)) throw new Error('原会话仍在执行，请等待完成')
          remoteTerminals.select(terminalId!)
          sessionId = sharedOwner
        } else if (resumeSessionId) {
          const record = sessionStore.get(resumeSessionId)
          if (!record || record.archivedAt || record.connectionId || record.workspace !== workspace || registry.agents[record.agentId]?.kind !== 'native' || !taskStore.list().some(t => t.sessionId === resumeSessionId)) throw new Error('这段历史会话不可恢复，请选择当前目录中未归档的本地 API 会话')
          if (nativeRuntime.terminalBusy(resumeSessionId)) throw new Error('这段会话仍在执行，请等待完成后再恢复')
          await backend.subscribeSession({ sessionId: resumeSessionId })
          if (!nativeRuntime.canControlTerminal(resumeSessionId)) throw new Error('这段会话不支持终端恢复')
          if (nativeRuntime.terminalBusy(resumeSessionId)) throw new Error('这段会话仍在执行，请等待完成后再恢复')
          sessionId = resumeSessionId
        } else {
          const owner = terminalId ? terminalControl.state(terminalId).ownerSessionId : undefined
          const inherited = owner ? nativeRuntime.currentModel(owner) : undefined
          const providers = await backend.getProviders({}) as ResponseOf<'getProviders'>
          const selected = providers.agents.find(a => a.kind === 'native' && a.agentId === (agentId ?? (owner ? sessionStore.get(owner)?.agentId : undefined)))
            ?? (!agentId ? providers.agents.find(a => a.kind === 'native') : undefined)
          if (!selected || selected.kind !== 'native') throw new Error('请先在 DAWN 中选择已配置的 API 模型')
          const task = await backend.createTask({ agentId: selected.agentId, workspace }) as ResponseOf<'createTask'>
          if (!task.sessionId) throw new Error('无法创建 CLI 会话')
          sessionId = task.sessionId
          if (inherited && !agentId) await backend.setSessionModel({ sessionId, ...inherited })
        }
        try {
          await backend.acquireLease({ sessionId, holder: 'user' })
          const model = nativeRuntime.currentModel(sessionId)
          return { sessionId, ...(shared ? { shared: true, resumed: true, remote: true } : {}), projectId: sessionStore.get(sessionId)!.projectId, get selection() { return nativeRuntime.currentModel(sessionId) ?? model }, model: model ? `${model.provider}/${model.model}` : 'API', directory: workspace, canReadImages: () => nativeRuntime.canReadImages(sessionId),
            history: () => sessions.history(sessionId),
            usage: () => cliUsage(sessionId),
            suggest: () => suggestLatestPrompt(events.peek(sessionId)?.items ?? [], turnId => backend.suggestNextPrompt({ sessionId, turnId }) as Promise<{ text: string }>),
            pictures: () => nativeRuntime.historyPictures(sessionId),
            call: async (operation, input) => {
              if (shared && operation === 'writeToSession') {
                if (remoteOwnerBusy(sessionId)) throw new Error('原会话仍在执行，请等待完成')
                remoteTerminals.select(terminalId!)
              }
              const response = await nativeRuntime.withTerminalReply(sessionId, () => server.handle(operation, input))
              if (!response.ok) throw new Error(response.error.message)
              return response.data
            },
            attach: sink => sessions.attach(sessionId, sink),
            waitForIdle: () => nativeRuntime.waitForIdle(sessionId),
            close: async () => { if (!shared) { await backend.abortSession({ sessionId }); await backend.stopSession({ sessionId }) } },
          }
        } catch (error) { if (!shared) await backend.stopSession({ sessionId }); throw error }
      },
    })
    收摊们.push(() => cliHost!.dispose())
  }

  let closed = false
  // Follow the no-session API model order. Never attach tools or the active editor.

  return {
    canSyncZotero(write) {
      const access = literatureServices.literatureEnable()
      return !access.off && access.read && (!write || access.save)
    },
    async searchLiterature(source, query, doi, signal) {
      signal.throwIfAborted()
      const access = source === "OpenAlex" ? literatureServices.literatureEnable() : literatureServices.crossrefEnable()
      if (access.off || !access.read) throw Error(source + " 检索已禁用，请在插件设置中开启读取")
      const client = source === "OpenAlex" ? literatureServices.literatureClient() : literatureServices.crossrefClient()
      return doi ? client.getByDoi(query, signal) : client.search({ query, limit: 20 }, signal)
    },
    async literatureModels(sessionId, choice) {
      const providers = await backend.getProviders({}) as ResponseOf<'getProviders'>
      const live = sessionId ? nativeRuntime.currentModel(sessionId) : undefined
      const state = literatureModels(providers, sessionId, live, settingsStore.get('model.literature'), literatureGeneration, choice)
      if (choice !== undefined) {
        settingsStore.set('model.literature', state.selected ? JSON.stringify(state.selected) : '', new Date().toISOString())
      }
      return state
    },
    async askLiterature(prompt, target, signal, media) {
      const { askLiterature } = await import("./literature-ai.js")
      signal.throwIfAborted()
      return askLiterature(nativeRuntime, target, prompt, signal, media)
    },
    server,
    db,
    sessions,
    events,
    记一次网页下载,
    reconciled,
    /**
     * 装配好的内置运行时。**只为让「门接上了没有」可被验证**（2026-08-13）。
     *
     * 不导出它的话，那句 `gate: 权限门` 没有任何测试盯得住——
     * 直接 `new NativeRuntime({gate})` 的用例验的是运行时那一层，
     * 摘掉这里的接线它们照样绿（变异验证当场发现）。
     * 这个项目栽在「零件都对、装没装上没人知道」上不止一次。
     */
    nativeRuntime,
    sessionUsage: cliUsage,
    onRemoteState(cb) {
      远端状态变了 = cb
      return () => {
        远端状态变了 = undefined
      }
    },
    onTerminalSSH(cb) {
      showSSH = cb
      return () => { showSSH = undefined }
    },
    onRemoteListChanged(cb) {
      远端名单变了 = cb
      return () => {
        远端名单变了 = undefined
      }
    },
    onUpdatePush(cb) {
      更新推送 = cb
      return () => {
        更新推送 = undefined
      }
    },
    close() {
      // 幂等：Electron 的 will-quit 与显式关闭可能都会走到这里
      if (closed) return
      closed = true
      analysisReports.dispose()
      events.dispose()
      // **不等也要发出去**（2026-08-23 审查抓的）：没有内核会话时走的是同步 `close()`，此前连 `stopAll` / MCP 全关 / 定时器都没动——
      // 子 agent、团队成员、MCP 服务器全成孤儿。这里 fire-and-forget：能收多少收多少，不让退出卡住
      const 收摊done = 收摊们.map((f) => Promise.resolve().then(f).catch(() => undefined))
      // **db.close() 要等会话收摊完**（审查 debug G2）：`stopAll()` 是异步的,它停每段会话时会发 `exited`,
      // 而 exited 的 attach 回调要写库。此前 `db.close()` 紧跟在 fire-and-forget 的 stopAll 后同步执行,
      // stopAll 稍后发的 exited 撞上已关的库 → 「database not open」在一个没人接的异步回调里抛 → 主进程崩。
      // 把关库延到这些收尾都 settle 之后;远端连接/网关是同步的,照旧立刻断。
      const 会话done = sessions.stopAll({closeAdmission:true}).catch(() => undefined)
      void 会话done.finally(() => terminalControl.dispose())
      // 对话内核也要收（审查 debug H1）：run_code 用过的内核不在 SessionManager 里,
      // 同步 close 分支此前完全漏掉它——zeromq socket 不关会 SIGABRT
      const 内核done = 对话的内核.收全部().catch(() => undefined)
      /**
       * **这条路上不停远端内核**（远程内核，审查 2026-09-04 #9）。故意的：
       * `收全部()` 与 `closeAll()` 都是 fire-and-forget，而后者会**先**把执行器关掉——
       * 远端那条「TERM → 等 → 删文件」还没发出去，SSH 通道就没了。
       * 在这里 `await` 它，代价是「关掉应用」要等一趟往返网络。
       *
       * 服务器上那台内核**不会因此永远留着**：①正常退出走的是 `closeAsync`
       * （`needsGracefulShutdown()` 在有活内核时为真，主进程会等）；
       * ②真被强杀了，下次连上时的「扫残留」按装机 id 把它清掉。
       */
      const mcpdone = mcp池.全关().catch(() => undefined)
      // **退出时把连接断干净**：留着的 SSH socket 会让进程不肯退
      remoteConnections.closeAll()
      // 网关也要关(审查 debug H10):否则 server 不关、unix socket 文件留在 runtimeDir 里越积越多
      网关?.关掉()
      void Promise.allSettled([...收摊done, 会话done, 内核done, mcpdone]).then(() => {
        localToolExecution.dispose()
        try {
          db.close()
        } catch {
          /* 已经关了或从没开过——退出路径不为收尾报错 */
        }
      })
    },

    /**
     * 退出前的收摊（2026-08-11）。**先停会话，再关库。**
     *
     * 顺序不能反：内核会话背后是 zeromq 的 socket，
     * **带着未关闭的 socket 退出会让 native 析构抛 `Napi::Error` 并 SIGABRT**。
     * 那个崩溃的代价不在本次退出（反正要退），而在**下一次启动**——
     * macOS 的崩溃上报会把它拖慢好几秒。
     *
     * **有上限**：一个停不下来的内核不该让「关掉应用」变成「关不掉」。
     */
    /** 启动/停止、主任务/子任务、MCP、PTY、内核或传输活跃时有界等待；空闲退出不增加等待。 */
    needsGracefulShutdown() {
      return sessions.hasPendingStarts() || nativeRuntime.hasPendingWork() || mcp池.hasPendingWork() || terminalControl.hasLiveLocalTerminals() || sessions.hasLiveKernelSessions() || 对话的内核.有活内核() || 退出等待们.some(check => check())
    },

    async closeAsync(timeoutMs = 1500,observe?:(state:'drained'|'deadline'|'failed')=>void) {
      if (closed) return
      let timeout: ReturnType<typeof setTimeout> | undefined
      let state:'drained'|'deadline'|'failed'='deadline'
      try { state=await Promise.race([
        /**
         * **MCP 的那些进程也要收**（2026-08-15）。
         * 不收就是一堆孤儿进程——而它们多半连着数据库。
         * 与会话一起进同一个超时竞赛：**收摊不能因为一台服务器不肯退而卡住**。
         */
        Promise.allSettled([sessions.stopAll({reportErrors:true,closeAdmission:true}), 对话的内核.收全部({reportErrors:true}), mcp池.全关({reportErrors:true}), ...收摊们.map((f) => Promise.resolve().then(f))]).then(results => {
          for (const result of results) if (result.status === 'rejected') console.error('[退出] 资源收尾失败：', result.reason)
          return results.some(result=>result.status==='rejected')?'failed' as const:'drained' as const
        }),
        new Promise<'deadline'>((r) => { timeout = setTimeout(()=>r('deadline'), timeoutMs) }),
      ]) } finally { if (timeout !== undefined) clearTimeout(timeout) }
      try{observe?.(state)}catch{/* Diagnostics cannot change shutdown. */}
      this.close()
    },
  }
}
