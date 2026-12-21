import { createArtifactOperations } from '../../src/artifacts/operations.js'
import {pdfResearchBackend} from '../helpers/pdf-research-backend.js'
import { describe, expect, it } from "vitest"
import { WorkbenchServer, fault, fault原样, type WorkbenchBackend } from "../../src/workbench/server.js"
import { WORKBENCH_PROTOCOL_VERSION } from "../../src/protocol/index.js"

/** 一段够用的假会话 */
const 假会话 = {
  sessionId: "s1",
  projectId: "p1",
  agentId: "a",
  kind: "native" as const,
  state: "alive" as const,
  pinned: false,
  sortOrder: 1,
  createdAt: "2026-08-08T00:00:00Z",
}

/** 一个够用的假任务。**没有 workspace**——那正是「普通对话」 */
const 假任务 = {
  taskId: "t1",
  pinned: false,
  sortOrder: 1,
  createdAt: "2026-08-12T00:00:00Z",
}

/** 一台够用的假服务器。**没有 secret 字段**——响应里本来就不该有 */
const 假连接 = {
  id: "c1",
  label: "实验室",
  host: "h",
  port: 22,
  username: "u",
  hasSecret: false,
  sortOrder: 1,
  createdAt: "2026-08-08T00:00:00Z",
  state: { kind: "idle" as const },
}

const project = {
  projectId: "p1",
  name: "x",
  workspace: "/w",
  createdAt: "2026-08-08T00:00:00Z",
  totalRunCount: 0,
  totalSessionCount: 0,
  unresolvedProblemCount: 0,
}

/** getCapabilities 不在后端接口里——它由服务端自答，见 server.ts 的注释 */
/** 更新那六个操作的桩回执（2026-09-06） */
const 更新桩 = { 状态: { 阶段: "idle" as const, 当前: "0.0.2" }, 自动检查: true }

function backend(over: Partial<WorkbenchBackend> = {}): WorkbenchBackend {
  return {
    recognisePdfPage: async()=>({engine:'system',lines:[]}),
    cancelPdfOcr: async()=>({}),
    ...pdfResearchBackend,
    getPdfReading: async () => ({revision:0,page:1,zoom:1,annotations:[]}),
    putPdfReading: async ({revision,content}) => ({...content,revision:revision+1}),
    createProject: async () => project,
    updateProject: async () => project,
    debugCode: async()=>{throw Error()},
    analyzeCode: async()=>{throw Error()},
    searchScripts: async () => ({ matches:[], truncated:false }),
    formatScript: async ({text}) => ({text}),
    interpretAnalysis:async()=>({cached:false}),
    generateAnalysisReport:async()=>({path:"results/reports/分析总报告.md"}),
    codeProgress:async()=>({text:""}),
    suggestCode: async () => ({ text: 'x', model: 'mock' }),
    readCodeDocument: async () => ({ path: '/w/code.py', text: '', version: '0'.repeat(64) }),
    saveCodeDocument: async () => ({ path: '/w/code.py', version: '0'.repeat(64), bytes: 0 }),
    assignRemoteProject: async () => ({}),
    updateRemoteProject: async () => ({}),
    removeRemoteProject: async () => ({}),
    setRemoteProject: async ({ path }) => ({ path }),
    manageBrowserEntry: async () => ({}),
    createBrowserDirectory: async () => ({}),
    browseDirectory: async () => ({ path: '/w', parentPath: '/', projectPath: '/w', entries: [], ignored: 0, omitted: 0 }),
    readBrowserFile: async () => ({ kind: 'text', mediaType: 'text/plain', text: '', bytes: 0 }),
    searchBrowserFiles: async () => ({ matches: [], visited: 0, skippedDirs: 0, unreadable: 0 }),
    openBrowserFile: async () => ({}),
    ...createArtifactOperations({session:()=>undefined}),
    getTerminalAgentQuotes: async () => ({ revision: 0, pending: [] }),
    updateTerminalAgentQuotes: async () => { throw new Error('Terminal unavailable in this fixture') },
    getTerminalAgentAttachments: async () => ({ revision: 0, pending: [] }),
    updateTerminalAgentAttachments: async () => { throw new Error('Terminal unavailable in this fixture') },
    getTerminalAgentImage: async () => { throw new Error('Terminal unavailable in this fixture') },
    getTerminalAgentMode: async () => ({ mode: 'normal' }),
    listTerminalAgentHistory: async () => [],
    setTerminalAgentMode: async () => ({ mode: 'normal' }),
    selectTerminal: async () => ({}),
    getTerminalControl: async () => { throw new Error('Terminal unavailable in this fixture') },
    setTerminalControl: async () => { throw new Error('Terminal unavailable in this fixture') },
    resizeTerminal: async () => ({}),
    interruptTerminal: async () => { throw new Error('Terminal unavailable in this fixture') },
    sendTerminalPrompt: async () => ({}),
    startFileUploadBatch: async () => { throw new Error("Upload batch unavailable in this fixture") },
    startFileDownloadBatch: async () => { throw new Error("Download batch unavailable in this fixture") },
    startDirectoryTransfer: async () => { throw new Error("Directory operation unavailable in this fixture") },
    listTransferBatches: async () => { throw new Error("Directory operation unavailable in this fixture") },
    getTransferBatch: async () => { throw new Error("Directory operation unavailable in this fixture") },
    cancelTransferBatch: async () => { throw new Error("Directory operation unavailable in this fixture") },
    retryTransferBatch: async () => { throw new Error("Directory operation unavailable in this fixture") },
    resolveTransferConflict: async () => { throw new Error("Directory operation unavailable in this fixture") },
    projectFolderIssues: async () => [],
    relocateProjectFolder: async ({destination}) => ({path:destination}),
    projectHistoryFiles: async () => ({paths:[]}),
    listProjects: async () => [project],
    listBots: async () => {throw new Error("Bot operation not configured in this fixture")},
    createBot: async () => {throw new Error("Bot operation not configured in this fixture")},
    updateBot: async () => {throw new Error("Bot operation not configured in this fixture")},
    archiveBot: async () => {throw new Error("Bot operation not configured in this fixture")},
    openBotConversation: async () => {throw new Error("Bot operation not configured in this fixture")},
    listBotSessions: async () => {throw new Error("Bot operation not configured in this fixture")},
    dispatchBotTask: async () => {throw new Error("Bot operation not configured in this fixture")},
    stopBotTask: async () => {throw new Error("Bot operation not configured in this fixture")},
    messageBotTask: async () => {throw new Error("Bot operation not configured in this fixture")},
    messageBotTeam: async () => {throw new Error("Bot operation not configured in this fixture")},
    openBotTask: async () => {throw new Error("Bot operation not configured in this fixture")},
    openBotMember: async () => {throw new Error("Bot operation not configured in this fixture")},

    // 应用内更新的六个（2026-09-06）：**桩要覆盖全协议，少一个就编译不过**
    getUpdateState: async () => 更新桩,
    checkUpdate: async () => 更新桩,
    setUpdatePrefs: async () => 更新桩,
    downloadUpdate: async () => 更新桩,
    cancelUpdate: async () => 更新桩,
    editQueue: async () => ({}),
    stepQuestion: async () => ({}),
    answerQuestion: async () => ({}),
    listAnalysisDeliveries: async () => ({supported:false, records:[]}),
    createAnalysisDelivery: async () => {throw new Error('delivery unavailable')},
    verifyAnalysisDelivery: async () => {throw new Error('delivery unavailable')},
    cancelAnalysisDelivery: async () => ({ok:false}),
    controlGoal: async () => ({ok:true}),
    getAnalysisRoute: async () => ({supported:false,reason:"fake runtime"}),
    actOnAnalysisRoute: async () => ({}),
    answerPlan: async () => ({}),
    setSideSession: async () => ({}),
    compactSession: async () => ({}),
    previewRewind: async () => ({ files: { ok: false as const, reason: "no_archive" as const }, kernels: [], limits: { fileBytes: 0, totalBytes: 0 } }),
    rewindTurn: async () => ({ restored: [], removed: [], keep: [], cannot: [], failed: [], kernels: [] }),
    applyUpdate: async () => 更新桩,
    fetchLocalImage: async () => ({ mediaType: "image/png", base64: "" }),
    openProject: async () => project,
    // 批 4a 新增的五个（这份桩要覆盖全协议）
    // 视觉服务的三个（协议 7.12）
    getVision: async () => ({ enabled: false, api: "openai-completions", hasSecret: false, ready: false }),
    saveVision: async () => ({ ready: false }),
    testVision: async () => ({ ok: false, text: "桩" }),
    testProviderKey: async () => ({ ok: false, soft: true, message: "桩" }),
    getDownloadDir: async () => ({ path: "/下载", isDefault: true }),
    setDownloadDir: async () => ({ path: "/下载", isDefault: true }),
    startDownload: async () => ({ transferId: "t1", name: "x", target: "/下载/x" }),
    startUpload: async () => ({ kind: "started" as const, transferId: "t1", target: "/远端/x" }),
    deletePath: async () => ({ trashed: true }),
    pathInfo: async () => ({ directory: false, files: 1, bytes: 0, counted: "complete" as const }),
    reviewChanges: async () => ({ baseline: "head" as const, mayIncludeUserEdits: true, tracked: [], produced: [] }),
    fileDiff: async () => ({ diff: "" }),
    transferStatus: async () => ({ transferred: 0, state: "running" as const }),
    cancelTransfer: async () => ({}),
    getAcpModels: async () => ({ configId: "model", models: [{ id: "sonnet", name: "Sonnet" }] }),
    getProviders: async () => ({ agents: [], providers: [] }),
    listCredentials: async () => ({ configured: [], encrypted: false }),
    setCredential: async () => ({}),
    deleteCredential: async () => ({}),
    listSessions: async () => [],
    // S21：新增操作必须同时补上假后端
    answerPermission: async () => ({}),
    setSessionConfigOption: async () => ({}),
    getUsage: async () => ({
      total: 0, input: 0, output: 0, cacheRead: 0,
      daily: [], byModel: [], activeDays: 0,
      streak: { current: 0, longest: 0 },
      unattributed: { runs: 0, tokens: 0 },
    }),
    listRuns: async () => [],
    getRun: async () => {
      throw new Error("未实现")
    },
    getProvenance: async () => ({ resourceId: "a1", provenanceComplete: true }),
    checkTaskArtifact:async()=>({state:'unavailable' as const,checkedAt:new Date().toISOString()}),
    readTurnDiff: async () => ({}),
    listArtifacts: async () => ({ artifacts: [], unknown: [] }),
    subscribeSession: async () => ({
      sessionId: "s1", kind: "native" as const, revision: 0, items: [],
      terminal: "", terminalTrimmed: false, state: "alive" as const,
    }),
    unsubscribeSession: async () => ({}),
    getRunOverview: async ({sessionId}) => ({ownerSessionId:sessionId,source:'disk',runs:[]}),
    getToolRecord:async()=>({state:'unavailable'}),
    setRunBudget:async()=>{throw new Error('Budget unavailable in this fixture')},
    openSubagent: async () => ({
      sessionId: "s1#sub:c1:0", kind: "native" as const, revision: 0, items: [],
      terminal: "", terminalTrimmed: false, state: "alive" as const,
    }),
    controlSubagent:async()=>({canSteer:false,canInterrupt:false,receipts:[]}),
    askSubagent: async () => ({}),
    abortSession: async () => ({}),
    setSessionModel: async () => ({}),
    getContextUsage: async () => ({ bytes: { system: 0, tools: 0, history: 0 } }),
    writeToSession: async () => ({}),
    stopSession: async () => ({}),
    listKernels: async () => ({ kernels: [], problems: [], shadowed: [] }),
    listVariables: async () => ({ supported: false as const, reason: "测试替身不提供变量" }),
    // 笔记本（2026-08-26）：这份桩要覆盖全协议
    runInKernel: async () => ({ cellId: "cell-1" }),
    interruptKernel: async () => ({}),
    fakeSshControl: async () => ({ count: 0 }),
    getInterpreters: async () => ({}),
    getLocalTools: async () => ({ paths: {} }),
    probeLocalTools: async () => ({ paths: {}, tools: [] }),
    setLocalTool: async () => ({ paths: {} }),
    setInterpreter: async () => ({}),
    listDirectory: async () => ({ path: "", entries: [], ignored: 0, omitted: 0 }),
    readFile: async () => ({ kind: "other" as const, mediaType: "application/octet-stream", bytes: 0, reason: "测试替身不读文件" }),
    setProviderConnection: async () => ({}),
    createTerminalSession: async () => ({}) as never,
    listTemporarySessions: async () => [],

    reorderSessions: async () => ({ reordered: 0 }),
    renameSession: async () => ({}),
    setSessionPinned: async () => ({}),
    moveSession: async () => ({ moved: false }),
    getEnvironment: async () => ({ captured: false as const, reason: "测试替身没有环境快照" }),
    listKnownProviders: async () => ({ providers: [] }),
    deleteSession: async () => ({ ledgerKept: 0, transcriptTrashed: false }),
    deleteProject: async () => ({ sessionsDeleted: 0, runsDeleted: 0, workspace: "/tmp/ws" }),
    deletionImpact: async () => ({ sessions: 0, runs: 0, workspace: "/tmp/ws" }),
    openExternally: async () => ({}),
    listTasks: async () => [],
    createTask: async () => 假任务,
    setTaskWorkspace: async () => 假任务,
    deleteTask: async () => ({ ledgerKept: 0 }),
    listSubagents: async () => ({ agents: [], problems: [], dir: "/w/.dawn/agents", dirs: {} }),
    listAgentSkills: async () => ({ skills: [], problems: [], dirs: {} }),
    listMcpServers: async () => ({ servers: [], problems: [] }),
    saveMcpServer: async () => ({ name: "x", needsSecrets: [] }),
    removeMcpServer: async () => ({ ok: true as const }),
    addAcpAgent: async () => ({ agentId: "codex-acp" }),
    removeAgent: async () => ({ ok: true as const }),
    setAcpRemoteCapable: async () => ({ ok: true as const }),
    weixinGetStatus: async () => ({ state: "unbound" as const, contactName: "DAWN-Science" }),
    weixinStartLogin: async () => ({ ok: true as const }),
    weixinSubmitCode: async () => ({ ok: true as const }),
    weixinCancelLogin: async () => ({ ok: true as const }),
    weixinUnbind: async () => ({ ok: true as const }),
    weixinBindSession: async () => ({ ok: true as const }),
    weixinGetNotify: async () => ({ done: true, error: true, permission: true, quietWhenFocused: true }),
    weixinSetNotify: async () => ({ done: true, error: true, permission: true, quietWhenFocused: true }),
    suggestNextPrompt: async () => ({ text: "" }),
    enhancePrompt: async () => ({ text: "", usedContext: null, model: "x" }),
    cancelEnhance: async () => ({ ok: true as const }),
    searchFiles: async () => ({ matches: [], visited: 0, skippedDirs: 0, unreadable: 0 }),
    listPlugins: async () => ({ plugins: [] }),
    setPluginFlag: async () => ({ on: true }),
    browserObserve: async () => ({ open: false, channel: "", activeUrl: "", activeTitle: "", tabs: 0, history: [] }),
    browserFrame: async () => ({ png: "aGk=" }),
    feishuGetStatus: async () => ({ state: "unbound", contactName: "DAWN-Science" }),
    feishuStartLogin: async () => ({ ok: true }),
    feishuCancelLogin: async () => ({ ok: true }),
    feishuUnbind: async () => ({ ok: true }),
    feishuBindSession: async () => ({ ok: true }),
    feishuGetNotify: async () => ({ done: true, error: true, permission: true, quietWhenFocused: true }),
    feishuSetNotify: async () => ({ done: true, error: true, permission: true, quietWhenFocused: true }),
    desktopGetNotify: async () => ({ done: true, error: true, permission: true, quietWhenFocused: true, supported: true }),
    desktopSetNotify: async () => ({ done: true, error: true, permission: true, quietWhenFocused: true, supported: true }),
    desktopTestNotify: async () => ({ shown: true }),
    takePendingOpenSession: async () => ({}),
    memoryOverview: async () => ({ pending: 0, tracks: [] }),
    memorySuggestions: async () => ({ suggestions: [], pendingSkills: [] }),
    memoryResolve: async () => ({ ok: true, message: "桩" }),
    memoryEntries: async () => ({ entries: [] }),
    memoryWrite: async () => ({ ok: true, message: "桩" }),
    setSkillInvocation: async () => ({ mode: "model" as const }),
    listInstalledSkillFiles: async () => ({ files: [], notices: [] }),
    readInstalledSkillFile: async () => ({ path: 'SKILL.md', bytes: 0, text: '' }),
    setSkillTags: async () => ({ tags: [], tagsOverridden: false }),
    setSkillsInvocation: async () => ({ updated: [], failed: [] }),
    refreshSessionSkills: async () => ({ count: 0, problems: [] }),
    searchSkillCatalog: async () => ({sources:[],skills:[],problems:[]}),
    inspectGithubSkills: async () => ({sources:[],skills:[],problems:[]}),
    previewGithubSkill: async () => {throw new Error('Skill preview unavailable in this fixture')},
    readSkillPreviewFile: async () => {throw new Error('Skill preview unavailable in this fixture')},
    discardSkillPreview: async () => ({discarded: true as const}),
    installGithubSkill: async () => {throw new Error('Skill installation unavailable in this fixture')},
    getSkillOrigin: async () => ({}),
    importSkill: async () => ({ kind: "single" as const, pending: [], conflicts: [], imported: [], skipped: [], failed: [] }),
    deleteSkill: async () => ({ trashed: true as const }),
    setSessionArchived: async () => ({}),
    listArchivedSessions: async () => ({ sessions: [] }),
    searchSessionContent: async () => ({ sessions: [], matchedSessions: 0, total: 0, scanned: 0, notSearchable: 0, unreadable: 0, tooLarge: 0, elapsedMs: 0 }),
    deleteArchivedSessions: async () => ({ deleted: 0, transcriptsTrashed: 0, problems: [] }),
    listSchedules: async () => ({ schedules: [] }),
    createSchedule: async () => { throw new Error("stub") },
    updateSchedule: async () => { throw new Error("stub") },
    deleteSchedule: async () => ({}),
    runScheduleNow: async () => { throw new Error("stub") },
    listScheduleRuns: async () => ({ runs: [] }),
    setSubagentEnabled: async () => ({ enabled: true }),
    importSubagents: async () => ({ pending: [], conflicts: [], imported: [], skipped: [], failed: [] }),
    deleteSubagent: async () => ({ trashed: true as const }),
    exportSession: async () => ({ path: "/x.md", turns: 0 }),
    exportNotebook: async () => ({ path: "/x.ipynb", cells: 0 }),
    probeInterpreters: async () => ({ python: [], r: [] }),

    testMcpServer: async () => ({ ok: false, error: "替身不连真服务器", tools: [] }),
    setMcpFlag: async () => ({ ok: true as const }),
    setMcpSecret: async () => ({ ok: true as const }),

    previewScienceLayout: async () => ({ root: "/work", revision: "1", guide: "AGENTS.md", snippet: "", readme: "", instructions: "new" as const, missing: [], existing: [], conflicts: [] }),
    initScienceLayout: async () => ({ created: [], instructions: "written" as const, file: "AGENTS.md" }),
    getPermissionMode: async () => ({ mode: "allow-all" as const }),
    getSessionPermission: async () => ({ current: 'inherit', effective: 'allow-all' }),
    getPlanningContractSource: async () => ({revision:0}),
    confirmPlanningContractSource: async () => ({revision:1}),
    getSessionPlan: async () => ({ planning: false }),
    getAtFileSettings: async () => ({ ignorePasted: true, globalRules: [] }),
    setAtFileSettings: async () => ({ ignorePasted: true, globalRules: [] }),
    setPermissionMode: async () => ({ mode: "deny-risky" as const }),
    getDefaultWorkspace: async () => ({ path: "/w", isDefault: true }),
    setDefaultWorkspace: async () => ({ path: "/w", isDefault: true }),
    listConnections: async () => [],
    createRemoteSession: async () => 假会话,
    saveConnection: async () => 假连接,
    removeConnection: async () => ({}),
    connectRemote: async () => 假连接,
    disconnectRemote: async () => 假连接,
    setRemoteInterpreter: async () => 假连接,
    acquireLease: async () => ({
      sessionId: "s1",
      holder: "user" as const,
      expiresAt: "2026-08-08T00:05:00Z",
      fingerprint: "abc",
    }),
    ...over,
  }
}

describe("WorkbenchServer · 派发", () => {
  it("成功响应带 ok=true、协议版本与默认空 warnings", async () => {
    const r = await new WorkbenchServer(backend()).handle("listProjects", {})
    expect(r.ok).toBe(true)
    expect(r.workbenchProtocolVersion).toBe(WORKBENCH_PROTOCOL_VERSION)
    if (r.ok) expect(r.warnings).toEqual([])
  })

  it("未知操作返回 invalid_request，而不是抛错", async () => {
    const r = await new WorkbenchServer(backend()).handle("dropDatabase", {})
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.code).toBe("invalid_request")
      expect(r.error.message).toContain("dropDatabase")
      expect(r.error.retryable).toBe(false)
    }
  })

  it("请求不合 schema 被拒，且带定位信息", async () => {
    // createTask 要求 agentId 非空
    const r = await new WorkbenchServer(backend()).handle("createTask", { agentId: "" })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.code).toBe("invalid_request")
      expect(r.error.details).toBeDefined()
    }
  })

  it("requestId 原样透传，便于把请求与响应对上", async () => {
    const r = await new WorkbenchServer(backend()).handle("listProjects", {}, { requestId: "req-7" })
    expect(r.requestId).toBe("req-7")
  })

  it("错误响应同样带协议版本 —— 版本漂移在失败路径上也能察觉", async () => {
    const r = await new WorkbenchServer(backend()).handle("nope", {})
    expect(r.workbenchProtocolVersion).toBe(WORKBENCH_PROTOCOL_VERSION)
  })
})

describe("WorkbenchServer · 双向校验", () => {
  it("后端返回不合 schema 的数据 → internal_error，不漏给 UI", async () => {
    const bad = backend({
      // totalRunCount 为负，违反实体 schema
      listProjects: async () => [{ ...project, totalRunCount: -1 }] as never,
    })
    const r = await new WorkbenchServer(bad).handle("listProjects", {})
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.code).toBe("internal_error")
  })

  it("双向校验拦下的是服务端的错，故不可重试", async () => {
    const bad = backend({ listProjects: async () => [{ ...project, totalRunCount: -1 }] as never })
    const r = await new WorkbenchServer(bad).handle("listProjects", {})
    if (!r.ok) expect(r.error.retryable).toBe(false)
  })
})

describe("WorkbenchServer · 后端异常", () => {
  it("后端抛错 → internal_error", async () => {
    const r = await new WorkbenchServer(backend()).handle("getRun", { runId: "r1" })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.code).toBe("internal_error")
  })

  it("不向客户端泄露内部细节 —— 堆栈与原始消息只进日志", async () => {
    const bad = backend({
      listProjects: async () => {
        throw new Error("数据库密码是 hunter2")
      },
    })
    const r = await new WorkbenchServer(bad).handle("listProjects", {})
    if (!r.ok) {
      expect(r.error.message).not.toContain("hunter2")
      expect(JSON.stringify(r.error.details ?? {})).not.toContain("hunter2")
    }
  })

  it("后端抛出的 WorkbenchFault 保留其错误码 —— 业务性失败不该被压成 internal", async () => {
    const bad = backend({
      listDirectory: async () => {
        throw fault("not_found", "项目不存在")
      },
    })
    const r = await new WorkbenchServer(bad).handle("listDirectory", { projectId: "nope", path: "." })
    if (!r.ok) {
      expect(r.error.code).toBe("not_found")
      expect(r.error.message).toContain("项目不存在")
      expect(r.error.retryable).toBe(false) // not_found 不可重试(审查 debug F7)
    }
  })

  it("暂时性失败标 retryable:true —— conflict/project_unavailable 可重试(审查 debug F7)", async () => {
    const 冲突 = backend({
      listDirectory: async () => {
        throw fault("conflict", "别人正拿着这段会话的租约")
      },
    })
    const r = await new WorkbenchServer(冲突).handle("listDirectory", { projectId: "p", path: "." })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.code).toBe("conflict")
      expect(r.error.retryable).toBe(true) // 此前恒 false,协议纪律没实现
    }
    const 不可用 = backend({
      listDirectory: async () => {
        throw fault("project_unavailable", "远端重连中")
      },
    })
    const r2 = await new WorkbenchServer(不可用).handle("listDirectory", { projectId: "p", path: "." })
    if (!r2.ok) expect(r2.error.retryable).toBe(true)
  })
})

/**
 * 后端错误的双语（B15，2026-09-01）：msgid 与 args 随 `details.i18n` 出去，界面按当前语言再翻。
 * **只有 `fault()` 那条路带**——internal_error 的 details 永远不给（可能含密钥片段）。
 */
describe("WorkbenchServer · 错误的 msgid 随 details 出去", () => {
  it("fault(code, msgid, ...args) → message 是渲染好的中文，details.i18n 是原样的 msgid 与 args", async () => {
    const bad = backend({
      listDirectory: async () => {
        throw fault("not_found", "没有这个项目：{0}", "p9")
      },
    })
    const r = await new WorkbenchServer(bad).handle("listDirectory", { projectId: "p9", path: "." })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.message).toBe("没有这个项目：p9")
      expect(r.error.details).toEqual({ i18n: { msgid: "没有这个项目：{0}", args: ["p9"] } })
    }
  })

  it("fault原样 抛的别人的话：没有 details——那句话不在英文表里，带上只会让客户端白吼", async () => {
    const bad = backend({
      listDirectory: async () => {
        throw fault原样("conflict", "All configured authentication methods failed")
      },
    })
    const r = await new WorkbenchServer(bad).handle("listDirectory", { projectId: "p", path: "." })
    if (!r.ok) {
      expect(r.error.message).toBe("All configured authentication methods failed")
      expect(r.error.details).toBeUndefined()
    }
  })

  it("internal_error 那条路**不带** i18n，也不带任何 details——归一化的意义就是什么都不漏", async () => {
    const bad = backend({
      listProjects: async () => {
        throw new Error("数据库密码是 hunter2")
      },
    })
    const r = await new WorkbenchServer(bad).handle("listProjects", {})
    if (!r.ok) {
      expect(r.error.code).toBe("internal_error")
      expect(r.error.details).toBeUndefined()
    }
  })
})

describe("WorkbenchServer · 只读模式", () => {
  it("只读模式下可写操作被拒", async () => {
    const s = new WorkbenchServer(backend(), { readOnly: true })
    const r = await s.handle("createTask", { agentId: "a" })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.code).toBe("invalid_request")
  })

  it("只读模式下只读操作照常放行", async () => {
    const s = new WorkbenchServer(backend(), { readOnly: true })
    expect((await s.handle("listProjects", {})).ok).toBe(true)
  })

  it("只读模式下**有副作用的操作也拦**：subscribeSession 会拉起进程/SSH(审查 debug F2)", async () => {
    const s = new WorkbenchServer(backend(), { readOnly: true })
    // 它标 mutating:false(不改数据),但有副作用——readOnly 的本意是「只看不动」,该拦
    const r = await s.handle("subscribeSession", { sessionId: "s1" })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.code).toBe("invalid_request")
  })

  /**
   * **判据是「标没标 mutating」，不是名字听起来像不像**（T4 换的主语）。
   *
   * 原来这条挂在 `previewTakeover` 上，那个操作在协议 5.0 里摘掉了。
   * 换成 `deletionImpact`——它守的是同一件事，而且更值钱：
   * **名字里带「删除」，却只是算一算影响面**。真按名字猜的话它会被拦下，
   * 那时「只读模式」就成了「凡是听着吓人的都不许」。
   */
  it("只读模式下 deletionImpact 放行 —— 名字吓人，它是只读的", async () => {
    const s = new WorkbenchServer(backend(), { readOnly: true })
    const r = await s.handle("deletionImpact", { projectId: "p1" })
    expect(r.ok).toBe(true)
  })
})

describe("WorkbenchServer · 握手", () => {
  it("getCapabilities 报告的版本与本地常量一致", async () => {
    const r = await new WorkbenchServer(backend()).handle("getCapabilities", {})
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect((r.data as { workbenchProtocolVersion: string }).workbenchProtocolVersion).toBe(
        WORKBENCH_PROTOCOL_VERSION,
      )
    }
  })

  it("readOnly 标志如实反映服务端配置", async () => {
    const s = new WorkbenchServer(backend(), { readOnly: true })
    const r = await s.handle("getCapabilities", {})
    if (r.ok) expect((r.data as { readOnly: boolean }).readOnly).toBe(true)
  })
})
