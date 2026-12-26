/**
 * AgentRuntime 的接口契约（Task 1.4）。
 *
 * **责任边界**：`runtime/*` 只管「怎么跟一个 agent 进程说话」——起、写、读、停。
 * 它不知道会话生命周期、不知道租约、不知道持久化，那些是 `session/*` 的事。
 * 两者只通过本文件相接。
 *
 * 三种实现共用这一套：
 *   native —— 进程内跑 pi 的 agentLoop（Spike A 确认可行）
 *   pty    —— node-pty 起外部 CLI（Spike B 确认可行）
 *   fake   —— 测试替身，不起任何进程
 */
import type { Cost } from "../protocol/index.js"
import type { RoleModels } from "../protocol/planner.js"
import type { ConsoleEntry } from "../kernel/outputs.js"
import type { 计划结果, 回退结果 } from "../project/checkpoints.js"
import type { 子转录事件 } from "../subagent/protocol.js"
export type SessionId = string

export interface McpServerSpec {
  name: string
  command: string
  args: string[]
  env: Record<string, string>
}

/**
 * 远端执行器在这一层需要的那点能力。
 *
 * **刻意只收窄成接口**：`runtime/types.ts` 是契约文件，
 * 让它 import 一个具体实现（连带 ssh2 的类型）会把传输层拖进契约里。
 */
export interface RemoteLike {
  openShell?(size: { cols: number; rows: number }): Promise<import("../remote/ssh.js").RemoteShell>
  /** Selected persistent terminal; undefined means this session has never attached one. */
  execInTerminal?(command: string, options: { cwd?: string; signal?: AbortSignal; timeoutSec?: number }): Promise<{ code: number | undefined; signal?: string; stdout: string; stderr: string; cwd?: string }> | undefined

  exec(
    command: string,
    options?: { cwd?: string; signal?: AbortSignal; timeoutSec?: number },
  ): Promise<{ code: number | undefined; signal?: string | undefined; stdout: string; stderr: string }>
  readFile(path: string): Promise<Buffer>
  writeFile(path: string, data: string | Buffer): Promise<void>
  /** 到远端某端口的通道（远程内核）。**可选**：测试替身与旧句柄可以不给，运行时会如实说「这个执行器不支持隧道」 */
  forwardOut?(远端端口: number): Promise<import("node:stream").Duplex>
}

/** 会话此刻在远端的哪个目录。**可变**——模型 `cd` 之后它跟着变 */
export interface RemoteCwd {
  get(): string
  set(v: string): void
  /** Only the explicit project picker changes this anchor. */
  getProject?(): string | undefined
  setProject?(path: string): void
  /** 可选的界：**默认没有**，见 `remote/tools.ts` 的 `解析远端路径` */
  界?: string | undefined
}

/**
 * 上一轮还在跑时，这一条怎么进去（2026-08-15；2026-09-25 只剩一种）。
 *
 * 词是 pi 的（`AgentSession.prompt` 的 `streamingBehavior`）：我们不自己造队列——那是「学会了，自己写一个」。
 * `steer`（插队）2026-09-25 删了：作者用下来「插队感觉和排队似的」。想马上改做走 `redirect()`，不走 `write`。
 */
export type 送法 = "followUp"

/**
 * 调整方向的那一句（2026-09-25）。`data` 给了 = Cmd/Ctrl+回车来的、不在待发单上；不给 = 待发单上那条，按 `queueId` 找。
 */
export interface 调整的那句 {
  queueId: string
  data?: string | undefined
  /** 仅来自主会话显式的 startGoal。data 可能另带工作区引用或笔记本上下文。 */
  objective?: string
  images?: readonly ImageAttachment[] | undefined
}

/**
 * 回退的那一句（2026-09-27）。**从后往前数**：转录与 pi 的分支（`getBranch()`，从根到叶，压缩线之前的也在——
 * 见 `history()`）都以最新那句收尾；从后往前数，前头不管多了一段还是少了一段（转录丢过一截、界面只还原了一部分）都不错位。
 * `文` 是转录里那句的原文，运行时拿它核对 pi 那句——对不上就抛，不猜。
 */
export interface 回退的那句 {
  倒数第几句: number
  文: string
}
/** `both` 文件与对话一起 / `files` 只退文件 / `conversation` 只撤对话（文件退不了时的唯一出路） */
export type 回退做法 = "both" | "files" | "conversation"
/** `noteError`：文件与对话都退了，只是给模型的那句话没留成（它下一轮可能不知道发生过回退）——回退本身不算失败 */
export type 回退回执 = 回退结果 & { editorText?: string; conversationError?: string; noteError?: string }

export interface SessionSpec {
  /** 固定 Bot 配置快照；与其私聊、团队成员的生命周期分开。 */
  bot?: { instructions: string; member: boolean; ownerSessionId?: string; teamId?: string; memberName?: string }
  sessionId: SessionId
  workspace: string
  /** per-session 隔离配置目录，绝不使用用户全局配置 */
  sessionDir: string
  /** native 会话从另一段 pi transcript 分叉，保留完整对话与模型切换历史 */
  forkFrom?: string | import("./pi-fork.js").ReplyFork
  /**
   * 仅 native runtime 使用：pi 的 provider id 与 model id。
   *
   * **2026-08-08 返工 R2**：原来是 `{ baseUrl, apiKey, model }`——那要求上层
   * 自己知道服务地址并持有凭证，是自建 provider 抽象的残留。
   * 现在只说「哪个 provider 的哪个模型」，连接与凭证解析都交给 pi。
   */
  native?: { provider: string; model: string }
  /** 手动目标可能在提交很久后才启动，交付时再次检查会话写权。 */
  assertGoalWrite?: () => void
  /**
   * **这个会话的活干在哪台机器上**（②-B · R2）。
   *
   * 作者：*「使用 agent 在远程服务器里面帮我编程，处理数据，写代码，分析数据。」*
   *
   * 给了它，agent 的四个工具（读/写/改/跑命令）就打到远端；
   * **`workspace` 那时指的是那台机器上的路径**，不是本地的。
   *
   * **缺省 = 本地**，与此前完全一致。
   */
  /**
   * **接着上一次聊**（会话续接，2026-08-11）。
   *
   * 作者：*「之前聊过的，也无法连续上。」*
   *
   * 给了它，pi 会从这个会话自己的记录目录里把上一段对话读回来
   * （`pi-resume.ts` 的 `续接或新建`），于是模型带着原来的上下文继续。
   * **缺省 = 全新一段**，与此前完全一致。
   */
  resume?: boolean
  remote?: {
    executor: RemoteLike
    /** 是哪台服务器、叫什么（远程内核要在转录里说「在 genek 上起内核」，快照要记 `where`）。老调用方可以不给 */
    connectionId?: string
    label?: string
    /**
     * 会话此刻在哪个目录（②-B · R4′）。
     *
     * 作者：*「连上就默认用家目录，先聊起来，需要换地方再换。」*
     * 起点是远端的家目录，模型 `cd` 之后它会跟着变——
     * **`cd` 不会自己粘住**（每条命令一个干净 shell），所以由我们记着。
     *
     * **与 `executor` 合成一个对象**，不做两个可选字段：
     * 「有执行器但没有目录」是一个说不通的状态，而两个可选字段允许它存在。
     */
    cwd: RemoteCwd
  }
  /**
   * 仅 cli runtime 使用（①-C）。
   *
   * `threadId` 是 **codex 的会话续接凭据**：它一轮一个进程，
   * 多轮全靠 `exec resume <thread_id>`。**丢了等于会话断了**，
   * 所以它是会话记录（落库），不是内存状态。claude 用不上它（长驻进程）。
   */
  cli?: { threadId?: string }
  /**
   * 仅 kernel runtime 使用（②-A · K4）。
   *
   * `kernelName` 是 **kernelspec 的名字**（`discoverKernelSpecs` 给出的那个），
   * 不是解释器路径——路径由 spec 决定，**我们的发现是唯一事实来源**
   * （K2 收尾时修掉的那个「两个事实来源」问题）。
   */
  kernel?:
    | { kernelName: string }
    /**
     * **直接给解释器路径**（2026-08-10 起的主路径）。
     * 作者定的机制：*「只有配置了，我们才能调用」*——
     * 路径来自「设置 → 内核」，不来自扫描。
     */
    | { language: "python" | "R"; interpreterPath: string }
  /** 注入给该会话的 MCP server（阶段③ 才会非空） */
  mcpServers?: McpServerSpec[]
}

export interface SessionHandle {
  sessionId: SessionId
  pid: number
}

/**
 * 这一段会话**可以调的那些开关**（A3，2026-08-16，只有 acp 有）。
 *
 * ACP 里**没有「换模型」这个操作**——它有的是一套更一般的东西：
 * 一串 `configOptions`，每一条是「选一个」或「开/关」，
 * 而「模型」只是 `category` 的一个取值（还有 `mode`、`thought_level`…）。
 *
 * 规范里专门写着：**category 是给 UX 用的，客户端必须优雅处理未知或缺失的**。
 * 所以我们照单全收、照单渲染，**不挑出「模型」那一条特殊对待**——
 * 挑的话，agent 加了新的开关我们就看不见了，而那正是 ACP 比 `cli` 多出来的东西。
 */
export interface 会话开关 {
  id: string
  name: string
  description?: string
  /** `model` / `mode` / `thought_level` / 未知。**只影响排版，不影响正确性** */
  category?: string
  kind: "select" | "boolean"
  /** select：当前选中的 value id；boolean：`"1"` 或 `""` */
  current: string
  /** select 的可选项。boolean 时为空 */
  options: readonly { value: string; name: string; description?: string }[]
}

export type AgentEvent =
  | { kind: "research_summary"; sessionId: SessionId; item: import("../protocol/events.js").ResearchSummaryItem }
  | {kind:"run_overview_changed";sessionId:SessionId;observerId:string;revision:number}
  | {kind:"session_progress";sessionId:SessionId;progress:import("../protocol/session-progress.js").SessionProgress}
  | {kind:"analysis_route";sessionId:SessionId;route:import("../protocol/analysis-route.js").AnalysisRoute}
  | { kind: "started"; sessionId: SessionId; pid: number }
  | { kind: "output"; sessionId: SessionId; data: string }
  /**
   * 模型在**想**（2026-08-12）。
   *
   * 作者看 Hermes：*「回复的时候还会有思考……Thought briefly，
   * 然后可以点击展开。」*
   *
   * **它与 `output` 是两种东西**，不能混：`output` 是它对你说的话，
   * 这个是它对自己说的话。混进去等于把草稿当成答案念出来。
   */
  | { kind: "thinking"; sessionId: SessionId; delta: string }
  /**
   * agent 说完了一轮。**只有 native 会发**——PTY 是字节流，没有轮次概念。
   *
   * 2026-08-08 新增。此前 native 在 `turn_end` 时发一条 `data: "\n"` 的 output
   * 来表示轮次结束，但**那和正文里的换行完全无法区分**——上层要据此切分
   * 对话气泡时只能猜。轮次边界是语义，不能编码进正文。
   */
  | { kind: "turn_end"; sessionId: SessionId; branchEntryId?: string }
  /**
   * 这一段模型输出花了多少 token（2026-08-10）。
   *
   * **单独一条事件，不搭在 `turn_end` 上。** 起初是搭着发的，结果
   * `.turn-usage` 一次都没出现——**pi 先发 `turn_end`，带 usage 的
   * `message` 后到**，于是取到的永远是空。
   *
   * 单独发之后两种顺序都对：先到就落在还开着的那一段上，
   * 后到就落在刚收尾的那一段上。
   */
  | {
      kind: "turn_usage"
      sessionId: SessionId
      usage: { input?: number; output?: number; cacheRead?: number }
      /**
       * **这一份用量是谁花的**（2026-08-16，形如 `deepseek/deepseek-v4-flash`）。
       *
       * 取的是 pi 回执里那个**实际答话的**模型，不是我们设的那个——
       * 中途换过模型的会话，两者会不一样，而账要算在真答的那个头上。
       * 缺省 = 不知道（老运行时、或回执里没有），**与「某个模型」不是一回事**。
       */
      model?: string
    }
  /**
   * 系统提示。**既不是对话也不是工具**——混进 turn 会污染对话记录。
   *
   * 协议里 `NoticeItem` 一直存在，但在此之前**没有任何东西能产出它**。
   * 卡死守卫是第一个真实的用例：中断必须带原因出声（规格 7.5）。
   */
  | {
      kind: "notice"
      sessionId: SessionId
      text: string
      /** 与人话原因分开的原始错误详情；只在需要保留诊断原文时提供（A2，2026-10-01） */
      rawError?: string
      /**
       * **这一轮失败了**（桌面通知，2026-09-27）。只有「这一轮没做成」那几句带它——换模型、MCP、视觉转述也是 notice，
       * 但不是失败；照微信那样把每条 notice 都当出错，换一次模型就弹一条「出错了」（spec §3.1）。
       * 只是 runtime → 中枢的内部标记，**协议里的 notice 条目不变**；中枢收到后记在这段上，`idle` 时交给 `on回合收尾`。
       */
      failed?: true
    }
  /**
   * **agent 在问「能不能」**（A2，2026-08-16，只有 acp 会发）。
   *
   * 这是 ACP 相对 `cli` 最实的那个差别：`cli` 那条我们没有话语权，
   * 只能事后从输出里读它干了什么；ACP 这边它**会停下来问**。
   *
   * ## 选项由它给，我们原样摆出来
   *
   * `options` 是 agent 报的（`allow_once` / `reject_always` 之类），
   * **不是我们编的一套**。自己编一套的后果是：屏幕上写着「允许一次」，
   * 而它那边根本没有这个概念，于是我们回过去的 id 它不认。
   *
   * ## 必须有人回答
   *
   * 它在等一个回复。不回的表现是**它一直卡着**——
   * 而那看起来像「它死了」。超时、取消、关会话都要走 `answerPermission`。
   */
  /**
   * 这一段会话可以调的开关变了（A3，只有 acp 会发）。
   *
   * **整份换掉，不发增量**：ACP 那边 `set_config_option` 的回复本来就是
   * 整份新的，而一串开关的增量合并没有任何好处——
   * 只会多一种「合错了」的失效方式。
   */
  | { kind: "config_options"; sessionId: SessionId; options: readonly 会话开关[] }
  | {
      kind: "permission_request"
      sessionId: SessionId
      /** 这一问的 id。回答时要原样带回来 */
      requestId: string
      /** 它想干什么（工具名 + 一句话），给人看的 */
      title: string
      options: readonly { optionId: string; name: string; kind: string }[]
    }
  /** 一次询问答完了 / 超时了 / 取消了（2026-08-23，原生会话的「问一句」）：卡要消失 */
  | { kind: "question"; sessionId: SessionId; question: import("../protocol/questions.js").QuestionRecord }
  | { kind: "permission_settled"; sessionId: SessionId; requestId: string }
  /**
   * 一次工具调用的**文件事实**（不变式 5：从 git 事实算，不听 agent 声明）。
   *
   * 在 `tool_end` **之前**到达——它由工具包装器在真正执行完之后立刻算出，
   * 而 pi 的 end 事件还要再走一圈。账本据此更新那条仍然开着的 tool_call Run。
   *
   * **只在拿得到事实时发**。非 git 仓库、只读工具一律不发，
   * 那条 Run 上于是没有这个字段——「不知道」与「没改」是两回事。
   */
  | {
      kind: "tool_files"
      sessionId: SessionId
      toolCallId: string
      filesWritten: string[]
      filesRead: string[]
      mayIncludeUserEdits: boolean
      /** 这一次新建的（产物条）。整条事件缺席 = 不知道；空数组 = 确认没新建 */
      filesCreated: string[]
    }
  /**
   * 一个子 agent 开始 / 结束（①-B″ · S1）。
   *
   * **不变式 3「没有不可见的行动」。** 子 agent 在另一个进程里干活，
   * 它干的活同样是账本上的条目——账本据 `toolCallId` 把它挂到
   * **发起它的那次工具调用**下面，于是链是完整的：
   * `agent_turn` → `tool_call:subagent` → `subagent:<名字>`。
   *
   * `index` 是这一批里的第几个。**它与 `toolCallId` 合起来才唯一**——
   * 同一轮里可能有两次 subagent 调用，各自的 index 都从 0 开始。
   */
  | {
      kind: "subagent_start"
      sessionId: SessionId
      toolCallId: string
      index: number
      agent: string
      task: string
    }
  | {
      kind: "subagent_end"
      sessionId: SessionId
      toolCallId: string
      index: number
      ok: boolean
      /** 失败原因。**`ok` 为 false 时必须有**——不带原因的失败等于没报 */
      error?: string
    }
  /**
   * 一个子 agent 的一条过程，或它这一轮跑完了（2026-09-27，spec §4.2）。**与 `subagent_start/end` 分开**：
   * 那两条管 chip 与账本（主 agent 的行动）；这一条管坞里那段子转录——你在坞里接着问时也走它，而那不是主 agent 的行动。
   */
  | {
      kind: "subagent_event"
      sessionId: SessionId
      toolCallId: string
      index: number
      event: 子转录事件
    }
  /** 这段会话的团队变了（team-board，2026-08-22）。整份快照；真相在磁盘，这只是搬一份给界面 */
  | { kind: "team_changed"; sessionId: SessionId; team: import("../protocol/events.js").TeamSnapshot }
  /**
   * 一版方案交上来了 / 状态变了（先出方案，2026-09-27）。**整条给**，中枢按 `plan:<planId>` 覆盖——
   * 与 `team_changed` 同一纪律：给的就是当前完整的一份，合并只会多一种「合错了」。
   */
  | { kind: "plan"; sessionId: SessionId; plan: import("../protocol/plan.js").方案 }
  /**
   * **待发单变了**（2026-09-23，学自 Codex）：整份换掉，按 pi 真正送进模型的先后排。
   * 只带 id 与送法——原文与预览在后端的存根里（运行时只认得送给模型的那份）。
   */
  | { kind: "queue"; sessionId: SessionId; items: readonly { id: string; behavior: 送法 }[] }
  /**
   * **这一条真送到模型了**。`newTurn` 为真 = 它开了新的一轮（写的时候以为在忙、到这儿已经跑完了，
   * 或者撤回/改插队重送时刚好空闲）；为假 = 在进行中的这一轮里被 pi 取走。
   */
  | { kind: "queue_delivered"; sessionId: SessionId; id: string; newTurn: boolean }
  /** 这一条没能送出去（重送时 pi 抛错、或这一轮被中止时它还排着）。**不许悄悄丢**——后端据此出声 */
  | { kind: "queue_failed"; sessionId: SessionId; id: string; message: string }
  /**
   * **pi 开始压缩上下文了**（2026-09-27）。手动、过了自动线、超了上限三种都走这一对。
   * 此前 `translate` 走 `default` 把它吞了——pi 一直在静默地压，转录里一个字都没有。
   */
  | { kind: "compaction_start"; sessionId: SessionId; reason: 压缩原因 }
  /**
   * **一次压缩结束了**：压完、没压成、被停下都有这一条。**没有 start 的 end 也会有**
   * （pi 超上限、压完重试过一次仍放不下时只发 end）——后端据此把转录里那条压缩标记收尾，没有就新起一条。
   */
  | {
      kind: "compaction_end"
      sessionId: SessionId
      reason: 压缩原因
      status: "done" | "failed" | "cancelled"
      tokensBefore?: number
      /** 压缩后**对话部分**的估值（pi 的 `estimatedTokensAfter`，不含系统提示词与工具说明） */
      tokensAfter?: number
      summary?: string
      /** 没压成的原因，已翻成人话；认不出的原样 */
      error?: string
      /** 超上限那种：压完 pi 会重试刚才那一轮 */
      retried?: true
      /** 写摘要那一次模型调用花的 token */
      usage?: { input?: number; output?: number; cacheRead?: number }
    }
  /**
   * **一整轮真正结束**（用户发话 → 若干次模型响应与工具执行 → 收工）。
   *
   * 与 `turn_end` 不是一回事，这是 2026-08-09 真机实测才看清的：
   * **pi 在每次模型响应后都发一次 `turn_end`**——877 次工具调用对应 877 次
   * `turn_end`。它的语义是「这一段模型输出说完了」，不是「这一轮干完了」。
   *
   * 真正的边界是 `prompt()` 的 promise resolve。搞混这两者会让
   * 「一轮里的第二次工具调用」变成没有父账的孤儿。
   */
  | { kind: "idle"; sessionId: SessionId }
  | { kind: "turn_files_ready"; sessionId: SessionId }
  /**
   * 这一轮的成本（①-C 后续，2026-08-09）。
   *
   * ## 为什么它承载的是协议里的 `Cost`，而不是几个裸数字
   *
   * **三个运行时知道的东西不一样多**：
   *
   * | | token | 金额 |
   * |---|---|---|
   * | claude | 有 | **有**（`result.total_cost_usd`，真数） |
   * | codex | 有 | 没有 |
   * | native | 有（已在上下文栏显示） | 没有 |
   *
   * 让事件带一个 `{input, output, usd?}` 之类的裸结构，就会把
   * 「没给 usd」与「usd 是 0」交给下游去猜。`Cost` 是可辨识联合，
   * **在类型层面强制区分「可见」与「不可见 + 原因」**，
   * 于是「不知道多少钱」这件事必须被明确说出来，而不是留空。
   *
   * **拿不到金额时不替它算一个。** 按价目表乘 token 得到的是估算，
   * 而账本上的估算会被当成事实——那正是不变式 5 禁止的编造。
   * 我们说「该 agent 不报金额」，并指向上下文栏里那个真 token 数。
   *
   * 发在 `idle` 之前：账本要把它记到**这一轮**那条 run 上。
   */
  | { kind: "cost"; sessionId: SessionId; cost: Cost }
  /**
   * 内核的一条结构化输出（②-A · K4 · S11）。
   *
   * ## 为什么不是 `output`
   *
   * `output` 是一段**字符串**。把内核输出压成字符串，就等于回到
   * Rho **明令禁止**的那条路——*"禁止用 xterm.js 做 R Console"*，
   * 理由不是审美：**ANSI 字节流里的输出不可查询、不可溯源、不可审计**。
   *
   * 本项目已经有一条对称的边界：**xterm 只用于真 shell（托管外部 CLI），
   * REPL 一律走结构化 Console**。这个事件就是那条边界在类型上的落点——
   * 一张图、一段报错、一行 stdout 在这里是**三种不同的东西**，
   * 而不是三段恰好长得不一样的文本。
   *
   * `entry` 里已经带着溯源三件套（出适配器那一刻绑上的），
   * **这里不再补，也不许改**。
   */
  | {
      kind: "kernel_output"
      sessionId: SessionId
      entry: ConsoleEntry
      /**
       * 哪门语言的内核吐的（②，2026-08-14）。
       *
       * **只有「普通对话挂内核」那条路会填**：一段对话可以同时挂 Python 与 R，
       * 不标的话两台的输出混在同一条转录里就没有判据。
       * `kind: kernel` 那条既有的路一段会话只有一台，不填即原样。
       */
      language?: "python" | "R"
    }
  /**
   * 会话换了模型（①-B″ · U2）。
   *
   * **pi 自己把它记成会话记录里的一等条目**（`{"type":"model_change",...}`，
   * Spike E 实测），我们这里同样让它成为事件而不是让界面自己记一份——
   * 换模型可能来自界面、命令面板、将来的 CLI，**只有事件能让三处保持一致**。
   */
  | { kind: "model"; sessionId: SessionId; provider: string; model: string }
  /**
   * agent 正在用一个工具。**只有 native 会发**——PTY 里工具调用发生在
   * 我们看不见的进程内部（规格 7.33 的可见性分级：PTY 的 `provenanceComplete` 为 false）。
   *
   * 2026-08-08 新增。①-B 的界面「看不见 agent 在干什么」，根因之一就是
   * runtime 层只转发了文本增量，工具调用整个被丢掉了。
   */
  | { kind: "tool_start"; sessionId: SessionId; toolCallId: string; toolName: string; input: unknown }
  | {
      kind: "tool_end"
      sessionId: SessionId
      toolCallId: string
      toolName: string
      isError: boolean
      /** 结果正文（可能已截断）。截断时形如「头 + 说明 + 尾」 */
      text: string
      /** 被截断了。**必须出声**（规格 7.5） */
      truncated: boolean
      /** **原始**字节数，不是截断后的 */
      bytes: number
      /** 全文落盘位置。写盘失败时缺省 */
      fullOutputPath?: string
      /** 截断前提取的案例摘要；不含代码、笔记或图片数据。 */
      caseResults?: import("../protocol/cases.js").案例[]
      /** Host-observed instruction read; never an execution or verification claim. */
      skillRead?: import("../protocol/skill-reads.js").SkillReadReceipt
      /** 停止 / 调整方向时被停下的（2026-09-25）：运行时在 `abort()` 期间收到的结束都带它。只在 true 时出现 */
      interrupted?: true
    }
  | { kind: "exited"; sessionId: SessionId; exitCode: number; reason?: string }
  /**
   * 远端内核与它的服务器**掉线**了（接回，2026-09-04 定案 6）——不是死：进程多半还在服务器上。
   * 运行时把它挪出 `sessions`、留下连接信息等接回。挂载层据此进 `detached`。
   */
  | { kind: "detached"; sessionId: SessionId; reason: string }
  /** 重连后认领回来了（定案 10）：同一个会话 id、同一个进程、变量都在。`掉线时在飞` = 掉线那一刻有段代码在跑 */
  | { kind: "reattached"; sessionId: SessionId; 掉线时在飞: boolean }

/** 压缩是谁起的头（pi 的 `compaction_start.reason`）：手动 / 过了自动线 / 超了上限（2026-09-27） */
export type 压缩原因 = "manual" | "threshold" | "overflow"

export type EventSink = (event: AgentEvent) => void

/**
 * 上下文用量（①-B″ · U3）。**每个字段各自为真，缺的就缺着。**
 *
 * `bytes` 是**字节，不是 token**——`pi-ai` 没有 tokenizer，
 * 拿字节占比去凑一个 token 分解就是编造。
 */
export interface ContextUsage {
  provider?: string
  model?: string
  /** 模型自带的上下文上限（token）。**真数** */
  contextWindow?: number
  /**
   * **pi 算的「上下文里现在有多少」**（2026-09-27 改；`AgentSession.getContextUsage()`）：最近一次真回复的 `totalTokens`，
   * 加上那之后新加的内容按字数估的一截。缺省 = 还没有过回复，或刚压缩过——**不是 0**。
   */
  usedTokens?: number
  /** `usedTokens` 里有一截是估的。只在 true 时出现 */
  estimated?: true
  /** 刚压缩过、还没有新回复（此时不给 `usedTokens`）。只在 true 时出现 */
  afterCompaction?: true
  /** 自动压缩线（上限 − 预留空间）。缺省 = 自动压缩关着，或上限不知道 */
  compactAt?: number
  /** 三档内容的字节数。**不是 token** */
  bytes: { system: number; tools: number; history: number }
}

/**
 * 一段被恢复出来的对话（会话续接，2026-08-11）。
 *
 * **它不进账本。** 账本记的是「发生过什么」，而这些是**上一次运行时
 * 已经记过的那些**——再记一遍就是把同一件事写两回（不变式 5：账本是事实层）。
 * 所以它只回到界面上，不经过记账员。
 *
 * `at`（2026-09-27，会话全文搜索）：这一条的时刻（毫秒，pi 消息上的 `timestamp`）。**拿不到就没有这个字段**。
 * 续接的文字条目保留它显示提问时间；全文搜索拿它给结果排序、写日期。
 */
export type RestoredItem =
  | { kind: "research_summary"; item: import("../protocol/events.js").ResearchSummaryItem; at: number }
  | { kind: "text"; who: "user" | "agent"; text: string; provider?: string; model?: string; at?: number; images?: readonly string[];
      progress?: true; branchEntryId?: string; thinking?: string; thinkingSegments?: { text: string; afterToolCallId?: string }[] }
  | { kind: "tool"; id: string; name: string; input: unknown; result?: string; caseResults?: import("../protocol/cases.js").案例[]; skillRead?: import("../protocol/skill-reads.js").SkillReadReceipt; isError?: boolean; truncated?: boolean; fullOutputPath?: string; at?: number }
  /** 这里压缩过（2026-09-27）：pi 记录里的 `compaction` 条目，落在它发生的位置。记录里没存起因 */
  | { kind: "compaction"; summary: string; tokensBefore: number }
  /**
   * 先出方案（2026-09-27）：方案簿里记着的那次 `propose_plan`，还原成卡片、状态取记录。
   * **只在 native 的 `history()` 里出现**：由那一条 `tool`（name `propose_plan`）原位换来——一换一，条数不变
   * （全文搜索数的第几条与转录里的第几条仍是同一个数，见 `history.ts` 文件头）。
   */
  | { kind: "question"; question: import("../protocol/questions.js").QuestionRecord; at?: number }
  | { kind: "plan"; plan: import("../protocol/plan.js").方案 }

/**
 * 一张随消息送进模型的图片（协议 4.12）。
 * 形状与 pi-ai 的 `ImageContent` 对齐：`data` 是 base64，不带 data URL 前缀。
 */
export interface ImageAttachment {
  data: string
  mimeType: string
}

export interface AgentRuntime {
  start(spec: SessionSpec): Promise<SessionHandle>
  /**
   * 上一次聊到哪儿了（会话续接，2026-08-11）。
   *
   * **只有 native 有**：那些消息存在 pi 的会话文件里，是它替我们记的。
   * 拿不到就不给——**空数组与「没有历史」是同一个意思，而 undefined 是
   * 「这条运行时不支持」**，两者不该混。
   */
  history?(sessionId: SessionId): Promise<RestoredItem[]>
  /** 注册观察者。可多个，互不影响。返回退订函数。 */
  attach(sessionId: SessionId, sink: EventSink): () => void
  /**
   * @param behavior 上一轮**还在跑**时这一条怎么办（2026-08-15；2026-09-25 只剩 `followUp` 排队）。
   *   **不忙时这个参数没有意义**，忙时缺席读作 `followUp`——
   *   排队不会丢消息，而 pi 在流式中没有 behavior 会直接抛错。调整方向走 `redirect()`。
   */
  write(sessionId: SessionId, data: string, behavior?: 送法, queueId?: string, directUser?: boolean, roleModels?: RoleModels): void
  /**
   * 带图片的一轮（协议 4.12，2026-08-13）。
   *
   * **只有 native 有**，与 `history?` / `abort?` 是同一副做法：
   * 一段 pty 会话没有「消息」这个概念，一个外部 CLI 的 headless 模式
   * 也没有把图片喂进去的入口。**能力缺席要能被问出来**——
   * 调用方据 `typeof rt.writeWithImages === "function"` 判断，
   * 然后**报错，而不是把图悄悄丢掉**（后者的表现是
   * 「我明明附了图，它却说没看见」，而那种 bug 会被归咎到模型头上）。
   *
   * 图片已经是**处理好的 base64**：读盘与缩放在调用方做，
   * 运行时这一层不碰文件系统。
   */
  writeWithImages?(
    sessionId: SessionId,
    data: string,
    images: readonly ImageAttachment[],
    behavior?: 送法,
    queueId?: string,
  ): void
  /**
   * 撤回一条还在排着的消息（2026-09-23）。**只有 native 有**——有没有它就是「这类会话有没有待发单」的判据。
   *
   * 带了 `queueId` 的 `write` 才进待发单：忙着就排进 pi，emit `queue`；不忙就当场开一轮并 emit
   * `queue_delivered newTurn: true`。送到时 emit `queue_delivered`。
   *
   * @throws 那条已经不在单上（多半是刚好被 pi 送走了）
   */
  editQueue?(sessionId: SessionId, id: string): void
  /**
   * 调整方向（2026-09-25）：停掉当前这一步，这句起新的一轮，其余排着的照排。**只有 native 有**。
   * 返回没能重新排上的 id（原先后）——调用方把它们交回界面放回输入框，不许丢。
   *
   * @throws 那条已经不在单上 / 还在准备（没交给 pi）
   */
  redirect?(sessionId: SessionId, 那句: 调整的那句): Promise<string[]>
  /** 会话内各轮写入的修改摘要。文本差异在点击文件时按工具调用和相对路径读取。 */
  turnChanges?(sessionId: SessionId): import("../protocol/entities.js").TurnChange[]
  readTurnDiff?(sessionId: SessionId, toolCallId: string, path: string): Promise<string | undefined>
  /**
   * 回退这一轮 · 预览（2026-09-27）。**只有 native 有，有无即判据**。文件那一半的计划；没有存档（远端、关掉了）→ `{ ok: false, reason: "no_archive" }`。
   * @throws 还在跑 / 那句对不上
   */
  previewRewind?(sessionId: SessionId, 那句: 回退的那句): Promise<计划结果 | { ok: false; reason: "no_archive" }>
  /**
   * 回退这一轮 · 执行。`内核们` 是此刻挂着的活内核（由后端从快照里取）——只用来给模型留话。
   * @throws 还在跑 / 那句对不上 / 文件回退不了（`回退不了`，带缘故）
   */
  rewind?(sessionId: SessionId, 那句: 回退的那句, 做法: 回退做法, 内核们: readonly string[]): Promise<回退回执>
  /** 把排着的全部撤下来，返回它们的 id（按原先后）。中止之前先调它：停下之后排着的话不该自己冒出来 */
  clearQueue?(sessionId: SessionId): string[]
  /** 侧边对话：启用 / 停用 `read_main_session`（2026-09-24）。**只有 native 有，有无即判据** */
  setSideTool?(sessionId: SessionId, on: boolean): void
  /**
   * 回答一版方案（先出方案，2026-09-27）。**只有 native 有，有无即判据**。
   * `approve`：存档、结束方案期，回存档路径；`discard`：结束方案期、什么都不存。
   * @throws 没有这一版 / 不是最新 / 已经答过 / 存不下来（原样）
   */
  planningSource?(sessionId:SessionId):import('../protocol/planning-contract-source.js').PlanningSourceState
  confirmPlanningSource?(sessionId:SessionId,value:unknown,expectedRevision:number):import('../protocol/planning-contract-source.js').PlanningSourceState
  answerPlan?(sessionId: SessionId, planId: string, action: "approve" | "discard" | "execute" | "stop" | "finish", text?: string): Promise<{ savedPath?: string; executionTeamId?:string }>
  /**
   * 接着问一个跑完的子 agent（2026-09-27）。**只有 native 有，有无即判据**。起一轮就返回——过程与结果经 `subagent_event` 出来。
   * @throws 这段会话没装子 agent（没有子进程入口）
   */
  runOverview?(sessionId:SessionId):import('../orchestration/run-overview.js').InternalRunOverview|undefined
  configureRunBudget?(sessionId:SessionId,limits:import('../protocol/run-budget.js').RunBudgetLimits,expectedRevision:number):import('../protocol/run-budget.js').RunBudget
  controlSubagent?(sessionId:SessionId,toolCallId:string,index:number,action:import("../protocol/subagent-control.js").SubagentControlAction):Promise<import("../protocol/subagent-control.js").SubagentControlState>
  askSubagent?(sessionId: SessionId, toolCallId: string, index: number, agent: string, text: string): Promise<void>
  /** 停掉正在答的那一问（回退撤掉了它的 chip，2026-09-27 审查）。停到了回 true。**只有 native 有** */
  abortSubagentFollowUp?(sessionId: SessionId, toolCallId: string, index: number): boolean
  /**
   * 中止当前回合。**只有 native 有**——PTY 的中止是往终端送 Ctrl-C，
   * 那是 `write` 的事，语义完全不同，不该挤进同一个方法。
   */
  abort?(sessionId: SessionId): Promise<void>
  /**
   * 会话中途换模型。**只有 native 有**（①-B″ · U2，能力由 Spike E 验过）。
   *
   * 「正在说话时不许换」这道门开在实现里而不是调用点：
   * 界面、命令面板、将来的 CLI 共用同一道，加入口时不必记得补一次。
   */
  setModel?(sessionId: SessionId, provider: string, model: string): Promise<void>
  /** Refresh only Skill resources for the next turn; preserve history, tools and kernels. */
  refreshSkills?(sessionId: SessionId): Promise<{ count: number; problems: { path: string; reason: string }[] }>
  /**
   * 回答一次权限询问（A2，**只有 acp 有**）。
   *
   * `optionId` 缺省 = 取消（协议里那个 `outcome: "cancelled"`）——
   * **它与「拒绝」不是一回事**：拒绝是一个决定，取消是「这一轮不做了」。
   */
  stepQuestion?(sessionId: SessionId, requestId: string, questionId: string, action: import("../protocol/questions.js").QuestionAction): void
  answerQuestion?(sessionId: SessionId, requestId: string, answer?: import("../protocol/questions.js").QuestionAnswer): void
  answerPermission?(sessionId: SessionId, requestId: string, optionId?: string): void
  /**
   * 改一个会话开关（A3，**只有 acp 有**）。
   *
   * `value` 对 select 是 value id，对 boolean 是 `"1"` / `""`——
   * **协议那边两者的线上形状不同**（boolean 要多带一个 `type` 字段），
   * 由实现去分辨，调用方只给一个字符串。
   */
  setConfigOption?(sessionId: SessionId, configId: string, value: string): Promise<void>
  /** 上下文用量。只有 native 有；拿不到时返回 undefined（**缺就是缺**） */
  contextUsage?(sessionId: SessionId): ContextUsage | undefined
  /**
   * 手动压缩上下文（2026-09-27）。**只有 native 有**——外部 agent 自己管它的上下文。
   * 不 await（与 `write` 同一个契约）：结果经 `compaction_start` / `compaction_end` 出声。这一轮还在跑就抛。
   */
  compact?(sessionId: SessionId, instructions?: string): void
  /**
   * 这一段现在有哪些开关（codex-polish 第二档，2026-08-22）。
   * **要有这一问**：`start()` 里 emit 的那份在 `attach` 之前就发了，没人听见；
   * 壳接好线之后来问一次，再把它当一条 `config_options` 事件并进记录。
   */
  configOptions?(sessionId: SessionId): readonly 会话开关[] | undefined
  resize?(sessionId: SessionId, cols: number, rows: number): void
  sessionProgress?(sessionId:SessionId):import('../protocol/session-progress.js').SessionProgress | undefined
  goalReady?(sessionId:SessionId):number | undefined
  waitForGoal?(sessionId:SessionId,revision:number):Promise<void> | undefined
  goalCommand?(sessionId:SessionId,command:import('../protocol/session-progress.js').GoalCommand,queueId?:string,initial?:string):void
  getAnalysisRoute?(sessionId:SessionId,sessionDir:string,includeHistory?:boolean):import('../protocol/analysis-route.js').AnalysisRouteReadResult
  actOnAnalysisRoute?(sessionId:SessionId,request:import('../protocol/analysis-route.js').AnalysisRouteActionRequest):import('../protocol/analysis-route.js').AnalysisRouteActionResult
  stop(sessionId: SessionId): Promise<void>
}
