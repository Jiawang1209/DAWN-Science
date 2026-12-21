import { createArtifactOperations } from '../../src/artifacts/operations.js'
import {pdfResearchBackend} from '../helpers/pdf-research-backend.js'
import { describe, expect, it } from "vitest"
import { IPC_CHANNEL, createIpcHandler } from "../../src/electron/ipc.js"
import { WorkbenchServer, type WorkbenchBackend } from "../../src/workbench/server.js"

/** 更新那六个操作的桩回执（2026-09-06） */
const 更新桩 = { 状态: { 阶段: "idle" as const, 当前: "0.0.2" }, 自动检查: true }

function backend(): WorkbenchBackend {
  const project = {
    projectId: "p1", name: "x", workspace: "/w", createdAt: "2026-08-08T00:00:00Z",
    totalRunCount: 0, totalSessionCount: 0, unresolvedProblemCount: 0,
  }
  return {
    recognisePdfPage: async()=>({engine:'system',lines:[]}),
    cancelPdfOcr: async()=>({}),
    ...pdfResearchBackend,
    getPdfReading: async () => ({revision:0,page:1,zoom:1,annotations:[]}),
    putPdfReading: async ({revision,content}) => ({...content,revision:revision+1}),
    createProject: async () => project,
    updateProject: async () => project,
    getRunOverview:async({sessionId})=>({ownerSessionId:sessionId,source:"disk",runs:[]}),
    getToolRecord:async()=>({state:'unavailable'}),
    setRunBudget:async()=>{throw new Error('Budget unavailable in this fixture')},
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
    listAnalysisDeliveries: async () => ({supported:false,records:[]}),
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
    // 批 4a 新增的五个（这份桩要覆盖全协议，少一个就编译不过）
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
    listRuns: async () => [],
    getRun: async () => ({
      runId: "r1", projectId: "p1", sessionId: "s1", origin: "agent" as const,
      requestType: "agent_turn", status: "running" as const,
      startedAt: "2026-08-08T00:00:00Z", hasError: false,
    }),
    getProvenance: async () => ({ resourceId: "a", provenanceComplete: true }),
    checkTaskArtifact:async()=>({state:'unavailable' as const,checkedAt:new Date().toISOString()}),
    readTurnDiff: async () => ({}),
    listArtifacts: async () => ({ artifacts: [], unknown: [] }),
    subscribeSession: async () => ({
      sessionId: "s1", kind: "native" as const, revision: 0, items: [],
      terminal: "", terminalTrimmed: false, state: "alive" as const,
    }),
    unsubscribeSession: async () => ({}),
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
    // 笔记本（2026-08-26）：这份桩要覆盖全协议，少一个就编译不过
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
      sessionId: "s1", holder: "user" as const,
      expiresAt: "2026-08-08T00:05:00Z", fingerprint: "abc",
    }),
    // S21：新增操作必须同时补上假后端，否则这里与真契约会各走各的
    answerPermission: async () => ({}),
    setSessionConfigOption: async () => ({}),
    getUsage: async () => ({
      total: 0, input: 0, output: 0, cacheRead: 0,
      daily: [], byModel: [], activeDays: 0,
      streak: { current: 0, longest: 0 },
      unattributed: { runs: 0, tokens: 0 },
    }),
  }
}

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

const handler = () => createIpcHandler(new WorkbenchServer(backend()))

describe("IPC 桥", () => {
  it("通道名固定且唯一 —— 单一入口，不靠开洞", () => {
    expect(IPC_CHANNEL).toBe("dawn:workbench:invoke")
  })

  it("正常请求原样转给服务端", async () => {
    const r = await handler()("listProjects", {})
    expect(r.ok).toBe(true)
  })

  it("非字符串的 operation 被挡下 —— 渲染进程送来的东西一律不可信", async () => {
    for (const bad of [42, null, undefined, {}, ["listProjects"]]) {
      const r = await handler()(bad, {})
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error.code).toBe("invalid_request")
    }
  })

  it("未知操作被服务端拒绝，桥不做额外判断", async () => {
    const r = await handler()("dropDatabase", {})
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.code).toBe("invalid_request")
  })

  it("requestId 透传", async () => {
    const r = await handler()("listProjects", {}, { requestId: "req-1" })
    expect(r.requestId).toBe("req-1")
  })

  it("桥不含业务逻辑：只读模式的拒绝由服务端做出", async () => {
    const h = createIpcHandler(new WorkbenchServer(backend(), { readOnly: true }))
    const r = await h("createTask", { agentId: "a" })
    expect(r.ok).toBe(false)
  })
})
