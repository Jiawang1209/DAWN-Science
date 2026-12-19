/**
 * 会话协议（返工 R4 重写）。
 *
 * **旧设计：seq + 环形缓冲 + `dropped` + `truncated` + `earliestSeq`。**
 * 那套「丢弃必须出声」的纪律是为一个本不该存在的问题设计的——
 * 只要有一份完整的 transcript，就不需要在内存缓冲溢出时向用户道歉。
 *
 * **新设计（借自 pi-protocol）：snapshot + revision。**
 * 订阅拿全量快照，之后收增量；发现 revision 跳号就**重新取一次快照**。
 * 旧设计只能「出声」，新设计能**自愈**——这是这次重写真正换来的东西。
 */
import { describe, expect, it } from "vitest"
import {
  KernelStateSchema,
  QueuedMessageSchema,
  SessionSnapshotSchema,
  SessionUpdateSchema,
  TranscriptItemSchema,
} from "../../src/protocol/events.js"
import { OPERATIONS, operationNames } from "../../src/protocol/operations.js"
import { WORKBENCH_PROTOCOL_VERSION, isCompatible } from "../../src/protocol/version.js"

it("按回复分支必须同时指定原会话，整段继承仍兼容", () => {
  const request = OPERATIONS.createTask.request
  const source = { agentId: "native", contextFromSessionId: "old" }
  expect(request.parse(source)).toEqual(source)
  expect(request.safeParse({ agentId: "native", contextThroughEntryId: "e1" }).success).toBe(false)
  expect(request.parse({ ...source, contextThroughEntryId: "e1" }).contextThroughEntryId).toBe("e1")
})

const turn = (over: Record<string, unknown> = {}) => ({
  type: "turn",
  id: "a1",
  who: "agent",
  text: "在",
  final: false,
  ...over,
})

it('每门语言的当前实例随 kernels 状态往返；旧载荷可省略身份', () => {
  expect(KernelStateSchema.parse({ language: 'R', state: 'idle', kernelInstanceId: 'r1' }).kernelInstanceId).toBe('r1')
  expect(KernelStateSchema.parse({ language: 'python', state: 'idle' }).kernelInstanceId).toBeUndefined()
})

const tool = (over: Record<string, unknown> = {}) => ({
  type: "tool",
  id: "t1",
  name: "bash",
  input: { command: "ls" },
  status: "running",
  ...over,
})

const snapshot = (over: Record<string, unknown> = {}) => ({
  sessionId: "s1",
  kind: "native",
  revision: 0,
  items: [],
  terminal: "",
  terminalTrimmed: false,
  state: "alive",
  ...over,
})

describe("transcript 条目", () => {
  it("失败 notice 可以带可选的原始错误详情", () => {
    const notice = { type: "notice", id: "n1", text: "模型调用失败", failed: true, rawError: "HTTP 401: invalid key" }
    expect(TranscriptItemSchema.safeParse(notice).success).toBe(true)
    expect(TranscriptItemSchema.safeParse({ ...notice, rawError: "" }).success).toBe(false)
  })

  it("turn 必须说明是谁在说、说完没有", () => {
    expect(TranscriptItemSchema.safeParse(turn()).success).toBe(true)
    const { who: _w, ...noWho } = turn()
    expect(TranscriptItemSchema.safeParse(noWho).success).toBe(false)
    const { final: _f, ...noFinal } = turn()
    expect(TranscriptItemSchema.safeParse(noFinal).success).toBe(false)
  })

  it("tool 条目带名字、入参与状态", () => {
    expect(TranscriptItemSchema.safeParse(tool()).success).toBe(true)
    expect(TranscriptItemSchema.safeParse(tool({ status: "ok", result: "done" })).success).toBe(true)
  })

  it("tool 的状态只有三种 —— running / ok / error", () => {
    expect(TranscriptItemSchema.safeParse(tool({ status: "maybe" })).success).toBe(false)
  })

  it("未知 type 拒绝，多余字段拒绝", () => {
    expect(TranscriptItemSchema.safeParse({ ...turn(), type: "whatever" }).success).toBe(false)
    expect(TranscriptItemSchema.safeParse({ ...turn(), extra: 1 }).success).toBe(false)
  })

  it("notice 用于错误与系统提示 —— 它们既不是对话也不是工具", () => {
    expect(
      TranscriptItemSchema.safeParse({ type: "notice", id: "n1", text: "会话已退出" }).success,
    ).toBe(true)
  })

  /**
   * `cell` 项：你在对话挂着的内核里自己敲的一段（笔记本，2026-08-26）。
   * **agent 跑的不用它**——那是 `tool` 项 `run_code` + 紧随其后的 `kernelOutput`。
   */
  it("cell 项：你在内核里敲的一段", () => {
    const ok = TranscriptItemSchema.safeParse({
      type: "cell",
      id: "cell-3",
      language: "R",
      code: "1+1",
      status: "running",
      startedAt: 1_800_000_000_000,
    })
    expect(ok.success, JSON.stringify(!ok.success && ok.error.issues)).toBe(true)
    // 语言只认 python / R —— 不收编出来的语言名
    expect(
      TranscriptItemSchema.safeParse({
        type: "cell",
        id: "x",
        language: "julia",
        code: "",
        status: "ok",
        startedAt: 0,
      }).success,
    ).toBe(false)
  })

  it("cell 项可带 interrupted: true（7.27）——只认 true，不收 false", () => {
    const base = { type: "cell", id: "c", language: "python", code: "1", status: "error", startedAt: 0, endedAt: 1 }
    expect(TranscriptItemSchema.safeParse({ ...base, interrupted: true }).success).toBe(true)
    expect(TranscriptItemSchema.safeParse({ ...base, interrupted: false }).success).toBe(false)
  })
})

describe("会话快照", () => {
  it("接受一份空快照 —— revision 0 表示还什么都没发生", () => {
    expect(SessionSnapshotSchema.safeParse(snapshot()).success).toBe(true)
  })

  it("revision 从 0 起且不接受负数", () => {
    expect(SessionSnapshotSchema.safeParse(snapshot({ revision: -1 })).success).toBe(false)
    expect(SessionSnapshotSchema.safeParse(snapshot({ revision: 1.5 })).success).toBe(false)
  })

  it("退出的会话可带 exitCode", () => {
    expect(SessionSnapshotSchema.safeParse(snapshot({ state: "exited", exitCode: 0 })).success).toBe(true)
  })

  it("**终端 scrollback 被裁掉不是异常**，只是如实标注", () => {
    // 旧设计为此发 `dropped` 事件并要求界面道歉。但终端本来就是有限回滚的，
    // xterm 自己也只留 5000 行——**把正常契约当成故障来播报，是把噪音当成诚实**。
    const r = SessionSnapshotSchema.safeParse(
      snapshot({ kind: "pty", terminal: "…", terminalTrimmed: true }),
    )
    expect(r.success).toBe(true)
  })

  /**
   * 快照带 `kernels`（笔记本，2026-08-26）。**缺省 = 这段会话没有内核**——
   * 不是「没内核在跑」这种更弱的说法，而是「不是 native 会话」都行。
   */
  it("快照能带 kernels；缺省 = 没有内核", () => {
    expect(KernelStateSchema.safeParse({ language: "python", state: "busy" }).success).toBe(true)
    // 掉线 = 分离（接回，7.31 定案 6）：进程多半还在服务器上，`exited` 会把它说成「变量没了」
    expect(KernelStateSchema.safeParse({ language: "python", state: "detached" }).success).toBe(true)
    expect(
      SessionSnapshotSchema.safeParse(snapshot({ kernels: [{ language: "python", state: "busy" }] }))
        .success,
    ).toBe(true)
    const r = SessionSnapshotSchema.safeParse(snapshot())
    expect(r.success && !("kernels" in r.data), "没填就不该有这个键").toBe(true)
  })
})

describe("增量更新", () => {
  const base = { workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION, sessionId: "s1" }

  it("标题元信息只携带会话标题，不伪装为发言", () => {
    expect(SessionUpdateSchema.safeParse({ ...base, type: "title", revision: 1, title: "500米8月偏差校正" }).success).toBe(true)
    expect(SessionUpdateSchema.safeParse({ ...base, type: "title", revision: 1, title: "" }).success).toBe(false)
  })

  it("item 更新带 revision 与条目", () => {
    expect(
      SessionUpdateSchema.safeParse({ ...base, type: "item", revision: 1, item: turn() }).success,
    ).toBe(true)
  })

  it("bytes 更新用于 PTY", () => {
    expect(
      SessionUpdateSchema.safeParse({ ...base, type: "bytes", revision: 1, data: "\x1b[31m" }).success,
    ).toBe(true)
  })

  it("append 更新只带 turn id、文本字段与非空增量", () => {
    const u = { ...base, type: "append", revision: 2, id: "a1", field: "text", delta: "后半句" }
    expect(SessionUpdateSchema.safeParse(u).success).toBe(true)
    expect(SessionUpdateSchema.safeParse({ ...u, delta: "" }).success).toBe(false)
    expect(SessionUpdateSchema.safeParse({ ...u, item: turn() }).success).toBe(false)
  })

  it("state 更新带状态", () => {
    expect(
      SessionUpdateSchema.safeParse({ ...base, type: "state", revision: 2, state: "exited", exitCode: 0 })
        .success,
    ).toBe(true)
  })

  it("snapshot 更新用于重放全量", () => {
    expect(
      SessionUpdateSchema.safeParse({ ...base, type: "snapshot", revision: 5, snapshot: snapshot({ revision: 5 }) })
        .success,
    ).toBe(true)
  })

  it("artifactsChanged 只带信封——数据走 listArtifacts", () => {
    const u = { workbenchProtocolVersion: "7.24", sessionId: "s", revision: 3, type: "artifactsChanged" }
    expect(SessionUpdateSchema.safeParse(u).success).toBe(true)
    expect(SessionUpdateSchema.safeParse({ ...u, artifacts: [] }).success).toBe(false)
  })

  /**
   * `kernels` 更新（笔记本，2026-08-26）：**整份换掉**，与 `team` 同一纪律——
   * 服务端给的就是当前完整的一份，合并只会多一种「合错了」。
   */
  it("kernels 更新：整份换掉", () => {
    expect(
      SessionUpdateSchema.safeParse({ ...base, type: "kernels", revision: 4, kernels: [] }).success,
    ).toBe(true)
    expect(
      SessionUpdateSchema.safeParse({
        ...base,
        type: "kernels",
        revision: 4,
        kernels: [{ language: "R", state: "idle" }],
      }).success,
    ).toBe(true)
  })

  it("revision 从 1 起 —— 0 是「还没有任何更新」的快照初值，不会作为增量出现", () => {
    expect(
      SessionUpdateSchema.safeParse({ ...base, type: "item", revision: 0, item: turn() }).success,
    ).toBe(false)
  })

  it("版本不符的信封仍然合 schema —— 版本判断是客户端的事，不是 schema 的事", () => {
    const r = SessionUpdateSchema.safeParse({
      ...base,
      workbenchProtocolVersion: "9.9",
      type: "item",
      revision: 1,
      item: turn(),
    })
    expect(r.success).toBe(true)
  })
})

describe("协议操作 · 订阅与控制", () => {
  it("subscribeSession 不再有 fromSeq —— 订阅一律给全量快照", () => {
    expect(OPERATIONS.subscribeSession.request.safeParse({ sessionId: "s1" }).success).toBe(true)
    expect(
      OPERATIONS.subscribeSession.request.safeParse({ sessionId: "s1", fromSeq: 3 }).success,
    ).toBe(false)
  })

  it("新增 abortSession —— 界面终于能有一个停止按钮", () => {
    expect(operationNames()).toContain("abortSession")
    expect(OPERATIONS.abortSession.mutating).toBe(true)
  })

  /**
   * **`steerSession` 在 T4（协议 5.0）里摘掉了。**
   * 它从来没有过界面入口——「不打断整轮、只插一句引导」这件事
   * 至今没有被设计出来，而**一个只存在于协议里的操作，
   * 是在给后来的人一个不存在的承诺**。
   *
   * 判据挪到 `operations.test.ts` 那条「旧入口不在协议里了」上，一处说清就够。
   */
})

describe("协议版本 · 5.5", () => {
  /**
   * **5.1（2026-08-13 · ②-B · R5）：`getEnvironment` 多一支「机器快照」，
   * `RunSummary` 多一个可选的 `environmentSnapshotId`。** 纯新增，故 minor。
   *
   * 两种快照**不共用一个名字**（计划 §3.4）：内核那支答「这个解释器里有什么」，
   * 机器那支答「这台机器是什么」，`kind` 是判别子。塞进一个对象靠可空字段区分的话，
   * 界面就能写出「版本是 undefined」这种句子，而真相是它问错了问题。
   *

   * **5.0（2026-08-13 · T4）：摘掉七个操作** —— `createSession`、
   * `createTemporarySession`、`openProject`、`getProject`、`previewTakeover`、
   * `steerSession`、`createAgent`。**删操作是破坏性的，所以 major 递增**，
   * 这是 2.0 之后的第一次。
   *
   * 为什么是删而不是留着不用：任务模型下「开一段对话」只有一个动作
   * （`createTask`），工作目录在开口之前选。那七个是它之前的形状，
   * **界面上早就没有入口了**——留着的话，下一个人会以为它们还是活路。
   *
   * `listProjects` / `listSessions` / `deleteProject` 这些**留着**：
   * 项目与会话不再是**入口**，但仍然是**记录**（账本那一列），
   * 而账本要看得见、删得掉。
   *
   * 2.0：订阅的响应形状变了，破坏性，major 递增。
   * **2.1（2026-08-09）：新增 `setSessionModel`。只加操作、不改既有形状，
   * 所以是 minor**——老界面连新服务端照常工作，只是不知道有这个操作。
   * **2.2（2026-08-09）：transcript 新增 `subagents` 条目。** 同样是纯新增：
   * 既有条目的形状一个字没动，所以仍是 minor。
   * **2.3（2026-08-09）：会话 `kind` 新增 `cli`。** 同上，既有取值一个没动。
   * **4.3（2026-08-11）：新增 `createTerminalSession`。** 纯新增。
   * **4.4（2026-08-11）：工具调用带上 `startedAt` / `endedAt`。** 纯新增。
   * **4.5（2026-08-11）：远端连接名单那五个操作 + 状态推送通道。** 纯新增。
   * **4.6（2026-08-11）：`createRemoteSession`；会话摘要带 `remote`；
   *   会话更新多一种 `cwd`。** 纯新增。
   *   **终端的 cwd 由服务端定**：给了项目就用项目的工作区，没给就用家目录。
   *   不做成 `createSession` 的一个 `cwd` 参数——那等于把「shell 从哪儿开」
   *   的决定权交给渲染进程，而那条边界决定了 `rm -rf .` 会删掉谁。
   *
   * **4.2（2026-08-11）：新增 `createTemporarySession` / `listTemporarySessions`；
   *   `ProjectSummary` 带上可选的 `temporary`。** 纯新增。
   *   **临时会话仍然有工作区**（每个一个独立目录）——agent 要有地方读写、
   *   账本要有归属；`temporary` 只是告诉界面它归上面那一列。
   *
   * **4.1（2026-08-11）：`getProviders` 的 `providers[]` 带上 `name`。**
   *   纯新增。作者：*「ds-chat 我感觉不如直接叫 DeepSeek。」*——
   *   agent id 是配置里的键，**是我们的内部标识，不是这家服务的名字**。
   *   名字来自 pi 的 provider 表（`deepseek → DeepSeek`），不是手打的对照表。
   *
   * **4.0（2026-08-10，破坏性）：`setProviderBaseUrl` → `setProviderConnection`
   *   （多收 `api` / `models`）；`listKnownProviders` 的 `baseUrls` → `connections`。**
   *   两处都是**替换**，不是新增，所以 major 递增。本可以两边并存躲开这次 major——
   *   没有那么做：**两个写口子迟早会各写各的**，那时「我到底改没改上」没人答得出来。
   *
   * **3.4（2026-08-10）：新增 `setProviderBaseUrl`；`listKnownProviders` 带上
   *   `needsBaseUrl` / `baseUrls`。** pi 自带 40 个 provider 的地址，
   *   **有 8 个不自带**——它们跟账号、区域、项目走，只能由人填。
   *
   * **3.3（2026-08-10）：新增 `createAgent`；`listKnownProviders` 带上 `models`。**
   *   纯新增。只支持 `kind: native`——cli 与 pty 要填命令行，
   *   在这里顺手支持等于让一个「加个模型」的按钮悄悄能起任意进程。
   *
   * **3.2（2026-08-10）：transcript 的 `turn` 条目新增可选 `usage`。**
   *   纯新增。**缺席 = 不知道**，不是 0——自有订阅额度的 agent、
   *   或者这一段本来就没有新的模型调用，界面据此说的话完全不同。
   *
   * **3.1（2026-08-10）：新增 `reorderSessions`（拖拽排序）。**
   *   纯新增，故 minor。**客户端发完整顺序、服务端一次写完**——
   *   在客户端算「插在 A 与 B 之间」的位置需要间隙分配，间隙用光还得重排。
   *
   * **3.0（2026-08-10）：`SessionSummary` 新增必填的 `pinned` / `sortOrder`。**
   *   **必填即破坏性**——老服务端不会发这两个字段，新界面的 zod 校验会直接拒，
   *   所以是 major。同批新增 `renameSession` / `setSessionPinned` / `moveSession`。
   *
   *   本可以做成可选来躲开这次 major。**没有那么做**：`sortOrder` 缺省时
   *   列表该按什么排没有诚实的答案，而「可选 + 各处兜底」正是
   *   schema v8 里那笔烂账的翻版（见 `store/schema.ts`）。
   *   契约冻结点在阶段 ③，**现在破一次比冻结之后便宜得多**。
   *
   * **2.16（2026-08-10）：新增 `getEnvironment`（②-B · S17）。**
   *   三态：不支持 / 还没拿到 / 拿到了。**一份空快照会被读成
   *   「这个环境什么都没有」**，而实情是「我们没问到」。
   *   返回的是**准入时刻**冻结的那一份，不是现在重新探的。
   *
   * **2.15（2026-08-10）：`readFile` 新增 `pdf` 一档（②-A′ · F5）。**
   *   **与 `image` 分开**：它在界面上走 blob + `<embed>`，交给 Chromium 自带的阅读器；
   *   混进 `image` 会让界面拿 `<img>` 去画 PDF——那是一个空框。
   *
   * **2.14（2026-08-10）：新增 `listKnownProviders`。**
   *   **与 `getProviders` 不是一回事**：那是「我配过谁」（providers.yaml 里声明过的），
   *   这是「我能配谁」（pi 的模型目录里出现过的）。作者机器上前者 1、后者 39。
   *   目录取不到时**如实说取不到**，不返回一个悄悄变短的清单。
   *
   * **2.13（2026-08-10）：新增 `deleteSession` / `deleteProject` / `deletionImpact`。**
   *   纯新增。**`deleteProject` 不碰磁盘上的文件夹**——它移除的是工作台里的记录。
   *   删会话**不动账本**：账本记的是「对你的文件发生过什么」，
   *   那件事不因为你删掉一个会话就没发生（不变式 5）。
   *
   * **2.12（2026-08-10）：`SessionSummary` 新增可选 `title`。**
   *   纯新增字段，老界面照常工作（只是仍然分不清会话）。
   *   **缺省 = 还没说过话**，不是空标题——界面据此显示「新会话」。
   *
   * **2.11（2026-08-10）：新增 `openExternally`（②-A′ · F3）。**
   *   它收的是**工作区内的相对路径**，由后端解析校验后才交给系统——
   *   直接给绝对路径调 `shell.openPath` 等于把路径守卫绕过去。
   *
   * **2.10（2026-08-10）：新增 `listDirectory` / `readFile`（②-A′）。**
   *   **只读**；图片回 base64 而不回 `file://` 路径——后者等于把路径守卫的
   *   判断权交给渲染进程。
   *
   * 2.9（2026-08-10）：新增 `getInterpreters` / `setInterpreter`。
   *   两个解释器路径是**调用 Python / R 的机制**（作者定）：没配就不能用，
   *   而不是退回某个扫描出来的默认。**没配的那个不给字段**，不是空串。
   *
   * 2.8（2026-08-10）：新增 `listVariables`（S14）。
   *   响应是**三态**：「不支持 + 原因」与「支持但为空」必须分得开——
   *   混成空列表就是把「我们没去问」说成「这里什么都没有」。
   *
   * 2.7（2026-08-10）：`SessionSnapshot` 新增 `kernelInstanceId`（S13）。
   *   界面据它判断一条输出是不是**上一个内核**算出来的。
   *   **缺省 = 还没有内核，不是「不陈旧」。**
   *
   * 2.6（2026-08-10）：会话 `kind` 新增 `kernel` + transcript 新增
   *   `kernelOutput` 条目（②-A · K4）。** 判别式的**三处一起加**——
   *   这是 2.3 留下的教训：漏一处的症状是「某条路径上这个会话凭空消失」。
   *
   *
   * 7.3（2026-08-16）：会话开关（`configOptions` + `setSessionConfigOption`）。
   *   纯新增故 minor。**ACP 里没有「换模型」这个操作**——模型只是
   *   一串开关里 `category` 的一个取值，所以我们照单全收而不特殊对待它。
   *
   * 7.2（2026-08-16）：权限询问——快照多一格 `pendingPermission` + `answerPermission`。
   *   纯新增故 minor。**它不是转录条目**：转录是「发生过什么」，
   *   这个是一个还没结果的问题（有生命周期、屏幕上要能点）。
   *
   * 7.1（2026-08-16）：多一种会话种类 `acp`。纯新增，故 minor。
   *   **不能混进 `cli`**：区别不是形态是「谁说了算」——ACP 会主动问权限，
   *   界面据此多画权限卡。
   *
   * 7.0（2026-08-16）：撤掉 `setUsageBudget`。**删操作即 major**——
   *   哪怕它只活了一个小时（同一天加的每日预算，当天被作者撤：
   *   *「不用 token 怎么干活呢」*）。留着一个没人调的操作躲开 major，
   *   代价是下一个人以为它在服役。
   *
   * 6.1（2026-08-16）：`getUsage` / `setUsageBudget`（S21「用量」那一屏），
   *   外加 `Cost` 的 `visible: false` 那一支现在允许带 token 三档。
   *   两件都是加法，故 minor。第二条修的是一个长期的表达缺口：
   *   **`visible` 说的是金额**，而 token 此前只能挂在 `visible: true` 上，
   *   于是「钱看不见、token 看得见」没地方表达——那正是我们每一轮的实况。
   *
   * 2.5（2026-08-10）：新增 `listKernels`（②-A · K2）。
   *   纯新增操作，故 minor。响应里必须带解释器路径——
   *   本机五个 kernelspec 里三个是 conda 环境，光看名字分不出哪个是哪个。
   *
   * 2.4（2026-08-09）：cli 的模型清单 + `provider` 放宽为可选。
   * 放宽必填字段是兼容的方向，仍是 minor。
   *
   * 7.25（2026-08-26）：`readFile` 多一种寻址 `sessionId`。纯新增，minor。
   *
   * 7.26（2026-08-26）：笔记本——transcript 新增 `cell` 项（你在内核里自己敲的一段）；
   *   快照/更新新增 `kernels`（内核状态列表，`kernels` 更新与 `team` 同一纪律：整份换掉）；
   *   新增操作 `runInKernel` / `interruptKernel`；`listVariables.request` 加可选 `language`。
   *   都是新增，仍是 minor。
   *
   * 7.27（2026-08-26）：`cell` 项加可选 `interrupted: true`（按「中断」停下的那段）。
   *   纯新增可选字段，minor。
   *
   * 7.34（2026-09-15）：新增只读操作 `fetchLocalImage`（案例卡片的封面从本机地址取）。纯新增，minor。
   *
   * 7.35（2026-09-21）：`listKnownProviders` 新增可选 `anthropicProtocol`（设置页据此提醒地址别带 `/v1`）。纯新增，minor。
   *
   * 7.36（2026-09-23）：待发单——`editQueue`、快照 / 更新 `queued`、`abortSession.withdrawn`。纯新增，minor。
   *
   * 7.37（2026-09-24）：侧边对话——`setSideSession`（坞里那段开关 `read_main_session`）。纯新增，minor。
   *
   * **8.0（2026-09-25，破坏性）**：调整方向——`writeToSession.behavior` / `editQueue.action` 的 `steer` 换成 `redirect`；
   *   `editQueue.withdrawn` 改成数组、`writeToSession` 响应可带 `withdrawn`；待发单只剩 `followUp`；`tool` 项加 `interrupted`。
   *
   * 8.1（2026-09-27）：上下文用量与压缩——`compaction` 转录项、`compactSession`、`getContextUsage` 加 `estimated` / `afterCompaction` / `compactAt`。纯新增，minor。
   *
   * **8.2（2026-09-27）**：回退这一轮——`previewRewind` / `rewindTurn`。纯新增。
   *
   * 8.3（2026-09-27）：子 agent 看得见——chip 加 `activity`；快照 / 更新加 `subagent`（子转录的头信息）；
   *   操作 `openSubagent` / `askSubagent`。纯新增，minor。
   *
   * 8.4（2026-09-27）：桌面通知——三个操作 + 事件通道第五种载荷 openSession。纯新增，minor。
   *
   * **8.5（2026-09-27）**：会话全文搜索——加只读操作 `searchSessionContent`。
   *
   * **8.6（2026-09-27）**：先出方案——转录条目 `plan`、操作 `answerPlan`。
   *
   * **8.7（2026-09-28）**：添加模型服务时的「测试」——只读操作 `testProviderKey`。
   * 8.8（2026-10-01）：失败 notice 可带 `rawError`。
   * 8.16（2026-10-14）：会话标题摘要完成后新增 title 元信息推送。
   * 8.9（2026-10-01）：会话更新新增 `append`，增量追加 agent turn 的 `text` / `thinking`。
   */
  // 8.40：团队任务增加可选契约与宿主回执，内部权限快照不进入客户端。
  it("版本号与这份说明一致", () => {
    expect(WORKBENCH_PROTOCOL_VERSION).toBe("8.75")
  })

  it("major 不同即不兼容，1.x 的界面连不上 2.0 的服务端", () => {
    expect(isCompatible("1.3", "2.0")).toBe(false)
    expect(isCompatible("2.0", "2.0")).toBe(true)
  })
})

/**
 * `kernelOutput.language`：这条输出是哪台内核吐的（②，2026-08-14）。
 *
 * 一段普通对话可以同时挂 Python 与 R 两台内核，而事件回来时只带内核自己的
 * sessionId——**不标的话两台的输出混在同一条转录里就没有判据**。
 *
 * 作者的观察让这个字段更值钱而不是更啰嗦：日常交流里语言几乎总是明说的
 * （*「使用 R 语言帮我 xxx」*），**所以真正需要它的正是模型自己挑的那少数几次**。
 */
describe("kernelOutput · 哪台内核吐的", () => {
  const 一条 = (over: Record<string, unknown> = {}) => ({
    type: "kernelOutput",
    id: "k1",
    kernelInstanceId: "inst-1",
    kernelRevision: 0,
    output: { kind: "stream", stream: "stdout", text: "hi" },
    ...over,
  })

  it("标了语言就收下", () => {
    const r = TranscriptItemSchema.safeParse(一条({ language: "R" }))
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true)
  })

  /**
   * **不填时与原来逐字节一样。**
   *
   * 这条是作者那条纪律（*「加新功能尽量不要更改旧功能」*）的自动化形式：
   * `kind: kernel` 那条既有的路一段会话只有一个内核，不填即可，
   * 而它必须**照旧通过**——加一个可选字段却让老条目校验不过，
   * 是「加法」里最常见的那种假加法。
   */
  it("**不填也照旧通过** —— 既有那条路一个字都不用改", () => {
    const r = TranscriptItemSchema.safeParse(一条())
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true)
    expect("language" in (r.success ? r.data : {}), "没填就不该有这个键").toBe(false)
  })

  it("**只认这两门** —— 不收一个编出来的语言名", () => {
    expect(TranscriptItemSchema.safeParse(一条({ language: "julia" })).success).toBe(false)
  })
})

describe("8.0 · 事件一侧", () => {
  it("tool 项可以带 interrupted: true；别的值不收", () => {
    const 基 = { type: "tool", id: "t1", name: "bash", input: {}, status: "error" }
    expect(TranscriptItemSchema.safeParse({ ...基, interrupted: true }).success).toBe(true)
    expect(TranscriptItemSchema.safeParse({ ...基, interrupted: false }).success).toBe(false)
  })
  it("待发单只剩一种：followUp", () => {
    expect(QueuedMessageSchema.safeParse({ id: "q", text: "x", behavior: "followUp" }).success).toBe(true)
    expect(QueuedMessageSchema.safeParse({ id: "q", text: "x", behavior: "steer" }).success).toBe(false)
  })
})

describe("8.1 · 压缩标记", () => {
  const 基 = { type: "compaction", id: "c1" }
  it("四种状态都收；原因可缺（从记录恢复出来的不知道原因）", () => {
    for (const status of ["running", "done", "failed", "cancelled"]) {
      expect(TranscriptItemSchema.safeParse({ ...基, status }).success, status).toBe(true)
    }
    expect(TranscriptItemSchema.safeParse({ ...基, status: "done", reason: "threshold", tokensBefore: 112_000, tokensAfter: 9_400, summary: "## Goal", usage: { input: 98_000, output: 1_100 } }).success).toBe(true)
  })
  it("认不得的状态、原因、retried: false 都不收", () => {
    expect(TranscriptItemSchema.safeParse({ ...基, status: "ok" }).success).toBe(false)
    expect(TranscriptItemSchema.safeParse({ ...基, status: "done", reason: "auto" }).success).toBe(false)
    expect(TranscriptItemSchema.safeParse({ ...基, status: "done", retried: false }).success).toBe(false)
  })
})

describe("8.3 · 子 agent 看得见（2026-09-27）", () => {
  it("chip 可带 `activity`（≤ 120 字），不带也合法", () => {
    const item = { type: "subagents", id: "sub:c1", agents: [{ index: 0, agent: "scout", task: "t", status: "running", activity: "read README.md" }] }
    expect(TranscriptItemSchema.safeParse(item).success).toBe(true)
    const 太长 = { ...item, agents: [{ ...item.agents[0], activity: "x".repeat(121) }] }
    expect(TranscriptItemSchema.safeParse(太长).success).toBe(false)
  })
  it("快照可带 `subagent`；`askWhy` 只收四个枚举", () => {
    const base = { sessionId: "s#sub:c1:0", kind: "native", revision: 0, items: [], terminal: "", terminalTrimmed: false, state: "alive" }
    const info = { agent: "scout", task: "t", status: "ok", result: { text: "结论" }, canAsk: true }
    expect(SessionSnapshotSchema.safeParse({ ...base, subagent: info }).success).toBe(true)
    expect(SessionSnapshotSchema.safeParse({ ...base, subagent: { ...info, canAsk: false, askWhy: "team" } }).success).toBe(true)
    expect(SessionSnapshotSchema.safeParse({ ...base, subagent: { ...info, canAsk: false, askWhy: "别的" } }).success).toBe(false)
  })
  it("更新 `{ type: \"subagent\" }` 整份换掉", () => {
    const u = {
      workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION, sessionId: "s#sub:c1:0", revision: 3, type: "subagent",
      subagent: { agent: "scout", task: "t", status: "running", canAsk: false, askWhy: "running" },
    }
    expect(SessionUpdateSchema.safeParse(u).success).toBe(true)
  })
})

describe("第五种载荷 openSession（桌面通知，2026-09-27）", () => {
  it("只认 { 版本, openSession }；多一个字段就不认——免得和会话更新混", async () => {
    const { OpenSessionPushSchema } = await import("../../src/protocol/events.js")
    expect(OpenSessionPushSchema.safeParse({ workbenchProtocolVersion: "8.4", openSession: "s1" }).success).toBe(true)
    expect(OpenSessionPushSchema.safeParse({ workbenchProtocolVersion: "8.4", openSession: "" }).success).toBe(false)
    expect(OpenSessionPushSchema.safeParse({ workbenchProtocolVersion: "8.4", openSession: "s1", revision: 1 }).success).toBe(false)
  })
})

describe("8.6 · 转录条目 plan", () => {
  const 卡 = {
    type: "plan", id: "plan:c1", planId: "c1", version: 1, title: "t", markdown: "## 问题与假设",
    status: "proposed",
  }
  it("四种状态都收；批准的带路径与时刻、改过的带 edited", () => {
    for (const status of ["proposed", "approved", "superseded", "discarded"]) {
      expect(TranscriptItemSchema.safeParse({ ...卡, status }).success, status).toBe(true)
    }
    expect(
      TranscriptItemSchema.safeParse({ ...卡, status: "approved", savedPath: "analysis/plans/x.md", approvedAt: 1, edited: true }).success,
    ).toBe(true)
    // 2026-09-28：人在两轮之间改过已批准的文件 → 卡片说「你改过」
    expect(TranscriptItemSchema.safeParse({ ...卡, status: "approved", savedPath: "analysis/plans/x.md", fileChanged: true }).success).toBe(true)
    expect(TranscriptItemSchema.safeParse({ ...卡, fileChanged: false }).success).toBe(false)
  })
  it("strict：多一个字段不收；版本从 1 起", () => {
    expect(TranscriptItemSchema.safeParse({ ...卡, 多的: 1 }).success).toBe(false)
    expect(TranscriptItemSchema.safeParse({ ...卡, version: 0 }).success).toBe(false)
  })
})
