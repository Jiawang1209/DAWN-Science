import { DockIcon } from "./dock-icons.js"
import { activeFiles, saveComposerFiles } from "./composer-files.js"
import { useResultLocations } from "./result-locations.js"
import { $fileClipboard } from "./file-operation-items.js"
import { ResultPreviews, thumbnailLoader } from "./result-previews.js"
import { contextDraft } from "./science-context.js"
import { useAppUpdates } from "./use-app-updates.js"
import {focusQuotedComposer} from './focus-quoted-composer.js'
import {PdfReadingProvider,requestPdfJump} from './pdf-reading-context.js'
import { selectionNavigation } from './selection-navigation.js'
import type { SelectionQuote } from '../protocol/selection-quotes.js'
import { openLibraryPage } from './study-dock-tabs.js'
import { useLiteratureHandoff } from './literature-handoff.js'
import { $selectionQuotes, $selectionQuoteJump, addSelectionQuote, stageSelectionQuestion } from './state/selection-quotes.js'
import { resolveWorkbenchLayout, readWorkbenchProportions, saveWorkbenchProportions } from './workbench-layout.js'
import { SessionLayoutMenu, useSessionLayout, type LayoutAction } from './session-layout.js'
import type { SessionPane } from './session-layout-model.js'
import { Topbar } from './topbar.js'
import { LocalToolsPanel } from './local-tools.js'
import { AppHome, HomeButton } from './app-home.js'
import { $appPage, showHome, showWorkbench, appPageRevision, invalidateAppNavigation } from './state/app-page.js'
import type { ServerProject } from './server-navigation.js'
import { FolderIssues, FolderNotice, RecoverFolder, useFolderIssues, type FolderIssue, type FolderTarget } from './project-recovery.js'
import { FileRemoteSessionDialog, RemoteProjectDialog, type RemoteProjectTarget } from './remote-project-dialog.js'
import { AnalysisLayoutDialog } from './analysis-layout-dialog.js'
import { ProjectDialog } from './project-dialog.js'
import { setTempSessions, setProjects } from './state/catalog.js'
import { 导航图标 } from './icons.js'
import { LinkedScript, followEditorScript, openEditorFile } from "./linked-script.js"
import {createAutoArrangementRequester,stopAutoArrangement} from './auto-arrangement-request.js'
import { $plotAttachments, setPlotAttachment, validateStudyAttachment } from './plot-attachment.js'
import { isKernelPlotOutput } from './kernel-plot-model.js'
import { withResearchRules } from './research-rules.js'
import { outputIndex, resultDraft, recentPlotMessage, type ResultLinks } from './science-results.js'
import { analysisTools } from "./chat-edits.js"
import { CodeEditingContext } from './code-editing-context.js'
import { executedInTurn, watchChatEdits } from './chat-edits.js'
import { scriptEditForReply, scriptEditReplyHasContext } from './code-editor-ai.js'
import { watchDrafts } from './code-recovery.js'
import { createEditorClient } from './editor-client.js'
import type { EditorScope } from './state/code-editor.js'
import {$collaborationReturn,takeCollaborationReturn,clearCollaborationReturn,pruneCollaborationReturn} from './state/collaboration-return.js'
import {restoreCollaborationView} from './state/collaboration-view.js'
import { recentWorkspacePaths, type WorkspaceMenuData } from "./workspace-menu.js"
import { $workspaceFolders, addWorkspaceFolder, removeWorkspaceFolder, relocateWorkspaceFolder } from "./state/sidebar.js"
import type { TerminalAgentState } from '../protocol/terminal.js'
import { DownloadConfirmationDetails, TransferConfirmationDetails } from "./transfer-confirmation.js"
import { TransferBatchesPanel } from "./transfer-batches.js"
import type { ArtifactTurn } from "./artifact-list.js"
import { 本轮产物 } from "./generated-strip.js"
import { FileTurnContext } from "./change-hover.js"
import {AnalysisDeliveryPanel} from './analysis-delivery.js'
import {beginDelivery,deliverySelectionPaths} from './state/delivery.js'
import {botRoomKey,updateBotRoom} from "./state/bot-room.js"
import { SessionProgressDock } from './session-progress-dock.js'
import { goalInput } from '../protocol/session-progress.js'
import { AnalysisRoutePanel, createRouteIntent } from "./analysis-route.js"
import { RouteController, performRouteAction, resolveRouteFile } from "./state/analysis-route.js"
import type { AnalysisRouteReadResult, AnalysisRouteActionResult, RouteAction } from "../protocol/analysis-route.js"
import { readOnlyBotCallbacks } from "./bot-member-view.js"
import { BotPane } from "./bot-pane.js"
import { BotTeamCards } from "./bot-task-card.js"
import { $bots, $botSession, $botOwner, $botOwnerScope, $botTask, $botMemberView, Bot槽, clearBotSession, selectBotSession, resyncBot, receiveBotUpdate, loadBots, BotDispatchQueue, parseBotCommand, sendBotTaskSupplement, botArtifactPreviewPath } from "./state/bots.js"
import {visibleBotTeam} from "./bot-team-scope.js"
import { $routeTurnMarker } from "./state/route-activity.js"
import { activeRouteStep } from "./route-map-model.js"
import { 标记待回答, $待回答的会话 } from "./state/catalog.js"
import { StatusNotices } from "./status-notices.js"
import { AppStatusBar } from "./app-statusbar.js"
import { 拆模型名 } from "./format.js"
/** First-run guide → project/session home → conversation-first workbench. */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { TopbarNavigation } from './topbar-navigation.js'
import { 图廊根 } from "./case-cards.js"
import { useStore } from "@nanostores/react"
import type { ProjectSummary, ResponseOf, SessionSummary, SessionUpdate } from "../protocol/index.js"
import { 能上服务器, 拆子转录id, 子转录id } from "../protocol/index.js"
import {
  AttributionCaveat,
  ChangesPanel,
  ContextPanel,
  TokenPanel,
  CostPanel,
  ProvenanceBadge,
  RunsPanel,
  mayIncludeUserEdits,
  ToolChangesPanel,
  VariablesPanel,
  EnvironmentPanel,
  type EnvironmentState,
  type VariablesState,
} from "./panels.js"
import {
  ConversationView,
  EmptyConversation,
  SessionSidebar,
  SideSash,
  TerminalView,
  type ModelChoice,
  type AcpModelCatalog,
  type ServiceChoice,
  DockSwitch,
  RightDock, 挑文件 } from "./views.js"
import {
  AppearancePanel,
  KernelsPanel,
  AcpPanel,
  SettingsPanel,
  SettingsShell,
  WorkspacePanel,
  type KernelRow,
  type SettingsSection,
  type 测试回话,
  key没通过,
} from "./Settings.js"
import { SettingsColumn } from "./settings-column.js"
import { DesktopNotifyPanel, type 桌面通知回执 } from "./desktop-notify-panel.js"
import { AtFilePanel, type 艾特设置 } from "./at-settings.js"
import { 更新侧栏行, 关于一格 } from "./update-panel.js"
import { SessionTabs } from "./session-tabs.js"
import { 编文件规则, 剥掉粘贴标记 } from "../files/mentions.js"
import { 概览图标, 外观图标, 文件夹图标, 文件夹描边图标, 新增文件夹图标, 文件图标, 模型图标, 终端图标, 搜索图标, 设置图标, 用量图标, 技能图标, 对话图标, 插件图标, 手机图标, 记忆图标, 铃图标 } from "./icons.js"
import { Button, EmptyState, Loader } from "./primitives.js"
import { ReviewPanel, type 审阅数据 } from "./review.js"
import { FilesView, 拖进来的本机路径, type FileContent, type Listing, type SearchResult } from "./files.js"
import { RemoteAssistantView, useSessionChoices, type FeishuStatus, type NotifySettings, type WeixinStatus } from "./remote-assistant.js"
import { 读记忆, 记记忆, type FilesMemory } from "./state/files-memory.js"
import { useDirectoryNavigation, type BrowserDirectory } from "./state/file-navigation.js"
import { fileRowPaths, absoluteFilePath, isAbsoluteFilePath, relativeFilePath, normalizeFilePath, browserWorkspacePath, toggleExpandedFiles } from "./file-navigation.js"
import { $优化输入, 请求优化输入, type EnhanceMode, type EnhanceOutcome } from "./enhance.js"
import {
  AgentSkillsView,
  SubagentsView,
  McpView,
  PluginsView,
  type SkillLoad,
  type AgentSkill装载,
  type 导入回执,
  type MCP装载,
} from "./skills.js"
import { TerminalDock } from "./dock.js"
import { AttachUsagePanel } from "./attach-panel.js"
import { ArchivedView, type 归档的会话 } from "./archived.js"
import type { 会话额外动作 } from "./views.js"
import { ScheduleView, type ScheduleActions } from "./schedule.js"
import { setSlashItems, 退回输入框, type SlashItem, type 退回的图 } from "./state/view.js"
import { 到坞里问 } from "./state/ask-in-dock.js"
import { UsagePanel, type 用量数据 } from "./usage.js"
import { ConfirmDialog, NoticeDialog, type ConfirmRequest } from "./confirm.js"
import { ConnectionDialog, type ConnectionDraft } from "./remote.js"
import { ConnectionSurface } from "./connection.js"
import { CommandPalette } from "./palette.js"
import {CollaborationSummary} from './collaboration-summary.js'
import { TeamPanel } from "./team-panel.js"
import { WebPanel } from "./web.js"
import { loadArtifacts, resyncSide, resyncSubagent } from "./state/sync.js"
import { $sessionRecovery } from "./state/session-recovery.js"
import { setSessionState } from "./state/catalog.js"
import { $子转录id, 收子转录推送, 看子agent, 放下不该看的子转录 } from "./state/subagent-view.js"
import { 看团队, 放下不该看的团队格, $团队格会话 } from "./state/team-view.js"
import { SubagentDock } from "./subagent-pane.js"
import { $侧边会话id, $侧边能读主, $侧边团队, $侧边地方, 侧槽, 侧边地方键, 载入侧边, 挂进坞, 从坞拿下, 能进坞, 从坞表抹掉, 放进坞的做法, 换到主区的做法, 临时地方, 同处的会话, 在会话那一组 } from "./state/side-chat.js"
import { 主槽, appendItem, $说过话, $latestReplyId } from "./state/transcript.js"
import { 回退这一轮, 找这句, 最后一句, $回退中, type 回退预览, type 回退回执 } from "./state/rewind.js"
import { RewindDetail } from "./rewind.js"
import type { 转录槽 } from "./state/transcript-slot.js"
import { SideChat, type 坞格对话回调, type 槽现值 } from "./side-chat.js"
import { $artifacts, setArtifacts, setCellCount } from "./state/catalog.js"
import { 回到那段, 通知回段门, type 回到那段依赖 } from "./open-session-route.js"
import { ShortcutPanel } from "./shortcut-panel.js"
import { $paletteOpen, closePalette } from "./state/view.js"
import { SearchPanel } from "./search-panel.js"
import { ContentSearchResults, type 搜到的一段, type 搜到的一处 } from "./content-search.js"
import { 拆词, type 跳转目标 } from "../protocol/search-match.js"
import { $kernels, setKernels as setKernelsAtom, setQueued } from "./state/transcript.js"
import { NotebookPanel, type 语言 as 内核语言 } from "./notebook.js"
import { SetupWizard, 读跳过, 记跳过, 读引导完成, 记引导完成, type 探测结果 } from "./setup-wizard.js"
import { 对话agent顺序 } from "./agent-order.js"
import { MemoryPanel } from "./memory-panel.js"
import { buildCommands, type Actions } from "./commands.js"
import { createClient, type WorkbenchClient } from "./client.js"
import {
  $activeProjectId,
  $activeSessionId,
  $credentials,
  $sessionModels,
  $contextUsage,
  $items,
  $回合进行中,
  $笔记本cells,
  $notes,
  $projects,
  $providers,
  $providersLoaded,
  $credentialsLoaded,
  $provenance,
  $connection,
  $ready,
  $runDetail,
  $runs,
  $sessions,
  $tempSessions,
  $terminal,
  $terminalTrimmed,
  $kernelInstanceId,
  $view,
  appendBytes,
  applySnapshot,
  $待答权限,
  $会话开关,
  $团队,
  setTeam,
  connectFailed,
  connectStarted,
  connectSucceeded,
  fail,
  fatalReason,
  loadCredentials,
  loadProjects,
  loadProviders,
  loadContextUsage,
  setContextUsage,
  loadRunDetail,
  loadRuns,
  carryDraft,
  draftOf,
  loadSessions,
  loadTempSessions,
  loadConnections,
  loadTasks,
  $tasks,
  setConnectionState,
  setSessionCwd,
  setSessionTitle,
  $connections,
  setDraft,
  note,
  resyncSession,
  resetTranscript,
  setActiveProjectId,
  setActiveSessionId,
  setSessionModel,
  sessionModelSnapshotWriter,
  setSessions,
  $dockOpen,
  $dockSessionId,
  toggleDock,
  setDockOpen,
  setDockSessionId,
  $terminalAgentSessions,
  $terminalAgentProjects,
  rememberTerminalAgentSession,
  $终端归属,
  无会话,
  记终端归属,
  setDockChunks,
  appendDockBytes,
  resetDockTerminal,
  setTheme,
  setView,
  $settingsSection,
  选设置分类,
  upsertItem,
  dropItem,
  $sidebarWidth,
  $sidebarCollapsed,
  setSidebarCollapsed,
  toggleSidebar,
  $rightDockOpen,
  $pinnedEditorScope,
  $rightDockTenant,
  $rightDockWidth,
  setRightDockOpen,
  setRightDockTenant,
  请打开网址,
  $跑着的会话,
  $未读,
  标记在跑,
  标记待批准,
  标未读,
  RIGHT_DOCK_两栏起点,
  点开房客,
  $settingsColumnOpen,
  $设置在场,
  开设置栏,
  关掉设置,
  展开设置,
  收起设置,
  坞上位,
  打开设置整页,
} from "./state/index.js"

import { t, tf, $lang } from "./i18n/index.js"

/** 从待发单上撤下来的一句话（协议 `abortSession` / `editQueue` 的 `withdrawn`） */
type 撤回的话 = { text: string; images?: 退回的图[] }

/**
 * @param injected 测试注入点。**不要写成默认参数** `client = createClient()`——
 *   默认参数每次渲染都求值，于是每次渲染都得到一个新的 client 身份，
 *   每个依赖 `client` 的 effect 就每次渲染都重跑：重新订阅（累积 IPC 监听器）
 *   + 重新取数（setState）→ 再渲染 → **无限循环**。
 *   真机后果是渲染进程 18 秒吃满 4 GB。而 419 个测试全都显式传了 client，
 *   **那条生产环境唯一走的默认路径从来没被跑过**。见 tests/ui/app-default-client.test.tsx。
 */
const CodeEditorPanel = lazy(() => import('./code-editor.js').then(module => ({ default: module.CodeEditorPanel })))
const StudyDock = lazy(() => import('./study-dock.js'))

// A new conversation on the same server starts in the selected project, even after cd.
// Native context branches inherit both paths on the host instead.
function remoteProjectOption(remote: SessionSummary["remote"]) {
  return remote?.projectPath ? { remoteProjectPath: remote.projectPath } : {}
}

export function App({ client: injected }: { client?: WorkbenchClient }) {
  const client = useMemo(() => injected ?? createClient(), [injected])
  const appPage = useStore($appPage)
  // Closing a tab is window presentation state, never a persisted archive action.
  const [closedSessionTabs, setClosedSessionTabs] = useState<ReadonlySet<string>>(() => new Set())

  /**
   * 状态**全部住在 state/ 里，按权威分家**（`state/index.ts` 的文件头有分家表）。
   *
   * 这里只订阅要渲染的部分。**非渲染路径一律用 `$atom.get()` 直读**——
   * 那样既拿到最新值，又不会让这个组件因为它变化而重渲染。
   * 此前 `watching` 那个 ref 存在的唯一理由就是绕开闭包捕获的旧值，
   * 现在不需要了：atom 本来就是同步可读的。
   */
  const ready = useStore($ready)
  const connection = useStore($connection)
  const notes = useStore($notes)
  const projects = useStore($projects)
  const sessions = useStore($sessions)
  const tempSessions = useStore($tempSessions)
  // 排序覆盖临时及当前项目会话，重复摘要只保留一份。
  const 排序会话 = useMemo(() => [...new Map([...tempSessions, ...sessions].map(s => [s.sessionId, s])).values()]
    .filter(s => s.kind !== "pty"), [tempSessions, sessions])
  const sessionRecovery = useStore($sessionRecovery)
  const 跑着的会话 = useStore($跑着的会话)
  const 未读的 = useStore($未读)
  const runs = useStore($runs)
  const artifacts = useStore($artifacts)
  const runDetail = useStore($runDetail)
  const provenance = useStore($provenance)
  const providers = useStore($providers)
  const botProfiles = useStore($bots)
  const botSession = useStore($botSession)
  const storedBotTeam = useStore($团队)
  const botDispatches = useMemo(() => new BotDispatchQueue(), [])

  const creds = useStore($credentials)
  const 目录到手 = useStore($providersLoaded)
  const 凭证到手 = useStore($credentialsLoaded)
  /** 「还没有钥匙」——两份都回来了才算数；理由见 catalog.ts 的 `$providersLoaded` */
  const 没有钥匙 = 目录到手 && 凭证到手 && creds.configured.length === 0
  const sessionModels = useStore($sessionModels)
  const contextUsage = useStore($contextUsage)
  const projectId = useStore($activeProjectId)
  const 设置分类 = useStore($settingsSection)
  const 设置栏开着 = useStore($settingsColumnOpen)
  /**
   * 设置在不在场（窄栏或整页）。**走 `useStore($设置在场)`，不在这里写
   * `设置栏开着 || view === "settings"`**（2026-09-16 审查定的）：那是把互斥规则
   * 复制到第二个地方，而 `state/settings-column.ts` 存在的全部理由就是它只住在一处。
   */
  const 设置在场 = useStore($设置在场)
  const [homeWorkspaceIntent, setHomeWorkspaceIntent] = useState<{
    path: string | undefined; remote?: NonNullable<SessionSummary["remote"]>
  }>()
  const sessionId = useStore($activeSessionId)
  useEffect(() => {
    if (!sessionId) return
    setClosedSessionTabs(previous => {
      if (!previous.has(sessionId)) return previous
      const next = new Set(previous); next.delete(sessionId); return next
    })
  }, [sessionId])
  const routeController = useMemo(() => new RouteController(), [])
  const routeState = useStore(routeController.$state)
  const routeResult = routeState.sessionId === sessionId ? routeState.result : undefined
  useLayoutEffect(() => { routeController.activate(sessionId) }, [routeController, sessionId])
  const view = useStore($view)
  /**
   * **这里不订阅 `$items`**（2026-09-22，`perf-render`）：它每 33ms 换一次，订阅了整个壳
   * （侧栏、坞、顶栏）就跟着每一段字重渲染——基线里空对话也有 111 个组件陪跑。
   * 要的派生值读 `$回合进行中` / `$笔记本cells`；事件处理里要读就 `$items.get()`。
   * 由 `design-contract` 扫描强制。
   */
  const termChunks = useStore($terminal)
  const termTrimmed = useStore($terminalTrimmed)
  const kernelInstanceId = useStore($kernelInstanceId)
  /**
   * agent 正在问「能不能」（A2）、这一段可以调的开关（A3）。**跟着各自那一槽走**：
   * 主区读主槽、坞里那段读侧槽（侧边对话，2026-09-24）。这里只订**主槽**好让壳重渲染——
   * 值由 `对话回调` 从槽里取，两处不各存一份。
   *
   * **侧槽那两样不在这儿订**（Task 6 审查 M1）：订在 App 上的话，坞里每弹一张权限卡、每推一次开关，
   * 整个 App 连同主区那份（没 memo 的）`ConversationView` 都陪着重渲染。它们订在坞格 `挂着` 里，
   * 由它把当下的值交给 `对话回调`。
   */
  useStore($待答权限)
  const 路线待答会话 = useStore($待回答的会话)
  const routeTurnMarker = useStore($routeTurnMarker)
  const 主区开关们 = useStore($会话开关)
  const dockOpen = useStore($dockOpen)
  const dockSessionId = useStore($dockSessionId)
  const rightDockOpen = useStore($rightDockOpen)
  const rightDockTenant = useStore($rightDockTenant)
  const legacyDockWidth = useStore($rightDockWidth)
  const workspaceFolders = useStore($workspaceFolders)
  const [browseAllProjects, setBrowseAllProjects] = useState(false)
  const legacySidebarWidth = useStore($sidebarWidth)
  const sidebarCollapsed = useStore($sidebarCollapsed)
  const [conversationHeaderTarget, setConversationHeaderTarget] = useState<HTMLDivElement | null>(null)
  /** Recompute display widths on resize; only explicit dragging changes saved proportions. */
  const [视口宽, 设视口宽] = useState(() => (typeof window === "undefined" ? 0 : window.innerWidth))
  useEffect(() => {
    const on = () => 设视口宽(window.innerWidth)
    window.addEventListener("resize", on)
    return () => window.removeEventListener("resize", on)
  }, [])
  const [workbenchProportions, setWorkbenchProportions] = useState(readWorkbenchProportions)
  const pinnedScope = useStore($pinnedEditorScope)
  const editing = rightDockOpen && (rightDockTenant === "code" || !!pinnedScope) && !设置栏开着
  const inConversation = view === 'conversation' && !!sessionId && !设置栏开着
  const visiblePanes: SessionPane[] = ['chat']
  if (!sidebarCollapsed) visiblePanes.push('sidebar')
  if (editing) visiblePanes.push('editor')
  if (rightDockOpen && rightDockTenant !== 'code') visiblePanes.push('panel')
  const layout = useSessionLayout(inConversation, 视口宽, visiblePanes)
  const floatingTool = editing && rightDockTenant !== 'code' && !layout.active
  useEffect(() => {
    if (!floatingTool) return
    const dismiss = (event: PointerEvent) => {
      if ((event.target as Element)?.closest?.('.body > main, .code-editor-panel') &&
          !(event.target as Element).closest('.ide-floating, [role="dialog"], [role="menu"]')) setRightDockTenant('code')
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [floatingTool])
  const workbenchLayout = resolveWorkbenchLayout({ viewportWidth: 视口宽, sidebarWidth: legacySidebarWidth,
    dockWidth: legacyDockWidth, sidebarCollapsed, editing, proportions: workbenchProportions })
  const { sidebarWidth } = workbenchLayout
  const rightDockWidth = layout.active ? layout.geometry.boxes.panel?.width ?? workbenchLayout.dockWidth : workbenchLayout.dockWidth
  const rememberProportions = (next: typeof workbenchProportions, remember = true) => {
    setWorkbenchProportions(next)
    if (remember) saveWorkbenchProportions(next)
  }
  const resizeWorkbench = (column: 'sidebar' | 'dock', px: number, remember = true) => {
    if (!Number.isFinite(px) || 视口宽 <= 0) return
    const min = column === 'sidebar' ? workbenchLayout.sidebarMin : workbenchLayout.dockMin
    const max = column === 'sidebar' ? workbenchLayout.sidebarMax : workbenchLayout.dockMax
    const width = Math.min(max, Math.max(min, Math.round(px)))
    if (width <= 0) return
    const next = column === 'dock' && editing
      ? { ...workbenchProportions, editor: width / (workbenchLayout.dockMax + workbenchLayout.mainMin) }
      : { ...workbenchProportions, [column]: width / 视口宽 }
    rememberProportions(next, remember)
  }
  const resetColumn = (column: keyof typeof workbenchProportions) => {
    const next = { ...workbenchProportions }
    delete next[column]
    rememberProportions(next)
  }
  const resetWorkbenchDock = () => rememberProportions({ ...workbenchProportions, dock: workbenchLayout.dockDefaultRatio })
  /** 语言变更重渲染界面，保留工作台局部草稿；有独立 memo 边界的翻译组件自行订阅语言。 */
  const lang = useStore($lang)
  /** 搜索浮层的短期状态留在 App；关闭清空查询与模式，不影响侧栏分区。 */
  const 搜索按钮 = useRef<HTMLButtonElement>(null)
  const 侧栏按钮 = useRef<HTMLButtonElement>(null)
  const 快捷键按钮 = useRef<HTMLButtonElement>(null)
  const [快捷键开着, 设快捷键开着] = useState(false)
  const 命令面板开着 = useStore($paletteOpen)
  useEffect(() => { if (命令面板开着) 设快捷键开着(false) }, [命令面板开着])
  const [搜索开着, 设搜索开着] = useState(false)
  const [搜索词, 设搜索词] = useState("")
  /**
   * 搜名字还是搜内容（会话全文搜索，2026-09-27）。**打开时缺省「按名字」——旧的行为一个字不变**；
   * 关掉时回到「按名字」（与「关掉就清空」同一条理由）。命令面板那条直达「按内容」。
   */
  const [搜索模式, 设搜索模式] = useState<"名字" | "内容">("名字")
  const 全文搜 = useCallback(
    (q: string) => client.get<ResponseOf<"searchSessionContent">>("searchSessionContent", { query: q }),
    [client],
  )
  /** 全文搜索点了哪一处（2026-09-27）。只传给主区的 `ConversationView`；换会话后它自己不理别人的目标 */
  const [跳到, 设跳到] = useState<跳转目标 | undefined>(undefined)
  /**
   * **目标用完即撤**（2026-09-28 评审）：`ConversationView` 按会话 key 重挂，它的 `已跳` 会归零——
   * 目标还挂着的话，离开再回来会被拽回旧的那一处（或再说一遍「没找到」）。三处撤：跳完、跳空、换到别的会话。
   */
  const 跳完 = useCallback(() => 设跳到(undefined), [])
  const 跳空 = useCallback((说: string) => {
    note(说)
    设跳到(undefined)
  }, [])
  /** 命令面板「搜索对话内容」要一次焦点：框已经开着时 `autoFocus` 不会再来一次 */
  const [搜索聚焦, 设搜索聚焦] = useState(0)

  /**
   * 握手。**失败不再是一个终局的 `fatal` 字符串**，而是进重试状态机：
   * 重试有界，用尽后给出真的能点的出路（见 state/connection.ts）。
   */
  const connect = useCallback(() => {
    connectStarted()
    client
      .handshake()
      .then(connectSucceeded)
      .catch((e: unknown) => connectFailed(e instanceof Error ? e.message : String(e)))
  }, [client])

  useEffect(connect, [connect])

  /**
   * 头一批名单（项目、任务、临时会话、当前项目的会话）都取回了没有（2026-09-28）。
   * 点了桌面通知回到那段要等它：名单还是空的时候路由，一定会说「那段对话已经不在了」。
   * **由下面这个 effect 在同一拍写进来，订阅那个 effect 读**——两个 effect 同依赖、按声明顺序跑，这个在前。
   */
  const 头一批 = useRef<Promise<void>>(Promise.resolve())
  useEffect(() => {
    if (!ready) return
    const 项目 = loadProjects(client)
    void loadCredentials(client)
    void loadProviders(client)
    // 临时会话不属于任何项目，所以它不跟着「当前项目」走，开机就取一次
    const 临时 = loadTempSessions(client)
    // 远端连接名单同理——它不属于任何项目（②-B · R3）
    void loadConnections(client)
    // 任务（T2）：它也不属于任何项目——它就是那个「属于」本身
    const 任务 = loadTasks(client)
    // 当前项目的会话：还没选项目时按「有项目就选中第一个」的同一条规矩挑（下面那个 effect 随后会选中同一个、再取一次，无害）
    头一批.current = Promise.all([项目, 临时, 任务]).then(() => {
      const pid = $activeProjectId.get() ?? $projects.get().find((p) => !p.temporary)?.projectId
      return pid ? loadSessions(client, pid) : undefined
    })
  }, [ready, client])

  /**
   * 有项目就选中第一个。
   *
   * 不这么做的话，重开 app 时侧栏列着项目、「＋ 新建会话」却是禁用的，
   * 还提示「先打开一个项目文件夹」——**明明已经有项目了**。
   * 这个缺陷是 Task 2.23 的 App 级测试撞出来的，叶子组件测试碰不到它。
   */
  /**
   * **别人替你建的会话也要出现在侧栏**（远程助理，2026-08-21）。
   *
   * 微信里说第一句话时，后端会替你建一段会话——界面此前只在自己按下去之后才重拉任务，
   * 于是那段会话在侧栏上不存在，而微信里已经在聊了。每 5 s 拉一次任务与临时会话；
   * `setList` 内容没变就不换引用，不会白白重渲染。**没有推送**：任务列表不属于任何会话，
   * 塞进 `SessionUpdate` 要造假 id（与微信状态同一个理由）。
   */
  /** 归档了几段（侧栏那一行只在 > 0 时画）。启动时取一次，之后跟着 5 秒那班车，归档 / 取消归档之后立刻重取 */
  const [归档数, 设归档数] = useState(0)
  const 重取归档数 = useCallback(
    () =>
      client
        .get<{ sessions: unknown[] }>("listArchivedSessions", {})
        .then((r) => 设归档数(r.sessions.length))
        .catch(() => {}),
    [client],
  )
  useEffect(() => {
    void 重取归档数()
  }, [重取归档数])
  useEffect(() => {
    const id = setInterval(() => {
      void loadTasks(client)
      void loadTempSessions(client)
      // 项目也要拉：点别的项目里的任务时靠这份名单找 projectId，名单旧了就切不过去
      void loadProjects(client)
      void 重取归档数()
    }, 5_000)
    return () => clearInterval(id)
  }, [client, 重取归档数])

  useEffect(() => {
    // **临时项目不算数**：它是一次没指定项目的对话，不该被当成「当前项目」
    const 正式的 = projects.filter((p) => !p.temporary)
    if (!homeWorkspaceIntent?.remote && projectId === undefined && 正式的.length > 0) setActiveProjectId(正式的[0]!.projectId)
  }, [projects, projectId, homeWorkspaceIntent?.remote])

  useEffect(() => {
    if (!projectId) return
    void loadSessions(client, projectId)
    /**
     * **这里刻意不带 `sessionId`，也不进依赖**（2026-08-20 当天踩的）。
     *
     * 第一版为了「账本按会话取」把 `sessionId` 加进了依赖：
     * 建任务的那一拍 `$activeSessionId` 先变、`$activeProjectId` 后变，
     * effect 于是带着**过期的 projectId** 重放了一次 `loadSessions`——
     * 刚建的会话被旧项目的空列表冲掉，症状是**用户自己那一轮不渲染**
     * （e2e `task-workspace` 两条当场红）。
     *
     * 会话作用域由 `refreshLedger` 负责：它只在有人看着账本时跑，
     * 依赖里本来就有 `sessionId`。这里只做项目级的初始装载。
     */
    void loadRuns(client, projectId)
  }, [client, projectId])

  /**
   * 右侧坞的快捷键（`feat/远端文件` · 批 1，2026-08-17）。
   *
   * **挂在 document 上**，与 ⌘K 同一条：它在任何地方都该管用，包括正在打字时。
   *
   * 键位照作者给的那张 Codex 截图：文件 ⌘P、审阅 ⌃⇧G。
   * `⌘P` 在 Chromium 里是打印，**必须 `preventDefault`**——
   * 不挡的话按下去会弹出一个打印对话框，而那与「快捷键没接上」
   * 在人眼里长得完全不一样，会更让人困惑。
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // **焦点在终端里就让开**（审查 debug I6）：终端是一整块键盘面,Ctrl+P/Ctrl+K 是 shell 的绑定
      // (上一条历史 / kill-line)。此前全局 handler 照抢,结果 shell 收到 ^P 的同时右坞还弹出来抢焦点。
      if ((e.target as Element | null)?.closest?.(".term-host")) return
      /**
       * **开坞之前先让设置让开**（2026-09-16）。右边那一列只有一个位置：
       * 设置栏开着的时候坞必定是关着的，不顶掉设置就只是把一个看不见的状态
       * 翻成 `true`，**屏幕上什么都不变**——本项目 2026-08-10/08-11 栽过两次的那种
       * 「代码是好的，作者说没有这个功能」。
       *
       * **`坞上位()` 必须在 `点开房客` 之前**：后者有一支「开着且已经是它 → 收起」，
       * 先让设置让开才保证这一下走的是「打开」。
       */
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault()
        showWorkbench()
        坞上位()
        点开房客("files")
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "g") {
        e.preventDefault()
        showWorkbench()
        坞上位()
        点开房客("review")
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        // The palette retains its existing keyboard handler inside the workbench.
        showWorkbench()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const { 更新回执, 设更新回执, 更新查着, 更新动作 } = useAppUpdates(client, ready)

  /**
   * 推送流。**只订阅一次**，进来的更新按当前正在看的会话过滤——
   * 每次切会话都退订重订会在切换的空隙里漏掉更新。
   */
  useEffect(() => {
    if (!ready) return
    /**
     * 点通知回到那段（2026-09-28）：每次 ready 一扇新门。门开在头一批名单取回之后，开门时拉一次——
     * 窗口是点通知点出来的、页面重载过、app 还在启动时点的，那一段都记在主进程里等这一拉。
     */
    let 撤了 = false
    const 回段门 = 通知回段门({
      取: () => client.get<{ sessionId?: string }>("takePendingOpenSession", {}).then((r) => r.sessionId),
      说: fail,
      路由: (id) => 回到那段(id, 回段依赖()),
    })
    void 头一批.current.then(() => {
      if (!撤了) void 回段门.开门()
    })
    // 带计时的会话以 idle 回填为准。工具前的进度文字也会有 final，不能提前退订。
    const timedTurns = new Set<string>()
    const 退订 = client.subscribeUpdates({
      onUpdate: (u: SessionUpdate) => {
        // **直读 atom，不用闭包捕获的值。** 这个订阅只建立一次，
        // 闭包里的 sessionId 会永远停在建立那一刻
        /**
         * **底部终端是第二条线**（2026-08-11）。
         *
         * dock 里那个终端与当前对话**同时活着**——你一边让模型干活，
         * 一边在下面 `ls` 看它到底写出了什么。所以这里按 sessionId 分流，
         * 各写各的 atom；混在一起的话，终端的字节会流进对话的终端视图。
         */
        /**
         * **当前目录变了**（②-B · R4′）。模型 `cd` 之后头上那一条要立刻跟上——
         * 慢一步，人看到的就是上一个目录。
         */
        if (u.type === "title") {
          setSessionTitle(u.sessionId, u.title)
          return
        }
        if (u.type === "cwd") {
          setSessionCwd(u.sessionId, u.cwd, u.projectPath)
          return
        }
        /**
         * **子转录是第四条线**（2026-09-27，子 agent 看得见）：排在「开口就算在跑 / 答完退订」那几段之前、处理完就走——
         * 往下走的话，坞里正看着的那一段答完就被退订，中枢随即把它扔掉。理由见 `收子转录推送`。
         */
        if (收子转录推送(u, (sessionId) => void resyncSession(client, sessionId))) return
        // 审批状态属于整段会话：即使它不是当前会话，侧栏也要优先显示「待批准」。
        if (u.type === "snapshot") {
          标记待批准(u.sessionId, Boolean(u.snapshot.pendingPermission))
          标记待回答(u.sessionId, u.snapshot.items.some((x) => x.type === "question" && x.state === "pending"))
        }
        if (u.type === "item" && u.item.type === "question") 标记待回答(u.sessionId, u.item.state === "pending")
        /**
         * **哪几段正在跑，在这里记**（2026-08-19）。
         *
         * 侧栏那一列平时写「多久之前」，正在等模型回话时换成一个跑着的标记
         * （作者选的形状）。**这一段必须在下面那道
         * 「不是当前会话就丢掉」的过滤之前**——它问的恰恰是别的那几段。
         *
         * 用户提交即开始。老协议没有计时字段时才按助手的最终回答结束。
         */
        if (u.type === "item" && u.item.type === "turn") {
          const turn = u.item
          if (turn.who === "user" && turn.responseTiming) {
            if (turn.responseTiming.endedAt === undefined) timedTurns.add(u.sessionId)
            else timedTurns.delete(u.sessionId)
          }
          const settled = turn.who === "user"
            ? turn.responseTiming?.endedAt !== undefined
            : turn.final && !turn.progress && !timedTurns.has(u.sessionId)
          标记在跑(u.sessionId, !settled)
          /**
           * **答完了就重取一次列表**：那一行的「多久之前」要立刻变成「刚刚」。
           * 不取的话它会停在上一次的数上，而一个不动的相对时间**比没有更骗人**。
           */
          if (settled) {
            // 不是正看着的那段说完了 → 未读点（codex-polish ⑤）。坞里那段不标：它就摆在眼前（侧边对话，2026-09-24）
            if (u.sessionId !== $activeSessionId.get() && u.sessionId !== $侧边会话id.get()) 标未读(u.sessionId, true)
            void loadTempSessions(client)
            const pid = $activeProjectId.get()
            if (pid) void loadSessions(client, pid)
            /**
             * **跑完了、而且人已经不在这一段上，就把它退订掉。**
             *
             * 上面那个 effect 的清理在「它还在跑」时**故意没有退订**
             * （否则这一格会永远挂着「跑着」）。那份欠账在这里还：
             * 不还的话，每切走一段跑着的对话就永久多留一份订阅，
             * **而那种泄漏不出声**。
             */
            // **坞里那段答完了不退订**：它一直挂在人眼前，退订了它的下一句就再也到不了侧槽
            if (u.sessionId !== $activeSessionId.get() && u.sessionId !== $侧边会话id.get() && !(u.sessionId === $botSession.get()?.sessionId && $rightDockOpen.get() && $rightDockTenant.get() === "bot")) {
              client.forgetRevision(u.sessionId)
              client.get("unsubscribeSession", { sessionId: u.sessionId }).catch(fail)
            }
          }
          // **不 return**：下面还要把这一条 upsert 进当前会话的 transcript
        }
        // 会话没了就不可能还在跑。**重启之后什么都没在跑，那是实话**
        if (u.type === "state") {
          setSessionState(u.sessionId, u.state)
          if (u.state === "exited") {
            timedTurns.delete(u.sessionId)
            标记在跑(u.sessionId, false)
          }
        }
        if (u.sessionId === $dockSessionId.get()) {
          if (u.type === "bytes") appendDockBytes(u.data)
          // 快照里的终端是**一整段字符串**（不是片段数组）
          if (u.type === "snapshot") setDockChunks(u.snapshot.terminal ? [u.snapshot.terminal] : [])
          if (u.type === "state" && u.state === "exited") {
            const pid = $activeProjectId.get()
            if (pid) void loadSessions(client, pid)
          }
          return
        }
        /**
         * **坞里那段是第三条线**（侧边对话，2026-09-24）。与底部终端同一个道理：它与主对话同时活着，
         * 按 sessionId 写进自己的槽；混进主槽的话两段的字会流进同一张转录。
         * 它恰好也是主区那段时（人刚在侧栏点了它，下一拍才从坞里拿下）让给主区——同一段只在一处，主区赢。
         */
        if (u.sessionId === $侧边会话id.get() && u.sessionId !== $activeSessionId.get()) {
          if (u.type === "item") 侧槽.upsertItem(u.item)
          if (u.type === "append" && !侧槽.appendItem(u.id, u.field, u.delta)) void resyncSession(client, u.sessionId)
          if (u.type === "dropItem") 侧槽.dropItem(u.id)
          if (u.type === "snapshot") {
            侧槽.applySnapshot(u.snapshot)
            $侧边团队.set(u.snapshot.team)
          }
          if (u.type === "queued") 侧槽.setQueued(u.queued)
          // 它的团队变了（2026-09-29）：整份换掉——与主区那条同一条纪律，只是写进坞里那段自己的一份
          if (u.type === "team") $侧边团队.set(u.team)
          // 退出了要立刻反映到列表：坞里那格的输入框靠它判断还能不能写（与主区同一句）
          if (u.type === "state" && u.state === "exited") {
            const pid = $activeProjectId.get()
            if (pid) void loadSessions(client, pid)
          }
          return
        }
        if (receiveBotUpdate(u, id => void resyncBot(client, id).catch(fail))) return
        if (u.sessionId !== $activeSessionId.get()) return
        if (u.type === "progress") 主槽.$progress.set(u.progress)
        if (u.type === "analysisRoute") routeController.receive(u.sessionId, u.route)
        if (u.type === "snapshot") routeController.receive(u.sessionId, u.snapshot.analysisRoute)
        if (u.type === "item") upsertItem(u.item)
        if (u.type === "append" && !appendItem(u.id, u.field, u.delta)) void resyncSession(client, u.sessionId)
        if (u.type === "dropItem") dropItem(u.id) // 服务端摘掉一条(如「只想没说」并进新的)——实时流跟着删(审查 debug F3)
        if (u.type === "bytes") appendBytes(u.data)
        if (u.type === "snapshot") {
          applySnapshot({
            items: u.snapshot.items,
            terminal: u.snapshot.terminal,
            trimmed: u.snapshot.terminalTrimmed,
            // **当前**内核实例。缺省 = 还没有内核，不是「不陈旧」
            kernelInstanceId: u.snapshot.kernelInstanceId,
            // agent 在问「能不能」（A2）。**缺省 = 没有人在问**，那时卡要消失
            pendingPermission: u.snapshot.pendingPermission,
            // 这一段可以调的开关（A3）。**缺省 = 没有这回事**
            configOptions: u.snapshot.configOptions,
            team: u.snapshot.team,
            // 内核状态（笔记本，2026-08-26）。缺省 = 还没有内核，不是「不陈旧」——与 kernelInstanceId 同一条理由
            kernels: u.snapshot.kernels,
            progress: u.snapshot.progress,
            queued: u.snapshot.queued,
          })
        }
        // 团队变了（team-board）：整份换掉
        if (u.type === "team") {setTeam(u.team);if(u.sessionId===$activeSessionId.get())void loadArtifacts(client,u.sessionId)}
        // 内核状态变了（笔记本，2026-08-26）：与 team 同一条纪律，整份换掉
        if (u.type === "kernels") setKernelsAtom(u.kernels)
        // 待发单变了（2026-09-23）：同一条纪律，整份换掉
        if (u.type === "queued") setQueued(u.queued)
        // 产物变了（2026-08-26）：只说变了，清单重拉
        // 只认当前会话的：别的会话变了不拉——拉回来也会被身份守卫丢掉，白打一次 IPC
        if (u.type === "artifactsChanged" && u.sessionId === $activeSessionId.get()) void loadArtifacts(client, u.sessionId)
        // 会话退出要立刻反映到侧栏与输入框，否则还能继续打字却写不进去
        if (u.type === "state" && u.state === "exited") {
          const pid = $activeProjectId.get()
          if (pid) void loadSessions(client, pid)
        }
      },
      /**
       * **跳号不再只是报警，而是重新同步。**
       * 旧设计（seq + 环形缓冲）少的那一段补不回来，只能告诉用户「丢了」。
       */
      onResync: (sessionId) => void resyncSession(client, sessionId),
      /**
       * 连接状态是**推来的**（②-B · R3）。
       *
       * 轮询的话，从断开到被发现之间那段时间里界面显示的是「连着」——
       * **那是一个看起来很确定的谎**。这里只换那一台的状态，
       * 不整份重取：断线抖动时重取会打出一串请求，
       * 而列表回来之前界面显示的仍是旧的。
       */
      onRemote: (u) => {
        setConnectionState(u.connectionId, u.state)
        if (u.state.kind !== "ready") return
        for (const id of new Set([$activeSessionId.get(), $侧边会话id.get()])) {
          if (!id || $sessionRecovery.get()[id]?.pending) continue
          const s = [...$sessions.get(), ...$tempSessions.get()].find((s) => s.sessionId === id)
          if (s?.kind === "native" && s.remote?.connectionId === u.connectionId &&
            (s.state === "exited" || $sessionRecovery.get()[id]?.error)) void 恢复会话(id)
        }
      },
      /**
       * 名单里那行字变了（远程内核，2026-09-03）：**整份重取。**
       *
       * 与上面那条相反——这里改的不是状态而是记录本身（解释器路径），
       * 而改它的可能是 `run_code`（在服务器上探到唯一一条就自己写进去）。
       * 界面这边没有别的办法知道，不重取就会一直显示「还没选」。
       */
      onTerminalSSH: (terminalId, name) => {
        if ($dockOpen.get() && $dockSessionId.get() === terminalId) sshPicker.current?.(name)
      },
      onRemoteListChanged: () => {
        void loadTasks(client)
        void loadConnections(client)
        void loadTempSessions(client)
      },
      // 更新的进度（2026-09-06）：**推来的整份状态直接换掉手里那份**，界面不自己算
      onUpdatePush: (u) => 设更新回执(u),
      /**
       * 点了一条桌面通知（2026-09-27）：回到那段。**推只是「醒一醒」**（2026-09-28）——醒了去拉 `takePendingOpenSession`，
       * 头一批名单没回来之前连拉都先不拉（见 `通知回段门`）。路由规则在 `open-session-route.ts`，读 atom 不读闭包。
       */
      onOpenSession: (id) => void 回段门.推醒(id),
      onProblem: note,
    })
    return () => {
      撤了 = true
      退订()
    }
    // **依赖里刻意不放 projectId**：它变化时不该退订重订，
    // 那会在切换的空隙里漏掉更新。回调内部直读 atom 拿最新值
  }, [ready, client])

  /**
   * **一整轮是不是还开着。** 由 `items` 派生，但它一轮只翻两次
   * （false→true→false），不像 `items` 每来一个 token 就变一次——
   * 所以它可以进 effect 依赖，`items` 不行。下面那个 effect 依赖的就是这个区别。
   */
  const busy = useStore($回合进行中)
  /** 主区这段说过话没有 · 哪几段正在回退（按 sessionId）。都是只在翻转时变的值，壳订得起 */
  const 主区说过话 = useStore($说过话)
  const 回退中们 = useStore($回退中)

  /**
   * 重取账本：列表 + 最新那条的详情 + 上下文用量。
   *
   * **只在项目概览开着时做**——这三样只长在那一屏，没人看的时候不该打 IPC。
   *
   * ## 为什么必须一路取到 `getRun`
   *
   * 产出栏的数字**不是存下来的，是 `getRun` 每次调用现算的**
   * （中枢里的 `diffSince(workspace, baseline)`）。只重取 `listRuns` 不够：
   * 最新那条 Run 的 id 通常**没变**，而 `latestRunId` 没变就不会触发下面那个
   * effect，**屏幕上那份 diff 仍然是旧的**——而且它长得和新的一模一样，
   * 没有任何东西会说它过期了。
   *
   * ## 一律直读 atom
   *
   * 它同时被 effect 和 `window` 的 focus 监听器调用，而后者活得比任何一次渲染都长，
   * 闭包捕获的值会永远停在挂监听那一刻。这正是文件头那条
   * 「非渲染路径一律用 `$atom.get()` 直读」说的场景。
   */
  const refreshLedger = useCallback(async () => {
    /**
     * **「账本这一屏开着没有」现在有两个来源**（2026-08-17，批 1）。
     *
     * 「产出」与「变更」搬去了右侧坞的「审阅」，而这个条件当时还写着
     * `view === "panel"`——于是坞里那两张卡**再也不刷新**。
     *
     * 它的表现是最坏的一种：屏幕上写着「无法确定——没有取到 git 基线」，
     * 而真相是「未改动任何文件」。**那句话看起来像一个正当答案**，
     * 不像一个失效。e2e 当场抓住了它（`workspace-refresh`）。
     *
     * 教训不是「加个条件」，是：**把一块界面搬家时，喂它的那条管子
     * 未必跟着搬**——而管子断了通常不出声。
     */
    const 在看账本 =
      $rightDockOpen.get() &&
      ($rightDockTenant.get() === "review" || $rightDockTenant.get() === "overview")
    if (!在看账本) return
    void loadContextUsage(client, $activeSessionId.get())
    const pid = $activeProjectId.get()
    if (!pid) return
    await loadRuns(client, pid, $activeSessionId.get())
    loadRunDetail(client, $runs.get()[0]?.runId)
  }, [client])

  useEffect(() => {
    /**
     * **依赖里绝不能放 `items`。** 它每来一个 token 就变一次，
     * 于是每个 token 打一次 IPC——第一版就是这么写的，
     * 表现为整个 e2e 套件开始随机超时（每次挂的还不是同一条）。
     *
     * 2026-08-09（U4 补验的 e2e 撞出来的生产缺陷）：`loadRuns` 此前**只挂在
     * `projectId` 变化上**，而项目在启动时就定下来了——于是这份列表永远停在
     * 「打开项目那一刻」，之后账本记了什么，界面一概不知道。
     * 受害的不止变更 pane，`runs[0]` 还喂着产出与成本两个面板，
     * **三个一起在真实产物上是死的，而它们各自的单元测试全绿**。
     * 与下面「产出与成本从这里来」那段注释记的是同一种死法，隔了几个 Task 又来一次。
     *
     * `busy` 进依赖是为了**回合结束时再取一次**：人可以开着概览等结果，
     * 只在打开时取一次的话，那一屏会一直停在回合开始前的样子。
     */
    void refreshLedger()
    // **坞开合与换房客也要触发**：它们和切屏是同一件事的两个入口
  }, [refreshLedger, sessionId, view, projectId, busy, rightDockOpen, rightDockTenant])

  /**
   * **窗口重新拿到焦点也要重取。**（①-B″ · U4 追加项的一半）
   *
   * 计划原写的是用 `@parcel/watcher` 监听工作区。查下来那句话**指错了面板**：
   * 变更 pane 显示的是逐次工具调用**当时**拍下的历史事实，外部编辑不该改写它；
   * 真正会过期的是产出栏，因为它现算。
   *
   * 而「切到编辑器改文件、再切回 DAWN」这个主场景，focus 就够了，
   * **代价是零依赖、零协议改动**。原生模块 + 项目级推送通道换来的增量只是
   * 「并排放着不切窗口也刷新」，留到阶段 ③ 与 worktree 隔离一起做——
   * 那时工作区归 agent 独占，「谁改的」才分得清，监听的语义也才干净。
   */
  useEffect(() => {
    const onFocus = () => void refreshLedger()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [refreshLedger])

  /**
   * 切换 dock 里看的终端：**先清空再取快照**，否则上一个终端的输出
   * 会倒灌进这一个。与主区那条是同一套纪律，只是写的是另一份 atom。
   */
  useEffect(() => {
    resetDockTerminal()
    if (!dockSessionId) return
    let live = true
    client
      .get<{ terminal?: string; revision: number; sessionId: string }>("subscribeSession", {
        sessionId: dockSessionId,
      })
      .then((snap) => {
        // 取回来时人可能已经切走了——**过去的结果不许覆盖现在的**
        if (!live || snap.sessionId !== $dockSessionId.get()) return
        setDockChunks(snap.terminal ? [snap.terminal] : [])
        client.expectRevision(dockSessionId, snap.revision)
      })
      .catch(fail)
    return () => {
      live = false
      if (dockSessionId === $activeSessionId.get()) return
      client.forgetRevision(dockSessionId)
      client.get("unsubscribeSession", { sessionId: dockSessionId }).catch(fail)
    }
  }, [client, dockSessionId])

  /** 切会话：清空 transcript 并作废飞行中的请求，再取新会话的全量快照 */
  useEffect(() => {
    // 切到的这一段若挂着自己的回显（空态第一句，A1）就留着：快照到之前那一下不再是「还没有对话」
    resetTranscript(sessionId)
    setContextUsage(undefined)
    if (!sessionId) return
    /**
     * **取完快照要把会话列表也重取一遍**（会话续接，2026-08-11）。
     *
     * 订阅这一步会把一段已退出的对话**续起来**（后端做的），于是它的状态
     * 从 `exited` 变回 `alive`。而列表是另一次请求取回来的——不重取的话，
     * 界面上那条仍写着「已退出」，输入框也仍然是禁用的：
     * **对话恢复出来了，人却打不了字**。
     */
    void resyncSession(client, sessionId).then(() => {
      // 续接后才有本轮修改的历史存档。过期订阅不能抢走新会话的清单请求。
      if (sessionId === $activeSessionId.get()) void loadArtifacts(client, sessionId)
      void loadContextUsage(client, sessionId)
      // 直接调用而不是依赖上面的 `重取会话`：它定义在后面，
      // 而这个 effect 要早于它——**这三行就是它做的事**
      const pid = $activeProjectId.get()
      if (pid) void loadSessions(client, pid)
      void loadTempSessions(client)
    })
    return () => {
      /**
       * **还在跑的那一段，切走了也继续听着**（2026-08-19 修）。
       *
       * ## 这是一个探针拍下来的洞
       *
       * 侧栏那一格「跑着」的数据来自推送流。而 `events.bump` 里有一句
       * `if (!this.subscribed.has(sessionId)) return`——**退订之后那一段的
       * 一切更新都收不到了**。于是：切走一段正在跑的对话，
       * 它的「跑着」**永远挂在那儿**，活早干完了也不掉。
       *
       * 量到的（`sleep 6` 的活，切走之后盯了 11 秒）：
       * `甲那段：跑着 / 跑着 / 跑着 …` 一次都没变回去。
       *
       * **而「你切走了也想知道它在跑」正是作者选那个形状的理由**，
       * 所以这不是一个边角——它恰恰是那颗标记存在的场景，
       * 而在那个场景里它是个会粘住的谎。
       *
       * ## 为什么是「继续听」，不是「让忙闲绕过订阅」
       *
       * 后者要新增一种协议更新、还要回答「它算不算一次 revision」
       * （渲染进程靠 revision 连号来发现丢帧）。
       * 而这里要表达的意思本来就很简单：**它还在替我干活，我就继续听着。**
       * 代价有界：只在跑着的时候多收一段的字节流，跑完就退订
       * （见下面那个订阅里 `busy → false` 那一支）。
       */
      if ($跑着的会话.get().has(sessionId)) return
      // 切走的那段正挂在坞里（侧边对话，2026-09-24）：订阅归坞那边管，这里退订就把坞里那段掐断了
      if (sessionId === $侧边会话id.get()) return
      // The dock keeps its current PTY subscribed even while hidden.
      if (sessionId === $dockSessionId.get()) return
      client.forgetRevision(sessionId)
      client.get("unsubscribeSession", { sessionId }).catch(fail)
    }
  }, [client, sessionId])

  /**
   * 最新 Run 的详情：**产出与成本从这里来**。
   *
   * 初版把 `facts={undefined}` 写死在 JSX 里，产出栏因此永远显示「无法确定」——
   * 那三条硬要求里的第一条（可能包含你自己的修改）在真实界面上永远不会出现。
   * 测试是绿的，功能是死的。
   */
  const latestRunId = runs[0]?.runId
  useEffect(() => {
    loadRunDetail(client, latestRunId)
  }, [client, latestRunId])

  /**
   * 成本属于**回合**，不属于工具调用。
   *
   * 上一版取的是 `runDetail?.cost ?? latestRun?.cost`，而 `latestRun` 是
   * `runs[0]`——**最新那条 run**。一轮里只要有过一次工具调用，
   * 最新那条就是 `tool_call:...`，它身上没有成本，于是成本栏显示「尚未记录」。
   *
   * **native 的那条 e2e 之所以是绿的，是因为它那一轮没有工具调用**，
   * 正好把这个掩盖了。claude 那条（假 CLI 会调一次工具）当场就红了。
   */
  const latestCost = useMemo(
    () => runs.find((r) => r.sessionId === sessionId && r.requestType === "agent_turn" && r.status !== "running")?.cost,
    [runs, sessionId],
  )

  /**
   * 本机内核（②-A · K2）。**每次打开设置都重扫，不缓存**——
   * 人可能刚在别处 `installspec` 了一个，缓存住的表现是「我装了但 DAWN 看不见」，
   * 而那看起来像 DAWN 坏了。
   */
  const [kernels, setKernels] = useState<{
    kernels: KernelRow[]
    problems: { dir: string; reason: string }[]
    shadowed: { name: string; dir: string }[]
  }>({ kernels: [], problems: [], shadowed: [] })
  const refreshKernels = useCallback(() => {
    client.get<typeof kernels>("listKernels", {}).then(setKernels).catch(fail)
  }, [client])

  /**
   * 两个解释器路径（2026-08-10，作者定的机制）。
   * **没配的那个是 undefined**，界面据此显示「还没配置」而不是一个空串。
   */
  const [interpreters, setInterpreters] = useState<{ python?: string; r?: string }>({})
  const [interpreterRead, setInterpreterRead] = useState<{ loaded: boolean; error?: string }>({ loaded: false })
  const refreshInterpreters = useCallback(() => {
    client.get<{ python?: string; r?: string }>("getInterpreters", {}).then(paths => {
      setInterpreters(paths); setInterpreterRead({ loaded: true })
    }).catch(error => setInterpreterRead({ loaded: false, error: error instanceof Error ? error.message : String(error) }))
  }, [client])
  useEffect(() => { if (ready) refreshInterpreters() }, [ready, refreshInterpreters])
  // 首次启动只判定一次；先等待凭证元数据，避免已有配置的用户闪现引导。
  // 不把 API key 放进 UI 存储：这里仅使用服务商 id 和非敏感的完成标记。
  const [跳过向导, 设跳过向导] = useState(读跳过)
  const [向导起点, 设向导起点] = useState<"welcome" | "key">("welcome")
  const [向导中, 设向导中] = useState(false)
  const 引导启动已判定 = useRef(false)
  useEffect(() => {
    if (引导启动已判定.current) return
    if (读引导完成() || 读跳过()) {
      引导启动已判定.current = true
      return
    }
    if (!凭证到手) return
    引导启动已判定.current = true
    if (creds.configured.length > 0 || (creds.broken?.length ?? 0) > 0) {
      // 暂时解不开的已存凭证仍代表配置过，不强迫重走介绍。
      记引导完成()
      return
    }
    invalidateAppNavigation()
    设向导中(true)
  }, [凭证到手, creds.configured, creds.broken])
  const 打开首次引导 = useCallback(() => {
    invalidateAppNavigation()
    引导启动已判定.current = true
    设向导起点("welcome")
    // 手动打开仅改变当前窗口，不清除长期完成/跳过记录。
    设跳过向导(false)
    设向导中(true)
  }, [])
  const 探测解释器 = useCallback(() => client.get<探测结果>("probeInterpreters", {}), [client])
  const 存解释器 = useCallback(async (language: "python" | "R", path: string) => {
    const r = await client.get<{ python?: string; r?: string; problem?: string }>("setInterpreter", { language, path })
    setInterpreters({ ...(r.python ? { python: r.python } : {}), ...(r.r ? { r: r.r } : {}) })
    setInterpreterRead({ loaded: true })
    if (r.problem) throw new Error(r.problem)
  }, [client])
  const saveInterpreter = useCallback((language: "python" | "R", path: string) => {
    void 存解释器(language, path).catch(fail)
  }, [存解释器])
  const saveRemoteInterpreter = (connectionId: string, language: 内核语言, path: string) => {
    void client.get("setRemoteInterpreter", { connectionId, language, path })
      .then(() => loadConnections(client))
      .catch(fail)
  }

  /**
   * 这个会话现在有哪些变量（②-A · K5 · S14）。
   *
   * **进概览时问一次，换会话时重问**——不做轮询：
   * 每次问都是一次内核往返，轮询会让一个空着的面板持续骚扰内核。
   * 想看最新的，切走再切回来（与产出栏同一个手势）。
   */
  const [variables, setVariables] = useState<VariablesState>(undefined)
  const 在看概览 = rightDockOpen && rightDockTenant === "overview"

  /**
   * 笔记本格的 cell 清单（plan 2026-08-26-笔记本 Task 8）：从当前会话转录里筛出来，`items` 一变就重算。
   * 角标要的计数也在这儿灌进 `$cellCount`——RightDock 拿不到 `items`，走 `$artifacts` 同一条路。
   */
  const 笔记本cells = useStore($笔记本cells)
  useEffect(() => { setCellCount(笔记本cells.length) }, [笔记本cells])
  /** 最近一个语言已知的 cell 的语言：概览格问变量时顺手带上，让它问对话里正在用的那个内核 */
  const 最近cell语言 = useMemo(
    () => [...笔记本cells].reverse().find((c) => c.languageKnown && c.language !== undefined)?.language,
    [笔记本cells],
  )
  const 对话内核 = useStore($kernels)
  const [笔记本在跑, 设笔记本在跑] = useState(false)
  /** 中断失败之类**不经 `onRun`** 的错走这条；`onRun` 自己抛的错由面板记着（它要留住草稿），这里不重复记 */
  const [笔记本错, 设笔记本错] = useState<string | undefined>(undefined)
  useEffect(() => { 设笔记本在跑(false); 设笔记本错(undefined) }, [sessionId])

  useEffect(() => {
    if (!在看概览 || !sessionId) {
      setVariables(undefined)
      return
    }
    // 陈旧守卫(I4):快切两会话时,A 的变量回来晚了不许覆盖 B 的面板。切 sessionId → effect 重跑 → cleanup 作废上一发
    let 作废 = false
    client
      .get<Exclude<VariablesState, undefined>>("listVariables", { sessionId, ...(最近cell语言 ? { language: 最近cell语言 } : {}) })
      .then((v) => { if (!作废) setVariables(v) })
      .catch(fail)
    return () => { 作废 = true }
  }, [client, 在看概览, sessionId, 最近cell语言])

  /**
   * 环境快照（S17）。与变量同一个手势：**开着面板时取一次**。
   *
   * 但它与变量有一处根本不同：**变量会变，环境不会**——
   * 这一份是准入时刻冻结的，重取只是为了切会话时换成新会话的那一份。
   */
  /**
   * 工具权限档位（2026-08-13）。**进设置时取一次**——它不会自己变。
   */
  const [revealProject, setRevealProject] = useState<{owner: string; path: string}>()
  const [projectPicker, setProjectPicker] = useState<RemoteProjectTarget>()
  const [layoutTarget, setLayoutTarget] = useState<import("./analysis-layout-dialog.js").LayoutTarget>()

  const [权限档, 设权限档] = useState<"allow-all" | "ask-risky" | "deny-risky">("allow-all")
  const 默认权限写入 = useRef(false), 默认权限版本 = useRef(0)
  /**
   * 用量（S21）。**进那一屏时才拉**——它要扫全表，而绝大多数会话
   * 从头到尾不会打开这一屏。
   */
  const [用量, 设用量] = useState<用量数据 | undefined>(undefined)
  const 拉用量 = useCallback(() => {
    client.get<用量数据>("getUsage", {}).then(设用量).catch(fail)
  }, [client])
  // 默认档也能从终端菜单修改：继承默认的会话不能停留在初次读取的值。
  useEffect(() => {
    if (!ready) return
    let active = true, reading = false
    const read = async () => {
      if (reading || 默认权限写入.current) return
      reading = true
      const version = 默认权限版本.current
      try {
        const r = await client.get<{ mode: "allow-all" | "ask-risky" | "deny-risky" }>("getPermissionMode", {})
        if (active && version === 默认权限版本.current) 设权限档(r.mode)
      } catch { /* Keep the last known default; session controls report their own read errors. */ }
      finally { reading = false }
    }
    void read()
    const timer = setInterval(() => { void read() }, 1000)
    return () => { active = false; clearInterval(timer) }
  }, [client, ready])
  const 设默认档 = useCallback(
    (m: "allow-all" | "ask-risky" | "deny-risky") => {
      if (默认权限写入.current) return
      默认权限写入.current = true; 默认权限版本.current++
      const 旧的 = 权限档
      设权限档(m)
      client
        .get<{ mode: "allow-all" | "ask-risky" | "deny-risky" }>("setPermissionMode", { mode: m })
        .then((r) => 设权限档(r.mode))
        .catch((e: unknown) => {
          设权限档(旧的)
          fail(e)
        })
        .finally(() => { 默认权限写入.current = false; 默认权限版本.current++ })
    },
    [client, 权限档],
  )

  const [environment, setEnvironment] = useState<EnvironmentState>(undefined)
  useEffect(() => {
    if (!在看概览 || !sessionId) {
      setEnvironment(undefined)
      return
    }
    // 陈旧守卫(I4):同变量,A 的环境快照回来晚了不许覆盖 B
    let 作废 = false
    client
      .get<Exclude<EnvironmentState, undefined>>("getEnvironment", { sessionId })
      .then((v) => { if (!作废) setEnvironment(v) })
      .catch(fail)
    return () => { 作废 = true }
  }, [client, 在看概览, sessionId])

  /**
   * 能用来**开一段对话**的那些。
   *
   * **终端不在里面**（2026-08-11）：`shell` 那种 `kind: pty` 的 agent
   * 开出来的是一个终端，而终端已经有自己的家（对话区底下那条 dock）。
   * 留在这个清单里，人就会在「新建会话，用哪个 LLM」的菜单里看见 `shell`——
   * 而它既不是 LLM，点了也不会开出一段对话。
   */
  /**
   * 有没有一个 API 模型可用（native agent）——「优化输入」灰不灰看它。
   * 常传（2026-08-28 作者定的：按钮常驻）：native 会话走自己的模型；cli / ACP 会话先借配置里的 API 模型——
   * 走它们自己流量的那条路等一次问答原语造出来再接（见 DEVELOPMENT_HISTORY）。
   */
  const 有API模型 = useMemo(() => providers.agents.some((a) => a.kind === "native"), [providers])
  /** 顺序的理由见 `agent-order.ts`（2026-08-28：打包版首启一开口走了 claude CLI） */
  const agentIds = useMemo(() => 对话agent顺序(providers.agents), [providers])

  /**
   * **在服务器上干活时能用的**（T3，2026-08-21）：native，加标了 `remoteCapable` 的 ACP。
   *
   * 此前远端新建取的是 `agentIds[0]`——配置里第一个是 codex-acp 的话，
   * 远端会话静默变成本机 codex。判据与后端同一个函数（`能上服务器`），
   * 后端也拒；这里先滤，是不让人点到一个注定被拒的。
   */
  const 远端能用的agentIds = useMemo(
    () => providers.agents.filter((a) => a.kind !== "pty" && 能上服务器(a)).map((a) => a.agentId),
    [providers],
  )

  /**
   * 新建会话并直接进对话。
   *
   * **侧栏与空对话区共用它**——Hermes：*"One action, one home. A command may have
   * keyboard, palette, and visible affordances, but they invoke the same action
   * and state. Do not fork behavior per entry point."*
   */
  /* ── 文件浏览（②-A′ · F3/F4） ─────────────────────────────────── */

  const [filePreviewOpen, setFilePreviewOpen] = useState(true)
  const [filePath, setFilePath] = useState<string | undefined>(undefined)
  const [fileContent, setFileContent] = useState<FileContent | undefined>(undefined)
  /**
   * readFile 的陈旧守卫(审查 debug I2)。**先点大文件再点小文件**时,大文件的
   * readFile 后回来会顶着小文件的名字把内容覆盖上去——名字是 B、内容是 A,在说谎。
   * 每次发 readFile 领一张递增票,回来只在票还是最新时才落内容。openFile 与
   * 切树记忆两处共用这一张票(它们改的是同一个 filePath/fileContent)。
   */
  const 读票 = useRef(0)

  /**
   * 列一层目录。**失败要抛出去**——`DirNode` 接住之后显示原因，
   * 静静地给一个空目录会被读成「这个文件夹是空的」。
   */
  /**
   * 当前这一段。**两拨里都要找**（2026-08-11）：
   * `sessions` 是当前项目的，`tempSessions` 是不属于任何项目的临时会话。
   * 只找前者的话，点开一段临时会话会得到「没有这个会话」的空屏。
   *
   * （2026-08-17 挪到这儿：文件面板要知道这段会话长在哪台机器上，
   * 而它比原来那个位置早。**编译器指出来的**，不是我想起来的。）
   */
  const session =
    sessions.find((s) => s.sessionId === sessionId) ??
    tempSessions.find((s) => s.sessionId === sessionId)

  /**
   * 这棵树长在哪台机器上（批 3，2026-08-17）。
   *
   * **跟着当前会话走，不给切换器**（作者定的）：本地会话看本地，
   * 远端会话看那台服务器。你已经用「开哪段会话」表达过这个选择了，
   * 再让你选一次是多余的。
   */
  // An empty server project owns the file browser and first message without a temporary session.
  const remoteDraft = !sessionId && !projectId ? homeWorkspaceIntent?.remote : undefined
  const 文件所在 = session?.remote ?? remoteDraft
  // 首条消息之前也按项目所在的服务器读写解释器。连接记录暂缺时不能回退到本机。
  const connectionId = 文件所在?.connectionId
  const probeCurrentInterpreters = connectionId
    ? () => client.get<探测结果>("probeInterpreters", { connectionId })
    : 探测解释器
  useEffect(() => {
    if (!设置在场 || connectionId) return
    refreshKernels()
    refreshInterpreters()
  }, [设置在场, connectionId, refreshKernels, refreshInterpreters])

  const openingRemote = useRef(false)
  useLayoutEffect(() => {
    if ((sessionId || projectId) && homeWorkspaceIntent?.remote) setHomeWorkspaceIntent({path:undefined})
  }, [sessionId, projectId, homeWorkspaceIntent])

  const reloadRoute = useCallback(async () => {
    if (!sessionId || !ready) return
    const ticket = routeController.begin()
    if (session?.kind !== 'native') {
      routeController.accept(ticket, { supported: false, reason: t("仅原生 API 主会话支持路线操作") }); return
    }
    try {
      const result = await client.get<AnalysisRouteReadResult>('getAnalysisRoute', { sessionId, includeHistory: true })
      routeController.accept(ticket, result)
    } catch (error) {
      routeController.accept(ticket, { supported: true, ...routeController.$state.get().result, error: { code: 'ROUTE_ERROR', message: error instanceof Error ? error.message : String(error) } })
      throw error
    }
  }, [client, ready, sessionId, session?.kind, routeController])
  // The first read can precede native resume and contain only inactive metadata.
  // Resume restores tool evidence without changing the route revision; reread on
  // its explicit state transition rather than retaining those unknown facts.
  useEffect(() => { void reloadRoute().catch(() => {}) }, [reloadRoute, routeResult?.route?.revision, busy, session?.state])


  const searchFiles = useCallback(
    async (query: string, 根: string): Promise<SearchResult> => {
      if (文件所在) return await client.get<SearchResult>("searchFiles", { connectionId: 文件所在.connectionId, path: 根, query })
      if (!sessionId && !projectId) throw new Error(t("还没有选中项目"))
      return await client.get<SearchResult>("searchFiles", { ...(sessionId ? { sessionId } : { projectId }), path: 根, query })
    },
    [client, projectId, sessionId, 文件所在],
  )
  const loadDir = useCallback(
    async (path: string): Promise<Listing> => {
      if (文件所在) {
        return await client.get("listDirectory", { connectionId: 文件所在.connectionId, path })
      }
      if (!sessionId && !projectId) throw new Error(t("还没有选中项目"))
      return await client.get("listDirectory", { ...(sessionId ? { sessionId } : { projectId }), path })
    },
    [client, projectId, sessionId, 文件所在],
  )

  /**
   * 打开一个文件。**先清空内容再取**——不清的话，上一个文件的内容会顶着
   * 新文件的名字显示一瞬间，那一瞬间是在说谎。
   */
  const openFile = useCallback(
    (path: string) => {
      /**
       * **打开坞，不切屏**（2026-08-17，批 2）。
       * 从「产出」里点一个文件名，对话不该消失——
       * 那正是把文件从整屏搬进坞的全部理由。
       */
      点开文件面板()
      setFilePreviewOpen(true)
      setFilePath(path)
      setFileContent(undefined)
      // **跟着当前会话所在的机器**（批 3）：远端会话读那台服务器上的
      const 去哪读 = 文件所在
        ? { connectionId: 文件所在.connectionId, previewSessionId:sessionId, path }
        : sessionId
          ? { sessionId, path }
        : projectId
          ? { projectId, path }
          : undefined
      if (!去哪读) return
      const 票 = ++读票.current
      client.get<FileContent>("readFile", 去哪读)
        .then((c) => { if (票 === 读票.current) setFileContent(c) })
        .catch(error => { if (票 === 读票.current) fail(error) })
    },
    [client, projectId, sessionId, 文件所在],
  )

  /**
   * 坞「产物」格（spec 2026-08-26-产物）。
   *
   * **换会话就重拉，没会话就清空**——清单是按会话的，留着上一段的会在新会话里说谎。
   * `产物焦点` 是「对话里产物条点了哪个」，**带着它所属的 sessionId**：
   * 面板挂着 `key={sessionId}`，切会话时它会重挂，而 state 的清零是在 effect 里、
   * 晚于那次重挂的首次渲染——光靠「切会话时清零」，上一段的焦点会在新会话的
   * 面板上重放一次（打开一个新会话根本没有的路径）。传下去之前先对一遍会话。
   */
  const [产物焦点, 设产物焦点] = useState<{ sessionId: string; path: string; nonce: number; turn?: ArtifactTurn | undefined } | undefined>(undefined)
  /** 焦点带一个递增计数：同一条产物再点一次也要重新进预览（同 path 的 state 不会触发更新） */
  const 产物焦点计数 = useRef(0)
  useEffect(() => {
    设产物焦点(undefined)
    // 先清空旧清单，等上面的 resyncSession 续接完成再拉取。
    setArtifacts(undefined)
  }, [sessionId])
  const 重拉产物 = useCallback(() => loadArtifacts(client, sessionId), [client, sessionId])
  const openArtifact = useCallback((path: string, turn?: ArtifactTurn) => {
    const sid = $activeSessionId.get()
    if (!sid) return
    设产物焦点({ sessionId: sid, path, turn, nonce: ++产物焦点计数.current })
    // 设置栏开着时这一列归设置——不先让它让开，坞就只在状态里开着（2026-09-16）
    坞上位()
    setRightDockTenant("artifacts")
    setRightDockOpen(true)
  }, [])
  /** 产物格自己的预览读文件：**身份要稳**（面板把它放进 effect 依赖），跟 `openFile` 同一条 readFile 路 */
  /**
   * **按会话读，不按项目**（2026-08-26 首用回归）：临时「项目」的 workspace 是 scratch 根，
   * 而会话（探针、账本里的相对路径）住在 `根/<时间戳>-xxxx/`。按 projectId 读就差这一层——
   * 作者第一次点开临时会话的产物 chip，坞里说「找不到」。`listArtifacts` 按会话工作区记路径，读也按它。
   */
  const resultRoot = 文件所在?.projectPath ?? 文件所在?.cwd
  const resultPath = useCallback((path:string) => resultRoot ? absoluteFilePath(path,resultRoot) : path,[resultRoot])
  const 读产物 = useCallback((path: string) => {
    const 去哪读 = 文件所在
      ? { connectionId: 文件所在.connectionId, previewSessionId:sessionId, path:resultPath(path) }
      : sessionId
        ? { sessionId, path }
        : projectId
          ? { projectId, path }
          : undefined
    if (!去哪读) return Promise.reject(new Error(t("还没有选中项目")))
    return client.get<FileContent>("readFile", 去哪读)
  }, [client, projectId, sessionId, 文件所在, resultPath])

  const 读产物缩略 = useMemo(()=>thumbnailLoader(async path=>{
    if (!sessionId || $activeSessionId.get()!==sessionId || $artifacts.get()!==artifacts)
      throw Error(t("会话已切换，请在当前会话重试"))
    if (connectionId && resultRoot && path.startsWith("/")) {
      const relative = relativeFilePath(resultRoot,path)
      if (!relative) throw Error(t("预览不可用"))
      path = relative
    }
    return client.get<FileContent>("readFile",{sessionId,path,resultThumbnail:true})
  }),[client,sessionId,connectionId,resultRoot,artifacts])

  /**
   * 案例卡片的封面（7.34，2026-09-15）：主进程从本机地址取图 → data URL。
   * **失败一律回 undefined**，卡片据此在封面位置写「封面没取到」，不画断图。
   */
  const 读本机图 = useCallback(
    async (url: string): Promise<string | undefined> => {
      try {
        const r = await client.get<{ mediaType: string; base64: string }>("fetchLocalImage", { url })
        return `data:${r.mediaType};base64,${r.base64}`
      } catch {
        return undefined
      }
    },
    [client],
  )

  /**
   * `@` 引用的文件源（2026-08-23，学自 dsh-at-file）：就是坞里文件格那两条（`loadDir` / `searchFiles`），
   * 远端会话跟着那台机器、令牌相对它的当前目录。**没有项目 / 没有远端 = 没有源**——菜单里要说清。
   */
  /** `@` 引用的第二档设置（7.23）：粘贴不算、文件名过滤。跟着当前项目的工作区取（那一套规则按工作区存） */
  const tasks = useStore($tasks)
  const 当前工作区路径 = sessionId
    ? (tasks.find((t) => t.sessionId === sessionId)?.workspace ?? tasks.find((t) => t.sessionId === sessionId)?.scratchWorkspace)
    : undefined
  const turnReview = useMemo(() => ({
    workspace: 当前工作区路径,
    open: openFile,
    load: async (toolCallId: string, path: string) => {
      if (!sessionId || $activeSessionId.get() !== sessionId) return undefined
      const result = await client.get<{ diff?: string }>("readTurnDiff", { sessionId, toolCallId, path })
      return $activeSessionId.get() === sessionId ? result.diff : undefined
    },
  }), [client, sessionId, openFile, 当前工作区路径])
  /** Bot room reads the same scoped files without changing the dock tenant. */
  const readBotArtifact = useCallback((path: string) => {
    return 读产物(botArtifactPreviewPath(path, 当前工作区路径, !!文件所在))
  }, [读产物, 当前工作区路径, 文件所在])

  const botOwnerScope = JSON.stringify([sessionId, 当前工作区路径, session?.projectId, session?.remote?.connectionId, session?.remote?.cwd])
  const prepareAnalysisDelivery = !sessionId || session?.remote ? undefined : (paths:string[], verify = false) => {
    if($activeSessionId.get()!==sessionId)return
    try {
      beginDelivery(botOwnerScope,deliverySelectionPaths(paths,当前工作区路径), verify)
      坞上位();setRightDockTenant('artifacts');setRightDockOpen(true)
    } catch(error) { fail(error) }
  }

  const botTeam = visibleBotTeam(storedBotTeam, sessionId, {workspace: 当前工作区路径, projectId: session?.projectId, connectionId: session?.remote?.connectionId, remoteCwd: session?.remote?.cwd})
  const [艾特设置, 设艾特设置] = useState<艾特设置>({ ignorePasted: true, globalRules: [] })
  /** 线那头回的东西不信到底：缺字段就按默认（测试里的假 client 对不认识的操作回 `{}`） */
  const 整理艾特设置 = (r: Partial<艾特设置> | undefined): 艾特设置 => ({
    ignorePasted: r?.ignorePasted ?? true,
    globalRules: Array.isArray(r?.globalRules) ? r.globalRules : [],
    ...(Array.isArray(r?.workspaceRules) ? { workspaceRules: r.workspaceRules } : {}),
  })
  useEffect(() => {
    if (!ready) return
    let 作废 = false
    设艾特设置({ ignorePasted: true, globalRules: [] })
    client
      .get<艾特设置>("getAtFileSettings", 当前工作区路径 ? { workspace: 当前工作区路径 } : {})
      .then((r) => { if (!作废) 设艾特设置(整理艾特设置(r)) })
      .catch((e) => { if (!作废) fail(e) })
    return () => { 作废 = true }
  }, [client, ready, 当前工作区路径])
  const 改艾特设置 = useCallback(
    (patch: { ignorePasted?: boolean; globalRules?: 艾特设置["globalRules"]; workspaceRules?: 艾特设置["globalRules"] }) => {
      client
        .get<艾特设置>("setAtFileSettings", { ...patch, ...(当前工作区路径 ? { workspace: 当前工作区路径 } : {}) })
        .then((r) => 设艾特设置(整理艾特设置(r)))
        .catch(fail)
    },
    [client, 当前工作区路径],
  )
  const 滤掉 = useMemo(() => 编文件规则([...艾特设置.globalRules, ...(艾特设置.workspaceRules ?? [])]), [艾特设置])
  const 引用文件 = useMemo(
    () => (sessionId || 文件所在 ? { 根: 文件所在?.cwd ?? "", loadDir, search: searchFiles, 滤掉, 护粘贴: 艾特设置.ignorePasted } : undefined),
    [sessionId, 文件所在, loadDir, searchFiles, 滤掉, 艾特设置.ignorePasted],
  )
  /** 点引用栏那一行：远端读那台机器；本地打开坞里的预览（readFile 那条路） */
  const 打开引用 = useCallback((path: string) => openFile(文件所在 ? absoluteFilePath(path, 文件所在.cwd) : path), [openFile, 文件所在])

  const openExternally = useCallback(
    (path: string) => {
      if (!projectId) return
      client
        .get<{ problem?: string }>("openExternally", { projectId, path })
        // **系统拒绝要出声**，不是什么都没发生
        .then((r) => { if (r.problem) fail(new Error(r.problem)) })
        .catch(fail)
    },
    [client, projectId],
  )

  /* ── 删除（2026-08-10） ──────────────────────────────────────── */

  const [confirming, setConfirming] = useState<ConfirmRequest | undefined>(undefined)
  /** 保存 key 后验证确定没过——弹出来（2026-09-28 作者要的）；只告知，一颗「知道了」 */
  const [key没过, 设key没过] = useState<{ title: string; detail: string } | undefined>(undefined)

  /**
   * ── 远端连接（②-B · R3/R4）───────────────────────────────────────
   *
   * 名单与状态在 store 里（服务端说了算）；**这里只有三样此刻的东西**：
   * 正在编辑哪一台、哪一台正在连、上一次操作出了什么错。
   */
  const connections = useStore($connections)
  const folderState=useFolderIssues(client,ready && (projects.length > 0 || connections.length > 0),JSON.stringify([
    projects.map(p=>p.workspace),connections.map(c=>[c.id,c.state.kind,c.projects?.map(p=>p.path)]),sessionId,projectId,homeWorkspaceIntent?.path,
  ]),fail)
  const issueOf=(s:SessionSummary)=>s.remote
    ?folderState.find(s.remote.projectPath,s.remote.connectionId)
    :folderState.find(tasks.find(row=>row.sessionId===s.sessionId)?.workspace??projects.find(p=>p.projectId===s.projectId)?.workspace)
  const currentIssue=session?issueOf(session):folderState.find(homeWorkspaceIntent?.path,remoteDraft?.connectionId)
  const [relocating,setRelocating]=useState<FolderTarget>()
  const currentServer = connections.find(c => c.id === connectionId)
  const reportServerReady = currentServer?.state.kind === "ready"
  // A remote project may change or reconnect without changing the active session.
  const remoteReportScope = session?.remote ? JSON.stringify([
    session.remote.connectionId, session.remote.projectPath, reportServerReady,
  ]) : undefined
  const previousReportScope = useRef({sessionId, remoteReportScope})
  useEffect(() => {
    const previous = previousReportScope.current
    previousReportScope.current = {sessionId, remoteReportScope}
    if (!sessionId || sessionId !== previous.sessionId || !remoteReportScope ||
        previous.remoteReportScope === remoteReportScope) return
    setArtifacts(undefined)
    void loadArtifacts(client,sessionId)
  }, [client, sessionId, remoteReportScope])

  /** 新建项目先进入输入页，明确选择「新建任务」时才直接打开服务器会话。 */
  const [filingSession, setFilingSession] = useState<SessionSummary>()
  const filingServer = connections.find(c => c.id === filingSession?.remote?.connectionId)
  const [homeProjectDialog, setHomeProjectDialog] = useState<{
    project?: ProjectSummary; revision: number; task?: boolean; initialServer?: string; addedServer?: string
    editServer?: ServerProject & { connectionId: string; label: string }
  }>()
  const openTaskDialog = useCallback((initialServer?: string) => {
    setHomeProjectDialog(current => current ?? { task: true, revision: appPageRevision(), ...(initialServer ? { initialServer } : {}) })
  }, [])
  const 回到初始画面 = useCallback(() => {
    setHomeWorkspaceIntent({ path: undefined })
    setActiveSessionId(undefined)
    setView("conversation")
  }, [])

  useEffect(() => window.dawn?.onTrayNewTask?.(() => openTaskDialog()), [openTaskDialog])

  /**
   * 空态那颗「先出方案」（2026-09-27）。**state 给渲染、ref 给发送**：`/plan 问题` 在同一次提交里先切开关再调 `onStart`，
   * 那时 state 还没更新——读 ref 才是按下那一刻的真值。
   */
  const 空态方案 = useRef(false)
  const [空态方案开, 设空态方案开] = useState(false)
  const 设空态方案 = (v: boolean) => {
    空态方案.current = v
    设空态方案开(v)
  }
  /** 空态发出去用的是 `agentIds[0]`（与空态那颗 agent pill 同一个判据）：它不是 native 就用不了先出方案 */
  const 空态方案不能 =
    providers.agents.find((x) => x.agentId === agentIds[0])?.kind !== "native"
      ? t("这个 agent 不归 DAWN 管工具，先出方案用不了")
      : undefined
  // 按下之后换成了不支持的 agent：那一下作废，别留一个「按下 + 灰着」、也别带着它去建会话
  useEffect(() => {
    if (空态方案不能 && 空态方案.current) 设空态方案(false)
  }, [空态方案不能])

  const 新建任务 = async (
    opts: {
      workspace?: string | undefined
      remote?: SessionSummary["remote"]
      firstMessage?: string | undefined
      agentId?: string | undefined
      /** 继承 native 会话历史与模型状态。指定回复时只继承到该条为止。 */
      contextFromSessionId?: string | undefined
      contextThroughEntryId?: string | undefined
      /** 第一句话带的图（协议 4.13）。**空态那一屏也能粘图** */
      images?: readonly import("./views.js").图片来源[] | undefined
      /** 空态排队的外部文件（2026-08-25）：会话建出来之后在这里落盘、拼 `@`——空态自己没有 sessionId */
      files?: readonly import("./views.js").排队的外部文件[] | undefined
      /**
       * 建好了**不切过去**（侧边对话，2026-09-24）：坞里「另开一段」建的是坞里那段，主区不动。
       * 不切项目、不切会话、不切屏；新会话的 id 回给调用点，由它挂进坞。缺省 = 原样切过去
       */
      不切过去?: boolean | undefined
      /** 第一句按先出方案发（2026-09-27）：空态那颗开关按着、或打的是 `/plan …` */
      先出方案?: boolean | undefined
    } = {},
  ): Promise<string | undefined> => {
    const { workspace, firstMessage, images, files, contextFromSessionId } = opts
    const agentId = opts.agentId ?? agentIds[0]
    if (!agentId) {
      note(t("配置里还没有可用的 agent——先去设置里加一个"))
      return
    }
    /**
     * **记下按下时人在哪一屏**（2026-08-12 补上，与 `startSession` 同一条）。
     *
     * 漏掉这一句的后果是：「按下新建任务 → 还没建好 → 人切到项目概览 →
     * 回调到了」会把他**从刚打开的那一屏上拽走**，而且之后没有任何东西
     * 把他送回去。这条路在 `startSession` 上 2026-08-09 就修过一次，
     * 我新写这条时**把它落下了**——`app-mvp` 里那条用例当场抓住。
     *
     * 它在 e2e 全量跑里出现过两次，单独跑必绿：
     * **「只在忙的时候错」不是偶发，是窗口小。**
     */
    const from = $view.get()
    const pageRevision = appPageRevision()
    const stillOnPage = () => appPageRevision() === pageRevision
    let unsentTask: string | undefined
    try {
      const t = await client.get<import("../protocol/index.js").TaskSummary>("createTask", {
        agentId,
        // **不给就是不给**：`workspace: undefined` 与「没设」是同一件事，
        // 而空串会被记成「设了一个空路径」——那是第三种状态，没人想要
        ...(opts.remote ? { connectionId: opts.remote.connectionId, remoteProjectPath: opts.remote.projectPath }
          : workspace ? { workspace } : {}),
        ...(contextFromSessionId ? { contextFromSessionId } : {}),
        ...(opts.contextThroughEntryId ? { contextThroughEntryId: opts.contextThroughEntryId } : {}),
      })
      if (opts.remote && (firstMessage || images?.length)) unsentTask = t.taskId
      // **任务列表刷新挪出关键路径**（2026-08-27，作者报的「切会话慢」）：
      // 它只喂侧栏的任务列表，不参与「主区找不找得到这段会话」——放后台跑，
      // 别挡着开聊。会话列表那几拨（下面）是找会话用的，留在路上。
      // 没给路径的那条例外：坞认它在不在「会话」那一组要看任务单，在下面与临时会话一起等（审查 M1）
      if (workspace) void loadTasks(client)
      /**
       * **给了路径就跟着切到它的项目**（2026-08-12）。
       *
       * 会话落在 `projects.open(workspace)` 那个项目里，而当前项目还是上一个——
       * 于是它**两拨列表里都找不到**（`tempSessions` 不含它，`sessions` 装的是别的
       * 项目的），主区当场停在空态：**人打完字按了发送，屏幕纹丝不动。**
       *
       * 这个洞我在 `设工作目录` 里补过一次，**这条路上漏了**——
       * 同一种病的第二个入口。e2e 截图当场抓到。
       */
      if (workspace) {
        await loadProjects(client)
        const 新家 = $projects.get().find((p) => p.workspace === workspace)?.projectId
        if (新家) {
          if (!opts.不切过去 && stillOnPage()) setActiveProjectId(新家)
          const latest = await client.get<SessionSummary[]>('listSessions', { projectId: 新家 })
          if (stillOnPage()) setSessions(latest)
        }
      } else {
        /**
         * **任务单也要等它回来**（2026-09-25，审查 M1）：坞按任务判这段在不在「会话」那一组（`在会话那一组`）。
         * 只在后台刷的话，第一段临时会话进对话的那几拍里任务单还没有它，坞的地方先算成 `p:<临时宿主>`——
         * 这时点「另开一段」会说「不属于任何项目」，从清单挂进坞的那段记在 `p:` 下、地方翻回 `t:` 就不见了。
         * 两问并行，多等的只是两者中较慢的那一个。
         */
        await Promise.all([loadTempSessions(client), loadTasks(client)])
      }
      if (t.sessionId) {
        // 取写权，否则第一句就会被租约挡下（与其余几条建会话的路同一条）
        await 取写权(t.sessionId)
        /**
         * 先出方案（2026-09-27）：第一句发出去**之前**打开——这一句要在方案期里被模型读到。
         * 打不开就当场抛：外面那层把字、图、文件都还回空态，不悄悄按普通方式发出去。
         */
        if (opts.先出方案) {
          await client.get("setSessionConfigOption", { sessionId: t.sessionId, configId: "dawn.plan", value: "1" })
        }
        /**
         * 空态排队的外部文件（2026-08-25）：会话刚建出来、sessionId 到手，**此刻落盘**。
         * 落进这段会话真实的工作区（没选目录时就是 scratch——`t.workspace` 是准的），
         * `@相对路径` 拼进第一句。失败当场抛，外面那层把字、图、文件都还回空态。
         */
        const 活的 = activeFiles(firstMessage, files ?? [])
        const 首句 = firstMessage && 活的.length
          ? await saveComposerFiles(firstMessage, 活的, t.workspace ?? t.scratchWorkspace ?? workspace, t.sessionId)
          : firstMessage
        /**
         * **建完立刻把第一句发出去**（2026-08-12）。
         *
         * 空态那张输入卡与起手卡片都走这条：人已经打好字了，
         * 让他建完再打一遍是**为了迁就界面而多走一步**。
         *
         * **不做本地乐观追加**：与手动发送同一条路径，自己说的话经事件回灌进来。
         */
        /**
         * **只有图、没有字也算一句话**（2026-08-13）。
         * 「看看这张」这种意图，人常常懒得打字——
         * 拦下来的表现是「粘了图、按了发送，什么都没发生」。
         */
        if (首句 || (images && images.length > 0)) {
          unsentTask = t.taskId
          await client.get("writeToSession", {
            sessionId: t.sessionId,
            data: 首句 ?? "",
            ...(goalInput(首句 ?? '') !== undefined ? { startGoal: true } :
              !opts.先出方案 && !images?.length && !contextFromSessionId && providers.agents.find(a => a.agentId === agentId)?.kind === 'native'
                ? { directUser: true } : {}),
            as: "user",
            ...(images && images.length > 0 ? { images: [...images] } : {}),
          })
          unsentTask = undefined
        }
        /**
         * **发成功了才进对话**（2026-08-13 调的顺序）。
         *
         * 此前是先进去再发——于是第一句失败时人已经站在那个空对话里了，
         * 屏幕上写着「还没有对话」，而他刚打的字和挑的图都没了。
         *
         * 写入本身很快（把 prompt 交给运行时就返回，不等模型），
         * 所以这一下推迟在人那儿感觉不到；换来的是**失败时他还在原地**。
         *
         * 「人还在原地才进对话」那条守卫保留：**他自己切走了就尊重他的选择**。
         */
        if (opts.不切过去 || !stillOnPage()) return t.sessionId
        /**
         * **回显**（A1 补，空态第一句）：第一句已经写进去了，切过去之后还要等订阅那一份快照回来才看得见它——
         * 那一下屏幕上是「还没有对话」（探针量到约 40ms）。先把这句作为**这一段的**回显放进主槽，
         * 切过去时 `resetTranscript(新id)` 留下它，快照（带着真的那条）整份替换时换掉它。
         * 只在主区此刻没有会话时放：主槽正显示着别的一段的话，放进去就混到那一段里了。
         * 写失败走不到这里（上面已经抛了），所以不用撤。
         */
        if ((首句 || (images && images.length > 0)) && $activeSessionId.get() === undefined) {
          主槽.回显(
            剥掉粘贴标记(首句 ?? ""),
            (images ?? []).flatMap((x) => (x.from === "bytes" ? [`data:${x.mimeType};base64,${x.data}`] : [])),
            t.sessionId,
          )
        }
        setActiveSessionId(t.sessionId)
        if ($view.get() === from) setView("conversation")
      }
      return t.sessionId
    } catch (e) {
      // A failure during remote setup (including plan mode), or the first write itself,
      // must not leave an empty task. Never undo a task once the message was accepted.
      if (unsentTask) {
        await client.get("deleteTask", { taskId:unsentTask }).catch(() => {})
        await Promise.all([loadTasks(client), loadTempSessions(client)]).catch(() => {})
      }
      /**
       * **这里不报，往上抛**（2026-08-13 修，一次自伤）。
       *
       * 上一版同时做了 `fail(e)`（走那条全局提示）**和** `throw e`
       * （让空态那张卡显示）——于是同一句话在屏幕上出现两次，
       * Playwright 的严格模式当场撞上。**而它撞的正是我们自己那条
       * 「两处长得一样的东西，等于没有判据」。**
       *
       * 谁报由**调用点**决定，因为只有它知道人正在看哪儿：
       *   - 空态那张输入卡 → 摆在输入框旁边（人正盯着它）
       *   - 侧栏那颗 `＋`   → 没有输入卡可摆，走全局提示
       */
      throw e
    }
  }
  /**
   * 当前这段对话属于哪个任务（T3-b）。
   *
   * **工作目录长在任务上，不在会话上**——会话总有一个目录（服务端给的
   * scratch），而那个目录是实现细节。摆出来只会让人看见一个自己从没选过的路径。
   */
  const 当前任务 = tasks.find((t) => t.sessionId === sessionId)

  /**
   * 设/改/取消这段对话的工作目录（T3-b）。
   *
   * **后端会把运行时真的搬过去**（连 pi 的历史一起），所以这里只需要
   * 把三份列表重取一遍：任务（决定侧栏归到哪一栏）、项目（新长出来的那条）、
   * 会话（它换了项目，两拨的归属都变了）。
   */
  const 设工作目录 = async (taskId: string, workspace: string | undefined) => {
    try {
      await client.get("setTaskWorkspace", { taskId, ...(workspace ? { workspace } : {}) })
      await loadTasks(client)
      await loadProjects(client)
      await loadTempSessions(client)
      /**
       * **跟着切到它的新家**（2026-08-12）。
       *
       * 这段会话刚从「临时会话」项目搬进了那个路径的项目——
       * 不切的话它**两拨列表里都找不到**（`tempSessions` 不再有它，
       * `sessions` 装的还是上一个项目的），主区当场退回空态：
       * **人刚点完「选一个文件夹」，对话就没了。** e2e 截图抓到的就是这一幕。
       */
      const 新家 = workspace
        ? $projects.get().find((p) => p.workspace === workspace)?.projectId
        : undefined
      if (新家) setActiveProjectId(新家)
      const pid = 新家 ?? $activeProjectId.get()
      if (pid) await loadSessions(client, pid)
    } catch (e) {
      fail(e)
    }
  }

  /**
   * 弹原生目录选择器再设。**取消就什么都不做**——改主意不是错误。
   *
   * **两种「选文件夹」是两件事**（2026-09-29，作者定的）：
   *   - 普通对话 → 选文件夹：**并进那个项目，上下文接着用**（`设工作目录`，后端连 pi 的历史一起搬）。
   *   - 已在项目 A → 选了 B：*「这种情况下属于是两个项目了，两个项目应该是独立的」*——
   *     **在 B 另起一段、切过去，不带上下文**；原来那段一个字不动地留在 A。
   *   - 选的还是 A：什么都不做。
   */
  const 选工作目录 = async (taskId: string) => {
    const ws = await client.pickDirectory(默认工作区?.path)
    if (ws) await 选用工作目录(taskId, ws)
  }
  const 选用工作目录 = async (taskId: string, ws: string | undefined) => {
    // Default is a fresh temporary task, never a rehome of an existing project's history.
    if (ws === undefined) { 回到初始画面(); return }
    const 现在 = tasks.find((x) => x.taskId === taskId)?.workspace
    if (现在 === ws) return
    if (现在) {
      const 新 = await 新建任务({ workspace: ws }).catch(fail)
      // 看得见的东西自己动了就得出声：主区换成了一段空的新对话，人要知道原来那段去哪了
      if (新) note(tf("换到另一个项目 = 另起一段对话；原来那段留在「{0}」", 现在.split(/[\\/]/).pop() ?? 现在))
      return
    }
    await 设工作目录(taskId, ws)
  }

  /**
   * App 的默认工作目录（2026-08-12）。**没配过时用系统默认**
   * （mac `~/DAWN`、Windows 桌面），`isDefault` 说的就是这件事。
   */
  const [默认工作区, 设默认工作区状态] = useState<{ path: string; isDefault: boolean } | undefined>(
    undefined,
  )
  const [默认工作区错误, 设默认工作区错误] = useState<string>()
  const 读取默认工作区 = useCallback(async () => {
    try {
      const value = await client.get<{ path: string; isDefault: boolean }>("getDefaultWorkspace", {})
      设默认工作区状态(value); 设默认工作区错误(undefined)
    } catch (error) {
      设默认工作区状态(undefined)
      设默认工作区错误(error instanceof Error ? error.message : String(error))
    }
  }, [client])
  useEffect(() => { if (ready) void 读取默认工作区() }, [ready, 读取默认工作区])
  const 工作目录菜单: WorkspaceMenuData = {
    defaultPath: 默认工作区?.path, recentPaths: recentWorkspacePaths(tasks), error: 默认工作区错误,
    onOpen: () => { void 读取默认工作区() },
  }
  const 设默认工作区 = async (path: string) => {
    try {
      设默认工作区状态(
        await client.get<{ path: string; isDefault: boolean }>("setDefaultWorkspace", { path }),
      )
      设默认工作区错误(undefined)
    } catch (e) {
      fail(e)
    }
  }

  /**
   * **下载目录**（作者 2026-08-18 定的②）。
   *
   * 后端从批 4a 起就有这两个操作，**而界面上一直没有入口**——
   * 于是从服务器拉下来的文件落到哪儿只能靠猜。
   *
   * 默认值来自主进程的 `app.getPath("downloads")`：mac 上是 `~/Downloads`，
   * Windows 上是它自己的下载文件夹。**不按平台写死路径**——
   * `app.getPath` 还跟得上用户改过的系统设置。
   */
  const [下载目录, 设下载目录状态] = useState<{ path: string; isDefault: boolean } | undefined>(
    undefined,
  )
  useEffect(() => {
    if (!ready) return
    client
      .get<{ path: string; isDefault: boolean }>("getDownloadDir", {})
      .then(设下载目录状态)
      .catch(() => {
        /** **读不到就不画那一格**，不摆一个猜出来的路径——那会指错地方 */
      })
  }, [client, ready])
  const 设下载目录 = async (path: string) => {
    try {
      设下载目录状态(
        await client.get<{ path: string; isDefault: boolean }>("setDownloadDir", { path }),
      )
    } catch (e) {
      fail(e)
    }
  }

  const [connDraft, setConnDraft] = useState<
    (ConnectionDraft & { hasSecret?: boolean }) | undefined
  >(undefined)
  const [connBusy, setConnBusy] = useState<string | undefined>(undefined)
  const [connProblem, setConnProblem] = useState<string | undefined>(undefined)
  const [connSaving, setConnSaving] = useState(false)
  const [connIntent, setConnIntent] = useState<"add" | "edit">("add")
  const [connProblemId, setConnProblemId] = useState<string | undefined>()

  const savingConnection = useRef(false)
  const creatingRemoteTasks = useRef(new Set<string>())
  const terminalServerIntent = useRef<number | undefined>(undefined)
  const addServer = () => {
    terminalServerIntent.current = undefined
    setConnIntent("add")
    setConnProblem(undefined)
    setConnProblemId(undefined)
    setConnDraft({ label: "", host: "", username: "", hasSecret: false })
  }
  const saveConnection = async (d: ConnectionDraft) => {
    if (savingConnection.current) return
    savingConnection.current = true
    setConnSaving(true)
    setConnProblem(undefined)
    try {
      const saved = await client.get<import("../protocol/index.js").RemoteConnection>("saveConnection", {
        ...((d.id ?? connDraft?.id) ? { id: d.id ?? connDraft?.id } : {}),
        label: d.label,
        ...(d.group ? { group: d.group } : {}),
        host: d.host.trim(),
        ...(d.port ? { port: d.port } : {}),
        username: d.username.trim(),
        ...(d.privateKeyPath ? { privateKeyPath: d.privateKeyPath } : {}),
        /**
         * **没动过那个框就不传**（不是传空串）。
         *
         * 传空串是「清除」；不传是「别动」。分不清这两者的话，
         * 改一次分组就会把口令弄丢——而那个框永远是空的，因为它从不回显。
         */
        ...(d.secret === undefined ? {} : { secret: d.secret }),
      })
      setConnDraft({ ...d, id: saved.id, hasSecret: saved.hasSecret })
      setConnProblemId(saved.id)
      await loadConnections(client)
      if (connIntent === "add") {
        setConnBusy(saved.id)
        try {
          await client.get("connectRemote", { id: saved.id })
        } finally {
          setConnBusy(undefined)
        }
        await loadConnections(client)
        if (terminalServerIntent.current === terminalIntent.current && $dockOpen.get()) {
          terminalServerIntent.current = undefined
          开一个终端({connectionId: saved.id})
        }
        if (homeProjectDialog) setHomeProjectDialog(current => current === homeProjectDialog ? { ...current, addedServer: saved.id } : current)
      }
      setConnDraft(undefined)
    } catch (e) {
      // **失败就留在对话框里**：关掉它等于把人填的东西一起丢了
      setConnProblem(e instanceof Error ? e.message : String(e))
      await loadConnections(client).catch(refreshError => console.error("[connections] 刷新连接状态失败", refreshError))
    } finally {
      savingConnection.current = false
      setConnSaving(false)
    }
  }

  /**
   * 模型 pill 里点了一个 ACP 适配器（2026-08-21，作者在服务器上建会话时报的）。
   *
   * 作者：*「我在点击服务器连接的时候，肯定是要点击新对话的，那么这个页面
   * 现在就应该保持不变，然后在选择模型的时候，就应该显示出有 claude-code-acp 才对。」*
   *
   * API 与 ACP 跨运行时切换要另起一段；ACP 模型仍由适配器自己切换。远端会话起在同一台
   * 服务器上，本地的就起在同一个工作目录。
   *
   * **空会话直接顶替**：点服务器建出来的那段「新对话」还一个字没说，
   * 这时人想的是「改用 claude」而不是「再来一段」——留着那段空的，
   * 侧栏里就多一条永远空着的「新对话」。有历史的会话不动，另开一段。
   */
  const 换运行时另起一段 = async (agentId: string, choice?: ModelChoice, source = session, acpChoice?: { configId: string; value: string }, sourceSlot = 主槽) => {
    if (!source) return
    const pageRevision = appPageRevision()
    const 原侧边地方 = sourceSlot === 侧槽 ? $侧边地方.get() : undefined
    const 当前源 = () => sourceSlot === 侧槽 ? $侧边会话id.get() : $activeSessionId.get()
    const 旧任务 = tasks.find((t) => t.sessionId === source.sessionId)
    /**
     * **「空」看 `session.title`，不看 `items`**（2026-08-21 审查抓到的）：
     * 切会话那一瞬 `$items` 被清空、快照回来之前它一直是空的——
     * 那时按 `items.length === 0` 判，一段有历史的会话会被当成空的**删掉**。
     * `title` 的定义就是「还没说过话」（协议 2.12），而且它跟着会话摘要走、不会被清。
     * 两个都空才算空：宁可多留一条空会话，不冒删掉历史的险。
     */
    const 是空的 = source.sessionId === 当前源() && !source.title && sourceSlot.$items.get().length === 0
    const t = await client.get<import("../protocol/index.js").TaskSummary>("createTask", {
      agentId,
      ...(source.remote
        ? { connectionId: source.remote.connectionId, ...remoteProjectOption(source.remote) }
        : 旧任务?.workspace
          ? { workspace: 旧任务.workspace }
          : {}),
    })
    if (!t.sessionId) throw new Error("任务建好了却没有会话——这一步不该悄悄过去")
    if (choice || acpChoice) {
      try {
        if (acpChoice) {
          await client.get("setSessionConfigOption", { sessionId: t.sessionId, ...acpChoice })
        } else if (choice) {
          await client.get("setSessionModel", {
            sessionId: t.sessionId,
            ...(choice.provider ? { provider: choice.provider } : {}),
            model: choice.model,
          })
          setSessionModel(t.sessionId, choice.model, choice.provider)
        }
      } catch (error) {
        await client.get("deleteTask", { taskId: t.taskId }).catch(() => {})
        throw error
      }
    }
    if (是空的 && 旧任务 && 当前源() === source.sessionId && sourceSlot.$items.get().length === 0
      && ![...$tempSessions.get(), ...$sessions.get()].find((s) => s.sessionId === source.sessionId)?.title) {
      // **新的起来了再删旧的**；删不掉只是多一条空会话，不该拦住切换
      await client.get("deleteTask", { taskId: 旧任务.taskId }).catch(() => {})
    }
    await Promise.all([loadTasks(client), loadTempSessions(client), loadConnections(client)])
    if (projectId) await loadSessions(client, projectId)
    if (sourceSlot === 侧槽) {
      if (原侧边地方 && 当前源() === source.sessionId) 挂进坞(原侧边地方, t.sessionId)
    } else if (appPageRevision() === pageRevision && 当前源() === source.sessionId) {
      setActiveSessionId(t.sessionId)
      setView("conversation")
    }
    await 取写权(t.sessionId)
  }

  /**
   * 在一台服务器上开一段对话（②-B · R4′）。
   *
   * **没连上就先连**（服务端负责），起点是那台机器的家目录。
   * 人点的是「在这台机器上干活」，不该让他先按一次连接再按一次新建。
   */
  const startRemoteSession = async (
    c: { id: string; label: string },
    /** 建好了不切过去（坞里「另开一段」用，2026-09-24）：主区不动，id 回给调用点 */
    opts: { 不切过去?: boolean; agentId?: string; remoteProjectPath?: string; contextFromSessionId?: string; contextThroughEntryId?: string } = {},
  ): Promise<string | undefined> => {
    const pageRevision = appPageRevision()
    if (creatingRemoteTasks.current.has(c.id)) return undefined
    setConnProblemId(c.id)
    // **只从手能到服务器的里面挑**（T3）；codex-acp / cli / kernel 会在本机跑，不算
    const agentId = opts.agentId ?? 远端能用的agentIds[0]
    if (!agentId) {
      setConnProblem(
        t("没有能在服务器上干活的 agent——API 模型可以，标了「能上服务器」的 ACP 适配器（如 Claude Code）也可以"),
      )
      note(t("当前模型不支持远端会话，请在设置中添加支持服务器的模型"))
      return
    }
    creatingRemoteTasks.current.add(c.id)
    setConnBusy(c.id)
    setConnProblem(undefined)
    try {
      /**
       * **走 `createTask`，不走 `createRemoteSession`**（2026-08-14 作者报的）。
       *
       * 作者：*「新建的对话要收录到下面的服务器的收纳里面。」*
       * 而侧栏在任务模型之后**以任务为骨架**——`createRemoteSession` 只起会话、
       * 不建任务，于是那段对话在收纳里根本不存在。
       *
       * 走任务这条路还顺带把另一件事补上了：那些远端对话**终于能像别的任务一样
       * 改名、置顶、批量删**——它们此前不能，正因为它们不是任务。
       */
      const t = await client.get<import("../protocol/index.js").TaskSummary>("createTask", {
        agentId,
        connectionId: c.id,
        ...(opts.remoteProjectPath ? { remoteProjectPath: opts.remoteProjectPath } : {}),
        ...(opts.contextFromSessionId ? { contextFromSessionId: opts.contextFromSessionId } : {}),
        ...(opts.contextThroughEntryId ? { contextThroughEntryId: opts.contextThroughEntryId } : {}),
      })
      await Promise.all([loadConnections(client), loadTasks(client), loadTempSessions(client)])
      if (!t.sessionId) throw new Error("任务建好了却没有会话——这一步不该悄悄过去")
      if (!opts.不切过去 && appPageRevision() === pageRevision) {
        setActiveSessionId(t.sessionId)
        setView("conversation")
      }
      // 写权由上面那个 effect 统一持有（选中即取、到点即续）——**这里不再抄一遍**
      await 取写权(t.sessionId)
      return t.sessionId
    } catch (e) {
      // A reconnect can succeed even when the requested directory has disappeared.
      // The connection event carries status only, so refresh the home path for relocation.
      if (opts.remoteProjectPath) {
        await loadConnections(client)
        const issues = await folderState.check().catch(() => [])
        if (issues.some(i => i.connectionId === c.id && i.path === opts.remoteProjectPath && i.reason === "missing")) {
          note(t("项目文件夹不可用，当前只能查看历史。请重新定位或重新检测。"))
          return undefined
        }
      }
      // 侧栏只表达连接状态；新建失败仍需给用户反馈，避免点击后无响应。
      setConnProblem(e instanceof Error ? e.message : String(e))
      note(opts.不切过去 || opts.contextThroughEntryId ? (e instanceof Error ? e.message : String(e)) : t("未能创建远端会话，请检查服务器设置后重试"))
      return undefined
    } finally {
      creatingRemoteTasks.current.delete(c.id)
      setConnBusy(undefined)
    }
  }

  const 恢复会话 = async (id: string) => {
    if ($sessionRecovery.get()[id]?.pending) return
    await (id === $botSession.get()?.sessionId ? resyncBot(client, id) : id === $activeSessionId.get() ? resyncSession(client, id) : resyncSide(client, id))
    const pid = $activeProjectId.get()
    await Promise.all([loadTempSessions(client), ...(pid ? [loadSessions(client, pid)] : [])])
    if (!$sessionRecovery.get()[id]?.error && !(id === $botSession.get()?.sessionId && ($botTask.get() || $botMemberView.get()))) await 取写权(id)
  }

  const connectRemote = async (id: string) => {
    setConnBusy(id)
    setConnProblemId(id)
    setConnProblem(undefined)
    try {
      await client.get("connectRemote", { id })
      await loadConnections(client)
      return true
    } catch (e) {
      /**
       * **连不上要说清是为什么。**
       *
       * 口令错、主机不通、私钥读不到——在界面上都长成「连不上」，
       * 但要人去改的东西完全不同。所以把底层那句话原样带上来。
       */
      setConnProblem(e instanceof Error ? e.message : String(e))
      await loadConnections(client)
      return false
    } finally {
      setConnBusy(undefined)
    }
  }

  /**
   * 上一次换模型／换服务为什么没成（2026-08-11）。
   * **摆在 composer 上**，不是只丢进状态栏那一行小字——
   * 作者报的「点了没反应」，实情多半是「点了，失败了，但那句话在屏幕另一头」。
   */
  /**
   * **按会话记**（侧边对话，2026-09-24）：主区与坞里各有一个输入框，A 那句 ⚠ 不许挂到 B 上。
   */
  const [换模型问题, 设换模型问题] = useState<Readonly<Record<string, string>>>({})
  const setSwitchProblem = useCallback((id: string, v: string | undefined) => {
    设换模型问题((前) => {
      if (v === undefined && !(id in 前)) return 前
      const n = { ...前 }
      if (v === undefined) delete n[id]
      else n[id] = v
      return n
    })
  }, [])
  // 换会话就清掉上一段的换模型报错(审查 debug I5):它语义上属于某个会话,
  // 但摆在 composer 上是全局的——不清的话,A 换模型失败的那句 ⚠ 会挂到 B 的输入框上。
  // 坞里那段的留着：它的输入框一直摆在那儿，主区换会话与它无关
  useEffect(() => {
    设换模型问题((前) => {
      const 侧 = $侧边会话id.get()
      if (Object.keys(前).length === 0) return 前
      return 侧 && 前[侧] !== undefined ? { [侧]: 前[侧] } : {}
    })
  }, [sessionId])

  /**
   * pi 认识的全部 provider（2026-08-10）。**「我能配谁」，不是「我配过谁」**。
   * 只在打开设置时取一次——它不会变，而进设置之前没人看得见它。
   *
   * **「打开设置」认 `设置在场`，不认 `view === "settings"`**（2026-09-28 作者撞的）：09-16 起设置默认开右边窄栏，
   * `开设置栏` 还会把 view 切走——窄栏里这份清单从没被取过，一直是初始的空数组，
   * 于是「从 pi 认识的里面挑（0）」外加一句「内置 provider 均已配置」：空的长得和「全配过了」一模一样。
   */
  const [knownProviders, setKnownProviders] = useState<{
    providers: string[]
    models?: Record<string, string[]>
    endpointDefaults?: NonNullable<ResponseOf<"listKnownProviders">["endpointDefaults"]>
    needsBaseUrl?: string[]
    anthropicProtocol?: string[]
    connections?: Record<string, { baseUrl?: string; api?: string; models?: string[] }>
    problem?: string
  }>({ providers: [] })
  useEffect(() => {
    // 设置屏与手动/自动打开的引导都需要服务商目录，包括已经配置过的用户。
    if (!设置在场 && !(向导中 && !跳过向导)) return
    client
      .get<typeof knownProviders>("listKnownProviders", {})
      .then(setKnownProviders)
      .catch(fail)
  }, [设置在场, client, 向导中, 跳过向导])

  /**
   * 删会话。**账本不动**——那句话要在按下之前就在屏幕上，
   * 否则「删除」会被读成「历史也没了」。
   */
  /**
   * **取当前这段对话的写权**（规格 7.1 的租约）。
   *
   * ## 作者报的那个「不能输入了」就是这里
   *
   * *「我一旦点击了新对话，原来的对话就不能再输入任何信息了：
   * 写入被拒——user 未持有会话的租约（当前持有者：无）。」*
   *
   * 租约有 **5 分钟 TTL**（`LeaseManager`），而界面此前**只在建会话那一刻取一次**：
   *   - 切回一段旧对话 → 那时它的租约早过期了，没人再去取
   *   - 在同一段对话里待过五分钟再开口 → 同样写不进去
   *
   * 所以写权不该是「建的时候顺手取一下」，而是**「当前这段对话，界面一直持有它」**：
   * 选中就取，选中期间按 TTL 的一半续。
   *
   * **它只有这一份实现。** 此前这句话在三个建会话的地方各抄了一遍，
   * 我加远端那条路时漏了第四遍——症状是能打字、能按发送，然后什么都不发生。
   */
  const 写进去 = useCallback(
    async (
      id: string,
      data: string,
      images?: readonly import("./views.js").图片来源[],
      /** 上一轮还在跑时怎么进去（协议 8.0）：`followUp` 排队、`redirect` 调整方向 */
      behavior?: "followUp" | "redirect",
      startGoal = false,
      directUser = false,
      roleModels?: import("../protocol/planner.js").RoleModels,
    ) => {
      /** 空数组与不给是同一个意思——**别把一个空 `images` 送下去** */
      const 带图 = images && images.length > 0 ? { images: [...images] } : {}
      /** **不忙时不给**：缺席与「排队」在协议上不是一回事 */
      const 带送法 = behavior ? { behavior } : {}
      const 发 = () =>
        client.get<{ withdrawn?: 撤回的话[] }>("writeToSession", { sessionId: id, data, as: "user", ...带图, ...带送法, ...(startGoal ? {startGoal:true} : directUser ? {directUser:true} : {}), ...(roleModels ? {roleModels} : {}) })
      let r: { withdrawn?: 撤回的话[] }
      try {
        r = await 发()
      } catch (e) {
        /**
         * **被租约挡下时，重取一次再发。**
         *
         * 上面那个 effect 在会话选中期间按 TTL 的一半续租，但它是个定时器——
         * **机器睡一觉、系统把定时器冻住，回来时租约就已经过期了**。
         * 那一刻人按下发送，看到的会是一行「写入被拒」，而他什么也没做错。
         *
         * 重取是安全的：租约的抢占是不对称的（规格 7.1），**user 本来就可以抢**，
         * 而按下发送正是「我现在要写」这个意思本身。
         * 只重试一次——两次还不行就是别的原因，那时要如实报出来。
         */
        const 像租约 = e instanceof Error && /租约/.test(e.message)
        if (!像租约) throw e
        await client.get("acquireLease", { sessionId: id, holder: "user" })
        r = await 发()
      }
      // 调整方向时没能重新排上的几句（协议 8.0）：放回**这段**的输入框——后端已在转录里说过一句
      if (r.withdrawn?.length) 退回输入框(id, r.withdrawn)
    },
    [client],
  )

  const 取写权 = useCallback(
    (id: string) =>
      client
        .get("acquireLease", { sessionId: id, holder: "user" })
        .catch((e: unknown) => {
          // **拿不到要出声**：静默的话，人要等到按下发送才发现自己写不进去
          note(e instanceof Error ? e.message : String(e))
        }),
    [client],
  )

  /**
   * 选中哪一段，就持有哪一段的写权，**并且续着**。
   *
   * 续期间隔取 TTL 的一半（TTL 300 秒）：一半是通用做法——
   * 慢到不至于让服务端被请求淹没，快到足以在过期之前一定续上一次。
   */
  useEffect(() => {
    if (!ready || !sessionId) return
    void 取写权(sessionId)
    const t = setInterval(() => void 取写权(sessionId), 150_000)
    return () => clearInterval(t)
  }, [ready, sessionId, 取写权])

  /**
   * 坞里那段（侧边对话，2026-09-24）挂的是谁：**按「地方」记**（项目 / 远端连接 / 本机临时会话那一组，见 `side-chat.ts`）。
   *
   * 地方从当前会话来；没选会话时退到当前项目。**选了会话、而它的摘要还没取回来时不下结论**——
   * 那一拍算出来的地方是错的，按错的地方挂一次就是把侧槽清空再重订一遍。
   */
  // 侧栏「会话」那一组的会话落在一个共用的地方 `t:`（2026-09-25 作者定的）：带上任务单——「会话」那一组就是按任务分出来的，
  // 两边问同一个判据（`在会话那一组`），不看宿主项目的 `temporary`（占着临时根的普通项目也可能是宿主，审查 I1）
  /**
   * **主区还没有会话（新建任务那一屏）→ 坞按「会话」那一组挂**（2026-09-29 作者报的）：
   * 此前退到「当前项目」，而当前项目是人上一次待过的那个——没选文件夹，坞里「另开一段」却建在那个文件夹里。
   * 新建任务那一屏不选文件夹就是普通对话，坞里跟着同一条。
   */
  const 侧边地方 = session ? 侧边地方键(session, tasks) : sessionId ? undefined : 临时地方
  const 侧边地方未定 = !!sessionId && !session
  /**
   * **主区没有地方（什么都没选、也没选项目）时也要载一次**——载的是「没有地方」，坞格变空并说明为什么
   * （Task 5 审查抓的：上一版只在有地方时才载，于是上一个项目的侧边还挂着、配给了一段临时会话；
   * spec §2.4 说的是**按地方**记，没有地方就没有那一段）。
   */
  useEffect(() => {
    if (!侧边地方未定) 载入侧边(侧边地方)
  }, [侧边地方, 侧边地方未定])

  const 侧边id = useStore($侧边会话id)
  /** 坞此刻按哪个地方挂（`载入侧边` 记下的）；坞格的「同处」清单与「另开一段」都认它 */
  const 坞的地方 = useStore($侧边地方)
  const 侧边能读主 = useStore($侧边能读主)

  /**
   * 坞里那段的 `@` 根（Task 6 审查 M3）。上面那对 `引用文件` / `打开引用` 绑的是**主区那段**的
   * `文件所在`——本机项目两段共用一个工作区，没差；远端两段可以各在各的目录，坞里 `@` 就按主区的目录找了。
   *
   * 连接不另起一套：坞按「地方」挂，远端的地方就是那条连接，两段必在同一台机器上，`loadDir` / `searchFiles` /
   * `openFile` 走主区那条连接是对的，只换根。**连接对不上**（切地方那一拍，坞还没跟上）：不给源——
   * 菜单会说「没有可引用的文件」，好过拿另一台机器上的目录冒充。
   */
  const 侧边会话 = 侧边id ? [...sessions, ...tempSessions].find((x) => x.sessionId === 侧边id) : undefined
  const 坞里那段所在 = 侧边会话?.remote
  const splitChat = rightDockOpen && rightDockTenant === "chat" && !!侧边会话
  // A previously docked conversation may have been filed under another project.
  useEffect(() => {
    if (坞里那段所在 && 坞的地方 && $侧边地方.get() === 坞的地方 && $侧边会话id.get() === 侧边id &&
        侧边地方键({ remote: 坞里那段所在 }) !== 坞的地方) 从坞拿下()
  }, [坞里那段所在, 坞的地方, 侧边id])
  const 坞的根 = 坞里那段所在?.cwd
  const 坞连接对得上 = !坞里那段所在 || 坞里那段所在.connectionId === 文件所在?.connectionId
  const 坞引用文件 = useMemo(
    () => (!坞连接对得上 ? undefined : 引用文件 && 坞的根 !== undefined ? { ...引用文件, 根: 坞的根 } : 引用文件),
    [坞连接对得上, 引用文件, 坞的根],
  )
  const 坞打开引用 = useCallback(
    (path: string) => openFile(坞的根 !== undefined ? `${坞的根.replace(/\/+$/, "")}/${path}` : path),
    [openFile, 坞的根],
  )

  /**
   * 通知里的字跟界面语言走（桌面通知，2026-09-27）：起来报一次、切语言再报一次。后端存着——
   * 下次启动、界面还没起来时来的通知也知道用哪种。
   */
  useEffect(() => {
    if (!ready) return
    client.get("desktopSetNotify", { lang }).catch(fail)
  }, [ready, client, lang])

  /**
   * 告诉后端谁是谁的侧边（协议 7.37 `setSideSession`）。
   * **主区换会话也要重发**——「主对话」指的是此刻主区里那段（spec §2.5）。
   *
   * 两种回话要照办：
   * - 坞里那段就是主区那段（人在侧栏 / 页签里点了它）：**同一段只在一处，主区赢**——从坞里拿下，下一拍再报。
   * - `sideGone`：界面记住的那段在 DAWN 关着时被删了，后端已经丢掉——界面也拿下，并且**说一句**（规格 7.5）；
   *   静静清掉的话，人只会看到坞里那段凭空没了。
   */
  useEffect(() => {
    if (!ready) return
    /**
     * 读 atom，不读这一拍渲染时的 `侧边id`：地方刚定下来的那一拍，上面那个 effect 先跑、已经同步换好了坞里那段，
     * 闭包里那个还是上一处的——拿它去报，就是把上一处的坞配给这一处的主区（Task 6 审查 M5）。
     */
    const 侧 = $侧边会话id.get()
    if (侧 && 侧 === sessionId) {
      // 地方用挂上去那一刻记下的（`$侧边地方`）：现算的那个在临时会话 / 摘要没到手时是空的，拿不下来又不出声
      从坞拿下()
      return
    }
    /**
     * **地方未定时不报**（Task 6 审查 M5）：主区刚换到另一个项目的一段、摘要还没到手，坞里还是上一个项目的那段——
     * 此刻报出去，后端就让 A 项目的坞去读 B 项目的主对话。等地方定了（依赖里有它）再报坞里那段。
     */
    /**
     * **但要先拆开旧的那一对**（Task 6 复审 F2）：不报的话后端一直拿着上一个主区当坞的「主对话」——
     * 主区那段的摘要若一直不来（`activeSessionId` 指着一段刚删的、远端会话单取失败），坞里那段就一直读着一段过时的主对话。
     * 以前界面照发 `mainSessionId`、后端把查无此会话的主区丢成「没有」，这一拍是断开的；M5 那次改成不报，就把它丢了。
     *
     * 报的是 `sideSessionId: null`——**只拆不配**，所以不会把 M5 那个错请回来：没有侧边就没有「A 项目的坞读 B 项目的主区」。
     * 后端照常把原来那段的工具停掉；地方定下来依赖一变、这个 effect 再跑一次，按新地方的坞重新配上。
     * 回话落在下面的 `.then` 守卫上：`side` 是 undefined 而坞里还挂着那段，两边对不上就不写 `$侧边能读主`，坞格的字不会闪。
     */
    const side = !侧边地方未定 && 侧 && 侧 !== sessionId ? 侧 : undefined
    client
      .get<{ canReadMain?: boolean; sideGone?: boolean }>("setSideSession", {
        sideSessionId: side ?? null,
        mainSessionId: sessionId ?? null,
      })
      .then((r) => {
        // 回来时坞里已经换了一段、或主区已经换了一段：这句答的是上一对，不许写到这一对头上
        if (side !== $侧边会话id.get() || (sessionId ?? undefined) !== $activeSessionId.get()) return
        if (r.sideGone && side) {
          从坞拿下()
          note(t("坞里那段对话已经不在了，已从坞里拿下"))
          return
        }
        $侧边能读主.set(side ? r.canReadMain ?? false : undefined)
      })
      .catch(fail)
  }, [ready, client, sessionId, 侧边id, 侧边地方未定])

  /**
   * 坞里那段：订阅（取快照灌进侧槽）、持写权并续着。与主区那一对 effect 同一套做法，只是槽不同。
   *
   * **依赖里不放主区的 `sessionId`**：主区换会话不该让坞里那段退订重订——那会在空隙里漏掉它的更新。
   * 它恰好成了主区那段的那一拍，交给主区（上面那个 effect 会把它从坞里拿下）。
   */
  useEffect(() => {
    if (!ready || !侧边id) return
    if (侧边id === $activeSessionId.get()) return
    const id = 侧边id
    // 它就摆在眼前：挂上来就不算未读
    标未读(id, false)
    /**
     * 与主区切会话同一个理由：订阅会把一段已退出的对话**续起来**，列表要重取，否则它仍写着「已退出」、输入框仍禁用
     */
    void resyncSide(client, id).then(() => {
      const pid = $activeProjectId.get()
      if (pid) void loadSessions(client, pid)
      void loadTempSessions(client)
    })
    void 取写权(id)
    const t = setInterval(() => void 取写权(id), 150_000)
    return () => {
      clearInterval(t)
      // 在跑的交给「答完了」那段去还（与主区切走同一条规矩）；它成了主区那段就归主区管，更不能退订
      if ($跑着的会话.get().has(id) || id === $activeSessionId.get()) return
      client.forgetRevision(id)
      client.get("unsubscribeSession", { sessionId: id }).catch(fail)
    }
  }, [ready, client, 侧边id, 取写权])

  /**
   * 坞里「子 agent」那一格正在看的那个（2026-09-27）：取快照灌进子槽、订着它；换看别的 / 放下时退订。
   * 首次打开与跳号重取同一个函数（`resyncSubagent`）。**槽不在这里清**：`看子agent` 换 id 之前已同步清过
   * （在这里清是绘制之后——有一帧是「新 id + 旧过程」，2026-09-27 审查）。
   */
  useEffect(() => {
    if ($botOwner.get() !== sessionId || $botOwnerScope.get() !== botOwnerScope) { clearBotSession(); $botOwner.set(sessionId); $botOwnerScope.set(botOwnerScope) }
    if (ready) void loadBots(client).catch(fail)
  }, [ready, client, sessionId, botOwnerScope])
  useEffect(() => {
    const id = botSession?.sessionId
    if (!ready || !id || !rightDockOpen || rightDockTenant !== "bot") return
    void resyncBot(client, id).catch(fail)
    if (!$botTask.get() && !$botMemberView.get()) void 取写权(id)
    const timer = setInterval(() => { if (!$botTask.get() && !$botMemberView.get()) void 取写权(id) }, 150_000)
    return () => {
      clearInterval(timer)
      if (id === $activeSessionId.get() || id === $侧边会话id.get() || $跑着的会话.get().has(id)) return
      client.forgetRevision(id)
      client.get("unsubscribeSession", { sessionId: id }).catch(fail)
    }
  }, [ready, client, botSession?.sessionId, 取写权, rightDockOpen, rightDockTenant])

  const 子id = useStore($子转录id)
  const 团队格会话 = useStore($团队格会话)
  const collaborationReturn=useStore($collaborationReturn)
  const arrangeIdentity=useRef({main:sessionId,side:侧边id,client,version:0})
  useStore(主槽.$stoppedInputId)
  useStore(侧槽.$stoppedInputId)
  if(arrangeIdentity.current.main!==sessionId||arrangeIdentity.current.side!==侧边id||arrangeIdentity.current.client!==client){arrangeIdentity.current={main:sessionId,side:侧边id,client,version:arrangeIdentity.current.version+1}}
  const requestArrangement=useMemo(()=>createAutoArrangementRequester({
    read:async owner=>{
      const plan=await client.get<{planning:boolean}>('getSessionPlan',{sessionId:owner})
      const overview=await client.get<import('../protocol/run-overview.js').RunOverview>('getRunOverview',{sessionId:owner})
      if(overview.ownerSessionId!==owner)throw new Error(t("会话已切换或规划已取消，未发送到其他会话。"))
      if(overview.source==='live'&&overview.runs.some(r=>r.phase==='running'||r.phase==='queued'||r.phase==='stopping'))throw new Error(t("会话当前有任务运行，请等待完成或停止后再安排。"))
      return plan
    },
    acquire:owner=>取写权(owner),
    enable:owner=>client.get('setSessionConfigOption',{sessionId:owner,configId:'dawn.plan',value:'1'}),
    send:(owner,text,roleModels)=>写进去(owner,text,undefined,undefined,false,false,roleModels),
    running:owner=>$跑着的会话.get().has(owner),
  }),[client,取写权,写进去])
  useEffect(()=>{pruneCollaborationReturn(sessionId,侧边id)},[sessionId,侧边id])
  const returnToCollaboration=(kind:'subagent'|'bot',target:string,owner:string)=>{
    const visible=owner===$activeSessionId.get()||owner===$侧边会话id.get()
    const origin=takeCollaborationReturn(kind,target,visible?owner:'')
    if(!origin)return false
    restoreCollaborationView(owner,{selection:origin.selection,tab:origin.tab,expanded:origin.expanded,reopenInspection:origin.expanded})
    看团队(owner);setRightDockTenant("team");setRightDockOpen(true)
    return true
  }
  useEffect(() => {
    if (!ready || !子id) return
    void resyncSubagent(client, 子id)
    return () => {
      client.forgetRevision(子id)
      client.get("unsubscribeSession", { sessionId: 子id }).catch(fail)
    }
  }, [ready, client, 子id])

  /**
   * 正在看的子 agent 此刻没人看了就放下（→ 上面那段退订）：坞收起、切到别的格；或它既不属于主区那段、也不属于坞里那段
   * （主区换了会话、坞里换了一段——后者原先漏了，坞里那段走了它派的那个还一直订着，2026-09-27 审查）。
   */
  useEffect(() => {
    放下不该看的子转录(sessionId)
  }, [sessionId, 侧边id, rightDockOpen, rightDockTenant])

  /** 「团队」格记下的那一段同理（2026-09-29）：格子不在眼前、或那一段已不在主区也不在坞里，回到缺省（读主区那段） */
  useEffect(() => {
    放下不该看的团队格()
  }, [sessionId, 侧边id, rightDockOpen, rightDockTenant])

  /**
   * 开坞并切到「对话」那一格（侧边对话，2026-09-24）。**永远是「开」**——与 `点开文件面板` 同一个理由：
   * 从命令面板 / 右键点过来，人的意图是「给我看坞里那段」，不会是「把面板关掉」。
   */
  const 打开坞里的对话 = useCallback(() => {
    // 设置栏开着时这一列归设置——不先让它让开，坞就只在状态里开着（2026-09-16）
    坞上位()
    setRightDockTenant("chat")
    setRightDockOpen(true)
  }, [])

  /**
   * 点了子 agent 的 chip（2026-09-27，spec §2.1）。**永远是「开」**——与 `打开坞里的对话` 同一个理由。
   * 团队成员那一轮（`team:`）切到「团队」格（D4）：团队的任务、邮箱、产出都在那儿，成员轮的逐步过程本轮不做。
   */
  const 打开子agent = useCallback((transcriptId: string) => {
    clearCollaborationReturn()
    坞上位()
    const 拆 = 拆子转录id(transcriptId)
    if (拆?.toolCallId.startsWith("team:")) {
      // 它属于哪一段就看哪一段的团队（2026-09-29）：坞里那段的 chip 以前打开的是主区那段的团队
      看团队(拆.会话)
      setRightDockTenant("team")
    } else {
      看子agent(transcriptId)
      setRightDockTenant("subagent")
    }
    setRightDockOpen(true)
  }, [])

  /**
   * 坞此刻为什么没处另开（`undefined` = 有地方）。**直说，不画一个点不出东西的空格子**（规格 7.5）。
   * 地方未定（摘要还没到手）那一拍不下结论。
   *
   * 临时会话有了地方（2026-09-25）之后，「选了会话却没有地方」几乎走不到了（摘要的 projectId 必填）；
   * 那一句留着当兜底。**什么都没选、也没选项目**仍说「还没选项目」：那是新建任务那一屏，
   * 人在那儿要先挑去处（项目或不挑），坞不替他猜——不挑就建临时会话的那条路在那张卡上，不在坞里。
   */
  const 坞没处说 = 侧边地方未定
    ? undefined
    : 侧边地方
      ? undefined
      : session
        ? t("这段对话不属于任何项目，坞里没法另开")
        : t("还没选项目，坞里没处另开")

  /** 顶部与侧栏共用入口：始终按目标会话归属挂，跨地方时主区切到目标的另一段。 */
  const 放会话进坞 = (target: SessionSummary) => {
    const 地方 = 侧边地方键(target, tasks)
    const 同处 = 地方 ? 同处的会话(地方, { sessions, tempSessions, tasks }).filter(x => !x.archivedAt) : []
    const 主区同处 = !!session && 侧边地方键(session, tasks) === 地方
    const 做法 = 放进坞的做法({
      id: target.sessionId, 地方,
      主区: 主区同处 ? session.sessionId : target.sessionId,
      在坞: 主区同处 ? $侧边会话id.get() : undefined,
      同处,
    })
    if (做法.做 === "说") {
      note(做法.因为 === "没地方" ? t("还没弄清这段在哪一处，稍后再放进坞里")
        : 做法.因为 === "终端" ? t("终端不是对话，放不进坞里") : t("这里只有这一段，放进坞里主区就空了"))
      return
    }
    // 同步挂与切主区，避免“主区赢”将刚挂上的目标立即拿下。
    if (地方?.startsWith("p:")) setActiveProjectId(target.projectId)
    挂进坞(做法.地方, 做法.id)
    if (做法.然后主区切到) setActiveSessionId(做法.然后主区切到)
    setView("conversation")
    打开坞里的对话()
  }

  /**
   * 坞里「另开一段」（侧边对话，2026-09-24）：与会话页签的 ＋ 同一条路（项目走 `新建任务`，远端走
   * `startRemoteSession`），只是**建好了不切过去**——主区不动，新那段直接挂进坞。
   * 本机临时会话那一处（`t:`，2026-09-25）走**不给路径的 `新建任务`**——与侧栏新建、空态那张卡不挑去处时同一条，
   * 建出来的就是一段临时会话，落进侧栏「会话」那一组。
   * 回来时地方已经换了（人在等的那一下切了项目）：不挂到别处去，它照常留在它自己那一处的会话里——
   * **但要说一句**（Task 6 审查 M4）：人点了「另开一段」，坞里却什么都没挂上。
   *
   * **一次只开一段**（同上）：双击、或按钮与命令面板各点一下，会建出两段，第二段挂上去把第一段顶掉，
   * 第一段就成了列表里一段谁也没要的空会话。建着的时候按钮置灰，面板那条也挡在这里。
   */
  /**
   * 哪几段的 Cmd/Ctrl+回车调整方向请求还没回来（复审 m-C，2026-09-25）：那几段的待发条整条置灰。
   * 按会话记：坞里那段与主区那段各调各的，互不相干。
   */
  const [调整中的, 设调整中的] = useState<ReadonlySet<string>>(() => new Set())
  const 锁着调整 = <T,>(sid: string, p: Promise<T>): Promise<T> => {
    设调整中的((前) => new Set(前).add(sid))
    return p.finally(() =>
      设调整中的((前) => {
        const n = new Set(前)
        n.delete(sid)
        return n
      }),
    )
  }
  const [另开中, 设另开中] = useState(false)
  const 另开中Ref = useRef(false)
  // **回新那段的 id**（2026-09-25）：「到坞里问」要把那句接在继承的历史后发送；没挂上就是 undefined。
  // `说`：开不成时那一句说给谁。缺省是全局提示；「到坞里问」自己收下它，并进它那一句里说（审查 m-2：只说一次）
  const 另开到坞 = async (
    说: (m: string) => void = note,
    inherit?: { agentId: string; contextFromSessionId: string },
  ): Promise<string | undefined> => {
    if (另开中Ref.current) return undefined
    const 地方 = $侧边地方.get()
    if (!地方) {
      说(坞没处说 ?? t("这段对话不属于任何项目，坞里没法另开"))
      return undefined
    }
    另开中Ref.current = true
    设另开中(true)
    try {
      return await 另开到坞里(地方, 说, inherit)
    } finally {
      另开中Ref.current = false
      设另开中(false)
    }
  }
  const 另开到坞里 = async (
    地方: string,
    说: (m: string) => void,
    inherit?: { agentId: string; contextFromSessionId: string },
  ): Promise<string | undefined> => {
    let id: string | undefined
    if (地方.startsWith("r:") || 地方.startsWith("rp:")) {
      const remote = 地方.startsWith("rp:") ? tempSessions.find(s => 侧边地方键(s) === 地方)?.remote : undefined
      const connectionId = 地方.startsWith("r:") ? 地方.slice(2) : remote?.connectionId
      const c = connections.find(x => x.id === connectionId)
      if (!c) {
        说(t("这台服务器已经不在连接列表里了，坞里没法另开"))
        return undefined
      }
      const location = !inherit ? remoteProjectOption(remote) : {}
      id = await startRemoteSession({ id: c.id, label: c.label }, { 不切过去: true, ...location, ...inherit })
    } else if (地方 === 临时地方) {
      id = await 新建任务({ 不切过去: true, ...inherit })
    } else {
      const 项目 = projects.find((x) => x.projectId === 地方.slice(2))
      if (!项目 || 项目.temporary) {
        说(t("这段对话不属于任何项目，坞里没法另开"))
        return undefined
      }
      id = await 新建任务({ workspace: 项目.workspace, 不切过去: true, ...inherit })
    }
    if (!id) return undefined
    if ($侧边地方.get() === 地方) {
      挂进坞(地方, id)
      return id
    }
    说(t("新的一段已在原来那一处建好；这边已换了地方，没挂进坞里"))
    return undefined
  }
  // 命令面板那条走 ref：`actions` 是记住的，而这个函数每次渲染都换
  const 另开到坞Ref = useRef(另开到坞)
  另开到坞Ref.current = 另开到坞

  /**
   * 归档 / 删除的那几段里有坞里那段：从坞里拿下，并且**说一句**（spec §2.4）——
   * 静静清掉的话，人只会看到坞里那段凭空没了。
   */
  const 坞里那段没了 = useCallback((ids: readonly (string | undefined)[], 说: string, 地方们: readonly string[] = []) => {
    // 别处挂着的也要从表里抹掉（Task 6 审查 M6）：不然回到那一处，`sideGone` 会把人亲手删的报成「已经不在了」
    从坞表抹掉(ids, 地方们)
    const id = $侧边会话id.get()
    const place = $侧边地方.get()
    const removedPlace = place !== undefined && 地方们.includes(place)
    if (!id || (!removedPlace && !ids.includes(id))) return
    从坞拿下()
    note(说)
  }, [])

  /** 走全局那个确认框，包成一个 Promise：确认 / 第三个选项 / 取消三条路各回一个词（技能屏、已归档屏共用） */
  const 问一句 = useCallback(
    (req: { title: string; detail: React.ReactNode; safety?: React.ReactNode; confirmLabel: string; altLabel?: string | undefined }) =>
      new Promise<"confirm" | "alt" | "cancel">((resolve) => {
        let 答了 = false
        const 答 = (v: "confirm" | "alt" | "cancel") => {
          if (答了) return
          答了 = true
          resolve(v)
        }
        setConfirming({
          title: req.title,
          detail: req.detail,
          safety: req.safety,
          confirmLabel: req.confirmLabel,
          onConfirm: () => 答("confirm"),
          ...(req.altLabel ? { altLabel: req.altLabel, onAlt: () => 答("alt") } : {}),
          onDismiss: () => 答("cancel"),
        })
      }),
    [],
  )
  const 载已归档 = useCallback(() => client.get<{ sessions: 归档的会话[] }>("listArchivedSessions", {}), [client])
  /** 「定时」那一屏要的一切（7.19）。去处 = 你打开的项目 + 服务器；agent 去掉终端那种 */
  const 定时操作 = useMemo<ScheduleActions>(
    () => ({
      load: () => client.get("listSchedules", {}),
      loadRuns: (id) => client.get("listScheduleRuns", { ...(id ? { id } : {}), limit: 100 }),
      create: (req) => client.get("createSchedule", req),
      update: (req) => client.get("updateSchedule", req),
      remove: (id) => client.get("deleteSchedule", { id }),
      runNow: (id) => client.get("runScheduleNow", { id }),
      问: 问一句,
      openSession: (sid) => {
        const rec = [...sessions, ...tempSessions].find((s) => s.sessionId === sid)
        // 临时项目不切（与 `onPickTask` 同一条判据，2026-08-23 审查抓的：切过去会把侧栏项目换成「临时会话」那个）
        const 临时 = rec ? projects.find((p) => p.projectId === rec.projectId)?.temporary : false
        if (rec && !临时) setActiveProjectId(rec.projectId)
        setActiveSessionId(sid)
        setView("conversation")
        void loadTasks(client)
      },
      projects: projects.filter((p) => !p.temporary).map((p) => ({ projectId: p.projectId, name: p.name, workspace: p.workspace })),
      connections: connections.map((c) => ({ id: c.id, label: c.label })),
      agents: providers.agents.filter((a) => a.kind !== "pty").map((a) => ({ agentId: a.agentId, remoteCapable: 能上服务器(a) })),
    }),
    [client, 问一句, sessions, tempSessions, projects, connections, providers],
  )

  const askDeleteSession = useCallback(
    (s: SessionSummary) => {
      const 名 = s.title ?? "新会话"
      setConfirming({
        title: tf("删除会话「{0}」？", 名),
        detail: <>{t("会停掉它的进程，并删掉这个会话与它的对话记录。")}</>,
        safety: <>{t("账本不动：这个会话对文件做过什么，记录仍然留在坞的「概览」里。")}</>,
        confirmLabel: t("删除会话"),
        onConfirm: () => {
          const pageRevision = appPageRevision()
          client
            .get<{ ledgerKept: number; transcriptTrashed: boolean; problem?: string }>("deleteSession", { sessionId: s.sessionId })
            .then((r) => {
              // **目录没进废纸篓要出声**（2026-08-22）：确认框说了「删掉对话记录」，没做到就得说
              if (!r.transcriptTrashed && r.problem) note(r.problem)
              坞里那段没了([s.sessionId], t("坞里那段对话已删除，已从坞里拿下"))
              // 删的正好是当前这个，就把选中清掉——**不要留一个指向空的选中**
              if ($activeSessionId.get() === s.sessionId) {
                setActiveSessionId(undefined)
                if (appPageRevision() === pageRevision) setView("conversation")
              }
              const pid = $activeProjectId.get()
              if (pid) void loadSessions(client, pid)
              // **临时会话不跟着当前项目走**，删完得单独重取，否则那一行还挂着
              void loadTempSessions(client)
              void loadProjects(client)
              // **任务列也要重取**（T3-a）：侧栏那两栏都是从它长出来的，
              // 不重取的话删掉的那一行还在，点进去是一段不存在的会话
              void loadTasks(client)
            })
            .catch(fail)
        },
      })
    },
    [client],
  )

  /**
   * 改名 / 置顶 / 挪位置。
   *
   * **三个都要重取会话列表**：顺序与置顶都是后端定的
   * （`sort_order` 在库里，界面自己排等于第二份实现）。
   */
  const 重取会话 = useCallback(() => {
    const pid = $activeProjectId.get()
    if (pid) void loadSessions(client, pid)
    // 临时会话不跟着当前项目走，得单独重取
    void loadTempSessions(client)
    /**
     * **项目列表上那个「N 个会话」也要跟着变**（2026-08-11）。
     *
     * 它来自 `listProjects` 的 `totalSessionCount`，而那份只在启动时取过一次——
     * 于是新建一个会话之后，项目行上的数字**一直停在旧值**。
     * 一个不会变的计数比没有计数更坏：它看起来像事实。
     */
    void loadProjects(client)
  }, [client])

  const renameSession = useCallback(
    (s: SessionSummary, title: string) => {
      // **没变就不打 IPC**：点进改名又原样退出是常事
      if ((s.title ?? "") === title.trim()) return
      client.get("renameSession", { sessionId: s.sessionId, title }).then(重取会话).catch(fail)
    },
    [client, 重取会话],
  )

  const pinSession = useCallback(
    (s: SessionSummary, pinned: boolean) => {
      client.get("setSessionPinned", { sessionId: s.sessionId, pinned }).then(重取会话).catch(fail)
    },
    [client, 重取会话],
  )

  /**
   * 归档（2026-08-22，学自 dsh-archive-manager）：**藏，不删**。进程不停、记录不动，
   * 只是从侧栏消失、到「已归档」那一屏去。正在看的那段归档了就把选中清掉——不留一个指向空的选中。
   */
  const 归档几段 = useCallback(
    async (ids: readonly string[]) => {
      const pageRevision = appPageRevision()
      const 没成: string[] = []
      for (const id of ids) {
        try {
          await client.get("setSessionArchived", { sessionId: id, archived: true })
        } catch {
          没成.push(id)
        }
      }
      if ($activeSessionId.get() && ids.includes($activeSessionId.get()!)) {
        setActiveSessionId(undefined)
        if (appPageRevision() === pageRevision) setView("conversation")
      }
      坞里那段没了(ids.filter((id) => !没成.includes(id)), t("坞里那段对话已归档，已从坞里拿下"))
      await 重取会话()
      await loadTasks(client)
      await 重取归档数()
      if (没成.length > 0) note(tf("有 {0} 段没归档成", 没成.length))
      else note(tf("已归档 {0} 段；在侧栏「已归档」里能找回来", ids.length))
    },
    [client, 重取会话, 重取归档数, note, 坞里那段没了],
  )
  const archiveSession = useCallback((s: SessionSummary) => void 归档几段([s.sessionId]), [归档几段])
  /**
   * 会话菜单补的五项（codex-polish ②，2026-08-22，学自 dsh-codex-ui）。
   * fork = 在同一个地方（项目 / 服务器）用同一个 agent 开一段新的，把上一段最后一句助手的话当开场写进草稿——
   * 不复制转录（那是另一段独立的对话），只带个引子。
   */
  const sessionExtra = useCallback(
    (s: SessionSummary, task: import("../protocol/index.js").TaskSummary, action: 会话额外动作) => {
      const 标题 = s.title ?? t("新对话")
      const 复制 = (文: string, 说: string) => void navigator.clipboard.writeText(文).then(() => note(说)).catch((e: unknown) => fail(e instanceof Error ? e : new Error(String(e))))
      if (action === "copyTitle") return 复制(标题, tf("已复制标题：{0}", 标题))
      if (action === "copyId") return 复制(s.sessionId, tf("已复制会话 ID：{0}", s.sessionId))
      if (action === "copyPath") {
        const p = s.remote?.cwd ?? task.workspace ?? projects.find((x) => x.projectId === s.projectId)?.workspace ?? ""
        return 复制(p, tf("已复制工作目录：{0}", p))
      }
      if (action === "openDir") {
        if (s.remote) return note(t("远端的目录打不开本机的访达"))
        client.get<{ problem?: string }>("openExternally", { projectId: s.projectId, path: "." }).then((r) => { if (r.problem) fail(new Error(r.problem)) }).catch(fail)
        return
      }
      // fork
      const pageRevision = appPageRevision()
      const selectionAtStart = $activeSessionId.get()
      const 最后一句 = [...$items.get()].reverse().find((x) => x.type === "turn" && x.who === "agent" && x.final)
      void client
        .get<{ sessionId?: string }>("createTask", { agentId: s.agentId, ...(s.remote ? { connectionId: s.remote.connectionId, ...remoteProjectOption(s.remote) } : task.workspace ? { workspace: task.workspace } : {}) })
        .then(async (r) => {
          await loadTasks(client)
          if (s.remote) await loadTempSessions(client)
          else if (s.projectId) {
            const rows = await client.get<SessionSummary[]>('listSessions', { projectId: s.projectId })
            if (appPageRevision() === pageRevision) setSessions(rows)
          }
          if (!r.sessionId) return
          const 引子 = 最后一句 && 最后一句.type === "turn" && $activeSessionId.get() === s.sessionId ? `接着上一段「${标题}」的结论：
> ${最后一句.text.trim().slice(0, 600).replace(/\n/g, "\n> ")}

` : `接着上一段「${标题}」：

`
          setDraft(r.sessionId, 引子)
          if (appPageRevision() !== pageRevision || $activeSessionId.get() !== selectionAtStart) return
          setActiveSessionId(r.sessionId)
          setView("conversation")
        })
        .catch(fail)
    },
    [client, projects, note, fail],
  )
  const archiveMany = useCallback(
    (targets: readonly import("../protocol/index.js").TaskSummary[], done: () => void) => {
      const ids = targets.flatMap((t) => (t.sessionId ? [t.sessionId] : []))
      if (ids.length < targets.length) note(tf("有 {0} 段没有会话，归档不了", targets.length - ids.length))
      void 归档几段(ids).finally(done)
    },
    [归档几段, note],
  )

  const moveSession = useCallback(
    (s: SessionSummary, direction: "up" | "down") => {
      /**
       * **已经在头/尾时什么都不做**，不出声也不撒谎——
       * 后端如实回 `moved: false`，那是一个正常结果。
       */
      client
        .get<{ moved: boolean }>("moveSession", { sessionId: s.sessionId, direction })
        .then((r) => { if (r.moved) 重取会话() })
        .catch(fail)
    },
    [client, 重取会话],
  )

  /**
   * 拖拽排序。**发完整顺序，服务端一次写完**——
   * 在界面里算「插在 A 与 B 之间」的位置需要间隙分配，间隙用光还得重排。
   */
  const reorderSessions = useCallback(
    (orderedIds: string[]) => {
      /**
       * **项目取自会话自己，不是「当前项目」**（2026-08-11）。
       *
       * 临时会话属于那个「临时会话」项目，而当前项目多半是别的——
       * 用当前项目去发，服务端会因为「这些 id 不属于这个项目」而全部忽略，
       * **一条都不报错，列表纹丝不动**。e2e 的拖拽用例当场抓到了它。
       */
      const 头 = orderedIds[0]
      const 属于 =
        $sessions.get().find((x) => x.sessionId === 头)?.projectId ??
        $tempSessions.get().find((x) => x.sessionId === 头)?.projectId
      if (!属于) return
      client.get("reorderSessions", { projectId: 属于, orderedIds }).then(重取会话).catch(fail)
    },
    [client, 重取会话],
  )

  /**
   * **批量删除**（2026-08-12，作者：*「会话越来越多了，能否给我来一个
   * 批量处理的选项，我可以批量删除」*）。
   *
   * 走的是**同一个 `deleteSession`**，不是新造一个批量端点：
   * 「删一段对话」这件事已经有一个家（会停进程、删任务、留账本），
   * 再写一个批量版就是第二份实现，两份迟早不一致。
   *
   * **确认框摆真数字**，并把「不会发生什么」说在前面——
   * 与单条删除同一条：账本不动。
   */
  const askDeleteMany = useCallback(
    (targets: readonly import("../protocol/index.js").TaskSummary[], done: () => void) => {
      if (targets.length === 0) return
      setConfirming({
        title: tf("删除这 {0} 段对话？", targets.length),
        detail: <>{t("会停掉它们的进程，并删掉这些会话与它们的对话记录。")}</>,
        safety: <>{t("账本不动：它们对文件做过什么，记录仍然留在坞的「概览」里。")}</>,
        confirmLabel: tf("删除 {0} 段", targets.length),
        onConfirm: () => {
          const pageRevision = appPageRevision()
          /**
           * **一条条删，不并发**。后端每次删都要停进程、动库、算账本，
           * 十几条同时发过去只会让失败更难归因——而这里最要紧的是
           * **哪一条没删掉要说得出来**。
           */
          void (async () => {
            const 没删掉: string[] = []
            const 删掉的: (string | undefined)[] = []
            for (const t of targets) {
              try {
                /**
                 * **按 taskId 删**（协议 4.9）。按 sessionId 的话，
                 * 迁移过来的那些一条都删不掉——界面手上没有它们的会话摘要。
                 */
                await client.get("deleteTask", { taskId: t.taskId })
                删掉的.push(t.sessionId)
              } catch {
                没删掉.push(t.title ?? t.taskId)
              }
            }
            坞里那段没了(删掉的, t("坞里那段对话已删除，已从坞里拿下"))
            if ($activeSessionId.get() && targets.some((t) => t.sessionId === $activeSessionId.get())) {
              setActiveSessionId(undefined)
              if (appPageRevision() === pageRevision) setView("conversation")
            }
            const pid = $activeProjectId.get()
            if (pid) await loadSessions(client, pid)
            await loadTempSessions(client)
            await loadTasks(client)
            await loadProjects(client)
            // **失败必须出声**，而且要说清是哪几条（规格 7.5）
            if (没删掉.length > 0) note(tf("有 {0} 段没删掉：{1}", 没删掉.length, 没删掉.join("、")))
            done()
          })()
        },
      })
    },
    [client],
  )

  /**
   * **批量移除项目**（2026-08-13，作者：*「项目里面没有批量删除项目的选项，
   * 可以模仿一下会话的批量管理」*）。
   *
   * 与批量删会话同一副骨架：**复用已有的单条端点，一条条来**，
   * 不新造一个批量端点——「移除一个项目」这件事已经有一个家
   * （会删它名下的会话与账本，磁盘上的文件夹一个都不动）。
   *
   * **两条路，因为项目未必有 id**：拿得到就走 `deleteProject`（连账本一起收）；
   * 拿不到（迁移过来、界面还没认识它的会话）就删它底下那些任务。
   * 后者正是作者上一轮报过的「历史遗留的删不掉」，这里从一开始就避开。
   */
  const askDeleteProjects = useCallback(
    async (
      groups: readonly {
        workspace: string
        projectId?: string
        tasks: readonly import("../protocol/index.js").TaskSummary[]
        /** 名下的会话全选了 → 连项目一起移除；否则只删选中的那几段（2026-08-21） */
        整个?: boolean
      }[],
      done: () => void,
    ) => {
      if (groups.length === 0) return
      const 会话数 = groups.reduce((n, g) => n + g.tasks.length, 0)
      const 整个的 = groups.filter((g) => g.整个 !== false)
      const 只删几段 = 整个的.length < groups.length
      const retainedImpacts=new Map<string,{count:number;bytes:number;revision:string}>()
      try{for(const g of 整个的)if(g.projectId){const impact=await client.get<{retained?:{count:number;bytes:number;revision:string}}>('deletionImpact',{projectId:g.projectId});if(impact.retained)retainedImpacts.set(g.projectId,impact.retained)}}catch(e){note(e instanceof Error?e.message:String(e));return}
      const retainedCount=[...retainedImpacts.values()].reduce((n,r)=>n+r.count,0),retainedBytes=[...retainedImpacts.values()].reduce((n,r)=>n+r.bytes,0)
      setConfirming({
        // **按实际发生的事起标题**：只勾了几段会话时，说「删对话」，不说「移除项目」
        title: 只删几段
          ? tf("删除这 {0} 段对话？", 会话数)
          : tf("从工作台移除这 {0} 个项目？", groups.length),
        detail: (
          <>
            {/* **整句走 `tf`，不拿 `<b>` 把它劈成两半**——英文语序不同，拼出来是半句话 */}
            {只删几段
              ? 整个的.length > 0
                ? tf("其中 {0} 个项目名下的对话全选了，会连项目一起从工作台移除。", 整个的.length)
                : t("会一并删除相应的账本记录。项目本身留着。")
              : tf("会一并移除它们名下的 {0} 段对话与相应的账本记录。", 会话数)}
            {retainedCount?<p>{tf("还会删除应用内的 {0} 组关键结果留存（{1} MiB）。工作区原文件保留。",retainedCount,(retainedBytes/1024/1024).toFixed(2))}</p>:null}
          </>
        ),
        safety: (
          <>
            <b>{t("磁盘上的文件夹一个都不会被删除。")}</b>
            <br />
            {groups.map((g) => g.workspace).join("\n")}
          </>
        ),
        confirmLabel: 只删几段 ? tf("删除 {0} 段", 会话数) : tf("移除 {0} 个", groups.length),
        onConfirm: () => {
          const pageRevision = appPageRevision()
          void (async () => {
            const 没删掉: string[] = []
            /** 真删掉了的会话（坞里那段在里面就得拿下并说一句，侧边对话 2026-09-24） */
            const 删掉的: (string | undefined)[] = []
            /** 整个删掉的项目：坞表里那一格不论挂着谁都抹（它的会话清单未必列全） */
            const 删掉的地方: string[] = []
            for (const g of groups) {
              try {
                if (g.projectId && g.整个 !== false) {
                  const retained=retainedImpacts.get(g.projectId)
                  await client.get("deleteProject", { projectId: g.projectId,...(retained?.count?{deleteRetained:true,retainedRevision:retained.revision}:{}) })
                  // 整个项目没了：坞里挂的若是这个项目的，它也没了（任务清单未必列全这个项目的会话）
                  const 那处 = `p:${g.projectId}`
                  删掉的地方.push(那处)
                  // 它名下散的会话在「会话」那一组（`t:`）——那一处还在、只是少了这几段：按 id 抹，不抹整格（2026-09-25）
                  for (const x of [...$sessions.get(), ...$tempSessions.get()]) if (x.projectId === g.projectId) 删掉的.push(x.sessionId)
                } else {
                  // **没有 projectId 也要删得掉**：按 taskId 走（协议 4.9）
                  for (const t of g.tasks) {
                    await client.get("deleteTask", { taskId: t.taskId })
                    删掉的.push(t.sessionId)
                  }
                }
              } catch {
                没删掉.push(g.workspace)
              }
            }
            坞里那段没了(删掉的, t("坞里那段对话已删除，已从坞里拿下"), 删掉的地方)
            const pid = $activeProjectId.get()
            if (pid && groups.some((g) => g.projectId === pid)) {
              setActiveProjectId(undefined)
              setActiveSessionId(undefined)
              if (appPageRevision() === pageRevision) setView("conversation")
            }
            await loadTempSessions(client)
            await loadTasks(client)
            await loadProjects(client)
            // **失败必须出声**，而且说得出是哪几个（规格 7.5）
            if (没删掉.length > 0) note(tf("有 {0} 个没移除：{1}", 没删掉.length, 没删掉.join("、")))
            done()
          })()
        },
      })
    },
    [client],
  )

  // 首页和侧栏共用同一份影响清单。调用方在各自可见的页面上显示失败原因。
  const askDeleteProject = useCallback(async (pid: string) => {
    const revision = appPageRevision()
    const 名 = $projects.get().find(p => p.projectId === pid)?.name ?? pid
    const impact = await client.get<ResponseOf<"deletionImpact">>("deletionImpact", { projectId: pid })
    if (appPageRevision() !== revision) return
    const answer = await 问一句({
      title: tf("从工作台移除项目「{0}」？", 名),
      detail: (
        <>
          {tf(
            "会一并移除它名下的 {0} 个会话与 {1} 条账本记录。账本是按项目组织的，项目没了它就没有归属。",
            impact.sessions,
            impact.runs,
          )}
          {impact.retained?.count ? <p>{tf(
            "还会删除应用内的 {0} 组关键结果留存（{1} MiB）。工作区原文件保留。",
            impact.retained.count,
            (impact.retained.bytes / 1024 / 1024).toFixed(2),
          )}</p> : null}
        </>
      ),
      safety: (
        <>
          <b>{t("磁盘上的文件夹不会被删除。")}</b>
          <br />
          {impact.workspace}
        </>
      ),
      confirmLabel: t("移除项目"),
    })
    if (answer !== "confirm" || appPageRevision() !== revision) return
    await client.get("deleteProject", {
      projectId: pid,
      ...(impact.retained?.count ? { deleteRetained: true, retainedRevision: impact.retained.revision } : {}),
    })
    // 单个移除和批量移除一样，要清掉项目的坞记录，以及散会话在其他位置留下的引用。
    const removedIds = [...$sessions.get(), ...$tempSessions.get()]
      .filter(session => session.projectId === pid)
      .map(session => session.sessionId)
    坞里那段没了(removedIds, t("坞里那段对话已删除，已从坞里拿下"), [`p:${pid}`])
    removeWorkspaceFolder(impact.workspace)
    设刚选的工作区(current => current === impact.workspace ? undefined : current)
    // 空白会话也可能已选中这个目录。显式清空它，防止下一条消息重新挂回已移除的项目。
    setHomeWorkspaceIntent(current => current?.path === impact.workspace && !current.remote ? { path: undefined } : current)

    // 清掉选中前先更新候选列表，避免默认项目逻辑把已移除的第一项选回来。
    setProjects($projects.get().filter(p => p.projectId !== pid))
    if ($activeProjectId.get() === pid) {
      // 临时对话可能仍借用前一个正式项目作为侧栏选中项。
      const active = $activeSessionId.get()
      const temporary = active && $tempSessions.get().some(s => s.sessionId === active)
      setActiveProjectId(undefined)
      setSessions([])
      if (!temporary) {
        setActiveSessionId(undefined)
        setDockSessionId(undefined)
        setDockOpen(false)
        if ($appPage.get() === "workbench" && appPageRevision() === revision) setView("conversation")
      }
    }
    await Promise.all([loadTempSessions(client), loadTasks(client), loadProjects(client)])
  }, [client, 问一句, 坞里那段没了])

  /* ── 底部终端（2026-08-11） ──────────────────────────────────── */

  /**
   * **人自己按 × 关掉的那些**（2026-08-16）。
   *
   * 记在本地、立刻生效，不等列表回来——作者报的 bug 正是这个：
   * *「点进去之后，终端点退出不好使」*。此前 `onClose` 只在**有项目**时
   * 才重拉列表，于是临时会话里那条终端永远躺在列表里、状态还是活的，
   * 而下面那条 effect 一看「有个活着的」，当场又把它接了回来。
   *
   * **为什么不干脆把 `exited` 都滤掉**：自己死掉的终端要留下 `已结束`
   * 让人看见（规格 7.5，失败必须出声）。**人关的与自己死的不是一回事**，
   * 所以按「谁关的」分，不按状态分。
   */
  const [关掉的终端, 设关掉的终端] = useState<ReadonlySet<string>>(() => new Set())
  const 终端归属 = useStore($终端归属)
  const terminalAgentSessions = useStore($terminalAgentSessions)
  const [linkedTerminals, setLinkedTerminals] = useState<readonly SessionSummary[]>([])
  const [returningTerminalId, setReturningTerminalId] = useState<string>()
  /** dock 此刻归谁：当前对话；欢迎页按项目区分，未选项目时用「无会话」 */
  const 终端主人 = sessionId ?? (projectId ? `project:${projectId}` : remoteDraft
    ? JSON.stringify(['remote', remoteDraft.connectionId, remoteDraft.projectPath ?? remoteDraft.cwd]) : 无会话)
  const terminalIntent = useRef(0)
  useEffect(() => {
    terminalIntent.current++
    setLinkedTerminals([])
    setReturningTerminalId(undefined)
    return () => { terminalIntent.current++ }
  }, [dockOpen, 终端主人, projectId])
  /**
   * **当前这段对话的终端**（2026-08-21 起按对话分）。
   *
   * 两拨都要找：项目里的在 `sessions`，没有项目时开的在 `tempSessions`——
   * 上一版只看前者，于是在家目录开的终端**在 dock 里没有标签**：
   * 关不掉、也看不见，掀一次面板就多一个进程，这正是作者报的「一大堆死掉的终端」。
   *
   * 别的对话的终端不列（它们还活着，切回去就在）；欢迎页兼容同项目未记归属的终端——
   * 藏起来等于把一个活着的进程从所有入口上摘掉。
   */
  const 终端们 = useMemo(
    () =>
      [...new Map([...linkedTerminals, ...sessions, ...tempSessions].map(x => [x.sessionId, x])).values()].filter(
        (x) =>
          x.kind === "pty" &&
          !关掉的终端.has(x.sessionId) &&
          (x.sessionId === sessionId || 终端归属.get(x.sessionId) === 终端主人 || terminalAgentSessions.get(x.sessionId) === 终端主人
            || !remoteDraft && !终端归属.has(x.sessionId) && !sessionId && (!projectId || x.projectId === projectId)
            // Preserve project terminals created by older builds under the shared welcome-page key.
            || !remoteDraft && !sessionId && 终端归属.get(x.sessionId) === 无会话 && x.projectId === projectId),
      ),
    [sessions, tempSessions, linkedTerminals, 关掉的终端, 终端归属, 终端主人, terminalAgentSessions, sessionId, projectId, remoteDraft],
  )
  const currentTerminalId = 终端们.some(x => x.sessionId === dockSessionId) ? dockSessionId : undefined
  /** 起终端用哪个 agent。**配置里没有 pty agent 就开不了**，如实说 */
  const ptyAgentId = providers.agents.find((a) => a.kind === "pty")?.agentId
  const currentWorkspace = projects.find((p) => p.projectId === projectId)?.workspace
  // Selection is an explicit navigation action. Polling terminal state must stay read-only.
  const 选中终端 = useCallback(async (terminalId: string) => {
    const request = terminalIntent.current
    const current = () => request === terminalIntent.current && $dockOpen.get()
    try {
      await client.get('selectTerminal', { terminalId })
      if (current()) setDockSessionId(terminalId)
    } catch (error) { if (current()) fail(error) }
  }, [client])

  /**
   * 开一个新终端。
   *
   * **路径不在这里挑**：会话属于项目，pty 运行时的 cwd 取项目的工作区
   * （`spec.workspace`）。所以「终端开在项目文件夹里」不是这里另做的一件事，
   * 是同一个事实的自然结果——也因此没有第二处可能和它不一致。
   */
  const sshPicker = useRef<((name: string) => void) | null>(null)
  const [sshOpening, setSSHOpening] = useState(false)
  const 开一个终端 = useCallback((target?: {connectionId: string; projectPath?: string | undefined} | 'local') => {
    if (!ptyAgentId) return
    const remote = target === 'local' ? undefined : target ?? remoteDraft
    if (remote) setSSHOpening(true)
    /**
     * **只在那个项目确实还在时才提它**（2026-08-11）。
     *
     * `$activeProjectId` 可能指着一个**刚被删掉**的项目——删除是异步的，
     * 而「掀开 dock 就自动开一个终端」那条 effect 跑得比清理快。
     * 拿一个不存在的 id 去建，后端如实回「项目不存在」，
     * 而屏幕上的表现是**dock 开着、里面永远空着**：一个失败被读成了「没反应」。
     */
    const pid = projectId, request = ++terminalIntent.current
    setReturningTerminalId(undefined)
    const current = () => request === terminalIntent.current && $dockOpen.get()
      && $activeSessionId.get() === sessionId && $activeProjectId.get() === pid
    const 项目还在 = Boolean(pid && $projects.get().some((x) => x.projectId === pid))
    client
      .get<SessionSummary>("createTerminalSession", {
        agentId: ptyAgentId,
        ...(remote ? {
          connectionId: remote.connectionId,
          ...(remote.projectPath ? {remoteProjectPath: remote.projectPath} : {}),
        } : target !== 'local' && session?.kind === 'native' && sessionId
          ? { ownerSessionId: sessionId }
          : 项目还在 ? { projectId: pid! } : {}),
      })
      .then((r) => {
        // **记下它是从哪段对话开的**：dock 按对话分，不记就哪儿都不归
        记终端归属(r.sessionId, 终端主人)
        if (current()) { setLinkedTerminals(previous => [...previous.filter(x => x.sessionId !== r.sessionId), r]); 选中终端(r.sessionId) }
        if (项目还在 && $activeProjectId.get() === pid) void loadSessions(client, pid!)
        void loadTempSessions(client)
        void loadProjects(client)
        /**
         * **取写权，否则每一次按键都会被租约挡下。**
         *
         * 与 `startSession` 那条路上的同一句话（*「取写权，否则第一句就会被
         * 租约挡下」*）。第一版漏了它，症状是**终端能打字、屏幕上也有回显
         * （那是 xterm 自己画的），但进程一个字节都没收到**——
         * 敲 `pwd` 什么都不发生。
         */
        // 终端要立刻能打字，**不等那个 effect 的下一拍**——见 `取写权` 的注释
        return 取写权(r.sessionId)
      })
      .catch(error => { if (current()) fail(error) })
      .finally(() => {
        if (remote) {
          setSSHOpening(false)
          void loadConnections(client).catch(fail)
        }
      })
  }, [client, ptyAgentId, remoteDraft, 终端主人, session?.kind, sessionId, projectId, 选中终端])

  /**
   * 掀开 dock 时**如果还没有终端，就开一个**。
   *
   * 点「终端」却看见一个空盒子、还要再点一次「＋ 新终端」——
   * 那是把一次意图拆成两次点击。已经有终端时不多开：那会在你每次
   * 掀开面板时悄悄多起一个进程。
   */
  /**
   * **只在「掀开」那一下自动开，不是每次 `dockSessionId` 变空都开**（2026-08-16 改）。
   *
   * 上一版没有这道闸：人按 × 关掉当前那个 → `dockSessionId` 变空 →
   * 这条 effect 立刻又开一个（或把还没来得及更新状态的那个接回来）。
   * **两种表现都是「点了退出什么也没发生」**，而代码里两处各自都说得通。
   *
   * 关完最后一个之后该看见的是 dock 里那句「还没有终端。点『＋ 新开』开一个」——
   * 那句话在上一版**根本到不了**。
   */
  /**
   * **按「这段对话」记掀开过没有**（2026-08-21 改）：切到另一段对话，
   * dock 要换成那段的终端——没有就新开一个；而不是把上一段的接着摆在这儿。
   */
  const 掀开过的主人 = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!dockOpen) {
      掀开过的主人.current = undefined
      return
    }
    if (掀开过的主人.current === 终端主人) return
    if (!ptyAgentId) return
    掀开过的主人.current = 终端主人
    // A legacy PTY selection must show that exact record, including its exited state.
    const legacyTerminal = session?.kind === 'pty' && 终端们.find(t => t.sessionId === sessionId)
    if (legacyTerminal) { 选中终端(legacyTerminal.sessionId); return }
    const 活着的 = 终端们.find((t) => t.state !== "exited")
    if (活着的) {
      选中终端(活着的.sessionId)
      return
    }
    setDockSessionId(undefined)
    // A project's list may still belong to the previous view. Read the intended
    // scope before deciding there is no PTY, rather than creating a duplicate.
    const request = terminalIntent.current
    const current = () => request === terminalIntent.current && $dockOpen.get()
      && $activeSessionId.get() === sessionId && $activeProjectId.get() === projectId
    // Deleting a project can leave a stale selection until the catalog refresh.
    // Match creation's fallback to the home directory instead of querying a deleted scope.
    const sourceProjects = new Set(projectId && $projects.get().some(p => p.projectId === projectId) ? [projectId] : [])
    for (const [terminalId, target] of $terminalAgentSessions.get()) {
      const source = $terminalAgentProjects.get().get(terminalId)
      if (target === 终端主人 && source && $projects.get().some(p => p.projectId === source)) sourceProjects.add(source)
    }
    void Promise.all([
      ...[...sourceProjects].map(projectId => client.get<SessionSummary[]>('listSessions', { projectId })),
      client.get<SessionSummary[]>('listTemporarySessions', {}),
    ]).then(lists => {
      if (!current()) return
      const owned = lists.flat().filter(x => {
        const owner = $终端归属.get().get(x.sessionId)
        return x.kind === 'pty' && !关掉的终端.has(x.sessionId) && (owner === 终端主人
          || $terminalAgentSessions.get().get(x.sessionId) === 终端主人
          || !remoteDraft && !sessionId && (owner === 无会话 || !owner) && (!projectId || x.projectId === projectId))
      })
      setLinkedTerminals(owned)
      const live = owned.find(x => x.state !== 'exited')
      if (live) 选中终端(live.sessionId)
      else 开一个终端()
    }).catch(error => { if (current()) fail(error) })
  }, [dockOpen, remoteDraft, 终端主人, 终端们, ptyAgentId, 开一个终端, 选中终端])


  /**
   * 当前会话可选的模型与正在用的那个（①-B″ · U2）。
   *
   * **可选清单不必新造查询**——`getProviders` 已经回传了 `providers[].models`。
   * 当前值：配置里的默认值，换过之后以 `$sessionModels` 为准
   * （那份缓存只在 `setSessionModel` **成功返回**后才更新，不做乐观更新——
   * 没配 key 或这一轮还没说完时，不能显示成换过了）。
   */
  /**
   * **按会话算，不按「主区那段」算**（侧边对话，2026-09-24）：坞里那段也要一颗照实的模型 pill——
   * 下面这几样原先是主区那段的常量，现在是「给一段会话，算它的」。主区传的就是主区那段，结果一个字不变。
   */
  const agentCfgOf = (s: SessionSummary) => providers.agents.find((a) => a.agentId === s.agentId)
  // **看 `available` 不是 `models`。** 后者是「配置里声明用到的」，
  // 前者才是「这个 provider 能用哪些」。缺省时给空数组 → pill 不显示，
  // 那正是「不知道」该有的表现：不假装有得选
  /**
   * 能选哪些模型。**两类会话的来源不同，但纪律是同一条：取不到就不假装有得选。**
   *
   * - **native**：问 pi 的模型目录（`available`）。看它不看 `models`——
   *   后者是「配置里声明用到的」，前者才是「这个 provider 能用哪些」。
   * - **cli**：只能由配置声明（Spike H）。claude / codex **都没有
   *   「列出可选项」的接口**，所以问配置；没声明就空着。
   *
   * 2026-08-09（作者试用后补）：此前只有 native 那一支，于是 cli 会话里
   * 根本没有模型选择器——**用户只看得见 agent pill，而它点了必然新建会话**。
   */
  /**
   * **一家服务该怎么称呼**（2026-08-11）。
   *
   * 作者：*「ds-chat 我感觉不如直接叫 DeepSeek。」*
   * agent id 是 `providers.yaml` 里的一个键——**我们的内部标识**。
   * 名字问 pi 要（`providers[].name`），**没有就退回 id**：那至少是实话，
   * 而手打一份对照表从写下那天起就开始撒谎。
   *
   * cli / pty / kernel 保持用 id：`claude` / `codex` / `shell`
   * 本来就是人叫它们的名字。
   */
  /* ── 提示词增强（2026-08-21） ── */
  const 去增强 = useCallback(
    (sessionId: string | undefined) =>
      (req: { text: string; mode: EnhanceMode; requestId: string }) =>
        client.get<EnhanceOutcome & { model: string }>("enhancePrompt", { ...req, ...(sessionId ? { sessionId } : {}) }),
    [client],
  )
  const 取消增强 = useCallback((requestId: string) => client.get("cancelEnhance", { requestId }), [client])

  /* ── 远程助理（2026-08-21） ── */
  const 载微信状态 = useCallback(() => client.get<WeixinStatus>("weixinGetStatus", {}), [client])
  /** 扩展三屏的 `load` 记住引用（2026-08-23 审查抓的：内联箭头函数让那三屏的 effect 每次渲染都重拉一遍——后台会话每到一个 token 就打一次） */
  const 载技能 = useCallback(() => client.get<AgentSkill装载>("listAgentSkills", projectId ? { projectId } : {}), [client, projectId])
  // 项目被移除后，窗口可能还留着旧选择；按最新目录确定名册作用域。
  // 只收敛子 Agent 查询，不改导航选择（它也决定终端等入口的归属）。
  const 子agent项目id = projects.some(p => p.projectId === projectId) ? projectId : undefined
  const 载子agent = useCallback(() => client.get<SkillLoad>("listSubagents", 子agent项目id ? { projectId: 子agent项目id } : {}), [client, 子agent项目id])
  const 载MCP = useCallback(() => client.get<MCP装载>("listMcpServers", projectId ? { projectId } : {}), [client, projectId])
  /** 插件屏与「扩展」行尾计数共用同一发（2026-09-16 审查抓的：两处各写一份 `client.get` 会各自漂移） */
  const 载插件 = useCallback(() => client.get<{ plugins: import("./skills.js").插件一个[] }>("listPlugins", {}), [client])
  /**
   * MCP 服务器名 → 图廊根地址（2026-09-15，案例卡片）。**卡片真出现时才问**，不在启动时取：
   * 启动请求有预算（`app-default-client.test.tsx`），而且在设置里后加的那台要立刻认得。
   * 只有连过去的那种（有 `url`）才有图廊；stdio 起的那台没有——卡片照出，不给封面、不能点开详情。
   */
  const 载图廊根们 = useCallback(async (): Promise<Record<string, string>> => {
    const r = await 载MCP()
    const 表: Record<string, string> = {}
    for (const s of r.servers) if (s.url) 表[s.name] = 图廊根(s.url)
    return 表
  }, [载MCP])
  const 载微信通知 = useCallback(() => client.get<NotifySettings>("weixinGetNotify", {}), [client])
  const 载飞书状态 = useCallback(() => client.get<FeishuStatus>("feishuGetStatus", {}), [client])
  const 载飞书通知 = useCallback(() => client.get<NotifySettings>("feishuGetNotify", {}), [client])
  /** 桌面通知那一格的 `load`（2026-09-27）。**useCallback**：面板的 effect 依赖它，App 每个 token 都重渲染，内联箭头会让它一直重取 */
  const 载桌面通知 = useCallback(() => client.get<桌面通知回执>("desktopGetNotify", {}), [client])
  const 微信可绑的 = useSessionChoices(tasks)

  const agentLabel = useCallback(
    (agentId: string): string => {
      const a = providers.agents.find((x) => x.agentId === agentId)
      if (a?.kind !== "native" || !a.provider) return agentId
      return providers.providers.find((p) => p.providerId === a.provider)?.name ?? a.provider
    },
    [providers],
  )

  /**
   * 能换到哪些模型。
   *
   * **native：所有配好的服务 × 各自的模型**（2026-08-11 起跨服务）。
   * 作者：*「同一个对话，我切换到 Kimi 的时候，直接就重新新建对话了。」*——
   * 换一家原本只能靠 agent pill，而那颗必然新建会话；
   * 运行时其实一直支持就地换（`setSessionModel` 收 provider + model），
   * **缺的只是把别家摆进这个菜单**。
   *
   * cli：只能由配置声明（Spike H）——两个外部 CLI 都没有「列出可选项」的接口。
   */
  const currentModelOf = (s: SessionSummary): { provider?: string; model: string } | undefined => {
    if (s.sessionId === botSession?.sessionId) return sessionModels[s.sessionId]
    const agentCfg = agentCfgOf(s)
    return (
      sessionModels[s.sessionId] ??
      (agentCfg?.model
        ? {
            ...(agentCfg.provider ? { provider: agentCfg.provider } : {}),
            model: agentCfg.model,
          }
        : undefined)
    )
  }

  /**
   * **当前这段对话正在用哪家**。
   *
   * 注意它**不是** `agentCfg.provider`——中途换过服务之后，会话用的是新那家，
   * 而配置里那个 agent 一个字都没变。作者：*「我选择 kimi-k3 的时候，
   * 后面的模型厂家能否帮我自动设置为 kimi？」*——就是这一行在管。
   */
  const currentProviderOf = (s: SessionSummary) => currentModelOf(s)?.provider ?? agentCfgOf(s)?.provider

  /** 能就地换过去的服务。**只有 native 会话有** */
  const servicesOf = (s: SessionSummary): ServiceChoice[] | undefined =>
    agentCfgOf(s)?.kind === "native"
      ? providers.providers.map((p) => ({
          providerId: p.providerId,
          name: p.name ?? p.providerId,
        }))
      : undefined
  /**
   * provider id → 该怎么称呼（`deepseek` → `DeepSeek`）。
   * **查不到就用 id**：那不好看但是实话，编一个名字会让人以为真有这么一家。
   */
  const serviceLabel = (id: string) =>
    providers.providers.find((p) => p.providerId === id)?.name ?? id
  const currentServiceLabelOf = (s: SessionSummary) => {
    const currentProvider = currentProviderOf(s)
    return currentProvider ? serviceLabel(currentProvider) : undefined
  }

  const 状态栏agent = session ? agentCfgOf(session) : providers.agents.find(a => a.agentId === agentIds[0])
  const 状态栏模型 = session ? currentModelOf(session) : 状态栏agent?.model ? { model: 状态栏agent.model, provider: 状态栏agent.provider } : undefined
  const 状态栏模型选项 = session?.kind === 'acp' ? 主区开关们?.find(o => o.category === 'model') : undefined
  const 状态栏模型选中 = 状态栏模型选项?.options.find(o => o.value === 状态栏模型选项.current)
  const 状态栏模型名 = 状态栏模型选中 ? 拆模型名(状态栏模型选中.name, 状态栏模型选中.description).主
    : 状态栏模型?.model ?? (状态栏agent ? agentLabel(状态栏agent.agentId) : undefined)

  /**
   * 能选哪些模型。**所有配好的服务 × 各自的模型**（2026-08-12 放开）。
   *
   * ## 为什么放开
   *
   * 2026-08-11 这里收窄成「只列当前这一家」，理由是**厂家由旁边那颗 pill 选**
   * （作者：*「选择 kimi-k3 的时候，前面不用出现 Kimi」*），两颗各管一件事。
   *
   * 现在两颗并成了一颗（作者要的，实测 WorkBuddy 就是一颗）——
   * **那条理由随之失效**：旁边没有那颗了，收窄就等于
   * **换服务这件事从 composer 上消失**。它是真能力（2026-08-11 做的
   * 「换到另一家，对话不断」），丢掉它是静默的功能倒退。
   *
   * 换过去不需要另一条路：`onPickModel` 本来就把这一条的 `provider`
   * 一起发出去（同上那次改动定的），服务端的 `setSessionModel` 收两个字段。
   * **列表里选另一家的模型 = 就地换服务 + 换模型**，对话不断。
   *
   * cli：只能由配置声明（Spike H）——两个外部 CLI 都没有「列出可选项」的接口。
   */
  const modelChoicesOf = (s: SessionSummary): ModelChoice[] => {
    const agentCfg = agentCfgOf(s)
    return agentCfg?.kind === "cli"
      ? (agentCfg.models ?? []).map((m) => ({ model: m }))
      : providers.providers.flatMap((p) =>
          (p.available ?? []).map((m) => ({ provider: p.providerId, model: m })),
        )
  }

  /**
   * **界面上所有动作的唯一定义处**（①-B″ · U1）。
   *
   * Hermes：*"One action, one home. A command may have keyboard, palette, and
   * visible affordances, but they **invoke the same action and state**.
   * **Do not fork behavior per entry point**."*
   *
   * 这个对象出现之前，`() => setView("settings")` 在本文件里**写了四遍**，
   * 中止与打开项目还各自带着实现——命令面板再加一个入口就是第五份。
   * 现在按钮、快捷键、命令面板拿到的是同一个函数。
   */
  /**
   * 文件面板（`feat/远端文件` · 批 2，2026-08-17）。
   *
   * **它只有一份**，长在右侧坞里。此前它是 `view === "files"` 那一整屏——
   * 于是看文件的时候对话没了，而看图的真实场景恰恰是
   * 「模型刚跑完，我想边看图边说下一步」。
   *
   * 侧栏那个「文件」入口现在**打开坞**，不再切屏。
   * 留着两个入口指向同一个东西，就是「两处长得一样的东西，等于没有判据」。
   */
  /**
   * 开坞并切到文件那一格。**与 `点开房客` 不同：它永远是「开」，不是「切换」**——
   * 从产出栏点一个文件名，人的意图是「给我看这个」，绝不会是「把面板关掉」。
   */
  const 点开文件面板 = useCallback(() => {
    // 设置栏开着时这一列归设置——不先让它让开，坞就只在状态里开着（2026-09-16）
    坞上位()
    setRightDockTenant("files")
    setRightDockOpen(true)
  }, [])

  /**
   * 文件面板的身份（批 3）。**换机器就换一份**——
   * `key` 变了组件重新挂载，上一台机器的路径与预览一起清空。
   * 留着比空着更坏：屏幕上是 gs191 的路径，内容却是本机的。
   */
  /** 单文件下载也归统一任务，生命周期、进度和重试由宿主队列负责。 */
  const 下载 = useCallback((path: string) => {
    if (!文件所在) return
    void client.get("startFileDownloadBatch", { connectionId: 文件所在.connectionId, path }).catch(fail)
  }, [client, 文件所在, fail])

  /**
   * 传完一次就让树重读一遍。**不这么做的话，屏幕上说「传好了」而树里没有它**
   * ——那正是「看起来一切正常」的反面（2026-08-17 e2e 撞出来的）。
   */
  const [刷新令牌, 设刷新令牌] = useState(0)
  // File writes can finish while the tree is already open. Refresh once the turn settles.
  useEffect(() => {
    if (!busy && artifacts && rightDockOpen && rightDockTenant === "files" && !文件所在)
      设刷新令牌(n => n + 1)
  }, [busy, artifacts, rightDockOpen, rightDockTenant, 文件所在])
  const 目录批次完成 = useCallback(() => 设刷新令牌(n => n + 1), [])
  const 确认上传 = useCallback((owner: NonNullable<typeof 文件所在>, target: string, files: string[], folders: string[] = []) => {
    const sources = [...files, ...folders]
    if (!sources.length) return
    setConfirming({
      title: t("上传到服务器"),
      detail: <TransferConfirmationDetails sources={sources} server={owner.label} target={target} folderCount={folders.length} />,
      confirmLabel: t("开始上传"), confirmVariant: "primary",
      onConfirm: () => {
        const common = { connectionId: owner.connectionId, targetParent: target }
        if (files.length) void client.get("startFileUploadBatch", { ...common, sources: files }).then(目录批次完成).catch(fail)
        for (const source of folders) {
          void client.get("startDirectoryTransfer", { ...common, direction: "upload", source }).then(目录批次完成).catch(fail)
        }
      },
    })
  }, [client, 目录批次完成, fail])
  const 上传 = useCallback(async (dir: string) => {
    if (!文件所在) return
    const owner = { ...文件所在 }
    try { const sources = await 挑文件("any"); if (sources.length) 确认上传(owner, dir || owner.cwd, sources) }
    catch (error) { fail(error) }
  }, [文件所在, 确认上传])
  const 上传文件夹 = useCallback(async (path: string) => {
    if (!文件所在) return
    const owner = { ...文件所在 }
    try {
      const source = await client.pickDirectory()
      if (source) 确认上传(owner, path || owner.cwd, [], [source])
    } catch (error) { fail(error) }
  }, [client, 文件所在, 确认上传, fail])
  const 确认下载 = useCallback(async (source: string, folder: boolean) => {
    if (!文件所在) return
    const { connectionId, label } = 文件所在
    const show = (destination: string) => {
      setConfirming({
        title: folder ? t("下载文件夹") : t("下载文件"),
        detail: <DownloadConfirmationDetails server={label} source={source} target={destination} />,
        safety: folder ? t("保留目录层级，服务器上的文件夹和文件不会被删除。") : t("服务器上的文件会保留，同名文件由你决定如何处理。"),
        confirmLabel: t("开始传输"), confirmVariant: "primary",
        altLabel: t("选择其他目录…"),
        onAlt: () => { void client.pickDirectory(destination).then(path => show(path || destination)).catch(fail) },
        onConfirm: () => {
          const request = folder
            ? client.get("startDirectoryTransfer", { connectionId, direction: "download", source, targetParent: destination })
            : client.get("startFileDownloadBatch", { connectionId, path: source, targetParent: destination })
          void request.then(目录批次完成).catch(fail)
        },
      })
    }
    try { show((await client.get<{ path: string }>("getDownloadDir", {})).path) }
    catch (error) { fail(error) }
  }, [client, 文件所在, 目录批次完成, fail])

  /**
   * **切回这个窗口就重读一遍文件树**（2026-08-19，作者报的）。
   *
   * 作者：*「我在挪动文件进去之后文件tree没有更新。」*
   *
   * ## 为什么此前不会更新
   *
   * 那个令牌只在**我们自己动手**时才 +1（传完、上传、删除）。
   * 在 Finder 里把文件挪进去，**没有任何东西会告诉界面**——
   * 于是屏幕上那棵树与磁盘上那个目录，从那一刻起就是两回事了。
   *
   * ## 为什么是「切回窗口」，不是文件监视器
   *
   * 监视器要递归盯住整个工作区。科研目录里动辄几十万个文件
   * （一个 `data/raw` 就够），而**盯住它们的收益只发生在你回到这个窗口的那一刻**——
   * 在别处改文件时没人在看那棵树。
   *
   * 「切回来」恰好就是那一刻，而且它是**免费**的：一个 `focus` 事件。
   *
   * ## 它现在敢这么做，是因为刷新不再重挂整棵树
   *
   * 令牌此前拌在树根的 `key` 里，一变就整棵重挂、**展开的目录全部塌回去**。
   * 那样按 focus 刷新会变成「每次切回来树都收起来」，比不刷新更烦人。
   * 改成逐层重读之后（见 `files.tsx` 的 `DirNode`），这一条才成立。
   *
   * **坞关着时 `FilesView` 根本没挂载**，所以这里不必判断——没人读，就没有开销。
   */
  useEffect(() => {
    const 回来了 = () => 设刷新令牌((n) => n + 1)
    window.addEventListener("focus", 回来了)
    return () => window.removeEventListener("focus", 回来了)
  }, [])

  /**
   * 删一个文件（批 5，2026-08-17）。
   *
   * **确认框把你需要为之负责的事实摆全**（作者：*「自己要为自己的数据负责」*）：
   * 哪台机器、**完整绝对路径**（不是相对的 `out/`——那句话在两台机器上
   * 可以指两个地方）、以及**删了还回不回得来**。
   */
  /**
   * 删一个目录（2026-08-18）。
   *
   * **先数清楚再问**：作者定的是*「自己要为自己的数据负责」*，
   * 而负责的前提是**知道自己要删掉什么**——一个只写着 `out/` 的确认框
   * 给不了这个。数不完就如实说「至少这么多」。
   */
  const 删一个目录 = useCallback(
    (path: string, done?: () => void) => {
      const 远端的 = 文件所在
      const 去哪 = 远端的
        ? { connectionId: 远端的.connectionId, path }
        : projectId
          ? { projectId, path }
          : undefined
      if (!去哪) return
      client
        .get<{ files: number; bytes: number; counted: "complete" | "partial" }>("pathInfo", 去哪)
        .then((info) => {
          const 多少 =
            info.counted === "partial"
              ? tf("**至少** {0} 个文件（还没数完）", info.files)
              : tf("{0} 个文件", info.files)
          setConfirming({
            title: 远端的 ? t("永久删除这个目录？") : t("把这个目录移到废纸篓？"),
            detail: tf("{0}：{1}　—　{2}", 远端的?.label ?? t("本机"), path, 多少),
            safety: 远端的
              ? tf("{0} 上没有废纸篓，删了找不回来。", 远端的.label)
              : t("可以从废纸篓找回来。"),
            confirmLabel: 远端的 ? t("永久删除") : t("移到废纸篓"),
            onConfirm: () => {
              client
                .get<{ trashed: boolean }>("deletePath", 去哪)
                .then(() => {
                  // 删掉的目录里可能就有正在预览的那个
                  // 删的是目录时只清它**底下**的预览（`out` 不该连带 `out2/x.png`）——2026-08-23 审查抓的
                  const selected = filePath && !远端的 && currentWorkspace ? relativeFilePath(currentWorkspace, absoluteFilePath(filePath, 当前工作区路径 ?? currentWorkspace)) : filePath
                  if (selected === path || selected?.startsWith(`${path.replace(/\/+$/, "")}/`)) {
                    setFilePath(undefined)
                    setFileContent(undefined)
                  }
                  设刷新令牌((n) => n + 1)
                  done?.()
                })
                .catch(fail)
            },
          })
        })
        .catch(fail)
    },
    [client, projectId, 文件所在, filePath, currentWorkspace, 当前工作区路径],
  )

  const 删一个 = useCallback(
    (path: string, done?: () => void, fromResult = false) => {
      const 远端的 = 文件所在
      const 干 = () => {
        const 去哪删 = 远端的
          ? { connectionId: 远端的.connectionId, path }
          : projectId
            ? { projectId, path }
            : undefined
        if (!去哪删) return
        client
          .get<{ trashed: boolean }>("deletePath", 去哪删)
          .then(() => {
            /**
             * **正在预览的那个被删了，预览要清空并说一句。**
             * 留着一张已经不存在的图，是这个项目最不能忍的
             * 那种「看起来一切正常」。
             */
            const selected = filePath && !远端的 && currentWorkspace ? relativeFilePath(currentWorkspace, absoluteFilePath(filePath, 当前工作区路径 ?? currentWorkspace)) : filePath
            if (selected === path) {
              setFilePath(undefined)
              setFileContent(undefined)
            }
            设刷新令牌((n) => n + 1)
            done?.()
          })
          .catch(fail)
      }
      setConfirming({
        title: 远端的 ? t("永久删除这个文件？") : t("把这个文件移到废纸篓？"),
        detail: (fromResult ? t("这会删除文件坞中的源文件。") + "\n" : "") + tf("{0}：{1}", 远端的?.label ?? t("本机"), path),
        safety: 远端的
          ? tf("{0} 上没有废纸篓，删了找不回来。", 远端的.label)
          : t("可以从废纸篓找回来。"),
        confirmLabel: 远端的 ? t("永久删除") : t("移到废纸篓"),
        onConfirm: 干,
      })
    },
    [client, projectId, 文件所在, filePath, currentWorkspace, 当前工作区路径],
  )

  /**
   * 审阅那一屏的数据（2026-08-18）。**开着才拉**——
   * 没人在看的时候跑 `git diff` 是白烧一次子进程。
   */
  const [审阅, 设审阅] = useState<审阅数据 | undefined>(undefined)
  const 拉审阅 = useCallback(() => {
    if (!projectId) return
    client.get<审阅数据>("reviewChanges", { projectId }).then(设审阅).catch(fail)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, projectId])

  /**
   * **人刚刚亲手选的那个工作目录**（2026-08-19 作者要的：
   * *「应该立刻收纳入项目里面」*）。
   *
   * **它不是「当前活跃项目」**：应用一启动就有一个活跃项目（默认工作区），
   * 拿那个当判据的话，「项目」那一列会**永远存在**——
   * 第一版就是这么写的，十七条 e2e 当场红，含全部十张视觉基线。
   *
   * 作用域是**这个窗口、这一次**：它记的是「我刚点了那颗按钮」，
   * 不落盘。真在那个目录里说了话之后，它自己会从任务里长出来，
   * 这个值也就无关紧要了（侧栏那边会去重）。
   */
  const [刚选的工作区, 设刚选的工作区] = useState<string | undefined>(undefined)
  const enterServerProject = (server: {id:string; label:string}, path: string) =>
    enterHomeConversation(() => {
      回到初始画面()
      setActiveProjectId(undefined)
      设刚选的工作区(undefined)
      setHomeWorkspaceIntent({path, remote:{connectionId:server.id, label:server.label, cwd:path, projectPath:path}})
    })

  const enterHomeProject = (project?: ProjectSummary) => {
    return enterHomeConversation(() => {
      回到初始画面()
      setHomeWorkspaceIntent({ path: project?.workspace })
      设刚选的工作区(project?.workspace)
      setActiveProjectId(project?.projectId)
    })
  }

  // 两个入口共用选目录、注册项目与刷新列表；添加工作区不切换会话或清空草稿。
  async function chooseWorkspaceDirectory(selected?: string, rethrow = false): Promise<{ path: string; projectId: string } | null> {
    try {
      const path = selected ?? await client.pickDirectory(默认工作区?.path)
      if (!path) return null
      const project = await client.get<ResponseOf<"openProject">>("openProject", { workspace: path })
      if (rethrow) setProjects(await client.get<ProjectSummary[]>('listProjects', {}))
      else await loadProjects(client)
      // 使用项目登记的路径，避免同一文件夹的不同入口与移除时的路径不一致。
      return { path: project.workspace, projectId: project.projectId }
    } catch (error) { if (rethrow) throw error; fail(error); return null }
  }

  const remoteRoot = 文件所在?.projectPath ?? 文件所在?.cwd
  const 文件面板身份 = 文件所在 ? `远端:${文件所在.connectionId}:${remoteRoot}` : `本机:${projectId ?? ""}:${当前工作区路径 ?? currentWorkspace ?? ""}`

  /**
   * **这棵树的记忆**（2026-08-21）：展开过哪些目录、选中的是哪个文件，按身份记在 localStorage，
   * 切走再切回来照样在（此前树靠 key 重挂，一切换全塌）。读回来经过清洗；写是防抖的。
   */
  const 树根 = remoteRoot ?? ""
  // 追加到当前会话的草稿末尾。工作目录外的文件使用绝对路径文本。
  const 插进输入框 = useCallback(
    (text: string) => {
      if (!sessionId) return
      const 旧 = draftOf(sessionId)
      setDraft(sessionId, 旧 && !/\s$/.test(旧) ? `${旧} ${text} ` : `${旧}${text} `)
    },
    [sessionId],
  )
  const legacyMemoryIdentity = !文件所在 && projectId && normalizeFilePath(当前工作区路径 ?? currentWorkspace ?? "") === normalizeFilePath(currentWorkspace ?? "") ? `本机:${projectId}` : undefined
  const readPanelMemory = useCallback(() => 读记忆(文件面板身份, 树根, localStorage, legacyMemoryIdentity), [文件面板身份, 树根, legacyMemoryIdentity])
  const [ownedTreeMemory, setOwnedTreeMemory] = useState(() => ({ identity: 文件面板身份, memory: readPanelMemory() }))
  const 树记忆 = ownedTreeMemory.identity === 文件面板身份 ? ownedTreeMemory.memory : readPanelMemory()
  const 设树记忆 = useCallback((update: FilesMemory | ((previous: FilesMemory) => FilesMemory)) => {
    setOwnedTreeMemory(previous => {
      const memory = previous.identity === 文件面板身份 ? previous.memory : readPanelMemory()
      const next = typeof update === "function" ? update(memory) : update
      return previous.identity === 文件面板身份 && next === memory ? previous : { identity: 文件面板身份, memory: next }
    })
  }, [文件面板身份, readPanelMemory])
  const 树记忆身份 = useRef(文件面板身份)
  useEffect(() => {
    if (树记忆身份.current === 文件面板身份) return
    const 票 = ++读票.current
    树记忆身份.current = 文件面板身份
    setFilePreviewOpen(true)
    const m = readPanelMemory()
    设树记忆(m)
    // 选中的那个文件也跟着回来——**没有就清掉**，不把上一棵树的文件留在预览里。
    // **不经 `openFile`**（2026-08-23 审查抓的：它第一句是「点开文件面板」——切会话会擅自把坞弹出来、房客换成文件）
    if (m.selected) {
      setFilePath(m.selected)
      setFileContent(undefined)
      const 去哪读 = 文件所在 ? { connectionId: 文件所在.connectionId, path: m.selected } : sessionId ? { sessionId, path: m.selected } : projectId ? { projectId, path: m.selected } : undefined
      if (去哪读) {
        client.get<FileContent>(isAbsoluteFilePath(m.selected) ? "readBrowserFile" : "readFile", 去哪读)
          .then((c) => { if (票 === 读票.current) setFileContent(c) })
          .catch(error => { if (票 === 读票.current) fail(error) })
      }
    } else {
      setFilePath(undefined)
      setFileContent(undefined)
    }
  }, [文件面板身份, 树根, client, projectId, sessionId, 文件所在, readPanelMemory, 设树记忆])
  useEffect(() => {
    记记忆(文件面板身份, 树记忆, 树根)
  }, [文件面板身份, 树记忆, 树根])
  // 选中的文件变了就记下（只记相对路径，绝对的是远端那条线的事）
  const rememberedSelectionOwner = useRef(文件面板身份)
  useEffect(() => {
    if (rememberedSelectionOwner.current !== 文件面板身份) { rememberedSelectionOwner.current = 文件面板身份; return }
    设树记忆((前) => (前.selected === filePath ? 前 : filePath ? { ...前, selected: filePath } : (({ selected: _, ...rest }) => rest)(前)))
  }, [filePath, 文件面板身份, 设树记忆])

  const browserOwner = useMemo(() => 文件所在 ? { connectionId: 文件所在.connectionId } : sessionId ? { sessionId } : projectId ? { projectId } : undefined, [文件所在?.connectionId, sessionId, projectId])
  const followEditorRun = useRef<((redraw: boolean) => void) | null>(null)
  const codeEditor = useMemo(() => createEditorClient(client, (scope, redraw) => {
    if (scope.key === editorScopeRef.current?.key) followEditorRun.current?.(redraw)
  }), [client])
  useEffect(() => watchDrafts(codeEditor, message => fail(message)), [codeEditor])
  const scriptEditRequests = useStore(codeEditor.$editRequests)
  const appliedScriptEdits = useStore(codeEditor.$appliedEdits)
  const editorScope: EditorScope | undefined = browserOwner ? {
    key: JSON.stringify([sessionId, projectId, 文件所在?.connectionId, 文件所在?.cwd, 当前工作区路径 ?? currentWorkspace]),
    owner: browserOwner, sessionId, kind: session?.kind,
    label: 文件所在?.label ?? t("本机"), cwd: 文件所在 ? 文件所在.cwd : 当前工作区路径,
  } : undefined
  const literature = useLiteratureHandoff(codeEditor, editorScope, session?.title,
    session?.remote?.label ?? projects.find(row => row.projectId === session?.projectId)?.name ?? t("本机"),
    editing, !!session?.remote, 笔记本cells, () => showCodeEditor(),
    busy || 笔记本在跑 || 跑着的会话.size > 0 || 笔记本cells.at(-1)?.status === 'running',
    item => {
      if (!sessionId || !editorScope) throw Error(t("目标会话已变化，请重新确认"))
      // A paper explicitly sent back from the library must not displace an open script.
      if (editing && !layout.active) applyLayout(layout.layout)
      showWorkbench()
      setView('conversation')
      openLibraryPage({ sessionId, scope: pdfReadingScope }, item)
    },
    { session: sessionId, provider: 状态栏模型?.provider, model: 状态栏模型?.model, directory: providers })
  useLayoutEffect(() => {
    if (pinnedScope && pinnedScope !== editorScope?.key) $pinnedEditorScope.set(undefined)
  }, [pinnedScope, editorScope?.key])
  const editorScopeRef = useRef(editorScope); editorScopeRef.current = editorScope
  useEffect(() => {
    if (editorScope?.kind !== 'native') return
    return watchChatEdits(codeEditor, editorScope.key, 主槽.$items, message => {
      if (editorScopeRef.current?.key === editorScope.key) fail(message)
    })
  }, [codeEditor, editorScope?.key, editorScope?.kind, 主槽.$items])
  const editorReturnTenant = useRef<import('./state/right-dock.js').坞房客>('files')
  // Opening a script or pinning an excerpt must leave the adjacent reader mounted.
  const showCodeEditor = () => {
    if (layout.active && editorScope) {
      $pinnedEditorScope.set(editorScope.key)
      if ($rightDockOpen.get()) return
    }
    if ($rightDockTenant.get() !== 'code') editorReturnTenant.current = $rightDockTenant.get()
    坞上位(); setRightDockTenant('code'); setRightDockOpen(true)
  }
  const hideEditor = (keepTool: boolean) => {
    codeEditor.closeEditReview()
    if (keepTool && $rightDockTenant.get() !== 'code') {
      $pinnedEditorScope.set(undefined)
      return
    }
    setRightDockOpen(false)
    setRightDockTenant(editorReturnTenant.current)
  }
  const closeCodeEditor = () => hideEditor(layout.active)
  const closeTool = () => {
    if (editing) {
      if (layout.active) editorReturnTenant.current = rightDockTenant
      setRightDockTenant('code')
    } else setRightDockOpen(false)
  }
  const ensureScript = () => {
    if (editorScope && !codeEditor.current(editorScope.key)) codeEditor.openSource(editorScope, crypto.randomUUID(), '', 'python')
  }
  const applyLayout = (next: typeof layout.layout) => {
    if (editing && editorScope) $pinnedEditorScope.set(editorScope.key)
    layout.change(next)
  }
  const arrangeSession = (action: LayoutAction) => {
    if (!editorScope) return
    if (action === 'chat' || action === 'reset') {
      layout.change(action === 'reset' ? undefined : layout.layout)
      if (editing) codeEditor.closeEditReview()
      setRightDockOpen(false)
      if (rightDockTenant === 'code') setRightDockTenant(editorReturnTenant.current)
      setSidebarCollapsed(action === 'chat')
      return
    }
    applyLayout(layout.layout)
    if (action === 'sidebar') { toggleSidebar(); return }
    if (action === 'editor' && editing) { hideEditor(true); return }
    const hasPanel = rightDockOpen && rightDockTenant !== 'code'
    if ((action === 'literature' && hasPanel && rightDockTenant === 'literature') ||
        (action === 'panel' && hasPanel && rightDockTenant !== 'literature')) {
      closeTool()
      return
    }
    if (action === 'both' || action === 'editor') {
      ensureScript()
      $pinnedEditorScope.set(editorScope.key)
    }
    if (action === 'editor') {
      if (!hasPanel) {
        if (rightDockTenant !== 'code') editorReturnTenant.current = rightDockTenant
        setRightDockTenant('code')
      }
    } else setRightDockTenant(action === 'panel' ? 'files' : 'literature')
    setRightDockOpen(true)
  }
  const toggleIDE = () => {
    if (!editorScope) return
    if (floatingTool) { setRightDockTenant('code'); return }
    if (editing) { closeCodeEditor(); return }
    showWorkbench()
    ensureScript()
    showCodeEditor()
  }
  useEffect(() => {
    if (!editorScope) return
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey ||
          !(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== 'l' ||
          (event.target as Element)?.closest?.('.term-host, [role="dialog"]') || document.querySelector('[aria-modal="true"]')) return
      event.preventDefault()
      toggleIDE()
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [editorScope?.key, editing, floatingTool, layout.active])
  const resultOutputs = useMemo(()=>outputIndex(笔记本cells),[笔记本cells])
  const cellIndex = useMemo(()=>new Map(笔记本cells.map(cell=>[cell.id,cell])),[笔记本cells])
  const latestCell = useMemo(()=>{
    const map=new Map<string,string>()
    for(const cell of 笔记本cells)if(cell.language)map.set(cell.language,cell.id)
    return map
  },[笔记本cells])
  const steps = artifacts?.analysisSteps ?? []
  const scriptTools = new Set(steps.flatMap(s=>s.tool ? [s.tool] : []))
  const results: ResultLinks | undefined = editorScope?.kind==='native' && sessionId ? {
    scope:editorScope,store:codeEditor,outputs:resultOutputs,editing,
    conversation: !文件所在 || 文件所在.projectPath ? {
      steps,
      tools:reply=>analysisTools(主槽.$items.get(),reply,scriptTools),
      read:path => 读产物(文件所在?.projectPath ? absoluteFilePath(path, 文件所在.projectPath) : path),
      active:()=>editorScopeRef.current?.key===editorScope.key && !$回合进行中.get(),
      refresh:async()=>{
        if ($activeSessionId.get()!==sessionId) return []
        await loadArtifacts(client,sessionId)
        return $activeSessionId.get()===sessionId ? $artifacts.get()?.analysisSteps ?? [] : []
      },
      interpret:async execution=>{
        await client.get("interpretAnalysis",{sessionId,execution})
        if ($activeSessionId.get()===sessionId) await loadArtifacts(client,sessionId)
      },
      report:async()=>{
        const {path}=await client.get<{path:string}>("generateAnalysisReport",{sessionId})
        if ($activeSessionId.get()===sessionId && editorScopeRef.current?.key===editorScope.key) {
          目录批次完成()
          openBrowserFile(文件所在 ? path : absoluteFilePath(path,browserProjectPath))
        }
      },
    } : undefined,
    projectKey:文件所在?.cwd || 当前工作区路径 ? JSON.stringify([文件所在?.connectionId??null,文件所在?.cwd??当前工作区路径]) : undefined,
    cells:笔记本cells,cellIndex,
    insertNote:text=>{
      const draft=draftOf(sessionId)
      if(editorScopeRef.current?.key!==editorScope.key || $plotAttachments.get()[sessionId] || /<!-- dawn-(?:run|script-edit):/.test(draft))return false
      setDraft(sessionId,[draft,text].filter(Boolean).join('\n\n'))
      return true
    },
    reveal:id=>设跳到({sessionId,itemId:id,nth:0,词们:[],起:Date.now()}),
    executed:(replyId,language,code)=>executedInTurn(主槽.$items.get(),cellIndex,replyId,language,code),
    runBlock:async(source,language,code)=>{
      if(editorScopeRef.current?.key!==editorScope.key)return
      try {
        const id=codeEditor.openSource(editorScope,source,code,language,false)
        const doc=codeEditor.$documents.get()[id]
        if(!doc || doc.text!==code) throw new Error(t("此代码已修改，请打开草稿运行"))
        await codeEditor.run(id)
      }catch(e){if(editorScopeRef.current?.key===editorScope.key)fail(e)}
    },
    current:cell=>editorScopeRef.current?.key===editorScope.key &&
      !!cell.language && (笔记本cells===$笔记本cells.get() ? latestCell.get(cell.language) :
        $笔记本cells.get().findLast(c=>c.language===cell.language)?.id)===cell.id,
    show:()=>{followEditorScript(codeEditor,editorScope.key);showCodeEditor()},
    ask:(cell,id,mode)=>{
      if(editorScopeRef.current?.key!==editorScope.key || resultOutputs.get(id)!==cell)return
      try {
        const draft=draftOf(sessionId)
        if($plotAttachments.get()[sessionId] || /<!-- dawn-(?:run|script-edit):/.test(draft)) throw new Error(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
        const isPlot = cell.outputs.some(o => o.id === id && isKernelPlotOutput(o))
        const {image,text,documentId}=resultDraft(codeEditor,editorScope,cell,id,isPlot ? 'redraw' : mode)
        if(documentId){codeEditor.activate(editorScope.key,documentId);if(editing)showCodeEditor()}
        if (isPlot) {
          const run = codeEditor.$runs.get().find(r => r.cellId === cell.id && codeEditor.$documents.get()[r.id]?.scope.key === editorScope.key)
          const label = run?.label.split(/[\\/]/).pop() || tf("执行 {0} 的绘图代码", cell.n)
          const plots = cell.outputs.filter(isKernelPlotOutput)
          const caption = plots.length === 1 ? label : tf("第 {0} 张图 · {1}", plots.findIndex(o => o.id === id)+1, label)
          const question = resultDraft(codeEditor,editorScope,cell,id,'explain').text
          setPlotAttachment(sessionId, { kind:'plot', label: caption,
            action:t("解释这张图"), preview:cell.code, previewIsCode:true, context:text, question,
            ...(image ? {image:{...image, 名:t("当前图形"), 预览:`data:${image.mimeType};base64,${image.data}`}} : {}) })
        } else 退回输入框(sessionId,[{text,images:[]}])
        focusQuotedComposer('main.main textarea.composer-field',sessionId,()=>$activeSessionId.get()===sessionId,draft.length)
      }catch(e){fail(e)}
    }
  } : undefined
  const codeEditing = editorScope ? {
    results,
    editReply: (replyId: string) => {
      const items = 主槽.$items.get()
      const pending = scriptEditForReply(scriptEditRequests, items, editorScope.key, replyId)
      if (pending) return { status: 'pending' as const, requestId: pending.id }
      const applied = scriptEditForReply(appliedScriptEdits, items, editorScope.key, replyId)
      if (applied) return { status: 'applied' as const, requestId: applied.id }
      return scriptEditReplyHasContext(items, replyId) ? { status: 'expired' as const } : undefined
    },
    reviewCode: ({ requestId, code, language }: { requestId: string; code: string; language: string }) => {
      if (editorScopeRef.current?.key !== editorScope.key) return
      try { codeEditor.reviewEdit(requestId, editorScope.key, code, language); followEditorScript(codeEditor, editorScope.key); showCodeEditor() }
      catch (error) { fail(error) }
    },
    returnToScript: (requestId: string) => {
      if (editorScopeRef.current?.key !== editorScope.key) return
      try { codeEditor.returnToEditedDocument(requestId, editorScope.key); followEditorScript(codeEditor, editorScope.key); showCodeEditor() }
      catch (error) { fail(error) }
    },
    openCode: ({ code, language, source }: { code: string; language: string; source: string }) => {
      if (editorScopeRef.current?.key !== editorScope.key) return
      codeEditor.openSource(editorScope, source, code, language); followEditorScript(codeEditor, editorScope.key); showCodeEditor()
    },
    openFile: (path: string) => {
      const scope = editorScope
      void openEditorFile(codeEditor, scope, path, () => editorScopeRef.current?.key === scope.key).then(opened => {
        if (opened) showCodeEditor()
      }).catch(fail)
    },
  } : undefined
  useEffect(() => {
    if ($rightDockTenant.get() === 'code' && (!editorScope || !codeEditor.current(editorScope.key))) {
      setRightDockOpen(false); setRightDockTenant(editorReturnTenant.current)
    }
  }, [editorScope?.key, codeEditor])
  const loadBrowserDirectory = useCallback(async (path: string): Promise<BrowserDirectory> => {
    if (!browserOwner) throw new Error(t("还没有选中项目"))
    return client.get<BrowserDirectory>("browseDirectory", { ...browserOwner, path, ...(文件所在 ? { initialPath: remoteRoot } : {}) })
  }, [client, browserOwner, remoteRoot])
  const readBrowserFile = useCallback(async (path: string) => {
    if (!browserOwner) throw new Error(t("还没有选中项目"))
    return client.get<FileContent>("readBrowserFile", { ...browserOwner, ...(browserOwner.connectionId?{previewSessionId:sessionId}:{}), path })
  }, [client, browserOwner,sessionId])
  const browserNavigation = useDirectoryNavigation({
    identity: 文件面板身份,
    enabled: ready && !currentIssue && rightDockOpen && rightDockTenant === "files" && !!browserOwner,
    initialPath: 树记忆.directory ?? 树根,
    homePath: 树根,
    readDirectory: loadBrowserDirectory,
    onDirectory: path => 设树记忆(memory => ({ ...memory, directory: path })),
  })
  // A deliberate selection supersedes a remembered browsing location, even
  // when the same folder was previously visited from a different session.
  useEffect(() => {
    if (!revealProject) return
    if (sessionId !== revealProject.owner) { setRevealProject(undefined); return }
    if (文件所在?.projectPath !== revealProject.path || browserNavigation.busy) return
    setRevealProject(undefined)
    if (browserNavigation.directory?.path !== revealProject.path) void browserNavigation.navigate(revealProject.path)
  }, [revealProject, sessionId, 文件所在?.projectPath, browserNavigation])
  const browserProjectPath = browserNavigation.directory?.projectPath ?? remoteRoot ?? 当前工作区路径 ?? currentWorkspace ?? ""
  const ownerWorkspacePath = 当前工作区路径 ?? currentWorkspace ?? ""
  const pdfReadingScope = `${文件所在?.connectionId ?? 'local'}:${ownerWorkspacePath}`
  const pdfReadingScopeRef = useRef(pdfReadingScope)
  pdfReadingScopeRef.current = pdfReadingScope
  const 行路径 = useCallback((path: string) => fileRowPaths(path, browserProjectPath, 文件所在?.cwd),
    [browserProjectPath, 文件所在?.cwd])
  const 切展开 = useCallback((path: string, open: boolean) => 设树记忆(memory => ({ ...memory, expanded: toggleExpandedFiles(memory.expanded, path, open, browserProjectPath) })), [设树记忆, browserProjectPath])
  const 展开集合 = useMemo(() => new Set(树记忆.expanded.map(path => 文件所在 || !browserProjectPath ? path : absoluteFilePath(path, browserProjectPath))), [树记忆.expanded, 文件所在, browserProjectPath])
  const selectedBrowserPath = 树记忆身份.current === 文件面板身份 && filePath ? absoluteFilePath(filePath, browserProjectPath) : undefined
  // Update a visible generated document in place. Never reopen a closed preview or
  // replace the content of a file selected while this read was in flight.
  useEffect(() => {
    if (!rightDockOpen || rightDockTenant !== "files" || !filePreviewOpen || 文件所在 ||
        !selectedBrowserPath || !filePath || !/^(README\.md|results\/reports\/[^/]+\.md)$/.test(filePath)) return
    let active = true
    const ticket = 读票.current
    const timer = setTimeout(() => {
      void readBrowserFile(selectedBrowserPath).then(next => {
        if (!active || ticket !== 读票.current || next.kind !== "text") return
        setFileContent(old => old?.kind === "text" && old.text !== next.text ? next : old)
      }).catch(() => { /* A transient read failure leaves the previous preview visible. */ })
    }, 150)
    return () => { active = false; clearTimeout(timer) }
  }, [刷新令牌, artifacts, filePath, selectedBrowserPath, readBrowserFile, rightDockOpen, rightDockTenant, filePreviewOpen, 文件所在])
  // Manual refresh keeps the previous preview visible while reading. Opening
  // another file or closing the preview invalidates the pending response.
  const loadBrowserPreview = async (path: string) => {
    const ticket = ++读票.current
    try {
      const content = await readBrowserFile(path)
      if (ticket === 读票.current) setFileContent(content)
    } catch (error) {
      if (ticket === 读票.current) fail(error)
    }
  }
  const openBrowserFile = (path: string) => {
    点开文件面板()
    setFilePreviewOpen(true)
    setFilePath(文件所在 ? path : relativeFilePath(browserProjectPath, path) ?? path)
    setFileContent(undefined)
    void loadBrowserPreview(path)
  }
  const browserSearch = useCallback(async (query: string, path: string) => {
    if (!browserOwner) throw new Error(t("还没有选中项目"))
    return client.get<SearchResult>("searchBrowserFiles", { ...browserOwner, path, query })
  }, [client, browserOwner])
  const openBrowserExternally = 文件所在 ? undefined : (path: string) => {
    if (!browserOwner) return
    void client.get<{ problem?: string }>("openBrowserFile", { ...browserOwner, path }).then(result => { if (result.problem) fail(new Error(result.problem)) }).catch(fail)
  }
  const browserWorkspaceRelative = (path: string) => browserWorkspacePath(browserProjectPath, ownerWorkspacePath, currentWorkspace ?? "", path)
  const browserCanModify = (path: string) => !currentIssue && (!!文件所在 || (!!projectId && browserWorkspaceRelative(path) !== undefined))
  const resultLocations = useResultLocations(JSON.stringify([sessionId, 文件面板身份]), browserProjectPath, artifacts)
  const artifactFocus = useMemo(() => {
    if (!产物焦点 || 产物焦点.sessionId !== sessionId) return undefined
    const { path, nonce, turn } = 产物焦点
    return {
      path: resultLocations.resolve(path), nonce,
      turn: turn && { ...turn, paths: [...new Set(turn.paths.map(resultLocations.resolve))] },
    }
  }, [产物焦点, sessionId, resultLocations.resolve])
  const resultPreviews = useMemo(()=>({
    open:rightDockOpen && rightDockTenant==="artifacts" && !设置栏开着,
    load:读产物缩略, display:resultLocations.display,
  }),[rightDockOpen,rightDockTenant,设置栏开着,读产物缩略,resultLocations.display])
  const afterRemoval = (path:string, done?:()=>void) => {
    resultLocations.record(path)
    const copied = $fileClipboard.get()
    if (copied?.scope === 文件面板身份 && relativeFilePath(path, copied.item.path) !== undefined) $fileClipboard.set(undefined)
    if ($activeSessionId.get() === sessionId && 树记忆身份.current === 文件面板身份) {
      done?.()
      void 重拉产物()
    }
  }
  const deleteBrowserFile = (path: string, done?:()=>void) => {
    const target = 文件所在 ? path : browserWorkspaceRelative(path)
    if (target) 删一个(target, () => afterRemoval(path,done), !!done)
  }
  const deleteBrowserDirectory = (path: string) => {
    const target = 文件所在 ? path : browserWorkspaceRelative(path)
    if (target) 删一个目录(target, () => afterRemoval(path))
  }

  // Use the same resolved project root as the tree, including symlinked workspaces.
  const latestReplyId = useStore($latestReplyId)
  const fileTurn = useMemo(() => {
    if (busy || 文件所在 || !artifacts || !latestReplyId || !session || !browserProjectPath) return
    const result = 本轮产物($items.get(), latestReplyId, artifacts, session.kind)
    if (result.kind !== "some") return
    const files = new Map<string, import("../protocol/entities.js").TurnChange | "new">()
    for (const entry of result.artifacts) {
      const file = resultLocations.display(entry)
      if (file.exists !== false) files.set(absoluteFilePath(file.path, browserProjectPath), "new")
    }
    for (const change of result.changes ?? []) files.set(absoluteFilePath(change.path, browserProjectPath), change)
    return { files, review: turnReview }
  }, [busy, 文件所在, latestReplyId, session, artifacts, browserProjectPath, turnReview, resultLocations.display])

  /**
   * 文件那一片**只有一份实现，两个摆法**（2026-08-19）。
   *
   * 坞窄的时候上下摞（树在上、预览在下）；**拉宽之后横着分两栏——
   * 左树、右预览**（08-19 先照 Codex 截图做成左预览右树，08-20 作者改成
   * 左树右预览；两边理由在 `styles.css` 的 `.files-wide`）。
   *
   * ## 为什么**不**做成主区那一屏（我先做错了一版）
   *
   * 作者先选了「主区开一屏」，做出来之后当场否掉：
   * *「其实我们不能在主区放图啊，我们要放到旁边的文件区域的旁边，
   * 学习一下 codex。」* 而 e2e 也从另一头量到同一件事——
   * 图从 317px 只变成 312px，因为坞还占着 377px。
   * **两条都指向同一个结论：预览该长在树旁边，不该另开一屏。**
   *
   * 目录展开状态已按工作区和路径管理。只在身份变化时重挂，
   * 切换单双栏时保留阅读位置、搜索与 PDF 实例。
   */
  const chooseRemoteProject = (start: string, preview = false) => {
    if (文件所在 && sessionId) setProjectPicker({
      ...文件所在, sessionId, start: start || 文件所在.cwd, preview,
      ...(session?.kind === "acp" ? { newSessionAgent: session.agentId } : {}),
    })
  }
  const saveRemoteProject = async (path: string, preview: boolean) => {
    if (!projectPicker) return
    const { sessionId, connectionId, label, cwd, projectPath, newSessionAgent } = projectPicker
    let owner = sessionId
    if (newSessionAgent) {
      // ACP maps a local shadow path to a fixed server directory at startup.
      const created = await startRemoteSession({ id: connectionId, label }, {agentId: newSessionAgent, remoteProjectPath: path})
      if (!created) throw new Error(t("未能创建远端会话，请检查服务器设置后重试"))
      owner = created
    } else {
      await client.get("setRemoteProject", { sessionId, connectionId, path, expectedCwd: cwd, expectedProject: projectPath ?? null })
    }
    setProjectPicker(undefined)
    if ($activeSessionId.get() !== owner) return
    setRevealProject({ owner, path })
    if (preview) setLayoutTarget({ remoteSessionId: owner, label })
    else note(tf("项目文件夹已设为 {0}", path))
  }
  const localLayoutProject = !文件所在 && projectId && projects.some(p => p.projectId === projectId && !p.temporary)
    && relativeFilePath(currentWorkspace ?? "", ownerWorkspacePath) === "" ? projectId : undefined
  const reportUnavailable = 文件所在 && !reportServerReady ? t("请先连接服务器")
    : 文件所在 && !文件所在.projectPath ? t("请先设置项目文件夹")
    : !sessionId || !results?.conversation ? t("请先打开原生 API 会话")
    : !文件所在 && !localLayoutProject ? t("请在本机科研项目中生成报告。")
    : !artifacts?.hasProjectAnalysis && !steps.length ? t("尚无可用的分析步骤") : undefined
  const currentBrowserSelection = useRef(selectedBrowserPath)
  currentBrowserSelection.current = selectedBrowserPath
  const manageBrowserEntry: import("./file-dock-actions.js").ManageEntry = async command => {
    if (!browserOwner || 树记忆身份.current !== 文件面板身份) throw new Error(t("还没有选中项目"))
    const changingPath = command.action === "move" || command.action === "rename"
    const inSource = (path: string) => relativeFilePath(command.source, absoluteFilePath(path, browserProjectPath))
    const updateScripts = changingPath ? codeEditor.prepareRelocation(文件所在?.connectionId, command.source) : undefined
    const result = await client.get<{ path?: string; cancelled?: boolean }>("manageBrowserEntry", {
      ...browserOwner, ...(文件所在 ? { remoteRoot: browserProjectPath } : {}), command,
    })
    const target = result.path
    if (!target) return result
    const relocate = (path: string) => {
      const suffix = inSource(path)
      return suffix === undefined ? path : suffix ? absoluteFilePath(suffix, target) : target
    }
    updateScripts?.(relocate)
    if (changingPath) {
      resultLocations.record(command.source,target)
      const copied = $fileClipboard.get()
      if (copied?.scope === 文件面板身份 && inSource(copied.item.path) !== undefined) $fileClipboard.set(undefined)
    }
    if (树记忆身份.current !== 文件面板身份) return result
    if (changingPath) {
      设树记忆(memory => ({ ...memory, expanded: memory.expanded.map(relocate) }))
      const selected = currentBrowserSelection.current
      if (selected && inSource(selected) !== undefined) {
        const next = relocate(selected)
        setFilePath(文件所在 ? next : relativeFilePath(browserProjectPath, next) ?? next)
        if (filePreviewOpen) void loadBrowserPreview(next)
      }
    }
    if ("directory" in command && command.directory !== browserNavigation.directory?.path) 切展开(command.directory, true)
    目录批次完成()
    if (sessionId && sessionId === $activeSessionId.get() && command.action !== "saveAs") void 重拉产物()
    return result
  }
  const resultFileActions = browserOwner && browserProjectPath ? {
    root: browserProjectPath, scope: 文件面板身份,
    machine: 文件所在?.label ?? t("本机"), remote: !!文件所在,
    manage: manageBrowserEntry, directory: loadBrowserDirectory, notify: note,
    insert: (path: string) => 插进输入框(行路径(path).插入),
    remove: 文件所在 || projectId ? deleteBrowserFile : undefined,
  } : undefined
  const 造文件面板 = (铺开: boolean) => (
    <CodeEditingContext.Provider value={codeEditing}>
      <FileTurnContext.Provider value={fileTurn}>
      <FilesView
        report={{
          scope: remoteReportScope ? JSON.stringify([sessionId,remoteReportScope]) : sessionId ?? projectId,
          unavailable: reportUnavailable,
          disabled: busy || !sessionId || session?.state === "exited" ||
            Boolean(sessionRecovery[sessionId]?.pending || sessionRecovery[sessionId]?.error),
        }}
        previewingReport={Boolean(selectedBrowserPath &&
          (文件所在?.projectPath ? relativeFilePath(文件所在.projectPath, selectedBrowserPath) : browserWorkspaceRelative(selectedBrowserPath)) === "results/reports/分析总报告.md" &&
          fileContent?.kind === "text" && fileContent.text.includes("<!-- dawn:analysis:start -->"))}
        previewOpen={filePreviewOpen && !!selectedBrowserPath}
        onRefreshPreview={loadBrowserPreview}
        onClosePreview={() => {
          ++读票.current
          setFilePreviewOpen(false)
          if (fileContent?.kind === "pdf") {
            // A closed PDF must release its source bytes and read the current
            // file on reopen, including when navigating from an old citation.
            setFileContent(undefined)
          }
        }}
        key={文件面板身份}
        铺开={铺开}
        {...(floatingTool || layout.active ? {} : rightDockWidth > workbenchLayout.dockDefault
          ? { onShrink: resetWorkbenchDock }
          : rightDockWidth < workbenchLayout.dockMax
            ? { onExpand: () => resizeWorkbench('dock', workbenchLayout.dockMax) }
            : {})}
        机器={currentServer?.label ?? 文件所在?.label ?? t("本机")}
        serverAddress={currentServer ? `${currentServer.username}@${currentServer.host}` : undefined}
        初始根={browserProjectPath}
        navigation={browserNavigation}
        canModifyPath={browserCanModify}
        onManage={browserOwner ? manageBrowserEntry : undefined}
        {...(文件所在
          ? {
              onDownload: 下载,
              onUpload: 上传,
              onUploadDirectory: 上传文件夹,
              onDownloadDirectory: (path: string) => void 确认下载(path, true),
              onDropDownload: 确认下载,
              /**
               * 拖进来（2026-08-18）。**拖到哪一行就传到哪个目录。**
               *
               * 拿不到本机路径的那些要**响亮说出来**：从浏览器里拖来的图、
               * 压缩包里的条目，`webUtils.getPathForFile` 给的是空串，
               * 而上传走的是 `localPath`——不说的话就是
               * 「看起来拖进去了，其实什么都没发生」。
               */
              onDropUpload: (dir: string, files: readonly File[], folders: readonly File[]) => {
                const regular = 拖进来的本机路径(files)
                const directories = 拖进来的本机路径(folders)
                const 没有 = regular.没有 + directories.没有
                if (没有 > 0) {
                  fail(new Error(tf("有 {0} 个拖进来的东西拿不到本机路径，没有传", 没有)))
                }
                确认上传(文件所在, dir || 文件所在.cwd, regular.有, directories.有)
              },
            }
          : {})}
        directoryTransfers={<TransferBatchesPanel client={client} onCompleted={目录批次完成} />}
        刷新令牌={刷新令牌}
        onDelete={deleteBrowserFile}
        onDeleteDir={deleteBrowserDirectory}
        进废纸篓={!文件所在}
        selected={selectedBrowserPath}
        展开={展开集合}
        onToggle={切展开}
        content={fileContent}
        loadDir={loadBrowserDirectory}
        readFile={readBrowserFile}
        search={browserSearch}
        路径={行路径}
        {...(sessionId ? { onInsert: 插进输入框 } : {})}
        onSelect={openBrowserFile}
        onOpenExternally={openBrowserExternally}
        onCreateFolder={browserOwner ? async (path, name) => {
          await client.get("createBrowserDirectory", { ...browserOwner, path, name })
          目录批次完成()
        } : undefined}
        workingDirectoryOnly={Boolean(文件所在 && !文件所在.projectPath)}
        onChooseProject={文件所在 && sessionId ? chooseRemoteProject : 当前任务 ? () => void 选工作目录(当前任务.taskId) : undefined}
        {...(remoteDraft ? { onInitLayout: () => setLayoutTarget({connectionId:remoteDraft.connectionId, path:remoteDraft.cwd, label:remoteDraft.label}) }
          : 文件所在 && sessionId
          ? { onInitLayout: () => 文件所在.projectPath
            ? setLayoutTarget({ remoteSessionId: sessionId, label: 文件所在.label })
            : chooseRemoteProject(browserNavigation.directory?.path ?? 文件所在.cwd, true) }
          : localLayoutProject ? { onInitLayout: () => setLayoutTarget({ projectId: localLayoutProject }) } : {})}
      />
      </FileTurnContext.Provider>
    </CodeEditingContext.Provider>
  )

  /**
   * 压缩一段的上下文（2026-09-27，spec §2.2）。**只此一处实现**：⌘K、仪表弹层「现在压缩」、输入框 `/compact` 都调它。
   * 被租约挡下时重取一次再发——与 `写进去` 同一个理由（机器睡一觉，续租的定时器冻住了）。
   */
  const 压缩 = useCallback(
    async (id: string, instructions?: string) => {
      const 发 = () => client.get("compactSession", { sessionId: id, ...(instructions ? { instructions } : {}) })
      try {
        await 发()
      } catch (e) {
        if (!(e instanceof Error && /租约/.test(e.message))) throw e
        await client.get("acquireLease", { sessionId: id, holder: "user" })
        await 发()
      }
    },
    [client],
  )

  /**
   * 回到这句之前（2026-09-27，spec §2）：预览 → 确认框 → 执行 → 原文放回这段会话的输入框。
   * 顺序与失败规矩在 `state/rewind.ts`（有单测）；这里只接线。转录的截断与通知由后端推快照，不在这里改。
   * 主区与坞里那段都走它——按 `sessionId` 绑，原文放回的是**那一段自己**的输入框。
   */
  /**
   * 「正在回退」按 `sessionId` 记在 `$回退中`（审查 Important）：`回退这一轮` 从预览起记上、做完 / 失败 / 没选就关框时抹掉，
   * 同一段连点两下只发一次预览。取消与 Escape 走 `onDismiss`；选了的那条路先调 `选了`，之后再来的 `没选` 被忽略。
   */
  const 开回退 = (sessionId: string, turnId: string, 这句: string) =>
    回退这一轮({
      会话: sessionId,
      这句,
      预览: () => client.get<回退预览>("previewRewind", { sessionId, turnId }),
      问: (内容, 选了, 没选) =>
        setConfirming({
          title: 内容.title,
          detail: <RewindDetail 内容={内容} />,
          safety: 内容.safety,
          confirmLabel: 内容.主.label,
          onConfirm: () => 选了(内容.主.做法),
          ...(内容.次 ? { altLabel: 内容.次.label, onAlt: () => 选了(内容.次!.做法) } : {}),
          onDismiss: 没选,
        }),
      执行: (做法) => client.get<回退回执>("rewindTurn", { sessionId, turnId, mode: 做法 }),
      放回输入框: (text) => 退回输入框(sessionId, [{ text }]),
      note,
    })
  /** `actions` 是记住的，走 ref 拿此刻的那个（与 `另开到坞Ref` 同一个做法） */
  const 开回退Ref = useRef(开回退)
  开回退Ref.current = 开回退

  /**
   * 「回到那段」的依赖（2026-09-28 从通知那条路里抽出来）：**点通知与点全文搜索结果走同一个路由**——
   * 坞里挂着的开坞、名单里有的与侧栏点一行同一条路、本地没有的先问后端、都没有说一句。读 atom 不读闭包。
   */
  const 回段依赖 = (): 回到那段依赖 => ({
    侧边id: () => $侧边会话id.get(),
    tasks: () => $tasks.get(),
    sessions: () => [...$tempSessions.get(), ...$sessions.get()],
    projects: () => $projects.get(),
    // 别的项目里、不在任务名单里的那段：逐个项目问一遍（临时会话已经在 `$tempSessions` 里了）
    查后端: async (sid) => {
      for (const p of $projects.get()) {
        if (p.temporary) continue
        const 列 = await client.get<SessionSummary[]>("listSessions", { projectId: p.projectId })
        const 有 = 列.find((x) => x.sessionId === sid)
        if (有) return 有
      }
      return undefined
    },
    开坞: () => {
      // 整页设置开着时先收掉——与主区那条一样（不然坞在设置底下开着，人看不见）
      if ($view.get() === "settings") 关掉设置()
      打开坞里的对话()
    },
    切到: (sid, pid) => {
      if (pid) setActiveProjectId(pid)
      标未读(sid, false)
      setActiveSessionId(sid)
      // 整页设置开着时走 `关掉设置`：它会把被顶掉的坞房客还回去（2026-09-16 那条规矩）
      if ($view.get() === "settings") 关掉设置()
      setView("conversation")
    },
    说没了: () => note(t("那段对话已经不在了（可能已归档或删除）")),
  })

  /** Recover an old direct PTY selection without leaving a deleted/hidden terminal as the page. */
  const leaveLegacyTerminal = () => {
    const id = $activeSessionId.get()
    const all = [...$sessions.get(), ...$tempSessions.get()]
    if (!all.some(s => s.sessionId === id && s.kind === 'pty')) { setDockOpen(false); return }
    const candidates = [$终端归属.get().get(id!), $terminalAgentSessions.get().get(id!)]
    const target = candidates.map(sid => all.find(s => s.sessionId === sid && s.kind !== 'pty' && !s.archivedAt)).find(Boolean)
    setDockOpen(false)
    if (target) setActiveProjectId(target.projectId)
    setActiveSessionId(target?.sessionId)
    setView('conversation')
  }
  const returnToTerminalConversation = async (legacyId?: string) => {
    const request = ++terminalIntent.current
    const pageRevision = appPageRevision()
    const terminalId = legacyId ?? $dockSessionId.get(), owner = $activeSessionId.get(), project = $activeProjectId.get()
    const legacy = session?.kind === 'pty' && owner === terminalId
    if ($view.get() !== 'conversation' || !terminalId || !legacyId && terminalId !== currentTerminalId) {
      if (legacy) leaveLegacyTerminal(); else setDockOpen(false)
      return
    }
    const current = () => request === terminalIntent.current && (Boolean(legacyId) || $dockOpen.get() && $dockSessionId.get() === terminalId)
      && appPageRevision() === pageRevision && $activeSessionId.get() === owner && $activeProjectId.get() === project && $view.get() === 'conversation'
    setReturningTerminalId(terminalId)
    try {
      const state = await client.get<TerminalAgentState>('getTerminalAgentMode', { terminalId })
      if (!current()) return
      if (state.mode === 'starting' || state.mode === 'stopping') { note(t("终端模式正在切换，请稍后重试")); return }
      if (state.remote && state.mode === 'dawn') {
        await client.get('setTerminalAgentMode', { terminalId, mode: 'normal' })
        if (!current()) return
      }
      if (!state.sessionId) { if (legacy) leaveLegacyTerminal(); else setDockOpen(false); return }
      const targetSessions = state.projectId
        ? await client.get<SessionSummary[]>('listSessions', { projectId: state.projectId }) : undefined
      if (!current()) return
      if (targetSessions && !targetSessions.some(s => s.sessionId === state.sessionId && !s.archivedAt)) {
        if (legacy) leaveLegacyTerminal()
        note(t("那段对话已经不在了（可能已归档或删除）")); return
      }
      if (state.projectId && !$projects.get().some(p => p.projectId === state.projectId)) await loadProjects(client)
      if (!current()) return
      const route = 回段依赖()
      await 回到那段(state.sessionId, { ...route,
        // This action always opens the main conversation, even if it is also in the side chat.
        侧边id: () => undefined,
        sessions: () => targetSessions ?? route.sessions(),
        切到: (id, projectId) => {
          if (!current()) return
          rememberTerminalAgentSession(terminalId, id, 终端们.find(x => x.sessionId === terminalId)?.projectId)
          if (state.selection) setSessionModel(id, state.selection.model, state.selection.provider)
          if (targetSessions) setSessions(targetSessions)
          setDockOpen(false)
          route.切到(id, state.projectId ?? projectId)
        },
        说没了: () => { if (current()) { if (legacy) leaveLegacyTerminal(); route.说没了() } },
      })
    } catch (error) { if (current()) { if (legacy) leaveLegacyTerminal(); fail(error) } }
    finally { if (request === terminalIntent.current) setReturningTerminalId(id => id === terminalId ? undefined : id) }
  }

  /** Homepage conversation actions share terminal return semantics and navigation ownership. */
  const enterHomeConversation = async (afterReturn?: () => void) => {
    setView('conversation')
    const revision = appPageRevision()
    if ($dockOpen.get()) await returnToTerminalConversation()
    if (appPageRevision() !== revision || $appPage.get() !== 'workbench' || $dockOpen.get()) return
    afterReturn?.()
  }

  /** 取消归档并打开（原先写在「已归档」那屏的 `onOpen` 里；2026-09-27 抽出来——全文搜索点到归档了的走同一条） */
  const 取消归档并打开 = (s: { sessionId: string; projectId?: string | undefined }): Promise<"unarchived" | undefined> => {
    const pageRevision = appPageRevision()
    return client
      .get("setSessionArchived", { sessionId: s.sessionId, archived: false })
      .then(async () => {
        if (s.projectId && !projects.find((p) => p.projectId === s.projectId)?.temporary && appPageRevision() === pageRevision) setActiveProjectId(s.projectId)
        if (s.projectId) {
          const rows = await client.get<SessionSummary[]>('listSessions', { projectId: s.projectId })
          if (appPageRevision() === pageRevision) setSessions(rows)
        }
        await loadTasks(client)
        // 临时会话摘要就绪后再选中，避免项目列表刷新时短暂丢失会话、重挂并丢掉搜索命中。
        await loadTempSessions(client)
        await 重取归档数()
        if (appPageRevision() !== pageRevision) return "unarchived" as const
        setActiveSessionId(s.sessionId)
        // 从侧栏搜索点进来时整页设置可能开着：走 `关掉设置`（它会把被顶掉的坞房客还回去）
        if ($view.get() === "settings") 关掉设置()
        setView("conversation")
        return "unarchived" as const
      })
      .catch((e: unknown) => {
        fail(e)
        return undefined
      })
  }

  /**
   * 点了一条全文搜索结果（2026-09-27，spec §2.3）。**不另开一条打开会话的路**：
   * 归档了的 → `取消归档并打开`（卡上写着「打开会取消归档」）；其余 → 与点通知同一个 `回到那段`。
   * 跳到哪一处由主区的 `ConversationView` 做（它手上才有转录）；进了坞或那段已经不在了，目标就撤掉——
   * 不然之后在主区打开它时会被一个过期的目标拽走。
   */
  const 打开搜到的 = (卡: 搜到的一段, 处?: 搜到的一处): Promise<"unarchived" | undefined> => {
    const 那一处 = 处 ?? 卡.hits[0]
    设跳到(那一处 ? { sessionId: 卡.sessionId, itemId: 那一处.itemId, nth: 那一处.nth, 词们: 拆词(搜索词), 起: Date.now() } : undefined)
    if (卡.archived) {
      // 取消归档失败 → 目标也撤掉：不然之后从别处打开这段时会被它拽走。成功 → 卡自己拿掉「已归档」
      return 取消归档并打开(卡).then((r) => {
        if (!r) 设跳到(undefined)
        return r
      })
    }
    return 回到那段(卡.sessionId, 回段依赖())
      .then((r) => {
        if (r === "dock" || r === "gone") 设跳到(undefined)
        return undefined
      })
      .catch((e: unknown) => {
        设跳到(undefined)
        fail(e)
        return undefined
      })
  }
  /** 换到别的会话 → 不是它的目标撤掉（点结果那一下先设目标、后换会话，那一次换到的正是目标那段，留着） */
  useEffect(() => {
    设跳到((p) => (p && p.sessionId !== sessionId ? undefined : p))
  }, [sessionId])

  const actions = useMemo<Actions>(
    () => ({
      openSettings: () => 开设置栏(),
      openSettingsSection: (id) => 开设置栏(id),
      /** 掀开／收起底部终端。**与 composer 上那颗是同一个动作** */
      toggleDock: () => toggleDock(),
      showConversation: () => setView("conversation"),
      openLiterature: window.literatureHost ? () => void window.literatureHost!.open().catch(fail) : undefined,
      /** 概览住在坞里了（2026-08-20）。命令面板这条打开坞的那一格 */
      showProjectPanel: () => {
        // 设置栏开着时这一列归设置——不先让它让开，坞就只在状态里开着（2026-09-16）
        坞上位()
        setRightDockTenant("overview")
        setRightDockOpen(true)
      },
      newTask: openTaskDialog,
      /** **与侧栏那个 × 同一个动作。** 面板里选中的那个会话 */
      deleteSession: () => {
        // 两拨都找（2026-08-23 审查抓的：远端 / 散的会话住在 `tempSessions`，只查 `sessions` 时命令亮着、按下去没反应）
        const id = $activeSessionId.get()
        const s = sessions.find((x) => x.sessionId === id) ?? tempSessions.find((x) => x.sessionId === id)
        if (s) askDeleteSession(s)
      },
      abort: () => {
        if (!session) return
        const id = session.sessionId
        // 停下时还排着的话交回来，放回输入框（2026-09-23）：停止是「这一轮不做了」，不是「把我排着的话扔了」
        client
          .get<{ withdrawn?: 撤回的话[] }>("abortSession", { sessionId: id })
          .then((r) => 退回输入框(id, r.withdrawn ?? []))
          .catch(fail)
      },
      setTheme,
      /** 与坞格里那颗「另开一段」同一个动作（走 ref：它每次渲染都换，`actions` 是记住的） */
      newSideChat: () => {
        打开坞里的对话()
        void 另开到坞Ref.current().catch(fail)
      },
      openSideChat: 打开坞里的对话,
      /** 先出方案开 / 关（2026-09-27）：与输入卡那颗同一个动作——读的是当前这段的会话开关 */
      togglePlan: () => {
        const 开 = $会话开关.get()?.find((o) => o.id === "dawn.plan")
        if (!session || !开) return
        client.get("setSessionConfigOption", { sessionId: session.sessionId, configId: "dawn.plan", value: 开.current === "1" ? "" : "1" }).catch(fail)
      },
      /** 命令面板「优化输入」（2026-09-29）：叫主区那颗按钮自己的「去增强」——与点它、⌘⇧E 同一个函数 */
      enhanceInput: 请求优化输入,
      /** 命令面板「搜索对话内容」：打开搜索浮层并切到按内容，保留侧栏状态 */
      openContentSearch: () => {
        设搜索开着(true)
        设搜索模式("内容")
        设搜索聚焦((n) => n + 1)
      },
      /** 压缩当前这段（2026-09-27）。与仪表弹层、`/compact` 同一个 `压缩` */
      compactContext: () => {
        if (!session) return
        void 压缩(session.sessionId).catch(fail)
      },
      /**
       * 命令面板「回到上一句之前」（2026-09-27）：主区那段最后一句自己说的话，与点它下面那颗同一个动作。
       * 读一次 `$items`，不订阅（App 不订阅转录）。「还没说过话」面板那条已经列成不可用（`$说过话`）；
       * 这里的出声只是兜底——面板打开之后转录才被换掉的那一下。
       */
      rewindLast: () => {
        if (!session || session.kind !== "native") return
        const 最后 = 最后一句(主槽.$items.get())
        if (!最后) {
          note(t("这段还没说过话，没有可回退的"))
          return
        }
        void 开回退Ref.current(session.sessionId, 最后.id, 最后.text)
      },
    }),
    [client, session, sessions, askDeleteSession, openTaskDialog, 压缩],
  )

  /** 子 agent 名册（命令面板里「派」与「按规矩聊」两组用）。启动取一次，项目切换时再取；停用的不列 */
  const [子agent名册快照, 设子agent名册] = useState<{projectId: string | undefined; agents: { name: string; title?: string | undefined; description: string; group?: string | undefined }[]} | undefined>(undefined)
  // 项目切换的首帧即隔离旧名册；新请求失败时也不能套用另一项目的同名角色。
  const 子agent名册 = useMemo(() => 子agent名册快照?.projectId === 子agent项目id ? 子agent名册快照?.agents ?? [] : [], [子agent名册快照, 子agent项目id])
  /** 侧栏「Agent Skills」后面那个数：开着的（不含「关」了的） */
  const [技能计数, 设技能计数] = useState<{ projectId: string | undefined; count: number }>()
  const 技能数 = 技能计数?.projectId === projectId ? 技能计数?.count : undefined
  /**
   * 「扩展」那一组的行尾计数（2026-09-16，作者要的）。
   *
   * **口径与 `技能数` 一致：数「开着的」**，不是「配了几个」。同一个位置上的
   * 两个数用两种口径，正是这个项目吃过亏的那类「没有判据」。
   *
   * MCP **按项目问**（项目级 `.dawn/mcp.yaml` 会追加几台），所以它跟着
   * `projectId` 走——换项目时这个数会变，那是实情不是抖动。
   *
   * **一台都没配也显示 `0`，不写成 `|| undefined` 藏起来**——这与 `技能数` 同一种
   * 判断：0 是「确实一台都没有」，是实情，不是「还没取到」。`记忆待确认数` 用
   * `|| undefined` 是因为那边 0 的意思是「没有待确认」，是另一个问题，两处口径
   * 不同不是疏漏。
   */
  const [MCP计数, 设MCP计数] = useState<{ projectId: string | undefined; count: number }>()
  const MCP开着数 = MCP计数?.projectId === projectId ? MCP计数?.count : undefined
  const [插件开着数, 设插件开着数] = useState<number | undefined>(undefined)
  /** 设置「记忆」入口的待确认角标(建议 + 待装技能;0 = 不显示) */
  const [记忆待确认数, 设记忆待确认数] = useState<number | undefined>(undefined)
  const [技能单, 设技能单] = useState<SlashItem[]>([])
  /** 输入框 `/` 菜单的单子：技能 + 子 agent（两个输入框共用一份 store） */
  useEffect(() => {
    setSlashItems([
      // 团队模式（team-board）：永远在最前——它不是名册里的一员，是一种做法
      { kind: "team" as const, name: "team", title: t("组一支团队"), description: t("让模型当队长：拉几个子 agent 当成员、拆成带依赖的任务、自动派活；进度在坞里「团队」那一格") },
      // DAWN 自己认的指令（2026-09-27）：`/compact`。只在能压的那段列出（`ConversationView` 按 `onCompact` 滤）
      // 先出方案（2026-09-27，D4）：选了写 `/plan `，发的时候界面拦下来切开关、不送给模型。外部 agent 那段也列着——发了说原因
      { kind: "command" as const, name: "plan", title: t("先出方案"), description: t("先写分析方案，你批了再动手；方案期只看不改") },
      { kind: "command" as const, name: "goal", title: t("持续目标"), description: t("跨轮推进目标，完成、受阻或暂停时停止") },
      { kind: "command" as const, name: "compact", title: t("压缩上下文"), description: t("把早先的对话换成一段摘要交给模型，腾出上下文；后面可以跟一句要保留什么") },
      ...botProfiles.filter(b => b.enabled && !b.archivedAt).map(b => ({ kind: "bot" as const, name: b.id, title: b.name, description: b.role, group: "Bot" })),
      ...技能单,
      ...子agent名册.map((a) => ({ kind: "subagent" as const, name: a.name, ...(a.title ? { title: a.title } : {}), description: a.description, ...(a.group ? { group: a.group } : {}) })),
    ])
  }, [技能单, 子agent名册, botProfiles])
  /**
   * 侧栏那两个数**动了才重取**（2026-08-22 作者：「不用每五秒刷，有增加的时候自然就增加」）：
   * 技能屏 / 子 agent 屏做完一件事（导入、删除、启停）报一声，这里 +1；切项目、切屏也重取。
   */
  const [名册代, 设名册代] = useState(0)
  const 名册变了 = useCallback(() => 设名册代((n) => n + 1), [])
  useEffect(() => {
    let 还在 = true
    载子agent()
      .then((r) => 还在 && 设子agent名册({projectId: 子agent项目id, agents: r.agents.filter((a) => !a.disabled).map((a) => ({ name: a.name, description: a.description, ...(a.title ? { title: a.title } : {}), ...(a.group ? { group: a.group } : {}) }))}))
      .catch(() => { if (还在) 设子agent名册(undefined) })
    client
      .get<AgentSkill装载>("listAgentSkills", projectId ? { projectId } : {})
      .then((r) => {
        if (!还在) return
        const 开着的 = r.skills.filter((x) => x.invocation !== "off")
        设技能计数({ projectId, count: 开着的.length })
        设技能单(开着的.map((x) => ({ kind: "skill" as const, name: x.name, description: x.description })))
      })
      .catch(() => { if (还在) { 设技能计数(undefined); 设技能单([]) } })
    client
      .get<{ pending: number }>("memoryOverview", 当前工作区路径 ? { workspace: 当前工作区路径 } : {})
      .then((r) => 还在 && 设记忆待确认数(r.pending))
      .catch(() => {})
    // MCP / 插件这两发**读的是 `载MCP` / `载插件`**（不是各自另写一份 `client.get`）——
    // MCP 屏、插件屏与这一发是同一个接口的三处调用点，各写各的迟早会漂移（2026-09-16 审查抓的）。
    // 这两发失败要出声（`console.error`），跟旁边三发的静默 `.catch(() => {})` 不一样：
    // 数字读不到时设置项不显示数字，底部状态栏显示横线（`count` 传 `undefined`），
    // 不出声就真的没人知道——这是评审过的取舍，不是疏漏。
    载MCP()
      .then((r) => 还在 && 设MCP计数({ projectId, count: r.servers.filter((s) => !s.off).length }))
      .catch((e: unknown) => { if (还在) 设MCP计数(undefined); console.error("[设置] MCP 台数读取失败：", e) })
    载插件()
      .then((r) => 还在 && 设插件开着数(r.plugins.filter((p) => p.on).length))
      .catch((e: unknown) => { if (还在) 设插件开着数(undefined); console.error("[设置] 插件数读取失败：", e) })
    // **`名册代` 也覆盖 MCP / 插件**：拨信任、拨「先别连它」、增删服务器、开关插件都
    // 走 `名册变了()`（同一条「名册动过了」频道，技能/子agent/记忆早就在用）。
    // 代价是那三个也会跟着重取一遍——`MemoryPanel` 已经在付这个代价，不是新债，
    // 好过为 MCP / 插件另开一条独立的刷新频道。
    return () => {
      还在 = false
    }
  }, [client, projectId, view, 名册代, 当前工作区路径, 载MCP, 载插件, 载子agent, 子agent项目id])
  const 优化输入态 = useStore($优化输入)
  const commands = useMemo(
    () =>
      buildCommands({
        actions, agents: agentIds, session, busy, view, dockOpen,
        // 优化输入（2026-09-29）：能不能按由主区那颗按钮自己报（草稿住在它那儿，App 看不见）
        enhance: 优化输入态,
        // 回到上一句之前（spec §2.1）：没说过话、正在回退，都在面板里列成不可用并写缘故
        saidSomething: 主区说过话,
        rewinding: !!(session && 回退中们[session.sessionId]),
        // 正在另开的那一下也标出来（Task 6 审查 M4）：面板那条与坞里那颗同一个闸
        sideNewUnavailable: 坞没处说 ?? (另开中 ? t("坞里正在另开一段") : undefined),
        // 先出方案（2026-09-27）：开没开读主区这段的会话开关；native 还没报上 `dawn.plan` 时说「还没准备好」（非 native 的原因由注册表自己按 kind 写）
        ...(session
          ? (() => {
              const 开 = 主区开关们?.find((o) => o.id === "dawn.plan")
              return { plan: 开 ? { on: 开.current === "1" } : { on: false, unavailable: t("这段会话还没准备好先出方案，稍等再试") } }
            })()
          : {}),
      }),
    [actions, agentIds, session, busy, view, dockOpen, 坞没处说, 另开中, 主区说过话, 回退中们, 主区开关们, 优化输入态],
  )

  /**
   * 一段会话在 `ConversationView` 上要的那套回调（侧边对话，2026-09-24）。**主区与坞格共用这一份**——
   * 两处各写一遍的话，迟早一处改了、一处没改（发送、中止、权限卡、换模型都是会跟着长的东西）。
   *
   * 全部按 `s` 的 id 绑好；乐观摘卡摘的是 **`槽`** 的 `$待答权限`，不是主槽的。
   * 只给「这一段自己的事」：底部终端开合、选工作目录、产物条、换 ACP 另起一段、
   * 终端裁剪与内核实例只归主区，由主区那处另给（spec §2.3：坞里其他格仍跟着主对话）。
   *
   * `槽.$待答权限` / `槽.$会话开关` 的当下值由**订着它们的那一处**交进来（`现`）：主槽 App 自己订着，缺省
   * `.get()` 就是新的；侧槽订在坞格 `挂着` 里（Task 6 审查 M1），由它渲染时带着值来调。
   */
  const askSelectionInSide = async (quote: SelectionQuote, question?: string, image?: {data:string;mimeType:string}, current?:()=>boolean) => {
    if (quote.source.pdf && quote.source.pdf.scope !== pdfReadingScopeRef.current) throw Error(t("PDF 引用不属于当前工作区，请切回来源工作区"))
    const navigation = quoteNavigation()
    const originSession = $activeSessionId.get(), originTerminal = $dockSessionId.get()
    const terminal = quote.source.terminalId ? 终端们.find(row => row.sessionId === quote.source.terminalId) : undefined
    const terminalProject = terminal?.projectId ? projects.find(row => row.projectId === terminal.projectId) : undefined
    const place = terminal?.remote ? 侧边地方键(terminal)! : terminalProject && !terminalProject.temporary ? `p:${terminalProject.projectId}` : $侧边地方.get() ?? 临时地方
    if ($侧边地方.get() !== place) 载入侧边(place)
    let id = $侧边会话id.get()
    if (!id) {
      let reason = ""
      id = await 另开到坞里(place, message => { reason = message })
      if (!id) throw Error(reason || t("无法打开侧边对话，请重试"))
    }
    if (!navigation.current() || $activeSessionId.get() !== originSession || $dockSessionId.get() !== originTerminal || $侧边地方.get() !== place || $侧边会话id.get() !== id) throw Error(t("当前会话已变化，请重新选择文字"))
    if (quote.source.pdf && quote.source.pdf.scope !== pdfReadingScopeRef.current) throw Error(t("PDF 引用不属于当前工作区，请切回来源工作区"))
    if(current&&!current())throw Error(t("当前会话已变化，请重新选择文字"))
    stageSelectionQuestion(id, quote, question, image)
    navigation.commit(() => { showWorkbench(); 打开坞里的对话() })
    focusQuotedComposer('aside.right-dock textarea.composer-field',id,()=>navigation.current()&&$侧边会话id.get()===id)
  }
  const quoteNavigation = () => selectionNavigation(() => [$activeSessionId.get(), $activeProjectId.get(), $dockSessionId.get(), $dockOpen.get(), $view.get(), appPageRevision()])
  const askPdfInMain = async (quote: SelectionQuote, question?: string, image?: {data:string;mimeType:string}, current?:()=>boolean) => {
    const target = quote.source.sessionId
    if (!target || $activeSessionId.get() !== target) throw Error(t("当前会话已变化，请重新选择文字"))
    if (quote.source.pdf?.scope !== pdfReadingScopeRef.current) throw Error(t("PDF 引用不属于当前工作区，请切回来源工作区"))
    const navigation = quoteNavigation()
    if(current&&!current())throw Error(t("当前会话已变化，请重新选择文字"))
    stageSelectionQuestion(target, quote, question, image)
    // The PDF source explicitly belongs to this main conversation. Only change
    // its presentation; leave the terminal process and other drafts intact.
    navigation.commit(() => { showWorkbench(); setView('conversation'); setDockOpen(false) })
    focusQuotedComposer('main.main textarea.composer-field',target,()=>navigation.current()&&$activeSessionId.get()===target)
  }
  const addNormalTerminalQuote = async (quote: SelectionQuote, target: string) => {
    const navigation = quoteNavigation()
    const state = await client.get<TerminalAgentState>('getTerminalAgentMode', {terminalId:quote.source.terminalId!})
    if (!navigation.current() || $dockSessionId.get() !== quote.source.terminalId || state.mode !== "normal" || state.sessionId !== target) throw Error(t("当前终端会话已变化，请重新选择文字"))
    await returnToTerminalConversation()
    if ($activeSessionId.get() !== target) throw Error(t("无法打开关联对话，引用尚未添加"))
    addSelectionQuote(target, quote)
    requestAnimationFrame(() => { if ($activeSessionId.get() === target && !$dockOpen.get()) document.querySelector<HTMLTextAreaElement>('main.main textarea.composer-field')?.focus() })
  }
  const selectionQuoteJump = useStore($selectionQuoteJump)
  useEffect(() => {
    const source = selectionQuoteJump?.quote.source
    if (!source) return
    const navigation = quoteNavigation()
    const route = 回段依赖()
    const guardedRoute: 回到那段依赖 = {...route,
      开坞: () => { navigation.commit(route.开坞) },
      切到: (id, project) => { navigation.commit(() => route.切到(id, project)) },
      说没了: () => { if (navigation.current()) route.说没了() },
    }
    if (source.kind === "literature" && source.literature) {
      void window.literatureHost?.open(source.literature).catch(fail)
    } else if (source.kind === "pdf" && source.pdf) {
      requestPdfJump(source.pdf)
    } else if (source.kind === "terminal" && source.terminalId) {
      void (async () => {
        const id = source.terminalId!
        const state = await client.get<import('../protocol/terminal.js').TerminalControlState>('getTerminalControl', {terminalId:id})
        if (!navigation.current()) return
        if (!state.alive) { note(t("原终端已经关闭，引用原文仍保留")); return }
        const owner = state.ownerSessionId ?? $终端归属.get().get(id)
        if (owner?.startsWith("project:")) {
          navigation.commit(() => { setActiveProjectId(owner.slice("project:".length)); setActiveSessionId(undefined) })
        } else if (owner && owner !== 无会话 && owner !== $activeSessionId.get()) {
          await 回到那段(owner, {...guardedRoute, 侧边id:()=>undefined})
          if (!navigation.current() || $activeSessionId.get() !== owner) return
        } else if (!owner || owner === 无会话) {
          const record = [...$sessions.get(), ...$tempSessions.get()].find(row => row.sessionId === id)
          navigation.commit(() => { if (record?.projectId) setActiveProjectId(record.projectId); setActiveSessionId(undefined) })
        }
        navigation.commit(() => { setView("conversation"); setDockOpen(true) })
        requestAnimationFrame(() => { if (navigation.current()) void 选中终端(id) })
      })().catch(error => { if (navigation.current()) fail(error) })
    } else if (source.sessionId) {
      navigation.commit(showWorkbench)
      if (source.sessionId === $侧边会话id.get()) navigation.commit(打开坞里的对话)
      else { navigation.commit(() => setDockOpen(false)); void 回到那段(source.sessionId, guardedRoute).catch(error => { if (navigation.current()) fail(error) }) }
    }
    return navigation.dispose
  }, [selectionQuoteJump])

  const branching = useRef(false)
  const openFromSession = async (s: SessionSummary, entryId?: string) => {
    if(issueOf(s))throw new Error(t("项目文件夹不可用，当前只能查看历史。请重新定位或重新检测。"))
    if (branching.current) return
    branching.current = true
    try {
      const options = {
        agentId: s.agentId,
        ...(s.kind === "native" ? { contextFromSessionId: s.sessionId } : {}),
        ...(entryId ? { contextThroughEntryId: entryId } : {}),
      }
      if (s.remote) {
        const connection = connections.find(c => c.id === s.remote?.connectionId)
        if (!connection) throw new Error(t("这台服务器已经不在连接列表里了"))
        await startRemoteSession(connection, s.kind === "native" ? options : { ...options, ...remoteProjectOption(s.remote) })
      } else {
        const project = projects.find(p => p.projectId === s.projectId && !p.temporary)
        await 新建任务({ ...options, ...(project ? { workspace: project.workspace } : {}) })
      }
    } finally {
      branching.current = false
    }
  }

  const relocateFolder=async(issue:FolderTarget,destination:string)=>{
    const {path,connectionId}=issue
    const updated=await client.get<{path:string}>("relocateProjectFolder",{path,connectionId,destination})
    setRelocating(undefined)
    if (!connectionId) {
      relocateWorkspaceFolder(path, updated.path)
      设刚选的工作区(previous=>previous===path?updated.path:previous)
    }
    // Manual relocation is also available when a different folder now occupies the old path.
    for (const id of [sessionId, 侧边id]) {
      const record = [...sessions, ...tempSessions].find(s => s.sessionId === id)
      if (!record || !id) continue
      const matches = connectionId
        ? record.remote?.connectionId === connectionId && record.remote?.projectPath === path
        : !record.remote && projects.some(p => p.projectId === record.projectId && p.workspace === path)
      if (matches) previousIssues.current.add(id)
    }
    setHomeWorkspaceIntent(previous=>previous?.path===path&&previous.remote?.connectionId===connectionId
      ?{path:updated.path,...(previous.remote?{remote:{...previous.remote,cwd:updated.path,projectPath:updated.path}}:{})}:previous)
    await Promise.all([loadProjects(client),loadConnections(client),loadTasks(client),loadTempSessions(client)])
    await folderState.check()
  }
  const recheckFolder=async(issue:FolderIssue)=>{
    const found=(await folderState.check()).find(i=>i.path===issue.path&&i.connectionId===issue.connectionId)
    if(found)throw new Error(t("项目文件夹仍不可用，请检查目录位置和访问权限。"))
  }
  const recoverFolder=async(issue:FolderTarget)=>{
    if(issue.connectionId){
      if(issue.reason==="offline"){
        if(!await connectRemote(issue.connectionId))throw new Error(t("服务器连接失败，请检查连接设置。"))
        await folderState.check()
      }else setRelocating(issue)
      return
    }
    const destination=await client.pickDirectory()
    if(!destination)return
    if(await 问一句({title:t("重新定位项目文件夹"),detail:<>{issue.path}<br/>→ {destination}<p>{t("将重新关联此项目的全部会话和分析结果，磁盘上的文件保持原样。")}</p></>,confirmLabel:t("重新定位")})==="confirm")
      await relocateFolder(issue,destination)
  }
  const noticeFor=(issue:FolderIssue,id?:string)=><FolderNotice key={JSON.stringify([issue.connectionId,issue.path,id])}
    client={client} issue={issue} sessionId={id} resolve={()=>recoverFolder(issue)} retry={()=>recheckFolder(issue)}/>
  const previousIssues=useRef(new Set<string>())
  useEffect(()=>{
    const next=new Set<string>()
    for(const id of new Set([sessionId,侧边id])){
      if(!id)continue
      const record=[...sessions,...tempSessions].find(s=>s.sessionId===id)
      if(!record){if(previousIssues.current.has(id))next.add(id);continue}
      if(issueOf(record))next.add(id)
      else if(previousIssues.current.has(id)){
        void 恢复会话(id).then(()=>{if(id===$activeSessionId.get())void loadArtifacts(client,id)}).catch(fail)
      }
    }
    previousIssues.current=next
  },[folderState.issues,sessionId,侧边id,sessions,tempSessions,tasks,projects])
  const 对话回调 = (s: SessionSummary, 槽: 转录槽, 现: 槽现值 = { 待答权限: 槽.$待答权限.get(), 会话开关们: 槽.$会话开关.get() }): 坞格对话回调 => {
    const { 待答权限, 会话开关们 } = 现
    const issue=issueOf(s)
    const 这段任务 = tasks.find((x) => x.sessionId === s.sessionId)
    const services = servicesOf(s)
    const currentServiceLabel = currentServiceLabelOf(s)
    const switchProblem = 换模型问题[s.sessionId]
    return {
      ...(issue?{folderNotice:noticeFor(issue,s.sessionId)}:{}),
      onSelectionSideAsk: askSelectionInSide,
      ...(s.kind === "native" && 槽 !== Bot槽 ? {
        onBranch: (entryId: string) => { void openFromSession(s, entryId).catch(fail) },
      } : {}),
      stoppedInputId: 槽.$stoppedInputId.get(),
      externalInputRunning: 跑着的会话.has(s.sessionId),
      processWorkspace: 这段任务?.workspace ?? 这段任务?.scratchWorkspace,
      allowBotDispatch: 槽 === 主槽 && s.kind === "native",
      // 主区那段用主区的根；坞里那段用它自己的（见 `坞引用文件`）
      护粘贴: 艾特设置.ignorePasted,
      ...(槽 === 主槽 ? { 引用文件, onOpenReference: 打开引用 } : 槽 === Bot槽 ? {
        引用文件: s.remote && s.remote.connectionId !== 文件所在?.connectionId ? undefined : 引用文件 && s.remote ? { ...引用文件, 根: s.remote.cwd } : 引用文件,
        onOpenReference: (path: string) => openFile(s.remote ? absoluteFilePath(path, s.remote.cwd) : path),
        ...(当前工作区路径 ? { workspace: 当前工作区路径 } : {}),
      } : { 引用文件: 坞引用文件, onOpenReference: 坞打开引用 }),
      loadLocalImage: 读本机图,
      loadGalleryRoots: 载图廊根们,
      /** 点子 agent 的 chip → 坞里「子 agent」那一格（2026-09-27）。坞里那段派的一样点得开：子转录 id 里带着它自己的会话 id，不会串 */
      onOpenSubagent: 打开子agent,
      /**
       * 导出这一段（2026-09-25 起坞里也有）：`exportSession` 只认会话 id，与主区是同一个操作——
       * 按 `s` 绑好就是坞里那段自己的导出，不借主区的。
       */
      onExport: () => client.get<{ path: string; turns: number }>("exportSession", { sessionId: s.sessionId }),
      ...(() => {
        // 这一段的档来自会话开关 `dawn.permission`（原生会话才有）；没有这条开关的会话（acp / cli）不画那颗
        const 开 = 会话开关们?.find((o) => o.id === "dawn.permission")
        if (!开) return {}
        const 跟随 = 开.current === "inherit"
        const 当前 = (跟随 ? 权限档 : (开.current as "allow-all" | "ask-risky" | "deny-risky"))
        return {
          权限: {
            当前,
            跟随默认: 跟随,
            onPick: (档: "allow-all" | "ask-risky" | "deny-risky", 也作为默认: boolean) => {
              client.get("setSessionConfigOption", { sessionId: s.sessionId, configId: "dawn.permission", value: 档 }).catch(fail)
              if (也作为默认) 设默认档(档)
            },
          },
        }
      })(),
      /**
       * **消息里点了一条本机地址**（批 2，2026-08-18）。
       *
       * 动作的家在这儿：切房客、把坞打开、把地址放进那个请求。
       * 叶子组件只发回调——设计契约那一条：叶子自己改导航状态的话，
       * 同一个跳转就有两个来源，而「谁先谁后」取决于渲染顺序。
       */
      onOpenWeb: (url: string) => {
        // 设置栏开着时这一列归设置——不先让它让开，坞就只在状态里开着（2026-09-16）
        坞上位()
        setRightDockTenant("web")
        setRightDockOpen(true)
        请打开网址(url)
      },
      ...(待答权限 ? { 待答权限 } : {}),
      ...(会话开关们 ? { 会话开关们 } : {}),
      onLoadAcpModels: (agentId: string) => client.get<AcpModelCatalog>("getAcpModels", { agentId }),
      onPickAcpModel: (agentId: string, configId: string, value: string) => {
        if (s.kind === "acp" && s.agentId === agentId) {
          void client.get("setSessionConfigOption", { sessionId: s.sessionId, configId, value }).catch(fail)
        } else {
          void 换运行时另起一段(agentId, undefined, s, { configId, value }, 槽).catch(fail)
        }
      },
      onSetConfigOption: (configId: string, value: string) => {
        client
          .get("setSessionConfigOption", { sessionId: s.sessionId, configId, value })
          .catch(fail)
      },
      /**
       * 先出方案（2026-09-27）：附栏开关、`/plan`、⌘K 都走同一个会话开关（一个动作一个家）。**只给有 `dawn.plan` 的会话**（native）——
       * 不给 = 界面灰着。能等：`/plan 问题` 要先切好再发。方案卡的回答也只在这类会话里有。
       */
      ...(会话开关们?.some((o) => o.id === "dawn.plan")
        ? {
            onSetPlan: (on: boolean) =>
              client.get("setSessionConfigOption", { sessionId: s.sessionId, configId: "dawn.plan", value: on ? "1" : "" }).then(() => undefined),
          }
        : {}),
      onAnswerPlan: (planId: string, action: "approve" | "discard" | "execute" | "stop" | "finish", text?: string) =>
        client.get<{ savedPath?: string; executionTeamId?:string }>("answerPlan", { sessionId: s.sessionId, planId, action, ...(text ? { text } : {}) }),
      onStepQuestion: (requestId, questionId, action) => client.get("stepQuestion", { sessionId: s.sessionId, requestId, questionId, action }).then(() => undefined),
      onAnswerQuestion: (requestId, answer) => client.get("answerQuestion", { sessionId: s.sessionId, requestId, ...(answer ? { answer } : {}) }).then(() => undefined),
      onAnswerPermission: (requestId: string, optionId?: string) => {
        /**
         * **乐观先摘卡**：点了之后卡立刻消失，人才知道自己点中了。
         * 服务端那边也会摘一次（快照推回来），两次是幂等的。
         * 失败时出声——**不出声的表现是「点了没反应」**。
         * 摘的是**这一槽**的卡：坞里点了，主区那张不许跟着没了。
         */
        槽.$待答权限.set(undefined)
        client
          .get("answerPermission", {
            sessionId: s.sessionId,
            requestId,
            ...(optionId ? { optionId } : {}),
          })
          .catch(fail)
      },
      ...(这段任务?.workspace ? { workspace: 这段任务.workspace } : {}),
      serviceLabel,
      onOpenSettings: actions.openSettings,
      /**
       * 模型 pill 里那一组 ACP 适配器（2026-08-21）。
       * 远端会话只列手能到服务器的（T3）——此前这条过滤挂在一个
       * 早就没人读的 `agents` 参数上，等于没做。
       */
      acpAgents: (s.remote ? 远端能用的agentIds : agentIds)
        .filter((id) => providers.agents.find((a) => a.agentId === id)?.kind === "acp")
        .map((id) => ({ agentId: id, label: agentLabel(id), catalogKey: providers.agents.find((a) => a.agentId === id)?.catalogKey })),
      models: modelChoicesOf(s),
      model: currentModelOf(s),
      agentLabel,
      ...(services ? { services } : {}),
      ...(currentServiceLabel ? { currentServiceLabel } : {}),
      ...(switchProblem ? { switchProblem } : {}),
      onEnhance: 去增强(s.sessionId),
      onSuggestNextPrompt: s.kind === "native" ? (turnId: string) => client.get<{ text: string }>("suggestNextPrompt", { sessionId: s.sessionId, turnId }) : undefined,
      onCancelEnhance: 取消增强,
      enhanceReason: 有API模型 ? undefined : t("还没有 API key——填一个就能用"),
      /**
       * **换服务 = 换到那家的第一个模型**。
       *
       * 不问「换到它的哪个模型」再点一次：换家的人多半只想换家，
       * 具体哪个模型旁边那颗 pill 随时能改。
       * **挑不出模型就不发请求**——那家目录是空的，
       * 发出去只会换来一句与「我想换家」无关的报错。
       */
      onSwitchService: (providerId: string) => {
        const 第一个 = providers.providers.find((p) => p.providerId === providerId)
          ?.available?.[0]
        if (!第一个) {
          note(tf("「{0}」在模型目录里一个模型都没有，没法换过去", providerId))
          return
        }
        client
          .get("setSessionModel", {
            sessionId: s.sessionId,
            provider: providerId,
            model: 第一个,
          })
          .then(() => {
            setSwitchProblem(s.sessionId, undefined)
            setSessionModel(s.sessionId, 第一个, providerId)
            void loadProviders(client).catch(fail)
          })
          .catch((e: unknown) => {
            setSwitchProblem(s.sessionId, e instanceof Error ? e.message : String(e))
            fail(e)
          })
      },
      onPickModel: (c: ModelChoice) => {
        if (s.kind === "acp") {
          const ids = s.remote ? 远端能用的agentIds : agentIds
          const target = providers.agents.find((a) =>
            a.kind === "native" && ids.includes(a.agentId) && a.provider === c.provider,
          ) ?? providers.agents.find((a) => a.kind === "native" && ids.includes(a.agentId))
          if (!target) {
            fail(new Error(t("还没有 API key——填一个就能用")))
            return
          }
          void 换运行时另起一段(target.agentId, c, s, undefined, 槽).catch(fail)
          return
        }
        /**
         * **`provider` 只有 native 有。**
         *
         * 此前这里写的是 `if (!session || !agentCfg?.provider) return`——
         * 加了 cli 之后，那个卫语句会让**换模型静静地什么都不做**：
         * 点了没反应，而用户无从知道为什么。协议已把它放宽为可选（2.4）。
         */
        /**
         * **provider 跟着这一条选项走，不跟着 agent 配置走**
         * （2026-08-11）。此前这里永远传 `agentCfg.provider`——
         * 那时菜单里也只有那一家，所以看不出问题；
         * 现在菜单跨服务，传旧的那个就等于**换了个寂寞**：
         * 界面显示换了，请求还打在原来那家。
         */
        client
          .get("setSessionModel", {
            sessionId: s.sessionId,
            ...(c.provider ? { provider: c.provider } : {}),
            model: c.model,
          })
          // **成功之后才更新缓存。** 失败时把后端给的理由
          // （没配 key / 这一轮还没说完）**摆到 composer 上**
          .then(() => {
            setSwitchProblem(s.sessionId, undefined)
            setSessionModel(s.sessionId, c.model, c.provider)
            if (c.provider) void loadProviders(client).catch(fail)
          })
          .catch((e: unknown) => {
            setSwitchProblem(s.sessionId, e instanceof Error ? e.message : String(e))
            fail(e)
          })
      },
      recovery: sessionRecovery[s.sessionId],
      onResume: s.kind === "native" ? () => { void 恢复会话(s.sessionId).catch(fail) } : undefined,
      disabled: !!issue || s.state === "exited" || Boolean(sessionRecovery[s.sessionId]?.pending || sessionRecovery[s.sessionId]?.error),
      /**
       * **哪些会话停得下来**（A3，2026-08-16 加了 acp）。
       *
       * 这里是一张**白名单，不是「排除 pty」**：
       *   - `native`：pi 支持中止；
       *   - `acp`：发一条 `session/cancel`，agent 认它；
       *   - `cli`：headless 进程没有中止入口，只能杀——那是另一件事；
       *   - `pty` / `kernel`：中止是往终端送 Ctrl-C，语义完全不同。
       *
       * 给一颗按不下去的停止键，比没有更坏——
       * 而 `undefined` 时那颗键根本不画。
       *
       * 主区那段走 `actions.abort`（命令面板那条是同一个动作）；坞里那段按它自己的 id 停，
       * 排着的话同样退回**它自己**的输入框。
       */
      onAbort:
        s.kind === "native" || s.kind === "acp"
          ? 槽 === 主槽
            ? actions.abort
            : () => {
                client
                  .get<{ withdrawn?: 撤回的话[] }>("abortSession", { sessionId: s.sessionId })
                  .then((r) => 退回输入框(s.sessionId, r.withdrawn ?? []))
                  .catch(fail)
              }
          : undefined,
      /** 调整方向只有 native 会（spec §3）：别的会话 Cmd/Ctrl+回车照旧是排队 */
      canRedirect: s.kind === "native",
      /**
       * 回到这句之前（2026-09-27）：只有 native 给（本地、远端都给——远端的确认框只给「只撤掉对话」）。
       * 那句原文从这段自己的转录槽里取，确认框标题要用它。
       */
      ...(s.kind === "native"
        ? {
            onRewind: (turnId: string) => {
              // 找不到那句（转录刚被换掉）：出声拒绝，不拿空字符串开一张「回到「」之前？」的框（审查 e）
              const 它 = 找这句(槽.$items.get(), turnId)
              if (!它) {
                note(tf("回退没成：{0}", t("这句不在对话里了")))
                return
              }
              void 开回退(s.sessionId, 它.id, 它.text)
            },
            rewinding: !!回退中们[s.sessionId],
          }
        : {}),
      /**
       * Cmd/Ctrl+回车的调整方向那次请求还没回来：待发条整条置灰（复审 m-C）。那一刻其余几条不在运行时的镜像里，
       * 点取回 / 调整方向只会得「不在待发单上」。
       */
      queueLocked: 调整中的.has(s.sessionId),
      /**
       * 待发单上的取回 / 调整方向（2026-09-23；8.0）：取回的、调整方向时没能重排上的，原文与原图放回这段会话的输入框
       */
      onEditQueue: (id: string, action: "remove" | "redirect") =>
        client
          .get<{ withdrawn?: 撤回的话[] }>("editQueue", { sessionId: s.sessionId, id, action })
          .then((r) => {
            if (r.withdrawn?.length) 退回输入框(s.sessionId, r.withdrawn)
          }),
      /**
       * **到坞里问**（调整方向，2026-09-25，spec §2）：只有主区那段有——坞里那段本来就在坞里。
       * 这句从主区待发单上拿走（原文 + 原图）→ 坞里「另开一段」（与坞格那颗同一条路，`另开到坞`：项目、远端、临时那一处都走它）
       * → 坞打开到「对话」→ 这句接在继承的历史后发出去。主区不动；坞里原来挂着的那段被新的顶掉（侧栏里还在）。
       * 另开或发送失败（包括没处另开）：这句放回主区输入框并出声，不丢。
       * 新那段的写权**先取**（计划风险 7）：坞格的续租是个 effect，挂上那一拍未必已经取到。
       */
      ...(槽 === 主槽 && s.kind === "native"
        ? {
            // 顺序与失败规矩在 `到坞里问` 里（state/ask-in-dock.ts，有单测）。另开之后才失败的：新那段**留在坞里**（审查 n-1）
            onQueueToDock: (id: string) =>
              到坞里问({
                取回: () =>
                  client
                    .get<{ withdrawn?: 撤回的话[] }>("editQueue", { sessionId: s.sessionId, id, action: "remove" })
                    .then((r) => r.withdrawn?.[0]),
                另开: async () => {
                  let 因: string | undefined
                  const 新 = await 另开到坞Ref.current((m) => (因 = m), {
                    agentId: s.agentId,
                    contextFromSessionId: s.sessionId,
                  })
                  if (!新) throw new Error(因 ?? t("坞里没能另开一段"))
                  return 新
                },
                打开: 打开坞里的对话,
                取写权: (新) => client.get("acquireLease", { sessionId: 新, holder: "user" }),
                写: (新, text, images) => 写进去(新, text, images),
                退回: (话) => 退回输入框(s.sessionId, [话]),
                说: note,
                发完: () => {
                  // 新那段的标题由这第一句定、落在后端：重取一次，侧栏那一行才不停在「新会话」（与 onSend 同一个理由）
                  const pid = $activeProjectId.get()
                  if (pid) void loadSessions(client, pid)
                  void loadTempSessions(client)
                },
              }),
          }
        : {}),
      /**
       * 上下文仪表与压缩（2026-09-27）：只有 native 给——外部 agent 的仪表由 `读仪表` 写「读不到」，不去取。
       * 取回来的是**这一段自己的**（主区 / 坞里各取各的），不写全局 `$contextUsage`（那一份归坞里「概览」）。
       */
      ...(s.kind === "native"
        ? {
            取上下文用量: async () => {
              const applyModel = sessionModelSnapshotWriter(s.sessionId)
              const usage = await client.get<import("./panels.js").ContextUsage>("getContextUsage", { sessionId: s.sessionId })
              applyModel(usage)
              return usage
            },
            onCompact: (instructions?: string) => 压缩(s.sessionId, instructions),
          }
        : {}),
      /**
       * **回显**（2026-09-29，A1）：按下发送那一帧先在**这一段自己的槽**里画出这句。它不是第二个事实来源——
       * 真的那条经事件回灌进来时在同一次落地里顶掉它（`transcript-slot.ts` 的 `回显`）。
       * PTY 不给：终端自己回显，后端也不推人话，回显会永远挂着。
       */
      ...(s.kind !== "pty" ? { onEcho: (text: string, images?: readonly string[]) => parseBotCommand(text) ? () => {} : 槽.回显(text, images) } : {}),
      onSend: (text, images, behavior, origin) => {
        const command = parseBotCommand(text)
        if (command) {
          if (槽 !== 主槽 || s.kind !== "native") return Promise.reject(new Error(t("仅主对话支持 Bot 调遣")))
          if (images?.length) return Promise.reject(new Error(t("Bot 调遣请在任务文字中引用文件路径")))
          if (!botProfiles.some(b => b.id === command.botId && b.enabled && !b.archivedAt)) return Promise.reject(new Error(t("这个 Bot 不可用")))
          return botDispatches.send(s.sessionId, text, request => client.get("dispatchBotTask", request)).then(() => {
            // A later intentional repeat is a new task; failed responses retain their request ID.
            queueMicrotask(() => botDispatches.acknowledge(s.sessionId, text))
          })
        }
        // 转录由实际会话事件回灌，发送失败仍返回给 composer 恢复草稿。
        const startGoal = goalInput(text) !== undefined
        if (startGoal && (槽 !== 主槽 || s.kind !== 'native')) return Promise.reject(new Error(t("请在原生 API 主会话中使用持续目标")))
        const direct = origin === 'composer' && 槽 === 主槽 && s.kind === 'native' && !images?.length && !behavior
        const sent = 写进去(s.sessionId, text, images, behavior, startGoal, direct)
        return (behavior === "redirect" ? 锁着调整(s.sessionId, sent) : sent)
          .then(() => {
            /**
             * 标题是第一句话定的，而**它落在后端**——不重取一次，
             * 侧栏会一直显示「新会话」直到下次因为别的原因刷新。
             *
             * **只在还没有标题时取**：之后每句话都取一遍纯属白打 IPC，
             * 而标题一旦定了就不会再变（`setTitleIfAbsent`）。
             */
            if (!s.title) {
              const pid = $activeProjectId.get()
              if (pid) void loadSessions(client, pid)
              /**
               * **临时会话也要重取**（2026-08-11）。
               *
               * 它不属于当前项目，所以上面那一句取不到它——
               * 症状是侧栏上那一行永远停在「新会话」，
               * 而这正是标题这个功能存在的理由（作者：*「会话的 ID
               * 怎么都是一个呢？我很难辨别具体是哪个会话」*）。
               */
              void loadTempSessions(client)
            }
          })
      },
    }
  }

  // **只有 exhausted 才配得上占满全屏。** connecting/reconnecting/degraded
  // 各有各的呈现，由 ConnectionSurface 决定——见它的文件头
  if (connection.phase === "exhausted") {
    return (
      <div className="app-shell">
        <div className="topbar">
          <span className="brand">DAWN Science</span>
        </div>
        {/**
          * **这一处走整页，不是窄栏**（2026-09-16）。这是一条**早退分支**：
          * `exhausted` 时整个屏幕只有顶栏 + `ConnectionSurface` + 状态栏，
          * `.body` 那个网格根本没渲染，**那条窄栏在这里不存在**。
          * 接 `actions.openSettings`（已经是 `开设置栏`）的话，点那颗
          * 「检查配置」（`connection.tsx:52`）只会把一个看不见的状态翻成 `true`，
          * 屏幕上什么都不发生。
          */}
        <ConnectionSurface onRetry={connect} onOpenSettings={() => 打开设置整页()} />
        <div className="statusbar" />
      </div>
    )
  }

  const latestRun = runs[0]

  /**
   * 设置的十四块。**一份两用**（2026-09-16）：整页 `SettingsShell` 与窄栏
   * `SettingsColumn` 读同一份、同一个「当前选中」。
   *
   * 复制成两份的那一刻，「窄栏里少了一项」就会变成一个没人发现的缺陷——
   * 而这正是「两处长得一样的东西，等于没有判据」那条的反面：
   * **同一件事只有一个来源**。
   */
  /**
   * **它是一个 thunk，不是一个数组**（2026-09-16，Task 4 实现时量出来的）。
   *
   * 写成 `const 设置分区: SettingsSection[] = [...]` 的话它**每次 App 渲染都构造一遍**，
   * 而里面几处 section 的 props 带着即时执行的 `.filter()/.map()`。
   * 要害是 App 在流式回复时每个 token 都重渲染——这些变换于是从「进设置时跑一次」
   * 变成「每个字跑一遍」。
   *
   * **没用 `useMemo`**：这个数组依赖十几样 state，依赖数组漏一个就是
   * 「设置里改了东西界面不更新」，而那种缺陷不会报错。
   * **也没用 `设置在场 ? [...] : []`**：它失败时是静默的——将来多一个消费者忘了加
   * 那道判据，拿到的是一个空名单。
   * 写成 thunk 让「按需构造」成为结构上的事实：调用点天然只为自己付这份构造。
   */
  const 设置分区 = (): SettingsSection[] => [
    {
      id: "appearance",
      title: t("外观"),
      icon: <外观图标 className="row-icon" />,
      body: <AppearancePanel />,
    },
    {
      /** 桌面通知（2026-09-27）。与「外观」同属应用级偏好，挨着放 */
      id: "notify",
      title: t("桌面通知"),
      icon: <铃图标 className="row-icon" />,
      body: (
        <DesktopNotifyPanel
          load={载桌面通知}
          save={(patch) => client.get<桌面通知回执>("desktopSetNotify", patch)}
          test={() => client.get<{ shown: boolean; reason?: "unsupported" | "no_exit" }>("desktopTestNotify", {})}
        />
      ),
    },
    {
      id: "atfile",
      title: t("文件引用"),
      icon: <文件图标 className="row-icon" />,
      body: <AtFilePanel 设置={艾特设置} workspace={当前工作区路径} onChange={改艾特设置} />,
    },
    {
      /**
       * 用量（S21，2026-08-16 作者要的）。
       *
       * **摆在「外观」后面、「工具权限」前面**：它是"看"，
       * 后面几块是"配"——一屏里先看后配，比按字母排更像人的顺序。
       */
      id: "usage",
      title: t("用量"),
      icon: <用量图标 className="row-icon" />,
      body: (
        <UsagePanel data={用量} onReload={拉用量} />
      ),
    },
    ...(默认工作区
      ? [
          {
            id: "workspace",
            title: t("工作目录"),
            icon: <文件夹图标 className="row-icon" />,
            body: (
              <WorkspacePanel
                path={默认工作区.path}
                isDefault={默认工作区.isDefault}
                onPick={() => {
                  void client.pickDirectory(默认工作区?.path).then((d) => {
                    // **取消就什么都不做**：改主意不是错误
                    if (d) void 设默认工作区(d)
                  })
                }}
                onReset={() => void 设默认工作区("")}
                {...(下载目录
                  ? {
                      download: {
                        path: 下载目录.path,
                        isDefault: 下载目录.isDefault,
                        onPick: () => {
                          void client.pickDirectory(下载目录.path).then((d) => {
                            // **取消就什么都不做**：改主意不是错误
                            if (d) void 设下载目录(d)
                          })
                        },
                        // **空串 = 回到系统那个下载文件夹**（`store/settings.ts`）
                        onReset: () => void 设下载目录(""),
                      },
                    }
                  : {})}
              />
            ),
          },
        ]
      : []),
    {
      id: "models",
      title: t("模型服务"),
      icon: <模型图标 className="row-icon" />,
      body: (
        <>
  <SettingsPanel
    providers={providers.providers.map((p) => p.providerId)}
    known={knownProviders.providers}
    /** 该 provider 在模型目录里有哪些。**没有就是空**，摘要据此说「没有模型」 */
    modelsOf={(pid) =>
      /**
       * **先问 pi 的目录，再退回配置里那份。**
       * 前者覆盖全部 39 个 provider，后者只覆盖配置用到的——
       * 而「刚加进来的那个」恰恰还没被配置用到。
       */
      knownProviders.models?.[pid] ??
      providers.providers.find((p) => p.providerId === pid)?.available ??
      []
    }
    {...(knownProviders.needsBaseUrl
      ? { needsBaseUrl: knownProviders.needsBaseUrl }
      : {})}
    {...(knownProviders.anthropicProtocol
      ? { anthropicProtocol: knownProviders.anthropicProtocol }
      : {})}
    {...(knownProviders.connections
      ? { connections: knownProviders.connections }
      : {})}
    // The form handles errors. Resolving a failed connection write here would
    // let it continue saving the key against the previous endpoint.
    onSaveConnection={(providerId, conn) =>
      client
        .get("setProviderConnection", { providerId, ...conn })
        /**
         * **三份都要重取。** 连接一变，可选 provider（自定义端点会
         * 出现在目录里）、agent 列表（配了就自动有一个）、
         * 以及这一行自己要显示的值，全都变了。
         */
        .then(() =>
          Promise.all([
            client
              .get<typeof knownProviders>("listKnownProviders", {})
              .then(setKnownProviders),
            loadProviders(client),
          ]),
        )
    }
    {...(knownProviders.problem ? { knownProblem: knownProviders.problem } : {})}
    // 「测试连通」（协议 8.7）：只问一句、不落盘；失败是回话的一部分（ok: false），不走 `fail`
    onTest={(req) => client.get<测试回话>("testProviderKey", req)}
    unusable={providers.unusable}
    credentials={creds}
    onSet={(id, secret) =>
      client
        .get("setCredential", { providerId: id, secret })
        /**
         * **也要重取 agent 列表。**
         * 填了 key 之后那个 provider 自动就有 agent 了
         * （见 backend 的「填了 key 就够了」），
         * 不重取的话选择器还是旧的——而那正是作者说的
         * 「设置完还是看不到 kimi」。
         */
        .then(() => Promise.all([loadCredentials(client), loadProviders(client)]))
        /**
         * **验证确定没过就弹出来**（2026-09-28 作者：*「添加完 API 之后，报错了还要弹出来」*）。
         * 此前只在那一行底下写一句红字，框一关、行一收就看不见了。「没能判定」（超时、连不上）不弹——见 `key没通过`。
         */
        .then(() => {
          const 话 = key没通过($providers.get().unusable, id)
          if (话) 设key没过({ title: tf("{0} 的 key 没通过验证", id), detail: 话 })
        })
    }
    onDelete={(id) =>
      client
        .get("deleteCredential", { providerId: id })
        .then(() => Promise.all([loadCredentials(client), loadProviders(client)]))
    }
  />
        </>
      ),
    },
    {
      /**
       * **ACP 适配器**（2026-08-19，作者要的）。
       *
       * 作者：*「你现在要在选择模型的地方加上我们之前开发 ACP 的东西，
       * 否则岂不是白开发了。」*
       *
       * 那一整套 2026-08-16 就做完了（runtime、权限卡、
       * 模型旁边那个 ACP 标记），**缺的只是「怎么把一个加进来」**——
       * 此前只能自己打开 `providers.yaml` 手写一段。
       *
       * **排在「模型服务」后面**：两者是同一类事（这个应用能跟谁说话），
       * 而这一类里 native 那条是绝大多数人唯一会用到的。
       */
      id: "acp",
      title: t("ACP 适配器"),
      icon: <模型图标 className="row-icon" />,
      body: (
        <AcpPanel
          agents={providers.agents
            .filter((a) => a.kind === "acp")
            .map((a) => ({ agentId: a.agentId, remoteCapable: 能上服务器(a) }))}
          onSetRemoteCapable={(agentId, on) =>
            client
              .get("setAcpRemoteCapable", { agentId, remoteCapable: on })
              // 与加／删同一条：改完立刻重取，不说半真的话
              .then(() => loadProviders(client))
              .catch(fail)
          }
          onAdd={(a) =>
            client
              .get("addAcpAgent", a)
              /**
               * **加完立刻重取 agent 列表**：不重取的话，
               * 界面说「已添加」而模型选择器还是旧的——
               * 而那正是作者当初在 kimi 那件事上撞到的同一种半真的话。
               */
              .then(() => loadProviders(client))
              .catch(fail)
          }
          onRemove={(agentId) =>
            client
              .get("removeAgent", { agentId })
              .then(() => loadProviders(client))
              .catch(fail)
          }
        />
      ),
    },
    {
      id: "kernels",
      title: t("内核"),
      icon: <终端图标 className="row-icon" />,
      body: connectionId ? (
        currentServer ? <KernelsPanel
          key={connectionId}
          remoteLabel={currentServer.label}
          interpreters={currentServer.interpreters ?? {}}
          onSetInterpreter={(language, path) => saveRemoteInterpreter(connectionId, language, path)}
          onProbe={probeCurrentInterpreters}
        /> : <p className="field-error" role="alert">{t("未找到当前会话的服务器配置")}</p>
      ) : (
        <>
          <KernelsPanel
            {...kernels}
            interpreters={interpreters}
            onRefresh={refreshKernels}
            onSetInterpreter={saveInterpreter}
            onProbe={探测解释器}
            autoProbe
          />
          <LocalToolsPanel client={client} />
        </>
      ),
    },
    /* ── 扩展（2026-08-23）：从侧栏并进来的五屏，原样挂在这儿——作者：「前 4 个内容保留，剩下的都并入设置」 ── */
    {
      id: "skills",
      group: t("扩展"),
      title: t("Skills"),
      icon: <技能图标 className="row-icon" />,
      count: 技能数,
      body: (
/**
 * **Agent Skills**（S20，2026-08-15）。
 * 按项目问：项目级 `.dawn/skills/` 会追加几个；没有当前项目时
 * 只有自带与全局那些——**那不是错误，是实情**。
 */
<AgentSkillsView
  key={`${projectId ?? "global"}:${sessionId ?? "none"}`}
  load={载技能}
  actions={{
    listFiles: filePath => client.get('listInstalledSkillFiles', { filePath, ...(projectId ? { projectId } : {}) }),
    readFile: (filePath, path) => client.get('readInstalledSkillFile', { filePath, path, ...(projectId ? { projectId } : {}) }),
    setTags: (filePath, tags, reset) => client.get('setSkillTags', { filePath, ...(reset ? { reset: true } : { tags }), ...(projectId ? { projectId } : {}) }),
    setBulkInvocation: (filePaths, mode) => client.get('setSkillsInvocation', { filePaths, mode, ...(projectId ? { projectId } : {}) }),
    ...(sessionId ? { refreshSession: () => client.get<{ count: number; problems: { path: string; reason: string }[] }>('refreshSessionSkills', { sessionId }) } : {}),
    refreshSessionReason: !sessionId ? t("打开内置会话后可刷新当前会话技能。") : session?.kind !== 'native' ? t("外部 agent 的技能由其自身管理。") : undefined,
    setInvocation: (filePath, mode) => client.get("setSkillInvocation", { filePath, mode }),
    discovery: {
      search: (query, source) => client.get("searchSkillCatalog", {query, ...(source ? {source} : {})}),
      inspect: (url, ref) => client.get("inspectGithubSkills", {url, ...(ref ? {ref} : {})}),
      preview: (skill) => client.get("previewGithubSkill", {url: skill.url, ref: skill.ref, path: skill.path, commit: skill.commit}),
      readFile: (previewId, path) => client.get("readSkillPreviewFile", {previewId, path}),
      discard: (previewId) => client.get("discardSkillPreview", {previewId}),
      install: (previewId, to) => client.get("installGithubSkill", {previewId, to, ...(projectId && !session?.remote ? {projectId} : {})}),
      origin: (filePath) => client.get("getSkillOrigin", {filePath}),
    },
    onChanged: 名册变了,
    importSkill: (req) => client.get<导入回执>("importSkill", { ...req, ...(req.to === "project" && projectId ? { projectId } : {}) }),
    deleteSkill: (filePath) => client.get("deleteSkill", { filePath }),
    pickDirectory: () => client.pickDirectory(默认工作区?.path),
    hasProject: Boolean(projectId) && !session?.remote,
    问: 问一句,
  }}
/>
      ),
    },
    {
      /**
       * 记忆(2026-08-25,学自 dsh-memory-evolve):三轨确认制长期记忆。
       * 角标 = 待确认数(0 不显示)——0 也挂数字就成了噪音。
       */
      id: "memory",
      group: t("扩展"),
      title: t("记忆"),
      icon: <记忆图标 className="row-icon" />,
      count: 记忆待确认数 || undefined,
      body: (
<MemoryPanel client={client} workspace={当前工作区路径} onChanged={名册变了} />
      ),
    },
    {
      id: "subagents",
      group: t("扩展"),
      title: t("子 Agent"),
      icon: <对话图标 className="row-icon" />,
      count: 子agent名册.length,
      body: (
<SubagentsView
  load={载子agent}
  actions={{
    setEnabled: (filePath, enabled) => client.get("setSubagentEnabled", { filePath, enabled }),
    importSubagents: (req) => client.get<导入回执>("importSubagents", { ...req, ...(req.to === "project" && 子agent项目id ? { projectId: 子agent项目id } : {}) }),
    deleteSubagent: (filePath) => client.get("deleteSubagent", { filePath }),
    pickDirectory: () => client.pickDirectory(默认工作区?.path),
    问: 问一句,
    hasProject: Boolean(子agent项目id),
    onChanged: 名册变了,
  }}
/>
      ),
    },
    {
      id: "plugins",
      group: t("扩展"),
      title: t("插件"),
      icon: <插件图标 className="row-icon" />,
      count: 插件开着数,
      body: (
<PluginsView
  load={载插件}
  onFlag={async (pluginId, family, on) => {
    await client.get("setPluginFlag", { pluginId, ...(family ? { family } : {}), on })
    // 「扩展」那一行的数靠这一条报给启动期那份 effect——同一条「名册动过了」频道
    名册变了()
  }}
/>
      ),
    },
    {
      id: "mcp",
      group: t("扩展"),
      title: t("MCP 服务器"),
      icon: <设置图标 className="row-icon" />,
      count: MCP开着数,
      body: (
/**
 * MCP 那一屏（2026-08-15）。
 *
 * **按项目问**：项目级 `.dawn/mcp.yaml` 会追加几台，
 * 没有当前项目时就只有全局那些——那不是错误，是实情。
 */
<McpView
  load={载MCP}
  问={问一句}
  onTest={(name) =>
    client.get<{ ok: boolean; error?: string; tools: { name: string }[] }>(
      "testMcpServer",
      projectId ? { name, projectId } : { name },
    )
  }
  onFlag={async (name, flag, value, fingerprint) => {
    await client.get("setMcpFlag", { name, flag, value, ...(fingerprint ? { fingerprint } : {}) })
    // 「先别连它」拨完这一行的数就该跟着掉——同一条「名册动过了」频道
    名册变了()
  }}
  onSecret={async (name, varName, secret) => {
    await client.get("setMcpSecret", { name, varName, secret })
  }}
  onAdd={async (json) => {
    const r = await client.get<{ name: string; needsSecrets: string[] }>("saveMcpServer", { json })
    名册变了()
    return r
  }}
  onRemove={async (name) => {
    await client.get("removeMcpServer", { name })
    名册变了()
  }}
/>
      ),
    },
    {
      id: "assistant",
      group: t("扩展"),
      title: t("远程助理"),
      icon: <手机图标 className="row-icon" />,
      body: (
<RemoteAssistantView
  load={载微信状态}
  问={问一句}
  startLogin={() => client.get("weixinStartLogin", {})}
  submitCode={(code) => client.get("weixinSubmitCode", { code })}
  cancelLogin={() => client.get("weixinCancelLogin", {})}
  unbind={() => client.get("weixinUnbind", {})}
  sessions={微信可绑的}
  bindSession={(sessionId) => client.get("weixinBindSession", { sessionId })}
  openSession={(id) => {
    setActiveSessionId(id)
    setView("conversation")
  }}
  loadNotify={载微信通知}
  setNotify={(patch) => client.get("weixinSetNotify", patch)}
  feishu={{
    load: 载飞书状态,
    startLogin: () => client.get("feishuStartLogin", {}),
    cancelLogin: () => client.get("feishuCancelLogin", {}),
    unbind: () => client.get("feishuUnbind", {}),
    bindSession: (sessionId) => client.get("feishuBindSession", { sessionId }),
    loadNotify: 载飞书通知,
    setNotify: (patch) => client.get("feishuSetNotify", patch),
  }}
/>
      ),
    },
    {
      id: "about",
      group: t("扩展"),
      title: t("关于"),
      icon: <概览图标 className="row-icon" />,
      /**
       * **没有新版时它也在**：这是「我装的是哪一版」唯一说得出口的地方。
       * 只在有新版时才出现的话，人想核对版本号时会找不到任何东西。
       */
      body: <关于一格 回执={更新回执} 动作={更新动作} 查着={更新查着} />,
    },
  ]
  const 会话页签 = view === "conversation" && session && session.kind !== "pty" ? (() => {
    const 远端 = session.remote?.connectionId
    const 项目 = projects.find((p) => p.projectId === session.projectId)
    // 侧栏「会话」那一组的也不画（与坞的 `t:` 同一个判据；宿主可能是占着临时根的普通项目，只看 `temporary` 会漏）
    if (!远端 && (!项目 || 项目.temporary || 在会话那一组(session, tasks))) return null
    // 远端会话住在 `tempSessions`（2026-08-23 审查抓的：只筛 `sessions` 时远端那一条分栏永远是空的）
    const 同处 = (远端 ? tempSessions : sessions).filter((x) => 能进坞(x) && !x.archivedAt && (!closedSessionTabs.has(x.sessionId) || x.sessionId === session.sessionId) && (远端
      ? x.remote?.connectionId === 远端 && x.remote.projectPath === session.remote?.projectPath
      : !x.remote && x.projectId === session.projectId))
    if (!同处.some(x => x.sessionId === session.sessionId)) 同处.push(session)
    return (
      <SessionTabs
        topbar
        tabs={同处.map((x) => ({ sessionId: x.sessionId, title: x.title ?? t("新会话"), running: 跑着的会话.has(x.sessionId), unread: 未读的.has(x.sessionId), pinned: x.pinned, inDock: x.sessionId === 侧边id, canDock: 能进坞(x) }))}
        current={session.sessionId}
        onPick={(id) => {
          标未读(id, false)
          setActiveSessionId(id)
        }}
        onClose={(id) => {
          setClosedSessionTabs(previous => new Set([...previous, id]))
          // 关掉当前这段之前，先跳到相邻的一段，别把人晾在空屏上
          if (id === session.sessionId) {
            const 兄弟 = 同处.find((x) => x.sessionId !== id)
            setActiveSessionId(兄弟?.sessionId)
          }
        }}
        onReorder={reorderSessions}
        onSessionActions={(id) => {
          const target = 同处.find(x => x.sessionId === id)
          if (!target) return undefined
          const task = tasks.find(x => x.sessionId === id)
          return {
            onRename: title => renameSession(target, title),
            onPin: () => pinSession(target, !target.pinned),
            onArchive: () => archiveSession(target),
            onMarkUnread: () => 标未读(id, true),
            onMove: direction => moveSession(target, direction),
            onFileProject: task && target.remote && connections.some(c => c.id === target.remote?.connectionId) ? () => setFilingSession(target) : undefined,
            onExtra: task ? action => sessionExtra(target, task, action) : undefined,
            onDelete: () => askDeleteSession(target),
          }
        }}
        /**
         * 右键「放进坞里」（侧边对话，2026-09-24）。**同一段只在一处、主区赢**（Task 5 那个 effect）：
         * 放的是主区这段，就得先把主区切到同处另一段——与上面 `onClose` 同一条——
         * 而且**与挂进坞同步做完、中间不许有 await**，否则「主区赢」那一拍会把刚挂上的又拿下来。
         * 同处没有别的可切：说一句，不做（放进去主区就空了，而且远端那边连「地方」都跟着没了）。
         */
        onPutInDock={(id) => {
          const target = 同处.find(x => x.sessionId === id)
          if (target) 放会话进坞(target)
        }}
        onNew={currentIssue ? undefined :
          远端
            ? () => {
                const c = connections.find((x) => x.id === 远端)
                if (c) void startRemoteSession({ id: c.id, label: c.label }, remoteProjectOption(session.remote))
              }
            : 项目
              ? () => void 新建任务({ workspace: 项目.workspace }).catch(fail)
              : undefined
        }
      />
    )
  })() : null
  const relocationServer=connections.find(c=>c.id===relocating?.connectionId)
  return (<FolderIssues.Provider value={folderState.issues}><RecoverFolder.Provider value={issue=>{void recoverFolder(issue).catch(fail)}}><PdfReadingProvider onStudyReference={literature.fromDock} client={client} origin={literature.origin} scope={pdfReadingScope} root={ownerWorkspacePath} sessionId={sessionId} onMainAsk={askPdfInMain} onSideAsk={askSelectionInSide} onOpen={path => { if (selectedBrowserPath === path && fileContent?.kind === "pdf") { 点开文件面板(); setFilePreviewOpen(true) } else openBrowserFile(path) }} onError={fail}><>
    {/* 工作台在首页时处于 hidden / inert，两个入口的移除确认都要能接收焦点。 */}
    <ConfirmDialog request={confirming} onCancel={() => setConfirming(undefined)} />
    {appPage === 'home' ? <div className="app-shell app-home-shell" inert={!!confirming || (向导中 && !跳过向导)}>
      <AppHome client={client} projects={projects} connections={connections} onProjectsLoaded={setProjects} ready={ready}
        workspaceMode={dockOpen ? 'terminal' : 'conversation'}
        onEnterMode={mode => {
          setBrowseAllProjects(true)
          if (mode === 'conversation') return enterHomeConversation()
          setView('conversation')
          setDockOpen(true)
        }}
        onEnterWorkbench={() => { setBrowseAllProjects(true); showWorkbench() }}
        onNewRemoteSession={async (connectionId, path) => {
          const server = connections.find(c => c.id === connectionId)
          if (!server) throw new Error(t("这台服务器已经不在连接列表里了"))
          const revision = appPageRevision()
          if (server.state.kind !== "ready" && !await connectRemote(server.id))
            throw new Error(t("未能连接服务器，请检查服务器设置后重试"))
          if (appPageRevision() === revision) await enterServerProject(server, path)
        }}
        onCreateProject={() => setHomeProjectDialog({ revision: appPageRevision() })}
        onRemoveProject={askDeleteProject}
        onEditProject={project => setHomeProjectDialog({ project, revision: appPageRevision() })}
        onToggleFavorite={async project => {
          const saved = await client.get<ProjectSummary>('updateProject', { projectId: project.projectId, favorite: !project.favorite })
          setProjects($projects.get().map(row => row.projectId === saved.projectId ? saved : row))
        }}
        onNewChat={() => enterHomeProject()}
        onOpenProject={enterHomeProject}
        onChooseProject={async () => {
          const pageRevision = appPageRevision()
          const selected = await chooseWorkspaceDirectory(undefined, true)
          if (selected && appPageRevision() === pageRevision) await enterHomeProject($projects.get().find(project => project.projectId === selected.projectId))
        }}
        onOpenSession={async selected => {
          const pageRevision = appPageRevision()
          // Install summaries before selecting: another project's session is not in the active cache yet.
          const temporary = projects.find(project => project.projectId === selected.projectId)?.temporary
          const latest = await client.get<SessionSummary[]>(temporary ? 'listTemporarySessions' : 'listSessions', temporary ? {} : { projectId: selected.projectId })
          // A newer page or guide intent owns navigation and the active selection.
          if (appPageRevision() !== pageRevision) return
          if (!latest.some(row => row.sessionId === selected.sessionId && !row.archivedAt)) throw new Error(t("这段会话已不在最近列表中，请刷新后重试。"))
          await enterHomeConversation(() => {
            if (temporary) setTempSessions(latest)
            else { setSessions(latest); setActiveProjectId(selected.projectId) }
            标未读(selected.sessionId, false)
            setActiveSessionId(selected.sessionId)
          })
        }} />
      <footer className="statusbar app-home-status"><span>{t("本机")}</span><div>
        <Button variant="ghost" size="status" onClick={打开首次引导}><导航图标 />{t("导航栏")}</Button>
        <Button variant="ghost" size="status" onClick={() => { showWorkbench(); 开设置栏('about') }}>{更新回执?.状态.当前 ? `v${更新回执.状态.当前.replace(/^v/, '')}` : '—'}</Button>
      </div></footer>
    </div> : null}
    <div className="app-shell" hidden={appPage === 'home'} inert={appPage === 'home' || (向导中 && !跳过向导)} data-sidebar-collapsed={sidebarCollapsed} style={{ "--dawn-sidebar-content-w": `${sidebarWidth}px` } as React.CSSProperties}>
      <Topbar active={appPage !== 'home' && !(向导中 && !跳过向导)}>
        <TopbarNavigation
          back={<HomeButton onClick={() => { 设快捷键开着(false); 设搜索开着(false); closePalette(); showHome() }} />}
          brandHint={t("新建任务")} brandOpensDialog onBrand={() => openTaskDialog()}
          sidebarWidth={sidebarWidth} sidebarOpen={!sidebarCollapsed} sidebarRef={侧栏按钮}
          onToggleSidebar={toggleSidebar}
          shortcutsOpen={快捷键开着} shortcutsRef={快捷键按钮}
          onShortcuts={() => {
            设搜索开着(false); 设搜索词(""); 设搜索模式("名字"); closePalette(); 设快捷键开着(true)
          }}
        />
        <div className="topbar-conversation" data-tabs={Boolean(会话页签)}>
          {会话页签 ? <div className="topbar-session-group"><文件夹描边图标 className="conv-title-icon" />{会话页签}</div> : null}
          <div className="topbar-conversation-slot" ref={setConversationHeaderTarget} />
        </div>
        {/**
          * **「返回」对所有非对话屏都给**（2026-08-10）。
          *
          * 作者：*「当我们点开项目概览和文件的时候，我们没有关闭窗口。」*
          * 此前只有设置屏有返回，项目概览与文件**进得去出不来**——
          * 只能靠去侧栏点一个会话，而那是「切会话」，不是「关掉这一屏」。
          */}
        {view !== "conversation" && view !== "settings" ? (
          <Button variant="ghost" size="sm" data-tooltip={t("返回对话")} onClick={() => setView("conversation")}>
            {t("返回")}
          </Button>
        ) : null}
        {/**
          * **设置搬去了左下角**（2026-08-11，作者：*「设置可以放到 App 的左下角」*）。
          * 顶栏只留「返回」——它是**这一屏的动作**，而设置是**去另一屏**，
          * 后者跟「项目概览 / 文件」是同一类，所以它们排在一起。
          */}
        {view === "settings" ? (
          /**
           * **走 `关掉设置()`，不是裸的 `setView("conversation")`**（2026-09-16）。
           * 开设置那一下可能顶掉了坞里的一位房客；只翻 `$view` 的话设置没了、
           * 那位房客也回不来——右边那一列从此空着，而屏幕上没有任何东西说明为什么。
           * 「窄栏和整页都由 `关掉设置` 收场」是 `state/settings-column.ts` 立的规矩。
           */
          <Button variant="ghost" size="sm" data-tooltip={t("返回对话")} onClick={关掉设置}>
            {t("返回")}
          </Button>
        ) : null}
        {/**
          * **右侧坞的入口，钉在顶栏最右**（`feat/远端文件` · 批 1，2026-08-17）。
          *
          * 与左边那颗「折叠侧栏」同一条理由：坞关上之后，长在坞里的按钮
          * 自己也没了，这个能力就只剩一条藏在别处的出路。
          * 顶栏横跨整个窗口，**开着关着都在同一个位置**。
          */}
        {appPage === 'workbench' && !(向导中 && !跳过向导) && literature.inbox}
        {inConversation && editorScope && <SessionLayoutMenu layout={layout.layout} geometry={layout.geometry} change={applyLayout}
          panel={rightDockOpen && rightDockTenant !== 'code' ? rightDockTenant : undefined} onAction={arrangeSession} />}
        <DockSwitch
          onIDE={editorScope ? toggleIDE : undefined}
          editing={editing}
          pinned={!!pinnedScope}
          onPin={layout.active ? undefined : () => {
            if (floatingTool) setRightDockTenant('code')
            $pinnedEditorScope.set(pinnedScope ? undefined : editorScope?.key)
          }}
          open={rightDockOpen}
          tenant={rightDockTenant}
          onToggle={() => {
            // 这一下要是「开」，设置栏就得先让开（2026-09-16）——右边那一列只有一个位置，
            // 不顶掉它坞只会在状态里开着，屏幕上还是设置栏
            if (editing && rightDockTenant !== 'code') { closeTool(); return }
            if (editing) {
              if (layout.active) $pinnedEditorScope.set(editorScope?.key)
              setRightDockTenant(editorReturnTenant.current)
              return
            }
            if (!rightDockOpen) 坞上位()
            setRightDockOpen(!rightDockOpen)
          }}
        />
      </Topbar>

      {快捷键开着 ? <ShortcutPanel onClose={() => 设快捷键开着(false)} returnFocusRef={快捷键按钮} /> : null}
      {搜索开着 ? <SearchPanel
        query={搜索词} mode={搜索模式} focusSignal={搜索聚焦} returnFocusRef={sidebarCollapsed ? 侧栏按钮 : 搜索按钮}
        projects={projects} tasks={tasks}
        sessionOf={id => tempSessions.find(x => x.sessionId === id) ?? sessions.find(x => x.sessionId === id)}
        serverName={id => connections.find(x => x.id === id)?.label}
        onChange={设搜索词} onMode={设搜索模式}
        onClose={() => { 设搜索开着(false); 设搜索词(""); 设搜索模式("名字") }}
        onProject={id => {
          setActiveProjectId(id); setActiveSessionId(undefined); setView("conversation")
          设搜索开着(false); 设搜索词(""); 设搜索模式("名字")
        }}
        onTask={task => {
          if (!task.sessionId) {
            note(t("这个任务还没有活动的对话——重启之后需要重新拉起（T3 后半）"))
            return
          }
          void 回到那段(task.sessionId, 回段依赖()).catch(fail)
          设搜索开着(false); 设搜索词(""); 设搜索模式("名字")
        }}
        content={<ContentSearchResults query={搜索词} search={全文搜} onOpen={(card, hit) => {
          const result = 打开搜到的(card, hit)
          设搜索开着(false); 设搜索词(""); 设搜索模式("名字")
          return result
        }} />}
      /> : null}

      {/* 不可逆操作的确认。**自己写的**——Electron 里 confirm() 直接抛错 */}
      {filingSession && filingServer && <FileRemoteSessionDialog client={client} session={filingSession} server={filingServer}
        onClose={() => setFilingSession(undefined)} onSaved={async () => {
          await Promise.all([loadConnections(client), loadTempSessions(client)])
          setFilingSession(undefined)
        }} />}
      {projectPicker && <RemoteProjectDialog client={client} target={projectPicker}
        onClose={() => setProjectPicker(undefined)} onSaved={saveRemoteProject} />}
      {layoutTarget && <AnalysisLayoutDialog client={client} target={layoutTarget}
        onSaved={目录批次完成} onClose={() => setLayoutTarget(undefined)} />}
      {homeProjectDialog ? <ProjectDialog client={client} project={homeProjectDialog.project} defaultParent={默认工作区?.path}
        serverProject={homeProjectDialog.editServer && {
          ...homeProjectDialog.editServer, workspace: homeProjectDialog.editServer.path,
          save: async (name, description) => {
            const { connectionId, path } = homeProjectDialog.editServer!
            await client.get("updateRemoteProject", { connectionId, path, name, description })
            await loadConnections(client)
            setHomeProjectDialog(undefined)
          },
        }}
        creation={homeProjectDialog.project || homeProjectDialog.editServer ? undefined : {
          task: !!homeProjectDialog.task,
          initialServer: homeProjectDialog.initialServer,
          addedServer: homeProjectDialog.addedServer,
          connections,
          unavailable: 远端能用的agentIds.length ? undefined : t("当前模型不支持远端会话，请在设置中添加支持服务器的模型"),
          onAddServer: addServer,
          onLocalTask: async workspace => {
            const selected = workspace ? await chooseWorkspaceDirectory(workspace, true) : undefined
            setHomeProjectDialog(undefined)
            if (appPageRevision() !== homeProjectDialog.revision) return
            await enterHomeConversation(() => {
              回到初始画面()
              if (selected) {
                setActiveProjectId(selected.projectId)
                setHomeWorkspaceIntent({ path: selected.path })
                设刚选的工作区(selected.path)
              }
            })
          },
          onRemote: async (server, path, scienceLayout) => {
            if (homeProjectDialog.task || !path) {
              const id = await startRemoteSession(server, { 不切过去: true, ...(path ? { remoteProjectPath: path } : {}) })
              if (!id) throw new Error(t("未能创建远端会话，请检查服务器设置后重试"))
              setHomeProjectDialog(undefined)
              if (appPageRevision() === homeProjectDialog.revision) await enterHomeConversation(() => setActiveSessionId(id))
              return
            }
            const owner = {connectionId:server.id, path}
            await loadConnections(client)
            let retryLayout = false
            if (scienceLayout) {
              try {
                const plan = await client.get<ResponseOf<"previewScienceLayout">>("previewScienceLayout", owner)
                if (plan.root !== path) throw new Error(t("会话目录已变化，请重新选择项目文件夹"))
                await client.get("initScienceLayout", { ...owner, revision: plan.revision })
                目录批次完成()
              } catch (error) {
                fail(error)
                retryLayout = true
              }
            }
            setHomeProjectDialog(undefined)
            if (appPageRevision() !== homeProjectDialog.revision) return
            await enterServerProject(server, path)
            if (retryLayout) setLayoutTarget({ ...owner, label: server.label })
          },
        }}
        onClose={() => setHomeProjectDialog(undefined)} onSaved={saved => {
        const previous = $projects.get()
        setProjects(previous.some(row => row.projectId === saved.projectId) ? previous.map(row => row.projectId === saved.projectId ? saved : row) : [saved, ...previous])
        const shouldEnter = !homeProjectDialog.project && appPageRevision() === homeProjectDialog.revision
        setHomeProjectDialog(undefined)
        if (shouldEnter) enterHomeProject(saved)
      }} /> : null}
      <NoticeDialog notice={key没过} onClose={() => 设key没过(undefined)} />

      {/**
        * 添加 / 编辑一台服务器（②-B · R3）。
        *
        * **删除走已有的那个确认框**，不另造一份：不可逆的动作只有一种问法，
        * 两份实现迟早有一份忘了说「会连带删掉什么」。
        */}
      {connDraft ? (
        <ConnectionDialog
          draft={connDraft}
          nested={!!homeProjectDialog}
          saving={connSaving}
          connectAfterSave={connIntent === "add"}
          {...(connProblem ? { problem: connProblem } : {})}
          onCancel={() => {
            setConnDraft(undefined)
            setConnProblem(undefined)
          }}
          onSave={(d) => void saveConnection(d)}
          {...(connDraft.id && connIntent === "edit"
            ? {
                /**
                  * 这台服务器上的解释器（远程内核，2026-09-03）。只有编辑已有的那台才给——
                  * 新建时还没有 id，探不了也存不了。存完重拉名单，回显以库里的为准。
                  */
                interpreters: connections.find((c) => c.id === connDraft.id)?.interpreters,
                onProbeInterpreters: () => client.get<探测结果>("probeInterpreters", { connectionId: connDraft.id }),
                onPickInterpreter: (language: 内核语言, path: string) => saveRemoteInterpreter(connDraft.id!, language, path),
                onRemove: () => {
                  const id = connDraft.id!
                  const 名字 = connDraft.label
                  setConnDraft(undefined)
                  setConfirming({
                    title: tf("删除服务器「{0}」？", 名字),
                    detail: (
                      <p>
                        {t("会断开这台机器的连接，并把它的登录口令从系统钥匙串里删掉。")}
                      </p>
                    ),
                    safety: t("那台服务器上的文件不会有任何变化。"),
                    confirmLabel: t("删除"),
                    onConfirm: () => {
                      void client
                        .get("removeConnection", { id })
                        .then(() => loadConnections(client))
                        .catch((e: unknown) =>
                          setConnProblem(e instanceof Error ? e.message : String(e)),
                        )
                    },
                  })
                },
              }
            : {})}
        />
      ) : null}

      {/**
        * **宽度由内联变量给，不由 CSS 里那个常数给**（2026-08-13）。
        *
        * 实际宽度统一由 workbench-layout 根据窗口、比例偏好与可用空间计算，
        * 顶栏、网格、拖动条和文件单双栏使用同一结果。
        *
        * 折叠 = 宽度 0 + `.side-collapsed`。**不用 `display: none`**：
        * 那样 0.25s 的收合动画没有中间态，一下就没了。
        */}
      <div
        ref={layout.body}
        data-session-layout={layout.active || undefined}
        data-short-panes={layout.active ? layout.geometry.short.join(' ') : undefined}
        data-wide-rows={layout.active ? layout.geometry.wideRows.join(' ') : undefined}
        data-split-chat={splitChat || undefined}
        className={`body${sidebarCollapsed ? " side-collapsed" : ""}`}
        style={
          {
            ...(layout.active ? layout.geometry.styles : {}),
            "--dawn-sidebar-w": sidebarCollapsed ? "0px" : `${sidebarWidth}px`,
            "--dawn-main-min-w": `${workbenchLayout.mainMin}px`,
            /**
             * 坞那一列的宽度。**关着时是 0，不是 `display: none`**——
             * 与折叠同一条：后者没有中间态，一下就没了，人看不出「它去哪了」。
             */
            /**
             * **两种房客有一个在就得给宽度**（2026-09-16）：设置栏与坞共用这一条轨道，
             * 而那条不变式保证设置栏开着时 `rightDockOpen` 必定是 `false`——
             * 只看后者的话设置栏会画进一条 0 宽的轨道里，点「设置」什么都看不见。
             */
            "--dawn-dock-w": rightDockOpen || 设置栏开着 ? `${rightDockWidth}px` : "0px",
            /**
             * **内容的宽度不跟着收**（2026-08-15 作者报的）。
             *
             * 折叠动的是列宽，而里面的东西默认跟着列宽走——于是那 0.25 秒里
             * 每一行都在被压窄、重排，作者看到的就是这个
             * （判据量到中途从 204px 挤到 24px）。
             *
             * 好的收合是**内容保持原宽、整体滑出去被裁掉**。所以这里再给一个
             * 变量：它**永远是展开时的宽度**，收起时也不变。
             */
            "--dawn-sidebar-content-w": `${sidebarWidth}px`,
          } as React.CSSProperties
        }
      >
        <SessionSidebar
          workspaceFolders={workspaceFolders}
          showAllProjects={browseAllProjects}
          workspaceActions={<>
            <Button
              ref={搜索按钮} variant="ghost" size="icon" className="side-search-toggle"
              aria-label={t("搜索")} aria-haspopup="dialog" aria-expanded={搜索开着}
              onClick={() => { 设快捷键开着(false); closePalette(); 设搜索开着(true); 设搜索聚焦(n => n + 1) }}
            ><搜索图标 /></Button>
            <Button variant="ghost" size="icon" aria-label={t("添加工作区文件夹")}
              onClick={() => { void chooseWorkspaceDirectory().then(p => { if (p) addWorkspaceFolder(p.path) }) }}>
              <新增文件夹图标 />
            </Button>
          </>}
          更新入口={<更新侧栏行 回执={更新回执} 动作={更新动作} />}
          /**
           * 服务器那一列的名字（2026-08-14）。
           * **取不到就让侧栏显示连接 id**——不在这里编一个占位名字。
           */
          服务器名={(id) => connections.find((c) => c.id === id)?.label}
          {...(刚选的工作区 ? { 刚选的工作区 } : {})}
          /** **临时项目不进项目列表**：它们的会话在上面那一列 */
          projects={projects.filter((p) => !p.temporary)}
          /**
           * **能参与拖拽排序的全部会话**（2026-08-19 从 `sessions` 改名，见那一侧的注）。
           *
           * **终端不进来**：它们在下面那条 dock 里，根本不在任何一列上，
           * 也就无所谓排序。
           *
           * **远端那些要进来**（2026-08-19 修）。这里从前跟着写了一句
           * `&& !x.remote`，理由是「远端会话不在这一列，两处都列的话同一段
           * 对话会出现两次」——那句话在 2026-08-11 是对的，因为这个 prop
           * 当时**就是那一列要渲染的东西**。2026-08-14 侧栏三列改成由 `tasks`
           * 驱动之后，它只剩排序一个用途，**那条理由随之失效，过滤却留了下来**。
           * 后果：服务器收纳里的行 `draggable` 照给、落点线照画，
           * 松手时 `drop()` 在这个集合里查不到 from/to，一声不吭地 return——
           * 作者报的「服务器里面的会话，我不能挪动鼠标更换位置」。
           */
          排序全集={排序会话}
          /** 展开那个项目里的会话，嵌在它自己那一行下面 */
          projectSessions={sessions.filter((x) => x.kind !== "pty")}
          agents={agentIds}
          agentLabel={agentLabel}
          onDeleteProject={id => void askDeleteProject(id).catch(fail)}
          onEditProject={project => setHomeProjectDialog({ project, revision: appPageRevision() })}
          onProjectLayout={id => setLayoutTarget({ projectId: id })}
          activeProjectId={projectId}
          activeSessionId={sessionId}
          view={view}
          onPickProject={(id) => {
            const project = projects.find(row => row.projectId === id)
            setHomeWorkspaceIntent({ path: project?.workspace })
            设刚选的工作区(project?.workspace)
            setActiveProjectId(id)
            setActiveSessionId(undefined)
            setView("conversation")
          }}
          onPickSession={(id) => {
            标未读(id, false)
            setActiveSessionId(id)
            setView("conversation")
          }}
          /* 技能 / 子 agent / 插件 / MCP / 远程助理 2026-08-23 起住在设置的「扩展」一组里，侧栏不再放 */
          /** **点它开坞**（批 2）。再点一次收起来——`点开房客` 就是这个语义 */
          onDeleteSession={askDeleteSession}
          onDeleteMany={askDeleteMany}
          onDeleteProjects={askDeleteProjects}
          /**
           * 单条删除也走 `deleteTask`（2026-08-12）。
           *
           * **拿不到会话摘要的那些行只有这一条路**——而那正是
           * 「历史遗留的对话删不掉」的形状：它们的会话在别的项目里，
           * 界面手上没有，于是上一版连删除键都画不出来。
           */
          onDeleteTask={(t) => askDeleteMany([t], () => {})}
          onRenameSession={renameSession}
          onPinSession={pinSession}
          onArchiveSession={archiveSession}
          onPutSessionInDock={放会话进坞}
          onFileRemoteSession={setFilingSession}
          onSessionExtra={sessionExtra}
          onMarkUnread={(s) => 标未读(s.sessionId, true)}
          onArchiveMany={archiveMany}
          archivedCount={归档数}
          onShowArchived={() => setView(view === "archived" ? "conversation" : "archived")}
          onShowSchedule={() => setView(view === "schedule" ? "conversation" : "schedule")}
          onMoveSession={moveSession}
          onReorderSessions={reorderSessions}
          /**
           * 「远端连接」那一区（②-B · R3）。**整块在这里组装**——
           * 侧栏只负责它坐在哪里，不负责它怎么取数。
           */
          connections={connections}
          serverActions={{
            busyId: connBusy,
            problem: connProblem,
            problemId: connProblemId,
            onAdd: addServer,
            onEdit: (c) => { setConnIntent("edit"); setConnProblem(undefined); setConnProblemId(undefined); setConnDraft({ id: c.id, label: c.label, group: c.group, host: c.host, port: c.port, username: c.username, privateKeyPath: c.privateKeyPath, hasSecret: c.hasSecret }) },
            onConnect: (id) => { void connectRemote(id) },
            onTerminal: dockOpen && ptyAgentId ? id => { if (!sshOpening) 开一个终端({connectionId: id}) } : undefined,
            onNewTask: c => openTaskDialog(c.id),
            onNewProject: c => setHomeProjectDialog({ revision: appPageRevision(), initialServer: c.id }),
            onProjectAction: (server, folder, action) => {
              const { path, name, description } = folder
              const owner = { connectionId: server.id, path }
              if (action === "new") {
                void startRemoteSession(server, { remoteProjectPath: path })
              } else if (action === "layout") {
                const revision = appPageRevision()
                const open = () => setLayoutTarget({ ...owner, label: server.label })
                if (server.state.kind === "ready") open()
                else void connectRemote(server.id).then(ok => {
                  if (ok && appPageRevision() === revision) open()
                }).catch(fail)
              } else if (action === "edit") {
                setHomeProjectDialog({ revision: appPageRevision(), editServer: { ...owner, label: server.label, name, description } })
              } else {
                const count = tempSessions.filter(row => row.remote?.connectionId === server.id && row.remote.projectPath === path).length
                setConfirming({
                  title: tf("从工作台移除项目「{0}」？", name),
                  detail: <>{server.label} · {tf("{0} 段对话", count)}<p>{t("项目下的会话将保留在该服务器下，工作目录不变。")}</p></>,
                  safety: <><b>{t("服务器上的文件夹和文件不会被删除。")}</b><br />{path}</>,
                  confirmLabel: t("移除项目"),
                  onConfirm: () => {
                    void client.get("removeRemoteProject", owner)
                      .then(() => Promise.all([loadConnections(client), loadTempSessions(client)]))
                      .catch(fail)
                  },
                })
              }
            },
            onDisconnect: (id) => {
              setConnProblem(undefined); setConnProblemId(id)
              void client.get("disconnectRemote", { id }).then(() => loadConnections(client))
                .catch((e: unknown) => setConnProblem(e instanceof Error ? e.message : String(e)))
            },
          }}
          tasks={tasks}
          onNewTask={() => openTaskDialog()}
          onNewTaskIn={(workspace) =>
            // 这条路没有输入卡可以摆错误，所以它走全局提示
            void 新建任务({ workspace }).catch(fail)
          }
          onPickTask={(任务) => {
            if (!任务.sessionId) {
              // **没有会话就说清楚**：那是「还没拉起来」，不是点了没反应
              note(t("这个任务还没有活动的对话——重启之后需要重新拉起（T3 后半）"))
              return
            }
            /**
             * **跟着切项目**（T3-a，2026-08-12）。
             *
             * 账本、产出、git 事实全按项目归集，「项目概览 / 文件」两个入口
             * 也只在有当前项目时才出现。不切的话，点进一段有工作路径的对话，
             * 概览显示的是**上一个项目**的数字——
             * **一份摆在错的地方的真数据，比「尚未记录」更坏。**
             */
            const s =
              tempSessions.find((x) => x.sessionId === 任务.sessionId) ??
              sessions.find((x) => x.sessionId === 任务.sessionId)
            /**
             * **只有带工作路径的才切**（2026-08-12 收窄）。
             *
             * 第一版对所有任务都切，于是点一段**普通对话**会把当前项目
             * 换成那个「临时会话」项目——三条 e2e 当场红：切回旧对话之后
             * 转录是空的（换项目会重取会话列表，把正在挂的那一段冲掉）。
             *
             * 而且语义上也不该切：普通对话**没有用户项目**，
             * 把概览指到一个 scratch 目录，等于摆一份指着错地方的真数据。
             */
            /**
             * **项目 id 要能从任务自己的路径推出来**（2026-08-13 修，作者报的：
             * *「为什么有的会话，可以点击进去，有的会话不能点击进去呢？」*）。
             *
             * 上一版只从 `s?.projectId` 取——而 `s` 来自
             * `sessions`（**只有当前打开那个项目的**）∪ `tempSessions`。
             * 于是**凡是属于别的项目的那些会话，`s` 一律是 undefined**：
             * 项目不切、会话 id 设了、然后 `session` 那一句查不到它，
             * 主区回落成初始画面——**看起来就是「点了没反应」**。
             *
             * 不是随机的：**当前项目里的点得进去，别的项目里的一个都点不进去。**
             *
             * 任务身上一直带着 `workspace`，而项目就是从路径长出来的，
             * 所以这里按路径回查一次。切过去之后 `loadSessions` 会把那一拨取回来，
             * 下一帧 `session` 就有了。
             */
            const pid =
              s?.projectId ??
              (任务.workspace
                ? projects.find((p) => p.workspace === 任务.workspace)?.projectId
                : undefined)
            if (任务.workspace && pid) setActiveProjectId(pid)
            标未读(任务.sessionId, false)
            setActiveSessionId(任务.sessionId)
            setView("conversation")
          }}
          {...(sessionId ? { activeTaskId: tasks.find((t) => t.sessionId === sessionId)?.taskId } : {})}
          /**
           * 任务行要拿到会话摘要才能有删除/改名/置顶/挪动（T3-a）。
           *
           * **两拨都要查**：`tempSessions` 是不属于用户项目的那些（新建任务
           * 走的就是这条），`sessions` 是当前展开项目里的——迁移过来的老任务在那儿。
           * 只查一拨的话，另一拨那些行会安静地退化成一行纯文字，
           * **而「有的行有 ⋯ 有的行没有」比全都没有更难发现**。
           */
          sessionOf={(id) =>
            tempSessions.find((x) => x.sessionId === id) ??
            sessions.find((x) => x.sessionId === id)
          }
          /**
           * 顺序**由会话那一套说了算**（置顶／上下挪／拖拽改的都是它）。
           * 两张表各有一套次序，照任务那一套排的话，症状是
           * **点了置顶什么都不动**——本项目已经吃过三回这种「点了没反应」。
           */
          sessionRank={(id) => {
            const i = tempSessions.findIndex((x) => x.sessionId === id)
            if (i >= 0) return i
            const j = sessions.findIndex((x) => x.sessionId === id)
            return j >= 0 ? tempSessions.length + j : -1
          }}
          /**
           * **顶上那颗回首页，不直接建**（2026-08-11）——
           * 在首页上挑完 LLM 才建，而且建出来的是临时会话。
           * 想在某个项目里开，走那个项目行上的 ＋。
           */
          /**
           * **再点一次就回去**（2026-08-11，作者：*「设置的地方，
           * 点击第二次也可以返回到界面」*）。
           *
           * 与旁边的「项目概览 / 文件」是同一条：**一个亮着的入口点下去
           * 毫无反应，人会以为它坏了**。设置搬进侧栏时漏了这一条——
           * 它原来在顶栏，那颗按钮本来就是「设置 ⇄ 返回」两态的。
           */
          /**
           * **2026-09-16 起它开的是右边那一栏，不再换整屏。**
           * 「再点一次就回去」那条保留——一个亮着的入口点下去毫无反应，
           * 人会以为它坏了（2026-08-11 作者提的）。
           *
           * 关掉走 `关掉设置()` 而不是 `setView("conversation")`：整页那条路上
           * 也要由它收场，否则被设置顶掉的那位房客回不来。
           */
          onOpenSettings={() => ($设置在场.get() ? 关掉设置() : 开设置栏())}
          settingsActive={设置在场}
        />

        {/**
          * 那条能拖的缝。**折叠时不画**——它的位置跟着宽度走，
          * 宽度是 0 时它会贴在窗口最左边，看起来像是可以把侧栏
          * 「从零拖回来」，而拖不动（`clampWidth` 的下界是 200）。
          * 一个看得见、拖不动的把手比没有更坏。
          */}
        {layout.sashes}
        {!layout.active && !sidebarCollapsed ? (
          <SideSash
            width={sidebarWidth}
            min={workbenchLayout.sidebarMin}
            max={workbenchLayout.sidebarMax}
            onReset={() => resetColumn('sidebar')}
            onResize={(px, phase) => resizeWorkbench('sidebar', px, phase === "commit")}
          />
        ) : null}

        <main className={`main${dockOpen && view === "conversation" ? " terminal-active" : ""}`}>
          {view === "schedule" ? (
            <ScheduleView actions={定时操作} />
          ) : view === "archived" ? (
            <ArchivedView
              load={载已归档}
              unarchive={(sessionId) => client.get("setSessionArchived", { sessionId, archived: false }).then(async (r) => { await 重取会话(); await loadTasks(client); await 重取归档数(); return r })}
              remove={(sessionId) => client.get<{ transcriptTrashed: boolean; problem?: string }>("deleteSession", { sessionId }).then(async (r) => { await loadTasks(client); await 重取归档数(); return r })}
              removeAll={() => client.get<{ deleted: number; transcriptsTrashed: number; problems: string[] }>("deleteArchivedSessions", {}).then(async (r) => { await loadTasks(client); await 重取归档数(); return r })}
              问={问一句}
              onOpen={取消归档并打开}
            />
          ) : view === "settings" ? (
            /* **设置不复用项目概览的三栏网格**：仪表盘要一眼看全，
               设置要一件一件读。单栏 + 最大宽度，见 Settings.tsx 的文件头 */
            <div className="settings-page">
            {/**
              * **左边分类、右边内容**（2026-08-12，作者要的）。
              *
              * 作者：*「我们自己的设置，比较枯燥乏味，每一项的设置，
              * 以及设置的内容，都比较乏味，看不出太大的层次。」*
              *
              * 他指的是**层次**：上一版是一长条平铺的 section，从「外观」
              * 一路滚到「模型服务」——**没有任何东西告诉你这里一共有几块、
              * 你现在在哪一块**。左边那一列分类就是那个东西。
              *
              * 分类只列**真的能配的那几块**：截图里那份有十一项
              * （账户管理 / 记忆 / 安全中心 …），我们没有那些，
              * 照抄一个点进去是空的入口比没有更坏。
              */}
            <SettingsShell sections={设置分区()} selected={设置分类} onSelect={选设置分类} onCollapse={收起设置} />
            </div>
          ) : session && session.kind === "pty" ? (
            /**
             * **终端只在 dock 里**（2026-08-11）。
             *
             * 这一支曾经是「PTY 会话铺满主区」（2026-08-09 作者试用后定的），
             * 现在终端有了自己的家：对话区底下那条 dock。
             * 留着这一支的唯一理由是**旧会话**——数据库里还躺着当初那种
             * 占满主区的 pty 会话。已落入旧入口时，必须能打开同一终端或返回真实会话/首页。
             */
            <div className="conversation empty-conv">
              <EmptyState title={t("终端会话")}
                description={t("可以重新打开这个终端，或返回会话继续交流。")}
                action={<div className="state-actions">
                  <Button variant="primary" size="sm" onClick={() => { setDockSessionId(session.sessionId); setDockOpen(true) }}>{t("打开终端")}</Button>
                  <Button variant="secondary" size="sm" disabled={returningTerminalId === session.sessionId}
                    onClick={() => { void returnToTerminalConversation(session.sessionId) }}>{t("返回会话")}</Button>
                </div>} />
            </div>
          ) : sessionId && !session ? (
            /**
             * **选中了一段、但它还没到手**（2026-08-13）。
             *
             * 这一支此前不存在，于是它落进了下面那个 `EmptyConversation`——
             * 而那一屏正是「你还没选任何东西」的样子。**两种状态长得一样，
             * 就等于没有判据**：人点了一行，看见初始画面，只能理解为「点了没反应」。
             *
             * 它出现在切项目那一下：`loadSessions` 是异步的，中间有一帧。
             * 说出「在打开」比默认它不存在诚实。
             */
            <div className="conversation empty-conv">
              <Loader label={t("正在打开这段对话")} />
            </div>
          ) : session ? (
            <>
              <BotTeamCards team={botTeam} names={new Map(botProfiles.map(b => [b.id, b.name]))}
                onOpenTeam={page=>{
                  if(!botTeam)return
                  clearBotSession()
                  updateBotRoom(botRoomKey(session.sessionId,botOwnerScope,botTeam.id),{page,memberId:undefined,file:undefined,openRequest:crypto.randomUUID()})
                  坞上位();setRightDockTenant("bot");setRightDockOpen(true)
                }}/>
              <CollaborationSummary key={session.sessionId} client={client} sessionId={session.sessionId} onOpen={()=>{看团队(session.sessionId);坞上位();setRightDockTenant("team");setRightDockOpen(true)}}/>
              <CodeEditingContext.Provider value={codeEditing}>
              <ResultPreviews.Provider value={resultPreviews}>
              <ConversationView
                splitChat={splitChat}
                headerTarget={conversationHeaderTarget}
                headerHasTabs={Boolean(会话页签)}
                key={session.sessionId}
                session={session}
                搜索跳到={跳到}
                on跳空={跳空}
                on跳完={跳完}
                /* 发送、中止、权限卡、换模型……这一段自己的那套回调，与坞格共用一份（`对话回调`） */
                {...对话回调(session, 主槽)}
                prepareMessage={session.kind === "native" && editorScope ? text => {
                  if (parseBotCommand(text)) return text
                  if (editorScopeRef.current?.key !== editorScope.key) throw new Error(t("会话工作区已变化，请在当前会话重新发送"))
                  // A literature question is scoped to the chosen evidence.
                  // Do not implicitly include unsaved scripts or recent plots.
                  const attached = $plotAttachments.get()[session.sessionId]
                  if (attached?.study || $selectionQuotes.get()[session.sessionId]?.some(q => q.source.kind === "literature")) {
                    if (!attached) return text
                    if (attached.study) validateStudyAttachment(attached.study, codeEditor.current(editorScope.key), editorScope.key)
                    return codeEditor.prepareLinkedEdit(editorScope.key, text, true)
                  }
                  const recent = results && recentPlotMessage(results, text)
                  if (recent !== undefined) return recent
                  const prepared = codeEditor.prepareLinkedEdit(editorScope.key, text)
                  return prepared === text ? withResearchRules(results?.projectKey, text) : prepared
                } : undefined}
                followEditorRun={followEditorRun}
                scriptContext={session.kind === "native" && editorScope ? <LinkedScript store={codeEditor} scopeKey={editorScope.key} placement="header"
                  onOpen={showCodeEditor} onCollapse={editing && !floatingTool ? closeCodeEditor : undefined} /> : undefined}

                onNewSession={currentIssue?undefined:()=>openFromSession(session)}
                progressDock={session.kind==="native" ? <SessionProgressDock key={session.sessionId} owner={session.sessionId} client={client}
                  onChange={async change=>{await client.get('controlGoal',{sessionId:session.sessionId,change})}}
                  onTeam={()=>{看团队(session.sessionId);坞上位();setRightDockTenant("team");setRightDockOpen(true)}} /> : null}
                analysisRoute={routeResult?.route}
                onOpenRoute={() => { 坞上位(); setRightDockTenant('route'); setRightDockOpen(true) }}
                artifacts={artifacts}
                onOpenArtifact={openArtifact}
                chatFileActions={resultFileActions && (!文件所在 || reportServerReady) ? {
                  ...resultFileActions,
                  locate: path => openFile(resultPath(path)),
                  ...(文件所在 ? { confirmDownload: (source: string) => void 确认下载(source, false) } : {}),
                } : undefined}
                turnReview={turnReview}
                {...(session.remote
                  ? { onPickWorkspace: () => chooseRemoteProject(session.remote!.projectPath ?? session.remote!.cwd) }
                  : 当前任务
                  ? /**
                     * **只给「选 / 换」，不给「改回普通对话」**（2026-08-13，
                     * 作者定的：*「这个也可以删除掉。」*）。
                     *
                     * 它是一扇**反向的门，而正向那扇门本来就不需要它**：
                     *
                     *   1. **归类是开口之前的决定。**「选了文件夹 = 项目」描述的是
                     *      这段对话**怎么开始的**；事后改回去等于改写一件已经发生的事。
                     *   2. **它会把 agent 已经在用的目录抽走。** 那段对话很可能
                     *      已经读过、写过那个文件夹里的东西——抽掉之后，
                     *      **界面说没有目录，而历史里全是那个目录的路径**。
                     *   3. **账本按项目组织。** 挪出去，它做过的事就与那个项目的
                     *      产出记录脱钩了。
                     *
                     * 它唯一盖住的场景是「文件夹选错了」，而那件事另有答案：
                     * `onPickWorkspace` **可以再选一次**——普通对话选了就并进那个项目（上下文接着用）；
                     * 已在项目里再选另一个 = 另一个项目，**在那里另起一段**（2026-09-29 作者定的，见 `选工作目录`）。
                     *
                     * **空态那一屏仍然给它**——那里还什么都没发生：没有历史、
                     * 没有账本、agent 的手还没伸出去。那时它只是「我改主意了」，
                     * 不是一扇反向的门。
                     */
                    { onPickWorkspace: () => void 选工作目录(当前任务.taskId), workspaceMenu: 工作目录菜单, onSelectWorkspace: (path: string | undefined) => 选用工作目录(当前任务.taskId, path) }
                  : {})}
                onPickAgent={(id) => {
                  void 换运行时另起一段(id).catch(fail)
                }}
                onToggleDock={toggleDock}
                dockOpen={dockOpen}
                terminalTrimmed={termTrimmed}
                kernelInstanceId={kernelInstanceId}
                currentKernels={对话内核}
              />
              </ResultPreviews.Provider>
              </CodeEditingContext.Provider>
            </>
          ) : (
            currentIssue?<div className="conversation empty-conv">{noticeFor(currentIssue)}</div>:<EmptyConversation
              splitChat={splitChat}
              workspaceIntent={homeWorkspaceIntent}
              agents={remoteDraft ? 远端能用的agentIds : agentIds}
              agentLabel={agentLabel}
              /**
               * **挑之前就要知道它是哪一路**（2026-08-19 作者要的：
               * *「我要你在模型选择的时候，标记出是 API 还是 CLI 还是 ACP」*）。
               */
              agentKind={(id: string) => providers.agents.find((x) => x.agentId === id)?.kind}
              权限={{ 当前: 权限档, onPick: (档) => 设默认档(档) }}
              dockOpen={dockOpen}
              引用文件={引用文件}
              护粘贴={艾特设置.ignorePasted}
              onOpenReference={打开引用}
              onToggleDock={toggleDock}
              onEnhance={去增强(undefined)}
              onCancelEnhance={取消增强}
              enhanceReason={有API模型 ? undefined : t("还没有 API key——填一个就能用")}
              /**
               * **首页开出来的是临时会话**（2026-08-11）。
               *
               * 作者：*「如果没有在项目下，新建对话的话，就出现 App 首页；
               * 如果在项目下，新建对话的话，就在项目下面新建对话。」*
               * 首页正是「没有在项目下」那一支——所以它不该建到当前项目里去。
               */
              /**
               * **空态开出来的也是任务**（2026-08-12）。
               *
               * 上一版走 `startTemporarySession`——那是任务模型之前的路，
               * 建出来的东西不进侧栏的任何一栏。
               *
               * 而作者要的正是**在开口之前就能决定归到哪一栏**：
               * *「默认的 App 的面板，也应该和新建任务一样，带有一个选择工作目录，
               * 因为只有选择了，才归类为项目，如果不选择目录，那么就是会话。」*
               */
              onStart={async (agentId, firstMessage, workspace, images, files) => {
                if (remoteDraft) {
                  if (!firstMessage?.trim() && !images?.length) return
                  if (openingRemote.current) throw new Error(t("正在创建会话，请稍后重试"))
                  if (activeFiles(firstMessage, files ?? []).length)
                    throw new Error(t("请先从文件面板上传文件，再引用服务器上的路径。"))
                  if (!connections.some(c => c.id === remoteDraft.connectionId && c.projects?.some(p => p.path === remoteDraft.projectPath)))
                    throw new Error(t("服务器项目不存在，请刷新后重试"))
                  openingRemote.current = true
                  try {
                    await 新建任务({agentId, firstMessage, remote:remoteDraft, images, 先出方案: 空态方案.current && !空态方案不能})
                    设空态方案(false)
                  } finally { openingRemote.current = false }
                  return
                }
                const command = firstMessage && parseBotCommand(firstMessage)
                if (command) {
                  if (空态方案.current) throw new Error(t("请先退出先出方案，再调遣 Bot"))
                  if (providers.agents.find(a => a.agentId === agentId)?.kind !== "native") throw new Error(t("仅主对话支持 Bot 调遣"))
                  if (images?.length || files?.length) throw new Error(t("Bot 调遣请在任务文字中引用文件路径"))
                  if (!command.instruction) throw new Error(t("请填写 Bot 的任务"))
                  if (!botProfiles.some(b => b.id === command.botId && b.enabled && !b.archivedAt)) throw new Error(t("这个 Bot 不可用"))
                  // Create an empty native owner; the command goes only to deterministic dispatch.
                  const owner = await 新建任务({ agentId, workspace })
                  if (!owner) throw new Error(t("先打开主对话，再与 Bot 交流"))
                  setDraft(owner, firstMessage!)
                  try {
                    await botDispatches.send(owner, firstMessage!, input => client.get("dispatchBotTask", input))
                    setDraft(owner, "")
                    botDispatches.acknowledge(owner, firstMessage!)
                  } catch (error) {
                    // Keep the accepted owner and stable retry ID when the response is lost.
                    fail(error)
                    throw error
                  }
                } else {
                  await 新建任务({ agentId, firstMessage, workspace, images, files, 先出方案: 空态方案.current && !空态方案不能 })
                }
                设空态方案(false)
              }}
              先出方案={{
                // 有原因时不显示按下（按下 + 灰着 = 自相矛盾）
                on: 空态方案开 && !空态方案不能,
                不能的原因: 空态方案不能,
                onToggle: 设空态方案,
              }}
              /**
               * **选完立刻进项目，文件树跟着换**（2026-08-19 作者定的）。
               *
               * 作者：*「我在选择文件夹后，立刻进入项目，文件tree也转入。
               * 如果不选文件夹，那么就按照会话进行处理。」*
               *
               * ## 为什么非得真的「进项目」
               *
               * 本地列目录**必须给 projectId**（路径相对工作区，绝对路径被守卫拒），
               * 所以「树跟着走」与「进项目」在这一层是同一件事，拆不开。
               * 想只切树不进项目，就得给渲染进程开一条读任意本地目录的口子——
               * **那道守卫不值得为这件事拆掉。**
               *
               * ## 它仍然不建任何会话
               *
               * 「开口那一刻才建」那条决定管的是**任务/会话**。这里只认领文件夹，
               * 侧栏上不会多出一行（那一列由任务分组而来，
               * **没有任务的项目在界面上根本不出现**），
               * 而 `openProject` 是幂等的，选错了再选一次也不会堆积。
               *
               * **取消就什么都不做**：改主意不是错误。
               */
              workspaceMenu={工作目录菜单}
              onResetDirectory={() => setHomeWorkspaceIntent({ path: undefined })}
              onPickDirectory={async (path) => {
                const revision = appPageRevision()
                const picked = await chooseWorkspaceDirectory(path)
                if (!picked || revision !== appPageRevision() || $activeSessionId.get()) return null
                // 首页移除项目时也要知道输入框最后选中的目录。
                setHomeWorkspaceIntent({ path: picked.path })
                setActiveProjectId(picked.projectId)
                设刚选的工作区(picked.path)
                return picked.path
              }}
              onOpenSettings={actions.openSettings}
              onOpenSetup={打开首次引导}
            />
          )}
          {/* 原生终端占据主区；原对话保持挂载，CLI 在同一 PTY 中运行。 */}
          {dockOpen ? (
            <TerminalDock
              onSelectionSideAsk={askSelectionInSide}
              onSelectionConversation={addNormalTerminalQuote}
              client={client}
              fullPage={view === "conversation"}
              onResize={(cols, rows) => {
                const terminalId = currentTerminalId
                if (terminalId && cols >= 2 && rows >= 2) void client.get('resizeTerminal', { terminalId, cols: Math.min(cols, 500), rows: Math.min(rows, 200) }).catch(fail)
              }}
              terminals={终端们}
              currentId={currentTerminalId}
              workspace={currentWorkspace ?? t("家目录")}
              canOpen={Boolean(ptyAgentId)}
              onPick={id => { terminalIntent.current++; setReturningTerminalId(undefined); 选中终端(id) }}
              servers={{
                connections, busy: sshOpening, picker: sshPicker,
                open: connectionId => 开一个终端({connectionId}),
                local: () => 开一个终端('local'),
                add: () => { addServer(); terminalServerIntent.current = terminalIntent.current },
              }}
              onNew={() => 开一个终端()}
              onClose={(id) => {
                /**
                 * **先从界面上摘掉，再去停**（2026-08-16）。
                 *
                 * 反过来写就是作者报的那个 bug：等服务端回来才动界面，
                 * 而中间那一拍里 effect 已经把它接回去了。
                 * 停失败会走 `fail` 出声——**但那时它已经不在 dock 里了**，
                 * 这是有意的：人要的是「这个终端别再占着我的面板」。
                 */
                if ($activeSessionId.get() === id && session?.kind === 'pty') leaveLegacyTerminal()
                设关掉的终端((前) => new Set(前).add(id))
                const 下一个 = 终端们.find((x) => x.sessionId !== id && x.state !== "exited")
                if ($dockSessionId.get() === id) {
                  terminalIntent.current++
                  if (下一个) 选中终端(下一个.sessionId)
                  else setDockSessionId(undefined)
                }
                /**
                 * **停掉之后连记录一起删**（2026-08-21，作者：*「我关掉的，应该彻底关掉」*）。
                 * 终端没有可恢复的东西；留一条 exited 记录只会在下次变成一排「已结束」。
                 */
                client
                  .get("stopSession", { sessionId: id })
                  .catch(() => {})
                  .then(() => client.get("deleteSession", { sessionId: id }))
                  .then(() => {
                    const pid = $activeProjectId.get()
                    if (pid) void loadSessions(client, pid)
                    // **临时会话那一拨也要刷**——上一版漏了它，
                    // 而没有项目时终端恰恰只在这一拨里
                    void loadTempSessions(client)
                  })
                  .catch(fail)
              }}
              returning={returningTerminalId !== undefined && returningTerminalId === currentTerminalId}
              onCloseDock={() => { void returnToTerminalConversation() }}
              onInput={(data) => {
                const id = $dockSessionId.get()
                if (!id || id !== currentTerminalId) return
                写进去(id, data).catch(fail)
              }}
            />
          ) : null}

        </main>

        {/**
          * **右侧坞**（`feat/远端文件` · 批 1，2026-08-17）。
          *
          * 它是 `.body` 的第三列，**与左半的屏切换无关**（作者定的 Q3）：
          * 切到「设置」或「项目概览」，这一栏还在。
          *
          * 本批只有「审阅」一个房客真的有内容；「文件」这一格现在如实说
          * 「还没搬过来」——**不画一个空面板**，空白会被读成「这里什么都没有」。
          */}
        {设置栏开着 ? (
          /**
            * **窄栏与坞共用这一格，一次只有一位**（2026-09-16）。
            * 那条不变式（`state/settings-column.ts`）保证两者不会同时为真，
            * 这里的先后只是把它写成一条读得出来的三元链。
            *
            * **`SideSash` 长在 `SettingsColumn` 内部**（Task 5 审查纠正的）：
            * 它 `attach="edge"`，按自己的 offset parent 定位，而 `RightDock` 里那根
            * 就长在 `<aside>` 里面（那个 `position: relative` 就是给它的）。
            * 摆成兄弟节点，缝会贴到别的祖先上去——而且 `.settings-column` 的
            * `position: relative` 就成了一条死规则。
            */
          <SettingsColumn
            sections={设置分区()}
            selected={设置分类}
            width={rightDockWidth}
            minWidth={workbenchLayout.dockMin}
            maxWidth={workbenchLayout.dockMax}
            onWidth={(px: number, 记住: boolean) => resizeWorkbench('dock', px, 记住)}
            onSelect={选设置分类}
            onBack={() => 选设置分类(undefined)}
            onExpand={展开设置}
            onClose={关掉设置}
          />
        ) : rightDockOpen ? (
          <>
          {editing && <RightDock managed={layout.active} tenant="code" onResetWidth={() => resetColumn('editor')}
            width={rightDockWidth} minWidth={workbenchLayout.dockMin} maxWidth={workbenchLayout.dockMax}
            onWidth={(px, remember) => resizeWorkbench('dock', px, remember)}
            onClose={closeCodeEditor} onPick={setRightDockTenant}>
              <Suspense fallback={<Loader label={t("正在打开代码编辑器")} />}>
              <CodeEditorPanel key={editorScope?.key} results={results} revealOutput={id=>{if(sessionId)设跳到({sessionId,itemId:id,nth:0,词们:[],起:Date.now()})}} onVerify={prepareAnalysisDelivery && (paths=>prepareAnalysisDelivery(paths,true))} store={codeEditor} scopeKey={editorScope?.key ?? ''} cells={笔记本cells} onClose={closeCodeEditor}
                pythonInstance={对话内核?.find(k => k.language === 'python')?.kernelInstanceId}
                scriptContext={session?.kind === "native" && editorScope ? <LinkedScript store={codeEditor} scopeKey={editorScope.key} placement="menu" onOpen={showCodeEditor} onEnd={closeCodeEditor} /> : undefined}
                chatDraft={() => sessionId ? draftOf(sessionId) : ""}
                hasReference={() => !!sessionId && !!$plotAttachments.get()[sessionId]}
                onAsk={(text,reference) => {
                  if (!sessionId || editorScopeRef.current?.key !== editorScope?.key) return
                  const current = draftOf(sessionId)
                  if (reference) setPlotAttachment(sessionId, reference)
                  else setDraft(sessionId, `${current}\n\n${text}`)
                  focusQuotedComposer('main.main textarea.composer-field', sessionId,
                    () => $activeSessionId.get() === sessionId && editorScopeRef.current?.key === editorScope?.key,
                    current.length)
                }}
                onInterrupt={language => sessionId ? client.get('interruptKernel', { sessionId, language }) : Promise.reject(new Error(t("没有会话，跑不了")))}
              />
              </Suspense>
              {literature.sidecar}
          </RightDock>}
          {rightDockTenant !== "code" && <RightDock
            managed={layout.active}
            floating={floatingTool}
            tenant={rightDockTenant}
            onResetWidth={resetWorkbenchDock}
            width={rightDockWidth}
            minWidth={workbenchLayout.dockMin}
            maxWidth={workbenchLayout.dockMax}
            onWidth={(px, remember) => resizeWorkbench('dock', px, remember)}
            onClose={closeTool}
            onPick={setRightDockTenant}
          >
            {rightDockTenant === "literature" ? (
              <Suspense fallback={<Loader label={t("正在打开文献坞")} />}>
                <StudyDock />
              </Suspense>
            ) : rightDockTenant === "review" ? (
              <div className="dock-review">
                {/**
                  * **「跟 git HEAD 比，改了什么」**（2026-08-18）。
                  *
                  * 它排在下面那两张卡之前：那两张答的是「这段会话干了什么」，
                  * 而这一张答的是「从上次提交到现在，累计改了什么」——
                  * **两个口径，刻意分开**，合成一个的话必有一个被答错。
                  */}
                <ReviewPanel
                  data={审阅}
                  onReload={拉审阅}
                  loadDiff={(path) =>
                    client.get("fileDiff", { projectId: projectId ?? "", path })
                  }
                />
                {/**
                  * 归属告知**由上面那块 `ReviewPanel` 说一次**（2026-08-18）——
                  * 它离它解释的那些数最近。这儿再说一遍就是两处说同一件事。
                  */}
                <ChangesPanel facts={runDetail?.fileChanges} onOpenFile={openFile} />
                <ToolChangesPanel runs={runs} onOpenFile={openFile} />
              </div>
            ) : rightDockTenant === "overview" ? (
              /**
                * **概览**（2026-08-20 从整屏搬进坞，作者定的）。
                * 七块面板竖着摞；「变更/产出」不在这儿——它们 2026-08-17
                * 就搬去「审阅」了，两处显示同一件事等于没有判据。
                *
                * **管子跟着搬**（2026-08-17 的教训原文就在 `refreshLedger` 上）：
                * 变量/环境两个 effect 与 `在看账本` 的条件都已改看这一格。
                */
<div className="dock-overview">
              {/**
                * **这一格答的是「当前这段会话」**（2026-08-20，作者定的：
                * *「概览应该是针对单一一个会话的，而不是全部的概览」*）。
                *
                * 收窄时拿掉的两块，各有各的理由：
                * - **「状态」删了**——它列项目里所有会话，而侧栏本来就在答
                *   这个问题，两处答同一件事等于没有判据；
                * - **「移除项目」移走了**——项目级的危险动作不该躺在一段会话
                *   的概览里；每一行项目上已经有删除入口（同一个动作）。
                *
                * 成本与历史不在这儿另起口径：`loadRuns` 现在带着
                * `sessionId` 取，喂进来的就已经是这段会话的（管子跟着搬）。
                */}
              {!sessionId ? (
                // **没选会话就说清楚**，不摆一排空面板——空面板会被读成「什么都没发生」
                <EmptyState icon={<DockIcon who="overview" />} title={t("还没有选中会话")}
                  description={t("选择或开始一段会话，查看上下文、成本、变量、运行环境和历史记录。")} />
              ) : (
                <>
                  {/* **取最近一条已结束的 `agent_turn`**，不是「最新那条 run」——
                      见 `latestCost` 的说明。都没有时面板说「尚未记录」 */}
                  <TokenPanel ledger={contextUsage?.ledger} latest={latestCost} />
                  {/* 上下文用量：已用来自 pi 的 getContextUsage（真回复的用量 + 之后新加的估一截，估了写「约」）；下表按字节，不拿字节去凑 token（2026-09-27 更正：此前这里说「尚未采集」，08-10 就接上了） */}
                  <ContextPanel usage={contextUsage} />
                  <CostPanel cost={latestCost} showTokens={!contextUsage?.ledger?.length} />
                  {/* 变量：**三态在界面上分得开**——不支持要说原因，空是真的空 */}
                  <VariablesPanel state={variables} />
                  {/* 环境：**准入时刻冻结的那一份**，不是现在重新探的 */}
                  <EnvironmentPanel state={environment} />
                  <RunsPanel runs={runs} />
                  {/* 外部附件（2026-08-25，学自 dsh-paste-input）：本会话粘贴 / 拖拽落盘的占用与清理 */}
                  {currentWorkspace ? <AttachUsagePanel workspace={currentWorkspace} sessionId={sessionId} /> : null}
                  {provenance ? (
                    <section className="panel">
                      <h3 className="panel-title">{t("溯源")}</h3>
                      <div className="panel-body">
                        <ProvenanceBadge link={provenance} />
                      </div>
                    </section>
                  ) : null}
                </>
              )}
            </div>
            ) : rightDockTenant === "subagent" ? (
              /** 「子 agent」那一格（2026-09-27）：清单只列主区那段派过的；正在看的可以是坞里那段派的（切换条从它自己的槽找） */
              <SubagentDock
                key={sessionId}
                mainSessionId={sessionId}
                agentNames={Object.fromEntries(子agent名册.filter(a => a.title).map(a => [a.name, a.title!]))}
                onPick={(toolCallId, index) => {
                  const 父 = 拆子转录id($子转录id.get() ?? "")?.会话 ?? sessionId
                  if (父) {clearCollaborationReturn();看子agent(子转录id(父, toolCallId, index))}
                }}
                backLabel={collaborationReturn?.kind==='subagent'&&collaborationReturn.target===子id?t("返回协作台"):undefined}
                onBack={() => {
                  const id=$子转录id.get(),owner=id?拆子转录id(id)?.会话:undefined
                  const returned=!!(id&&owner&&returnToCollaboration('subagent',id,owner))
                  看子agent(undefined)
                  if(!returned)clearCollaborationReturn()
                }}
                onControl={async control=>{
                  const transcriptId=$子转录id.get()
                  if(!transcriptId)return{canSteer:false,canInterrupt:false,receipts:[]}
                  return client.get("controlSubagent",{transcriptId,control})
                }}
                onAsk={async (text) => {
                  const id = $子转录id.get()
                  if (!id) return
                  await client.get("askSubagent", { transcriptId: id, text }).catch((e: unknown) => {
                    fail(e)
                    throw e
                  })
                }}
              />
            ) : rightDockTenant === "bot" ? (
              <BotPane returnLabel={collaborationReturn?.kind==='bot'?t("返回协作台"):undefined} onReturnToCollaboration={()=>{
                const target=$botMemberView.get()
                if(!target){clearCollaborationReturn();return false}
                return returnToCollaboration('bot',JSON.stringify([target.teamId,target.botId]),target.ownerSessionId)
              }} onPrepareDelivery={prepareAnalysisDelivery} client={client} ownerSessionId={sessionId} ownerScope={botOwnerScope} team={botTeam}
                readArtifact={readBotArtifact}
                onViewMember={async (botId, isCurrent) => {
                  clearCollaborationReturn()
                  if (!sessionId || !botTeam || botTeam.captainSessionId !== sessionId) return
                  const target = {ownerSessionId: sessionId, teamId: botTeam.id, botId}
                  const r = await client.get<{session: SessionSummary}>("openBotMember", target)
                  if (!isCurrent() || $activeSessionId.get() !== target.ownerSessionId || $botOwnerScope.get() !== botOwnerScope) return
                  $botTask.set(undefined)
                  selectBotSession(r.session, botId)
                  $botMemberView.set(target)
                }} projectLabel={session?.remote?.label ?? projects.find(p => p.projectId === session?.projectId)?.name}
                models={providers.providers.flatMap(p => (p.available ?? []).map(model => ({ provider: p.providerId, model })))}
                conversation={(s, state) => {
                  const callbacks = { ...对话回调(s, Bot槽, state), acpAgents: [], onPickAcpModel: undefined, onLoadAcpModels: undefined }
                  if ($botMemberView.get()) return readOnlyBotCallbacks(callbacks)
                  const task = $botTask.get()
                  return task ? { ...callbacks, onEcho: undefined, canRedirect: false, models: [], services: undefined, onPickModel: undefined, onSwitchService: undefined,
                    onSend: (instruction, images) => sendBotTaskSupplement(task, instruction, images?.length ?? 0, input => client.get("messageBotTask", input)),
                    onAbort: () => { client.get("stopBotTask", task).catch(fail) },
                  } : callbacks
                }} />
            ) : rightDockTenant === "team" ? (
              /** 按它画的那一段重挂（2026-09-29）：展开 / 收起的是那一段的成员与任务，换段不带过去 */
              <TeamPanel key={团队格会话 ?? sessionId} client={client}
                modelChoices={providers.providers.flatMap(p => (p.available ?? []).map(model => ({provider:p.providerId, model})))}
                sessionModelOf={owner=>{
                  const model = currentModelOf(owner)?.model, provider = currentProviderOf(owner)
                  return model && provider ? {provider, model} : undefined
                }}
                onArrange={async(owner,task,adjustment,signal,mode,roleModels)=>{
                const version=arrangeIdentity.current.version
                await requestArrangement(owner,task,adjustment,signal,()=>arrangeIdentity.current.version===version&&(owner===$activeSessionId.get()||owner===$侧边会话id.get()),mode,roleModels)
              }} onStopArrange={async owner=>{
                if(owner!==$activeSessionId.get()&&owner!==$侧边会话id.get())throw new Error(t("会话已切换或规划已取消，未发送到其他会话。"))
                const version=arrangeIdentity.current.version
                const slot=owner===$activeSessionId.get()?主槽:侧槽
                await stopAutoArrangement({
                  input:()=>{slot.flush();return slot.$items.get().findLast(i=>i.type==='turn'&&i.who==='user')?.id},
                  isCurrent:()=>arrangeIdentity.current.version===version,
                  running:()=>$跑着的会话.get().has(owner),
                  read:()=>client.get<{planning:boolean}>('getSessionPlan',{sessionId:owner}),
                  abort:async()=>{const result=await client.get<{withdrawn?:撤回的话[]}>('abortSession',{sessionId:owner});退回输入框(owner,result.withdrawn??[])},
                  acknowledge:input=>{slot.$stoppedInputId.set(input);标记在跑(owner,false)},
                })
              }} onBot={async(owner,teamId,botId,isCurrent)=>{
                if(owner!==$activeSessionId.get()||owner!==sessionId)throw new Error(t("当前成员不属于正在查看的主会话"))
                if(!isCurrent())throw new Error(t("成员选择或执行代次已变化，未打开旧成员对话"))
                const scope=$botOwnerScope.get()
                const target={ownerSessionId:owner,teamId,botId}
                const r=await client.get<{session:SessionSummary}>("openBotMember",target)
                if($activeSessionId.get()!==owner||$botOwnerScope.get()!==scope)throw new Error(t("会话已切换，未打开成员对话"))
                if(!isCurrent())throw new Error(t("成员选择或执行代次已变化，未打开旧成员对话"))
                $botTask.set(undefined);selectBotSession(r.session,botId);$botMemberView.set(target)
                $rightDockTenant.set("bot");$rightDockOpen.set(true)
              }} onPrepare={(owner,text)=>{
                if(owner!==$activeSessionId.get()&&owner!==$侧边会话id.get())return false
                const previous=draftOf(owner)
                setDraft(owner,previous?`${previous}\n\n${text}`:text)
                return true
              }} onView={id=>{$rightDockTenant.set("subagent");$rightDockOpen.set(true);看子agent(id)}} />
            ) : rightDockTenant === "route" ? (
              !session ? <EmptyState icon={<DockIcon who="route" />} title={t("开始任务后查看路线")} description={t("每段会话保留自己的分析步骤和产物记录。")} /> : <AnalysisRoutePanel
                onPrepareDelivery={prepareAnalysisDelivery}
                key={JSON.stringify([session.sessionId, session.remote?.connectionId, session.remote?.cwd, 当前工作区路径])}
                scopeKey={JSON.stringify([session.sessionId, session.remote?.connectionId, session.remote?.cwd, 当前工作区路径])}
                result={routeResult}
                busy={busy || Boolean(routeTurnMarker)}
                workingStepId={activeRouteStep(routeResult?.route,routeTurnMarker,Boolean(routeTurnMarker))}
                awaitingInput={Boolean($待答权限.get() || (sessionId && 路线待答会话.has(sessionId)))}
                readOnly={对话回调(session, 主槽).disabled}
                onReload={reloadRoute}
                onCreate={async () => {
                  const owner = session.sessionId
                  if ($activeSessionId.get() !== owner) throw new Error(t("会话已切换，请在当前会话重试"))
                  const callbacks = 对话回调(session, 主槽)
                  const undo = callbacks.onEcho?.(createRouteIntent)
                  try { await callbacks.onSend(createRouteIntent) } catch (error) { undo?.(); throw error }
                }}
                onAction={async (stepId, action: RouteAction, selection) => {
                  const owner = session.sessionId
                  const route = routeResult?.route
                  if (!route) throw new Error(t("请刷新路线后重试"))
                  const callbacks = 对话回调(session, 主槽)
                  const stillOwner = routeController.captureOwner()
                  await performRouteAction({ action,
                    active: () => $activeSessionId.get() === owner && stillOwner(),
                    request: () => client.get<AnalysisRouteActionResult>('actOnAnalysisRoute', { sessionId: owner, routeId: route.routeId, expectedRevision: route.revision, stepId, action, ...(selection ? { selection } : {}) }),
                    receive: updated => routeController.receive(owner, updated),
                    echo: callbacks.onEcho,
                    send: text => callbacks.onSend(text),
                  })
                }}
                readFile={path => {
                  const owner = session.sessionId
                  if ($activeSessionId.get() !== owner) return Promise.reject(new Error(t("会话已切换，请在当前会话重试")))
                  const resolved = resolveRouteFile(path, Boolean(session.remote), session.remote?.cwd)
                  return client.get<FileContent>('readFile', session.remote ? { connectionId: session.remote.connectionId, path: resolved } : { sessionId: owner, path: resolved })
                }}
                loadGalleryRoots={载图廊根们}
                onOpenWeb={url => { 坞上位(); setRightDockTenant('web'); setRightDockOpen(true); 请打开网址(url) }}
                onOpenExternally={path => openExternally(resolveRouteFile(path, Boolean(session.remote), session.remote?.cwd))}
                canLocateTool={id => 主槽.$items.get().some(item => item.type === 'tool' && item.id === id)}
                onTool={id => {
                  if (!主槽.$items.get().some(item => item.type === 'tool' && item.id === id)) return
                  设跳到({ sessionId: session.sessionId, itemId: id, nth: 0, 词们: [], 起: 0 })
                }}
              />
            ) : rightDockTenant === "artifacts" ? (
              /** **产物那一格**（2026-08-26）：下载与文件格同一契约——只有远端会话才给（本地文件没有「下载」这一说） */
              !sessionId ? <EmptyState
                title={t("开始任务后查看产物")}
                description={t("分析生成的图表、脚本和说明会显示在这里。")}
              /> : <AnalysisDeliveryPanel
                key={botOwnerScope}
                client={client}
                sessionId={sessionId}
                scopeKey={botOwnerScope}
                data={resultLocations.catalog}
                fileActions={resultFileActions}
                checkTaskArtifact={artifact=>client.get("checkTaskArtifact",{sessionId,artifact})}
                focus={artifactFocus}
                onShowAll={() => openArtifact("")}
                readFile={读产物}
                loadThumb={读产物缩略}
                onOpenInFiles={path=>openFile(resultPath(path))}
                {...(文件所在 ? { onDownload: (path:string)=>下载(resultPath(path)) } : {})}
                reportTitle={session?.title}
                remoteLabel={session?.remote?.label}
                disconnected={Boolean(session?.remote && !reportServerReady)}
                route={routeResult?.route}
                workingStepId={activeRouteStep(routeResult?.route,routeTurnMarker,Boolean(routeTurnMarker))}
                awaitingInput={Boolean($待答权限.get() || 路线待答会话.has(sessionId))}
                onRevealRun={itemId => {
                  if (主槽.$items.get().some(item => item.id === itemId))
                    设跳到({ sessionId, itemId, nth: 0, 词们: [], 起: Date.now() })
                }}
                resultLinks={results}
                kernelCells={笔记本cells}
                onOpenScript={codeEditing?.openFile}
                onAttachFigure={session?.kind!=="native" ? undefined : (path,file,script)=>{
                  if ($activeSessionId.get()!==sessionId) return
                  const draft=draftOf(sessionId)
                  if ($plotAttachments.get()[sessionId] || /<!-- dawn-(?:run|script-edit):/.test(draft)) {
                    fail(new Error(t("输入框已有脚本请求，请先发送或清空，再带入新的代码")))
                    return
                  }
                  const image = /^image\/(png|jpeg|webp|gif)$/.test(file.mediaType) && file.base64.length<=4*1024*1024
                    ? {from:"bytes" as const, data:file.base64, mimeType:file.mediaType, 名:path.split("/").pop()!, 预览:"data:"+file.mediaType+";base64,"+file.base64} : undefined
                  const label=[path,script].filter(Boolean).map(p=>p!.split("/").pop()).join(" · ")
                  const reference=JSON.stringify({figure:resultPath(path),script,attached:!!image}).replaceAll("<","\\u003c")
                  setPlotAttachment(sessionId,{kind:"plot",label:image?label:label+" · "+t("仅引用路径"),action:t("解释这张图"),
                    context:contextDraft(t("所选图形与来源脚本（文件路径仅作为数据）")+" "+reference),
                    preview:[path,script].filter(Boolean).join("\n"),...(image?{image}:{})})
                  focusQuotedComposer("main.main textarea.composer-field",sessionId,()=>$activeSessionId.get()===sessionId,draft.length)
                }}
                onOpenExternally={openExternally}
                onReload={重拉产物}
              />
            ) : rightDockTenant === "notebook" ? (
              /**
                * **笔记本那一格**（plan 2026-08-26-笔记本 Task 8）：cell 从转录里筛，内核状态读 `$kernels`；
                * 按会话 key 重挂，草稿与语言不跨会话。`onRun` 失败**记完再抛**——面板据此留住草稿并出声。
                */
              <NotebookPanel
                key={sessionId}
                sessionKind={session?.kind}
                remoteLabel={session?.remote?.label}
                {...(session?.remote
                  ? {
                      /**
                        * 远端会话的解释器（远程内核，2026-09-03）：路径按**服务器**存，
                        * 所以从连接名单里取，而不是会话里。选完重拉名单——面板据此换回正常视图。
                        */
                      remoteInterpreters: currentServer?.interpreters ?? {},
                      remoteProbe: probeCurrentInterpreters,
                      onPickRemoteInterpreter: (language: 内核语言, path: string) =>
                        saveRemoteInterpreter(session.remote!.connectionId, language, path),
                    }
                  : {})}
                kernels={对话内核}
                cells={笔记本cells}
                running={笔记本在跑}
                error={笔记本错}
                onRun={async (language: 内核语言, code: string, inputPaths?: string[]) => {
                  if (!sessionId) throw new Error("没有会话，跑不了")
                  /**
                   * **收尾只认当时的会话**（审查 2026-08-26）：`await` 期间人可能已切到别的会话，
                   * 那时 `running`/`error` 已经是新会话的了——A 跑完不许把 B 的「在跑」清掉，
                   * B 一进来那条按 `sessionId` 清零的 effect 也会被这里的晚到覆盖。
                   */
                  const 当时 = sessionId
                  设笔记本在跑(true)
                  设笔记本错(undefined)
                  try {
                    await client.get<{ cellId: string }>("runInKernel", { sessionId, language, code, ...(inputPaths?.length?{inputPaths}:{}) })
                  } finally {
                    if ($activeSessionId.get() === 当时) 设笔记本在跑(false)
                  }
                }}
                onInterrupt={(language: 内核语言) => {
                  if (!sessionId) return
                  const 当时 = sessionId
                  client.get("interruptKernel", { sessionId, language }).catch((e: unknown) => {
                    // 同上：错误只落在它所属的会话里
                    if ($activeSessionId.get() === 当时) 设笔记本错(e instanceof Error ? e.message : String(e))
                    fail(e)
                  })
                }}
                onOpenVariables={() => setRightDockTenant("overview")}
                onExport={(format: "ipynb" | "md") => {
                  if (!sessionId) return Promise.reject(new Error("没有会话，导不了"))
                  return client.get<{ path: string; cells: number }>("exportNotebook", { sessionId, format })
                }}
              />
            ) : rightDockTenant === "chat" ? (
              /**
                * **坞里的对话**（侧边对话，2026-09-24，spec §2）。与主区同时跑的第二段；
                * 挂谁、拿下、对调都在这儿做，叶子只发回调。
                */
              (() => {
                const 挂着的 = 侧边会话
                // 同一个地方的其他会话：不含主区那段、不含已挂着的、不含已归档；终端不是对话，不列
                // 本机临时会话那一处（`t:`）列的是侧栏「会话」那一组（2026-09-25），挑哪拨见 `同处的会话`
                const 同处 = !坞的地方
                  ? []
                  : 同处的会话(坞的地方, { sessions, tempSessions, tasks })
                      .filter((x) => !x.archivedAt && 能进坞(x) && x.sessionId !== sessionId && x.sessionId !== 侧边id)
                      .map((x) => ({ sessionId: x.sessionId, title: x.title ?? t("新会话"), running: 跑着的会话.has(x.sessionId) }))
                return (
                  <SideChat
                    session={挂着的}
                    opening={!!侧边id && !挂着的}
                    noPlace={坞没处说}
                    同处={同处}
                    running={!!侧边id && 跑着的会话.has(侧边id)}
                    canReadMain={侧边能读主}
                    onNew={坞的地方 ? () => void 另开到坞().catch(fail) : undefined}
                    newBusy={另开中}
                    onStrayFiles={() => note(t("坞里还没有对话，拖进来的文件没收下——先另开一段或挑一段"))}
                    onPick={(id) => {
                      if (坞的地方) 挂进坞(坞的地方, id)
                    }}
                    onSwap={() => {
                      /**
                       * 两段对调。**同步做完、中间不许有 await**：「主区赢」那个 effect 看到坞里那段 = 主区那段
                       * 就会把它拿下——先挂原主、再切主区，两件事落在同一次渲染里才不会被它误判。
                       * 怎么换由 `换到主区的做法` 算（终端不进坞、坞空出来并说一句，理由写在那边）。
                       */
                      const 原主 = $activeSessionId.get()
                      const 做法 = 换到主区的做法({
                        地方: $侧边地方.get(),
                        在坞: $侧边会话id.get(),
                        原主,
                        原主那段: 原主 ? [...sessions, ...tempSessions].find((x) => x.sessionId === 原主) : undefined,
                      })
                      if (做法.做 === "不做") return
                      if (做法.进坞) 挂进坞(做法.地方, 做法.进坞)
                      else 从坞拿下(做法.地方)
                      if (做法.说终端) note(t("主区那段是终端，终端不进坞，坞里空出来了"))
                      标未读(做法.上主区, false)
                      setActiveSessionId(做法.上主区)
                      setView("conversation")
                    }}
                    onTakeOut={() => 从坞拿下()}
                    conversation={挂着的 ? (现) => ({ ...对话回调(挂着的, 侧槽, 现), splitChat }) : undefined}
                  />
                )
              })()
            ) : rightDockTenant === "web" ? (
              /**
                * **网页那一格**（批 1，2026-08-18）。屏幕上这一块几乎是空的——
                * 真正的网页是主进程里一个 `WebContentsView`，浮在整个 DOM 之上。
                * `workspace` 传下去是为了 `file:` 那一支：它要以工作目录为界。
                */
              <WebPanel
                workspace={currentWorkspace}
                {...(projectId ? { projectId } : {})}
                agent={{
                  observe: () => client.get("browserObserve", {}),
                  frame: async () => (await client.get<{ png: string }>("browserFrame", {})).png,
                }}
              />
            ) : (
              /**
                * **摆法跟着坞的宽度走**（2026-08-19）。
                *
                * 不另存一个「要不要两栏」的开关：那样会出现
                * 「拉得很窄却还是两栏」这种自相矛盾的状态，
                * 而人选的那个数本来就是宽度。
                */
              // 按与网格相同的实际宽度判断单双栏，不按保存的比例猜。
              造文件面板(!floatingTool && rightDockWidth >= RIGHT_DOCK_两栏起点)
            )}
          </RightDock>}
          </>
        ) : null}
      </div>

      {/**
        * **这一处也走整页**（2026-09-16；理由 2026-09-17 改写，上一版说错了两件事）。
        *
        * 它负责 `reconnecting` 那条**横幅**上的「检查配置」（`connection.tsx:74`）。
        * **这个文件里 `onOpenSettings` 只出现两次**：`:51`（`exhausted` 全屏）
        * 与 `:73`（这一条）；`degraded` 那一支只有一颗 `onRetry` 的「重新获取」，
        * 上一版把它也算进来是错的。**整个 app 就在横幅后面照常渲染着**——
        * 上一版注释写的「整屏被那层盖着」是错的，`connection.tsx` 的文件头
        * 自己就写着 `reconnecting → 横幅（还能看已有内容）`。所以这里**画得出**
        * 那条窄栏，不是「画不出」。
        *
        * 仍然走整页的真正理由：**`ConnectionSurface` 只有一个 `onOpenSettings`**，
        * 而上面那条 `exhausted` 早退分支**没得选**（那时 `.body` 不存在）。
        * 两处给同一颗按钮配两种形状，就是让「检查配置」的结果取决于
        * 此刻是哪一种连接状态——同一个可见入口两种行为，正是本项目
        * 反复栽过的那类「没有判据」。宁可两处都是整页。
        */}
      <ConnectionSurface onRetry={connect} onOpenSettings={() => 打开设置整页()} />

      {/* 命令面板。**放在最外层**——它盖住整个窗口，且要在任何视图下都能叫出来 */}
      <CommandPalette commands={commands} />

      <AppStatusBar
        model={状态栏模型名 ? { name: 状态栏模型名, providerId: 状态栏模型?.provider,
          provider: 状态栏模型?.provider ? serviceLabel(状态栏模型.provider) : undefined,
          kind: 状态栏agent?.kind === 'native' ? 'API' : 状态栏agent?.kind?.toUpperCase(),
        } : undefined}
        environment={{
          scopeId: connectionId ?? 'local',
          label: currentServer?.label ?? 文件所在?.label ?? t("本机"),
          paths: connectionId
            ? (currentServer ? currentServer.interpreters ?? {} : undefined)
            : interpreterRead.loaded ? interpreters : undefined,
          error: !ready ? t("未连接") : connectionId
            ? currentServer ? undefined : t("未找到当前会话的服务器配置")
            : interpreterRead.error,
          kernels: session ? 对话内核 : undefined,
          probe: probeCurrentInterpreters,
        }}
        counts={{ plugins: 插件开着数, skills: 技能数, mcp: MCP开着数,
          subagents: 子agent名册快照?.projectId === 子agent项目id ? 子agent名册快照?.agents.length : undefined }}
        scopeLabel={projectId ? projects.find(p => p.projectId === projectId)?.name ?? t("当前项目") : t("全局")}
        version={更新回执?.状态.当前}
        onOpenGuide={打开首次引导}
        onOpenSettings={id => 开设置栏(id)}
        alerts={<>
          {!ready ? <span role="status">{t("未连接")}</span> : null}
          {没有钥匙 ? <Button variant="text" size="inline" className="caveat statusbar-setup" onClick={打开首次引导}>{t("还没有填任何 API key，暂时不能对话——点这里填一个")}</Button> : null}
          <StatusNotices notes={notes} />
        </>}
      />
    </div>
    {向导中 && !跳过向导 ? (
<SetupWizard
              key={向导起点}
              initialStep={向导起点}
              providers={knownProviders.providers}
              configured={creds.configured}
              modelCatalog={knownProviders.models}
              endpointDefaults={knownProviders.endpointDefaults}
              connections={knownProviders.connections}
              needsBaseUrl={knownProviders.needsBaseUrl}
              onTest={(req) => client.get<测试回话>("testProviderKey", req)}
              onSaveConnection={async (providerId, conn) => {
                await client.get("setProviderConnection", { providerId, ...conn })
                await Promise.all([
                  client.get<typeof knownProviders>("listKnownProviders", {}).then(setKnownProviders),
                  loadProviders(client),
                ])
              }}
              problem={knownProviders.problem}
              plaintext={creds.encrypted === false}
              broken={creds.broken}
              unusable={providers.unusable}
              interpreters={interpreters}
              onSaveKey={(id, secret) =>
                client
                  .get("setCredential", { providerId: id, secret })
                  // 与设置里那条同一个理由：填了 key 那个 provider 才有 agent，要重取
                  .then(() => Promise.all([loadCredentials(client), loadProviders(client)]))
                  .then(() => undefined)
              }
              onSetInterpreter={存解释器}
              toolClient={client}
              onProbe={探测解释器}
              onSkip={() => {
                记引导完成()
                记跳过(true)
                设跳过向导(true)
                设向导中(false)
              }}
              onStart={() => {
                记引导完成()
                记跳过(true)
                设跳过向导(true)
                设向导中(false)
              }}
            />
    ) : null}
    {relocating&&relocationServer&&<RemoteProjectDialog client={client}
      target={{purpose:"relocate",label:relocationServer.label,connectionId:relocationServer.id,start:relocationServer.home??"/",previous:relocating.path}}
      onClose={()=>setRelocating(undefined)} onSaved={async path=>relocateFolder(relocating,path)}/>}
  </></PdfReadingProvider></RecoverFolder.Provider></FolderIssues.Provider>)
}
