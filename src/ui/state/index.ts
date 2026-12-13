import { $plotAttachments } from '../plot-attachment.js'
import { resetSelectionQuotes } from './selection-quotes.js'
import {clearCollaborationReturn} from './collaboration-return.js'
import { showHome } from './app-page.js'
import {resetCollaborationViews} from './collaboration-view.js'
import {$deliveryViews} from './delivery.js'
import { $routeViews } from "./route-navigation.js"
import { $botRooms } from "./bot-room.js"
import { clearBotSession, $bots, $botOwner } from "./bots.js"
/**
 * 界面状态，**按权威分家**。
 *
 * ```
 * connection.ts   主进程权威   —— 后端能不能用
 * catalog.ts      后端权威     —— 项目/会话/Run/provider/凭证（渲染进程只是缓存）
 * transcript.ts   后端权威     —— 当前会话的对话与终端字节
 * view.ts         渲染进程自有 —— 看的是哪个面、哪个会话、底部 dock 开没开
 * sidebar.ts      渲染进程自有 —— 侧栏多宽、折没折
 * right-dock.ts   渲染进程自有 —— 右侧坞开没开、住着谁、多宽
 * side-chat.ts    渲染进程自有 + 后端权威缓存 —— 坞里那段是谁（按地方记）；它的转录槽与团队快照
 * team-view.ts    渲染进程自有 —— 坞里「团队」格画哪一段的团队（点了哪段的团队 chip；不持久化）
 * ```
 *
 * 两个横切工具：
 * ```
 * identity.ts     无变化时保持引用同一（规则 6）
 * guard.ts        提防过去，丢弃迟到的结果（规则 3）
 * ```
 *
 * **一个新的全局 store 是在主张「很多互不相邻的界面都需要它」。**
 * 这个主张要挣来——短命的交互细节留在组件里，不必到这里。
 */
export {
  $items,
  $terminal,
  $terminalTrimmed,
  setItems,
  upsertItem,
  dropItem,
  flushTranscript,
  $回合进行中,
  $笔记本cells,
  appendBytes,
  applySnapshot,
  $kernelInstanceId,
  $待答权限,
  $会话开关,
  $团队,
  setTeam,
  resetTranscript,
} from "./transcript.js"

export {
  $dockOpen,
  $dockSessionId,
  $dockChunks,
  setDockOpen,
  toggleDock,
  setDockSessionId,
  setDockChunks,
  appendDockBytes,
  resetDockTerminal,
  $terminalAgentSessions,
  $terminalAgentProjects,
  rememberTerminalAgentSession,
  $终端归属,
  无会话,
  记终端归属,
} from "./dock.js"

export {
  $connection,
  $ready,
  $notes,
  note,
  connectStarted,
  connectSucceeded,
  connectFailed,
  markStale,
  fatalReason,
  MAX_CONNECT_ATTEMPTS,
  type ConnectionState,
} from "./connection.js"

export {
  $tasks,
  setTasks,
  $connections,
  setConnections,
  setConnectionState,
  $跑着的会话,
  标记在跑,
  $待批准的会话,
  标记待批准,
  标未读,
  $未读,
  setSessionCwd,
  setSessionTitle,
  $remoteOpen,
  toggleRemoteOpen,
  setRemoteOpen,
  $projects,
  $sessions,
  $tempSessions,
  setTempSessions,
  $runs,
  $runDetail,
  $provenance,
  $providers,
  $providersLoaded,
  $credentialsLoaded,
  $sessionModels,
  $contextUsage,
  $credentials,
  setProjects,
  setSessions,
  setRuns,
  setRunDetail,
  setProvenance,
  setProviders,
  setCredentials,
  setSessionModel,
  sessionModelSnapshotWriter,
  setContextUsage,
  type RunDetail,
  type Providers,
  type CredentialState,
} from "./catalog.js"

export {
  $view,
  $drafts,
  $paletteOpen,
  $paletteQuery,
  openPalette,
  closePalette,
  togglePalette,
  $activeProjectId,
  $activeSessionId,
  carryDraft,
  draftOf,
  setDraft,
  clearDraft,
  setView,
  $settingsSection,
  选设置分类,
  loadSettingsSection,
  SETTINGS_SECTION_KEY,
  setActiveProjectId,
  setActiveSessionId,
  type View,
} from "./view.js"

export {
  $theme,
  THEME_STORAGE_KEY,
  applyTheme,
  loadTheme,
  resolveTheme,
  setTheme,
  type ThemeChoice,
} from "./theme.js"

export {
  $workStepMode,
  WORK_STEP_MODE_KEY,
  loadWorkStepMode,
  setWorkStepMode,
  type WorkStepMode,
} from "./work-steps.js"

export {
  $sidebarWidth,
  $sidebarCollapsed,
  SIDEBAR_WIDTH_KEY,
  SIDEBAR_COLLAPSED_KEY,
  SIDEBAR_DEFAULT,
  SIDEBAR_MIN,
  SIDEBAR_MAX,
  clampWidth,
  loadSidebar,
  setSidebarWidth,
  setSidebarCollapsed,
  toggleSidebar,
} from "./sidebar.js"

export {
  $rightDockOpen,
  $pinnedEditorScope,
  $rightDockTenant,
  $rightDockWidth,
  $待开网址,
  请打开网址,
  收走网址,
  RIGHT_DOCK_TENANT_KEY,
  RIGHT_DOCK_WIDTH_KEY,
  RIGHT_DOCK_DEFAULT,
  RIGHT_DOCK_MIN,
  RIGHT_DOCK_MAX,
  RIGHT_DOCK_两栏起点,
  坞的上界,
  全部房客,
  clampDockWidth,
  loadRightDock,
  setRightDockOpen,
  setRightDockTenant,
  setRightDockWidth,
  点开房客,
  type 坞房客,
} from "./right-dock.js"

export {
  $settingsColumnOpen,
  $被顶掉的房客,
  $设置在场,
  开设置栏,
  打开设置整页,
  关掉设置,
  展开设置,
  收起设置,
  坞上位,
} from "./settings-column.js"

export { guard, currentGeneration, invalidate } from "./guard.js"
export { sameList, setList, setValue } from "./identity.js"

export {
  fail,
  loadConnections,
  loadTasks,
  loadProjects,
  loadCredentials,
  loadProviders,
  loadContextUsage,
  loadSessions,
  loadTempSessions,
  loadRuns,
  loadRunDetail,
  resyncSession,
} from "./sync.js"

import { $items, $terminal, $terminalTrimmed } from "./transcript.js"
import { $connection, $notes, $ready } from "./connection.js"
import {
  $contextUsage,
  $credentials,
  $projects,
  $providers,
  $providersLoaded,
  $credentialsLoaded,
  $provenance,
  $sessionModels,
  $runDetail,
  $runs,
  $sessions,
} from "./catalog.js"
import {
  $activeProjectId,
  $activeSessionId,
  $drafts,
  $failedDrafts,
  $paletteOpen,
  $paletteQuery,
  $view,
} from "./view.js"
import { invalidate as invalidateGeneration } from "./guard.js"
import { 停掉核验追问 } from "./sync.js"
import { $sessionRecovery } from "./session-recovery.js"

/**
 * 把全部状态清回初始值。
 *
 * **为什么必须显式提供它**：这些 atom 是模块级单例，在同一个进程里
 * 跨测试、跨窗口重挂载都活着。写这个函数之前，一个测试留下的
 * `$activeProjectId` 指向了下一个测试里并不存在的项目，
 * 于是「新建会话」按钮一直是禁用的——**表现为「点了没反应」，
 * 而不是一条清楚的错误**。
 *
 * Hermes 把同一件事写成了纪律：*"Query invalidation alone cannot evict live
 * session stores — **wipe them**."*
 *
 * 目前只有测试调用它。将来做「切 profile / 换后端」时，
 * 那条路径也应当走这里，而不是各自 `set()` 一遍。
 */
export function resetAllState(): void {
  resetSelectionQuotes()
  showHome()
  resetCollaborationViews()
  clearCollaborationReturn()
  $deliveryViews.set(new Map())
  $routeViews.set(new Map())
  clearBotSession(); $bots.set([]); $botOwner.set(undefined); $botRooms.set({})
  $sessionRecovery.set({})
  $connection.set({ phase: "connecting" })
  $ready.set(false)
  $notes.set([])
  $projects.set([])
  $sessions.set([])
  $runs.set([])
  $runDetail.set(undefined)
  $provenance.set(undefined)
  $providers.set({ agents: [], providers: [] })
  $providersLoaded.set(false)
  $credentialsLoaded.set(false)
  $sessionModels.set({})
  $contextUsage.set(undefined)
  $credentials.set({ configured: [] })
  $activeProjectId.set(undefined)
  $activeSessionId.set(undefined)
  $view.set("conversation")
  $drafts.set({})
  $plotAttachments.set({})
  $failedDrafts.set({})
  $paletteOpen.set(false)
  $paletteQuery.set("")
  $items.set([])
  $terminal.set([])
  $terminalTrimmed.set(false)
  invalidateGeneration()
  // 凭证核验追问的定时器与世代是 sync.ts 里的模块态：不清的话上一条用例挂着的追问会打进下一条用例的假后端
  停掉核验追问()
}
