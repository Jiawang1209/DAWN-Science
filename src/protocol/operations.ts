import {pdfRangeOperations} from './pdf-range.js'
import {advancedLibraryOperations} from './literature-library.js'
import {pdfOcrOperations} from './pdf-ocr.js'
import {pdfResearchOperations} from './pdf-research.js'
import {pdfReadingOperations} from './pdf-reading.js'
import { TerminalQuotesSchema, TerminalQuoteUpdateSchema } from './selection-quotes.js'
import { fileBrowserOperations, remoteProjectPath } from './file-browser.js'
import { validProjectFolderName } from './project-name.js'
import { providerLimits } from './provider-limits.js'
import { localToolOperations } from './local-tools.js'
import {TaskArtifactSchema,TaskArtifactCheckSchema} from './task-artifacts.js'
import {ToolRecordRequestSchema,ToolRecordResponseSchema} from './tool-record.js'
import {RunOverviewSchema} from './run-overview.js'
import {RoleModelsSchema} from './planner.js'
import {SubagentControlActionSchema,SubagentControlStateSchema} from './subagent-control.js'
import {RunBudgetLimitsSchema,RunBudgetSchema} from './run-budget.js'
import { skillDiscoveryOperations } from "./skill-discovery.js"
import { skillManagementOperations } from "./skill-management.js"
import { FileContentSchema } from "./file-content.js"
import { artifactHistoryOperations } from "./artifact-history.js"
import { DirectoryTransferRequest, TransferBatchSchema, TransferDetailSchema } from "../remote/transfer-types.js"
import {DeliveryCreateSchema, DeliveryRecordSchema, DeliveryVerifySchema} from './delivery.js'
import { GoalChangeSchema } from './session-progress.js'
import { AnalysisRouteReadResultSchema, AnalysisRouteActionRequestSchema, AnalysisRouteActionResultSchema } from './analysis-route.js'
import { QuestionAnswerSchema, QuestionActionSchema } from "./questions.js"
import { TerminalAttachmentsSchema, TerminalAttachmentUpdateSchema, TerminalAgentStateSchema, TerminalControlSchema, TerminalModeSchema, TerminalHistoryEntrySchema } from './terminal.js'
/**
 * Workbench Protocol 的操作契约（Task 2.2）。
 *
 * 信封与错误码取自 Rho 的 `workbench.rs`（规格 7.33），三处设计直接照搬：
 *
 *   1. **每个响应都带协议版本**——不只握手时带。过期的 UI 在**任何一次调用**
 *      上都能察觉版本漂移，而不是只在启动时检查一次。
 *   2. **错误带 `retryable`**——客户端据此决定是否重试，不靠猜测错误码语义。
 *   3. **成功响应带 `warnings`**——非致命问题要有地方说。没有这个字段，
 *      「部分成功」只能二选一：要么谎报全成，要么整体失败。两个都不对。
 *
 * 一处刻意偏离：Rho 的成功信封里 `project_id` 是必填，但我们有
 * `getCapabilities` / `listProjects` 这类不属于任何单一项目的操作，故改为可选。
 */
import { z } from "zod"
import { BotCreateSchema, BotUpdateSchema, BotProfileSchema } from "../bot/types.js"
import { FaultI18nSchema } from "./fault-i18n.js"
import {
  ArtifactSchema,
  TurnChangeSchema,
  ObservedArtifactSchema,
  RouteArtifactSchema,
  CostSchema,
  FileChangeFactsSchema,
  ProjectSummarySchema,
  ProvenanceLinkSchema,
  RemoteConnectionSchema,
  TaskSummarySchema,
  RunSummarySchema,
  SessionSummarySchema,
  WorkbenchCapabilitiesSchema,
  更新状态Schema,
} from "./entities.js"
import { SessionSnapshotSchema } from "./events.js"
import { SessionPermissionSchema } from './permissions.js'
import {PlanningContractSelectionSchema,PlanningSourceStateSchema} from './planning-contract-source.js'
import { SessionPlanSchema } from './planning.js'
import { 够长 } from "./search-match.js"

/**
 * 更新那六个操作共用的信封（规格 U1）：**完整状态 + 那个开关**。
 * 每个操作只回自己那一小片的话，界面得自己拼出「现在到底怎么了」，
 * 而那份拼法会与后端的算法慢慢分家。
 */
const 更新回执Schema = z
  .object({ 状态: 更新状态Schema, 自动检查: z.boolean() })
  .strict()

/** 桌面通知的回执（get / set 共用，2026-09-27）。形状照微信 / 飞书的通知开关，多 `lang` 与 `supported` */
const 桌面通知回执Schema = z
  .object({
    done: z.boolean(),
    error: z.boolean(),
    permission: z.boolean(),
    quietWhenFocused: z.boolean(),
    lang: z.enum(["zh", "en"]).optional(),
    supported: z.boolean(),
  })
  .strict()

/** 客户端不能请求无限结果——上限由服务端定，不由调用方定。 */
export const DEFAULT_PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 200

/**
 * 稳定的错误码，供客户端逻辑分支使用；`message` 只面向人，不参与判断。
 * 前九项中七项采自 Rho，另加两项本项目特有的：
 *   - `invalid_request` —— 请求不合 schema（Rho 在别处处理）
 *   - `conflict` —— 租约冲突（Rho 没有租约概念）
 */
export const ErrorCodeSchema = z.enum([
  "not_found",
  "invalid_request",
  "conflict",
  "internal_error",
  "unsupported_protocol_version",
  "page_size_exceeded",
  "invalid_cursor",
  "project_unavailable",
  "size_limit_exceeded",
])
export type ErrorCode = z.infer<typeof ErrorCodeSchema>

export const PageInfoSchema = z
  .object({
    after: z.string().min(1).optional(),
    before: z.string().min(1).optional(),
    hasMore: z.boolean(),
    /** 可选：有些查询算总数的代价过高，宁可不给也不给一个错的 */
    totalCount: z.int().min(0).optional(),
    pageSize: z.int().min(1).max(MAX_PAGE_SIZE),
  })
  .strict()
export type PageInfo = z.infer<typeof PageInfoSchema>

/** 成功信封。`ok` 是字面量 true，与错误信封构成可辨识联合。 */
export function WorkbenchSuccessSchema<T extends z.ZodType>(data: T) {
  return z
    .object({
      ok: z.literal(true),
      workbenchProtocolVersion: z.string().regex(/^\d+\.\d+$/),
      requestId: z.string().min(1).optional(),
      projectId: z.string().min(1).optional(),
      data,
      page: PageInfoSchema.optional(),
      warnings: z.array(z.string().min(1)).default([]),
    })
    .strict()
}

export const WorkbenchErrorSchema = z
  .object({
    ok: z.literal(false),
    workbenchProtocolVersion: z.string().regex(/^\d+\.\d+$/),
    requestId: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
    error: z
      .object({
        code: ErrorCodeSchema,
        message: z.string().trim().min(1),
        /** 必填：客户端要据此决定重试，缺省会逼它去猜 */
        retryable: z.boolean(),
        details: z.unknown().optional(),
      })
      .strict(),
  })
  .strict()
export type WorkbenchError = z.infer<typeof WorkbenchErrorSchema>

// ── 请求 schema ───────────────────────────────────────────────────────────

const Paged = z.object({
  pageSize: z.int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  after: z.string().min(1).optional(),
})

/** `@` 引用的文件名过滤规则（7.23）。**无效正则在两头都拒**：界面存之前验，服务端也验 */
const FileRuleSchema = z
  .object({
    kind: z.enum(["exact", "regex"]),
    pattern: z.string().min(1),
    caseSensitive: z.boolean().default(false),
  })
  .strict()
const AtFileSettingsSchema = z
  .object({
    /** 粘贴进来的 `@` 不算引用（默认开） */
    ignorePasted: z.boolean(),
    globalRules: z.array(FileRuleSchema),
    /** 只在请求给了 `workspace` 时有 */
    workspaceRules: z.array(FileRuleSchema).optional(),
  })
  .strict()

const Empty = z.object({}).strict()
const ByProject = z.object({ projectId: z.string().min(1) })

/** 写权持有者。与 ①-A 的 `Holder` 同构。 */
const HolderSchema = z.enum(["engine", "user"])

/** 从待发单上撤下来的一句话（2026-09-23）：交回界面的是**原文与原图**，与 `writeToSession` 收的同形 */
const 撤回的话 = z
  .object({
    text: z.string(),
    images: z
      .array(
        z.discriminatedUnion("from", [
          z.object({ from: z.literal("path"), path: z.string().min(1) }).strict(),
          z.object({ from: z.literal("bytes"), data: z.string().min(1), mimeType: z.string().min(1) }).strict(),
        ]),
      )
      .optional(),
  })
  .strict()

/* ── 定时任务的形状（7.19） ── */
const 时间HHmm = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
export const ScheduleSpecSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("once"), at: z.string().min(1).describe("ISO 日期（UTC 零点），或带 Z/时区偏移的 ISO 日期时间，例如 2026-12-01T08:00:00+08:00。timeZone 不能代替时刻中的偏移。"), timeZone: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("daily"), time: 时间HHmm, timeZone: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("weekly"), weekdays: z.array(z.enum(["MO", "TU", "WE", "TH", "FR", "SA", "SU"])).min(1), time: 时间HHmm, timeZone: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("interval"), everyMinutes: z.int().min(1), anchor: z.string().min(1).describe("ISO 日期（UTC 零点），或带 Z/时区偏移的 ISO 日期时间；不可省略日期时间中的时区。"), timeZone: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("monthly"), day: z.int().min(1).max(31), time: 时间HHmm, timeZone: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("everyDays"), everyDays: z.int().min(1), time: 时间HHmm, start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), timeZone: z.string().min(1) }).strict(),
])
/** 工具权限档（与设置里那两档同一口径）。定时任务的会话按它自己存的走 */
export const PermissionTierSchema = z.enum(["allow-all", "ask-risky", "deny-risky"])
export const ScheduleRunSchema = z
  .object({
    id: z.string(),
    scheduleId: z.string(),
    revision: z.int(),
    trigger: z.enum(["schedule", "manual"]),
    scheduledFor: z.string(),
    status: z.enum(["queued", "running", "succeeded", "failed", "skipped", "cancelled"]),
    sessionId: z.string().optional(),
    startedAt: z.string().optional(),
    finishedAt: z.string().optional(),
    summary: z.string().optional(),
    error: z.object({ code: z.string(), message: z.string() }).strict().optional(),
  })
  .strict()
export const ScheduleSummarySchema = z
  .object({
    id: z.string(),
    revision: z.int(),
    name: z.string(),
    prompt: z.string(),
    status: z.enum(["active", "paused"]),
    schedule: ScheduleSpecSchema,
    agentId: z.string(),
    workspace: z.string().optional(),
    connectionId: z.string().optional(),
    /** 服务器的名字（有 connectionId 时）；界面不该自己去查 */
    where: z.string(),
    permission: PermissionTierSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
    nextAt: z.string().optional(),
    lastRun: ScheduleRunSchema.optional(),
  })
  .strict()

// ── 操作注册表 ─────────────────────────────────────────────────────────────

export interface OperationDef {
  request: z.ZodType
  response: z.ZodType
  /** 是否改变**数据状态**（账本、配置、会话记录）。只读操作可在 `readOnly` 模式下放行。 */
  mutating: boolean
  /**
   * **有没有数据之外的副作用**（审查 debug F2）：起进程、连 SSH、拉起外部应用。
   * 它们 `mutating:false`（不改数据），但 readOnly 模式**同样该拦**——readOnly 的本意是
   * 「只看不动」，一个会连上服务器、起一个进程的操作不该被放进来。缺省 = 无副作用。
   */
  sideEffects?: boolean
}

/**
 * 操作清单原定在 Task 2.2 冻结（计划 §4 风险表：避免协议设计过度）。
 *
 * **2026-08-08 解冻一次，新增凭证的三个操作**。理由是作者首次启动桌面版时
 * 指出的真实缺陷：桌面应用的凭证应当在 app 里设置，而当时没有任何操作能做到
 * ——冻结是为了防范围蔓延，不是为了拒绝必要的补漏。协议版本随之 1.0 → 1.1。
 */
/** 非负整数。与 entities.ts 里那个同一个意思——token 计数一律走它 */
const NonNegInt = z.int().min(0)

/** 首启向导：一条本机解释器候选（7.29）。`problem` 只在起不来时有；超时写「8 秒没应答」 */
export const InterpreterCandidateSchema = z
  .object({
    path: z.string().min(1),
    source: z.enum(["settings", "PATH", "kernelspec", "common"]),
    version: z.string().optional(),
    kernelPackage: z.enum(["present", "missing", "unknown"]),
    problem: z.string().optional(),
  })
  .strict()
export type InterpreterCandidate = z.infer<typeof InterpreterCandidateSchema>

export const OPERATIONS = {
  ...localToolOperations,
  ...artifactHistoryOperations,
  listBots: {
    request: z.object({ includeArchived: z.boolean().optional() }).strict(),
    response: z.object({ bots: z.array(BotProfileSchema) }).strict(),
    mutating: false,
  },
  createBot: {
    request: BotCreateSchema,
    response: z.object({ bot: BotProfileSchema }).strict(),
    mutating: true,
  },
  updateBot: {
    request: z.object({ botId: z.string().min(1), patch: BotUpdateSchema }).strict(),
    response: z.object({ bot: BotProfileSchema }).strict(),
    mutating: true,
  },
  archiveBot: {
    request: z.object({ botId: z.string().min(1) }).strict(),
    response: z.object({ bot: BotProfileSchema }).strict(),
    mutating: true,
  },
  openBotConversation: {
    request: z.object({ botId: z.string().min(1), ownerSessionId: z.string().min(1), newConversation: z.boolean().optional() }).strict(),
    response: z.object({ session: SessionSummarySchema }).strict(),
    mutating: true,
    sideEffects: true,
  },
  listBotSessions: {
    request: z.object({ botId: z.string().min(1), ownerSessionId: z.string().min(1) }).strict(),
    response: z.object({ sessions: z.array(SessionSummarySchema) }).strict(),
    mutating: false,
  },
  dispatchBotTask: {
    request: z.object({ requestId: z.string().min(1), ownerSessionId: z.string().min(1), botId: z.string().min(1), instruction: z.string().trim().min(1).max(100000) }).strict(),
    response: z.object({ teamId: z.string().min(1), taskId: z.string().min(1), memberSessionId: z.string().min(1).optional() }).strict(),
    mutating: true,
    sideEffects: true,
  },
  stopBotTask: {
    request: z.object({ ownerSessionId: z.string().min(1), teamId: z.string().min(1), taskId: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(), mutating: true, sideEffects: true,
  },
  messageBotTask: {
    request: z.object({ ownerSessionId: z.string().min(1), teamId: z.string().min(1), taskId: z.string().min(1), instruction: z.string().trim().min(1).max(100000) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(), mutating: true, sideEffects: true,
  },
  messageBotTeam: {
    request: z.object({ ownerSessionId: z.string().min(1), teamId: z.string().min(1), requestId: z.string().min(1).max(200), message: z.string().trim().min(1).max(16000), toBotId: z.string().min(1).optional() }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(), mutating: true, sideEffects: true,
  },
  openBotTask: {
    request: z.object({ ownerSessionId: z.string().min(1), teamId: z.string().min(1), taskId: z.string().min(1) }).strict(),
    response: z.object({ session: SessionSummarySchema }).strict(), mutating: true, sideEffects: true,
  },
  openBotMember: {
    request: z.object({ ownerSessionId: z.string().min(1), teamId: z.string().min(1), botId: z.string().min(1) }).strict(),
    response: z.object({ session: SessionSummarySchema }).strict(), mutating: true, sideEffects: true,
  },
  // ── 只读 ──
  getCapabilities: {
    request: Empty,
    response: WorkbenchCapabilitiesSchema,
    mutating: false,
  },
  projectFolderIssues: {
    request: z.object({}).strict(),
    response: z.array(z.object({
      path: z.string(), connectionId: z.string().optional(),
      reason: z.enum(["missing","inaccessible","offline","history"]),
    }).strict()),
    mutating: false,
  },
  relocateProjectFolder: {
    request: z.object({
      path: z.string().min(1), destination: z.string().min(1),
      connectionId: z.string().min(1).optional(),
    }).strict(),
    response: z.object({path:z.string()}).strict(),
    mutating: true,
  },
  projectHistoryFiles: {
    request: z.object({ sessionId: z.string().min(1), path: z.string().optional() }).strict(),
    response: z.object({ paths: z.array(z.string()), preview: FileContentSchema.optional() }).strict(),
    mutating: false,
  },
  listProjects: {
    request: Paged,
    response: z.array(ProjectSummarySchema),
    mutating: false,
  },
  /**
   * **把一个文件夹认成项目**（2026-08-19）。
   *
   * 作者：*「我在选择文件夹后，立刻进入项目，文件tree也转入。」*
   *
   * ## 为什么此前没有这个操作
   *
   * 项目一直是**顺手建出来的**——`createTask({workspace})` 里一句
   * `projects.open(workspace)`。也就是说「这个文件夹是我的项目」这件事，
   * 只能通过「开一段对话」来表达。
   *
   * 而空态那一屏选完文件夹之后，人最自然的下一步是**先看看里面有什么**：
   * 那要文件树指过去，而本地列目录**必须给 projectId**
   * （路径是相对工作区的，绝对路径会被守卫拒掉）。
   * 于是「树跟着走」与「进项目」在这一层是同一件事，拆不开。
   *
   * ## 它不建任何会话
   *
   * **「开口那一刻才建」那条决定管的是任务/会话，不是项目。**
   * 这个操作只回答「这个文件夹对应哪个项目」，侧栏上不会多出任何一行——
   * 那一列是由任务分组出来的，**一个没有任务的项目在界面上根本不出现**。
   *
   * **幂等**：同一个文件夹永远命中同一条记录（`ProjectManager.open` 的既有语义），
   * 所以选错了再选一次不会堆积。
   */
  openProject: {
    request: z.object({ workspace: z.string().min(1) }).strict(),
    response: ProjectSummarySchema,
    mutating: true,
  },

  createProject: {
    request: z.object({
      parentDirectory: z.string().min(1),
      name: z.string().trim().refine(validProjectFolderName, '项目名称必须是有效的单个文件夹名称'),
      description: z.string().trim().max(4000).optional(),
      scienceLayout: z.boolean().optional(),
      agentContext: z.string().trim().max(32000).optional(),
    }).strict(),
    response: ProjectSummarySchema,
    mutating: true,
  },
  updateProject: {
    request: z.object({
      projectId: z.string().min(1), name: z.string().trim().min(1).max(120).optional(),
      description: z.string().trim().max(4000).optional(), favorite: z.boolean().optional(),
    }).strict(),
    response: ProjectSummarySchema,
    mutating: true,
  },

  listSessions: {
    request: ByProject.merge(Paged),
    response: z.array(SessionSummarySchema),
    mutating: false,
  },
  listRuns: {
    request: ByProject.merge(Paged).extend({
      sessionId: z.string().min(1).optional(),
    }),
    response: z.array(RunSummarySchema),
    mutating: false,
  },
  getRun: {
    request: z.object({ runId: z.string().min(1) }),
    response: RunSummarySchema.and(
      z.object({
        fileChanges: FileChangeFactsSchema.optional(),
        cost: CostSchema.optional(),
      }),
    ),
    mutating: false,
  },
  getProvenance: {
    request: z.object({ resourceId: z.string().min(1) }),
    response: ProvenanceLinkSchema,
    mutating: false,
  },
  /**
   * 本会话的产物清单（spec 2026-08-26-产物 §3）。**只读、无副作用**。
   * `unknown` 是 `filesCreated` 缺省的那几次工具调用——界面必须把它数出来说
   * 「另有 N 次运行产出未知」，不许把「不知道」画成「没有」。
   */
  checkTaskArtifact:{
    request:z.object({sessionId:z.string().min(1),artifact:TaskArtifactSchema}).strict(),
    response:TaskArtifactCheckSchema,
    mutating:false,
  },
  readTurnDiff: {
    request: z.object({ sessionId: z.string().min(1), toolCallId: z.string().min(1), path: z.string().min(1) }).strict(),
    response: z.object({ diff: z.string().optional() }).strict(),
    mutating: false,
  },
  listArtifacts: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    response: z
      .object({
        offlineResults: z.array(z.string()).optional(),
        hasProjectAnalysis: z.boolean().optional(),
        analysisSteps: z.array(z.object({
          execution:z.string(), title:z.string(), method:z.string().max(240).optional(), summary:z.string(), failed:z.boolean(), attempts:NonNegInt,
          tool:z.string().optional(), latestTool:z.string().optional(), run:z.string().optional(), latestRun:z.string().optional(),
          script:z.string().optional(), version:z.string().optional(), outputs:z.array(z.string()),
          dependencies:z.array(z.string()), stale:z.boolean(),
          canInterpret:z.boolean().optional(),
          reading:z.object({model:z.string(), interpretation:z.string(), conclusion:z.string(), limitations:z.string()}).strict().optional(),
        }).strict()).optional(),
        artifacts: z.array(ArtifactSchema),
        changes: z.array(TurnChangeSchema).optional(),
        taskArtifacts:z.array(TaskArtifactSchema).optional(),
        taskArtifactsIssue:z.string().max(1000).optional(),
        observedArtifacts: z.array(ObservedArtifactSchema).optional(),
        routeArtifacts: z.array(RouteArtifactSchema).optional(),
        unknown: z.array(z.object({ runId: z.string().min(1), toolCallId: z.string().min(1).optional() }).strict()),
      })
      .strict(),
    mutating: false,
  },
  /**
   * 配置里声明了哪些 agent 与 endpoint。
   *
   * **界面要列出可选 agent 才能让用户新建会话**——此前没有这个操作，
   * 界面只能硬编码猜，而那意味着「新建会话」这个主动作根本做不出来。
   * **不回传任何凭证**，只回传「配置里有没有写死 key」这个布尔。
   */
  getProviders: {
    request: Empty,
    response: z.object({
      agents: z.array(
        z.object({
          agentId: z.string(),
          kind: z.enum([
            "native",
            "pty",
            /**
             * 外部 CLI 的 headless 模式（①-C）。**与 `pty` 是两件事**：
             * `pty` 是字节流终端，`cli` 拿到的是结构化事件——界面正靠这个判别式
             * 决定画对话还是画终端。
             */
            "cli",
            /**
             * Jupyter 内核（②-A · K4）。**与前三种都不同**：
             * 它的输出是**结构化条目**（图/表/报错各是一种东西），
             * 不是文本流也不是字节流——界面据此画结构化 Console 而不是终端。
             *
             * Rho 明令禁止用 xterm.js 做 REPL，理由不是审美：
             * **ANSI 字节流里的输出不可查询、不可溯源、不可审计。**
             */
            "kernel",
            /** ACP agent（2026-08-16）。**它会主动问权限**，界面据此多画权限卡 */
            "acp",
          ]),
          /** native：pi 的 provider id */
          provider: z.string().optional(),
          model: z.string().optional(),
          command: z.string().optional(),
          /** ACP 命令及参数的指纹，用于配置变更后的目录缓存失效。 */
          catalogKey: z.string().optional(),
          /**
           * cli：这个 agent 能选哪些模型（**由配置声明**，Spike H）。
           * 两个外部 CLI 都没有「列出可选项」的接口，所以只能问配置。
           * **缺省 = 没声明**，那时界面不显示模型选择器——不假装有得选。
           */
          models: z.array(z.string()).optional(),
          /**
           * acp：它把手借给客户端吗（T3）。界面据此决定远端建会话列不列它。
           * **只有 acp 有这个字段**——native 不用标（总能上），别的总不能。
           */
          remoteCapable: z.boolean().optional(),
        }),
      ),
      /**
       * **本配置实际用到的 provider**，不是 pi 内置的全部 39 个。
       * 设置界面该问的是「你声明要用的这些，凭证配了吗」。
       */
      providers: z.array(
        z.object({
          providerId: z.string(),
          /** **配置里声明过的 agent 各自用了哪个模型。** 凭证界面看这一份 */
          models: z.array(z.string()),
          /**
           * **该 provider 在模型目录里真正有哪些模型**（①-B″ · U2）。
           *
           * 与上面那一份**语义不同，不能合并**：一个回答「你要用哪些」，
           * 一个回答「你能用哪些」。模型选择器问的是后者。
           *
           * **缺省 = 不知道**（后端没接模型目录端口），与「空数组」
           * （确认该 provider 一个模型都没有）是两回事。
           */
          available: z.array(z.string()).optional(),
          /**
           * 这家服务的**显示名**：`deepseek` → `DeepSeek`（2026-08-11）。
           *
           * 作者：*「ds-chat 我感觉不如直接叫 DeepSeek。」*
           * `ds-chat` 是配置里的一个键——**我们的内部标识，不是这家服务的名字**。
           *
           * **来自 pi 的 provider 表，不是一份手打的对照表**；
           * **缺省 = pi 没给**，界面退回用 id，不在这里编一个。
           */
          name: z.string().optional(),
        }),
      ),
      /**
       * **填了 key / 写了连接、却建不出 agent 的那些**（B8，2026-09-01）。
       *
       * 「配了凭证的 provider 自动就有一个同名 agent」有一个前提：目录里挑得出它的模型。
       * 挑不出（目录里没这家 / 目录读炸了）时此前是静默跳过——全新用户填了个好 key，
       * 向导写着「已填」，进去却空空如也，哪儿都没一句话。理由必须从这里端出去：
       * 向导与设置屏保存 key 之后重取的正是这一份。
       *
       * 缺省 = 后端没算过（没接模型目录端口那种装配）；空数组 = 算过了，都能用。
       */
      unusable: z
        .array(
          z
            .object({
              providerId: z.string().min(1),
              /** 渲染好的中文——旧读者、日志、测试看这个 */
              reason: z.string().min(1),
              /** 同一句话的 msgid 与 args，界面按当前语言 `tf` 一遍（B15，2026-09-01）。可选：老后端不给也解析得了 */
              i18n: FaultI18nSchema.optional(),
              /**
               * 「没能判定」而不是「用不了」（B9，2026-09-01）：填 key 时那一次验证超时、连不上、5xx 或认不出。
               * 界面照样把话摆出来，但**不拦**「开始使用」——拦了等于把断网的人锁在门外。不给 = 拦。
               */
              soft: z.boolean().optional(),
              /**
               * 这条话在说什么（2026-09-01 终审）：`catalog` = 目录里挑不出模型（B8），`key` = 填 key 那一次验证的结果（B9）。
               * 向导给 B8 的话套一层「已保存，但还建不出可用的模型」；B9 的话本身就是整句，套了就是 provider 名出现两次、
               * 还把「key 错了」说成「目录没模型」。可选：老后端不给 = 按 B8 那样套。
               */
              kind: z.enum(["catalog", "key"]).optional(),
            })
            .strict(),
        )
        .optional(),
    }),
    mutating: false,
  },

  /**
   * 已配置凭证的 endpoint 清单。**只返回 id，绝不返回凭证本身**——
   * 界面只需要知道「配没配」，不需要知道「是什么」。
   */
  listCredentials: {
    request: Empty,
    response: z.object({
      configured: z.array(z.string()),
      /** 当前是否由系统安全存储加密。false 时界面须提示用户；缺省 = 还没问过钥匙串（2026-08-28：问它会卡主线程，只在存 key 时问） */
      encrypted: z.boolean().optional(),
      /** 文件里有、但解不开的 provider——界面要说「需要重新填写」（2026-08-28：未签名包每次更新都会让上一版的 key 解不开） */
      broken: z.array(z.string()).optional(),
      /** false = 还没进过钥匙串核验，`configured` 里可能混着解不开的、`broken` 是空的——界面过几秒再问；缺省当 true */
      verified: z.boolean().optional(),
    }),
    mutating: false,
  },

  /**
   * 订阅会话事件（协议 1.3）。
   *
   * **归为只读**：它不改变会话，只是开始看。服务端内部会记下订阅者，
   * 但那是传输层的簿记，不是被观察对象的状态变化——
   * 若判为 mutating，`readOnly` 模式下界面就连回读都做不了，那毫无道理。
   *
   * **2.0 起不再有 `fromSeq`**：订阅一律给全量快照。断线重连、revision 跳号，
   * 处理方式都是同一个——再要一次快照。少一个参数就少一条要对齐的规则。
   */
  subscribeSession: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    response: SessionSnapshotSchema,
    mutating: false,
    // 会拉起会话进程 + 远端 SSH 连接(审查 debug F2):不改数据,但有副作用,readOnly 该拦
    sideEffects: true,
  },
  unsubscribeSession: {
    request: z.object({ sessionId: z.string().min(1) }),
    response: Empty,
    mutating: false,
  },
  /**
   * 打开一段子 agent 的转录（2026-09-27，spec §2.2 / §2.4）。**本次运行里跑过的直接订阅；没有就读盘建起来再订阅**
   * （`<会话目录>/subagents/<调用>/<序号>/`：`meta.json` + `transcript/` 里的 pi 会话文件）。退订复用 `unsubscribeSession`。
   * 找不到是 `not_found`——不回一份空快照：空的会被读成「它什么都没做」。
   */
  getRunOverview: {
    request: z.object({sessionId:z.string().min(1)}).strict(),
    response: RunOverviewSchema,
    mutating:false,
  },
  getToolRecord:{request:ToolRecordRequestSchema,response:ToolRecordResponseSchema,mutating:false},
  setRunBudget:{
    request:z.object({sessionId:z.string().min(1),expectedRevision:z.number().int().nonnegative(),limits:RunBudgetLimitsSchema}).strict(),
    response:RunBudgetSchema,
    mutating:true,
  },
  openSubagent: {
    request: z.object({ transcriptId: z.string().min(1) }).strict(),
    response: SessionSnapshotSchema,
    mutating: false,
    // 可能读盘、在中枢里建一段子转录：不改数据，但有副作用（与 subscribeSession 同一口径）
    sideEffects: true,
  },


  // ── 可写 ──

  /**
   * 开一个**终端**（2026-08-11）。
   *
   * 作者最早提终端时就说清了两种情况：*「这个终端的路径，应该是项目文件夹的路径
   * （如果选择开启新项目的话），如果没有选择的话，那么终端就在家目录下。」*
   *
   * ## 为什么不是「`createSession` 加一个 cwd 参数」
   *
   * **那等于把「shell 在哪儿开」的决定权交给渲染进程。** 终端里敲什么由人决定，
   * 但**从哪个目录开始**是一条边界——它决定了 `rm -rf .` 会删掉谁。
   * 所以路径由服务端定：给了项目就用项目的工作区，没给就用家目录。
   */
  createTerminalSession: {
    request: z
      .object({
        agentId: z.string().min(1),
        /** 在哪个项目里开。**不给 = 没有打开项目**，那时开在家目录 */
        projectId: z.string().min(1).optional(),
        ownerSessionId: z.string().min(1).optional(),
        /** A standalone SSH tab. Never combine a new target with an existing owner. */
        connectionId: z.string().min(1).optional(),
        remoteProjectPath: remoteProjectPath.optional(),
      })
      .strict()
      .refine(x => x.connectionId ? !x.ownerSessionId && !x.projectId : !x.remoteProjectPath),
    response: SessionSummarySchema,
    mutating: true,
  },

  getTerminalAgentQuotes: {
    request: z.object({ terminalId: z.string().min(1), afterRevision: z.number().int().nonnegative().optional() }).strict(),
    response: TerminalQuotesSchema, mutating: false,
  },
  updateTerminalAgentQuotes: {
    request: TerminalQuoteUpdateSchema, response: TerminalQuotesSchema, mutating: true,
  },
  getTerminalAgentAttachments: {
    request: z.object({ terminalId: z.string().min(1), afterRevision: z.number().int().nonnegative().optional() }).strict(),
    response: TerminalAttachmentsSchema, mutating: false,
  },
  updateTerminalAgentAttachments: {
    request: TerminalAttachmentUpdateSchema, response: TerminalAttachmentsSchema, mutating: true,
  },
  getTerminalAgentImage: {
    request: z.object({ terminalId: z.string().min(1), imageId: z.uuid() }).strict(),
    response: z.object({ id: z.uuid(), name: z.string(), thumbnail: z.string().startsWith('data:image/'), dataUrl: z.string().startsWith('data:image/') }).strict(), mutating: false,
  },
  getTerminalAgentMode: {
    request: z.object({ terminalId: z.string().min(1) }).strict(),
    response: TerminalAgentStateSchema,
    mutating: false,
  },
  listTerminalAgentHistory: {
    request: z.object({ terminalId: z.string().min(1) }).strict(),
    // Resolves the live Shell directory through an explicit, bounded prompt probe.
    response: z.array(TerminalHistoryEntrySchema), mutating: true,
  },
  setTerminalAgentMode: {
    request: z.object({ terminalId: z.string().min(1), mode: z.enum(['normal', 'dawn']), resumeSessionId: z.string().min(1).max(100).optional() }).strict(),
    response: TerminalAgentStateSchema,
    mutating: true,
  },
  selectTerminal: {
    request: z.object({ terminalId: z.string().min(1) }).strict(),
    response: Empty, mutating: true,
  },

  getTerminalControl: {
    request: z.object({ terminalId: z.string().min(1) }).strict(),
    response: TerminalControlSchema,
    mutating: false,
  },
  sendTerminalPrompt: {
    request: z.object({ terminalId: z.string().min(1), ownerSessionId: z.string().min(1), text: z.string().trim().min(1).max(32_000) }).strict(),
    response: Empty,
    mutating: true,
  },
  setTerminalControl: {
    request: z.object({ terminalId: z.string().min(1), ownerSessionId: z.string().min(1).optional(), enabled: z.boolean(), mode: TerminalModeSchema.optional() }).strict(),
    response: TerminalControlSchema,
    mutating: true,
  },
  resizeTerminal: {
    request: z.object({ terminalId: z.string().min(1), cols: z.number().int().min(2).max(500), rows: z.number().int().min(2).max(200) }).strict(),
    response: Empty,
    mutating: true,
  },
  interruptTerminal: {
    request: z.object({ terminalId: z.string().min(1), ownerSessionId: z.string().min(1) }).strict(),
    response: TerminalControlSchema,
    mutating: true,
  },

  /**
   * 全部临时会话（2026-08-11）。**跨项目**——每个临时会话自带一个项目，
   * 所以按项目一个个问会变成 N 次调用。
   */
  listTemporarySessions: {
    request: Empty,
    response: z.array(SessionSummarySchema),
    mutating: false,
  },

  /**
   * ── 远端连接（②-B · R3/R4）─────────────────────────────────────────
   *
   * 作者要的形状：*「左边搞一个固定的『远端连接』，可以增加分组，
   * 分组里面是 ssh 的服务器，类似 XTerminal 的那种登陆效果。」*
   */

  /**
   * ── 任务（T1，2026-08-12）────────────────────────────────────────
   *
   * **旧的 project / session 操作原样保留。** 界面与后端不该在同一次升级里
   * 同时换——那样一旦哪一边出错，就分不清是谁的问题。
   * 摘掉旧操作是 T4 的事。
   */

  listTasks: {
    request: Empty,
    response: z.array(TaskSummarySchema),
    mutating: false,
  },

  /**
   * 新建一个任务。**路径可以不给**——不给就是一段普通对话。
   *
   * 这正是作者要的那个动作：*「新建任务」*，而工作路径**事后也能设**
   * （见 `setTaskWorkspace`）——先聊起来，需要落到某个目录再落。
   */
  createTask: {
    request: z
      .object({
        agentId: z.string().min(1),
        workspace: z.string().min(1).optional(),
        connectionId: z.string().min(1).optional(),
        remoteProjectPath: remoteProjectPath.optional(),
        /** 从已有 native 会话分叉；新会话继续使用同一 agent 与运行环境 */
        contextFromSessionId: z.string().min(1).optional(),
        /** Inclusive, validated against the source's active transcript. */
        contextThroughEntryId: z.string().min(1).optional(),
      })
      .strict()
      .refine(x => !x.remoteProjectPath || !!x.connectionId && !x.workspace && !x.contextFromSessionId)
      .refine(x => !x.contextThroughEntryId || !!x.contextFromSessionId),
    response: TaskSummarySchema,
    mutating: true,
  },

  /**
   * 给任务设工作路径，或**取消设置**。
   *
   * `workspace` 不给 = 取消 = 退回普通对话。**那是一个明确的动作**，
   * 不是「忘了填」——所以它写得进去。
   */
  setTaskWorkspace: {
    request: z
      .object({ taskId: z.string().min(1), workspace: z.string().min(1).optional() })
      .strict(),
    response: TaskSummarySchema,
    mutating: true,
  },

  /**
   * 删掉一个任务（4.9，2026-08-12）。
   *
   * **按 taskId 删，不按 sessionId。** 作者报的：*「我看现在还有一些历史遗留的
   * 对话……因为我现在无法删除。」*
   *
   * 根因是界面手上只有「当前项目 + 临时」两拨会话摘要，而迁移过来的任务
   * 指向的会话在别的项目里——**查不到摘要，那一行就没有删除键**。
   * 让删除只需要 taskId，界面就不必先认识那段会话：
   * **服务端本来就知道它挂在哪。**
   *
   * 与 `deleteSession` 同一套后果（停进程、删记录、**账本不动**），
   * 不是第二份实现——它内部走的就是那一条。
   */
  deleteTask: {
    request: z.object({ taskId: z.string().min(1) }).strict(),
    /** 还剩多少条账本。**一句「已删除」会让人以为历史也没了**，而它没有 */
    response: z.object({ ledgerKept: z.int().nonnegative() }).strict(),
    mutating: true,
  },

  /**
   * 这个工作区里有哪些**技能**（4.10，2026-08-12）。
   *
   * 技能 = `.dawn/agents/*.md` 里的子 agent 定义——**它本来就能跑**
   * （`src/subagent/` 有加载器与执行器），此前只是界面上看不见。
   *
   * **读不进来的文件也要端出来**（`problems`）：一个格式写错的定义
   * 静静地不出现，人只会以为「我写的技能没生效」而找不到原因（规格 7.5）。
   */
  /**
   * MCP 名单与状态（协议 5.7，2026-08-15）。
   *
   * **一次回清楚三件事**：配了哪几台、每台此刻连没连上、连不上是为什么。
   * 分三个操作去问的话，界面上会出现「配着但不知道状态」的中间态——
   * 而那正是「看起来能用其实不能用」的来源。
   */
  listMcpServers: {
    /** 按项目问：项目级 `.dawn/mcp.yaml` 会追加几台 */
    request: z.object({ projectId: z.string().min(1).optional() }).strict(),
    response: z
      .object({
        servers: z.array(
          z
            .object({
              name: z.string().min(1),
              /**
               * 起它的命令。**只有本机那种有**（2026-08-19 起可缺席）——
               * 远端那种已经跑在别处，我们连它的进程都看不见。
               */
              command: z.string().min(1).optional(),
              args: z.array(z.string()),
              /**
               * 连过去的地址。**只有远端那种有**（2026-08-19）。
               * 它与 `command` **恰好一个有一个没有**——界面据此知道该显示哪一样。
               */
              url: z.string().min(1).optional(),
              /** 走哪种传输。`http` = streamable HTTP（新），`sse` = 老那套 */
              transport: z.enum(["http", "sse"]).optional(),
              /**
               * 它要哪些密钥。**只有名字**——值在钥匙串里，永不回传。
               *
               * 本机那种是**环境变量名**，远端那种是**请求头名**
               * （`Authorization` 这类）。两者纪律相同，所以共用这一格：
               * 分成两格的话，「还差哪个没填」就要在界面上判断两次。
               */
              env: z.array(z.string()),
              /** 哪几个还没填。**界面据此说「还差 PGURL」**，不是笼统一句没配好 */
              missingSecrets: z.array(z.string()),
              cwd: z.string().min(1).optional(),
              /** 这台是全局配的还是某个项目带的。**界面要能说清楚** */
              from: z.enum(["global", "project"]),
              /** 本机的两个开关。**它们不在配置里**——见 `config/schema.ts` 的说明 */
              trusted: z.boolean(),
              off: z.boolean(),
              /** 身份指纹(审查 debug G6):命令/地址的短哈希,拨信任时带回给 `setMcpFlag`,好按「名字+指纹」记 */
              fingerprint: z.string().optional(),
              /**
               * 此刻的状态。**`unknown` 是「还没试过」**，
               * 与「试过、连不上」是两回事——后者一定带 `error`。
               */
              state: z.enum(["unknown", "ready", "failed"]),
              /** 连不上的原因。**`failed` 时必须有**——不带原因的失败等于没报 */
              error: z.string().optional(),
              /** 连上了才有：它提供哪些工具 */
              tools: z.array(z.object({ name: z.string(), description: z.string() }).strict()),
            })
            .strict(),
        ),
        /** 名单本身的问题（重名、项目文件读不出来）。**不静默跳过** */
        problems: z.array(z.string()),
        /** 全局名单写在哪份文件里。**界面要能把这个路径说出来** */
        configPath: z.string().optional(),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 现在就连一次，把工具列出来（协议 5.7）。
   *
   * **配完必须能当场验一次**：不能验的话，人只能回到对话里试一句，
   * 试不出来又分不清是「没配对」还是「模型没想用它」。
   */
  testMcpServer: {
    request: z.object({ name: z.string().min(1), projectId: z.string().min(1).optional() }).strict(),
    response: z
      .object({
        ok: z.boolean(),
        /** 失败原因。**`ok: false` 时必须有** */
        error: z.string().optional(),
        tools: z.array(z.object({ name: z.string(), description: z.string() }).strict()),
      })
      .strict(),
    mutating: false,
    sideEffects: true, // 起 MCP 服务器进程试连(审查 debug F2)
  },

  /**
   * 加一台 MCP 服务器（协议 5.8，2026-08-15）。
   *
   * **收的是 JSON 文本，不是拆好的字段。** 每台服务器的 README 给的都是
   * Claude Desktop 的那段 JSON；让人照着填五个格子既慢又容易抄漏一个引号。
   * 解析在服务端做——**密钥的值在那里就被丢掉了**，永远不进配置文件。
   *
   * `name` 可选：JSON 里带名字就用它的，没有才要求另填。
   */
  saveMcpServer: {
    request: z
      .object({
        /** 从文档里复制的那一段。**连着大括号一起** */
        json: z.string().min(1),
        /** 覆盖 JSON 里的名字，或者在 JSON 没有名字时补上 */
        name: z.string().min(1).optional(),
      })
      .strict(),
    response: z
      .object({
        name: z.string().min(1),
        /** 它要哪些密钥。**界面据此立刻催人去填**——不填就连不上 */
        needsSecrets: z.array(z.string()),
      })
      .strict(),
    mutating: true,
  },

  /**
   * 删一台（协议 5.8）。**只删全局那份配置里的**——
   * 项目级 `.dawn/mcp.yaml` 属于那个仓库，不该由这里改。
   */
  removeMcpServer: {
    request: z.object({ name: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },

  /**
   * 视觉服务的三个操作（协议 7.12，2026-08-20）。
   *
   * 作者：*「给 deepseek 添加一个视觉……做一个选择框，是否添加视觉，
   * 选择之后才能调用。」* 全局一份，谁的目录里没声明收图谁用。
   * 设计定案见 `specs/2026-08-20-视觉服务-design.md`。
   */
  getVision: {
    request: z.object({}).strict(),
    response: z
      .object({
        enabled: z.boolean(),
        api: z.string(),
        baseUrl: z.string().optional(),
        model: z.string().optional(),
        /** 只说配没配过，**永不回显**（与 provider / MCP 同一条纪律） */
        hasSecret: z.boolean(),
        /**
         * 勾了、且三样都齐 = 就绪。**缺失不等于能用**：
         * `enabled: true` 但缺地址/模型/密钥时它是 false，界面写清缺哪样。
         */
        ready: z.boolean(),
      })
      .strict(),
    mutating: false,
  },

  saveVision: {
    request: z
      .object({
        enabled: z.boolean(),
        baseUrl: z.string().optional(),
        model: z.string().optional(),
        /** 留空 = 不改动已存的那份；给了就换。**只进钥匙串，不进文件** */
        secret: z.string().optional(),
      })
      .strict(),
    response: z.object({ ready: z.boolean() }).strict(),
    mutating: true,
  },

  /**
   * 「测试视觉模型」：发一张内置的诊断小图**真调一次**，成败原样回。
   * 与 MCP 的 `testMcpServer` 同一个理由：填完配置不试一发，
   * 第一次失败会发生在正经干活的时候。
   */
  testVision: {
    request: z.object({}).strict(),
    response: z
      .object({
        ok: z.boolean(),
        /** 成功时是端点回的描述（截断过要说明），失败时是原样的错误 */
        text: z.string(),
      })
      .strict(),
    /** 只发一次诊断调用，不改任何状态——但它出网，界面别在轮询里调它 */
    mutating: false,
  },

  /**
   * 「测试」：**用填着、还没保存的 key 真发一次**（协议 8.7，2026-09-28 作者要的：*「添加模型的时候，应该有一个测试按钮，测试 API 是否是通的」*）。
   *
   * 与保存后那次自动验证（B9，`setCredential` 里）同一句话、同一个 1 token、同一套归类——只是 key 不落盘：
   * pi 认识的那几家走运行时的 `apiKey` 覆盖；自定义端点还没进运行时，照表单现拼一个模型直接发。
   * 自定义端点给 `baseUrl`（`api` 缺省 `openai-completions`）与 `model`；pi 认识的不给 `model` 时挑目录里第一个——与造 agent 时挑的是同一个。
   */
  testProviderKey: {
    request: z
      .object({
        providerId: z.string().min(1),
        secret: z.string().min(1),
        baseUrl: z.string().min(1).optional(),
        api: z.string().min(1).optional(),
        model: z.string().min(1).optional(),
      })
      .strict(),
    response: z.discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), model: z.string().min(1), ms: z.int().min(0) }).strict(),
      z
        .object({
          ok: z.literal(false),
          /** 「没能判定」（超时、连不上、5xx、认不出）而不是「key 不对」——界面用中性色，不说成错误 */
          soft: z.boolean(),
          /** 渲染好的中文 */
          message: z.string().min(1),
          /** 同一句话的 msgid 与 args，界面按当前语言 `tf` */
          i18n: FaultI18nSchema.optional(),
        })
        .strict(),
    ]),
    /** 出网、不改任何状态——界面别在轮询里调它 */
    mutating: false,
  },

  /**
   * 加一个 ACP 适配器（2026-08-19）。
   *
   * 作者：*「你现在要在选择模型的地方加上我们之前开发 ACP 的东西，
   * 否则岂不是白开发了。」*
   *
   * ACP 那一整套 2026-08-16 就做完了——runtime、权限卡、模型旁边那个
   * ACP 标记。**但默认配置里一个 acp agent 都没有，界面上也没有任何地方能加**，
   * 于是那些代码对使用者而言等于不存在。这一条就是缺的那个入口。
   *
   * **它没有 provider / model**：ACP 的模型由适配器自己广播，
   * 我们只知道「用哪条命令把它拉起来」。
   */
  addAcpAgent: {
    request: z
      .object({
        /** 在配置里叫什么。小写字母、数字、连字符 */
        agentId: z.string().min(1),
        /** 适配器的可执行文件。**不是 `claude` / `codex` 本身** */
        command: z.string().min(1),
        args: z.array(z.string()).default([]),
        /** 它把手借给客户端吗——远端会话只能用这样的（schema 里那段）。缺省假 */
        remoteCapable: z.boolean().optional(),
      })
      .strict(),
    response: z.object({ agentId: z.string().min(1) }).strict(),
    mutating: true,
  },

  /**
   * 删一个 agent（2026-08-19）。
   *
   * **加得进去就得删得掉。** 「只能加不能删」意味着加错一次之后，
   * 人又得回去打开那个 yaml——而「不必打开那个 yaml」正是
   * `config/writer.ts` 存在的全部理由。
   *
   * **最后一个不给删**（后端会说清楚）：`agents:` 空了应用下次起不来。
   */
  removeAgent: {
    request: z.object({ agentId: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },

  /* ── 提示词增强（协议 7.15，2026-08-21） ──────────────────────────
   * 设计：`docs/superpowers/specs/2026-08-21-提示词增强-design.md`。
   * 用这段会话此刻的模型另起一问把草稿改写，不进转录不进账本。
   */
  /** Optional ghost text; never submits a message. Native sessions only. */
  suggestNextPrompt: {
    request: z.object({ sessionId: z.string().min(1), turnId: z.string().min(1) }).strict(),
    response: z.object({ text: z.string().max(120) }).strict(),
    mutating: true,
  },
  enhancePrompt: {
    request: z
      .object({
        text: z.string().min(1),
        mode: z.enum(["basic", "standard", "expert"]),
        /** 有会话就用它的模型与对话历史；没有（空态屏）就用配置里第一个 native */
        sessionId: z.string().min(1).optional(),
        /** 取消用的把手；界面自己造 */
        requestId: z.string().min(1),
      })
      .strict(),
    response: z
      .object({
        text: z.string(),
        usedContext: z
          .object({
            rounds: z.tuple([z.int(), z.int()]).optional(),
            docs: z.array(z.string()).optional(),
            code: z.array(z.string()).optional(),
          })
          .strict()
          .nullable(),
        note: z.string().optional(),
        model: z.string(),
        /**
         * **这次是不是借了别人的模型**（7.33，2026-09-09 作者问出来的）。
         *
         * native 会话用的就是它此刻那个模型，`borrowed` 为 false；
         * **cli / ACP 会话与空态屏够不着自己的模型**，借配置里第一个 native，此时为 true。
         * 界面只在 true 时出声——没借时说一遍「用的是你屏幕上那个」是纯噪音。
         */
        borrowed: z.boolean(),
      })
      .strict(),
    mutating: false,
  },
  cancelEnhance: {
    request: z.object({ requestId: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },

  /* ── 远程助理 · 微信（协议 7.14，2026-08-21） ──────────────────────
   * 设计：`docs/superpowers/specs/2026-08-21-远程助理-design.md`。
   * 绑定状态是轮询拿的（界面在那一屏开着时每秒问一次）；没有推送——
   * 设计文档里写的 `SessionUpdate.kind: "weixin"` 放弃了：`SessionUpdate` 是按会话
   * 封套的，绑定不属于任何会话，硬塞进去要造一个假 sessionId。
   */
  weixinGetStatus: {
    request: z.object({}).strict(),
    response: z
      .object({
        state: z.enum(["unbound", "logging_in", "bound", "stale"]),
        login: z
          .object({
            qrUrl: z.string(),
            step: z.enum(["wait", "scaned", "need_verifycode", "verify_code_wrong", "expired", "redirect", "confirmed", "failed"]),
            message: z.string(),
          })
          .strict()
          .optional(),
        botId: z.string().optional(),
        userId: z.string().optional(),
        boundAt: z.string().optional(),
        sessionId: z.string().optional(),
        lastError: z.string().optional(),
        contactName: z.string(),
      })
      .strict(),
    mutating: false,
  },
  /** 开始扫码。立刻返回；进度从 `weixinGetStatus` 看 */
  weixinStartLogin: {
    request: z.object({}).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  /** 手机上显示的配对码 */
  weixinSubmitCode: {
    request: z.object({ code: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  weixinCancelLogin: {
    request: z.object({}).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  /** 解绑：清钥匙串与设置、停轮询 */
  weixinUnbind: {
    request: z.object({}).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  /** 把微信接到某段会话（界面上挑的） */
  weixinBindSession: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  /** 通知开关：跑完（> 60 s）/ 出错 / 等权限 / 在电脑前时不推 */
  weixinGetNotify: {
    request: z.object({}).strict(),
    response: z
      .object({ done: z.boolean(), error: z.boolean(), permission: z.boolean(), quietWhenFocused: z.boolean() })
      .strict(),
    mutating: false,
  },
  weixinSetNotify: {
    request: z
      .object({
        done: z.boolean().optional(),
        error: z.boolean().optional(),
        permission: z.boolean().optional(),
        quietWhenFocused: z.boolean().optional(),
      })
      .strict(),
    response: z
      .object({ done: z.boolean(), error: z.boolean(), permission: z.boolean(), quietWhenFocused: z.boolean() })
      .strict(),
    mutating: true,
  },

  /* ── 远程助理 · 飞书（2026-08-25）────────────────────────────────────
   * 设计：`docs/superpowers/specs/2026-08-25-飞书通道-design.md`。
   * 与微信那组同形；差异只有两处：设备流没有配对码（无 SubmitCode），
   * login.step 只有三态（官方设备流不暴露中间态）。
   */
  feishuGetStatus: {
    request: z.object({}).strict(),
    response: z
      .object({
        state: z.enum(["unbound", "logging_in", "bound", "stale"]),
        login: z
          .object({
            qrUrl: z.string(),
            step: z.enum(["wait", "confirmed", "failed"]),
            message: z.string(),
          })
          .strict()
          .optional(),
        openId: z.string().optional(),
        boundAt: z.string().optional(),
        sessionId: z.string().optional(),
        lastError: z.string().optional(),
        contactName: z.string(),
      })
      .strict(),
    mutating: false,
  },
  /** 开始设备流扫码（会创建一个飞书自建应用）。立刻返回；进度从 `feishuGetStatus` 看 */
  feishuStartLogin: {
    request: z.object({}).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  feishuCancelLogin: {
    request: z.object({}).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  /** 解绑：清钥匙串与设置、断长连接 */
  feishuUnbind: {
    request: z.object({}).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  feishuBindSession: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },
  feishuGetNotify: {
    request: z.object({}).strict(),
    response: z
      .object({ done: z.boolean(), error: z.boolean(), permission: z.boolean(), quietWhenFocused: z.boolean() })
      .strict(),
    mutating: false,
  },
  feishuSetNotify: {
    request: z
      .object({
        done: z.boolean().optional(),
        error: z.boolean().optional(),
        permission: z.boolean().optional(),
        quietWhenFocused: z.boolean().optional(),
      })
      .strict(),
    response: z
      .object({ done: z.boolean(), error: z.boolean(), permission: z.boolean(), quietWhenFocused: z.boolean() })
      .strict(),
    mutating: true,
  },
  /**
   * 桌面通知（2026-09-27，spec `2026-09-27-桌面通知-design.md`）。**四个开关与微信 / 飞书同一个形状**，
   * 多两个字段：`lang`（通知用哪种语言，界面启动与切语言时报来，存着——界面还没起来时的通知也知道用哪种）、
   * `supported`（这台系统弹不弹得出来，只读，界面据此出声）。
   */
  desktopGetNotify: {
    request: z.object({}).strict(),
    response: 桌面通知回执Schema,
    mutating: false,
  },
  desktopSetNotify: {
    request: z
      .object({
        done: z.boolean().optional(),
        error: z.boolean().optional(),
        permission: z.boolean().optional(),
        quietWhenFocused: z.boolean().optional(),
        lang: z.enum(["zh", "en"]).optional(),
      })
      .strict(),
    response: 桌面通知回执Schema,
    mutating: true,
  },
  /**
   * 「发一条试试」。macOS 可能静静拦下未签名应用的通知，而 Electron 查不到授权状态——人只能亲眼看一条（spec §0 第 9 条）。
   * 没弹出来回一个码（`unsupported` 系统不支持 / `no_exit` 这次运行没装配出口），界面各配一句——不回中文原句，英文界面要能译。
   */
  desktopTestNotify: {
    request: z.object({}).strict(),
    response: z.object({ shown: z.boolean(), reason: z.enum(["unsupported", "no_exit"]).optional() }).strict(),
    mutating: true,
  },
  /**
   * 取走「点了通知、还没回到的那段」（**读了就清**，2026-09-28）。**拉，不只是推**：
   * 窗口是被这一下点出来的（macOS 关了窗口）、页面正在重载、或 app 还在启动时，事件通道上的 `openSession` 没人听——
   * 主进程每次点都先记下这一段，界面在 `ready` 且头一批名单取回之后来取一次；被推醒时也来取（取走即清，推与拉不会各切一次）。
   * 缺 `sessionId` = 没有等着回的。
   */
  takePendingOpenSession: {
    request: z.object({}).strict(),
    response: z.object({ sessionId: z.string().min(1).optional() }).strict(),
    mutating: true,
  },

  /**
   * 给已接入的 ACP 标上／摘掉「能上服务器」（协议 7.13，2026-08-21）。
   *
   * T3 之前接入的适配器没有这个标记，而远端会话只认带标记的——
   * 作者那天靠「移除再一键接入」绕过去。一个标记不该要人删掉重来。
   * **只对 `kind: acp` 生效**，后端会说清楚。
   */
  setAcpRemoteCapable: {
    request: z.object({ agentId: z.string().min(1), remoteCapable: z.boolean() }).strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },

  /** 拨本机那两个开关（协议 5.7）。**它们不写进任何会被分享的文件** */
  setMcpFlag: {
    request: z
      .object({
        name: z.string().min(1),
        flag: z.enum(["trusted", "off"]),
        value: z.boolean(),
        /**
         * 服务器的身份指纹（审查 debug G6）。**信任(trusted)按「名字+指纹」记**,由界面带上——
         * 它是列表里那台服务器此刻的命令/地址算出来的,拨的就是这一台的信任,而不是随便一台同名的。
         * `off` 用不到它(禁用按名字就够)。
         */
        fingerprint: z.string().min(1).optional(),
      })
      .strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },

  /**
   * 填一个密钥（协议 5.7）。**只进不出**：请求里有，任何响应里都没有。
   * 与凭证那三个操作同一条纪律。
   */
  setMcpSecret: {
    request: z
      .object({
        name: z.string().min(1),
        varName: z.string().min(1),
        /** 空串 = 清除。**「不想配了」与「配了个空值」是两回事** */
        secret: z.string(),
      })
      .strict(),
    response: z.object({ ok: z.literal(true) }).strict(),
    mutating: true,
  },

  /**
   * **Agent Skills**（协议 6.0，2026-08-15）。
   *
   * 与下面的 `listSubagents` 是**两种东西**，作者定的名字按生态走：
   *
   * | | 是什么 | 怎么用 |
   * |---|---|---|
   * | **Agent Skill** | 一份**写给模型读的说明书**：何时用、何时别用、速查 | 模型自己读，或 `/skill:名` |
   * | **子 agent** | 派一个分身去干活，有自己的工具集与模型 | 父 agent 调 `subagent` 工具 |
   *
   * 此前两者共用「技能」一个词，而**两个不同的东西共用一个名字**
   * 正是这个仓库最忌讳的含混。
   *
   * 标准是 Anthropic 的 Agent Skills（`SKILL.md` + frontmatter），
   * **pi 已经把它实现完了**，这里只是把它端到界面上。
   */
  ...skillDiscoveryOperations,
  ...skillManagementOperations,

  listAgentSkills: {
    /** 按项目问：项目级 `.dawn/skills/` 会追加几个 */
    request: z.object({ projectId: z.string().min(1).optional() }).strict(),
    response: z
      .object({
        skills: z.array(
          z
            .object({
              name: z.string().min(1),
              /** 给模型看的选择依据。**它决定模型什么时候想起用它** */
              description: z.string(),
              filePath: z.string().min(1),
              /** 它从哪儿来。**界面要能说清楚**：自带的与你写的不是一回事 */
              from: z.enum(["builtin", "global", "project"]),
              /** 只能显式 `/skill:名` 调，模型不会自己用 */
              hasOrigin: z.boolean().optional(),
              tags: z.array(z.string()).optional(),
              tagsOverridden: z.boolean().optional(),
              manualOnly: z.boolean(),
              /**
               * 三档调用策略（7.17）：`model` 缺省 / `manual` 只手动 / `off` 谁都不给。
               * 读自 SKILL.md 的 frontmatter（`disable-model-invocation` / `user-invocable`）。
               * `off` 的技能**仍然列出来**——藏起来的话人会以为它没了。
               */
              invocation: z.enum(["model", "manual", "off"]),
              /** 能不能改：自带的在应用包里，只读 */
              mutable: z.boolean(),
            })
            .strict(),
        ),
        /** 读不进来的那些。**不静默跳过**——写坏了要看得见 */
        problems: z.array(z.object({ path: z.string(), reason: z.string() }).strict()),
        /** 三个目录分别在哪。**界面要能把路径说出来**，否则「往哪儿放」没人知道 */
        dirs: z
          .object({
            builtin: z.string().optional(),
            global: z.string().optional(),
            project: z.string().optional(),
          })
          .strict(),
      })
      .strict(),
    mutating: false,
  },

  /* ── 子 agent 名册（7.20，agents-roster，学自 dsh-agency-agents） ──────── */

  /** 停用 / 启用：写进定义文件 frontmatter 的 `disabled` 一行（文本级替换）。自带的拒 */
  setSubagentEnabled: {
    request: z.object({ filePath: z.string().min(1), enabled: z.boolean() }).strict(),
    response: z.object({ enabled: z.boolean() }).strict(),
    mutating: true,
  },

  /** 从本机导入定义（一个 `.md` 或一筐 `.md`）。两阶段同 `importSkill` */
  importSubagents: {
    request: z
      .object({
        source: z.string().min(1),
        to: z.enum(["global", "project"]),
        projectId: z.string().min(1).optional(),
        overwrite: z.boolean().optional(),
        dryRun: z.boolean().optional(),
      })
      .strict(),
    response: z
      .object({
        pending: z.array(z.object({ name: z.string(), source: z.string() }).strict()),
        conflicts: z.array(z.object({ name: z.string(), source: z.string() }).strict()),
        imported: z.array(z.object({ name: z.string(), dest: z.string(), overwritten: z.boolean() }).strict()),
        skipped: z.array(z.object({ name: z.string(), source: z.string() }).strict()),
        failed: z.array(z.object({ source: z.string(), why: z.string() }).strict()),
      })
      .strict(),
    mutating: true,
  },

  /** 删定义文件（进废纸篓）。自带的拒 */
  deleteSubagent: {
    request: z.object({ filePath: z.string().min(1) }).strict(),
    response: z.object({ trashed: z.literal(true) }).strict(),
    mutating: true,
  },

  /* ── 技能管理（7.17，skills-manage，学自 dsh-skills-manager） ──────────── */

  /** 改一个技能的调用档：写进它的 SKILL.md（文本级替换那两行）。自带的拒 */
  /**
   * 插件（2026-08-25，承载体 v1，学自 dsh-office）：插件 = 仓库里审过的内置工具包，
   * 不做任意 JS 加载。目前一个：Office 文档（四族 14 工具）。列表带每族的工具名——
   * 界面那张卡照这个画，**列出来的就是模型此刻真的有的**。
   */
  listPlugins: {
    request: z.object({}).strict(),
    response: z
      .object({
        plugins: z.array(
          z
            .object({
              id: z.string().min(1),
              name: z.string().min(1),
              /** 整包开关（false = 一个工具都不装） */
              on: z.boolean(),
              families: z.array(
                z
                  .object({
                    key: z.string().min(1),
                    name: z.string().min(1),
                    on: z.boolean(),
                    tools: z.array(z.object({ name: z.string().min(1), description: z.string() }).strict()),
                  })
                  .strict(),
              ),
            })
            .strict(),
        ),
      })
      .strict(),
    mutating: false,
  },

  /** 拨一个插件开关：`family` 不给 = 整包；改了下一段会话生效（工具是建会话时装上去的） */
  setPluginFlag: {
    request: z
      .object({
        pluginId: z.string().min(1),
        family: z.string().min(1).optional(),
        on: z.boolean(),
      })
      .strict(),
    mutating: true,
    response: z.object({ on: z.boolean() }).strict(),
  },

  /* ── agent 浏览器旁观（2026-08-25，坞「网页」格收编）─────────────────── */

  /**
   * agent 那台 headless 浏览器的旁观面：开没开、当前页、去过哪儿。
   * **历史是观察不是转述**——记在我们自己的 `page.on("load")` 上，
   * 与 `web_download` 同一性质（`agent的浏览器` spec §4 那条「URL 验不了」拦的是模型自述）。
   */
  browserObserve: {
    request: z.object({}).strict(),
    response: z
      .object({
        open: z.boolean(),
        channel: z.string(),
        activeUrl: z.string(),
        activeTitle: z.string(),
        tabs: z.number().int().min(0),
        history: z.array(z.object({ url: z.string(), title: z.string(), at: z.string() }).strict()),
      })
      .strict(),
    mutating: false,
  },

  /** 活跃页截一帧（PNG base64）。浏览器没开就报错，**不静默回空图** */
  browserFrame: {
    request: z.object({}).strict(),
    response: z.object({ png: z.string().min(1) }).strict(),
    mutating: false,
  },

  /* ── 记忆（2026-08-25，规格 2026-08-25-记忆-design.md，学自 dsh-memory-evolve）── */

  /** 概要：待确认数（角标用）+ 三轨条数。key 轨要 workspace（没有就不算它） */
  memoryOverview: {
    request: z.object({ workspace: z.string().optional() }).strict(),
    response: z
      .object({
        pending: z.number().int().min(0),
        tracks: z.array(
          z.object({ target: z.string(), count: z.number().int().min(0), archived: z.number().int().min(0) }).strict(),
        ),
      })
      .strict(),
    mutating: false,
  },

  /** 待确认队列：记忆建议 + 待装技能 */
  memorySuggestions: {
    request: z.object({}).strict(),
    response: z
      .object({
        suggestions: z.array(
          z
            .object({
              id: z.string(),
              target: z.string(),
              content: z.string(),
              reason: z.string(),
              hits: z.number().int().min(1),
              time: z.string(),
              workspace: z.string().optional(),
            })
            .strict(),
        ),
        pendingSkills: z.array(
          z.object({ name: z.string(), description: z.string(), content: z.string() }).strict(),
        ),
      })
      .strict(),
    mutating: false,
  },

  /** 处理一条待确认：采纳（记忆建议可改文案/改轨）/ 归档（仅记忆建议）/ 拒绝 */
  memoryResolve: {
    request: z
      .object({
        kind: z.enum(["suggestion", "skill"]),
        /** suggestion 的 id / 技能名 */
        id: z.string().min(1),
        decision: z.enum(["approve", "archive", "reject"]),
        content: z.string().optional(),
        target: z.enum(["user", "memory", "key"]).optional(),
        /** key 建议没带 workspace 时采纳方指定（当前项目） */
        workspace: z.string().optional(),
      })
      .strict(),
    response: z.object({ ok: z.boolean(), message: z.string() }).strict(),
    mutating: true,
  },

  /** 单轨读（archived=true 读归档） */
  memoryEntries: {
    request: z
      .object({
        target: z.enum(["user", "memory", "key"]),
        workspace: z.string().optional(),
        archived: z.boolean().optional(),
      })
      .strict(),
    response: z.object({ entries: z.array(z.string()) }).strict(),
    mutating: false,
  },

  /** 界面直写（人即确认者）：加 / 改正文 / 删 / 归档 / 转正 */
  memoryWrite: {
    request: z
      .object({
        action: z.enum(["add", "update", "remove", "archive", "promote"]),
        target: z.enum(["user", "memory", "key"]),
        workspace: z.string().optional(),
        content: z.string().optional(),
        match: z.string().optional(),
        branches: z.array(z.string()).optional(),
      })
      .strict(),
    response: z.object({ ok: z.boolean(), message: z.string() }).strict(),
    mutating: true,
  },

  setSkillInvocation: {
    request: z.object({ filePath: z.string().min(1), mode: z.enum(["model", "manual", "off"]) }).strict(),
    response: z.object({ mode: z.enum(["model", "manual", "off"]) }).strict(),
    mutating: true,
  },

  /**
   * 从本机某处导入技能。**两阶段**：`dryRun` 回预检（有冲突界面再问「覆盖？」），
   * 正式导入回导了 / 跳过 / 失败。目标：`global`（你写的）或 `project`（要 `projectId`）。
   */
  importSkill: {
    request: z
      .object({
        source: z.string().min(1),
        to: z.enum(["global", "project"]),
        projectId: z.string().min(1).optional(),
        overwrite: z.boolean().optional(),
        dryRun: z.boolean().optional(),
      })
      .strict(),
    response: z
      .object({
        kind: z.enum(["single", "batch"]),
        /** 预检时：能直接导的 */
        pending: z.array(z.object({ name: z.string(), source: z.string() }).strict()),
        /** 预检时：目标里已有同名 */
        conflicts: z.array(z.object({ name: z.string(), source: z.string() }).strict()),
        /** 正式导入时：导了的 */
        imported: z.array(z.object({ name: z.string(), dest: z.string(), overwritten: z.boolean(), warnings: z.array(z.string()) }).strict()),
        skipped: z.array(z.object({ name: z.string(), source: z.string() }).strict()),
        failed: z.array(z.object({ source: z.string(), why: z.string() }).strict()),
      })
      .strict(),
    mutating: true,
  },

  /** 删一个技能目录（进废纸篓）。自带的拒 */
  deleteSkill: {
    request: z.object({ filePath: z.string().min(1) }).strict(),
    response: z.object({ trashed: z.literal(true) }).strict(),
    mutating: true,
  },

  /**
   * **子 agent**（协议 6.0 由 `listSkills` 改名而来）。
   *
   * `.dawn/agents/*.md` 里那些定义——**它们本来就能跑**，
   * 这个操作只是把它们端出来。改名的理由见上面 `listAgentSkills`。
   */
  listSubagents: {
    /** 7.20 起 `projectId` 可不给：自带与你写的那两层不需要项目 */
    request: z.object({ projectId: z.string().min(1).optional() }).strict(),
    response: z
      .object({
        agents: z.array(
          z
            .object({
              name: z.string().min(1),
              description: z.string(),
              /** 缺省 = **继承默认工具集**，不是「一个工具都不给」 */
              tools: z.array(z.string()).optional(),
              model: z.string().min(1).optional(),
              filePath: z.string().min(1),
              /** 三层（7.20）：自带 / 你写的 / 这个项目带的。同名时项目 > 全局 > 自带 */
              from: z.enum(["builtin", "global", "project"]),
              /** 给人看的名字（可中文）；`name` 是标识符 */
              title: z.string().optional(),
              /** 分组（frontmatter `group`） */
              group: z.string().optional(),
              /** 停用了：列出来、不给模型、不当技能 */
              disabled: z.boolean(),
              /** 自带的只读 */
              mutable: z.boolean(),
            })
            .strict(),
        ),
        /** 读不进来的那些。**不静默跳过** */
        problems: z.array(z.object({ filePath: z.string(), reason: z.string() }).strict()),
        /** 定义目录在哪。**界面要能把这个路径说出来**，否则「去哪写」没人知道。7.20 起是项目那一层（没项目时空） */
        dir: z.string(),
        /** 三层各在哪（7.20） */
        dirs: z.object({ builtin: z.string().optional(), global: z.string().optional(), project: z.string().optional() }).strict(),
      })
      .strict(),
    mutating: false,
  },

  /** 全部连接，**带此刻的状态**。状态由服务端说了算，界面自己猜会猜成「以为连着」 */
  listConnections: {
    request: Empty,
    response: z.array(RemoteConnectionSchema),
    mutating: false,
  },

  /**
   * 新增或修改一台。**不给 `id` 就是新增。**
   *
   * ## `secret` 只进不出
   *
   * 它在请求里，**永远不在响应里**——响应只用 `hasSecret` 说「配过没有」。
   * 这条与模型 key 是同一套纪律：**回显一次，它就落进了截图、日志和录屏。**
   * 不传 `secret` = 不动原来那个（不是「清空」）；传空串才是清除。
   */
  saveConnection: {
    request: z
      .object({
        id: z.string().min(1).optional(),
        label: z.string().min(1),
        group: z.string().min(1).optional(),
        host: z.string().min(1),
        port: z.int().min(1).max(65535).optional(),
        username: z.string().min(1),
        privateKeyPath: z.string().min(1).optional(),
        /** 口令或私钥 passphrase。**进钥匙串，不进库** */
        secret: z.string().optional(),
      })
      .strict(),
    response: RemoteConnectionSchema,
    mutating: true,
  },

  /** 删掉一台。**连着的先断开**，钥匙串里那份也一并删掉——留着就是一份没人认领的秘密 */
  removeConnection: {
    request: z.object({ id: z.string().min(1) }).strict(),
    response: Empty,
    mutating: true,
  },

  /**
   * 连上。**等到真的连上（或失败）才返回**。
   *
   * 立刻返回「连接中」会让界面把「正在连」与「连上了」混为一谈，
   * 而这两者之间可能隔着一次超时。失败时如实抛错，**不退回某个乐观状态**。
   */
  connectRemote: {
    request: z.object({ id: z.string().min(1) }).strict(),
    response: RemoteConnectionSchema,
    mutating: true,
  },

  /**
   * 在一台远端服务器上开一段对话（②-B · R4′）。
   *
   * 作者：*「我只需要 ssh 连接到服务器，然后自然语言告诉我跳到哪个文件夹
   * 之类的不就好了？」「连上就默认用家目录，先聊起来，需要换地方再换。」*
   *
   * ## 没有「先选个目录」这道手续
   *
   * **起点由服务端定 = 那台机器上的家目录**，不收渲染进程给的路径——
   * 与 `createTerminalSession` 同一条理由：从哪个目录开始是一条边界，
   * 它决定了 `rm -rf .` 会删掉谁。之后换地方靠说话。
   *
   * **没连上就先连**：人点的是「在这台机器上干活」，
   * 让他先按一次「连接」再按一次「新对话」是把我们的实现顺序摊给他看。
   */
  createRemoteSession: {
    request: z
      .object({
        connectionId: z.string().min(1),
        agentId: z.string().min(1),
      })
      .strict(),
    response: SessionSummarySchema,
    mutating: true,
  },

  /** 主动断开。**这与「断线」不是一回事**——前者是人按的，后者要报原因 */
  disconnectRemote: {
    request: z.object({ id: z.string().min(1) }).strict(),
    response: RemoteConnectionSchema,
    mutating: true,
  },

  controlGoal: {
    request:z.object({sessionId:z.string().min(1), change:GoalChangeSchema}).strict(),
    response:z.object({ok:z.boolean()}).strict(),mutating:true,
  },
  writeToSession: {
    request: z.object({
      /** A single four-role planning request. Never part of user text or queued messages. */
      roleModels: RoleModelsSchema.optional(),
      startGoal: z.literal(true).optional(),
      /** Main composer input only. Absent for generated turns and third-party messages. */
      directUser: z.literal(true).optional(),
      terminalId: z.string().min(1).optional(),
      sessionId: z.string().min(1),
      data: z.string(),
      /** 必填：不能匿名写。写权可追责的唯一入口（规格 7.1） */
      as: HolderSchema,
      /**
       * 上一轮**还在跑**时，这一条怎么进去（协议 5.6，2026-08-15；8.0 改，2026-09-25）。
       *
       * - `followUp` **排队**：等这一轮做完才送（pi 的 `streamingBehavior: "followUp"`）。
       * - `redirect` **调整方向**：不经待发单——停掉当前这一步（`run_code` 给内核发中断，bash 等 pi 自带工具走 pi 的中止），
       *   这句作为一条用户发言起新的一轮，原先排着的照排到它后面（spec `2026-09-25-调整方向-design.md` §4.2）。
       *   **只有 native 会话有**；别的会话带它 → `invalid_request`。
       *
       * `steer`（插队：当前这一步做完就送）8.0 删了——作者用下来「插队感觉和排队似的」，想马上改做就用调整方向。
       *
       * **native 会话忙着时，这一句不在写的一刻进转录**（7.36）：它先进待发单（快照的 `queued`），
       * 真送到模型那一刻才作为一条用户发言出现——位置就是模型读到它的位置。
       *
       * **不忙时这个字段没有意义**（照常起新的一轮）；忙时**缺席读作
       * `followUp`**——排队不丢消息，而 pi 在流式中没有 behavior 会直接抛错，
       * 那时人打的那句话就没了。
       */
      behavior: z.enum(["followUp", "redirect"]).optional(),
      /**
       * 随这一轮一起送进模型的图片（协议 4.12；4.13 加了粘贴那一支）。
       *
       * **两个来源，形状不同，因为它们手上的东西本来就不同**：
       *
       * - `path`：从磁盘挑的。**渲染进程只送路径**——读盘、缩放、转 base64
       *   都在主进程做。给渲染进程开一条读文件的通道，**那条通道就不只能
       *   用来读图片**，边界比省一次拷贝重要。
       * - `bytes`：**粘贴板里的**。它压根没有路径——剪贴板里的截图不是
       *   磁盘上的一个文件。硬要给它编一个临时路径写到盘上，
       *   等于为了迁就形状去制造垃圾文件。
       *
       * 用判别式而不是「几个可选字段」：后者允许
       * `{path, data}` 同时给、或者两个都不给这种说不通的组合，
       * **而那种请求只会在更下游炸，那时报错离原因已经很远了**。
       *
       * 空数组与不给是同一个意思。**不支持图片的运行时会报错，不会静默丢掉。**
       */
      images: z
        .array(
          z.discriminatedUnion("from", [
            z.object({ from: z.literal("path"), path: z.string().min(1) }).strict(),
            z
              .object({
                from: z.literal("bytes"),
                /** base64，**不带 `data:` 前缀** */
                data: z.string().min(1),
                mimeType: z.string().min(1),
              })
              .strict(),
          ]),
        )
        .optional(),
    }),
    /**
     * `withdrawn`（8.0）：`redirect` 时重排不上的那几句（原先后，原文 + 原图）——界面放回输入框，后端已在转录里说过一句。
     * 缺省 = 没有。
     */
    response: z.object({ withdrawn: z.array(撤回的话).optional() }).strict(),
    mutating: true,
  },
  stopSession: {
    request: z.object({ sessionId: z.string().min(1) }),
    response: Empty,
    mutating: true,
  },
  setCredential: {
    request: z.object({
      /** pi 的 provider id。**2026-08-08 由 endpointId 改名**——凭证按 provider 存 */
      providerId: z.string().min(1),
      secret: z.string().min(1),
    }),
    response: Empty,
    mutating: true,
  },
  deleteCredential: {
    request: z.object({ providerId: z.string().min(1) }),
    response: Empty,
    mutating: true,
  },
  /**
   * 中止当前回合。**界面终于能有一个停止按钮**——
   * 此前 agent 一旦跑起来就只能等它自己停。
   */
  abortSession: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    /**
     * `withdrawn`（2026-09-23）：停下时还排着的话，**原文与原图**按原先后交回——
     * 停止是「这一轮不做了」，排在后面的不该自己冒出来开新一轮；也不能丢，界面把它们放回输入框。
     * 缺省 = 没有排着的。
     */
    response: z.object({ withdrawn: z.array(撤回的话).optional() }).strict(),
    mutating: true,
  },
  /**
   * 动一条还排着的话（2026-09-23，学自 Codex；8.0 改）。**只有 native 会话有待发单**。
   *
   * - `remove` 取回：从 pi 的单子上拿掉，原文与原图交回来（界面放回输入框，人改完再发）。
   * - `redirect` 调整方向：这一条不再等——停掉当前这一步，它起新的一轮，其余照排（与 `writeToSession` 的 `redirect` 同一件事）。
   *
   * 那条已经不在单上（人按下那一刻 pi 刚好把它送走了）→ `not_found`，界面要说出来。
   * `withdrawn` 是数组：`remove` 时就是那一条；`redirect` 时是重排不上的那几句（通常没有）。
   */
  editQueue: {
    request: z
      .object({ sessionId: z.string().min(1), id: z.string().min(1), action: z.enum(["remove", "redirect"]) })
      .strict(),
    response: z.object({ withdrawn: z.array(撤回的话).optional() }).strict(),
    mutating: true,
  },
  /**
   * 回答一版方案（先出方案，8.6，2026-09-27，spec §4.5）。**只有 native 会话有**。
   *
   * - `approve`：存档到 `analysis/plans/`、这一版标已批准、方案期结束（开关关掉）。`text` = 人改过的正文，不给 = 原文。
   *   **替人发的那句执行话不在这里发**——界面拿到 `savedPath` 后走 `writeToSession`，那句是人的一条发言，进转录。
   * - `discard`：这一版标「没采用」，方案期结束，什么都不存。
   * 「让它重写」不是动作：开关还开着，人在输入框里说哪里不对就行。
   *
   * 不是最新那一版 / 已经答过 → `conflict`；查无此版 → `not_found`；非 native → `invalid_request`。要写权（租约）。
   */
  listAnalysisDeliveries: {
    request: z.object({sessionId: z.string().min(1)}).strict(),
    response: z.object({supported:z.boolean(),reason:z.string().optional(),records:z.array(DeliveryRecordSchema)}).strict(),
    mutating: false,
  },
  createAnalysisDelivery: {
    request: DeliveryCreateSchema.extend({sessionId:z.string().min(1)}),
    response: DeliveryRecordSchema,
    mutating: true,
  },
  verifyAnalysisDelivery: {
    request: DeliveryVerifySchema.extend({sessionId:z.string().min(1)}),
    response: DeliveryRecordSchema,
    mutating: true,
  },
  cancelAnalysisDelivery: {
    request: z.object({sessionId:z.string().min(1),id:z.string().min(1)}).strict(),
    response:z.object({ok:z.boolean()}).strict(),
    mutating:true,
  },
  getAnalysisRoute: {
    request:z.object({sessionId:z.string().min(1),includeHistory:z.boolean().optional()}).strict(),
    response:AnalysisRouteReadResultSchema,mutating:false,
  },
  actOnAnalysisRoute: {
    request:AnalysisRouteActionRequestSchema.safeExtend({sessionId:z.string().min(1)}),
    response:AnalysisRouteActionResultSchema,mutating:true,
  },
  getPlanningContractSource: {
    request:z.object({sessionId:z.string().min(1)}).strict(),
    response:PlanningSourceStateSchema,mutating:false,
  },
  confirmPlanningContractSource: {
    request:z.object({sessionId:z.string().min(1),expectedRevision:z.number().int().nonnegative(),selection:PlanningContractSelectionSchema.nullable()}).strict(),
    response:PlanningSourceStateSchema,mutating:true,
  },
  answerPlan: {
    request: z
      .object({
        sessionId: z.string().min(1),
        planId: z.string().min(1),
        action: z.enum(["approve", "discard", "execute", "stop", "finish"]),
        text: z.string().min(1).optional(),
      })
      .strict(),
    response: z.object({ savedPath: z.string().min(1).optional(),executionTeamId:z.string().min(1).optional() }).strict(),
    mutating: true,
  },
  getSessionPlan: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    response: SessionPlanSchema,
    mutating: false,
  },
  /**
   * 回退这一轮 · 预览（2026-09-27，spec `2026-09-27-回退这一轮-design.md`）。**只读**：扫一遍工作区、算计划，不动任何东西。
   *
   * `turnId` 是转录里那条**用户发言**的 id。`files.ok: false` 时文件那一半做不了，缘故如实给（界面据此只给「只撤掉对话」）：
   * `remote` 远端会话 / `before_archive` 这句在开始存档之前 / `gap` 之后有一轮没存上档 / `too_many_files` 工作区太大 / `no_archive` 这段会话没有存档。
   * `kernels`：这段对话此刻挂着的活内核——**文件回得去，内核里的变量回不去**，确认框必须说（规格 7.5）。
   * `images`：那句附过几张图（撤对话时图放不回输入框，要说）。`limits` 给界面写「超过 50 MB」用，不在界面里写死。
   */
  previewRewind: {
    request: z.object({ sessionId: z.string().min(1), turnId: z.string().min(1) }).strict(),
    response: z
      .object({
        files: z.discriminatedUnion("ok", [
          z
            .object({
              ok: z.literal(true),
              restore: z.array(z.string().min(1)),
              remove: z.array(z.string().min(1)),
              keep: z.array(z.object({ path: z.string().min(1), reason: z.literal("changed_after") }).strict()),
              cannot: z.array(
                z
                  .object({
                    path: z.string().min(1),
                    reason: z.enum(["too_large", "over_budget", "raw_data", "not_stored"]),
                    size: NonNegInt.optional(),
                  })
                  .strict(),
              ),
            })
            .strict(),
          z
            .object({
              ok: z.literal(false),
              reason: z.enum(["remote", "before_archive", "gap", "too_many_files", "no_archive"]),
            })
            .strict(),
        ]),
        kernels: z.array(z.enum(["python", "R"])),
        images: NonNegInt.optional(),
        limits: z.object({ fileBytes: NonNegInt, totalBytes: NonNegInt }).strict(),
      })
      .strict(),
    mutating: false,
  },
  /**
   * 回退这一轮 · 执行（2026-09-27）。写权规则与 `writeToSession` 相同：持租约的才能回退。
   *
   * - `both`：文件退回这句之前、对话从这句起撤掉（这句原文回 `editorText`，界面放回输入框）；
   * - `files`：只退文件，对话不动（运行时给模型留一句「哪些文件退回去了」）；
   * - `conversation`：只撤对话——文件那一半做不了时的唯一出路（远端、存档之前）。
   *
   * 服务端**重新算一遍计划**，不信预览（中间可能又有人改了文件）；回执是真做了什么。
   * 逐个文件的失败进 `failed`，不整体失败；`conversationError`：文件已经退了、对话没撤掉——要出声，不能吞。
   * 在跑 → `conflict`；那句不在转录里 → `not_found`；远端带 `files` / `both`、非 native → `invalid_request`。
   */
  rewindTurn: {
    request: z
      .object({
        sessionId: z.string().min(1),
        turnId: z.string().min(1),
        mode: z.enum(["both", "files", "conversation"]),
      })
      .strict(),
    response: z
      .object({
        restored: z.array(z.string().min(1)),
        removed: z.array(z.string().min(1)),
        keep: z.array(z.object({ path: z.string().min(1), reason: z.literal("changed_after") }).strict()),
        cannot: z.array(
          z
            .object({
              path: z.string().min(1),
              reason: z.enum(["too_large", "over_budget", "raw_data", "not_stored"]),
              size: NonNegInt.optional(),
            })
            .strict(),
        ),
        failed: z.array(z.object({ path: z.string().min(1), message: z.string() }).strict()),
        trash: z.string().min(1).optional(),
        editorText: z.string().optional(),
        kernels: z.array(z.enum(["python", "R"])),
        conversationError: z.string().min(1).optional(),
        /** 回退途中新冒出来、挪进回收处的文件（`to` 是挪去的位置，相对工作区） */
        appeared: z.array(z.object({ path: z.string().min(1), to: z.string().min(1) }).strict()).optional(),
        /** 文件与对话都退了，只是给模型的那句话没留成——回退本身不算失败 */
        noteError: z.string().min(1).optional(),
      })
      .strict(),
    mutating: true,
  },
  /**
   * 坞里挂的是哪段、主区是哪段（2026-09-24，侧边对话）。**权威在界面**：挂上 / 拿下 / 主区换了会话时发，
   * 启动时重发一次。后端据此给挂进坞的那段启用 `read_main_session`、给离开的那段停用。
   *
   * 响应里的 `canReadMain`：坞里那段的运行时有没有这件工具（只有 native 有）。
   * 没有侧边 → 缺省。界面据此在坞格头上写「这个 agent 看不见主对话」。
   *
   * 查无此会话的 `sideSessionId` 不记（当作 null、回 `sideGone: true`）；查无此会话的 `mainSessionId` 当作 null。
   */
  setSideSession: {
    request: z
      .object({ sideSessionId: z.string().min(1).nullable(), mainSessionId: z.string().min(1).nullable() })
      .strict(),
    response: z
      .object({
        canReadMain: z.boolean().optional(),
        /** 界面记住的那段已经不在了（关着 DAWN 时被删了）——界面据此清坞并出声，spec §2.4 */
        sideGone: z.boolean().optional(),
      })
      .strict(),
    mutating: true,
  },

  /**
   * 接着问一个跑完的子 agent（2026-09-27，spec §2.3 / D3）。**答复不回主 agent**；一次一句（在答时 `conflict`）；
   * 团队成员、还在跑的、没有会话文件的都不行（`conflict`，文案说清为什么）。要先 `openSubagent`（没打开过是 `not_found`）。
   * **不要求租约**：写的不是那段会话，是它旁边的一段——与 `setSideSession` 同理。起一轮就回，过程经那段子转录推出来。
   */
  controlSubagent:{
    request:z.object({transcriptId:z.string().min(1),control:SubagentControlActionSchema}).strict(),
    response:SubagentControlStateSchema,
    mutating:true,
  },
  askSubagent: {
    request: z.object({ transcriptId: z.string().min(1), text: z.string().min(1) }).strict(),
    response: Empty,
    mutating: true,
  },

  /**
   * 上下文用量（①-B″ · U3；2026-09-27 改口径、加三个字段）。
   *
   * **每个字段各自为真，缺的就缺着。** `bytes` 是**字节，不是 token**——
   * `pi-ai` 没有 tokenizer，拿字节占比去凑一个 token 分解就是编造，
   * 而分解不准比不分解更坏：它会让人据此做错决定。
   *
   * `usedTokens` 是 **pi 算的「上下文里现在有多少」**（`AgentSession.getContextUsage()`）：最近一次真回复报的
   * `totalTokens`（含那次的输出与缓存写入），加上那之后新加的内容按字数估的一截（有这一截时 `estimated: true`）。
   * **与 pi 判自动压缩线用的是同一族函数**——2026-09-27 前我们报 `input + cacheRead`，人看着 80%、pi 按 90% 压了。
   * 缺省 = 还没有过回复（pi 那时只数对话，系统提示词与工具说明不在里面，会少算），或刚压缩过（见 `afterCompaction`）。
   */
  getContextUsage: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    response: z.object({
      provider: z.string().optional(),
      model: z.string().optional(),
      /** Settled usage is distinct from current context occupancy. */
      ledger: z.array(z.object({
        kind: z.enum(["agent_turn","deep_report","analysis_reading","analysis_report"]), calls: NonNegInt, incomplete: NonNegInt,
        input: NonNegInt.nullable(), output: NonNegInt.nullable(), cacheRead: NonNegInt.nullable(),
      }).strict()).optional(),
      /** 模型自带的上下文上限（token）。**真数**；缺省 = 不知道 */
      contextWindow: z.int().min(0).optional(),
      /**
       * 上下文里现在有多少 token（pi 的 `getContextUsage()`，口径见上；2026-09-27 前是「最近一次请求的 input + cacheRead」）。
       * 缺省 = **不知道，不是 0**。
       */
      usedTokens: z.int().min(0).optional(),
      /** `usedTokens` 里有一截是按字数估的（最近一次回复之后新加的）。**只在 true 时出现** */
      estimated: z.literal(true).optional(),
      /** 刚压缩过、还没有新回复：此时不知道现在有多少，**不给 `usedTokens`**。只在 true 时出现 */
      afterCompaction: z.literal(true).optional(),
      /** 自动压缩线（token）：到这儿 pi 自己压（上限 − 留给摘要的那份）。缺省 = 自动压缩关着，或上限不知道 */
      compactAt: z.int().min(0).optional(),
      /** 三档内容的**字节数，不是 token** */
      bytes: z.object({
        system: z.int().min(0),
        tools: z.int().min(0),
        history: z.int().min(0),
      }),
    }),
    mutating: false,
  },

  /**
   * 压缩这段对话的上下文（2026-09-27，spec `2026-09-27-上下文用量与压缩-design.md` §2.2）。**只有 native 有**。
   *
   * 坐在 pi 的 `AgentSession.compact(customInstructions)`：早先的消息换成一段摘要交给模型，最近的原样留着。
   * **不等压完**：开始了就返回；压完、没压成、被停下，都由转录里那条 `compaction` 项说。
   * 这一轮还在跑 → `conflict`（不替人先停掉这一轮，spec D8）；非 native → `invalid_request`。
   */
  compactSession: {
    request: z
      .object({
        sessionId: z.string().min(1),
        /** `/compact` 后面那句：摘要里要特别保留什么。缺省 = 照 pi 的默认写 */
        instructions: z.string().min(1).max(2000).optional(),
      })
      .strict(),
    response: Empty,
    mutating: true,
  },

  /**
   * 会话中途换模型（①-B″ · U2）。
   *
   * **能力由 Spike E 在真链路上验过**：换了之后下一次请求确实打到新模型
   * （从假后端记下的请求体证明）。可选模型来自 `getProviders` 已有的
   * `providers[].models`——不必再造一个查询。
   *
   * 失败是**业务性**的，界面要能分辨并给出路：
   * 模型不存在 / 没配 API key / 这一轮还没说完。
   */
  setSessionModel: {
    request: z
      .object({
        sessionId: z.string().min(1),
        /**
         * pi 的 provider id。**cli 会话没有这个概念**（①-C），故放宽为可选。
         *
         * 放宽是**兼容的方向**：老界面照旧会传，新界面对 cli 会话不传。
         */
        provider: z.string().min(1).optional(),
        model: z.string().min(1),
      })
      .strict(),
    response: Empty,
    mutating: true,
  },

  /**
   * 列出本机能用的内核（②-A · K2）。
   *
   * **必须连解释器路径一起给。** 作者机器上五个 kernelspec 里有三个是 conda 环境，
   * 光看名字（`d2l` / `datascience` / `python_learn`）完全分不出哪个是哪个——
   * 挑错的后果不是报错，是**跑在了另一个环境里而不自知**。
   *
   * `problems` 与 `shadowed` 都要回：**坏掉的注册项要能被看见**，
   * 被同名挡住的那份是「为什么我改了配置没生效」的唯一答案。
   */
  listKernels: {
    request: Empty,
    response: z.object({
      kernels: z.array(
        z.object({
          name: z.string(),
          displayName: z.string(),
          /** kernel.json 没写就没有这个字段。**不猜** */
          language: z.string().optional(),
          /** argv[0]。**界面必须显示它**——见上面那段 */
          executable: z.string().optional(),
          dir: z.string(),
        }),
      ),
      /** 读不出来的注册项。**不静默跳过** */
      problems: z.array(z.object({ dir: z.string(), reason: z.string() })),
      /** 被同名的前一份挡住的 */
      shadowed: z.array(z.object({ name: z.string(), dir: z.string() })),
    }),
    /** 只读：扫目录不改任何东西 */
    mutating: false,
  },

  /**
   * 这个会话现在有哪些变量（②-A · K5 · S14）。
   *
   * **三态，不是两态**——它们对用户意味着完全不同的事：
   *   `supported: false` + `reason`  —— 这个内核我们还不会问（例如 R）
   *   `supported: true` + 空数组      —— 问到了，**真的一个变量都没有**
   *   操作本身失败                    —— 会话不存在等
   *
   * 把前两者混成一个空列表，就是把「我们没去问」说成「这里什么都没有」。
   */
  listVariables: {
    request: z
      .object({
        // A compact inventory is distinct from a completion probe and a single table sample.
        editor: z.union([z.boolean(), z.literal("inventory"),z.object({symbol:z.string().min(1).max(256)}).strict()]).optional(),
        sample:z.string().min(1).max(256).optional(),
        sampleColumn:z.number().int().min(0).max(2_000_000_000).optional(),
        sampleOffset:z.number().int().min(0).max(2_000_000_000).optional(),
        sessionId: z.string().min(1),
        /**
         * 看哪台内核的变量（笔记本，2026-08-26）。普通对话可以同时挂 Python 与 R 两台，
         * 只给 `sessionId` 分不出问哪台。**缺省由界面决定取最近有 cell 的那台，
         * 后端缺省取第一台**——不是「随便选一台」，是「没说就按约定的规则来」。
         */
        language: z.enum(["python", "R"]).optional(),
      })
      .strict(),
    response: z.discriminatedUnion("supported", [
      z.object({ supported: z.literal(false), reason: z.string().min(1) }).strict(),
      z
        .object({
          supported: z.literal(true),
          variables: z.array(
            z
              .object({
                name: z.string(),
                type: z.string(),
                /** 维度／长度。**拿不到就没有这个字段** */
                dimensions: z.string().optional(),
                preview: z.string(),
                /** **预览被砍过。** 砍过的和完整的看起来一模一样，所以必须显式标注 */
                previewTruncated: z.boolean(),
                members: z.array(z.string()).max(500).optional(),
              })
              .strict(),
          ),
        })
        .strict(),
    ]),
    mutating: false,
  },

  /**
   * 你在这段对话挂着的内核里自己敲一段（笔记本，2026-08-26）。
   * 走**与 agent 的 `run_code` 同一台内核**（`对话内核.执行`）——同一台内核里
   * 敲的东西互相看得见彼此定义的变量，这正是「笔记本」这件事的意义所在。
   *
   * 响应只回 `cellId`，**但要等这段跑完（内核回 idle）才回**——后端在响应前收尾 cell、记账、
   * 攒不在场缓冲。产生的 `cell` 转录项与 `kernelOutput` 走事件流推给订阅者，不装在响应里。
   */
  runInKernel: {
    request: z
      .object({
        expectedCellId: z.string().min(1).max(256).optional(),
        scriptVersion: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        previewOnly: z.boolean().optional(),
        sessionId: z.string().min(1),
        language: z.enum(["python", "R"]),
        code: z.string().min(1),
        inputPaths: z.array(z.string().min(1)).max(50).optional(),
      })
      .strict(),
    response: z.object({ cellId: z.string().min(1) }).strict(),
    mutating: true,
  },

  /**
   * 掐掉这台内核正在跑的那一段（笔记本，2026-08-26）。
   * 走内核运行时的 `abort(<对话>::<语言>)`——**按（对话, 语言）这一对定位**，
   * 因为一段对话可能同时挂着两台内核，中断必须指明是哪一台。
   */
  interruptKernel: {
    request: z.object({ sessionId: z.string().min(1), language: z.enum(["python", "R"]) }).strict(),
    response: z.object({}).strict(),
    mutating: true,
  },

  /**
   * **测试专用**（远端内核猝死与接回，7.31）：对这台装配上所有假 SSH 连接掐线（`dropLink`，只断链路、不碰内核进程），
   * 或在 DAWN 背后杀掉假机器起的所有内核（`killKernels`，模拟 OOM）。只在 `DAWN_FAKE_SSH=1` 时放行，
   * 否则回 `invalid_request`。e2e 与 `dev:mock` 用；生产界面没有入口。
   */
  fakeSshControl: {
    request: z.object({ do: z.enum(["dropLink", "killKernels"]) }).strict(),
    response: z.object({ count: z.number().int().nonnegative() }).strict(),
    mutating: true,
  },

  /**
   * 两个解释器路径（2026-08-10，作者定的机制）。
   *
   * *「我不是要求你扫描整个电脑，而是直接提供一个 R 解释器和 Python 解释器的
   * 路径即可。**只有配置了，我们才能调用**。」*
   *
   * 所以**没配的那个不给字段**——不是空串。空串会被读成「配了一个空路径」，
   * 而实情是「还没配」，界面据此说的话完全不同。
   */
  /**
   * **App 的默认工作目录**（4.11，2026-08-12，作者要的）。
   *
   * 作者：*「设置里面要增加一个 App 默认设置的工作目录，也就是初始化的目录，
   * windows 就默认设置在桌面，mac 默认家目录下设置一个 `DAWN` 的目录。」*
   *
   * **两处用它**：没给工作目录的那些对话落在这儿（此前落在应用数据目录里——
   * 一个用户永远找不到的地方），以及**选文件夹时从这儿起步**。
   *
   * 返回里带 `isDefault`：**「我没配过、这是系统给的默认值」与「我配的就是它」
   * 是两回事**——界面据此决定要不要说「默认」。
   */
  getDefaultWorkspace: {
    request: Empty,
    response: z
      .object({ path: z.string().min(1), isDefault: z.boolean() })
      .strict(),
    mutating: false,
  },

  /** 改默认工作目录。**传空串等于恢复系统默认** */
  /**
   * Token 用量（S21，2026-08-16）。
   *
   * **一次给全**：统计条、进度条、日历、饼图四块看的是同一份事实，
   * 拆成四个操作会让它们在同一屏上互相矛盾（四次查询之间可能又跑了一轮）。
   *
   * 口径写在 `store/usage.ts` 的文件头——**缓存读不进总数**、
   * **没记模型的不摊进任何模型**、**日期按本地时区切**。
   */
  getUsage: {
    request: z.object({}).strict(),
    response: z
      .object({
        total: NonNegInt,
        input: NonNegInt,
        output: NonNegInt,
        /** 缓存读。**不在 `total` 里**，各家含义不一，合并就是重复计 */
        cacheRead: NonNegInt,
        daily: z.array(z.object({ date: z.string(), tokens: NonNegInt }).strict()),
        byModel: z.array(
          z.object({ model: z.string().min(1), tokens: NonNegInt, runs: NonNegInt }).strict(),
        ),
        peak: z.object({ date: z.string(), tokens: NonNegInt }).strict().optional(),
        activeDays: NonNegInt,
        streak: z.object({ current: NonNegInt, longest: NonNegInt }).strict(),
        /** 有 token 但不知道是谁花的（外部 CLI、本版之前的历史） */
        unattributed: z.object({ runs: NonNegInt, tokens: NonNegInt }).strict(),
        /**
         * **跑过、但一个 token 都没记到的回合**（7.4）。
         *
         * 与 `unattributed` 是两回事：那边是「有 token，认不出模型」，
         * 这边是连 token 都没有。claude 的 ACP 适配器（0.16.2）
         * `session/prompt` 回执只有 `stopReason`，没有 usage
         * （2026-08-17 拿真适配器量的）。
         */
        silentTurns: NonNegInt,
        /** 活动洞察。**每一格都是数出来的，没有一个是估的** */
        activity: z
          .object({
            chats: NonNegInt,
            turns: NonNegInt,
            toolCalls: NonNegInt,
            distinctTools: NonNegInt,
            failedTurns: NonNegInt,
          })
          .strict(),
        /** 最常用的工具，最多十个 */
        topTools: z.array(z.object({ name: z.string().min(1), runs: NonNegInt }).strict()),
        /** 按项目，最多十个。**口径与 `byModel` 一致**，两者总数对得上 */
        byProject: z.array(
          z.object({ name: z.string().min(1), tokens: NonNegInt, runs: NonNegInt }).strict(),
        ),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 回答一次权限询问（A2，2026-08-16）。
   *
   * `optionId` **缺省 = 取消**——协议里那个 `outcome: "cancelled"`。
   * 它与「拒绝」不是一回事：拒绝是一个决定（agent 会据此改道），
   * 取消是「这一轮别做了」。混成一个的话，agent 收到的信号是错的。
   */
  stepQuestion: {
    request: z.object({ sessionId: z.string().min(1), requestId: z.string().min(1), questionId: z.string().min(1), action: QuestionActionSchema }).strict(),
    response: Empty,
    mutating: true,
  },
  answerQuestion: {
    request: z.object({ sessionId: z.string().min(1), requestId: z.string().min(1), answer: QuestionAnswerSchema.optional() }).strict(),
    response: Empty,
    mutating: true,
  },

  answerPermission: {
    request: z
      .object({
        sessionId: z.string().min(1),
        requestId: z.string().min(1),
        optionId: z.string().min(1).optional(),
      })
      .strict(),
    response: Empty,
    mutating: true,
  },

  /** 读取已配置 ACP 适配器的实际模型选项，不发送推理请求。 */
  getAcpModels: {
    request: z.object({ agentId: z.string().min(1) }).strict(),
    response: z.object({
      configId: z.string(),
      current: z.string().optional(),
      models: z.array(z.object({ id: z.string(), name: z.string(), description: z.string().optional() }).strict()),
    }).strict(),
    mutating: false,
  },

  /**
   * 改一个会话开关（A3，2026-08-16，只有 acp 会话有）。
   *
   * `value` 对 select 是 value id，对 boolean 是 `"1"` / `""`——
   * **线上那两者的形状不同**（boolean 要多带一个 `type` 字段），
   * 由运行时去分辨，协议这一层只有一个字符串。
   */
  getSessionPermission: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    response: SessionPermissionSchema,
    mutating: false,
  },

  setSessionConfigOption: {
    request: z
      .object({
        sessionId: z.string().min(1),
        configId: z.string().min(1),
        value: z.string(),
      })
      .strict(),
    response: Empty,
    mutating: true,
  },

  setDefaultWorkspace: {
    request: z.object({ path: z.string() }).strict(),
    response: z.object({ path: z.string().min(1), isDefault: z.boolean() }).strict(),
    mutating: true,
  },

  /**
   * 工具权限档位（2026-08-13）。
   *
   * **只有两档，因为只做得到两档。** 「问一句人」需要主进程↔界面的一次往返，
   * 那条路还没有；现在就把「请求批准」的名字占上、行为却是直接拒绝，
   * 正是规格 7.5 禁止的静默偏离。名字如实叫「拦下」，等询问通了再加。
   *
   * **这不是沙箱**：沙箱是操作系统层的强制隔离，这里是我们代码里的一道门——
   * 模型走我们包装过的工具时拦得住，绕过去拦不住。名字不许比能力大。
   */
  /**
   * 按科研目录结构初始化一个项目（2026-08-14）。
   *
   * **响应要说清它到底做了什么**：建了哪几个目录、约定写没写进去。
   * 「写了」与「没写因为你已经有一份」在界面上要说完全不同的话——
   * 混成一句「已初始化」，人就会以为约定生效了，而实际上没有。
   */
  previewScienceLayout: {
    request: z.union([
      z.object({ projectId: z.string().min(1) }).strict(),
      z.object({ remoteSessionId: z.string().min(1) }).strict(),
      z.object({ connectionId: z.string().min(1), path: remoteProjectPath }).strict(),
    ]),
    response: z.object({
      root: z.string(), enableReports: z.boolean().optional(), revision: z.string(), guide: z.string(), snippet: z.string(), readme: z.string(),
      instructions: z.enum(["new", "ready", "custom"]),
      missing: z.array(z.string()), existing: z.array(z.string()), conflicts: z.array(z.string()),
    }).strict(),
    mutating: false,
  },
  initScienceLayout: {
    request: z.union([
      z.object({ projectId: z.string().min(1), revision: z.string().optional() }).strict(),
      z.object({ remoteSessionId: z.string().min(1), revision: z.string().min(1) }).strict(),
      z.object({ connectionId: z.string().min(1), path: remoteProjectPath, revision: z.string().min(1) }).strict(),
    ]),
    response: z.union([
      z
        .object({
          /** 这次真正建出来的目录。**已经存在的不列**——它们不是这次的成果 */
          created: z.array(z.string()),
          instructions: z.literal("written"),
          file: z.string().min(1),
        })
        .strict(),
      z
        .object({
          created: z.array(z.string()),
          instructions: z.literal("skipped"),
          /** 挡住我们的是哪一份。**点名它**，否则人不知道去哪儿贴 */
          existingFile: z.string().min(1),
          reason: z.string().min(1),
          /** 该贴进去的那段。**给出来，别让人回头再问一遍** */
          snippet: z.string().min(1),
        })
        .strict(),
    ]),
    mutating: true,
  },

  getPermissionMode: {
    request: Empty,
    response: z.object({ mode: z.enum(["allow-all", "ask-risky", "deny-risky"]) }).strict(),
    mutating: false,
  },

  setPermissionMode: {
    request: z.object({ mode: z.enum(["allow-all", "ask-risky", "deny-risky"]) }).strict(),
    /** **回显现状**：看不见自己改成了什么，等于没改 */
    response: z.object({ mode: z.enum(["allow-all", "ask-risky", "deny-risky"]) }).strict(),
    mutating: true,
  },

  /**
   * `@` 引用的设置（7.23，2026-08-23，学自 dsh-at-file 的第二档）：
   * 粘贴进来的 `@` 算不算；文件名过滤规则——**全局一套 + 按工作区一套**，
   * 每条是「精确文件名 / 正则 + 是否区分大小写」。给了 `workspace` 才回那一套。
   */
  getAtFileSettings: {
    request: z.object({ workspace: z.string().optional() }).strict(),
    response: AtFileSettingsSchema,
    mutating: false,
  },

  setAtFileSettings: {
    request: z
      .object({
        ignorePasted: z.boolean().optional(),
        globalRules: z.array(FileRuleSchema).optional(),
        /** 要改哪个工作区的那一套；给了 `workspaceRules` 就必须给它 */
        workspace: z.string().optional(),
        workspaceRules: z.array(FileRuleSchema).optional(),
      })
      .strict()
      .refine((r) => r.workspaceRules === undefined || Boolean(r.workspace), { message: "改工作区的规则要说是哪个工作区" }),
    /** 回显现状 */
    response: AtFileSettingsSchema,
    mutating: true,
  },

  getInterpreters: {
    request: Empty,
    response: z
      .object({
        python: z.string().optional(),
        r: z.string().optional(),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 探测本机的 Python / R 解释器（首启向导，7.29）。只读、不存：每次点「检测」重探。
   * 候选来自设置 / kernelspec / PATH / 常见目录，每个真起一次拿版本与内核包在不在（`src/kernel/probe.ts`）。
   */
  probeInterpreters: {
    /**
     * 远程内核（7.30）：给了 `connectionId` 就探那台服务器（走登录 shell），
     * 没连着会先连；不给就探本机——与此前的行为一致。
     */
    request: z.object({ connectionId: z.string().min(1).optional() }).strict(),
    response: z
      .object({
        python: z.array(InterpreterCandidateSchema),
        r: z.array(InterpreterCandidateSchema),
      })
      .strict(),
    mutating: false,
  },

  /** 设一个解释器路径。**传空串等于清除**——那是「我不想配了」 */
  setInterpreter: {
    request: z
      .object({
        language: z.enum(["python", "R"]),
        /** 绝对路径。空串 = 清除 */
        path: z.string(),
      })
      .strict(),
    response: z
      .object({
        /** 存下来之后的现状。**回显是必须的**——看不见自己配了什么等于没配 */
        python: z.string().optional(),
        r: z.string().optional(),
        /**
         * 这条路径能不能用。**当场验，不等到建会话才炸**。
         * 三种实情各说各的话，见 `diagnoseInterpreter`。
         */
        problem: z.string().optional(),
      })
      .strict(),
    mutating: true,
  },

  /** 设一台服务器某门语言的解释器路径（远程内核，7.30）。**空串 = 清除**。回显整条连接记录 */
  setRemoteInterpreter: {
    request: z.object({ connectionId: z.string().min(1), language: z.enum(["python", "R"]), path: z.string() }).strict(),
    response: RemoteConnectionSchema,
    mutating: true,
  },

  /**
   * 列一层工作区目录（②-A′ · F2）。**不递归。**
   *
   * 递归会让「一次调用」的代价不可预期——一个 `node_modules` 就能让它跑几十秒。
   * 界面按需一层层要，代价始终有界。
   *
   * `ignored` 与 `omitted` **都要回**：忽略掉的与省略掉的如果不出声，
   * 人会以为那些文件不存在。
   */
  /**
   * 下载目录（批 4a，2026-08-17）。默认取 Electron 的 `app.getPath("downloads")`。
   *
   * **不按平台写死路径**：`~/Downloads` 与 `%USERPROFILE%\\Downloads` 是那类
   * 会坏在别人机器上的东西，而 `app.getPath` 还跟得上用户改过的系统设置。
   */
  getDownloadDir: {
    request: z.object({}).strict(),
    response: z.object({ path: z.string().min(1), isDefault: z.boolean() }).strict(),
    mutating: false,
  },
  setDownloadDir: {
    request: z.object({ path: z.string() }).strict(),
    response: z.object({ path: z.string().min(1), isDefault: z.boolean() }).strict(),
    mutating: true,
  },

  /**
   * 从一台服务器下载一个文件（批 4a）。兼容旧客户端；桌面入口使用startFileDownloadBatch。
   *
   * **它不等传完就返回**：返回一个 id，进度由 `transferStatus` 轮询。
   *
   * 为什么是轮询而不是推送：推送那条通道是**会话专属**的
   * （信封里带 `sessionId`，`events.ts` 写着「是这段对话自己的事」），
   * 而传输不是会话事件——硬塞进去是撒谎。而另开一条推送通道，
   * 相对 200ms 轮询的全部收益，在一根进度条上人眼看不出来。
   */
  startDownload: {
    request: z
      .object({ connectionId: z.string().min(1), path: z.string().min(1) })
      .strict(),
    response: z
      .object({ transferId: z.string().min(1), name: z.string().min(1), target: z.string().min(1) })
      .strict(),
    mutating: true,
  },
  /**
   * 往一台服务器上传一个本机文件（批 4b，2026-08-17）。
   *
   * **同名要问人**，所以这个操作有两种回法：目标已存在且 `onConflict` 是
   * `ask` 时，它**什么都不做**，回一句「撞名了」，由界面去问；
   * 人选完再叫一次，带上 `overwrite` 或 `keepBoth`。
   *
   * 默默覆盖是这里唯一不能选的：**你可能正在覆盖昨天那一版数据**。
   */
  /**
   * 删一个文件（批 5，2026-08-17）。
   *
   * **本地与远端不是同一个操作**，返回值把这件事说出来：
   * 本地走 Electron 的废纸篓（`trashed: true`，**后悔得回来**），
   * 远端只有 SFTP `unlink`（`trashed: false`，**没了就是没了**）。
   *
   * 界面据此把按钮文案与确认框写成两套——同一颗按钮、同一个「删除」二字，
   * 一边可恢复一边不可恢复，**这次的代价是数据**。
   */
  /**
   * 一个路径是什么、有多大（批 5 之二，2026-08-17）。
   *
   * **删目录之前用它把确认框填满**：作者定的是
   * *「自己要为自己的数据负责」*——而负责的前提是**知道自己要删掉什么**。
   * 一个只写着 `out/` 的确认框给不了这个。
   *
   * `counted` 是 `partial` 时，`files` / `bytes` 的意思是「**至少**这么多」。
   * 远端遍历可能很慢，**给它上界，数不完就如实说**——
   * 编一个数字比不给数字更坏。
   */
  /**
   * 审阅：**跟 `git HEAD` 比，这个项目现在改了什么**（2026-08-18）。
   *
   * 作者定的口径：*「和 Codex 一样，和 git HEAD 比」*。于是它答的是**累计**
   * ——从上次提交到现在。这与账本那套「这段会话以来」是**两个口径，刻意分开**。
   *
   * ## 两个来源，而且必须分得开
   *
   * `tracked` 是仓库里的改动（**会被提交的**）；`produced` 是
   * **账本记得、而 git 看不见的**那些——`out/`、`data/raw/` 这类目录写进
   * `.gitignore` 是科研仓库的常态，于是一次分析生成 40 张图，
   * `git diff HEAD` 会说**什么都没变**。
   *
   * **一个说「无变更」的审阅面板，而你刚跑完一整轮分析**——
   * 那正是这个项目最忌讳的失效形状。git 答不出的那一半，账本答得出。
   */
  reviewChanges: {
    request: z.object({ projectId: z.string().min(1) }).strict(),
    response: z
      .object({
        /** `none` = 这个工作区不是 git 仓库。**如实说「不知道」，不编** */
        baseline: z.enum(["head", "none"]),
        /** **这一屏混着你自己手改的东西**：本阶段没有 worktree 隔离，分不清 */
        mayIncludeUserEdits: z.boolean(),
        tracked: z.array(
          z
            .object({
              path: z.string().min(1),
              status: z.enum(["modified", "added", "deleted"]),
              added: NonNegInt,
              removed: NonNegInt,
              binary: z.literal(true).optional(),
            })
            .strict(),
        ),
        /** 账本记得、git 看不见的那些产物 */
        produced: z.array(z.object({ path: z.string().min(1) }).strict()),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 一个文件跟 `HEAD` 比的逐行 diff（2026-08-18）。
   *
   * **未跟踪的文件也要给得出**——`git diff HEAD -- 新文件` 什么都不给，
   * 而「新加的那些」恰恰最需要看。那一支走 `--no-index` 跟 `/dev/null` 比。
   */
  fileDiff: {
    request: z.object({ projectId: z.string().min(1), path: z.string().min(1) }).strict(),
    response: z
      .object({
        /** 统一 diff 原文。**空串 = 真的一行都没变**（比如只改了权限） */
        diff: z.string(),
        /** 太长时截断了多少。**不静默截断**（规格 7.5） */
        truncated: z.object({ keptLines: NonNegInt, totalLines: NonNegInt }).strict().optional(),
        /**
         * **表格文件才有的结构化摘要**（2026-08-18，作者选的甲）。
         *
         * 逐行 diff 是为代码发明的，用在数据表上会骗人：改一个列名它说
         * 「每一行都变了」，一列换单位（g → mg）它还是说「每一行都变了」，
         * 重排它说「全文件重写」。**后两种是数据分析里天天发生的事**，
         * 而逐行 diff 在那两种情况下信息量接近零。
         *
         * 所以表格文件在 diff **上方**多一句结构化的话，下面仍是那份逐行差异——
         * 两者都在，人自己决定信哪个。
         *
         * **缺席 = 这个文件没有摘要可说**（不是表 / 是新增的 / 工作区里已经没了），
         * 与 `kind: "skipped"`（是表，但比不动）是两回事。
         */
        table: z
          .discriminatedUnion("kind", [
            z
              .object({
                kind: z.literal("diff"),
                rows: z
                  .object({ before: NonNegInt, after: NonNegInt, added: NonNegInt, removed: NonNegInt })
                  .strict(),
                columns: z.array(
                  z
                    .object({
                      kind: z.enum(["added", "removed", "renamed"]),
                      name: z.string(),
                      /** 改名时的旧名字。**「改名」与「删一个加一个」不是同一句话** */
                      from: z.string().optional(),
                    })
                    .strict(),
                ),
                /** **整列被同一个因子乘过**。`g → mg` 一句话说完，不必逐行看 */
                scaled: z.array(z.object({ column: z.string(), factor: z.number() }).strict()),
                /** 变了的格（**不含**被上面两条解释掉的）。只给前若干个 */
                cells: z.array(
                  z
                    .object({ row: NonNegInt, column: z.string(), from: z.string(), to: z.string() })
                    .strict(),
                ),
                /** 一共多少格变了。**给了上限就要说清总数**，不静默截断 */
                cellsTotal: NonNegInt,
                /** **一行都没少，只是顺序变了**——那时逐行 diff 会说「全文件重写」 */
                reordered: z.literal(true).optional(),
              })
              .strict(),
            /**
             * 是表，但**没比**。太大时只比前面一段会得出错的结论
             * （前 200 行互为置换 ≠ 一行都没少），**宁可说没比**。
             */
            z.object({ kind: z.literal("skipped"), reason: z.string().min(1) }).strict(),
          ])
          .optional(),
      })
      .strict(),
    mutating: false,
  },

  pathInfo: {
    request: z
      .object({
        projectId: z.string().min(1).optional(),
        connectionId: z.string().min(1).optional(),
        path: z.string().min(1),
      })
      .strict()
      .refine((r) => Boolean(r.projectId) !== Boolean(r.connectionId), {
        message: "projectId 与 connectionId 要给且只给一个",
      }),
    response: z
      .object({
        directory: z.boolean(),
        files: NonNegInt,
        bytes: NonNegInt,
        counted: z.enum(["complete", "partial"]),
      })
      .strict(),
    mutating: false,
  },

  deletePath: {
    request: z
      .object({
        projectId: z.string().min(1).optional(),
        connectionId: z.string().min(1).optional(),
        path: z.string().min(1),
      })
      .strict()
      .refine((r) => Boolean(r.projectId) !== Boolean(r.connectionId), {
        message: "projectId 与 connectionId 要给且只给一个",
      }),
    response: z.object({ trashed: z.boolean() }).strict(),
    mutating: true,
  },

  startUpload: {
    request: z
      .object({
        connectionId: z.string().min(1),
        /** 传到那台机器的这个目录（绝对路径） */
        dir: z.string().min(1),
        /** 本机上那个文件的绝对路径。**由原生选择器给**，界面不自己拼 */
        localPath: z.string().min(1),
        onConflict: z.enum(["ask", "overwrite", "keepBoth"]).default("ask"),
      })
      .strict(),
    response: z.discriminatedUnion("kind", [
      /** 撞名了，**没开始传**。界面去问「覆盖 / 另存一份 / 取消」 */
      z.object({ kind: z.literal("conflict"), name: z.string().min(1) }).strict(),
      z
        .object({
          kind: z.literal("started"),
          transferId: z.string().min(1),
          /** 最终落在那台机器的哪儿。**另存一份时它与原名不同**，要说得出来 */
          target: z.string().min(1),
        })
        .strict(),
    ]),
    mutating: true,
  },

  startFileUploadBatch: { request: z.object({ connectionId: z.string().min(1), sources: z.array(z.string().min(1)).min(1).max(10000), targetParent: z.string().min(1) }).strict(), response: TransferBatchSchema, mutating: true },
  startFileDownloadBatch: { request: z.object({ connectionId: z.string().min(1), path: z.string().min(1), targetParent: z.string().min(1).optional() }).strict(), response: TransferBatchSchema, mutating: true },
  startDirectoryTransfer: { request: DirectoryTransferRequest, response: TransferBatchSchema, mutating: true },
  listTransferBatches: { request: z.object({}).strict(), response: z.array(TransferBatchSchema), mutating: false },
  getTransferBatch: { request: z.object({ batchId: z.string().min(1), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(100).optional(), filter: z.enum(["all", "attention"]).optional() }).strict(), response: TransferDetailSchema, mutating: false },
  cancelTransferBatch: { request: z.object({ batchId: z.string().min(1) }).strict(), response: z.object({}).strict(), mutating: true },
  retryTransferBatch: { request: z.object({ batchId: z.string().min(1) }).strict(), response: z.object({}).strict(), mutating: true },
  resolveTransferConflict: { request: z.object({ batchId: z.string().min(1), entryId: z.string().min(1), action: z.enum(["overwrite", "keepBoth", "skip"]) }).strict(), response: z.object({}).strict(), mutating: true },

  transferStatus: {
    request: z.object({ transferId: z.string().min(1) }).strict(),
    response: z
      .object({
        transferred: NonNegInt,
        /** 总共多大。**取不到就缺席**，不拿 0 冒充——那会让进度条一直是满的 */
        total: NonNegInt.optional(),
        state: z.enum(["running", "done", "failed", "cancelled"]),
        /** 失败的原因。**原样给**——「权限不够」和「连接断了」要分得出来 */
        error: z.string().min(1).optional(),
      })
      .strict(),
    mutating: false,
  },
  cancelTransfer: {
    request: z.object({ transferId: z.string().min(1) }).strict(),
    response: z.object({}).strict(),
    mutating: true,
  },

  ...fileBrowserOperations,

  listDirectory: {
    request: z
      .object({
        /** 本地：这个项目的工作区。与 `connectionId` **二选一** */
        projectId: z.string().min(1).optional(),
        sessionId: z.string().min(1).optional(),
        /**
         * 远端：这台服务器（②-B 的连接 id，7.5 起）。
         *
         * **给了它，`path` 就是那台机器上的绝对路径**——本地那条是
         * 相对工作区的，两者不能混：一句 `out/` 在两台机器上指两个地方。
         */
        connectionId: z.string().min(1).optional(),
        /** 本地时相对工作区（**空串 = 根目录**，绝对路径会被拒）；远端时是绝对路径 */
        path: z.string().default(""),
        includeIgnored: z.boolean().optional(),
      })
      .strict()
      .refine((r) => [r.projectId, r.sessionId, r.connectionId].filter(Boolean).length === 1, {
        // **两个都给或都不给，都是调用方没想清楚在看哪台机器**
        message: "projectId、sessionId 与 connectionId 要给且只给一个",
      }),
    response: z
      .object({
        path: z.string(),
        entries: z.array(
          z
            .object({
              name: z.string(),
              kind: z.enum(["file", "dir"]),
              /** 目录没有这个字段——**目录的「大小」是个误导** */
              size: z.int().min(0).optional(),
              // ISO 时间串。此处不复用 entities 的 `Iso`（它没导出）
              modifiedAt: z.string().min(1),
            })
            .strict(),
        ),
        ignored: z.int().min(0),
        omitted: z.int().min(0),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 按文件名搜（7.16，dock-polish ③）。**有预算、截断出声**：
   * 命中 200 / 看过 10 万条 / 4 秒，停在哪条就说哪条。走法见 `files/search.ts`。
   */
  searchFiles: {
    request: z
      .object({
        projectId: z.string().min(1).optional(),
        sessionId: z.string().min(1).optional(),
        connectionId: z.string().min(1).optional(),
        /** 从哪儿搜起：本地相对工作区（空 = 根），远端绝对路径 */
        path: z.string().default(""),
        query: z.string().min(1),
      })
      .strict()
      .refine((r) => [r.projectId, r.sessionId, r.connectionId].filter(Boolean).length === 1, {
        message: "projectId、sessionId 与 connectionId 要给且只给一个",
      }),
    response: z
      .object({
        matches: z.array(z.object({ path: z.string(), kind: z.enum(["file", "dir"]) }).strict()),
        visited: z.int().min(0),
        skippedDirs: z.int().min(0),
        unreadable: z.int().min(0),
        truncated: z.enum(["matches", "visited", "time"]).optional(),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 读一个文件供预览（②-A′ · F2）。**只读。**
   *
   * 三态：文本 / 图片 / 其它。**「其它」必须说清是什么、多大**——
   * 一片空白会被读成「这个文件是空的」。
   */
  ...pdfReadingOperations,
  ...pdfOcrOperations,
  ...pdfResearchOperations,
  ...pdfRangeOperations,
  ...advancedLibraryOperations,
  readFile: {
    request: z
      .object({
        /** Thumbnail reads must use the session root, including server projects. */
        resultThumbnail: z.boolean().optional(),
        previewSessionId: z.string().min(1).optional(),
        projectId: z.string().min(1).optional(),
        /** 远端：这台服务器（7.5 起）。**给了它，`path` 是绝对路径** */
        connectionId: z.string().min(1).optional(),
        /**
         * 按会话读（7.25）：`path` 相对**这段会话自己的工作区**。临时「项目」的 workspace 是 scratch 根，
         * 会话住在根下一层——产物清单（`listArtifacts`）的相对路径是按会话工作区记的，按 projectId 读会差一层。
         */
        sessionId: z.string().min(1).optional(),
        path: z.string().min(1),
      })
      .strict()
      .refine(r => !r.resultThumbnail || !!r.sessionId)
      .refine((r) => [r.projectId, r.connectionId, r.sessionId].filter(Boolean).length === 1, {
        message: "projectId、connectionId、sessionId 要给且只给一个",
      }),
    response: FileContentSchema,
    mutating: false,
  },

  /**
   * 用系统程序打开工作区里的一个文件（②-A′ · F3）。
   *
   * **它仍然走同一个路径守卫**——直接给绝对路径调 `shell.openPath`
   * 等于把刚建好的守卫绕过去。这里收的是**工作区内的相对路径**，
   * 由后端解析并校验之后才交给系统。
   */
  openExternally: {
    request: z.object({ projectId: z.string().min(1), path: z.string().min(1) }).strict(),
    /** 系统拒绝时的说明。**打不开要出声**，不是静静地什么都不发生 */
    response: z.object({ problem: z.string().optional() }).strict(),
    mutating: false,
    sideEffects: true, // 拉起外部应用打开文件(审查 debug F2)
  },

  /**
   * 删掉一个会话（2026-08-10）。
   *
   * **账本不动。** 账本记的是「对你的文件发生过什么」，那件事不因为
   * 你删掉一个会话就没发生（不变式 5）。响应里如实回还剩多少条——
   * 让人看得见「我删的是会话，不是历史」。
   */
  deleteSession: {
    request: z.object({ sessionId: z.string().min(1) }).strict(),
    /**
     * `transcriptTrashed`（7.18）：会话目录（pi 的 jsonl、工具输出转储）**真的进了废纸篓**才是 true。
     * 此前这个操作只删数据库那一行，界面却说「删掉对话记录」——说多了。
     * 没有目录（还没说过话）或废纸篓不可用时是 false，理由在 `problem` 里。
     */
    response: z.object({ ledgerKept: z.int().min(0), transcriptTrashed: z.boolean(), problem: z.string().optional() }).strict(),
    mutating: true,
  },

  /* ── 定时任务（7.19，schedule，学自 dsh-automation） ─────────────────────── */

  listSchedules: {
    request: Empty,
    response: z
      .object({
        schedules: z.array(ScheduleSummarySchema),
        /** DAWN 关着的时候不跑——界面要常驻说这句；这里顺便把「下一次是什么时候」给出来 */
        nextDueAt: z.string().optional(),
      })
      .strict(),
    mutating: false,
  },

  /** 建一条。`workspace`（本机项目）与 `connectionId`（服务器）二选一 */
  createSchedule: {
    request: z
      .object({
        name: z.string().min(1),
        prompt: z.string().min(1),
        schedule: ScheduleSpecSchema,
        agentId: z.string().min(1),
        workspace: z.string().min(1).optional(),
        connectionId: z.string().min(1).optional(),
        /** 缺省「拦危险的」——无人值守的边界是收紧的，不是放开的 */
        permission: PermissionTierSchema.optional(),
      })
      .strict()
      .refine((r) => Boolean(r.workspace) !== Boolean(r.connectionId), { message: "workspace 与 connectionId 要给且只给一个" }),
    response: ScheduleSummarySchema,
    mutating: true,
  },

  /** 改名字 / 说明 / 计划 / 暂停恢复。**改了版本号 +1**，已排队的那次按旧的跑 */
  updateSchedule: {
    request: z
      .object({
        id: z.string().min(1),
        name: z.string().min(1).optional(),
        prompt: z.string().min(1).optional(),
        schedule: ScheduleSpecSchema.optional(),
        status: z.enum(["active", "paused"]).optional(),
        permission: PermissionTierSchema.optional(),
      })
      .strict(),
    response: ScheduleSummarySchema,
    mutating: true,
  },

  /** 删定义；**运行记录留着** */
  deleteSchedule: {
    request: z.object({ id: z.string().min(1) }).strict(),
    response: z.object({}).strict(),
    mutating: true,
  },

  /** 立即跑一次：不管暂停、不管到期，照样全新会话 */
  runScheduleNow: {
    request: z.object({ id: z.string().min(1) }).strict(),
    response: ScheduleRunSchema,
    mutating: true,
  },

  listScheduleRuns: {
    request: z.object({ id: z.string().min(1).optional(), limit: z.int().min(1).max(500).default(100) }).strict(),
    response: z.object({ runs: z.array(ScheduleRunSchema) }).strict(),
    mutating: false,
  },

  /**
   * 把一段对话导成 markdown（7.21，codex-polish ④）。落到下载目录（或给的 `dir`），回路径。
   * **只导本次运行里追踪着的转录**：这个进程没见过的会话导不了，如实说，不去翻 pi 的 jsonl 硬拼。
   */
  exportSession: {
    request: z.object({ sessionId: z.string().min(1), dir: z.string().min(1).optional() }).strict(),
    response: z.object({ path: z.string().min(1), turns: z.int().min(0) }).strict(),
    mutating: true,
  },

  /**
   * 把笔记本（转录里派生的 cell：agent 的 `run_code` + 你敲的 `cell`，含输出）导成 `.ipynb` 或 `.md`（7.28）。
   * 目录规则与 `exportSession` 同一条（`export-dir.ts`）：项目会话 → `<项目>/docs/`，普通会话 → 下载路径。
   * 没有 cell → `invalid_request`，不写空文件。
   */
  exportNotebook: {
    request: z.object({ sessionId: z.string().min(1), format: z.enum(["ipynb", "md"]), dir: z.string().min(1).optional() }).strict(),
    response: z.object({ path: z.string().min(1), cells: z.int().min(0) }).strict(),
    mutating: true,
  },

  /* ── 归档（7.18，session-archive，学自 dsh-archive-manager）：藏，不是删 ── */

  /** 归档 / 取消归档。记账位不动——取消归档回原来的位置。运行中的会话照样可以归档（只是从侧栏藏起来） */
  setSessionArchived: {
    request: z.object({ sessionId: z.string().min(1), archived: z.boolean() }).strict(),
    response: z.object({}).strict(),
    mutating: true,
  },

  /** 全部归档了的，跨项目，最近归档的在前；每条带它的项目名好分组 */
  listArchivedSessions: {
    request: Empty,
    response: z
      .object({
        sessions: z.array(SessionSummarySchema.extend({ projectName: z.string(), workspace: z.string() })),
      })
      .strict(),
    mutating: false,
  },

  /** 删掉全部归档了的（每条走 `deleteSession` 同一条路）。回真的删了几个、几个目录进了废纸篓 */
  deleteArchivedSessions: {
    request: Empty,
    response: z.object({ deleted: z.int().min(0), transcriptsTrashed: z.int().min(0), problems: z.array(z.string()) }).strict(),
    mutating: true,
  },

  /**
   * 会话全文搜索（8.5，2026-09-27，spec `2026-09-27-会话全文搜索-design.md`）。**只读**。
   *
   * 搜 native 会话的 pi 记录——你说的、agent 回的、工具的参数与输出——不建索引，扫 + 按文件缓存（spec §6）。
   * 匹配规则在 `search-match.ts`：界面跳过去时数「第几处」用的是同一份。
   *
   * - `itemId`：与点开后转录里那一条的 id 同一套（`还原成条目` 给的）；`nth`：这段对话里第几处命中（从 0 数），
   *   这次运行里早就活着的对话 id 对不上时按它找（spec §7）。
   * - **截断出声**：`truncated` 说是段数超了 `limit`（`sessions`，`matchedSessions` 是真总数）还是到了 5 秒（`time`，`scanned` / `total`）；
   *   `notSearchable`（外部 CLI / ACP / 终端 / 内核会话）、`unreadable`（坏文件、没权限）、`tooLarge`（单个记录超过 32 MB）各有一个数。
   * - `lastAt`：命中那几条里最新的时刻；记录里没有时刻时退回文件的修改时间。卡片按它从新到旧排。
   */
  searchSessionContent: {
    request: z
      .object({
        /** 「至少两个字」按码点数、空白不算（`够长`，界面同一个判定） */
        query: z.string().trim().max(200).refine(够长, { message: "至少两个字" }),
        limit: z.int().min(1).max(100).optional(),
      })
      .strict(),
    response: z
      .object({
        sessions: z.array(
          z
            .object({
              sessionId: z.string().min(1),
              projectId: z.string().min(1).optional(),
              title: z.string().min(1).optional(),
              /** 卡上写的「在哪」：普通对话（临时项目）没有这个字段 */
              place: z.object({ kind: z.enum(["project", "server"]), name: z.string().min(1) }).strict().optional(),
              archived: z.boolean(),
              lastAt: z.string().min(1),
              hits: z.array(
                z
                  .object({
                    itemId: z.string().min(1),
                    nth: z.int().min(0),
                    where: z.enum(["user", "agent", "toolInput", "toolResult"]),
                    toolName: z.string().min(1).optional(),
                    snippet: z.string(),
                    marks: z.array(z.tuple([z.int().min(0), z.int().min(0)])),
                    at: z.string().min(1).optional(),
                  })
                  .strict(),
              ),
              moreHits: z.int().min(0),
            })
            .strict(),
        ),
        matchedSessions: z.int().min(0),
        total: z.int().min(0),
        scanned: z.int().min(0),
        notSearchable: z.int().min(0),
        unreadable: z.int().min(0),
        tooLarge: z.int().min(0),
        truncated: z.enum(["sessions", "time"]).optional(),
        elapsedMs: z.int().min(0),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 从工作台移除一个项目（2026-08-10）。
   *
   * **绝不删除磁盘上的文件夹。** 移除的是工作台里的一条记录，
   * 连同它名下的会话与账本（账本本来就是按项目组织的，项目没了它没有归属）。
   *
   * 响应回**真的删了多少**，不是一句「已删除」——
   * 不可逆的操作要能事后对账。
   */
  deleteProject: {
    request: z.object({ projectId: z.string().min(1), retainedRevision:z.string().optional(),deleteRetained:z.literal(true).optional() }).strict(),
    response: z
      .object({ sessionsDeleted: z.int().min(0), runsDeleted: z.int().min(0), workspace: z.string(),retentionCleanup:z.string().optional() })
      .strict(),
    mutating: true,
  },

  /**
   * 删除前的影响面（2026-08-10）。
   *
   * **确认框上要摆真数字**，不是「确定要删除吗？」。
   * 界面手里没有这些数（会话列表只装当前项目的，账本更是分页的），
   * 所以问后端要——**猜一个数字比不给数字更坏**。
   */
  deletionImpact: {
    request: z.object({ projectId: z.string().min(1) }).strict(),
    response: z.object({ sessions: z.int().min(0), runs: z.int().min(0), workspace: z.string(),retained:z.object({count:z.number().int().nonnegative(),bytes:z.number().int().nonnegative(),revision:z.string()}).optional() }).strict(),
    mutating: false,
  },

  /**
   * pi 认识的全部 provider（2026-08-10）。
   *
   * **与 `getProviders` 不是一回事**：那一份是「providers.yaml 里声明过的 agent
   * 各自用了哪个 provider」——**「我配过谁」**；这一份是 pi 的模型目录里出现过的
   * 全部 provider——**「我能配谁」**。作者机器上前者是 1，后者是 39。
   *
   * 目录取不到时**如实说取不到**（`problem`），不返回一个短清单——
   * **缺失不等于不支持**，而一个悄悄变短的清单没有任何人会发现。
   */
  listKnownProviders: {
    request: z.object({}).strict(),
    response: z
      .object({
        providers: z.array(z.string().min(1)),
        /**
         * 每个 provider 有哪些模型（2026-08-10）。
         *
         * **必须在这里给**：`getProviders` 的 `available` 只覆盖**配置里用到的**
         * 那几个，而「想加一个新 agent」恰恰是在给一个**还没被用到**的 provider
         * 挑模型——那时前者是空的。
         */
        models: z.record(z.string(), z.array(z.string())).optional(),
        endpointDefaults: z.record(z.string(), z.object({
          baseUrl: z.string().optional(),
          api: z.string().optional(),
          modelDefaults: z.record(z.string(), z.object({ api: z.string().min(1), baseUrl: z.string().optional() }).strict()).optional(),
        }).strict()).optional(),
        /**
         * **这些 provider 的地址 pi 不自带**，得人自己填
         * （Bedrock / Azure / Vertex / Cloudflare×2 / opencode×2 / radius）。
         * 界面据此给它们一个输入框——不给的话，填了 key 也连不上而没人知道为什么。
         */
        needsBaseUrl: z.array(z.string()).optional(),
        /**
         * **整家都走 Anthropic 协议**的那几个（7.35）。这条协议的地址不带 `/v1`——
         * SDK 自己拼 `/v1/messages`，填了 `https://x/v1` 就是 404。界面据此提醒。
         */
        anthropicProtocol: z.array(z.string()).optional(),
        /**
         * 已经写下的连接设置（2026-08-10 由 `baseUrls` 扩成这个）。
         *
         * **只回写过的**，没写过的不给键——空对象会被读成「写过，但都是空的」，
         * 而那与「没写过」在界面上要说两句不同的话。
         *
         * 三样一起回：设置里那个编辑器要能改任何一项，
         * 只回地址的话「协议」与「模型清单」每次打开都是空的，
         * 看起来像被清掉了。
         */
        connections: z
          .record(
            z.string(),
            z
              .object({
                baseUrl: z.string().optional(),
                api: z.string().optional(),
                models: z.array(z.string()).optional(),
              })
              .strict(),
          )
          .optional(),
        problem: z.string().optional(),
      })
      .strict(),
    mutating: false,
  },

  /**
   * 这个会话准入时的环境快照（②-B · S17）。
   *
   * **三态**，与 `listVariables` 同一条纪律：
   *   - 不支持（内核语言不是 Python/R）→ 说清为什么
   *   - 还没拿到（探测失败、会话刚起）→ 说清为什么，**不给一份空快照**
   *   - 拿到了 → 完整快照 + 它的内容指纹
   *
   * **一份空快照会被读成「这个环境什么都没有」**，而实情是「我们没问到」。
   *
   * 返回的是**准入时刻**冻结的那一份，不是现在重新探的
   * （Rho 的禁令：不得回头探测当前库）。
   */
  getEnvironment: {
    request: z.object({
      sessionId: z.string().min(1),
      kernel: z.object({ language: z.enum(["python", "R"]), instanceId: z.string().min(1) }).strict().optional(),
    }).strict(),
    /**
     * **两种快照，各自一支**（②-B · R5，2026-08-13）。
     *
     * 内核快照答的是「这个解释器里有什么」，机器快照答的是「这台机器是什么」——
     * 计划 §3.4：*「两种环境快照，不共用一个名字。」* 塞进一个对象、
     * 靠可空字段区分的话，界面就能写出「版本是 undefined」这种句子，
     * 而真相是**它问错了问题**。
     *
     * `kind` 是判别子；`captured` 留着，因为界面上「有没有」与「是哪一种」
     * 是先后两个问题。
     */
    response: z.union([
      z.object({ captured: z.literal(false), reason: z.string().min(1) }).strict(),
      z
        .object({
          captured: z.literal(true),
          kind: z.literal("kernel"),
          /** 内容指纹。**同一个环境的两个会话给同一个 id** */
          id: z.string().min(1),
          language: z.enum(["python", "R"]),
          version: z.string(),
          executable: z.string(),
          platform: z.string(),
          libraryPaths: z.array(z.string()),
          packages: z.array(z.object({ name: z.string(), version: z.string() }).strict()),
          /** 实际装了多少。**与 `packages.length` 不同即为被截断**（规格 7.5） */
          packagesTotal: z.int().min(0),
          /**
           * 远程内核（7.30）：这台内核在哪台机器上。与 `shell` 分支的 `where` 同形——
           * **本机内核不带这个字段**，缺席就是本机，不是「远程但不知道是哪台」。
           */
          where: z.object({ connectionId: z.string().min(1) }).strict().optional(),
        })
        .strict(),
      z
        .object({
          captured: z.literal(true),
          kind: z.literal("shell"),
          id: z.string().min(1),
          /** 哪台机器。**本地就说本地**，远端给那条连接的 id */
          where: z.union([
            z.literal("local"),
            z.object({ connectionId: z.string().min(1) }).strict(),
          ]),
          /**
           * 底下这些**全是可选的**，而且缺席就是缺席：
           * 精简容器里没有 `/etc/os-release`、没有 `nproc`、甚至没有 `git`。
           * 那时少几个字段，比编几个值出来诚实（规格 7.5）。
           */
          os: z.string().optional(),
          osRelease: z.string().optional(),
          distro: z.string().optional(),
          arch: z.string().optional(),
          cpus: z.int().min(1).optional(),
          memoryKib: z.int().min(1).optional(),
          tools: z
            .record(
              z.string(),
              z.object({ path: z.string(), version: z.string().optional() }).strict(),
            )
            .optional(),
          workspace: z.string().optional(),
          /** **不知道就没有这个字段**：它不等于「不是 git 仓库」 */
          workspaceIsGitRepo: z.boolean().optional(),
        })
        .strict(),
    ]),
    mutating: false,
    sideEffects: true, // 探环境要起内核 / 连远端(审查 debug F2)
  },

  /**
   * 会话改名（2026-08-10）。
   *
   * 作者：*「可以置顶，可以挪动对话的顺序，可以重命名，可以删除。」*
   *
   * **空串等于清掉**，回到自动标题「新会话」——而不是存一个空标题，
   * 那在界面上是一行空白，看起来像加载失败。
   */
  renameSession: {
    request: z.object({ sessionId: z.string().min(1), title: z.string().max(200) }).strict(),
    response: z.object({}).strict(),
    mutating: true,
  },

  /** 置顶／取消置顶。**只是分组，不是另一种序**——两组各自按位置排 */
  setSessionPinned: {
    request: z.object({ sessionId: z.string().min(1), pinned: z.boolean() }).strict(),
    response: z.object({}).strict(),
    mutating: true,
  },

  /**
   * 上移／下移一格。
   *
   * **只在同一组里换**（置顶的和没置顶的各排各的）——跨组换等于偷偷改了置顶状态。
   * **已经在头/尾时如实回 `moved: false`**，不假装成功也不报错：
   * 「没得动了」是一个正常结果。
   */
  moveSession: {
    request: z
      .object({ sessionId: z.string().min(1), direction: z.enum(["up", "down"]) })
      .strict(),
    response: z.object({ moved: z.boolean() }).strict(),
    mutating: true,
  },

  /**
   * 按给定顺序重排会话（拖拽排序，2026-08-10）。
   *
   * **客户端发完整顺序，服务端一次写完。** 在客户端算「插在 A 与 B 之间」的
   * 位置需要间隙分配，间隙用光还得重排——那是把服务端的活搬到客户端，
   * 再把重排变成一个偶发事件。
   *
   * **不属于这个项目的 id 会被忽略**（不是报错、也不是照写）——
   * 照写会让一条会话被挪进别人的项目里。响应回**真正重排了几条**。
   */
  reorderSessions: {
    request: z
      .object({ projectId: z.string().min(1), orderedIds: z.array(z.string().min(1)).max(1000) })
      .strict(),
    response: z.object({ reordered: z.int().min(0) }).strict(),
    mutating: true,
  },

  /**
   * 写一个 provider 的连接设置（2026-08-10）。
   *
   * pi 自带 40 个 provider 的地址，**有 8 个不自带**——它们跟账号、区域、
   * 项目走（Azure 的 deployment、Vertex 的 project、Cloudflare 的 account id）。
   * 而**自带地址的那 32 个也得能改**：作者在 platform.kimi.com 买的按量 API
   * 与 pi 自带的 Kimi For Coding 订阅线不是一条路，填对了 key 照样 401。
   *
   * **三样一起给，是全量替换那一条**，不是打补丁。
   * 打补丁的话「把 api 清空」表达不出来——而清空正是「我填错了，
   * 回到 pi 的默认」唯一的说法。
   *
   * **三样全空 = 取消覆盖。** 存一个空地址会让请求打到空处，
   * 而报错与「你填空了」毫无关系。
   *
   * `apiKey` **不在这里**：它走 `setCredential` 进 OS 的加密存储。
   * 这个操作写的是 `providers.yaml`，一份用户随时会打开来读的明文文件。
   */
  setProviderConnection: {
    request: z
      .object({
        providerId: z.string().min(1),
        baseUrl: z.string().max(providerLimits.baseUrl).optional(),
        api: z.string().max(providerLimits.api).optional(),
        /** 这个端点有哪些模型。**自建端点必须给**——pi 猜不出你的 vLLM 上跑着什么 */
        models: z.array(z.string().min(1)).max(providerLimits.models).optional(),
      })
      .strict(),
    response: z.object({}).strict(),
    mutating: true,
  },

  acquireLease: {
    request: z.object({ sessionId: z.string().min(1), holder: HolderSchema }),
    response: z.object({
      sessionId: z.string(),
      holder: HolderSchema,
      expiresAt: z.iso.datetime({ offset: true }),
      fingerprint: z.string(),
    }),
    mutating: true,
  },

  /* ── 应用内更新（2026-09-06，规格 `2026-09-06-应用内更新-design.md`）────── */

  /**
   * 六个操作**回同一个信封**：完整状态 + 那个开关。
   *
   * 让每个操作只回自己那一小片，界面就得自己把几片拼成「现在到底怎么了」——
   * 而那份拼法会与后端的算法慢慢分家。**回一整份，界面就没有可以算错的东西。**
   */
  checkUpdate: {
    /** `force` = 人在「关于」里亲手点的：无视 24 小时节流（规格 U2） */
    request: z.object({ force: z.boolean().optional() }).strict(),
    // 要联网，所以 readOnly 模式该拦（`只读模式该拦` 看的就是这个）
    mutating: false,
    sideEffects: true,
    response: 更新回执Schema,
  },

  /** 只读缓存，**不联网**。开应用时界面拿它把侧栏那一行画出来 */
  getUpdateState: {
    request: z.object({}).strict(),
    mutating: false,
    response: 更新回执Schema,
  },

  /** 「启动时自动检查」与「这一版不再提醒」。就地重算，不联网 */
  setUpdatePrefs: {
    request: z.object({ auto: z.boolean().optional(), ignore: z.string().min(1).optional() }).strict(),
    mutating: true,
    response: 更新回执Schema,
  },

  /** 开始下载。进度走事件通道推（第四种载荷），不在这条响应里 */
  downloadUpdate: {
    request: z.object({}).strict(),
    mutating: true,
    sideEffects: true,
    response: 更新回执Schema,
  },

  cancelUpdate: {
    request: z.object({}).strict(),
    mutating: true,
    response: 更新回执Schema,
  },

  /**
   * 换包并重启（规格 U3 / U4）。**只有人点了「重启并更新」才会走到这里**——
   * 这台机器上随时有内核跑着、有远端会话连着，替人决定重启是不可接受的。
   */
  applyUpdate: {
    request: z.object({}).strict(),
    mutating: true,
    sideEffects: true,
    response: 更新回执Schema,
  },

  /**
   * **从本机地址取一张图**（7.34，2026-09-15，案例卡片）。
   *
   * 对话里的案例卡片要显示 MLAI 图廊的封面，而界面的 CSP 是 `img-src 'self' data:`——
   * 不许直接加载 `http://127.0.0.1:8765/…`。**不放宽 CSP**（那会让任何一段 markdown 都能从本机服务拉图），
   * 改由主进程去取、回 base64，界面拼成 data URL。
   *
   * 守卫：**只取本机地址**（`127.0.0.1` / `localhost` / `::1`，http/https）；只收 `image/*`；
   * 上限 2MB；5 秒超时。任一条不满足都**抛出、说清是哪条**——卡片据此在封面位置写「没取到」，不画断图。
   */
  fetchLocalImage: {
    request: z.object({ url: z.string().url() }).strict(),
    mutating: false,
    response: z.object({ mediaType: z.string().min(1), base64: z.string() }).strict(),
  },
} as const satisfies Record<string, OperationDef>

export type OperationName = keyof typeof OPERATIONS

/**
 * 某个操作的响应类型。
 *
 * **给界面用的**：手抄一份响应的形状迟早会和这里漂开，
 * 而漂开的那一刻编译器什么都不会说——它比对的是两份都「自洽」的类型。
 */
export type ResponseOf<N extends OperationName> = z.infer<(typeof OPERATIONS)[N]["response"]>

export function operationNames(): string[] {
  return Object.keys(OPERATIONS)
}

/**
 * 未知操作名**抛错而非默认只读**。
 * 默认只读看似安全，实则相反——一个拼错的操作名会被静默当作查询放行，
 * 掩盖调用方的 bug。未知就是未知（规格 7.5）。
 */
export function isMutating(name: string): boolean {
  const op = (OPERATIONS as Record<string, OperationDef>)[name]
  if (!op) throw new Error(`未知操作 "${name}"。已注册：${operationNames().join(", ")}`)
  return op.mutating
}

/**
 * **readOnly 模式该不该拦这个操作**（审查 debug F2）。readOnly 的本意是「只看不动」——
 * 不只是不改数据(`mutating`),也不该有起进程 / 连 SSH / 拉起外部应用这类副作用(`sideEffects`)。
 * 此前只看 `mutating`,于是 subscribeSession 这类会拉起进程的操作在 readOnly 下照样溜过去。
 */
export function 只读模式该拦(name: string): boolean {
  const op = (OPERATIONS as Record<string, OperationDef>)[name]
  if (!op) throw new Error(`未知操作 "${name}"。已注册：${operationNames().join(", ")}`)
  return op.mutating || op.sideEffects === true
}
