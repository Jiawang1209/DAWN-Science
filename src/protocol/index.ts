/**
 * Workbench Protocol —— UI 与核心之间的唯一契约。
 *
 * **`src/ui/**` 只准从这里 import**，不准 import `runtime/` / `session/` / `store/`。
 * 该约束由 Task 2.13 的测试强制执行——原则不写成测试就会被绕过，尤其在赶工时。
 *
 * 依据 Rho：*"The UI must depend on a versioned Rho Workbench Protocol,
 * not directly on Tauri commands, Ark, Jupyter messages, or aisdk internals"*
 */
export { WORKBENCH_PROTOCOL_VERSION, isCompatible } from "./version.js"
export { LOCAL_TOOLS, LocalToolIdSchema, LocalToolPathsSchema, LocalToolCandidateSchema, LocalToolResultSchema, LocalToolStateSchema } from './local-tools.js'
export type { LocalToolId, LocalToolPaths, LocalToolCandidate, LocalToolResult, LocalToolState } from './local-tools.js'
export { 能上服务器 } from "./remote-capable.js"
export { FaultI18nSchema, i18n消息, 渲染i18n, 取错误i18n } from "./fault-i18n.js"
export type { FaultI18n } from "./fault-i18n.js"

export {
  ArtifactSchema,
  ObservedArtifactSchema,
  RouteArtifactSchema,
  CostSchema,
  FileChangeFactsSchema,
  ProjectSummarySchema,
  ProvenanceLinkSchema,
  RemoteConnectionSchema,
  RemoteStateSchema,
  RunOriginSchema,
  TaskSummarySchema,
  RunStatusSchema,
  RunSummarySchema,
  SessionSummarySchema,
  WorkbenchCapabilitiesSchema,
  可装性Schema,
  换包方式Schema,
  更新状态Schema,
  更新资源Schema,
} from "./entities.js"

export type {
  Artifact,
  ObservedArtifact,
  RouteArtifact,
  Cost,
  FileChangeFacts,
  ProjectSummary,
  ProvenanceLink,
  RemoteConnection,
  RemoteState,
  RunOrigin,
  TaskSummary,
  RunStatus,
  RunSummary,
  SessionSummary,
  WorkbenchCapabilities,
  可装性,
  换包方式,
  更新状态,
  更新资源,
} from "./entities.js"

export {
  KernelStateSchema,
  QueuedMessageSchema,
  RemoteListChangedSchema,
  RemoteUpdateSchema,
  UpdatePushSchema,
  OpenSessionPushSchema,
  SessionSnapshotSchema,
  SessionUpdateSchema,
  SubagentInfoSchema,
  TranscriptItemSchema,
} from "./events.js"
export type {
  KernelState,
  QueuedMessage,
  RemoteListChanged,
  RemoteUpdate,
  SessionSnapshot,
  SessionUpdate,
  SubagentInfo,
  TranscriptItem,
  TeamSnapshot,
} from "./events.js"
export { 子转录id, 拆子转录id, 是子转录id } from "./subagent-id.js"
export { 片段字数, 取片段, 可搜小写, 命中, 命中小写, 定位命中, 拆词, 够长, 最短查询, 最多词数, 参数文本 } from "./search-match.js"
export type { 命中处, 片段, 跳转目标 } from "./search-match.js"

export {
  DEFAULT_PAGE_SIZE,
  ErrorCodeSchema,
  MAX_PAGE_SIZE,
  OPERATIONS,
  InterpreterCandidateSchema,
  PageInfoSchema,
  WorkbenchErrorSchema,
  WorkbenchSuccessSchema,
  isMutating,
  只读模式该拦,
  operationNames,
} from "./operations.js"

export type {
  ErrorCode,
  InterpreterCandidate,
  OperationDef,
  OperationName,
  PageInfo,
  ResponseOf,
  WorkbenchError,
} from "./operations.js"

export { KERNEL_PACKAGE } from "./kernel-package.js"

export { 出方案工具名, 看数据工具名, 必填小节, 缺的小节, 方案产物, 对得上, 方案对照, 方案文件名, 执行那句 } from "./plan.js"
export type { 方案, 对照结果 } from "./plan.js"

export { ASK_USER_QUESTION, QuestionSchema, QuestionsSchema, QuestionAnswerSchema, QuestionRecordSchema, validateQuestionAnswer } from "./questions.js"
export type { Question, QuestionAction, QuestionAnswer, QuestionRecord } from "./questions.js"

export {
  BotModelSchema, BotCreateSchema, BotUpdateSchema, BotProfileSchema,
  BotScopeSchema, BotSessionBindingSchema, BotDispatchInputSchema,
  BotDispatchPatchSchema, BotDispatchSchema, BotResultInputSchema, BotResultSchema,
} from "../bot/types.js"
export type {
  BotModel, BotCreate, BotUpdate, BotProfile, BotScope, BotSessionBinding,
  BotDispatchInput, BotDispatchPatch, BotDispatch, BotResultInput, BotResult,
} from "../bot/types.js"

export { AnalysisRouteSchema, AnalysisRouteDraftSchema, RouteStepSchema, routeActionMessage, parseRouteActionMessage, routeContinueBlockers } from "./analysis-route.js"
export type { AnalysisRoute, AnalysisRouteDraft, RouteStep, RouteAction, RouteActionReference } from "./analysis-route.js"

export { AnalysisRouteReadResultSchema, AnalysisRouteActionRequestSchema, AnalysisRouteActionResultSchema, AnalysisRouteEvidenceSchema } from './analysis-route.js'
export type { AnalysisRouteReadResult, AnalysisRouteActionRequest, AnalysisRouteActionResult, AnalysisRouteEvidence } from './analysis-route.js'

export {DeliveryRecordSchema, DeliveryCreateSchema, DeliveryVerifySchema} from './delivery.js'
export type {DeliveryRecord, DeliveryCreate, DeliveryPlan, DeliveryVerify} from './delivery.js'

export {DISK_OBSERVATION,RunOverviewSchema,RunOverviewChangedSchema} from './run-overview.js'
export type {RunOverview,RunOverviewChanged} from './run-overview.js'

export {AgentContextSampleSchema,BoundAgentContextSampleSchema,AgentContextObservationSchema,AgentContextMessageSchema,ContextRouteSchema} from './agent-context-observation.js'
export type {AgentContextSample,BoundAgentContextSample,AgentContextObservation,ContextRoute} from './agent-context-observation.js'
export {AgentUsageTotalsSchema} from './agent-usage-totals.js'
export type {AgentUsageTotals} from './agent-usage-totals.js'

export {TaskArtifactSchema,TaskArtifactCheckSchema} from './task-artifacts.js'
export type {TaskArtifact,TaskArtifactCheck} from './task-artifacts.js'

export { validProjectFolderName } from './project-name.js'

export { SelectionQuoteSchema, formatSelectionQuotes, TerminalQuotesSchema, TerminalQuoteUpdateSchema } from './selection-quotes.js'
export type { SelectionQuote, TerminalQuoteUpdate } from './selection-quotes.js'
