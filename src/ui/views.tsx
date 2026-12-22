import { 安全文件名 as 可令牌名 } from '../files/attachment-names.js'
import { SelectionActions } from './selection-actions.js'
import { SelectionQuoteCards } from './selection-quote-cards.js'
import { type SelectionQuote } from '../protocol/selection-quotes.js'
import {formatConversationSelectionQuotes} from './selection-quote-prompt.js'
import { $selectionQuotes, $selectionQuoteJump, selectionQuoteSourceHandled, acknowledgeSelectionQuoteSource, addSelectionQuote, removeSelectionQuote, takeSelectionQuotes, restoreSelectionQuotes, finishSelectionQuotes } from './state/selection-quotes.js'
import { $plotAttachments, setPlotAttachment, withPlot, splitPlot } from './plot-attachment.js'
import { originalQuestion } from "./research-rules.js"
import { splitLinkedScriptPrompt } from "./code-editor-ai.js"
import { ResultActions } from './science-results.js'
import { KernelOutputRow, formatBytes } from "./kernel-output-row.js"
export { KernelOutputRow }
import {autoArrangementRequestPrefix} from '../protocol/task-arrangement.js'
import { SkillReadSummary, SkillReadDetails } from "./skill-read-record.js"
import { ServiceMark } from "./service-mark.js"
import { WorkspaceMenu, type WorkspaceMenuData } from "./workspace-menu.js"
import { AnalysisRouteSummary } from "./analysis-route.js"
import type { KernelState } from '../protocol/index.js'
import { artifactEntries } from "./artifact-list.js"
import { displayRouteMessage } from "./state/analysis-route.js"
import type { AnalysisRoute } from "../protocol/analysis-route.js"
import { $待回答的会话 } from "./state/catalog.js"
import { QuestionCard, QuestionSummary, useQuestionTakeover } from "./question-card.js"
import { clearQuestionDraft } from "./question-drafts.js"
import type { QuestionAction, QuestionAnswer } from "../protocol/index.js"
/**
 * 会话侧栏、对话视图、终端 dock。
 *
 * **信息架构学 Claude app：打开就是对话，侧栏一直在。**
 *
 * 2026-08-08 修正：初版把项目面板做成首页、侧栏默认隐藏，作者反馈
 * 「和 Claude app 完全不一样」。根因是我把「你想知道的四样（状态/产出/成本/历史）」
 * 当成了首页——但那是**偶尔查**的东西，不是**打开时要看**的东西。
 * 打开 app 时要做的事是跟 agent 说话。
 */
import { Fragment, useImperativeHandle, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { dockTabOrder, useDockTabs } from "./dock-tabs.js"
import rpIcon from "../../packaging/icon.svg"
import { buildServerGroups } from "./server-navigation.js"
import { ServerSidebar, type ServerSidebarProps } from "./server-sidebar.js"
import { ProjectInfo } from "./project-info.js"
import { FolderBadge } from "./project-recovery.js"
import { ProjectActions } from "./project-actions.js"
import type { RemoteConnection } from "../protocol/index.js"
import type { View } from "./state/view.js"
import { HoverCard, 浮层事件, 详情图, type 悬停浮层, type 详情行 } from "./hover-card.js"
import { PaneBoundary } from "./pane-boundary.js"
import { 在组词 } from "./ime.js"
import { useNextPrompt } from "./next-prompt.js"
import { 草稿输入框 } from "./composer-field.js"
import { useComposerPaste } from "./composer-paste.js"
import { useStore } from "@nanostores/react"
import { $主区附栏行数, use报主区附栏行数 } from "./footer-rows.js"
import { ComposerSessionUsage, TurnUsage } from "./conversation-usage.js"
import type { ProjectSummary, SessionSummary, TaskSummary } from "../protocol/index.js"
import { $items, $待发, 在压缩, 有回音了, type 会话开关 } from "./state/transcript.js"
import { ContextMeter, 读仪表, 是压缩命令, use上下文用量 } from "./context-meter.js"
import { CompactionRow } from "./compaction-row.js"
import { FailedNotice } from "./failed-notice.js"
import { PermissionCard } from "./permission-card.js"
import type { ContextUsage } from "./panels.js"
import { 待发条 } from "./queued-strip.js"
import {
  RIGHT_DOCK_MAX,
  RIGHT_DOCK_MIN,
  type 坞房客,
} from "./state/right-dock.js"
import type { TranscriptItem, QueuedMessage } from "../protocol/index.js"
import { 子转录id, 执行那句 } from "../protocol/index.js"
import { 没说话 } from "../protocol/events.js"
import { TerminalPane } from "./terminal.js"
import { Button, EmptyState, Loader, Row, 导出提示, type 导出提示态 } from "./primitives.js"
import { $drafts, $slashItems, $退回的图, $failedDrafts, clearDraft, setDraft, restoreFailedDraft, takeFailedDraft, togglePalette, 退回输入框, 领退回的图, type ComposerImageAttachment, type ComposerFileAttachment } from "./state/view.js"
import { PermissionPill, type 权限档 } from "./permission-pill.js"
import { SlashMenu, 在打斜杠, 斜杠选完, 筛斜杠, 按能压滤, 是方案前缀, 去掉方案前缀 } from "./slash-menu.js"
import { 方案卡 } from "./plan-card.js"
import { AtMenu, AtRail, use艾特候选, 接管粘贴, type 引用文件源 } from "./at-menu.js"
import { 剥掉粘贴标记 } from "../files/mentions.js"
import { ComposerHighlight } from "./composer-highlight.js"
import { 在打艾特, 艾特选完, 抠掉引用 } from "./at-file.js"
import { TurnNavigator } from "./turn-navigator.js"
import { 默认转录预算, transcriptStart } from "./transcript-budget.js"
import { 是回显 } from "./state/transcript-slot.js"
import { 定位命中, type 跳转目标 } from "../protocol/search-match.js"
import { 滚到并高亮, 清高亮 } from "./search-jump.js"
import { ConversationSearch } from "./conversation-search.js"
import { ConversationActions } from "./conversation-actions.js"

import { SessionMenu, SessionMenuItems, SessionRenameInput, type 会话额外动作 } from "./session-menu-items.js"
import { 能进坞 } from "./state/side-chat.js"
export type { 会话额外动作 } from "./session-menu-items.js"
import { $待批准的会话, $跑着的会话, $未读, $artifacts, $cellCount, $projects, 是散的任务 } from "./state/catalog.js"
import { 读收起的组, 记收起的组, 读项目展开, 记项目展开 } from "./state/sidebar.js"
import { ProjectNotes } from './project-notes.js'
import { AgentMarkdown, ChatResultImages } from "./markdown.js"
import { AnsiText } from "./ansi-text.js"
import { stripAnsi } from "./ansi.js"
import { 网页卡 } from "./web.js"
import { 头一条网址 } from "../policy/local-url.js"
import { formatDuration, 多久之前, 年月日时分, 拆模型名, 短路径, 基名, 目录显示名 } from "./format.js"
import { ButtonHintLayer } from "./topbar.js"
import { 分支图标, 归档图标, 归档描边图标, 时钟图标, 时钟描边图标, 闹钟描边图标, 加号描边图标, 对话图标, 文件夹图标, 文件图标, 加号图标, 圆加号图标, 实心圆加号图标, 终端图标, 停止图标, 下拉图标, 上箭头图标, 铅笔图标, 回退图标, 删除图标, 三角图标, 复制图标, 技能图标, 设置图标, 插件图标, 勾图标 , 关闭图标 , R图标, Python图标 , 服务器图标 , 文件夹描边图标, 对话描边图标, 服务器描边图标, 搜索图标, 电脑图标, 概览图标, 图片文件图标, 表格文件图标 } from "./icons.js"
import { StickToBottom, type StickToBottomContext } from "use-stick-to-bottom"
import { 回到底部 } from "./back-to-bottom.js"

import { t, tf, msgid, $lang } from "./i18n/index.js"
import { SideSash } from "./sash.js"
import { EnhanceControl, type EnhanceMode, type EnhanceOutcome } from "./enhance.js"
import { 按类分组 } from "./agent-groups.js"
import { CellScript, ReplyScripts, StepOutputRow } from "./conversation-code.js"
import { ChatResultFiles, type ChatFileActions } from "./chat-result-files.js"
import { GeneratedStrip, 本轮产物, type 轮产物 } from "./generated-strip.js"
import { 分组转录, 汇总工具组, 工具组人话 } from "./tool-group.js"
import { 会话提到的案例, type 本轮案例 } from "./case-cards.js"
import { 案例卡片们 } from "./case-cards-view.js"
import type { ArtifactList } from "./state/catalog.js"
import { ComposerInputSurface, useComposerCallback } from "./composer-input-surface.js"
import { $workStepMode } from "./state/work-steps.js"
import { responseProcesses, processToolCommand, processToolFile, processToolPurpose } from "./response-process.js"
import { ResponseIdentity, ResponseProcessView, ResponseToolFiles, responseToolIcon, responseToolLabel } from "./response-process-view.js"
import { 思考段落摘要 } from "./thinking-summary.js"
import { BrainCircuitIcon } from "./brain-circuit.js"
/**
 * **一分钟走一格的「现在」**（2026-08-19）。
 *
 * 侧栏那一列写的是相对时间。不给它一个心跳的话，一段 59 分钟前的对话
 * 会一直显示 `59m`，直到你碰巧点了点别的东西才跳到 `1h`——
 * **一个不动的相对时间比没有更骗人**。
 *
 * ## 为什么是 60 秒，不是 1 秒
 *
 * 这一列最细的刻度就是分钟（不到一分钟写「刚刚」）。
 * 每秒重渲一次侧栏，换来的是**同一个字符串**。
 *
 * ## 为什么由侧栏一处读，不是每行各读一次
 *
 * 每行各读 `Date.now()` 的话，同一屏上的相对时间来自几十个不同的瞬间；
 * 更要紧的是**读时钟的组件没法测**——那个 tick 也就没地方挂。
 *
 * **导出给「远端服务器」那一区共用**（2026-08-19）：它也写相对时间
 * （没连着时写「上次连上是多久前」），而它长在 `App` 里、不在侧栏这棵树上。
 * 抄第二份的代价不是那几行，是**两份心跳迟早会各自漂移**——
 * 一个跳一个不跳的时候，人只会觉得「这个数有时候不准」。
 */
export function use现在(): number {
  const [现在, 设现在] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => 设现在(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  return 现在
}


/**
 * 对话头上的**工作目录**（T3-b，2026-08-12）。
 *
 * 两态，各说各的事：
 *   - **没设**：「未设工作目录 · 这是一段普通对话」。
 *     **不设不是「缺了什么」**，它是一个有含义的状态，所以这句话说的是
 *     *不设意味着什么*，而不是催人去设。作者的定义就是这一句。
 *   - **设了**：写出文件夹名（2026-09-28 起不写整条路径），点一下弹出整条路径与「另选文件夹…」。
 *
 * **常驻，不做悬停才出现**：本项目已经为「悬停才出现的入口」被报过两次
 * 「没有这个功能」，而两次代码都是好的。
 */
function ComposerEnvironment({ children, remote }: {
  children: React.ReactNode
  remote?: SessionSummary["remote"] | undefined
}) {
  return (
    <div className="composer-environment">
      {children}
      <span className="composer-location">
        {remote ? <服务器图标 /> : <电脑图标 />}
        <span>{remote?.label ?? t("本机")}</span>
      </span>
    </div>
  )
}

function WorkspaceEntry({ workspace, onPick, menu, onSelect, pickLabel }: {
  pickLabel?: string | undefined
  workspace?: string | undefined
  onPick?: (() => void) | undefined
  menu?: WorkspaceMenuData | undefined
  onSelect?: ((path: string | undefined) => void | Promise<void>) | undefined
}) {
  return menu && onSelect ? <WorkspaceMenu workspace={workspace} onPick={onPick} data={menu} onSelect={onSelect} />
    : <WorkspacePathEntry workspace={workspace} onPick={onPick} pickLabel={pickLabel} />
}

function WorkspacePathEntry({
  workspace,
  onPick,
  pickLabel,
}: {
  pickLabel?: string | undefined
  workspace?: string | undefined
  /** 去弹原生目录选择器（设一个 / 换一个）。**不给就只显示，不给「换」那一项** */
  onPick?: (() => void) | undefined
}) {
  /**
   * 形态是**一颗 chip**（2026-08-12，CDP 实测 WorkBuddy 的 `_chip_`）：
   * `padding: 0 8px` · 圆角 8 · **无边框无底色** · `gap: 4`
   * · 字 `14px/20px` · 色 `rgba(0,0,0,.5)` —— 比正文弱一档。
   *
   * **弱一档是有意的**：它是「这句话会在哪儿执行」的注脚，
   * 不该跟正在写的那句话抢。
   *
   * **chip 上只写文件夹名**（2026-09-28 作者要的：*只显示选中文件夹的名字，省地方*）。
   * 整条路径此前被省略号切成 `/var/folders/2t/y0qcl9r50cv…`——前半截谁都认得，要紧的那一段恰恰被切掉。
   * 同名目录也只显示末级名称；需要区分时点开 chip 查看完整路径。**干活用的仍是整条绝对路径**，只改显示。
   *
   * **整条路径不靠悬停也够得着**（本项目「悬停才出现的东西必须另有一个入口」）：
   *   - 可及名字（`aria-label`）是整条路径；
   *   - 点 chip 弹出一张小卡，第一行就是整条路径（可选中复制），下面才是「另选文件夹…」。
   * 没设目录时没有路径可看，点一下照旧直接去选。
   */
  const [开着, 设开着] = useState(false)
  const 盒 = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!开着) return
    const 关 = (e: MouseEvent) => {
      if (!盒.current?.contains(e.target as Node)) 设开着(false)
    }
    document.addEventListener("mousedown", 关)
    return () => document.removeEventListener("mousedown", 关)
  }, [开着])
  if (!workspace) {
    if (!onPick) return null
    return (
      <span className="ws-chip-group">
        <Button variant="ghost" size="sm" className="ws-chip" onClick={onPick}>
          <文件夹图标 />
          <span className="ws-chip-label">{t("工作目录")}</span>
          <下拉图标 />
        </Button>
      </span>
    )
  }
  const 文字 = 目录显示名(workspace)
  return (
    <span
      className="ws-chip-group"
      ref={盒}
      onKeyDown={(e) => {
        if (e.key === "Escape" && 开着) {
          e.stopPropagation()
          设开着(false)
        }
      }}
    >
      <Button
        variant="ghost"
        size="sm"
        className="ws-chip"
        data-ready="1"
        /**
         * 名字是整条路径（2026-09-28）：眼睛看到的文件夹名是它的最后一段，
         * 所以「读屏念到的包含眼睛看到的」（WCAG 2.5.3）仍然成立。
         * **不挂 `title`**：设计契约禁止按钮上的原生 title（无样式、约 500ms 延迟、读屏读不到）。
         */
        aria-label={tf("工作目录：{0}", workspace)}
        aria-haspopup="dialog"
        aria-expanded={开着}
        onClick={() => 设开着((v) => !v)}
      >
        <文件夹图标 />
        <span className="ws-chip-label">{文字}</span>
        <下拉图标 />
      </Button>
      {开着 ? (
        <div className="ws-pop" role="dialog" aria-label={t("工作目录")}>
          {/* 只读、可选中：整条绝对路径就是这张卡存在的理由 */}
          <div className="ws-pop-path">{workspace}</div>
          {onPick ? (
            <Button
              variant="ghost"
              size="inline"
              className="ws-pop-change"
              onClick={() => {
                设开着(false)
                onPick()
              }}
            >
              {pickLabel ?? t("另选文件夹…")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </span>
  )
}

function 项目图标() {
  return <文件夹图标 className="row-icon" />
}

/**
 * 侧栏里的一行会话（2026-08-10）。
 *
 * 作者：*「要模仿一下 codex app 或者 claude app，就是可以置顶，
 * 可以挪动对话的顺序，可以重命名，可以删除。」*
 *
 * ## 两个可见性规则，都是踩出来的
 *
 * 1. **当前那一行的动作常驻显示。** 上一版删除键是 `opacity: 0`，
 *    作者的反馈是「会话还是不能删除」——**看不见的能力等于不存在**。
 * 2. **改名就地进行。** `window.prompt` 在 Electron 里直接抛错，
 *    而且本项目已经为它栽过一次（写下规则的人是我，违反它的也是我）。
 */
/**
 * 悬停时把标题推出来读完（2026-08-15 作者要的，形态取自 Codex）。
 *
 * ## 只在真的溢出时才动
 *
 * 量出溢出多少（`scrollWidth - clientWidth`），写进一个 CSS 变量，
 * 动画按它走。**不溢出就一个像素都不动**——一条本来就看得全的标题
 * 在鼠标划过时抖一下，是最廉价的那种烦人。
 *
 * ## 时长按距离算，不是固定值
 *
 * 固定时长的话，短标题嗖一下、长标题慢吞吞。这里按「每秒 40 像素」算，
 * **所有标题的阅读速度一样**。
 */
function 用跑马灯() {
  return {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget.querySelector(".sess-title") as HTMLElement | null
      if (!el) return
      const 溢出 = el.scrollWidth - el.clientWidth
      // **1px 以内不算溢出**：亚像素舍入随处可见，不挡的话几乎每条都会抖
      if (溢出 <= 1) return
      /**
       * 变量写在外层（`data-跑` 也在外层，判据与样式都挂在它上面），
       * **而动画是里层在跑**——外层负责裁，里层负责动，两件事不能同一层。
       */
      el.style.setProperty("--跑多远", `-${溢出}px`)
      el.style.setProperty("--跑多久", `${Math.max(1.2, 溢出 / 40)}s`)
      el.dataset["跑"] = "1"
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget.querySelector(".sess-title") as HTMLElement | null
      if (!el) return
      delete el.dataset["跑"]
      el.style.removeProperty("--跑多远")
      el.style.removeProperty("--跑多久")
    },
  }
}

export function SessionRow({
  session,
  active,
  current,
  label,
  onPick,
  onDelete,
  onRename,
  onPin,
  onArchive,
  onPutInDock,
  onExtra,
  onFileProject,
  未读,
  onMarkUnread,
  onMove,
  drag,
  select,
  onHover,
  副标题,
  详情,
  跑着,
  等你点头,
  等你回答,
  现在,
}: {
  session: SessionSummary
  active: boolean
  /** 是不是选中的那一个。**动作按它决定常驻还是悬停** */
  current: boolean
  /** agent id → 该怎么称呼（`ds-chat` → `DeepSeek`）。缺省时用 id */
  label?: ((agentId: string) => string) | undefined
  /**
   * 悬停时报出全文，由侧栏统一画那张卡（2026-08-15）。
   *
   * **卡不由这一行自己画**：它要 `position: fixed` 才不会被侧栏的
   * `overflow: auto` 裁掉，而每行各画一张的话，同时存在几十个隐藏节点。
   * **不给这个回调就完全没有浮层**——旧的调用点一个字不受影响。
   */
  onHover?: ((x: 悬停浮层 | undefined) => void) | undefined
  /** 卡上第二行：这段对话属于哪儿。**光有标题有时答不了「哪一段」** */
  副标题?: string | undefined
  /** 卡上的细节行（上次活动、目录…）。**行上只留标题**，这些在这儿看 */
  详情?: readonly 详情行[] | undefined
  onPick: () => void
  onDelete?: (() => void) | undefined
  onRename?: ((title: string) => void) | undefined
  onPin?: (() => void) | undefined
  /** 归档（2026-08-22）：从侧栏藏起来，不删。**没给就不画** */
  onArchive?: (() => void) | undefined
  onPutInDock?: (() => void) | undefined
  /** 菜单补的五项（2026-08-22，学自 dsh-codex-ui）：fork、在访达里打开、复制三样 */
  onFileProject?: (() => void) | undefined
  onExtra?: ((action: 会话额外动作) => void) | undefined
  /** 未读点与「标为未读」（codex-polish ⑤） */
  未读?: boolean | undefined
  onMarkUnread?: (() => void) | undefined
  onMove?: ((direction: "up" | "down") => void) | undefined
  /**
   * 拖拽排序的接线。**不给就整行不可拖**——
   * 一个拖得动却什么都不会发生的列表比不能拖更糟。
   */
  drag?:
    | {
        onStart: () => void
        onOver: () => void
        onDrop: () => void
        onEnd: () => void
        /** 拖到这一行上方了。用来画那条落点线 */
        over: boolean
        /** 正在被拖的就是这一行 */
        self: boolean
      }
    | undefined
  /**
   * 批量选择（2026-08-12，作者：*「会话越来越多了，能否给我来一个批量处理的
   * 选项，我可以批量删除」*）。
   *
   * **不给就整套不出现**——平时那个勾选框只是噪声，
   * 而「选择模式」这件事本身要由外面统一管：一次只能有一种模式。
   */
  select?: { checked: boolean; onToggle: () => void } | undefined
  /**
   * 这一段**此刻正在等模型回话**（2026-08-19）。
   *
   * 作者选的形状：*「换成时间，但『正在跑』要看得见。」*
   * 平时那一格写「多久之前」，只有在跑时才换成标记——
   * 理由是 `alive` 几乎恒真（它只意味着有个进程），而「它正在干活」是真信息：
   * **你切走了也想知道**。
   */
  跑着?: boolean | undefined
  /** 等待用户回答权限卡；优先于跑着与未读显示 */
  等你点头?: boolean | undefined
  等你回答?: boolean | undefined
  /**
   * 「现在」是几点。**由上面统一给，不在这一行里读时钟。**
   *
   * 每一行各读一次 `Date.now()` 的话，同一屏上的相对时间会来自几十个
   * 不同的瞬间；更要紧的是**读时钟的组件没法测**——
   * 一分钟一跳的那个 tick 也就没地方挂。
   */
  现在?: number | undefined
}) {
  const [menu, setMenu] = useState(false)
  const putInDock = 能进坞(session) ? onPutInDock : undefined
  const [editing, setEditing] = useState<string | undefined>(undefined)
  const 名字 = session.title ?? t("新会话")
  /**
   * 菜单开在哪（2026-08-11 改）。
   *
   * ## 它为什么必须脱离那个滚动容器
   *
   * 作者：*「即便是有多少对话，我只要是弹出 `⋯` 的时候，应该在对话的右侧
   * 弹出，而不是在对话的地方弹出来滚动条。」*
   *
   * 会话列表是 `max-height: 45vh; overflow-y: auto`，而菜单原来是
   * `position: absolute` —— **它被这个滚动容器裁掉**，浏览器于是给出一条
   * 滚动条让你去够它。只有一条对话时更难受：列表本身没得滚，
   * 那个菜单就永远只露半截。
   *
   * 改成 `fixed` 并按按钮的位置算：**它不再属于任何一个会滚的盒子**。
   */
  const 按钮 = useRef<HTMLButtonElement>(null)
  const [位置, 设位置] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const 打开菜单 = (指针?: { x: number; y: number }) => {
    if (指针) {
      // 右键直接在指针旁打开；给菜单留出空间，避免贴着窗口边缘被裁掉。
      设位置({
        top: 指针.y,
        left: 指针.x,
      })
    } else {
      const r = 按钮.current?.getBoundingClientRect()
      if (r) {
        /**
         * **开在行的右侧**（作者的原话）。贴着按钮右边一点，垂直居中对齐它。
         * 下面放不下就往上翻——**宁可翻上去，也不要露半截**。
         */
        设位置({ top: r.top - 4, left: r.right + 6 })
      }
    }
    setMenu(true)
  }

  const 跑 = 用跑马灯()
  const 浮 = 浮层事件(onHover, 名字, 副标题, 详情, "对话")
  /** 两套事件合到一起：**都挂在同一行上**，各管各的 */
  const 悬停 = {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      跑.onMouseEnter(e)
      浮.onMouseEnter?.(e)
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
      跑.onMouseLeave(e)
      浮.onMouseLeave?.()
    },
  }

  if (editing !== undefined) return (
    <li className="sess-item editing">
      <SessionRenameInput title={名字} initialValue={editing} onSubmit={title => { onRename?.(title); setEditing(undefined) }} onCancel={() => setEditing(undefined)} />
    </li>
  )

  return (
    <li
      className={[
        "sess-item",
        current ? "current" : "",
        menu ? "menu-open" : "",
        drag?.over ? "drop-target" : "",
        drag?.self ? "dragging" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      /**
       * **状态从屏幕上撤了，但判据还要它**（2026-08-19）。
       *
       * 那个 `alive` / `exited` 的字换成了时间。可视觉基线原先正是靠
       * 「等 `.state.alive` 出现」才不会拍到 `starting` 那一帧——
       * **摘掉一个东西的时候，挂在它身上的判据要先找到新的锚**，
       * 否则那条基线会从「稳」变成「偶尔拍到半截」，而它红起来看不出原因。
       *
       * 放在 `data-` 上：**它不占一个像素**，所以不会把状态又画回屏幕上。
       */
      data-state={session.state}
      data-running={跑着 ? "1" : undefined}
      data-waiting-approval={等你点头 ? "1" : undefined}
      data-waiting-answer={等你回答 ? "1" : undefined}
      onContextMenu={onDelete || onRename || onPin || onMove || onArchive || onExtra || onMarkUnread || putInDock
        ? (e) => {
            e.preventDefault()
            打开菜单({ x: e.clientX, y: e.clientY })
          }
        : undefined}
      draggable={drag !== undefined}
      onDragStart={drag?.onStart}
      onDragEnd={drag?.onEnd}
      onDragOver={
        drag
          ? (e) => {
              // **必须 preventDefault**，否则这一格根本不算合法落点
              e.preventDefault()
              drag.onOver()
            }
          : undefined
      }
      onDrop={
        drag
          ? (e) => {
              e.preventDefault()
              drag.onDrop()
            }
          : undefined
      }
    >
      {select ? (
        /**
         * **勾选框在行首**（2026-08-12）。
         *
         * 用原生 `<input type=checkbox>`：**键盘、读屏、空格键全都自带**，
         * 自绘一个方块要把这些一样样补回来，而本项目已经在
         * 「自绘一行丢掉所有动作」上栽过一次。
         */
        <input
          type="checkbox"
          className="sess-check"
          checked={select.checked}
          onChange={select.onToggle}
          aria-label={tf("选择会话：{0}", 名字)}
        />
      ) : null}
      <Row
        active={active}
        onClick={select ? select.onToggle : onPick}
        {...(悬停 ?? {})}
      >
        <span className="sess">
          <span className="name">
            {/* 行上不再画对话图标（2026-08-21 作者要的）：它挪到悬停卡的标题前 */}
            {/* 行首那个点（2026-08-23 作者要的：先是「-」，嫌小，改成点；在跑的那段点是绿的）由 `.sess .name::before` 画——不进文本，读屏与判据都不碰它 */}
            {/* 置顶标记在名字前面：**它是这一行的属性，不是一个动作** */}
            {session.pinned ? (
              <span className="pin-mark" aria-label={t("已置顶")}>
                ▲
              </span>
            ) : null}
            {/**
              * **标题自己一个元素**（2026-08-15 作者要的跑马灯）。
              *
              * 在此之前它是 `.name` 里的一个裸文本节点，与图标并排——
              * 那样没法单独平移它。**截断本来就是好的**（实测 `nowrap` +
              * `ellipsis`，内容宽 455 而盒子宽 107），这里加的只是
              * 「悬停时把它推出来读完」。
              *
              * `data-full` 让浮层与判据都拿得到全文：**屏幕上那一截是省略过的**，
              * 从 DOM 文本里读不出原话。
              */}
            <span className="sess-title" data-full={名字}>
              {/**
                * **裁剪的那层与移动的那层必须分开**（2026-08-15 作者报的）。
                *
                * 第一版把动画加在外面那个带 `overflow: hidden` 的元素自己身上——
                * `transform` 移动的是**整个盒子**，于是它整体滑出自己的位置、
                * 压到前面那个图标上。**它的 `overflow` 裁的是它的内容，
                * 裁不住它自己。** 判据量到的是左缘从 48 跑到 −254。
                */}
              <span className="sess-title-run">{名字}</span>
            </span>
          </span>
          {/**
            * **副信息收到同一行的右端**（2026-08-12，实测 WorkBuddy）。
            *
            * 它那儿会话行是 `240×31` 单行：标题在左、时刻在右。
            * 我们此前是标题在上、来路在下——**53px，高出七成**，
            * 一屏少放三分之一的对话。
            *
            * **agent 名从这一行拿掉了**：它已经不是这一行才答得了的问题——
            * 每条回答上都记着是谁答的（`item.by`，2026-08-12 加的），
            * composer 上还有一颗 pill。留在这里只是把行撑高。
            *
            * **远端仍然写目录**：对那条线来说「在哪个目录」比「什么时候建的」
            * 要紧得多——那是一次「把这里的文件都删了」会落到哪儿。
            */}
          {/**
            * **本地会话这一格现在是空的**（2026-08-19）。
            *
            * 它原先写创建时刻（`14:48`）。右端那一格换成「多久之前」之后，
            * **同一行上就有了两个时间**——屏幕上量到的后果是标题被挤成
            * 「100G 单细胞」「Kimi App 是」，而标题才是找对话时真正在读的东西。
            *
            * 两个里留哪个不用犹豫：`14:48` 要人自己拿今天几号去减，
            * 而那正是这一轮要替人做掉的事。
            *
            * **远端仍然写目录**（2026-08-12 那条理由一个字没变）：
            * 对那条线来说「在哪个目录」比「什么时候」要紧得多——
            * 那是一次「把这里的文件都删了」会落到哪儿。
            */}
          {/* 远端目录 2026-08-21 起挪到悬停卡上——行上只留标题（作者定的） */}
        </span>
        {/**
          * **这一列写「多久之前」，不写 `alive`**（2026-08-19，作者要的，
          * 形状取自 Hermes：`14h` `23h` `2d` `7d` `9d`）。
          *
          * 作者：*「我们现在的会话都是 alive 啥的，其实我们可以学习一下 Hermes，
          * 距离上一次对话是多久了。」*
          *
          * ## 三个决定写在这里
          *
          * **① `alive` 是噪声，「正在跑」不是。** 前者几乎恒真——它只意味着
          * 本进程里有一个活着的运行时；后者是你切走之后仍然想知道的事。
          * 所以状态字换成时间，**但在跑时那一格换成跑着的标记**。
          *
          * **② 时间取自 `lastActiveAt`，缺席才退回 `createdAt`。**
          * 那个字段是从账本反推的（见协议里那段）。
          * 缺席的含义是**「建了但没干过活」**，退回创建时刻是这一层的决定——
          * 协议那一层刻意没有替我们做这个决定。
          *
          * **③ 完整时刻进 `title` 之外的地方读不到，所以给 `data-when`。**
          * 屏幕上那一截是「2d」，而判据与将来的悬停卡要拿得到原文。
          */}
        {/* 未读点（codex-polish ⑤）：不是正看着的那段说完了。跑着的时候不画——跑着本身就是状态 */}
        {未读 && !跑着 && !等你点头 ? <span className="sess-unread" aria-label={t("有新回复")} /> : null}
        <span
          className={`sess-when${等你点头 ? " waiting-approval" : 等你回答 ? " waiting-answer" : 跑着 ? " running" : ""}`}
          data-when={session.lastActiveAt ?? session.createdAt}
        >
          {等你点头 ? t("待批准") : 等你回答 ? t("等你回答") : 跑着 ? t("跑着") : 多久之前(session.lastActiveAt ?? session.createdAt, 现在 ?? Date.now())}
        </span>
      </Row>

      {onDelete || onRename || onPin || onMove || onArchive || onExtra || onMarkUnread || putInDock ? (
        <div className="row-actions">
          <Button
            variant="ghost"
            size="row-action"
            className="row-more"
            ref={按钮}
            aria-label={tf("会话操作：{0}", 名字)}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => (menu ? setMenu(false) : 打开菜单())}
          >
            ⋯
          </Button>
          {menu ? (
            <SessionMenu label={tf("会话操作：{0}", 名字)} position={位置} onClose={() => setMenu(false)} restoreFocus={() => 按钮.current?.focus()}>
              <SessionMenuItems pinned={session.pinned} unread={未读} actions={{ onPin, onRename, onMove, onArchive, onMarkUnread, onFileProject, onExtra, onDelete }} onRename={() => setEditing(session.title ?? "")} onClose={() => setMenu(false)} onPutInDock={putInDock} />
            </SessionMenu>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

/**
 * 输入卡左下角那颗 `＋`（2026-08-13）。
 *
 * 作者：*「其实是一个按钮，点击进去有几个选项，上传文件，上传图片，
 * 上传数据，之类的，可以供我们进行选择。」*
 *
 * ## 三项之间的区别，是文件浏览器里的类型过滤
 *
 * 挑数据时不必在一堆截图里翻，挑图片时也一样。
 * 每一档都留着「所有文件」那条退路：过滤器猜错扩展名时，人得能自己绕过去。
 *
 * ## 关于图片：**能不能认图是模型的事，不是这个菜单的事**
 *
 * 作者纠正过我一次：*「是否识别图片，那是 LLM 的事情，而不是我们工具的事情，
 * 别忘了我还有 kimi-2.7，这是带有图像识别的。」* 他是对的——
 * 我上一版拿「模型看不见图」当理由去限定这个入口，**那个判断不该由这里做**。
 *
 * **但有一件事必须说清楚，因为它是我们这一侧的欠账**：
 * 这颗按钮现在插进去的是**一个路径**。带视觉的模型看得懂图，
 * 却看不懂一个路径——要真的把图送到它眼前，得让消息带上图片内容
 * （协议、`runtime/native.ts` 的提示词装配、以及 pi 那边的 `processImage`
 * 三处都要动）。**那件事还没做。**
 * 在做之前，agent 对图片能干的是 bash / Python 够得着的那些
 * （读尺寸、转格式、跑处理）——**这不是「图像识别」，不该混为一谈**。
 *
 * ## 它做的事：把路径插进输入框
 *
 * 不是真的「上传」——**东西本来就在这台机器上**，而 agent 的手也在
 * （bash 的 cwd 就是这段对话的工作目录）。所以「把这个文件给它」的真实含义
 * 是**告诉它去看哪儿**，那就是一个路径。
 */
const 上传项 = [
  { kind: "any", 名: msgid("上传文件") },
  { kind: "image", 名: msgid("上传图片") },
  { kind: "data", 名: msgid("上传数据") },
] as const

function AttachButton({ workspace, onInsert, onAttachImages, ready, plan, enhanceControl }: {
  enhanceControl?: ((close: () => void, open: boolean) => React.ReactNode) | undefined
  ready?: boolean | undefined
  workspace?: string | undefined
  onInsert: (text: string) => void
  onAttachImages?: ((paths: readonly string[]) => void) | undefined
  plan?: { on: boolean; reason?: string | undefined; onToggle?: ((on: boolean) => void) | undefined } | undefined
}) {
  const [开着, 设开着] = useState(false)
  const 盒 = useRef<HTMLDivElement>(null)
  const 扳机 = useRef<HTMLButtonElement>(null)
  const 菜单盒 = useRef<HTMLDivElement>(null)
  const 收起 = () => {
    设开着(false)
    扳机.current?.focus()
  }
  useLayoutEffect(() => {
    if (!开着 || !菜单盒.current || !扳机.current) return
    const menu = 菜单盒.current
    const trigger = 扳机.current
    const place = () => {
      const rect = trigger.getBoundingClientRect()
      menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`
      menu.style.top = `${Math.max(8, rect.top - menu.offsetHeight - 8)}px`
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [开着])
  useEffect(() => {
    if (!开着) return
    菜单盒.current?.querySelector<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')?.focus()
    const 关 = (e: MouseEvent) => {
      if (!盒.current?.contains(e.target as Node) && !菜单盒.current?.contains(e.target as Node)) 设开着(false)
    }
    document.addEventListener("mousedown", 关)
    return () => document.removeEventListener("mousedown", 关)
  }, [开着])

  const 挑 = async (kind: "any" | "image" | "data") => {
    收起()
    const 选中 = await 挑文件(kind, workspace)
    if (选中.length === 0) return // 取消了：什么都不做，也不吭声
    /**
     * **图片走附件，别的走文本。**
     *
     * 图片给的是**绝对路径**：主进程要按它读盘，而相对路径的参照系
     * 在那一侧不一定是同一个目录。别处（文件 / 数据）缩成相对路径是为了好读，
     * 而它最终是给人和 agent 看的字，不是给 fs 用的。
     */
    if (kind === "image" && onAttachImages) {
      onAttachImages(选中)
      return
    }
    /**
     * **插的是 `@` 引用，不是裸路径**（2026-08-25 作者点破：「上传文件按理和 @ 是一个样子」）。
     * 同一份识别语法（`引用令牌`）会让它出现在输入框上方的引用栏里：点得开、摘得掉，
     * 发送时按「路径 + 类型」交给模型——与手敲 `@` 完全同一条路。
     * **带空白的路径进不了令牌**（识别到空白就断），这样的退回裸路径——退化但不撒谎。
     */
    onInsert(选中.map((p) => {
      const 相对 = 相对于(p, workspace)
      return /\s/.test(相对) ? 相对 : `@${相对}`
    }).join(" "))
  }

  return (
    <div className="attach" data-ready={ready ? "1" : undefined} ref={盒}
      onKeyDown={(e) => {
        if (e.key === "Escape" && 开着) {
          e.preventDefault()
          e.stopPropagation()
          收起()
          return
        }
        if (e.key === "Tab") { 收起(); return }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return
        e.preventDefault()
        if (!开着) { 设开着(true); return }
        const items = Array.from(菜单盒.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? [])
        const current = items.indexOf(document.activeElement as HTMLButtonElement)
        const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (current + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length
        items[next]?.focus()
      }}>
      <Button ref={扳机} variant="ghost" size="icon" className="attach-trigger"
        aria-label={t("添加内容")} aria-haspopup="menu" aria-expanded={开着}
        onClick={() => 设开着((v) => !v)}>
        <加号图标 />
      </Button>
      {createPortal(<div ref={菜单盒} className="menu attach-menu composer-add-menu" data-composer-side={Boolean(盒.current?.closest(".side-chat"))} role="menu" aria-label={t("添加内容")} hidden={!开着}>
          {上传项.filter((item) => item.kind !== "image" || onAttachImages).map((item) => (
            <Button key={item.kind} variant="ghost" size="inline" role="menuitem" tabIndex={-1} onClick={() => void 挑(item.kind)}>
              {item.kind === "image" ? <图片文件图标 /> : item.kind === "data" ? <表格文件图标 /> : <文件图标 />}
              <span>{t(item.名)}</span>
            </Button>
          ))}
          <ProjectNotes closeMenu={收起}/>
          {enhanceControl || plan ? <div className="composer-menu-divider" role="separator" /> : null}
          {enhanceControl?.(收起, 开着)}
          {plan ? (
            <Button variant="ghost" size="inline" role="menuitemcheckbox" tabIndex={-1} aria-label={t("先出方案")}
              aria-checked={plan.on && !plan.reason} disabled={!plan.onToggle || Boolean(plan.reason)}
              onClick={() => { 收起(); plan.onToggle?.(!plan.on) }}>
              <概览图标 />
              <span className="composer-menu-label">{t("先出方案")}{plan.reason ? <span className="composer-menu-reason">{plan.reason}</span> : null}</span>
              <span className="composer-menu-shortcut" aria-hidden="true">/plan</span>
              {plan.on && !plan.reason ? <勾图标 className="composer-plan-check" /> : null}
            </Button>
          ) : null}
        </div>, document.body)}
    </div>
  )
}

/** 摘要未加载的会话仍使用同一菜单入口；删除沿用原任务确认流程。 */
function TaskSessionMenu({ title, onDelete }: { title: string; onDelete: () => void }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  return <div className="row-actions">
    <Button ref={trigger} variant="ghost" size="row-action" className="row-more"
      aria-label={tf("会话操作：{0}", title)} aria-haspopup="menu" aria-expanded={open}
      onClick={() => {
        const rect = trigger.current?.getBoundingClientRect()
        if (rect) setPosition({ top: rect.top - 4, left: rect.right + 6 })
        setOpen(value => !value)
      }}>⋯</Button>
    {open ? <SessionMenu label={tf("会话操作：{0}", title)} position={position}
      onClose={() => setOpen(false)} restoreFocus={() => trigger.current?.focus()}>
      <SessionMenuItems actions={{ onDelete }} onRename={() => {}} onClose={() => setOpen(false)} />
    </SessionMenu> : null}
  </div>
}

/** 常驻终端入口与命令面板共用现有开关，不提交输入框草稿。 */
function ComposerTerminalButton({ onToggle, open }: { onToggle?: (() => void) | undefined; open?: boolean | undefined }) {
  return onToggle ? <Button variant="ghost" size="icon" className="dock-toggle"
    aria-label={t("终端面板")} aria-pressed={Boolean(open)} onClick={onToggle}>
    <终端图标 />
  </Button> : null
}

/**
 * 一张待发的图（协议 4.13）。
 *
 * 两个来源的形状不同，**因为它们手上的东西本来就不同**：
 * 从磁盘挑的有路径（主进程去读），粘贴板里的只有字节（它压根不是磁盘上的文件）。
 * `名` 只用来在 chip 上显示。
 */
type 待发的图 = ComposerImageAttachment

/** 协议 4.13 里 `images` 那一项的形状。**渲染侧只认这两种来源** */
export type 图片来源 =
  | { from: "path"; path: string }
  | { from: "bytes"; data: string; mimeType: string }

/** 送给协议的形状——把只给人看的 `名` 摘掉 */
function 报给协议(x: 待发的图) {
  return x.from === "path"
    ? ({ from: "path", path: x.path } as const)
    : ({ from: "bytes", data: x.data, mimeType: x.mimeType } as const)
}

/**
 * 一批 `File` → 待发的图（2026-08-13，粘贴与拖拽共用）。
 *
 * **能拿到磁盘路径就走 `path`**——那样它与「＋ 挑文件」是完全同一条路，
 * 主进程读盘、按上限缩放。拿不到（从浏览器里拖来的图、剪贴板里的截图）
 * 才退回字节。
 *
 * 不这么分的话会出现一种很难解释的不一致：**同一张大图，用 ＋ 挑进来没事，
 * 拖进来却说太大**——因为字节那条路没有主进程那一步缩放。
 */
async function 文件们成图(files: readonly File[]): Promise<待发的图[]> {
  const w = window as unknown as { dawn?: { pathForFile?: (f: File) => string } }
  const 出: 待发的图[] = []
  const 见过 = new Set<string>()
  for (const blob of files) {
    if (!blob.type.startsWith("image/")) continue
    // 两个来源可能指向同一张：**按「名字+大小」去重**，否则一次进来两张
    const 记号 = `${blob.name}|${blob.size}|${blob.type}`
    if (见过.has(记号)) continue
    见过.add(记号)

    const path = w.dawn?.pathForFile?.(blob) ?? ""
    if (path) {
      出.push({ from: "path", path, 名: blob.name || 基名(path) })
      continue
    }
    const dataUrl = await new Promise<string>((res, rej) => {
      const r = new FileReader()
      r.onload = () => res(String(r.result))
      r.onerror = () => rej(r.error ?? new Error("读不出这张图"))
      r.readAsDataURL(blob)
    })
    出.push({
      from: "bytes",
      data: dataUrl.slice(dataUrl.indexOf(",") + 1),
      mimeType: blob.type,
      // 剪贴板里的截图没有名字，**给一个说得清来路的**，而不是「未命名」
      名: blob.name || "粘贴的图片",
      /** 字节这一支的预览不用问主进程：它已经在手上了 */
      预览: dataUrl,
    })
  }
  return 出
}

// A native export can come back anywhere in the window, alone or alongside
// real attachments. Exclude only the staged file, never an external namesake.
function externalDropFile(file: File) {
  return !window.dawn?.isDragExport?.(file)
}

function droppedAttachments(e: DragEvent) {
  const files = Array.from(e.dataTransfer?.files ?? [])
  if (files.length) e.preventDefault()
  return files.filter(externalDropFile)
}

/** 一次拖拽/粘贴里所有的图片文件。**`items` 与 `files` 都要看**，见下 */
function 捡出图片文件(dt: DataTransfer | null): File[] {
  if (!dt) return []
  return [
    ...Array.from(dt.items)
      .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
      .map((it) => it.getAsFile())
      .filter((f): f is File => !!f),
    ...Array.from(dt.files).filter((f) => f.type.startsWith("image/")),
  ]
}

/**
 * 给 `path` 那一支补上缩略图（异步，后到）。
 *
 * **chip 先出现、预览后到**：反过来（等缩略图回来再画）会让人
 * 松手之后有一段什么都不发生的空窗，而那正是「点了没反应」的样子。
 */
function 补预览(批: readonly 待发的图[], 设: (f: (前: 待发的图[]) => 待发的图[]) => void): void {
  for (const one of 批) {
    if (one.from !== "path" || one.预览) continue
    const path = one.path
    void 要缩略图(path).then((预览) => {
      if (!预览) return
      设((前) => 前.map((x) => (x.from === "path" && x.path === path ? { ...x, 预览 } : x)))
    })
  }
}

/** 排队中的外部文件（2026-08-25，学自 dsh-paste-input）：源路径与字节二选一，发送才落盘 */
export type 排队的外部文件 = ComposerFileAttachment

/** The composer and disk storage share the same reference-safe naming contract. */
export { 可令牌名 }

/**
 * 输入框镜像层：保留既有引用灰底，并给Markdown原始标记和围栏脚本着色。
 * 主对话、首页及坞内会话共用；光标、输入法和选区仍在textarea上，滚动由外面同步。
 */
export function 引用高亮层({ text, 滚 }: { text: string; 滚: number }) {
  return <ComposerHighlight text={text} scrollTop={滚} />
}

/**
 * 点开附件缩略图看大图（2026-08-25，作者要的，学 Codex）：对话窗口里一层浅罩 + 原图，
 * 点罩或 Esc 关。带路径的用 `file://` 取原图（缩略图是缩过的）；字节的直接用手上的 dataURL。
 */
export function 附图大图({ src, 名, onClose }: { src: string; 名: string; onClose: () => void }) {
  useEffect(() => {
    const 键 = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", 键)
    return () => window.removeEventListener("keydown", 键)
  }, [onClose])
  return (
    <div className="img-lightbox" role="dialog" aria-label={名} onClick={onClose}>
      <img src={src} alt={名} onClick={(e) => e.stopPropagation()} />
    </div>
  )
}

/** 缩略图 → 大图的取图口径：路径的走 file://（原图），字节的用手上的 dataURL */
export function 大图来源(图: 待发的图): string | undefined {
  if (图.from === "path") return `file://${encodeURI(图.path)}`
  return 图.预览
}

/** 粘贴和拖放按到达顺序入队。等最后一批图片提交到 React 后，才让表单重新读取附件。 */
function useComposerImages(
  scope: string,
  input: React.RefObject<HTMLTextAreaElement | null>,
  setImages: React.Dispatch<React.SetStateAction<待发的图[]>>,
  report: (message: string) => void,
) {
  type Queue = { tail: Promise<void>; last: symbol; resume?: () => void }
  const pending = useRef<Queue | null>(null)
  const [committed, setCommitted] = useState<symbol>()
  useLayoutEffect(() => () => { pending.current = null }, [scope])

  const receive = useCallback((files: readonly File[]) => {
    if (!files.length) return
    const id = Symbol()
    const queue: Queue = pending.current ??= { tail: Promise.resolve(), last: id }
    queue.last = id
    delete queue.resume
    queue.tail = queue.tail.then(async () => {
      if (pending.current !== queue) return
      try {
        const batch = await 文件们成图(files)
        if (pending.current !== queue) return
        setImages(current => [...current, ...batch])
        补预览(batch, setImages)
      } catch (error) {
        if (pending.current !== queue) return
        delete queue.resume
        report(error instanceof Error ? error.message : String(error))
      }
      setCommitted(id)
    })
  }, [setImages, report])

  useEffect(() => {
    const queue = pending.current
    if (!queue || queue.last !== committed) return
    pending.current = null
    queue.resume?.()
  }, [committed])

  // 合并重复提交。等待期间改稿、切会话或再次粘图时，不自动发送新的内容。
  function deferSend(send: () => void) {
    const queue = pending.current
    if (!queue) return false
    const field = input.current
    const draft = field?.value
    queue.resume = () => {
      if (field?.isConnected && field === input.current && !field.disabled &&
          !field.dataset.composing && field.value === draft) send()
    }
    return true
  }
  return { receive, deferSend }
}

/** 同一次 Office 复制可同时提供图片和文本。文字在事件内读取，图片继续异步生成附件。 */
function 接收粘贴附件(
  e: React.ClipboardEvent<HTMLTextAreaElement>,
  pasteImageText: ReturnType<typeof useComposerPaste>["pasteImageText"],
  receive: (files: readonly File[]) => void,
  收文件: (files: readonly File[]) => void,
): boolean {
  const images = 捡出图片文件(e.clipboardData)
  const files = Array.from(e.clipboardData.files).filter(f => !f.type.startsWith("image/"))
  if (!images.length && !files.length) return false
  e.preventDefault()
  if (images.length) {
    receive(images)
    if (!files.length) pasteImageText(e.currentTarget, e.clipboardData)
  }
  if (files.length) 收文件(files)
  return true
}

/**
 * 问主进程要一张缩略图（`data:` URL）。**拿不到就返回 undefined**——
 * 预览出不来只是看不见，不该拦住发送。
 */
async function 要缩略图(path: string): Promise<string | undefined> {
  const w = window as unknown as { dawn?: { imageThumb?: (p: string) => Promise<string | null> } }
  return (await w.dawn?.imageThumb?.(path)) ?? undefined
}

/**
 * 开系统的文件浏览器，拿回选中的路径（协议 4.12 那条通道的渲染侧）。
 *
 * **抽出来是因为有两个入口**：`＋` 菜单，以及输入框行首那个 `@`。
 * 抄两遍的话，其中一份迟早会忘了处理「取消」。
 */
export async function 挑文件(kind: "any" | "image" | "data", workspace?: string): Promise<string[]> {
  const w = window as unknown as {
    dawn?: { pickFiles?: (k: string, d?: string) => Promise<string[]> }
  }
  return (await w.dawn?.pickFiles?.(kind, workspace)) ?? []
}

/**
 * 能缩成相对路径就缩，否则原样。
 *
 * **判据是「真的在里面」，不是「前缀对得上」**：`/w/paper2` 的前缀
 * 也匹配 `/w/paper`，缩出来会得到 `2` 这种指向不明的东西。
 * 所以要连分隔符一起比。
 */
function 相对于(路径: string, 根?: string): string {
  if (!根) return 路径
  const 前缀 = 根.endsWith("/") ? 根 : `${根}/`
  return 路径.startsWith(前缀) ? 路径.slice(前缀.length) : 路径
}

/* ── 侧栏 ─────────────────────────────────────────────────────────── */

/** 搬去了 `sash.tsx`（2026-08-21）；这里转发，调用点一个字不改 */
export { SideSash }

/**
 * 房客的名字。**菜单、标题、快捷键提示共用这一份**——
 * 抄成两份，改一个名字就会有一处忘了改，而那时它们指的是同一个东西。
 */
export function 房客名(who: 坞房客): string {
  if (who === 'code') return t("代码编辑")
  return who === "route" ? t("路线") : who === "bot" ? "Bot" : who === "review" ? t("审阅") : who === "artifacts" ? t("分析结果") : who === "notebook" ? t("笔记本") : who === "web" ? t("网页") : who === "overview" ? t("概览") : who === "subagent" ? t("子 agent") : who === "team" ? t("团队") : who === "chat" ? t("对话") : t("文件")
}

/** Mac 用 ⌘，其余用 Ctrl。**打包成三平台的软件，符号不能写死** */
const 是Mac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent)
export function 房客快捷键(who: 坞房客): string {
  if (who === 'code') return 是Mac ? '⌘⇧L' : 'Ctrl+Shift+L'
  if (who === "review") return 是Mac ? "⌃⇧G" : "Ctrl+Shift+G"
  // **网页、概览、产物、笔记本、对话暂时不给快捷键**：给一个记不住的组合键，等于多一条没人走的路
  if (who === "route" || who === "bot" || who === "web" || who === "overview" || who === "artifacts" || who === "notebook" || who === "chat" || who === "subagent") return ""
  return 是Mac ? "⌘P" : "Ctrl+P"
}

/**
 * 顶栏最右那颗切换按钮（`feat/远端文件` · 批 1，2026-08-17）。
 *
 * ## 为什么在顶栏，不在坞自己的头上
 *
 * 与旁边那颗「折叠侧栏」是**同一条理由**：坞关上之后，长在坞里的按钮
 * 自己也没了，于是这个能力只剩一条藏在别处的出路。
 * 而顶栏横跨整个窗口，**开着关着都在同一个位置**。
 *
 * 这是本项目报过两次的那个形状（*「看不见的能力等于不存在」*：
 * 没标签的 `＋`、`opacity: 0` 的删除键，两次作者的话都是「没有这个功能」）。
 */
export function DockSwitch({
  onIDE, editing, pinned, onPin,
  open,
  tenant,
  onToggle,
}: {
  open: boolean
  tenant: 坞房客
  onIDE?: (() => void) | undefined
  editing?: boolean
  pinned?: boolean
  onPin?: () => void
  /** 开 / 收。**它不再切换房客**——那件事归坞头部那条标签条 */
  onToggle: () => void
}) {
  /**
   * **它只管开合，不再是一个切换器**（2026-08-18，作者定的）。
   *
   * ## 为什么把菜单摘掉
   *
   * 坞里现在有三个房客，而**其中两个只能靠拉开一个下拉菜单才发现**。
   * 这个项目为「看不见的能力等于不存在」栽过两次（没有标签的 `＋`、
   * `opacity: 0` 的 `×`），**两次作者的反馈都是「没有这个功能」**。
   *
   * 身份交给坞头部那条标签条——**三个名字一直摆在那儿**。
   * 这颗按钮因此只剩一件事：开，或者收起。
   *
   * ## 文案恒定，开合由 `aria-expanded` 说
   *
   * 想过让它开着时改叫「收起面板」——**那个名字已经被底部终端那颗占着了**
   * （`dock.tsx`），两颗同名按钮会同时在屏幕上，而这个项目
   * 2026-08-12 一天被同名文案咬过三次。扫描当场拦下了它。
   *
   * ## 名字两态（2026-08-20 作者定的，替掉「一直是面板：<谁>」那一版）
   *
   * 作者：*「面板默认情况下就叫面板，我打开之后可以变为审阅、文件、概览、
   * 网页，关闭了以及初始化 App 的时候就叫做面板。」*
   *
   * - **关着 → 「面板」**：上一次开的是谁是实现的记忆，不该在关着时漏出来；
   * - **开着 → 「面板：<谁>」**：报的是此刻真开着的那一格，跟着标签条走。
   *
   * 与「取消⇄确认」那类两态按钮同一口径：名字说的是**此刻的事实**。
   * 开没开另有 `aria-expanded` 报给读屏。
   *
   * **可见文案 = 可及名字**（`dock.tsx` 那条纪律）：不写 `aria-label`，
   * 免得眼睛读到的与读屏念到的不是一句话。
   */
  return (
    <div className="dock-switch">
      {onIDE && <Button variant="ghost" size="icon" aria-label={t("切换 IDE")} aria-pressed={!!editing}
        aria-keyshortcuts="Meta+Shift+L Control+Shift+L" data-tooltip={t("切换 IDE") + "  " + 房客快捷键("code")} onClick={onIDE}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 7-5 5 5 5m12-10 5 5-5 5M15 4 9 20"/>
        </svg>
      </Button>}

      {editing && onPin && <Button variant="ghost" size="icon" aria-label={t("固定 IDE")} aria-pressed={!!pinned}
        data-tooltip={pinned ? t("取消固定 IDE") : t("固定 IDE")} onClick={onPin}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 3h10m-9 0v7l-4 5h16l-4-5V3m-4 12v7"/>
        </svg>
      </Button>}
      <Button
        variant="ghost"
        size="sm"
        className="dock-switch-trigger"
        data-tooltip={open && tenant !== 'code' ? t("收起右侧面板") : t("打开右侧面板")}
        aria-expanded={open && tenant !== 'code'}
        onClick={onToggle}
      >
        {open && tenant !== "code" ? tf("面板：{0}", 房客名(tenant)) : t("面板")}
      </Button>
    </div>
  )
}

/**
 * 右侧坞（`feat/远端文件` · 批 1）。
 *
 * **它不随左半的屏切换而收起**（作者定的）：切到「设置」或「项目概览」，
 * 右边这一栏还在。「一边看设置一边看图」是成立的动线。
 */
export function RightDock({
  floating = false,
  tenant,
  width,
  minWidth = RIGHT_DOCK_MIN,
  maxWidth = RIGHT_DOCK_MAX,
  onWidth,
  onResetWidth,
  onClose,
  onPick,
  children,
}: {
  floating?: boolean
  tenant: 坞房客
  width: number
  minWidth?: number
  maxWidth?: number
  onWidth: (px: number, 记住: boolean) => void
  onResetWidth?: () => void
  onClose: () => void
  /** 点标签条上的某一格。**只换房客，不开合**——那件事归顶右角那颗 */
  onPick: (who: 坞房客) => void
  children: React.ReactNode
}) {
  const 产物数 = artifactEntries(useStore($artifacts)).length
  const cell数 = useStore($cellCount)
  const [more, setMore] = useState(false)
  const moreBox = useRef<HTMLDivElement>(null)
  const moreTrigger = useRef<HTMLButtonElement>(null)
  const head = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (floating) head.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({preventScroll:true})
  }, [floating])
  const visible = useDockTabs(tenant, head)
  const overflow = dockTabOrder.filter(who => !visible.includes(who))
  const overflowKey = overflow.join(",")
  useLayoutEffect(() => {
    if (overflow.length || !more) return
    setMore(false)
    if (moreBox.current?.contains(document.activeElement) || document.activeElement === moreTrigger.current) {
      head.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
    }
  }, [overflow.length, more])
  useEffect(() => {
    if (!more) return
    // 调宽后聚焦项可能升入标签条；只有原焦点已离开菜单时才回收到剩余项。
    const menu = moreBox.current?.querySelector('[role="menu"]')
    const focused = document.activeElement
    if (focused === document.body || focused === moreTrigger.current) menu?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    const close = (e: PointerEvent) => { if (!moreBox.current?.contains(e.target as Node) && !moreTrigger.current?.contains(e.target as Node)) setMore(false) }
    document.addEventListener("pointerdown", close)
    return () => document.removeEventListener("pointerdown", close)
  }, [more, overflowKey])
  return (
    /**
      * **宽度是那一列给的，不在这儿写死**（2026-08-21 作者截图抓到的：窗口没最大化时
      * 网格那一列被压窄了，坞却仍是 `width: 720px`，内容从列里伸到窗口外面——
      * 「加宽 / 搜索 / 刷新」全在屏幕右边看不见的地方）。
      * 列宽由 `.body` 的 `--dawn-dock-w` 定，`minmax(0, …)` 让它宁可被压窄也不越界；
      * 坞占满那一列，窗口一变按钮跟着变。`width` 这个 prop 现在只喂给那条缝的 `aria-valuenow`。
      */
    <aside className={floating ? "right-dock ide-floating" : "right-dock"} aria-label={房客名(tenant)}
      onKeyDown={event => {
        if (floating && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing && !more &&
            !(event.target as Element).closest?.('[role="dialog"], [role="menu"], .term-host')) {
          event.stopPropagation()
          onClose()
        }
      }}>
      {!floating && <SideSash
        width={width}
        min={minWidth}
        max={maxWidth}
        onResize={(px, phase) => onWidth(px, phase === "commit")}
        side="right"
        /* 贴坞的真实左缘，不按 `width` 算偏移——坞被窗口压窄时两者不相等（2026-08-21） */
        attach="edge"
        label={t("调整面板宽度")}
        onReset={onResetWidth}
      />}
      {/* 只调整入口数量；所有标签保留真实尺寸用于测量，溢出项由更多菜单承接。 */}
      {tenant !== 'code' ? <header ref={head} className="dock-head">
        <div className="dock-tabs-row" role="tablist" aria-label={t("面板")}>
          {dockTabOrder.map((who) => (
            <Button
              key={who}
              variant="ghost"
              size="sm"
              role="tab"
              aria-selected={tenant === who}
              data-dock-tab={who}
              data-overflow={!visible.includes(who) || undefined}
              aria-hidden={!visible.includes(who) || undefined}
              tabIndex={visible.includes(who) ? 0 : -1}
              /* 可访问名固定为房客名：日后按钮里再塞计数徽章，`getByRole("tab", { name, exact })` 也不动 */
              aria-label={房客名(who)}
              className={`dock-tab-btn${tenant === who ? " current" : ""}`}
              onClick={() => onPick(who)}
            >
              {房客名(who)}
              {/* 产物格的角标 `产物 (N)`（spec §5）：可访问名钉在 aria-label 上，角标只是看得见的计数 */}
              {who === "artifacts" && 产物数 > 0 ? <span className="dock-tab-badge">{产物数}</span> : null}
              {/* 笔记本格的角标：本会话 cell 数，同一条路（App 灌 `$cellCount`） */}
              {who === "notebook" && cell数 > 0 ? <span className="dock-tab-badge">{cell数}</span> : null}
            </Button>
          ))}
        </div>
        <div className="dock-more" ref={moreBox} data-overflow={!overflow.length || undefined} aria-hidden={!overflow.length || undefined}>
          <Button ref={moreTrigger} tabIndex={overflow.length ? 0 : -1} variant="ghost" size="icon" aria-label={t("更多面板")} aria-haspopup="menu" aria-expanded={more} onClick={() => setMore(!more)}>⋯</Button>
          {more ? <div className="dock-more-menu" role="menu" aria-label={t("更多面板")} onKeyDown={e => {
            if (e.key === "Escape") { setMore(false); moreTrigger.current?.focus() }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault()
              const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
              const index = items.indexOf(document.activeElement as HTMLButtonElement)
              items[(index + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus()
            }
          }}>
            {overflow.map(who => <Button key={who} variant="ghost" size="sm" role="menuitem" onClick={() => { setMore(false); onPick(who); moreTrigger.current?.focus() }}>{房客名(who)}</Button>)}
          </div> : null}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="dock-close"
          aria-label={t("关闭面板")}
          onClick={onClose}
        >
          <关闭图标 />
        </Button>
      </header> : null}
      {/* 一格一个的边界，按房客给 key：切走再切回来就是一次重试（dock-polish ⑥） */}
      <div className="dock-body">
        <PaneBoundary key={tenant} 名={房客名(tenant)}>
          {children}
        </PaneBoundary>
      </div>
    </aside>
  )
}

/**
 * 状态**真的变了**才落盘（2026-09-28，侧栏收起 / 展开跨重启记着）。挂上那一刻读回来的值不再写一遍：
 * 什么都没变就不碰存储（jsdom 里每次写存储还会挂一个定时器——「卸载之后心跳要停」那条就是这么抓到它的）。
 * 判据是引用：这两份状态每次改都是新对象，读回来的那一份在它第一次被换掉之前一直是同一个。
 */
function 变了才记<T>(值: T, 记: (v: T) => void): void {
  const 初 = useRef(值)
  useEffect(() => {
    if (值 !== 初.current) 记(值)
  }, [值])
}

export function SessionSidebar({
  服务器名,
  刚选的工作区,
  workspaceActions,
  workspaceFolders = [],
  showAllProjects = false,
  projects,
  排序全集,
  agents,
  agentLabel,
  projectSessions = [],
  activeProjectId,
  activeSessionId,
  view,
  onPickProject,
  onPickSession,
  onDeleteSession,
  onRenameSession,
  onPinSession,
  onArchiveSession,
  onPutSessionInDock,
  onSessionExtra,
  onFileRemoteSession,
  onMarkUnread,
  onArchiveMany,
  archivedCount,
  onShowArchived,
  onShowSchedule,
  onMoveSession,
  onReorderSessions,
  onOpenSettings,
  onDeleteProject,
  onEditProject,
  onProjectLayout,
  settingsActive,
  connections = [],
  serverActions,
  tasks,
  onNewTask,
  onPickTask,
  activeTaskId,
  sessionOf,
  sessionRank,
  onDeleteMany,
  onDeleteProjects,
  search,
  onDeleteTask,
  onNewTaskIn,
  更新入口,
}: {
  /**
   * 「有新版本」那一行（2026-09-06）。**侧栏只负责给它一个位置**——
   * 更新那件事的判断一点都不在这里，传进来的是一个已经算好的节点。
   * 没有新版时它自己渲染成 `null`，这一行就不占地方。
   */
  更新入口?: React.ReactNode
  workspaceActions?: React.ReactNode
  workspaceFolders?: readonly string[]
  /** Homepage workspace entries allow browsing registered projects before their first conversation. */
  showAllProjects?: boolean
  projects: readonly ProjectSummary[]
  /**
   * **拖拽排序算新次序时的那个全集**（2026-08-19 从 `sessions` 改名）。
   *
   * ## 为什么值得改一个名字
   *
   * 它从前叫 `sessions`，因为它**曾经**是「会话」那一列要渲染的东西。
   * 2026-08-14 之后侧栏三列全部由 `tasks` 驱动，它就只剩 `drop()` 一个消费者了——
   * 而名字没跟着变。于是调用方还照着旧名字的意思去理解它，
   * 顺手滤掉了远端那些（「远端会话不在这一列」——对渲染成立，对排序是错的），
   * 结果是**服务器收纳里的行看起来能拖、松手什么都不发生**（作者 2026-08-19 报的）。
   *
   * **所以这里要的是「所有能参与排序的会话」，不是「某一列里显示的会话」。**
   * 少给一个，那一个就静静地拖不动。
   */
  排序全集: readonly SessionSummary[]
  /** 可选的 agent（来自 providers.yaml）。空数组时新建按钮禁用并说明原因 */
  agents: string[]
  /**
   * **当前展开那个项目里的会话**（2026-08-11）。
   *
   * 这一拨也包含在上面的 `排序全集` 中；排序集合另外包含临时会话。
   */
  projectSessions?: readonly SessionSummary[] | undefined
  /** 在某个项目里开一段新会话 */
  /** agent id → 该怎么称呼（`ds-chat` → `DeepSeek`）。缺省时用 id */
  agentLabel?: ((agentId: string) => string) | undefined
  activeProjectId: string | undefined
  activeSessionId: string | undefined
  /**
   * 当前在哪个屏。**一个枚举，不是几个布尔**——
   * 布尔各自为政的话，加第三个屏时总有一处忘了改，
   * 而那一处的症状是「会话行仍然高亮着，人却已经不在会话里了」。
   */
  view: View
  onPickProject: (id: string) => void
  onPickSession: (id: string) => void
  filesActive?: boolean
  onEditProject?: ((project: ProjectSummary) => void) | undefined
  onProjectLayout?: ((projectId: string) => void) | undefined
  /** 删掉某个项目。**与项目概览里那个是同一个动作**，不是第二份实现 */
  onDeleteProject?: ((projectId: string) => void) | undefined
  /** 正开着设置屏。左下角那一行据此高亮 */
  settingsActive?: boolean | undefined
  /**
   * **终端不在侧栏**（2026-08-11 挪走）。
   *
   * 作者：*「这个终端的感觉差点意思，应该在对话框的这边，
   * 侧边栏这边不能有终端。」* 侧栏是**导航**——它回答「我在哪、有什么」；
   * 终端是**在这段对话里干活**，所以它的入口跟着对话走
   * （composer 上那颗，以及命令面板）。
   */
  /** 删除一个会话。**不给就不显示那个按钮**——不是显示一个点了没反应的 */
  onDeleteSession?: ((session: SessionSummary) => void) | undefined
  onRenameSession?: ((session: SessionSummary, title: string) => void) | undefined
  onPinSession?: ((session: SessionSummary, pinned: boolean) => void) | undefined
  /** 归档一段（2026-08-22，学自 dsh-archive-manager）：藏，不删 */
  onArchiveSession?: ((session: SessionSummary) => void) | undefined
  onPutSessionInDock?: ((session: SessionSummary) => void) | undefined
  onFileRemoteSession?: ((session: SessionSummary) => void) | undefined
  onSessionExtra?: ((session: SessionSummary, task: TaskSummary, action: 会话额外动作) => void) | undefined
  onMarkUnread?: ((session: SessionSummary) => void) | undefined
  /** 批量归档。与 `onDeleteMany` 同一套「做完再收摊」 */
  onArchiveMany?: ((tasks: readonly TaskSummary[], done: () => void) => void) | undefined
  /** 归档了几段、以及点开「已归档」那一屏。**N = 0 时那一行不画**——空的入口是噪音 */
  archivedCount?: number | undefined
  onShowArchived?: (() => void) | undefined
  /** 「定时」那一屏（2026-08-22，学自 dsh-automation）。常驻：它是建东西的入口，不像「已归档」 */
  onShowSchedule?: (() => void) | undefined
  onMoveSession?: ((session: SessionSummary, direction: "up" | "down") => void) | undefined
  /** 拖拽排序。**菜单里的上移／下移仍然留着**——那是键盘可达的那条路 */
  onReorderSessions?: ((orderedIds: string[]) => void) | undefined
  /** 没有可用 agent 时的去处。**说清为什么还不够，要能点到能解决它的地方** */
  onOpenSettings?: (() => void) | undefined
  /**
   * 单一服务器目录：连接与任务在这里归组，请求由 App 回调持有。
   *
   * **不给就整区不出现**：一个点了没反应的区比没有更坏。
   */
  connections?: readonly RemoteConnection[] | undefined
  serverActions?: Pick<ServerSidebarProps, "onTerminal" | "onAdd" | "onEdit" | "onConnect" | "onDisconnect" | "onNewTask" | "onNewProject" | "onProjectAction" | "busyId" | "problem" | "problemId"> | undefined
  /**
   * 任务（T2）。**它将取代上面那两列**（会话 / 项目）——
   * 但这一批先并排放着：那两个名字被几十条 e2e 当作选择器用，
   * **一次换掉会红一大片，而红成一片就没人看得出哪条是真问题**。
   * 删旧列连同测试一起改，放在下一批。
   */
  tasks?: readonly TaskSummary[] | undefined
  onNewTask?: (() => void) | undefined
  onPickTask?: ((t: TaskSummary) => void) | undefined
  activeTaskId?: string | undefined
  /**
   * 任务的会话摘要从哪来（T3-a）。
   *
   * **侧栏不自己取数**：它只知道「这个 sessionId 对应哪一条摘要」。
   * 查不到就退回一行纯文字——**不假装那一行有删除和改名**。
   */
  sessionOf?: ((sessionId: string) => SessionSummary | undefined) | undefined
  /**
   * 这段会话在会话列表里排第几（T3-a）。**列表的顺序由它决定**，
   * 因为置顶／上下挪／拖拽改的都是会话那一套次序。
   * 排不上号返回 `-1` 或 `undefined`。
   */
  sessionRank?: ((sessionId: string) => number) | undefined
  /**
   * 批量删除（2026-08-12，作者要的）。**不给就不出现「选择」入口**——
   * 一个进得去、却删不掉的选择模式比没有更坏。
   *
   * 第二个参数是「删完之后收摊」：**由外面在真的删完之后调**，
   * 而不是按下就退出选择模式——那样人会以为删完了，而确认框还开着。
   */
  onDeleteMany?: ((tasks: readonly TaskSummary[], done: () => void) => void) | undefined
  /**
   * **批量删项目**（2026-08-13，作者：*「项目里面没有批量删除项目的选项，
   * 可以模仿一下会话的批量管理」*）。**不给就不出现「批量」入口**——
   * 与会话那颗同一条：一个进得去、却删不掉的选择模式比没有更坏。
   *
   * 每一项都带着 `tasks`，**因为 `projectId` 可能没有**：
   * 项目在新模型里是从**路径**长出来的，而 projectId 要从它底下某段会话的
   * 摘要里取——迁移过来、界面还没认识的那些取不到。
   * 取不到时删的就是它底下那些任务（`deleteTask` 只要 taskId）。
   * **「拿不到 id 所以这一条删不掉」正是作者报过的那个 bug 的形状。**
   */
  /**
   * 搜索（2026-08-13，作者要的）。**不给就不画那个框**——
   * 与别处同一条：一个进得去、却什么都过滤不了的框比没有更坏。
   *
   * **两种搜法**（2026-09-27，会话全文搜索）：`名字` 照旧搜名字与路径；`内容` 时项目 / 会话 / 服务器三列让位，
   * 这一片换成 `内容结果`（App 给的 `ContentSearchResults`）。两颗切换常驻带字——占位符也跟着说清搜的是什么
   * （一个看起来什么都能搜、其实只搜标题的框，比一个说清楚自己搜什么的更坏，不变式 5）。
   */
  search?:
    | {
        value: string
        onChange: (v: string) => void
        onClose: () => void
        mode: "名字" | "内容"
        onMode: (m: "名字" | "内容") => void
        内容结果?: React.ReactNode
        /**
         * 要一次焦点（2026-09-28 评审）：每变一次就把焦点放进框里。`autoFocus` 只管「框刚出现」那一下——
         * 框已经开着时从命令面板再叫「搜索对话内容」，面板一关焦点落在 body 上，人还得再点一下框
         */
        聚焦?: number | undefined
      }
    | undefined
  /**
   * 项目那一列多选之后按「删除」。**`整个` 为真 = 这个项目名下的会话全选了**，
   * 连项目记录一起移除；否则只删 `tasks` 里那几段、项目留着（2026-08-21 起
   * 项目里的会话能逐段勾，作者报的：*「项目里面的会话，没有办法多选」*）。
   */
  onDeleteProjects?:
    | ((
        groups: readonly {
          workspace: string
          projectId?: string
          tasks: readonly TaskSummary[]
          整个: boolean
        }[],
        done: () => void,
      ) => void)
    | undefined
  /**
   * 删掉一个任务。**给了它，拿不到会话摘要的那些行也删得掉**——
   * 而那正是「历史遗留的对话删不掉」的形状。
   */
  onDeleteTask?: ((task: TaskSummary) => void) | undefined
  /** 在某个已有的工作路径下再开一段任务。**不给就不画那颗 `＋`** */
  onNewTaskIn?: ((workspace: string) => void) | undefined
  /**
   * 连接 id → 这台服务器叫什么（2026-08-14）。
   *
   * **取不到就显示 id**：编一个「未命名服务器」出来，与「这台就叫这个名字」
   * 在屏幕上分不开。**可选**——不给的话服务器那一列显示的是 id，
   * 仍然分得开是哪台，只是不好看；而这比让整列消失诚实。
   */
  服务器名?: ((connectionId: string) => string | undefined) | undefined
  /**
   * **人刚刚亲手选的那个工作目录**（2026-08-19）。给了就让它出现在「项目」那一列，
   * 哪怕它还一个任务都没有。
   *
   * **不是「当前活跃项目」**：应用一启动就有一个活跃项目，
   * 拿它当判据会让这一列永远存在（第一版就是这样，十七条 e2e 当场红）。
   */
  刚选的工作区?: string | undefined
}) {
  const active = projects.find((p) => p.projectId === activeProjectId)
  /**
   * **选 agent 这件事已经搬到 composer 的 pill 里了**（作者 2026-08-09 的要求，
   * 对标 Hermes 的 model pill）。这里不再多一层选择——按下就用默认 agent 建。
   *
   * Hermes 的说法是「一个动作只有一个家」：同一个动作有两个入口，
   * 迟早会有一个悄悄落后于另一个。
   */
  const fallbackAgent = agents[0]

  /**
   * 拖拽排序的状态住在这里，不在行里——**它是「两行之间的关系」**，
   * 单独一行不知道自己该排到谁前面。
   */
  const [dragging, setDragging] = useState<string | undefined>(undefined)
  const [over, setOver] = useState<string | undefined>(undefined)

  /**
   * **哪个项目展开着**（T3-a）。默认收起，但**当前那段对话所在的项目自动展开**——
   * 否则点进一段对话之后，侧栏上找不到它在哪，人会以为它没了。
   */
  /**
   * 哪个项目是展开的。**三态**（2026-08-15 修作者报的「折叠不进去」）：
   *
   * - `undefined`：人还没选过 → 自动展开**当前那段会话所在的**那个
   * - `null`：人明确把它收起来了 → 谁都不自动展开
   * - 路径：人明确展开了这一个
   *
   * 上一版只有两态，判据是
   * `展开的项目 === 路径 || 里面的.some(是当前会话)`——
   * **第二个条件让点击失效了**：你正在用的那段会话所在的项目永远展开，
   * 点了也收不起来（作者：*「`未命名文件夹` 折叠不进去，但 `tmp_dir` 可以」*，
   * 差别正是前者装着当前会话）。**自动展开是个默认值，不该压过人的选择。**
   */
  /**
   * **每个文件夹各自记**（2026-08-23 作者：「只能打开一个，关闭一个？这里有点儿 bug」）——此前是一个字符串，
   * 开第二个就把第一个顶掉了。`手动` 里没记的那些走默认：装着当前会话的自动展开。
   */
  // 跨重启记着（2026-09-28 作者要的，见 `state/sidebar.ts` 的 `读项目展开`）
  const [手动展开, 设手动展开] = useState<ReadonlyMap<string, boolean>>(读项目展开)
  变了才记(手动展开, 记项目展开)
  const 设展开 = (路径: string, 开: boolean) => 设手动展开((前) => new Map(前).set(路径, 开))

  /**
   * **批量选择**（2026-08-12，作者：*「会话越来越多了，能否给我来一个
   * 批量处理的选项，我可以批量删除」*）。
   *
   * `undefined` = 不在选择模式。**用「有没有这个集合」表示模式**，
   * 而不是再加一个布尔——两个状态可以互相矛盾（模式开着但集合没清），
   * 一个不会。
   */
  /**
   * **两列共用一个选择模式**（2026-08-13 扩到项目，作者：*「项目里面没有
   * 批量删除项目的选项，可以模仿一下会话的批量管理」*）。
   *
   * 用「哪一列 + 一个集合」表示，而不是两个各自的集合：
   * 两个集合可以**同时非空**，那时屏幕上会有两条批量条、两颗「全选」、
   * 两颗「删除」——而按名字找东西是子串匹配，读屏、Playwright、人脑都一样
   * （CLAUDE.md：*「两处长得一样的东西，等于没有判据」*）。
   * 一个状态表达不出那种情形。
   */
  const [多选中, 设多选] = useState<{ 列: "会话" | "项目" | "服务器"; 集合: ReadonlySet<string> } | undefined>(
    undefined,
  )
  const 选会话中 = 多选中?.列 === "会话"
  /** 正在多选服务器那一列（2026-08-14 作者要的，与另两列同一套状态） */
  const 选服务器中 = 多选中?.列 === "服务器"
  /**
   * 收起来的那些（2026-08-15 作者要的）：机器按 `connectionId`，会话那一列用 `"会话"`。
   * **默认全展开**——收起是人的动作，不是我们替他做的决定。
   */
  /**
   * **跨重启记着**（2026-09-28 作者：每次打开「服务器」都摊开，收了重开又弹开）。
   * 没存过时的默认值没改：「最近」收着——它的行是下面各列的抄写，两份同时摊开就是两处长得一样（本文件 2026-08-12 的教训）。
   */
  const [收起的, 设收起] = useState<ReadonlySet<string>>(读收起的组)
  变了才记(收起的, 记收起的组)
  const 收起了 = (k: string) => 收起的.has(k)
  const 切收起 = (k: string) =>
    设收起((前) => {
      const 新 = new Set(前)
      if (新.has(k)) 新.delete(k)
      else 新.add(k)
      return 新
    })
  const 选项目中 = 多选中?.列 === "项目"
  const 已选 = 多选中?.集合
  const 切一个 = (id: string) =>
    设多选((前) => {
      if (!前) return 前
      const n = new Set(前.集合)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return { ...前, 集合: n }
    })
  /** 一组一起切：全在就全摘，否则全加（项目头那颗勾选框用，2026-08-21） */
  const 切一组 = (ids: readonly string[]) =>
    设多选((前) => {
      if (!前 || ids.length === 0) return 前
      const n = new Set(前.集合)
      if (ids.every((id) => n.has(id))) ids.forEach((id) => n.delete(id))
      else ids.forEach((id) => n.add(id))
      return { ...前, 集合: n }
    })
  const 进选择 = (列: "会话" | "项目" | "服务器") =>
    设多选((前) => (前?.列 === 列 ? undefined : { 列, 集合: new Set<string>() }))

  /**
   * 归类：**有路径 → 项目，没路径 → 会话**（作者 2026-08-12 定案）。
   *
   * 分组在这里算，不在后端算——**它是一个显示上的归类，不是一张新表**。
   * 后端只记「这个任务的路径是什么」，多了一张表就多了一处会与事实脱节的地方。
   */
  /**
   * **按会话的顺序排，不按任务的**（T3-a，2026-08-12）。
   *
   * 两张表各有一套 `pinned` / `sortOrder`，而**置顶、上下挪、拖拽改的是会话那一套**。
   * 照任务那一套排的话，症状是**点了置顶什么都不动**——
   * 又一次「能点、没报错、然后什么都没发生」，本项目已经吃过三回。
   *
   * 排不上号的（拿不到会话摘要）沉到最后，且彼此保持原有次序。
   */
  const 名次 = (t: TaskSummary) => {
    const r = t.sessionId ? sessionRank?.(t.sessionId) : undefined
    return r === undefined || r < 0 ? Number.MAX_SAFE_INTEGER : r
  }
  /**
   * 搜索过滤（2026-08-13）。**在分组之前筛**——分完再筛的话，
   * 一个项目底下的对话全被筛掉之后那个项目还挂在那儿，点开是空的。
   *
   * 匹配的是**标题与路径**，大小写不敏感。**空词等于不筛**，
   * 而不是「什么都不匹配」——缺失不等于某个具体值。
   */
  /** 按内容时名字那套筛法不参与：三列整个让位（下面 `全部任务` 为空），「没有匹配」那句也不该出 */
  const 按内容 = search?.mode === "内容"
  const 搜索框 = useRef<HTMLInputElement>(null)
  const 要聚焦 = search?.聚焦
  useEffect(() => {
    if (要聚焦 !== undefined) 搜索框.current?.focus()
  }, [要聚焦])
  const 词 = 按内容 ? "" : (search?.value ?? "").trim().toLowerCase()
  /**
   * **拿屏幕上显示的那个名字去比，不是任务表上那个**（2026-08-13 修）。
   *
   * 行上写的标题来自**会话摘要**（`sessionOf(...)`），任务表上那一份可能
   * 还是空的——标题是第一句话定的，落在会话那一侧。
   * 拿任务表那份去筛，症状是**打上正确的词却一条都搜不出来**：
   * 人看得见「甲测试会话」，搜「甲测试」却是空的。
   *
   * 同一件事有两个来源，就一定要挑**人看见的那一个**去比。
   */
  const 名字of = (t: TaskSummary) =>
    (t.sessionId ? sessionOf?.(t.sessionId)?.title : undefined) ?? t.title ?? ""
  const remotePathOf = (task: TaskSummary) => {
    if (!task.connectionId || !task.sessionId) return
    const remote = sessionOf?.(task.sessionId)?.remote
    return remote?.connectionId === task.connectionId ? remote.projectPath : undefined
  }
  // Unmanaged workspace folders keep their directory labels. For editable
  // projects use the same name in the sidebar, the settings form and search.
  const localNames = new Map(onEditProject ? projects.filter(p => !p.temporary).map(p => [p.workspace, p.name]) : [])
  const matchesLocal = (path: string) =>
    path.toLowerCase().includes(词) || localNames.get(path)?.toLowerCase().includes(词)
  const matchesProject = (id: string, path: string) =>
    path.toLowerCase().includes(词) || connections.find(c => c.id === id)?.projects?.some(p =>
      p.path === path && p.name?.toLowerCase().includes(词))
  const 命中 = (t: TaskSummary) => {
    if (!词 || 名字of(t).toLowerCase().includes(词)) return true
    if (!t.connectionId) return !!t.workspace && matchesLocal(t.workspace)
    const path = remotePathOf(t)
    return !!path && matchesProject(t.connectionId, path)
  }

  // Keep search-time disclosure local to this query and preserve the
  // user's saved expansion state after clearing the search.
  const [searchFolds, setSearchFolds] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => setSearchFolds(previous => previous.size ? new Set() : previous), [词])
  const isOpen = (key: string, rows: TaskSummary[]) =>
    词 ? !searchFolds.has(key) : 手动展开.get(key) ?? rows.some(t => t.taskId === activeTaskId)
  const toggleFolder = (key: string, expanded: boolean) => {
    if (!词) return 设展开(key, !expanded)
    setSearchFolds(before => {
      const after = new Set(before)
      if (expanded) after.add(key)
      else after.delete(key)
      return after
    })
  }

  const 全部任务 = 按内容 ? [] : [...(tasks ?? [])].filter(命中).sort((a, b) => 名次(a) - 名次(b))

  /**
   * **服务器自成一列**（2026-08-14，作者要的）。
   *
   * 作者：*「我们不是有会话和项目吗？我们可以再增加一个服务器的会话，
   * 这样服务器的会话就可以进行归类了。」*
   *
   * 判据是任务身上的 `connectionId`——**不是「有没有工作目录」**：
   * 一段远端任务同样可以设了远端路径，此前它会掉进「项目」那一列，
   * 与本地项目混在一起，而**那两者根本不是同一台机器上的东西**。
   *
   * 顺序：服务器优先于工作目录。远端任务即使设了路径也归服务器这一列，
   * 否则同一段会话会同时满足两边，而**一段会话只该有一个家**。
   */
  const 服务器目录 = buildServerGroups(connections, 全部任务)
  const 服务器组: [string, TaskSummary[]][] = 服务器目录.filter(g => g.tasks.length > 0).map(g => [g.id, g.tasks])

  /** 服务器那一列能批量删的。**就是这一列里的全部**——它们都是任务 */
  const 服务器可批量的 = 服务器组.flatMap(([, 些]) => 些)

  // **远端的不再落进这两列**：它们有自己的家了
  // 判据只有一处（`是散的任务`）：坞的 `t:` 地方也问它，两边才说同一组会话
  const 散的 = 全部任务.filter(是散的任务)
  const 项目组: [string, TaskSummary[]][] = []
  for (const t of 全部任务) {
    if (!t.workspace || t.connectionId) continue
    // **同一路径合并成一条**：作者选的是「一个项目底下挂两段」，不是两条同名并列
    const 已有 = 项目组.find(([p]) => p === t.workspace)
    if (已有) 已有[1].push(t)
    else 项目组.push([t.workspace, [t]])
  }

  /**
   * **「最近」段**（codex-polish 第二档，2026-08-22，学自 dsh-codex-ui）：跨项目、跨服务器按上次活动取前 5 条。
   * **只有会话分散在两个以上收纳里时才出现**——只有一个收纳时它就是下面那列的抄写，两处一样等于没有判据。
   */
  const 收纳数 = (服务器组.length > 0 ? 1 : 0) + (项目组.length > 0 ? 1 : 0) + (散的.length > 0 ? 1 : 0)
  const 最近的 =
    收纳数 >= 2 && sessionOf
      ? 全部任务
          .map((t) => ({ t, s: t.sessionId ? sessionOf(t.sessionId) : undefined }))
          .filter((x): x is { t: TaskSummary; s: SessionSummary } => x.s !== undefined)
          .sort((a, b) => (b.s.lastActiveAt ?? b.s.createdAt).localeCompare(a.s.lastActiveAt ?? a.s.createdAt))
          .slice(0, 5)
          .map((x) => x.t)
      : []

  /**
   * **人刚刚亲手选的那个文件夹，一句话都还没说也要在这一列里**
   * （2026-08-19 作者报的）。
   *
   * 作者：*「我选择完文件夹之后……应该立刻收纳入项目里面，现在也没有。」*
   *
   * ## 判据是「他刚选了它」，不是「有一个活跃项目」
   *
   * 我第一版写的是后者——**十七条 e2e 当场红，含全部十张视觉基线**。
   * 原因很简单：应用一启动就有一个活跃项目（默认工作区），
   * 于是那一列**变成了永远存在**，连一个会话都没有的新窗口上也挂着它。
   *
   * 那不是他要的。他要的是**「我刚选的这个」看得见**，
   * 而「刚选」这件事只有 `App` 知道（那颗按钮按下去的那一刻）。
   *
   * ## 为什么不干脆把所有项目都列出来
   *
   * 列全部的话，**每一个曾经点开过又没用的文件夹都会永远留在那儿**，
   * 而这一列是「我在哪几摊活儿之间来回」，不是「这台机器上有哪些文件夹」。
   * 只补刚选的那个：再选一个，上一个自己就退场（它本来也没有任何东西）。
   *
   * **它排在最前**：刚选的那个正是此刻要看的。
   */
  if (刚选的工作区 && !项目组.some(([p]) => p === 刚选的工作区)) {
    项目组.unshift([刚选的工作区, []])
  }
  // Explicit workspace entry also exposes registered projects with no conversation yet.
  const browsableFolders = showAllProjects ? [...workspaceFolders, ...projects.map(project => project.workspace)] : workspaceFolders
  for (const path of browsableFolders) {
    if (按内容 || !matchesLocal(path)) continue
    if (!项目组.some(([p]) => p === path)) 项目组.push([path, []])
  }
  /** 项目那一列多选的全集：**是会话，不是项目**（2026-08-21 起能逐段勾） */
  const 项目里全部 = 项目组.flatMap(([, 里面的]) => 里面的)

  /**
   * **任务行就是会话行**（T3-a）。
   *
   * 不另写一种行：删除、改名、置顶、上下挪都长在 `SessionRow` 上，
   * 自绘一行就会把它们**一次性全丢掉**——而作者已经为这件事报过一次错
   * （*「我们现在在服务器的对话，我发现不能删除，也不能挪动顺序」*，
   * 那时远端那一列正是自绘的）。
   *
   * 拿不到摘要时也保留 `⋯` 菜单，按已知taskId提供删除；不伪造缺少摘要的其他操作。
   */
  /**
   * **它是一个函数，不是一个组件——这一点是必须的。**
   *
   * 写成 `const 任务行 = (...) => <li>…` 再当 `<任务行 />` 用的话，
   * 它在**每次渲染都是一个新的组件类型**，React 于是把整列行卸载重挂。
   * 症状不是「慢」，是**拖拽永远落不下去**：`dragstart` 之后第一次重渲染
   * 就把那个元素换掉了。e2e 的两条拖拽用例当场超时，
   * 而单元测试全绿——它们不拖。
   *
   * 直接调用（`任务行(t)`）返回的是元素，参与的是父组件自己的那次渲染，
   * 不产生新类型，也就不重挂。
   */
  /**
   * 这一组任务落在哪个项目上。**从会话摘要取，不在任务上再记一份**——
   * 同一件事记两处，迟早有一处是旧的。
   */
  const 项目id = (组: TaskSummary[]): string | undefined => {
    for (const t of 组) {
      const s = t.sessionId ? sessionOf?.(t.sessionId) : undefined
      if (s?.projectId) return s.projectId
    }
    return undefined
  }

  /**
   * 能批量删的那些：**「会话」栏里、且拿得到会话摘要的**。
   *
   * 拿不到摘要的（刚迁过来、还没拉起来）不进这个集合——
   * 删一个我们手上没有的东西，报错会出现在一个人看不懂的地方。
   */
  /**
   * 能批量删的：**「会话」栏里的全部**。
   *
   * 上一版这里先把任务换成会话摘要，拿不到的就丢掉——于是
   * **迁移过来的那些一条都进不来**（它们的会话在别的项目里，界面手上没有）。
   * 作者报的正是这个：*「历史遗留的对话……我现在无法删除。」*
   *
   * 现在按 `taskId` 删（协议 4.9 的 `deleteTask`），**界面不必先认识那段会话**。
   */
  const 可批量的 = 散的

  /**
   * 悬停时那张全文卡（2026-08-15 作者要的，形态取自 Codex）。
   *
   * **由侧栏统一画一张**，不是每行各藏一张：它要 `position: fixed`
   * 才不会被侧栏的 `overflow: auto` 裁掉，而每行一张的话，
   * 同时存在几十个隐藏节点。
   */
  const [浮着的, 设浮着的] = useState<悬停浮层 | undefined>(undefined)

  /**
   * 侧栏那一列相对时间的两个来源（2026-08-19）。
   *
   * `现在` 一分钟走一格；`跑着的` 由推送流维护（见 `App.tsx` 那个订阅）。
   * **两样都在这一处取，逐行传下去**——每行各订阅一次的话，
   * 几十行就是几十个订阅，而它们要的是同一个值。
   */
  const 现在 = use现在()
  const 跑着的 = useStore($跑着的会话)
  const 未读的 = useStore($未读)
  const 待批准的 = useStore($待批准的会话)
  const 待回答的 = useStore($待回答的会话)

  /**
   * 这一行属于哪儿——卡上的第二行。
   *
   * **光有标题有时答不了「哪一段对话」**：两个课题下都可能有
   * 「梳理数据中心介绍思路」。
   *
   * 三个收纳给的东西不一样，这是作者逐条定的（2026-08-15）：
   *
   * | 收纳 | 给什么 | 为什么 |
   * |---|---|---|
   * | 项目 | **完整路径** | *「不能仅仅带有文件夹的名字，还要有路径」*——
   * |      |            | 同名文件夹在不同盘符下是常事，光有名字答不了「哪一个」 |
   * | 服务器 | 机器名 / IP | 作者：*「直接显示 IP 地址很好」* |
   * | 会话（临时）| **不给** | 作者：*「不用文件夹位置了，因为没必要」*——
   * |          |          | 那个目录是服务端给的，人从没选过它 |
   *
   * 最后一条印证了 `createTask` 里早就写下的那句：*「它不进 `TaskSummary`：
   * 摆出来只会让人看见一个自己从没选过的路径」*。**那条判断一直是对的。**
   */
  const 属于哪儿 = (task: TaskSummary): string | undefined =>
    task.connectionId
      ? (服务器名?.(task.connectionId) ?? task.connectionId)
      : // **完整路径，不是基名**：同名文件夹在不同位置是常事
        task.workspace

  /**
   * @param 可勾 这一行**这一轮选择模式管不管得着它**（2026-08-13 加）。
   *
   * 项目底下那些会话行也走这个函数。此前它们在「会话多选」时
   * **照样长出勾选框**，勾上了却删不掉——`可批量的` 只有 `散的`，
   * 删除那一步 `filter` 一过就把它们悄悄丢了。
   * 能勾、勾得上、按下删除、然后它还在：**这就是静默截断**（规格 7.5）。
   */
  /**
   * 悬停卡上的细节行（行上不再写）：**图标说类别、字说内容**（2026-08-21 作者要的：
   * 目录用文件夹图标、上次活动用时钟图标）。属于哪个项目 / 哪台机器也进这里。
   */
  const 会话详情 = (task: TaskSummary, s: SessionSummary): 详情行[] => [
    ...(task.workspace && !task.connectionId ? [{ 图: "文件夹" as const, 文: task.workspace }] : []),
    ...(s.remote ? [{ 图: "服务器" as const, 文: s.remote.label }, { 图: "文件夹" as const, 文: s.remote.cwd }] : []),
    { 图: "时钟" as const, 文: 年月日时分(s.lastActiveAt ?? s.createdAt) },
  ]

  // Both local and server folders expose the same controls. Filtering affects bulk
  // selection only. The information card always describes the entire project.
  const projectHeader = ({ name, path, description, connectionId, tasks: rows, selecting, expanded, onToggle, actions }: {
    name: string
    path: string
    description?: string | undefined
    connectionId?: string
    tasks: TaskSummary[]
    selecting: boolean
    expanded: boolean
    onToggle: () => void
    actions: Omit<React.ComponentProps<typeof ProjectActions>, "name" | "onInfo">
  }) => {
    const all = !词 ? rows : (tasks ?? []).filter(task => connectionId
      ? task.connectionId === connectionId && remotePathOf(task) === path
      : !task.connectionId && task.workspace === path)
    const checked = selecting && rows.length > 0 && rows.every(row => 已选!.has(row.taskId))
    return <ProjectInfo name={name} workspace={path} description={description} tasks={all} sessionOf={sessionOf} onPick={onPickTask}>
      {showInfo => <>
        {selecting && <input type="checkbox" className="sess-check" disabled={!rows.length}
          aria-label={tf("选择项目：{0}", name)} checked={checked}
          ref={el => { if (el) el.indeterminate = !checked && rows.some(row => 已选!.has(row.taskId)) }}
          onChange={() => 切一组(rows.map(row => row.taskId))} />}
        <Row active={expanded} aria-expanded={expanded} onClick={onToggle}>
          <span className="sess"><span className="name">
            <三角图标 className={`twisty${expanded ? " open" : ""}`} />
            <项目图标 />
            <span className="sess-title" data-full={name}><span className="sess-title-run">{name}</span></span>
            <FolderBadge path={path} connectionId={connectionId}/>
          </span></span>
        </Row>
        <ProjectActions name={name} path={path} connectionId={connectionId} onInfo={() => { 设浮着的(undefined); showInfo() }} {...actions} />
      </>}
    </ProjectInfo>
  }

  const 任务行 = (task: TaskSummary, 可勾: boolean) => {
    /**
     * **哪一列在多选，就只有那一列长勾选框**（2026-08-14 扩到三列）。
     *
     * 上一版写死 `选会话中`，于是服务器那一列的行**永远长不出勾选框**——
     * 而按钮却在，点了像什么都没发生。这类「入口在、底下没接」
     * 本项目栽过好几次，所以判据要按**这一行属于哪一列**来算。
     */
    const 属于服务器列 = task.connectionId !== undefined
    // 项目底下的行归「项目」那一轮管（2026-08-21 起能逐段勾）；散的归「会话」
    const 属于项目列 = !属于服务器列 && task.workspace !== undefined
    const 选中它 = 可勾 && (属于服务器列 ? 选服务器中 : 属于项目列 ? 选项目中 : 选会话中)
    const s = task.sessionId ? sessionOf?.(task.sessionId) : undefined
    if (!s) {
      /**
       * **摘要尚未加载时仍保留统一的会话菜单和删除能力**。
       *
       * 上一版这里是一行纯文字：没有勾选框、没有 `⋯`。
       * 而「界面认不认识它」取决于它挂在哪个项目——
       * 迁移过来的那些**永远认不识**，于是永远删不掉。
       * 作者：*「历史遗留的对话……我现在无法删除。」*
       *
       * 删除只需要 `taskId`（协议 4.9），所以这里给得起。
       */
      return (
        <li key={task.taskId} className={`sess-item${task.taskId === activeTaskId ? " current" : ""}`}>
          {选中它 ? (
            <input
              type="checkbox"
              className="sess-check"
              checked={已选!.has(task.taskId)}
              onChange={() => 切一个(task.taskId)}
              aria-label={tf("选择会话：{0}", task.title ?? t("新任务"))}
            />
          ) : null}
          <Row
            active={task.taskId === activeTaskId}
            className="task-row"
            onClick={() => (选中它 ? 切一个(task.taskId) : onPickTask?.(task))}
            {...浮层事件(设浮着的, task.title ?? t("新任务"), 属于哪儿(task), undefined, "对话")}
          >
            {/* **与认得出的那条一样处理**：标题自己一个元素，才推得动 */}
            <span className="name">
              <span className="sess-title" data-full={task.title ?? t("新任务")}>
                <span className="sess-title-run">{task.title ?? t("新任务")}</span>
              </span>
            </span>
          </Row>
          {onDeleteTask ? <TaskSessionMenu title={task.title ?? t("新任务")} onDelete={() => onDeleteTask(task)} /> : null}
        </li>
      )
    }
    return (
      <SessionRow
        key={task.taskId}
        session={s}
        跑着={跑着的.has(s.sessionId)}
        等你点头={待批准的.has(s.sessionId)}
        等你回答={待回答的.has(s.sessionId)}
        现在={现在}
        {...(选中它 ? { select: { checked: 已选!.has(task.taskId), onToggle: () => 切一个(task.taskId) } } : {})}
        active={s.sessionId === activeSessionId && view === "conversation"}
        current={s.sessionId === activeSessionId}
        {...(agentLabel ? { label: agentLabel } : {})}
        onHover={设浮着的}
        详情={会话详情(task, s)}
        onPick={() => onPickTask?.(task)}
        {...(onDeleteSession ? { onDelete: () => onDeleteSession(s) } : {})}
        {...(onRenameSession ? { onRename: (t: string) => onRenameSession(s, t) } : {})}
        {...(onPinSession ? { onPin: () => onPinSession(s, !s.pinned) } : {})}
        {...(onArchiveSession ? { onArchive: () => onArchiveSession(s) } : {})}
        {...(onPutSessionInDock ? { onPutInDock: () => onPutSessionInDock(s) } : {})}
        {...(s.remote && onFileRemoteSession && connections.some(c => c.id === s.remote?.connectionId) ?
          { onFileProject: () => onFileRemoteSession(s) } : {})}
        {...(onSessionExtra ? { onExtra: (a: 会话额外动作) => onSessionExtra(s, task, a) } : {})}
        未读={未读的.has(s.sessionId)}
        {...(onMarkUnread ? { onMarkUnread: () => onMarkUnread(s) } : {})}
        {...(onMoveSession ? { onMove: (d: "up" | "down") => onMoveSession(s, d) } : {})}
        {...(onReorderSessions
          ? {
              drag: {
                onStart: () => setDragging(s.sessionId),
                onOver: () => setOver(s.sessionId),
                onDrop: () => drop(s.sessionId),
                // **拖到别处松手也要收摊**，否则那条落点线会一直挂着
                onEnd: () => {
                  setDragging(undefined)
                  setOver(undefined)
                },
                over: over === s.sessionId && dragging !== undefined && dragging !== s.sessionId,
                self: dragging === s.sessionId,
              },
            }
          : {})}
      />
    )
  }

  /**
   * 把 `dragging` 挪到 `target` 的位置，算出新的完整顺序。
   *
   * **不许跨越置顶分界**：置顶只是分组，拖过去等于偷偷改了它——
   * 那是「置顶」这个动作的事，不是拖拽的事。跨了就当没拖。
   */
  const drop = (targetId: string) => {
    setOver(undefined)
    const from = 排序全集.find((x) => x.sessionId === dragging)
    const to = 排序全集.find((x) => x.sessionId === targetId)
    setDragging(undefined)
    if (!from || !to || from.sessionId === to.sessionId) return
    if (from.projectId !== to.projectId) return
    if (from.pinned !== to.pinned) return

    // 同一数据库项目可能装着多台服务器；拖动只改变当前收纳里的顺序。
    const fromTask = tasks?.find((x) => x.sessionId === from.sessionId)
    const toTask = tasks?.find((x) => x.sessionId === to.sessionId)
    if (!fromTask || !toTask) return
    if (fromTask.connectionId !== toTask.connectionId || from.remote?.projectPath !== to.remote?.projectPath) return
    if (!fromTask.connectionId && fromTask.workspace !== toTask.workspace) return

    // reorderSessions 是按项目保存的；混入别的项目会让调用方取错归属。
    const ids = 排序全集.filter((x) => x.projectId === from.projectId).map((x) => x.sessionId)
    const next = ids.filter((id) => id !== from.sessionId)
    next.splice(next.indexOf(to.sessionId), 0, from.sessionId)
    onReorderSessions?.(next)
  }

  return (
    <aside className="sidebar" lang={$lang.get()}>
      {/**
        * **悬停时那张全文卡**（2026-08-15 作者要的，形态取自 Codex）。
        *
        * `position: fixed` 是硬要求：侧栏是 `overflow: auto` 的，
        * 绝对定位的子元素会**跟着列表一起滚走**——本仓库为这件事栽过一次
        * （那条缝的把手滚到一半就不见了）。
        *
        * `aria-hidden`：**它是那一行的重复，不是新信息**。
        * 读屏的人已经从行本身读到了完整标题（DOM 里是全文，
        * 省略号是 CSS 干的），再念一遍是噪声。
        */}
      <HoverCard 浮着的={浮着的} />
      {/**
        * **两段，各自「一个动作 + 它管的那一列」**（2026-08-11 重排）。
        *
        * 作者：*「新建的项目，就在左侧的新建项目的下面；新建的会话，
        * 就在左侧的新建会话下面。然后新建完的项目，里面可以有多个会话。
        * 这一个完全仿制 claude code app 和 codex app。」*
        *
        * 此前项目是一个**下拉框**——那是「一个值」的形状，
        * 而项目是一列东西，每个里面还装着若干会话。下拉框把这层包含关系压没了：
        * 你看不见有几个项目，更看不见哪个项目里有多少会话。
        *
        * 两个动作仍然**同级**（同一种 `.side-action` 行，2026-08-10 定的），
        * 只是各自领着自己那一列。
        */}
      {/**
        * **新建任务**（T2，作者要的，学自 WorkBuddy 的「新建任务」）。
        *
        * 任务 = 一段对话 + 一个可选的工作路径。**不设路径就是普通对话**——
        * 那正是此前「临时会话」在做的事，只是它把「有没有路径」这件事
        * 藏在了一个用户看不见的概念里。
        */}
      {/**
        * **只有一个入口**（T3-a，作者 2026-08-12 定案）。
        *
        * 作者：*「点击完新建任务后，在对话窗口选择文件夹之后，就属于是一个
        * 项目管理，那么就会归类到左边侧边栏的项目里面。然后如果……不选择文件夹，
        * 直接对话，那么就属于是一个会话，那么就会归类到左边侧边栏的会话里面。」*
        *
        * **动作一个，去处两个——分栏是结果，不是选择。**
        * 此前这里有三颗按钮（新建任务 / 新建会话 / 新建项目），
        * 而作者点一次「新建任务」，侧栏冒出**两行**：任务表列一次、
        * 旧的「对话」列又列一次。**同一段会话被两套列表各画了一遍**，
        * 他的原话是「我感觉我们目前还没有实现这个功能」。
        */}
      {/**
        * 搜索框（2026-08-13）。**在最上面，不在分区标题旁**——
        * 它管的是下面所有列，不是某一列。
        *
        * `autoFocus`：这个框是**按钮按下去才出现的**，出现了却还要再点一下
        * 才能打字，等于把一个动作拆成两下。
        */}
      {search ? (
        <div className="side-search">
          <input
            ref={搜索框}
            className="control side-search-field"
            value={search.value}
            autoFocus
            placeholder={search.mode === "内容" ? t("搜说过的话、回复、跑过的代码（至少两个字）") : t("搜索项目与会话的名字")}
            aria-label={search.mode === "内容" ? t("搜说过的话、回复、跑过的代码（至少两个字）") : t("搜索项目与会话的名字")}
            onChange={(e) => search.onChange(e.target.value)}
            onKeyDown={(e) => {
              // **Esc 关掉它**：这个框遮着一行列表，得有一条不用鼠标的退路
              if (e.key === "Escape") search.onClose()
              // 按内容时（2026-09-28 评审）：回车开第一处、下箭头进结果（结果里上下键接着走，见 content-search.tsx）
              if (search.mode !== "内容" || 在组词(e)) return
              if (e.key !== "Enter" && e.key !== "ArrowDown") return
              const 第一颗 = e.currentTarget.closest(".sidebar")?.querySelector<HTMLElement>(".cs-results [data-cs-nav]")
              if (!第一颗) return
              e.preventDefault()
              if (e.key === "Enter") 第一颗.click()
              else 第一颗.focus()
            }}
          />
          {/* 两颗切换**常驻、带字**（2026-09-27）：看不见的能力等于不存在 */}
          <div className="side-search-modes" role="group" aria-label={t("搜什么")}>
            <Button variant="ghost" size="sm" className="side-search-mode" aria-pressed={search.mode === "名字"} onClick={() => search.onMode("名字")}>
              {t("按名字")}
            </Button>
            <Button variant="ghost" size="sm" className="side-search-mode" aria-pressed={search.mode === "内容"} onClick={() => search.onMode("内容")}>
              {t("按内容")}
            </Button>
          </div>
        </div>
      ) : null}
      <div className="side-actions">
        <Row className="side-action" disabled={!fallbackAgent} onClick={onNewTask}>
          <圆加号图标 className="row-icon" />
          <span className="name">{t("新建任务")}</span>
        </Row>
        {/**
          * **「远端连接」挪到顶部固定区**（2026-08-12，作者定的顺序）。
          *
          * 作者：*「左边的侧边栏，从上到下设置一下固定的：第一个新建任务……
          * 然后画一个横线，下面是项目 然后是会话。」*
          *
          * 它此前在项目下面，理由是「它是另一台机器上的东西」。
          * 但作者的分法更清楚：**上面那一块是「我能用什么」（固定的能力入口），
          * 下面那一块是「我做过什么」（项目与会话）**——
          * 远端连接属于前者。
          *
          * **技能与 MCP 那两条还没上**（作者定的）：它们现在几乎是空的，
          * 而本项目已经为「看得见却点不动」被报过两次。
          * 能用了再放上来，位置留在这儿。
          */}
        {/**
          * **技能与 MCP**（2026-08-12，作者要的四项里的两条）。
          *
          * 我提过它们现在几乎是空的、建议等能用了再上；作者要求先做出来。
          * 那就做出来，但**两屏都只说真话**：
          * 技能列的是真实存在的子 agent（`.dawn/agents/*.md`，本来就能跑），
          * MCP 那屏如实说清它目前只对托管的 claude / codex 生效、还没有配置界面。
          *
          * **不存在的能力不该看起来存在**——这是「看不见的能力等于不存在」的反面。
          */}
        {/* 技能 / 子 agent / 插件 / MCP / 远程助理 2026-08-23 起在设置的「扩展」一组里（作者：「前 4 个内容保留，剩下的都并入设置」） */}
      </div>
      {/**
        * **一条横线**（作者明确要的）。
        *
        * 它把「我能用什么」与「我做过什么」分开。
        * 注：WorkBuddy 那边是靠留白分、一条线都没有——
        * **但那是它的选择，不是作者的**。这里照作者说的做。
        */}
      <hr className="side-divider" />

      {/**
        * **会话那一片自己滚，「设置」永远钉在底**（2026-08-20，作者要的：
        * *「设置永远都固定在下面，如果会话的内容太多了，就用上下滑轮去寻找」*）。
        *
        * 此前是 `.sidebar` 整体 `overflow-y: auto`——列表一长，
        * 底部那行「设置」跟着滚出屏幕。现在滚动交给这个盒子：
        * 顶部动作、横线、底部入口都不动，中间这片超高就出滚轮。
        */}
      <div className="workspace-header">
        <span className="workspace-title">{t("工作区")}</span>
        <div className="workspace-actions">{workspaceActions}</div>
      </div>
      <div className="side-scroll">
      {按内容 ? search?.内容结果 : null}
      {agents.length === 0 ? (
        <div className="pad">
          <p className="hint">{t("配置里还没有可用的 agent")}</p>
          {onOpenSettings ? (
            <Button variant="text" size="inline" onClick={onOpenSettings}>
              {t("去设置")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/**
        * **项目 = 一个工作路径**（不是一个要新建、要选中的对象）。
        *
        * 作者定的第一条：**文件夹即项目身份**——两段对话选了同一个路径，
        * 是「一个项目底下挂两段」，不是两条同名并列项。它要回答的是
        * 「我上次在这个目录聊过什么」，而并列的重名条目回答不了。
        *
        * **一条都没有时整块不出现**：一个写着 `(0)` 的标题占一行、什么都没说。
        */}
      {项目组.length > 0 ? (
        <>
          <p className="side-section side-section-primary" data-section="projects">
            {/* **整个收纳也能收起来**（2026-08-15 作者要的）：标题可点，三角靠旋转表达两态 */}
            <Button
              variant="text"
              size="inline"
              className="side-section-toggle"
              aria-expanded={!收起了("项目")}
              onClick={() => 切收起("项目")}
            >
              <三角图标 className={`twisty${收起了("项目") ? "" : " open"}`} />
              {/**
                * 三个收纳各有一个图标，**一眼看得出它们是同级的三样东西**；
                * 而**实心／描边表达的是收起／展开**（2026-08-15 作者要的）：
                * *「点开之后是空心的，这样可以看到开启和压缩之后的差别。」*
                *
                * 这是三角之外的**第二个记号**。冗余在这里是划算的：
                * 三角只有三度旋转的差别，扫一眼容易看漏；虚实是整块面积的差别。
                */}
              {收起了("项目") ? (
                <文件夹图标 className="side-section-icon" />
              ) : (
                <文件夹描边图标 className="side-section-icon" />
              )}
              <span className="side-section-title">{t("项目")}</span>
              <span className="side-count side-section-count">{项目组.length}</span>
            </Button>
            {/**
              * **入口叫「批量」，不叫「多选」**（2026-08-13）。
              *
              * 会话那一列那颗已经叫「多选」了。两颗同名的话，
              * `getByRole(name)` 会同时指向两个元素——本项目 2026-08-12
              * 一天之内被这件事咬了三次，设计契约里那条
              * 「没有一个按钮文案是另一个的子串」就是它的自动化形式。
              * 「多选项目」也不行：它把「多选」整个包在里面。
              */}
            {onDeleteMany ? (
              <Button
                variant="text"
                size="inline"
                className="side-bulk"
                /**
                 * **看得见的是「多选」，读屏听见的是「多选项目」**（2026-08-13，
                 * 作者：*「项目里面应该不是批量，应该和会话一样，应该是多选」*）。
                 *
                 * 他是对的：**两处是同一件事，就该同一个名字**。
                 * 上一版把项目那颗改叫「批量」，是为了躲开
                 * 「`getByRole(name)` 会同时指向两个元素」——那是拿**人看的字**
                 * 去解决**机器找元素**的问题，代价付错了地方。
                 *
                 * `aria-label` 才是那个「机器与读屏用的名字」。
                 * 而且它顺带修好了一件事：读屏念到一个孤零零的「多选」，
                 * 本来就说不出它管的是哪一列。
                 */
                aria-label={选项目中 ? t("结束多选项目") : t("多选项目")}
                onClick={() => 进选择("项目")}
              >
                {选项目中 ? t("完成") : t("多选")}
              </Button>
            ) : null}
          </p>
          {选项目中 ? (
            <div className="side-bulkbar">
              <span className="side-bulk-count">{tf("已选 {0}", 已选!.size)}</span>
              <Button
                variant="text"
                size="inline"
                onClick={() =>
                  设多选({
                    列: "项目",
                    集合:
                      已选!.size === 项目里全部.length
                        ? new Set()
                        : new Set(项目里全部.map((t) => t.taskId)),
                  })
                }
              >
                {已选!.size === 项目里全部.length ? t("全不选") : t("全选")}
              </Button>
              {onArchiveMany ? (
                <Button variant="text" size="inline" disabled={已选!.size === 0} onClick={() => onArchiveMany(项目组.flatMap(([, 里面的]) => 里面的.filter((t) => 已选!.has(t.taskId))), () => 设多选(undefined))}>
                  {t("收进归档")}
                </Button>
              ) : null}
              <Button
                variant="text"
                size="inline"
                className="menu-danger"
                disabled={已选!.size === 0}
                onClick={() =>
                  /**
                   * **与服务器收纳同一套**（2026-08-23 作者定的）：多选删的只是勾中的会话，项目本身留着——
                   * 一如机器那一列删会话不动机器。此前「名下会话全勾了就连项目一起移除」（08-21）被作者推翻：
                   * 两个收纳的多选长得一样，按下去的结果却不一样，等于没有判据。移除项目仍走行上的垃圾桶。
                   */
                  onDeleteMany?.(
                    项目里全部.filter((t) => 已选!.has(t.taskId)),
                    () => 设多选(undefined),
                  )
                }
              >
                {t("删除")}
              </Button>
            </div>
          ) : null}
          {收起了("项目") ? null : (
          <ul className="proj-list">
            {项目组.map(([路径, 里面的]) => {
              const projectId = 项目id(里面的) ?? projects.find(p => p.workspace === 路径)?.projectId
              const project = projects.find(p => p.projectId === projectId && !p.temporary && p.workspace === 路径)
              // 人点过的按人的；没点过的：装着当前会话就自动展开（自动展开是默认值，不压过人的选择）
              const 展开 = isOpen(路径, 里面的)
              return (
                <li key={路径} className={`proj-item${展开 ? " current" : ""}`}>
                  {projectHeader({
                    name: localNames.get(路径) ?? 基名(路径), path: 路径, description: project?.description,
                    tasks: 里面的, selecting: 选项目中, expanded: 展开,
                    onToggle: () => {
                      toggleFolder(路径, 展开)
                      const viewingProjectConversation = Boolean(activeSessionId) && (里面的.some(task => task.sessionId === activeSessionId)
                        || projectSessions.some(session => session.sessionId === activeSessionId && session.projectId === projectId && !session.remote))
                      if (showAllProjects && !选项目中 && projectId && (projectId !== activeProjectId || !viewingProjectConversation)) onPickProject(projectId)
                    },
                    actions: {
                      onNew: onNewTaskIn ? () => { 设展开(路径, true); onNewTaskIn(路径) } : undefined,
                      onLayout: onProjectLayout && project ? () => onProjectLayout(project.projectId) : undefined,
                      onEdit: onEditProject && project ? () => onEditProject(project) : undefined,
                      onDelete: onDeleteProject && projectId ? () => onDeleteProject(projectId) : undefined,
                    },
                  })}
                  {展开 ? (
                    <ul className="proj-session-list">
                      {/* 归「项目」那一轮多选管（`任务行` 按列判），「会话」那一轮仍管不着它们 */}
                      {里面的.map((t) => 任务行(t, true))}
                    </ul>
                  ) : null}
                </li>
              )
            })}
          </ul>
          )}
        </>
      ) : null}

      {/**
        * **服务器自成一列**（2026-08-14，作者要的）。
        *
        * 作者：*「我们可以再增加一个服务器的会话，这样服务器的会话就可以进行归类了。」*
        *
        * 它排在项目与会话之间：**远端的东西不属于本地项目那一列**——
        * 混在一起时，「这段活干在哪台机器上」要点进去才知道，
        * 而那正是这一列存在的理由。
        *
        * **名字取不到就显示连接 id**：编一个「未命名服务器」出来，
        * 与「这台服务器就叫这个」在屏幕上分不开。
        */}
      {serverActions ? <ServerSidebar
        {...serverActions}
        groups={服务器目录}
        folded={收起了}
        onToggle={切收起}
        projectPathOf={remotePathOf}
        renderProject={(group, folder) => {
          const { path, name, tasks: rows } = folder
          if (按内容 || (词 && !rows.length && !matchesProject(group.id, path))) return null
          const key = JSON.stringify([group.id, path])
          const expanded = isOpen(key, rows)
          const c = group.connection
          const act = c && serverActions.onProjectAction
            ? (action: "new" | "edit" | "layout" | "remove") => serverActions.onProjectAction!(c, folder, action)
            : undefined
          return <li key={key} className={`proj-item server-project${expanded ? " current" : ""}`} data-project-path={path}>
            {projectHeader({
              name, path, connectionId: group.id, description: folder.description, tasks: rows,
              selecting: 选服务器中, expanded, onToggle: () => toggleFolder(key, expanded),
              actions: {
                newDisabled: serverActions.busyId === group.id || c?.state.kind === "connecting",
                onNew: act && (() => { 设展开(key, true); act("new") }),
                onLayout: act && (() => act("layout")),
                onEdit: act && (() => act("edit")),
                onDelete: act && (() => act("remove")),
              },
            })}
            {expanded && <ul className="proj-session-list server-session-list">{rows.map(task => 任务行(task, true))}</ul>}
          </li>
        }}
        renderTask={(task) => 任务行(task, true)}
        renderSelection={({ id: connectionId, tasks: 些 }) => <>
                {选服务器中 && 些.length > 0 ? (
                  <input
                    type="checkbox"
                    className="sess-check"
                    checked={些.every((x) => 已选!.has(x.taskId))}
                    ref={(el) => {
                      if (el) {
                        const 勾了 = 些.filter((x) => 已选!.has(x.taskId)).length
                        el.indeterminate = 勾了 > 0 && 勾了 < 些.length
                      }
                    }}
                    onChange={() =>
                      设多选((前) => {
                        const 集合 = new Set(前?.集合 ?? [])
                        const 全在 = 些.every((x) => 集合.has(x.taskId))
                        for (const x of 些) {
                          if (全在) 集合.delete(x.taskId)
                          else 集合.add(x.taskId)
                        }
                        return { 列: "服务器", 集合 }
                      })
                    }
                    aria-label={tf("选择这台服务器：{0}", 服务器名?.(connectionId) ?? connectionId)}
                  />
                ) : null}
        </>}
        headerActions={onDeleteMany && 服务器可批量的.length > 0 ? <Button variant="text" size="inline" className="server-bulk" aria-label={选服务器中 ? t("结束多选服务器") : t("多选服务器")} onClick={() => 进选择("服务器")}>{选服务器中 ? t("完成") : t("多选")}</Button> : null}
        toolbar={<>
          {选服务器中 ? (
            <div className="side-bulkbar">
              <span className="side-bulk-count">{tf("已选 {0}", String(已选!.size))}</span>
              <Button
                variant="text"
                size="inline"
                onClick={() =>
                  设多选({
                    列: "服务器",
                    集合:
                      已选!.size === 服务器可批量的.length
                        ? new Set()
                        : new Set(服务器可批量的.map((x) => x.taskId)),
                  })
                }
              >
                {已选!.size === 服务器可批量的.length ? t("全不选") : t("全选")}
              </Button>
              {onArchiveMany ? (
                <Button variant="text" size="inline" disabled={已选!.size === 0} onClick={() => onArchiveMany(服务器可批量的.filter((x) => 已选!.has(x.taskId)), () => 设多选(undefined))}>
                  {t("收进归档")}
                </Button>
              ) : null}
              <Button
                variant="text"
                size="inline"
                className="danger"
                disabled={已选!.size === 0}
                onClick={() =>
                  onDeleteMany?.(
                    服务器可批量的.filter((x) => 已选!.has(x.taskId)),
                    () => 设多选(undefined),
                  )
                }
              >
                {t("删除")}
              </Button>
            </div>
          ) : null}

        </>}
      /> : null}
      {/**
        * **会话 = 没给路径的那些。**
        *
        * 缺席不是「缺了什么」，是「这是一段普通对话」——所以这一列里
        * **一个路径占位符都不写**。作者的原话：*「如果在任务里面不设置任何
        * 工作目录的话，那么其实就是我们的普通对话。」*
        */}
      {散的.length > 0 ? (
        <>
          <p className="side-section side-section-secondary" data-section="sessions">
            <Button
              variant="text"
              size="inline"
              className="side-section-toggle"
              aria-expanded={!收起了("会话")}
              onClick={() => 切收起("会话")}
            >
              <三角图标 className={`twisty${收起了("会话") ? "" : " open"}`} />
              {/* 实心＝收起、描边＝展开，与另外两个收纳同一套 */}
              {收起了("会话") ? (
                <对话图标 className="side-section-icon" />
              ) : (
                <对话描边图标 className="side-section-icon" />
              )}
              <span className="side-section-title">{t("会话")}</span>
              <span className="side-count side-section-count">{散的.length}</span>
            </Button>
            {/**
              * **「选择」在分区标题上**（2026-08-12）。
              *
              * 它管的是这一整列，所以它的家在这一列的标题上，不在某一行里。
              * **常驻，不做悬停才出现**——本项目为此被报过两次「没有这个功能」。
              */}
            {onDeleteMany ? (
              <Button
                variant="text"
                size="inline"
                className="side-bulk"
                /* 与项目那颗同一副做法：字一样，`aria-label` 说清管的是哪一列 */
                aria-label={选会话中 ? t("结束多选会话") : t("多选会话")}
                onClick={() => 进选择("会话")}
              >
                {选会话中 ? t("完成") : t("多选")}
              </Button>
            ) : null}
          </p>
          {/**
            * 选择模式下的那一条：**已选几段、全选、删除**。
            *
            * 数字常驻：*「删掉 3 段对话」*比*「删掉选中的」*可判断得多——
            * 按下之前就该知道自己要删掉几个。
            */}
          {选会话中 ? (
            <div className="side-bulkbar">
              <span className="side-bulk-count">{tf("已选 {0}", 已选!.size)}</span>
              <Button
                variant="text"
                size="inline"
                onClick={() =>
                  设多选({
                    列: "会话",
                    集合:
                      已选!.size === 可批量的.length
                        ? new Set()
                        : new Set(可批量的.map((x) => x.taskId)),
                  })
                }
              >
                {已选!.size === 可批量的.length ? t("全不选") : t("全选")}
              </Button>
              {onArchiveMany ? (
                <Button variant="text" size="inline" disabled={已选!.size === 0} onClick={() => onArchiveMany(可批量的.filter((x) => 已选!.has(x.taskId)), () => 设多选(undefined))}>
                  {t("收进归档")}
                </Button>
              ) : null}
              <Button
                variant="text"
                size="inline"
                className="menu-danger"
                disabled={已选!.size === 0}
                onClick={() => {
                  const 要删的 = 可批量的.filter((x) => 已选!.has(x.taskId))
                  onDeleteMany?.(要删的, () => 设多选(undefined))
                }}
              >
                {t("删除")}
              </Button>
            </div>
          ) : null}
          {收起了("会话") ? null : (
            <ul className="session-list loose-list">{散的.map((t) => 任务行(t, true))}</ul>
          )}
        </>
      ) : null}


      {最近的.length > 0 ? (
        <>
          <p className="side-section side-section-secondary" data-section="recent">
            <Button
              variant="text"
              size="inline"
              className="side-section-toggle"
              aria-expanded={!收起了("最近")}
              onClick={() => 切收起("最近")}
            >
              <三角图标 className={`twisty${收起了("最近") ? "" : " open"}`} />
              {/* 与项目 / 服务器 / 会话同一条：收起实心、展开描边（2026-08-23 作者指出「最近」漏了） */}
              {收起了("最近") ? <时钟图标 className="side-section-icon" /> : <时钟描边图标 className="side-section-icon" />}
              <span className="side-section-title">{t("最近")}</span>
              <span className="side-count side-section-count">{最近的.length}</span>
            </Button>
          </p>
          {收起了("最近") ? null : <ul className="session-list recent-list">{最近的.map((t) => 任务行(t, false))}</ul>}
        </>
      ) : null}


      {/**
        * **搜了却什么都没有，要说出来**（2026-08-13）。
        *
        * 不说的话，屏幕上是「新建任务 / 技能 / …」加一条横线，底下空空——
        * 与「一条对话都还没有」长得一模一样。
        * **两处长得一样的东西，等于没有判据。**
        */}
      {词 !== "" && 项目组.length === 0 && 散的.length === 0 && 服务器组.length === 0 ? (
        <p className="side-empty">{tf("没有匹配「{0}」的项目或会话", search!.value.trim())}</p>
      ) : null}

      {/**
        * 底部那一组入口（**2026-08-12 收进一个盒子**）。
        *
        * 它们原先是三个各自带 `margin-top: auto` 的兄弟。
        * 会话列表撑满剩余高度时看不出问题；T3-a 之后列表**空着就一行不占**，
        * 于是那点剩余空间被三个 `auto` **各分了一份**——
        * 「项目概览 / 文件 / 设置」在侧栏上摊成了三段，中间空出两大块。
        *
        * 收进一个盒子，`auto` 只留一个：它们仍然贴着底，彼此挨着。
        */}
      </div>
      <div className="side-bottom">
        {/**
          * **「已归档」只在真有归档的时候出现**（2026-08-22）。看不见的能力等于不存在，
          * 但一个永远空的入口也是噪音——作者问过「会影响侧栏吗」，答案是：没归档过就一个像素都不变。
          */}
        {onShowSchedule ? (
          <Row active={view === "schedule"} className="side-action side-action-schedule" onClick={onShowSchedule}>
            <闹钟描边图标 className="row-icon" />
            <span className="name">{t("定时")}</span>
          </Row>
        ) : null}
        {onShowArchived && (archivedCount ?? 0) > 0 ? (
          <Row active={view === "archived"} className="side-action side-action-archive" onClick={onShowArchived}>
            <归档描边图标 className="row-icon" />
            <span className="name">{t("已归档")}</span>
            <span className="side-count">{archivedCount}</span>
          </Row>
        ) : null}

        {/**
          * 「有新版本」那一行（2026-09-06）：**在「设置」上面、常驻可见**。
          * 没有新版时它渲染成 null，这里一行都不占。
          */}
        {更新入口}
        {/**
          * **「项目概览」那一行 2026-08-20 摘掉了**（作者定的：
          * *「左边侧边栏的项目概览，对于整个 DAWN 来说应该没有任何意义了。」*）。
          * 概览搬进了右侧坞（第三个页签）——坞的标签条常驻，
          * 不违反「看不见的能力等于不存在」。
          *
          * 「文件」那一格更早（2026-08-18）就是同一个理由摘的：
          * 坞的标签条已经把名字一直摆在那儿，侧栏再放一份就是第二个入口。
          */}
      {/**
        * **设置常驻，不跟着项目走**（2026-08-12 挪出那个条件，T3-a 顺手修的）。
        *
        * 它原本与「项目概览 / 文件」一起挂在 `active ?` 里面——
        * 那在旧模型下勉强成立（启动就保证有一个默认项目）。
        * 新模型下一段普通对话**没有用户项目**，于是设置整个消失，
        * 而状态栏那句提示还写着「去『设置 → 模型服务』加一个」——
        * **一句指路的话，指向一个不存在的入口**。
        *
        * 「项目概览 / 文件」留在条件里是对的：没有工作路径时它们确实无处可看。
        */}
        {onOpenSettings ? (
          <Row active={settingsActive ?? false} className="panel-entry" onClick={onOpenSettings}>
            <设置图标 className="row-icon" />
            <span className="name">{t("设置")}</span>
          </Row>
        ) : null}
      </div>
    </aside>
  )
}


/**
 * 侧栏里的一行项目（2026-08-11）。
 *
 * **它必须说出「里面有几个会话」**——作者：*「新建完的项目，里面可以有多个会话。」*
 * 一行只有名字的话，「项目装着会话」这层关系在界面上根本不存在，
 * 而那正是这次重排要表达的东西。
 *
 * 删除键的可见性沿用会话行那一套：**当前这一行常驻，其余悬停才出现**。
 * （`opacity: 0` 的删除键已经被作者报过一次「没有这个功能」。）
 */
function ProjectRow({
  project,
  current,
  onPick,
  onDelete,
  onNewSession,
  children,
}: {
  project: ProjectSummary
  /** 是不是**展开的那一个**。展开 = 选中：一个项目被选中就该看见它装着什么 */
  current: boolean
  onPick: () => void
  onDelete?: (() => void) | undefined
  /** 在这个项目里开一段新会话。**入口就在它自己那一行上** */
  onNewSession?: (() => void) | undefined
  /** 展开时嵌在下面的会话列表 */
  children?: React.ReactNode
}) {
  return (
    <li className={`proj-item${current ? " current" : ""}`}>
      <div className="proj-head">
        <Row active={current} onClick={onPick}>
          <span className="sess">
            <span className="name">
              {/* 展开标记：**它同时是「这里面还有东西」的唯一提示** */}
              <三角图标 className={`twisty${current ? " open" : ""}`} />
              <项目图标 />
              {project.name}
            </span>
            {/* **会话数就是那层包含关系**：没有它，项目只是一个名字 */}
            <span className="sub">{project.totalSessionCount} 个会话</span>
          </span>
        </Row>
        <div className="row-actions">
          {onNewSession ? (
            <Button
              variant="ghost"
              size="icon"
              className="row-more"
              /**
               * **措辞刻意避开「新建会话」四个字。**
               *
               * 侧栏顶上那颗按钮就叫「新建会话」，两处同名会让
               * 「按名字找按钮」变成一件靠运气的事——屏幕阅读器与测试都一样。
               * 2026-08-11 第一版没避开，一下子撞红了大半套 e2e。
               */
              aria-label={tf("在「{0}」里开一段新对话", project.name)}
              onClick={onNewSession}
            >
              ＋
            </Button>
          ) : null}
          {onDelete ? (
            <Button
              variant="ghost"
              size="icon"
              className="row-more"
              aria-label={tf("删除项目：{0}", project.name)}
              onClick={onDelete}
            >
              🗑
            </Button>
          ) : null}
        </div>
      </div>
      {/**
        * **展开的那个项目，会话就嵌在它下面**（2026-08-11）。
        * 作者：*「项目下也需要嵌套会话，因为一个项目下面可能会有多个会话。」*
        */}
      {current ? <div className="proj-sessions">{children}</div> : null}
    </li>
  )
}

/* ── agent 选择器 ─────────────────────────────────────────────────── */

/**
 * 会话开关菜单（A3，2026-08-16，只有 acp 会话有）。
 *
 * ## 为什么不塞进那颗模型 pill
 *
 * **ACP 里没有「换模型」这个操作**——它有的是一串开关，
 * 每一条是「选一个」或「开/关」，而模型只是 `category` 的一个取值
 * （还有 `mode`、`thought_level`，而且规范允许出现我们没见过的）。
 *
 * 硬塞进 pill 的话，那颗 pill 的含义会在不同会话里不一样：
 * 内置对话里它是「换模型」，ACP 会话里它是「改一串设置中的某一项」。
 * **同一个控件两种含义**，正是这个项目反复在消除的那类含混。
 *
 * 所以：**agent 给什么就画什么**，一条都不挑。
 */
function SessionConfigMenu({
  options,
  onSet,
}: {
  options: readonly 会话开关[]
  onSet: (configId: string, value: string) => void

}) {
  const [开着, 设开着] = useState(false)
  const 盒 = useRef<HTMLDivElement>(null)

  // 点别处收起来。**菜单赖着不走**是本项目修过一次的毛病
  useEffect(() => {
    if (!开着) return
    const 关 = (e: MouseEvent) => {
      if (!盒.current?.contains(e.target as Node)) 设开着(false)
    }
    document.addEventListener("mousedown", 关)
    return () => document.removeEventListener("mousedown", 关)
  }, [开着])

  /**
   * 按钮上写的是**当前那个模型**（如果有的话），不是「会话设置」四个字——
   * 人最常看的就是它，而一个只写「设置」的按钮要点开才知道现在用的是谁。
   * 没有 `model` 那一条时退回一个中性的名字。
   */
  const 模型 = options.find((o) => o.category === "model")
  /**
   * 按钮上写**当前那个模型**。
   *
   * **写「Opus 4.6」，不写「Default (recommended)」**（2026-08-19 作者要的）：
   * *「我要我选择的时候，直接是 Opus4.6 而不是 Default (recommended)。」*
   * 哪个词该摆在前面由 `拆模型名` 决定，它是按两台真适配器量出来的
   * （codex 那台的 `name` 本来就是具体模型，原样不动）。
   */
  const 当前项 = 模型?.options.find((x) => x.value === 模型.current)
  // 没有模型那一条（原生会话）就把权限档写在扳机上——dsh-codex-ui 的输入卡就是这么摆的，一眼看到这段在哪一档
  const 档 = options.find((o) => o.category === "mode")
  // 扳机上只写档名（「全放行」），「· 跟随设置」那半截留在菜单里——输入卡那一行容不下长字
  const 档名 = 档?.options.find((x) => x.value === 档.current)?.name.split(" · ")[0]
  // 权限那条自 2026-08-23 起走自己的那颗（`PermissionPill`），这里多半只剩推理强度——扳机上写它当前那一项
  const 头一条 = options[0]
  const 头一条名 = 头一条?.options.find((x) => x.value === 头一条.current)?.name.split(" · ")[0] ?? 头一条?.name
  const 标 = 模型
    ? 当前项
      ? 拆模型名(当前项.name, 当前项.description).主
      : 模型.current
    : (档名 ?? 头一条名)

  return (
    <div className="sess-config" ref={盒} onKeyDown={(e) => e.key === "Escape" && 设开着(false)}>
      <Button
        variant="ghost"
        size="inline"
        className="sess-config-trigger"
        aria-haspopup="menu"
        aria-expanded={开着}
        onClick={() => 设开着((v) => !v)}
      >
        {标 ?? t("会话设置")}
        <下拉图标 />
      </Button>
      {开着 ? (
        <div className="menu sess-config-menu" role="menu" aria-label={t("会话设置")}>
          {options.map((o) => (
            <div key={o.id} className="sess-config-group">
              <p className="sess-config-name">{o.name}</p>
              {o.description ? <p className="sess-config-desc">{o.description}</p> : null}
              {o.kind === "boolean" ? (
                <Button
                  variant="ghost"
                  size="inline"
                  role="menuitemcheckbox"
                  aria-checked={o.current === "1"}
                  onClick={() => onSet(o.id, o.current === "1" ? "" : "1")}
                >
                  {/**
                    * **勾是画给眼睛的，不进名字**，而且**用图标不用符号**。
                    *
                    * 写成文本的话，那颗按钮的可访问名字会变成「✓ 不再逐个确认」——
                    * 读屏会把符号念出来，而按名字找它的用例得连符号一起写。
                    * 状态归 `aria-checked`，那才是它的家。
                    *
                    * 符号（☑ / ✓）也不行：设计契约那条扫描当场抓住了——
                    * **它吃不到 `currentColor`，永远脱离那四档层次**。
                    */}
                  <span className="sess-config-mark" aria-hidden="true">
                    {o.current === "1" ? <勾图标 /> : null}
                  </span>
                  {o.name}
                </Button>
              ) : (
                o.options.map((x) => (
                  <Button
                    key={x.value}
                    variant="ghost"
                    size="inline"
                    role="menuitemradio"
                    aria-checked={x.value === o.current}
                    {...(x.value === o.current ? { className: "current" } : {})}
                    onClick={() => onSet(o.id, x.value)}
                  >
                    {/* 同上：勾不进名字（状态在 `aria-checked` 上），且走图标不走符号 */}
                    <span className="sess-config-mark" aria-hidden="true">
                      {x.value === o.current ? <勾图标 /> : null}
                    </span>
                    {/**
                      * **每一项底下那行说明要画出来**（2026-08-19 作者报的）。
                      *
                      * 作者：*「我现在选择了 claude-code-acp，
                      * 但是我竟然看到了 Default(recommended) 而不是 Opus 呢？」*
                      *
                      * 量过真适配器（`@zed-industries/claude-code-acp` 0.16.2）：
                      * 那一项它自己就叫 `Default (recommended)`，**而它到底是谁
                      * 写在 `description` 里**——`"Opus 4.6 · Most capable for complex work"`。
                      * 我们**一路把它收到了界面（`合成开关` 取了这个字段），
                      * 然后在这里没画**。
                      *
                      * 这是同一天里第三次同一个毛病：**答案就在载荷里，我们没显示**
                      * （另两次：JSON-RPC 错误的 `data`、以及这一条）。
                      * 所以这里的规矩是：**别人给了的说明，一律照原样摆出来**，
                      * 不筛、不改写、也不去解析它——
                      * 「`Opus 4.6 · …` 的第一段是模型名」这种解析是拿别人的
                      * 自由文本当格式用，人家改一次排版我们就开始胡说。
                      *
                      * **说明进按钮里面，不放外面**：读屏念到的应当是
                      * 「Opus，更贵更强」——它正要据此决定点不点。
                      */}
                    {/**
                      * **前面那行是具体模型，后面那行才是角色名与说明**
                      * （2026-08-19 作者要的）。
                      *
                      * 作者：*「你可以在 Opus4.6 后面显示 Default (recommended)，
                      * 显示 Most capable for complex work，但是不要在选择的地方，
                      * 选择 Default (recommended)。」*
                      *
                      * 哪个词该摆前面由 `拆模型名` 决定——**它是照两台真适配器
                      * 量出来的**，而且只会退化不会胡说（说明里没有 `·` 就原样）。
                      * 模式那一组的说明本来就没有 `·`，因此不受影响。
                      */}
                    {(() => {
                      const { 主, 次 } = 拆模型名(x.name, x.description)
                      return (
                        <span className="sess-config-opt">
                          <span className="sess-config-opt-name">{主}</span>
                          {次 ? <span className="sess-config-opt-desc">{次}</span> : null}
                        </span>
                      )
                    })()}
                  </Button>
                ))
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 单条会话开关的一颗 pill（2026-08-27，作者 #3/#4）。
 *
 * **模型与推理强度要钉在发送键左边**，不能掉进底部那颗 `SessionConfigMenu`
 * ——那颗挨着权限，作者只认权限待在下面，模型和推理强度不该在那儿。
 * 那颗菜单画的是**一串**开关；这颗只画**一条**：同一副菜单长相，
 * 触发器上写的是这一条当前选了谁。
 *
 * ACP 模型由统一的 ModelPill 处理；这里保留推理强度等其他会话开关。
 */
function ConfigPill({
  option,
  onSet,
}: {
  option: 会话开关
  onSet: (configId: string, value: string) => void
}) {
  const [开着, 设开着] = useState(false)
  const 盒 = useRef<HTMLDivElement>(null)

  // 点别处收起来（与 `SessionConfigMenu` 同一副 `盒`/`设开着`）
  useEffect(() => {
    if (!开着) return
    const 关 = (e: MouseEvent) => {
      if (!盒.current?.contains(e.target as Node)) 设开着(false)
    }
    document.addEventListener("mousedown", 关)
    return () => document.removeEventListener("mousedown", 关)
  }, [开着])

  // 触发器上写**当前那一项的短名**（去掉 `· 说明` 半截，顶行那一格容不下长字）
  const 当前项 = option.options.find((x) => x.value === option.current)
  // 模型那颗：扳机上写**具体模型**（claude 那台把角色名摆前面，拆模型名 会把它退到第二行）——
  // 与 ModelPill / 老 SessionConfigMenu 同一副 `拆模型名`；别的（推理强度）取短名就够
  const 标 = 当前项
    ? option.category === "model"
      ? 拆模型名(当前项.name, 当前项.description).主
      : (当前项.name.split(" · ")[0] ?? 当前项.name)
    : (option.current ?? option.name)

  return (
    <div
      className="sess-config config-pill"
      // 哪一类的 pill（`model` / `thought_level`）——两颗都在发送键左边那排，靠它区分
      data-config={option.category}
      ref={盒}
      onKeyDown={(e) => e.key === "Escape" && 设开着(false)}
    >
      <Button
        variant="ghost"
        size="inline"
        className="sess-config-trigger"
        aria-haspopup="menu"
        aria-expanded={开着}
        aria-label={tf("{0}：当前 {1}，点击切换", option.name, 标)}
        onClick={() => 设开着((v) => !v)}
      >
        {标}
        <下拉图标 />
      </Button>
      {开着 ? (
        <div className="menu sess-config-menu" role="menu" aria-label={option.name}>
          <div className="sess-config-group">
            <p className="sess-config-name">{option.name}</p>
            {option.description ? <p className="sess-config-desc">{option.description}</p> : null}
            {option.options.map((x) => (
              <Button
                key={x.value}
                variant="ghost"
                size="inline"
                role="menuitemradio"
                aria-checked={x.value === option.current}
                {...(x.value === option.current ? { className: "current" } : {})}
                onClick={() => { 设开着(false); onSet(option.id, x.value) }}
              >
                {/* 勾不进名字（状态在 `aria-checked` 上），走图标不走符号——同 `SessionConfigMenu` */}
                <span className="sess-config-mark" aria-hidden="true">
                  {x.value === option.current ? <勾图标 /> : null}
                </span>
                {(() => {
                  const { 主, 次 } = 拆模型名(x.name, x.description)
                  return (
                    <span className="sess-config-opt">
                      <span className="sess-config-opt-name">{主}</span>
                      {次 ? <span className="sess-config-opt-desc">{次}</span> : null}
                    </span>
                  )
                })()}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/**
 * agent pill。**长在 composer 右下角，不在侧栏。**
 *
 * 学自 Hermes `app/chat/composer/model-pill.tsx`，它自己的注释就是这次搬家的理由：
 * > *"Composer model selector — **the relocated status-bar pill**."*
 * > *"Display follows THIS surface's SessionView — **never the primary-only globals**
 * >  — so side-by-side panes each show their own model."*
 *
 * 后半句是作用域纪律：**显示的是「这个会话」的 agent，不是某个全局的当前值。**
 * 将来做分屏时，两个面各自显示各自的——这一点现在就定下来，比以后改便宜。
 *
 * ## 一处与 Hermes 的硬差别
 *
 * Hermes 的模型能会话中途换。**我们的 `agentId` 在 `createSession` 时就绑死了**，
 * 所以点菜单里的一项只能是「用它**新建**一个会话」。
 *
 * 让人以为是就地切换、实际悄悄开了个新会话，属于静默偏离（规格 7.5）。
 * 所以菜单标题写死「新建会话，用：」——**歧义在文案里消掉，不留给用户猜**。
 */
/**
 * agent 的类别标签。
 *
 * **三种是三件事**（①-C 起）：`native` 是我们进程内跑的 pi；
 * `cli` 是外部 CLI 的对话模式；`pty` 是一个真终端。
 * 此前只有两种，写法是 `kind === "pty" ? "外部 CLI" : "内置"`——
 * 加第三种之后那个三元会把 `cli` 说成「内置」，**而它恰恰是最外部的那个**。
 */
/**
 * 这个会话**是怎么接上模型的**（2026-08-11 改口径）。
 *
 * 作者：*「不能在模型厂家的地方写内置，要协商是 cli 还是 API，
 * 这个区分还是很关键的。」*
 *
 * 他是对的。「内置」说的是**我们的实现**（跑在本进程里），
 * 而人要判断的是**钱和上下文走哪条路**：
 *   - `API`：我们拿你的 key 直接调服务商，token 算在你的账上，模型由这里选
 *   - `CLI`：外部命令行自己去调（claude / codex 有自己的订阅与配置），
 *     **模型也由它自己管**——这正是两者最容易搞混、后果又最实的差别
 */
const KIND_LABEL: Record<"native" | "pty" | "cli" | "kernel" | "acp", string> = {
  native: "API",
  cli: "CLI",
  /**
   * **ACP**（2026-08-16 作者要的：*「acp 的话，我们也要在模型的旁边标记好是 acp」*）。
   *
   * 与 `CLI` 并列而不是合并，因为**它们在一件实事上不同**：
   * ACP 那边 agent 会**主动问**你要不要允许某次工具调用，`cli` 不会。
   * 一个人对着同一个输入框、却在两种规则下干活——不标出来，
   * 「为什么这次它没问我就删了文件」永远说不清。
   */
  acp: "ACP",
  pty: "终端",
  kernel: "内核",
}

/** 一家能就地换过去的服务 */
export interface ServiceChoice {
  providerId: string
  /** 显示名（pi 给的），如 `DeepSeek` */
  name: string
}

export function AgentPill({
  agents,
  current,
  currentLabel,
  kind,
  agentKind,
  label,
  services,
  onSwitchService,
  onPick,
  onConfigure,
  triggerLabel,
}: {
  agents: readonly string[]
  /** 当前会话用的 agent。空态没有会话，因此可缺省 */
  current?: string | undefined
  /**
   * 触发器上显示的名字。**给了就压过 `current`**——
   * native 会话中途换过服务之后，这颗 pill 要跟着现在真正在答话的那家走
   * （作者：*「我选择 kimi-k3 的时候，后面的模型厂家能否帮我自动设置为 kimi」*）。
   */
  currentLabel?: string | undefined
  /**
   * 当前这一段是哪一路。
   *
   * **`acp` 2026-08-19 补进来了**：这个联合是手抄的，而 `acp` 那一路
   * 2026-08-16 就有了——抄件与原件各自漂移的老毛病。改成从
   * `SessionSummary` 推导，往后加第六种时这里编译不过，而不是安静地少一种。
   */
  kind?: SessionSummary["kind"] | undefined
  /**
   * **每一个候选各是哪一路**（2026-08-19 作者要的：
   * *「我要你在模型选择的时候，标记出是 API 还是 CLI 还是 ACP。」*）。
   *
   * 与上面那个 `kind` 是两件事：那个说的是「现在这段是哪一路」，
   * 这个说的是「要挑的这个是哪一路」——**而挑之前才是需要知道的时候**。
   *
   * **不给就不标**：旧调用点一个字不受影响。
   */
  agentKind?: ((agentId: string) => SessionSummary["kind"] | undefined) | undefined
  /** agent id → 该怎么称呼（`ds-chat` → `DeepSeek`）。缺省时用 id */
  label?: ((agentId: string) => string) | undefined
  /**
   * 「这里没有我要的」的去处（2026-08-13，作者提：*「新建任务页面对话框里面
   * 选择 LLM 的地方，也要加一个配置自定义模型」*）。
   *
   * 对话里那颗 `ModelPill` 早就有这一条了，**而空态这颗没有**——
   * 于是「我想加一家」这件事在首页上唯一的出路是自己想到去翻设置。
   * 同一个需求在两个屏上应该有同一个出口。
   *
   * **不给就不画那一条**：不摆一个点了没反应的入口。
   */
  onConfigure?: (() => void) | undefined
  /**
   * 能**就地换过去**的服务（2026-08-11）。只有 native 会话有——
   * 一个 shell 或 claude 会话没法半路变成 API 会话。
   *
   * **给了才有那一组**；不给时这颗 pill 还是原来那颗「新建会话，用：」。
   */
  services?: readonly ServiceChoice[] | undefined
  /** 就地换到这家。**同一段对话，上下文不变** */
  onSwitchService?: ((providerId: string) => void) | undefined
  onPick: (agentId: string) => void
  /** 空态用「换一个 agent」，会话里用「新会话」——**都是动作，不是身份** */
  triggerLabel?: string | undefined
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // 点到别处就收起。**打开了就必须关得掉**——菜单赖着不走比没有菜单更烦
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", away)
    return () => document.removeEventListener("pointerdown", away)
  }, [open])

  if (agents.length === 0) return null
  const optionLabel = (name: string, isCurrent: boolean, k?: SessionSummary["kind"]) =>
    [name, k ? KIND_LABEL[k] : undefined, isCurrent ? t("当前") : undefined].filter(Boolean).join(' ')

  return (
    <div className="pill agent-pill" ref={box} onKeyDown={e => {
      if (open && e.key === "Escape" && !在组词(e)) {
        e.preventDefault(); e.stopPropagation(); setOpen(false)
        box.current?.querySelector<HTMLButtonElement>('button')?.focus()
      }
    }}>
      <Button
        variant="ghost"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {/**
          * **显示这家服务的名字，不是配置里那个键**（2026-08-11）。
          * 作者：*「ds-chat 我感觉不如直接叫 DeepSeek。」*
          * `label` 缺省时退回 id——那至少是实话。
          */}
        <ServiceMark label={triggerLabel ?? currentLabel ?? (current ? (label ? label(current) : current) : undefined)} />
        {triggerLabel ?? currentLabel ?? (current ? (label ? label(current) : current) : t("选择 agent"))}
        {kind ? <span className="kind">{KIND_LABEL[kind]}</span> : null}
        <下拉图标 />
      </Button>

      {open ? (
        <div
          className="agent-menu llm-menu"
          role="menu"
          aria-label={services && services.length > 0 ? t("切换服务或新建会话") : t("新建会话")}
          tabIndex={-1}
        >
          {/**
            * **两组，各说各的语义**（2026-08-11）。
            *
            * 上一版这颗只有「新建会话，用：」一组，于是「换一家」这件事
            * 在界面上唯一的入口就是它——作者点了，然后对话被开成了新的。
            *
            * 现在换服务在上面一组，就地生效；新建会话在下面一组，照旧。
            * **两组之间必须有一条线和两句不同的话**——
            * 同样的形状配不同的语义，是最容易让人按错的一种设计。
            */}
          {services && services.length > 0 ? (
            <div className="svc-group">
              <p className="agent-menu-head">{t("就地换服务（对话不断）")}</p>
              <ul>
                {services.map((sv) => (
                  <li key={sv.providerId}>
                    <Button variant="ghost" size="menu-row"
                      role="menuitem"
                      aria-label={optionLabel(sv.name, sv.name === currentLabel)}
                      onClick={() => {
                        setOpen(false)
                        onSwitchService?.(sv.providerId)
                      }}
                    >
                      <ServiceMark provider={sv.providerId} label={sv.name} />
                      <span className="name">{sv.name}</span>
                      {sv.name === currentLabel ? <span className="hint">{t("当前")}</span> : null}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {/**
            * **这句是整个组件的要害。** 会话一旦建好就绑死了它的 agent，
            * 换只能新建。
            *
            * 措辞 2026-08-11 从「用哪个 agent」改成「用哪个 LLM」：
            * **DAWN 自己才是那个 agent**，人挑的是让哪个模型来跑它。
            */}
          <div className="new-group">
          <p className="agent-menu-head">{t("新建会话，用哪个 LLM：")}</p>
          {/**
            * **排法按类归拢、组内按字母，但不画组头**（2026-08-21 作者定的）。
            * 作者先说「太乱了，要分类」，看到组头之后改口：*「还是想以前一样，
            * 模型后面是类型，不用明确的搞出分类。」* 所以标记留在每一条后面
            * （2026-08-19 他要的），分类只体现在**顺序**上：API → ACP → CLI，组内字母序。
            */}
          <ul>
            {按类分组(agents, (id) => agentKind?.(id), (id) => (label ? label(id) : id))
              .flatMap((组) => 组.agentIds)
              .map((a) => (
                <li key={a}>
                  <Button variant="ghost" size="menu-row"
                    role="menuitem"
                    aria-label={optionLabel(label ? label(a) : a, a === current, agentKind?.(a))}
                    onClick={() => {
                      setOpen(false)
                      onPick(a)
                    }}
                  >
                    <ServiceMark label={label ? label(a) : a} />
                    <span className="name">{label ? label(a) : a}</span>
                    {/* **每一条都标出它是哪一路**（2026-08-19 作者要的）：挑之前才是需要知道的时候 */}
                    {(() => {
                      const k = agentKind?.(a)
                      return k ? <span className="kind">{KIND_LABEL[k]}</span> : null
                    })()}
                    {a === current ? <span className="hint">{t("当前")}</span> : null}
                  </Button>
                </li>
              ))}
          </ul>
          </div>
          {/**
            * **底一条把「这里没有我要的」接到「去哪加一个」**（2026-08-13）。
            * 与对话里那颗 `ModelPill` 底下那条是同一句话、同一个去处——
            * 一个需求在两个屏上不该有两种答案。
            */}
          {onConfigure ? (
            <div className="model-menu-foot">
              <Button
                variant="text"
                size="inline"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onConfigure()
                }}
              >
                {t("配置自定义模型")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** 模型选择器里的一条。**provider 仍要带着**——换模型的请求按它路由 */
export interface ModelChoice {
  /** native 才有；cli 会话没有 provider 这个概念 */
  provider?: string | undefined
  model: string
}

/**
 * 模型 pill（①-B″ · U2；2026-08-11 扩成跨服务）。
 *
 * ## 它和 agent pill 的区别，就是作者踩的那一脚
 *
 * *「同一个对话，比如 DeepSeek 的对话，我切换到 Kimi 的时候，直接就重新新建对话了。
 * 这不是我所期待的。一个对话之间，可以切换不同的 API。」*
 *
 * 他点的是 **agent pill**——那个菜单的语义确实是「新建会话，用：」。
 * 而**在同一段对话里换一家**这件事，运行时早就支持
 * （`setSessionModel` 收 provider + model，pi 的 `session.setModel()` 换的是
 * 下一轮用谁，上下文原样留在会话里）——**只是选择器没把别家摆出来**：
 * 它只列当前 provider 的模型，于是「换到 Kimi」在这里根本无从点起，
 * 人只能去点旁边那个会新建会话的。
 *
 * 所以现在这个菜单**按服务分组，列出全部配好的家**，点哪个都是就地换。
 * 那句「不会新建对话」也写在菜单里——**能力看不见等于不存在**。
 *
 * 「这一轮还没说完不许换」由运行时把门（它跟踪着 pending；
 * pi 自己的 `isStreaming` 在 prompt 开始前是 false，不可信——Spike E 查出来的）。
 * 这里把理由**提前显示出来**，而不是等人点了才报错。
 */
export type AcpModelCatalog = {
  configId: string
  current?: string | undefined
  models: readonly { id: string; name: string; description?: string | undefined }[]
}

/** 默认/自动是适配器的角色名，不冒充具体模型；同一具体名字只显示一次。 */
function acpMenuModels(catalog: AcpModelCatalog) {
  const models = new Map<string, { id: string; name: string }>()
  for (const model of catalog.models) {
    const name = 拆模型名(model.name, model.description).主
    if (/^(default(?:\s*\(.*\))?|auto)$/i.test(name.trim())) continue
    const old = models.get(name)
    if (!old || model.id === catalog.current) models.set(name, { id: model.id, name })
  }
  return [...models.values()]
}

export function ModelPill({
  choices,
  current,
  busy,
  onPick,
  serviceLabel,
  onConfigure,
  kind,
  label,
  agents,
  onPickAgent,
  currentAgentId,
  acpModelOption,
  onLoadAcpModels,
  onPickAcpModel,
}: {
  /** 能换到哪些。native 会话是「所有配好的服务 × 各自的模型」 */
  currentAgentId?: string | undefined
  acpModelOption?: 会话开关 | undefined
  onLoadAcpModels?: ((agentId: string) => Promise<AcpModelCatalog>) | undefined
  onPickAcpModel?: ((agentId: string, configId: string, value: string) => void) | undefined
  choices: readonly ModelChoice[]
  /** 当前这一轮用的是谁。**provider 也要**——两家可以有同名模型 */
  current: { provider?: string | undefined; model: string } | undefined
  /** agent 还在说话。**用我们自己的判定，不问 pi** */
  busy?: boolean | undefined
  onPick: (choice: ModelChoice) => void
  /** provider id → 该怎么称呼（`deepseek` → `DeepSeek`）。缺省时用 id */
  serviceLabel?: ((providerId: string) => string) | undefined
  /** 「配置自定义模型」通向哪。**不给就不画那一条**——不摆点了没反应的入口 */
  onConfigure?: (() => void) | undefined
  /**
   * 这段会话是哪一类。**只在不是内置时标出来**——
   * 它决定了能不能就地换服务、模型清单从哪来、「CLI 默认」是什么意思。
   */
  kind?: SessionSummary["kind"] | undefined
  label?: string | undefined
  /**
   * **ACP 适配器也列在这里**（2026-08-21，作者在服务器上建会话时报的）。
   *
   * 作者：*「我在点击服务器连接的时候，肯定是要点击新对话的，那么这个页面
   * 现在就应该保持不变，然后在选择模型的时候，就应该显示出有 claude-code-acp 才对。」*
   *
   * 此前远端路径上**没有任何一处能挑到 ACP agent**：点服务器直接拿第一个
   * 能上服务器的 agent 建会话，而这颗 pill 只列 API 模型——`remoteCapable`
   * 标记、后端的拒绝逻辑都对，只是没有门能走到它。
   *
   * 每个已配置适配器各自分组列出模型。模型 id 和配置项 id 都来自适配器，
   * 同一适配器就地换模型，跨运行时由 App 创建新会话。
   * `catalogKey` 是命令及参数的指纹，配置修改后使旧目录失效。
   */
  agents?: readonly { agentId: string; label: string; catalogKey?: string | undefined }[] | undefined
  onPickAgent?: ((agentId: string) => void) | undefined
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  type CatalogState = AcpModelCatalog | "loading" | { error: string }
  const [catalogs, setCatalogs] = useState<Record<string, { key: string; value: CatalogState }>>({})
  const configuredIds = JSON.stringify((agents ?? []).map((a) => [a.agentId, a.catalogKey ?? ""]))
  useEffect(() => {
    const keys = new Map((agents ?? []).map((a) => [a.agentId, a.catalogKey ?? ""]))
    setCatalogs((old) => Object.fromEntries(Object.entries(old).filter(([id, entry]) => keys.get(id) === entry.key)))
    let cancelled = false
    if (open && onLoadAcpModels) for (const agent of agents ?? []) {
      if (agent.agentId === currentAgentId && acpModelOption) continue
      const key = agent.catalogKey ?? ""
      const cached = catalogs[agent.agentId]
      if (cached?.key === key && cached.value !== "loading" && !("error" in cached.value)) continue
      const save = (value: CatalogState) => setCatalogs((old) => ({ ...old, [agent.agentId]: { key, value } }))
      save("loading")
      void onLoadAcpModels(agent.agentId).then(
        (catalog) => { if (!cancelled) save(catalog) },
        (error: unknown) => { if (!cancelled) save({ error: error instanceof Error ? error.message : String(error) }) },
      )
    }
    // 配置增删、命令修改或关掉菜单后，旧请求不能回填下一代目录。
    return () => { cancelled = true }
  }, [open, configuredIds, currentAgentId, Boolean(acpModelOption)])

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", away)
    return () => document.removeEventListener("pointerdown", away)
  }, [open])

  /**
   * **有清单就画得出来**，不要求知道「当前是哪个」。
   *
   * 2026-08-09 反转：原来是 `models.length === 0 || !current` 才画。
   * 那条件逼着配置去钉一个 `model`，而钉模型会**覆盖用户自己 CLI 的配置**。
   * 当前未知时如实标「CLI 默认」——**那是实情，不是缺陷**。
   */
  // 同一个菜单提供 API 模型和各个已配置 ACP 的模型。
  if (choices.length === 0 && !acpModelOption && !(agents?.length && (onPickAgent || onPickAcpModel))) return null
  const acp列表 = [...(agents ?? [])]
  if (agents === undefined && currentAgentId && acpModelOption && !acp列表.some((a) => a.agentId === currentAgentId)) {
    acp列表.push({ agentId: currentAgentId, label: currentAgentId })
  }

  const 同一条 = (c: ModelChoice) => c.model === current?.model && c.provider === current?.provider
  const 叫什么 = (p: string | undefined) => (p ? (serviceLabel?.(p) ?? p) : "CLI")
  const 当前ACP项 = acpModelOption?.options.find((o) => o.value === acpModelOption.current)
  const ACP当前名 = 当前ACP项 ? 拆模型名(当前ACP项.name, 当前ACP项.description).主 : undefined
  const 当前名 = kind === "acp"
    ? ACP当前名 && !/^(default(?:\s*\(.*\))?|auto)$/i.test(ACP当前名.trim()) ? ACP当前名 : label ?? "ACP"
    : current?.model ?? t("CLI 默认")

  /**
   * **按服务分组**（2026-08-12）。
   *
   * 合并成一颗 pill 之后，「哪家」不再由旁边那颗说了——它得在这个列表里说。
   * 分组标题是唯一说得出这件事的地方：`kimi-k3` 与 `deepseek-v4` 并排列着，
   * 不分组的话没人知道换过去意味着换了一家。
   *
   * **保持 `choices` 的原始顺序**，只是把同一家的收拢到一起：
   * 那个顺序是后端给的（配置里的顺序），重排等于替用户做决定。
   */
  const 分组: { provider: string | undefined; items: ModelChoice[] }[] = []
  for (const c of choices) {
    const 已有 = 分组.find((g) => g.provider === c.provider)
    if (已有) 已有.items.push(c)
    else 分组.push({ provider: c.provider, items: [c] })
  }

  return (
    <div className={`pill model-pill${kind === "acp" && acpModelOption ? " config-pill" : ""}`} data-config={kind === "acp" && acpModelOption ? "model" : undefined} ref={box}>
      {/**
        * **一颗 pill，不是两颗**（2026-08-12，作者指的那件）。
        *
        * 实测 WorkBuddy 的输入卡右下角只有一颗 `◐ Hy3 ⌃`；我们此前摊着
        * 「哪家」与「哪个模型」两颗，而**它们回答的是同一个问题**。
        *
        * 触发器上写模型名、前面一个服务标记：**哪家由那个标记说**，
        * 不再写两遍——两处一旦不同步就是互相打架的两句话。
        */}
      <Button
        variant="ghost"
        size="sm"
        className={`model-trigger${kind === "acp" && acpModelOption ? " sess-config-trigger" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tf("当前模型：{0}。点击切换", 当前名)}
        onClick={() => setOpen((v) => !v)}
      >
        <ServiceMark provider={current?.provider} label={叫什么(current?.provider)} />
        <span className="model-name">{当前名}</span>
        <三角图标 className={`model-caret${open ? " open" : ""}`} />
      </Button>

      {open ? (
        <div
          className={`model-menu${kind === "acp" && acpModelOption ? " sess-config-menu" : ""}`}
          role="menu"
          aria-label={t("切换模型")}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false)
          }}
        >
          {/**
            * **就地换，不新建对话**——这句话是 2026-08-11 那次改动的一半：
            * 作者原本以为换一家就得新建对话，因为唯一摆在眼前的入口是那个意思。
            */}
          {busy ? <p className="hint pad">{t("这一轮还没说完，先等它结束或中止")}</p> : null}
          <ul className="model-list">
            {分组.map((g) => (
              <li key={g.provider ?? "cli"} className="model-group">
                {/* **组头说的是「哪家」**：合并成一颗之后，这是唯一说得出它的地方 */}
                <p className="model-group-head">{叫什么(g.provider)}</p>
                <ul>
                  {g.items.map((c) => (
                    <li key={`${c.provider ?? ""}/${c.model}`}>
                      <Row
                        role="menuitem"
                        active={同一条(c)}
                        aria-disabled={Boolean(busy)}
                        onClick={() => {
                          if (busy) return
                          setOpen(false)
                          onPick(c)
                        }}
                      >
                        <ServiceMark provider={c.provider} label={叫什么(c.provider)} />
                        <span className="name">{c.model}</span>
                        {/**
                          * **当前那条打勾，且同时留一个字**——
                          * 「只用形状表达含义是不够的」，读屏拿不到一个 ✓ 的意思。
                          */}
                        {同一条(c) ? <span className="sr-only">{t("当前")}</span> : null}
                        {同一条(c) ? <勾图标 className="model-check" /> : null}
                      </Row>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            {acp列表.map((agent) => {
              const currentOption = agent.agentId === currentAgentId ? acpModelOption : undefined
              const catalog = currentOption
                ? { configId: currentOption.id, current: currentOption.current, models: currentOption.options.map((o) => ({ id: o.value, name: o.name, description: o.description })) }
                : catalogs[agent.agentId]?.key === (agent.catalogKey ?? "") ? catalogs[agent.agentId]?.value : undefined
              return (
                <li className="model-group" key={agent.agentId}>
                  <p className="model-group-head">{agent.agentId}</p>
                  <ul>
                    {!catalog && !onLoadAcpModels ? <li><Row role="menuitem" aria-disabled={Boolean(busy)} onClick={() => { if (!busy) { setOpen(false); onPickAgent?.(agent.agentId) } }}>{agent.label}</Row></li> :
                    !catalog || catalog === "loading" ? <li className="hint pad">{t("正在读取模型列表")}</li> :
                    "error" in catalog ? <li className="hint pad" role="status">{catalog.error}</li> :
                    acpMenuModels(catalog).length === 0 ? <li className="hint pad">{t("适配器未提供模型列表")}</li> : acpMenuModels(catalog).map((m) => {
                      const selected = agent.agentId === currentAgentId && m.id === catalog.current
                      const name = m.name
                      return <li key={m.id}>
                        <Row role={agent.agentId === currentAgentId ? "menuitemradio" : "menuitem"}
                          aria-checked={agent.agentId === currentAgentId ? selected : undefined}
                          active={selected} aria-disabled={Boolean(busy)}
                          onClick={() => { if (!busy) { setOpen(false); onPickAcpModel?.(agent.agentId, catalog.configId, m.id) } }}>
                          <span className="sess-config-opt-name">{name}</span>
                          {selected ? <勾图标 className="model-check" /> : null}
                        </Row>
                      </li>
                    })}
                  </ul>
                </li>
              )
            })}
          </ul>
          {/**
            * **配置自定义模型**（2026-08-12，学自 WorkBuddy 那个浮层的底一条）。
            *
            * 它把「这里没有我要的那个」接到「去哪加一个」——
            * 没有这一条，人只能自己想到去设置里翻。
            */}
          {onConfigure ? (
            <div className="model-menu-foot">
              <Row
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onConfigure()
                }}
              >
                <铅笔图标 className="row-icon" />
                <span className="name">{t("配置自定义模型")}</span>
              </Row>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 复制一段文本，**并且让人看见它复制成功了**（2026-08-11）。
 *
 * 作者：*「我的对话能否在对话里面一键复制？类似于 codex。」*
 *
 * 两条讲究：
 *   1. **要有反馈。** 点了之后什么都不变，人会怀疑自己没点上、然后再点几次。
 *      两秒的「已复制」是最小的那份诚实。
 *   2. **失败要出声。** 剪贴板可能被拒（没有焦点、被策略挡下）。
 *      那时说「复制不了」，而不是留一个假的「已复制」——
 *      后者会让人以为东西在手上，粘出来才发现是上一次的内容。
 */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [态, 设态] = useState<"闲" | "好了" | "不行">("闲")
  useEffect(() => {
    if (态 === "闲") return
    const 计时 = setTimeout(() => 设态("闲"), 2000)
    return () => clearTimeout(计时)
  }, [态])
  return (
    <Button
      variant="ghost"
      size="icon"
      className="copy-btn"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard
          .writeText(text)
          .then(() => 设态("好了"))
          .catch(() => 设态("不行"))
      }}
    >
      {/**
        * **成败用字说，静止态用图标。**
        * 「只用形状表达含义是不够的」——一个变了的图形说不清成没成，
        * 而下面那个 `.sr-only` 是给读屏的，眼睛也需要同样的信息。
        */}
      {/**
        * **按钮永远是图标，提示浮在旁边**（2026-08-14，作者定的形态）。
        *
        * 上一版是把图标换成「已复制」三个字——而按钮是按图标尺寸排的，
        * 内容盒只有 20px 而那三个字要 45.6px（实测），于是字**溢到按钮外面**，
        * 看起来像竖着排了一列。作者：*「实在是太丑陋了。」*
        *
        * 换成浮层之后**按钮宽度再也不变**，那个挤压问题从根上不存在了。
        */}
      <span aria-hidden="true">
        <复制图标 />
      </span>
      {态 !== "闲" ? (
        <span className={`copied-toast${态 === "不行" ? " bad" : ""}`} aria-hidden="true">
          {态 === "好了" ? t("已复制") : t("复制不了")}
        </span>
      ) : null}
      {/* 读屏要听得到结果，不能只有一个变了的图形 */}
      <span className="sr-only">{态 === "好了" ? t("已复制") : 态 === "不行" ? t("复制不了") : label}</span>
    </Button>
  )
}

/**
 * 「它在想什么」那一块（2026-08-12，形态学自 Hermes）。
 *
 * 思考过程：本地图标、活动状态、摘要与展开原文；标题不显示秒数。
 */
export function ThinkingBlock({ text, ms, active }: { text: string; ms?: number | undefined; active?: boolean }) {
  const [open, setOpen] = useState(false)
  const 在想 = active ?? (ms === undefined)
  const 摘要 = 思考段落摘要(text, !在想)

  return (
    <div className={`thought ${open ? "open" : ""}`}>
      <Button
        variant="ghost"
        size="inline"
        className="thought-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <BrainCircuitIcon active={在想} />
        <span className="thought-label">{t("思考过程")}</span>
        <三角图标 className={`caret${open ? " open" : ""}`} />
        {在想 ? <span className="sr-only">{t("正在思考")}</span> : null}
        {摘要 ? <span className="thought-preview-separator" aria-hidden="true">·</span> : null}
        {摘要 ? <span className={`thought-preview${在想 ? " sweeping" : ""}`}>{摘要}</span> : null}
      </Button>
      {open ? <div className="thought-body">{text}</div> : null}
    </div>
  )
}

/**
 * 「还在等」这条记号（2026-08-14 重做）。
 *
 * **它会走秒。** 作者：*「我也可以看到 模型思考 1s 2s --- 53s 的这种感觉。」*
 * 一个不动的转圈无法回答「它是慢，还是卡住了」——而那正是人盯着屏幕时
 * 唯一想知道的事。秒数从**按下发送**那一刻数起，不是从某个内部事件。
 *
 * 模型开始思考之后这条记号**不撤**，只是换句话说：
 * 思考块是过程不是结果，撤掉它等于宣布「好了」，而屏幕上还什么都没有。
 */
function 等着({ 从, 在想 }: { 从: number; 在想: boolean }) {
  const now = useTick(true)
  const 秒 = Math.max(0, Math.round((now - 从) / 1000))
  return (
    <div className="waiting">
      {/* `Loader` 的 label 是必填的：**说不出在等什么的加载指示等于没说** */}
      <Loader label={在想 ? t("模型正在思考") : t("正在等模型回话")} />
      {/* 等待模型的秒数保留；真实思考块的标题另用“深度思考” */}
      <span className="thought-secs">{秒}s</span>
    </div>
  )
}

/* ── 对话视图 ─────────────────────────────────────────────────────── */

export function ConversationView({
  analysisRoute,
  progressDock,
  onOpenRoute,
  onOpenWeb,
  artifacts,
  onOpenArtifact,
  chatFileActions,
  turnReview,
  loadLocalImage,
  loadGalleryRoots,
  onOpenSubagent,
  onExport,
  权限,
  引用文件,
  护粘贴,
  onOpenReference,
  processWorkspace,
  session,
  items: 传进来的items,
  acpAgents,
  onPickAgent,
  onLoadAcpModels,
  onPickAcpModel,
  agentLabel,
  services,
  currentServiceLabel,
  onSwitchService,
  switchProblem,
  待答权限,
  onAnswerPermission,
  onAnswerQuestion,
  onStepQuestion,
  会话开关们,
  onSetConfigOption,
  onToggleDock,
  onEnhance,
  onSuggestNextPrompt,
  onCancelEnhance,
  enhanceReason,
  dockOpen,
  models,
  model,
  onSend: onSendAction,
  onSelectionSideAsk,
  prepareMessage,
  scriptContext,
  followEditorRun,
  allowBotDispatch = false,
  onEcho,
  onPickModel,
  onAbort: onAbortAction,
  stoppedInputId,
  externalInputRunning,
  folderNotice,
  onResume,
  recovery,
  onEditQueue,
  搜索跳到,
  on跳空,
  on跳完,
  onQueueToDock,
  onNewSession,
  canRedirect,
  onBranch,
  onRewind,
  rewinding,
  queueLocked,
  onSetPlan: onSetPlanAction,
  onAnswerPlan,
  onCompact: onCompactAction,
  取上下文用量,
  disabled,
  readOnlyReason,
  terminalTrimmed,
  kernelInstanceId,
  currentKernels,
  workspace,
  onPickWorkspace,
  workspaceMenu,
  onSelectWorkspace,
  serviceLabel,
  onOpenSettings,
  待发: 传进来的待发,
  紧凑,
  坞头,
  headerTarget,
  headerHasTabs,
}: {
  /** 主对话标题进入应用顶栏，动作留在内容区；坞内会话头留在原位。 */
  headerTarget?: HTMLElement | null | undefined
  /** App顶栏已有同处页签时不再重复画单标题；页签DOM不随会话卸载。 */
  headerHasTabs?: boolean
  session: SessionSummary
  /** External stop acknowledgement for this slot's exact input, not a runtime state. */
  stoppedInputId?: string | undefined
  /** Live owner projection; restored automatic requests must not infer a running turn. */
  externalInputRunning?: boolean | undefined
  /** 待发单（侧边对话，2026-09-24）。**缺省 = 读主槽 `$待发`**——与 `items` 同一个套路 */
  待发?: readonly QueuedMessage[] | undefined
  /**
   * 坞里那一段（侧边对话 2026-09-24）。它管两件事：
   * - 文件拖放 / 粘贴按「落在坞格里的归坞里」分家（见下面 `归我`）；
   * - 标题不画 `h1.conv-title`，换成 `坞头.标题`——`.conv-title` 是「主区那段」的判据（e2e 夹具就等它），
   *   一页两个就指向两处。
   *
   * 轮次刻度尺**照画**（2026-09-25，作者：「做一个类似于主对话框的效果」）：窄到放不下时由 CSS 的容器查询收起，
   * 阈值与理由在 styles.css「坞里的对话」那一节。
   */
  紧凑?: boolean | undefined
  /**
   * 坞里那一段的头（2026-09-25）：与主区**同一条** `.conv-head`——标题 + 用量两行，右边是动作——
   * 而不是坞格自己再起一行标题（此前两行头：坞格一行「标题 · 换到主区 · ×」，下面对话自己一行用量）。
   * `标题` 顶替 `h1.conv-title` 那一格；`动作` 排在头的最右（「换到主区」与 ×，常驻）。
   */
  坞头?: { 标题: React.ReactNode; 动作: React.ReactNode; 注?: React.ReactNode } | undefined
  /** 这段会话的产物清单（2026-08-26）。**缺省 = 不画产物条**，两条一起给才画 */
  artifacts?: ArtifactList | undefined
  onOpenArtifact?: ((path: string) => void) | undefined
  chatFileActions?: ChatFileActions | undefined
  turnReview?: import("./turn-changes.js").TurnReview | undefined
  /** 案例卡片的封面源（7.34）：主进程从本机地址取图 → data URL；失败回 undefined */
  loadLocalImage?: ((url: string) => Promise<string | undefined>) | undefined
  /** 问一次「MCP 服务器名 → 图廊根地址」（案例卡片出现时才问）。只有 HTTP 接的那种有 */
  loadGalleryRoots?: (() => Promise<Record<string, string>>) | undefined
  /** 点子 agent 的 chip → 在坞里看它（2026-09-27）。交出的是子转录 id；不给就是老样子（点开看任务原文） */
  onOpenSubagent?: ((transcriptId: string) => void) | undefined
  /**
   * 这段对话的工作目录（T3-b）。**缺省 = 没设 = 这是一段普通对话**。
   *
   * 它来自**任务**，不是会话——会话总有一个目录（服务端给的 scratch），
   * 而那个目录是实现细节。摆出来只会让人看见一个自己从没选过的路径。
   */
  workspace?: string | undefined
  /** 去弹原生目录选择器（设一个 / 换一个）。**不给就不画那颗按钮** */
  onPickWorkspace?: (() => void) | undefined
  workspaceMenu?: WorkspaceMenuData | undefined
  onSelectWorkspace?: ((path: string | undefined) => void | Promise<void>) | undefined
  /** provider id → 该怎么称呼（`deepseek` → `DeepSeek`）。模型 pill 的分组标题用它 */
  serviceLabel?: ((providerId: string) => string) | undefined
  /** 「配置自定义模型」通向哪。**不给就不画那一条** */
  onOpenSettings?: (() => void) | undefined
  /**
   * 模型 pill 里那一组 ACP 适配器（2026-08-21）。**不是就地切换**——
   * agentId 建会话时绑死，点它由 App 决定另起一段还是顶替空会话。
   * 此前这儿有个 `agents` 参数，2026-08-12 把下组挪走之后就没人读它了——
   * 于是 T3「远端只列手能到服务器的」那条过滤实际上没有任何界面在显示。
   */
  acpAgents?: readonly { agentId: string; label: string; catalogKey?: string | undefined }[] | undefined
  onPickAgent?: ((agentId: string) => void) | undefined
  onLoadAcpModels?: ((agentId: string) => Promise<AcpModelCatalog>) | undefined
  onPickAcpModel?: ((agentId: string, configId: string, value: string) => void) | undefined
  /**
   * 能换到哪些模型。**2026-08-11 起跨服务**：native 会话拿到的是
   * 「所有配好的服务 × 各自的模型」，按服务分组。
   */
  models?: readonly ModelChoice[] | undefined
  /** 当前用的是谁。与 agent 不同，**它可以就地换**，而且可以换到另一家 */
  model?: { provider?: string | undefined; model: string } | undefined
  onPickModel?: ((choice: ModelChoice) => void) | undefined
  /**
   * 能就地换过去的服务，以及当前是哪家（2026-08-11）。
   * **只有 native 会话有**——shell 或 claude 会话没法半路变成 API 会话。
   */
  services?: readonly ServiceChoice[] | undefined
  currentServiceLabel?: string | undefined
  onSwitchService?: ((providerId: string) => void) | undefined
  /**
   * 上一次换模型／换服务**为什么没成**（2026-08-11）。
   *
   * 此前这类失败只进状态栏那一行 `hint`——人在 composer 上点了一下，
   * 屏幕最下面多了一行小字，**看上去就是「点了没反应」**。
   * 而作者报的正是这句话。失败要出现在**动作发生的地方**（规格 7.5）。
   */
  switchProblem?: string | undefined
  /**
   * agent 正在问「能不能」（A2，只有 acp 会有）。**缺省 = 没有人在问**。
   * 选项原样来自 agent——界面不编自己的一套。
   */
  待答权限?: { requestId: string; title: string; options: readonly { optionId: string; name: string; kind: string }[] } | undefined
  /** 回答那次询问。`optionId` 缺省 = 取消（与「拒绝」不是一回事） */
  onStepQuestion?: ((requestId: string, questionId: string, action: QuestionAction) => Promise<void>) | undefined
  onAnswerQuestion?: ((requestId: string, answer?: QuestionAnswer) => Promise<void>) | undefined
  onAnswerPermission?: ((requestId: string, optionId?: string) => void) | undefined
  /**
   * 这一段会话可以调的开关（A3，只有 acp 有）。
   * **agent 给什么就是什么**，我们不挑也不改名。
   */
  会话开关们?: readonly 会话开关[] | undefined
  onSetConfigOption?: ((configId: string, value: string) => void) | undefined
  /** 掀开／收起底部终端。**与命令面板里那条是同一个动作** */
  onToggleDock?: (() => void) | undefined
  /** 空框下一句建议，仅 API 会话；Tab 接受，不自动发送。 */
  onSuggestNextPrompt?: ((turnId: string) => Promise<{ text: string }>) | undefined
  /** 提示词增强（2026-08-21）。不给 = 这段会话做不了（ACP / CLI），那颗按钮不画 */
  onEnhance?: ((req: { text: string; mode: EnhanceMode; requestId: string }) => Promise<EnhanceOutcome>) | undefined
  onCancelEnhance?: ((requestId: string) => Promise<unknown>) | undefined
  /** 做不了增强时的理由（没 key 等）；给了就灰着显示，按钮本身常驻 */
  enhanceReason?: string | undefined
  dockOpen?: boolean | undefined
  /**
   * 这个会话的 agent 该怎么称呼（`ds-chat` → `DeepSeek`）。
   *
   * 作者：*「ds-chat 我感觉不如直接叫 DeepSeek。」*
   * **agent id 是配置里的键**，是我们的内部标识；名字该由服务自己给。
   * 缺省时退回 id——那至少是实话。
   */
  agentLabel?: ((agentId: string) => string) | undefined
  /**
   * transcript：对话、工具调用、系统提示。**按顺序渲染，不重排**。
   *
   * **不传就自己订阅 `$items`**（2026-09-22，`perf-render`）：应用里就是这么接的——
   * 订阅挪到这一层，壳（`App`）才不会跟着每一段字重渲染。组件测试可以直接传一份。
   */
  items?: readonly TranscriptItem[] | undefined
  /**
   * @param images 随这一轮送进模型的图片（协议 4.13）。
   *   两个来源：从磁盘挑的给 `path`，粘贴板里的给 `bytes`。
   *   **不给或空数组是同一个意思。**
   */
  /**
   * **返回一个 Promise 就能被等**（2026-08-13）。
   *
   * 之前它是 `void`：发失败时输入框已经清空、附件已经丢掉，
   * 而失败只在别处留下一条容易错过的提示——**人看见的是「什么都没发生」**。
   * 作者报的正是这个（*「粘贴一个图片……但是没有任何反应呢」*）。
   *
   * 能等，就能在失败时**把字和图原样还回去**，并且把原因摆在输入卡旁边。
   */
  /**
   * @param behavior 上一轮**还在跑**时这一条怎么进去（协议 8.0，2026-09-25）：
   *   `followUp` 排队（回车）、`redirect` 调整方向（Cmd/Ctrl+回车，只有 native）。不忙时不给。
   */
  progressDock?: React.ReactNode
  analysisRoute?: AnalysisRoute | undefined
  onOpenRoute?: (() => void) | undefined
  allowBotDispatch?: boolean | undefined
  /** Snapshot linked editor context before clear/echo/queue; a thrown error preserves input. */
  prepareMessage?: ((text: string) => string) | undefined
  onSelectionSideAsk?: ((quote: SelectionQuote) => void | Promise<void>) | undefined
  followEditorRun?: React.Ref<(redraw: boolean) => void>
  scriptContext?: React.ReactNode
  onSend: (
    text: string,
    images?: readonly 图片来源[],
    behavior?: "followUp" | "redirect",
    origin?: "composer",
  ) => void | Promise<void>
  /**
   * **人按下发送的那一帧先把这句画出来**（2026-09-29，A1，学自 dsh 的 `PendingSubmissionBubble`）。
   * 只在直接发送（不忙、不进待发条）时调；返回「撤掉它」，发送失败时调。真的那条落地时由槽自己顶掉它。
   * 不给 = 这类会话不回显（PTY：终端自己回显，后端也不推人话）。
   */
  onEcho?: ((text: string, images?: readonly string[]) => () => void) | undefined
  /** 中止当前回合。native 会话才有 */
  onAbort?: (() => void) | undefined
  folderNotice?: React.ReactNode
  onResume?: (() => void) | undefined
  recovery?: import("./state/session-recovery.js").SessionRecovery | undefined
  /** 待发单上那两颗：取回 / 调整方向（2026-09-25）。只有 native 有待发单 */
  onEditQueue?: ((id: string, action: "remove" | "redirect") => Promise<void>) | undefined
  /**
   * 从全文搜索点进来要跳到的那一处（会话全文搜索，2026-09-27）。**只给主区**——坞里那段对话不接跳转。
   * 目标不是这段会话的就不理。
   */
  搜索跳到?: 跳转目标 | undefined
  /** 等了 3 秒还没在转录里找到那一处时说一句（不假装跳到了） */
  on跳空?: ((说: string) => void) | undefined
  /**
   * 跳到了（滚到并描上，或逐帧找满 12 帧放弃）之后说一声（2026-09-28 评审）：App 据此把目标撤掉。
   * 不撤的话本组件按会话 key 重挂时 `已跳` 归零，离开再回来会被拽回旧的那一处
   */
  on跳完?: (() => void) | undefined
  /** 待发单上「到坞里问」（2026-09-25）：只有主区那段给；坞里那段本来就在坞里，不给 = 不画那颗 */
  onQueueToDock?: ((id: string) => Promise<void>) | undefined
  /** 待发条上另开一段会话；不给时不画入口 */
  onNewSession?: (() => Promise<void> | void) | undefined
  /** 这段会不会调整方向（只有 native）。不会的话 Cmd/Ctrl+回车与回车一样是排队，提示行也不提它 */
  canRedirect?: boolean | undefined
  /** 回到这句之前（2026-09-27）：只有 native 给。不给 = 每句下面都不画那颗 */
  onRewind?: ((turnId: string) => void) | undefined
  onBranch?: ((entryId: string) => void) | undefined
  /**
   * 这段正在回退（从预览到做完，App 按 `sessionId` 记着）。给了 true：每句下面那颗灰着，写「正在回退，等它做完」——
   * 第二下不该跑到后端去碰那句说**发送**的「正在回退，回退完再发」（审查 Important）。
   */
  rewinding?: boolean | undefined
  /**
   * 待发条的按钮从外面置灰（复审 m-C，2026-09-25）：Cmd/Ctrl+回车的调整方向那次请求还没回来时由 App 给 true。
   * 「停止」不受它管——调整方向正在进行时按停止是正当的（停止赢）。
   */
  queueLocked?: boolean | undefined
  /**
   * 先出方案开 / 关（2026-09-27）。**能等**：`/plan 问题` 要先切好开关再发那句。
   * 不给 = 这段会话没有先出方案开关（非 native，或 native 还没报上 `dawn.plan`），开关灰着。开没开读会话开关 `dawn.plan`。
   */
  onSetPlan?: ((on: boolean) => Promise<void>) | undefined
  /** 回答一版方案（`answerPlan`）。回存档路径；执行那句由这里走 `onSend` 发（它是人的一条发言） */
  onAnswerPlan?: ((planId: string, action: "approve" | "discard" | "execute" | "stop" | "finish", text?: string) => Promise<{ savedPath?: string; executionTeamId?:string }>) | undefined
  /**
   * 压缩这段的上下文（2026-09-27）。**只有 native 给**——`/compact`、仪表弹层「现在压缩」都走它。
   * 不给时 `/compact` 原样发出去（外部 agent 自己认这个命令），`/` 菜单里也不列那一条。
   */
  onCompact?: ((instructions?: string) => Promise<void>) | undefined
  /** 取这一段的上下文用量（2026-09-27）。只有 native 给；外部 agent 的仪表写「读不到」，不取 */
  取上下文用量?: (() => Promise<ContextUsage>) | undefined
  /** 导出这段对话为 markdown（codex-polish ④）。回落到哪了，好说给人 */
  onExport?: (() => Promise<{ path: string; turns: number }>) | undefined
  /** 输入卡上那颗权限（2026-08-23）：这一段的档、是否跟着默认、选了怎么办 */
  权限?: { 当前: 权限档; 跟随默认: boolean; onPick: (档: 权限档, 也作为默认: boolean) => void } | undefined
  /** `@` 引用工作区文件（2026-08-23，学自 dsh-at-file）：文件在哪、怎么取；点引用栏怎么开 */
  引用文件?: 引用文件源 | undefined
  护粘贴?: boolean | undefined
  onOpenReference?: ((path: string) => void) | undefined
  processWorkspace?: string | undefined
  disabled?: boolean | undefined
  readOnlyReason?: string | undefined
  /** 终端 scrollback 被裁过。**如实标注，但不是故障**——终端本就有限回滚 */
  terminalTrimmed?: boolean | undefined
  /**
   * **当前**内核实例（②-A · K5 · S13）。
   * 与每条输出自带的那个一比，就知道它是不是上一个内核算出来的。
   * **缺省 = 还没有内核，不做陈旧判断**——不猜。
   */
  kernelInstanceId?: string | undefined
  currentKernels?: readonly KernelState[] | undefined
  /** 消息里点到本机地址时交给它（批 2）。**动作的家在 `App.tsx`** */
  onOpenWeb?: ((url: string) => void) | undefined
}) {
  const onSend = useComposerCallback(onSendAction)
  const planAnswerOwner=useRef({owner:session.sessionId,generation:0,mounted:true})
  if(planAnswerOwner.current.owner!==session.sessionId){planAnswerOwner.current.owner=session.sessionId;planAnswerOwner.current.generation++}
  useEffect(()=>{planAnswerOwner.current.mounted=true;return()=>{planAnswerOwner.current.mounted=false;planAnswerOwner.current.generation++}},[])
  const onAbort = useComposerCallback(onAbortAction?()=>{planAnswerOwner.current.generation++;onAbortAction()}:undefined)
  const onSetPlan = useComposerCallback(onSetPlanAction)
  const onCompact = useComposerCallback(onCompactAction)
  // 附栏几行（2026-09-29，坞里的输入卡与主区同高，见 `footer-rows.ts`）：主区这张报、坞里那张读
  const 附栏ref = use报主区附栏行数(!紧凑)
  const 主区附栏行数 = useStore($主区附栏行数)
  const 订阅的items = useStore($items)
  const items = 传进来的items ?? 订阅的items
  const pendingQuestions = useMemo(() => items.filter((item) => item.type === "question").filter((item) => item.state === "pending"), [items])
  const questionTakeover = useQuestionTakeover(session.sessionId, pendingQuestions) && Boolean(onAnswerQuestion)
  useEffect(() => {
    for (const item of items) if (item.type === "question" && (item.state === "answered" || item.state === "cancelled")) clearQuestionDraft(session.sessionId, item.requestId)
  }, [items, session.sessionId])
  const workStepMode = useStore($workStepMode)
  const [轮次过程展开, 设轮次过程展开] = useState<Record<string, boolean>>({})
  useEffect(() => 设轮次过程展开({}), [session.sessionId])
  /**
   * 草稿按**会话**取，不是按组件。
   *
   * 切会话时这个组件不卸载（位置没变、实例复用），所以本地 `useState`
   * 会把 A 的半句话原样带到 B。作用域必须写在 key 里——见 state/view.ts。
   */
  const drafts = useStore($drafts)
  const plotAttachment = useStore($plotAttachments)[session.sessionId]
  const draft = drafts[session.sessionId] ?? ""

  /**
   * **自己说过的话**，给 ↑ / ↓ 翻（2026-08-11，作者提）。
   *
   * 直接从对话里数出来，**不另存一份**：另存的那份迟早会与对话对不上
   * （删了一条、换了会话、重启之后恢复出来的历史）。
   * 恢复出来的历史因此天然也能翻——它们本来就在这份 `items` 里。
   */
  const history = useMemo(
    () =>
      items
        .filter((x): x is Extract<TranscriptItem, { type: "turn" }> => x.type === "turn" && x.who === "user")
        .map((x) => splitPlot(x.text)?.instruction ?? splitLinkedScriptPrompt(x.text)?.instruction ?? originalQuestion(x.text))
        .filter((t) => t.trim()),
    [items],
  )
  /** 翻到第几条。**-1 = 没在翻**（手上是自己写的那半句） */
  const [位置, 设位置] = useState(-1)
  /**
   * 挑好还没发出去的图（协议 4.12，2026-08-13）。
   *
   * **不进 `$drafts`**：那份按会话分家的是文字。图片是「这一次要发的东西」，
   * 发出去就没了——它的生命周期比草稿短，混在一起只会让「切回来草稿还在、
   * 图却已经发过了」这种事变得可能。
   */
  const [待发图, 设待发图] = useState<待发的图[]>([])
  /**
   * 走「上传文件 / 数据」插过路径（2026-08-25 作者报的：只有图会让按钮变黑，文件不会）。
   * 它跟着草稿的生命周期走：发送时归零。**不去解析草稿文字**——插进去的是普通文本，
   * 人改没改、删没删，猜出来的判断只会更错。
   */
  const [附过文件, 设附过文件] = useState(false)
  /**
   * 粘贴 / 拖拽进来的**外部文件**（2026-08-25，学自 dsh-paste-input，解读见
   * `ccb_hive_code_learn/dsh-paste-input-解读.md`）：**只在内存排队，发送那一刻才落盘**
   * 进 `<工作区>/.dawn/attachments/…` 并以 `@相对路径` 进消息——×掉 chip = 磁盘无痕。
   * 拖拽的文件拿得到真实路径就记路径（落盘时主进程直接复制，字节不过 IPC）；
   * 剪贴板来的没有路径，握着 File 等发送时取字节。
   */
  const [待发文件, 设待发文件] = useState<排队的外部文件[]>([])
  const selectionQuotes = useStore($selectionQuotes)[session.sessionId] ?? []
  const quoteSourceJump = useStore($selectionQuoteJump)
  const failedDraft = useStore($failedDrafts)[session.sessionId]
  /** 点开看大图的那张（2026-08-25，学 Codex）；undefined = 没开 */
  const [看大图, 设看大图] = useState<待发的图 | undefined>(undefined)
  /** 引用高亮层要跟着 textarea 内部滚动（2026-08-25） */
  const [高亮滚, 设高亮滚] = useState(0)
  /** 收外部文件 = **替你敲一个 `@`**（2026-08-25 作者给了图）：插 `@令牌` 进草稿、引用栏出 chip；队列只管发送时怎么落盘 */
  const 草稿ref = useRef(draft)
  草稿ref.current = draft
  const 插令牌 = useCallback((令牌们: readonly string[]) => {
    if (令牌们.length === 0) return
    // 尾随一个空格：插完光标若正停在令牌末尾，会被 `在打艾特` 当成「正在打的 @」——菜单弹开、chip 不进栏（2026-08-25 作者截图）
    const 添 = 令牌们.map((t) => `@${t}`).join(" ") + " "
    const 前 = 草稿ref.current
    const 新 = 前 ? (/\s$/.test(前) ? `${前}${添}` : `${前} ${添}`) : 添
    setDraft(session.sessionId, 新)
    草稿ref.current = 新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.sessionId, setDraft])
  /**
   * Finder ⌘C 一个文件再粘贴，Chromium 的 `clipboardData.files` 常是**空的**——
   * 只给一段文本（文件名）和 `text/uri-list`（`file://` 地址）。不看后者的话，
   * 裸文件名会被当普通文本粘进草稿，模型再去找这个名字当然找不到（2026-08-25 作者撞的）。
   */
  const 收外部文件 = useCallback((files: readonly File[]) => {
    if (files.length === 0) return
    const 新的 = files.map((f) => {
      const p = window.dawn?.pathForFile?.(f) ?? ""
      return { 名: f.name || "未命名", 令牌: 可令牌名(f.name || "未命名"), 字节数: f.size, ...(p ? { 源路径: p } : { file: f }) }
    })
    设待发文件((前) => [...前, ...新的])
    插令牌(新的.map((x) => x.令牌))
  }, [插令牌])
  const 收源路径们 = useCallback((路径们: readonly string[]) => {
    const 新的 = 路径们.map((p) => {
      const 名 = p.split("/").pop() || "未命名"
      return { 名, 令牌: 可令牌名(名), 字节数: 0, 源路径: p }
    })
    设待发文件((前) => [...前, ...新的.filter((x) => !前.some((y) => y.源路径 === x.源路径))])
    插令牌(新的.map((x) => x.令牌))
  }, [插令牌])
  const 从uri单收 = useCallback((dt: DataTransfer | null): boolean => {
    const 列 = (dt?.getData("text/uri-list") ?? "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("file://"))
    if (列.length === 0) return false
    收源路径们(列.map((u) => decodeURIComponent(new URL(u).pathname)))
    return true
  }, [收源路径们])
  /** 最后一层（Finder 连 uri-list 都不给时）：问主进程要系统剪贴板里的文件路径 */
  const 从系统剪贴板收 = useCallback(() => {
    void window.dawn?.clipboardFiles?.().then((路径们) => {
      if (路径们 && 路径们.length > 0) 收源路径们(路径们)
    }).catch(() => {})
  }, [收源路径们])
  const 输入框 = useRef<HTMLTextAreaElement>(null)
  const [光标, 设光标] = useState(0)
  const { pasteFilename, pasteImageText } = useComposerPaste(session.sessionId, (value, caret) => {
    草稿ref.current = value
    setDraft(session.sessionId, value)
    设光标(caret)
  }, 收源路径们, 护粘贴 ?? 引用文件?.护粘贴 ?? true)
  /** 上一次发送为什么没成。**摆在输入卡旁边**，不是丢进某个角落的提示 */
  const [发送出错, 设发送出错] = useState<string | undefined>(undefined)
  const { receive, deferSend } = useComposerImages(session.sessionId, 输入框, 设待发图, 设发送出错)
  /** 整页拖拽（学它的 page-level drop）：图走「随轮送字节」的老路，其余进外部文件队列 */
  useEffect(() => {
    const onDragover = (e: DragEvent) => {
      if ([...(e.dataTransfer?.items ?? [])].some((it) => it.kind === "file")) e.preventDefault()
    }
    /**
     * **两段对话同时在屏上时，页面级的拖放 / 粘贴只归一段**（侧边对话，2026-09-24）：
     * 落在坞格（`.side-chat`）里的归坞里那段，其余归主区那段。不分的话一次拖放进两个输入框。
     */
    const 归我 = (e: Event) => (e.target instanceof Element && !!e.target.closest(".side-chat")) === !!紧凑
    const onDrop = (e: DragEvent) => {
      // 卡上已有自己的 onDrop（拖图那条老路）：它接住的（preventDefault 过）这里不再收，收两次 = 两个 chip
      if (e.defaultPrevented) return
      if (!归我(e)) return
      const files = droppedAttachments(e)
      if (files.length === 0) return
      const 图 = files.filter((f) => f.type.startsWith("image/"))
      const 其余 = files.filter((f) => !f.type.startsWith("image/"))
      if (图.length > 0 && session.kind === "native") {
        receive(图)
        收外部文件(其余)
      } else {
        // 非 native 会话收不下图片字节——图也按外部文件落盘走 @ 引用
        收外部文件(files)
      }
    }
    /**
     * 粘贴也在**页面级**听（2026-08-25 作者实测「粘贴没效果」——光标不在输入框里时，
     * 挂在 textarea 上的 onPaste 根本不会响；dsh-paste-input 原版就是 document 级）。
     * 输入框自己的 onPaste 先跑（React 在根上分发），接住文件会 preventDefault——这里看见就不再收。
     */
    const onPaste = (e: ClipboardEvent) => {
      // 输入卡里的粘贴归输入框自己的 onPaste 管（按**目标**分家，不按 defaultPrevented——
      // 测试造的事件常忘了 cancelable，preventDefault 会静默失效）
      if (e.defaultPrevented) return
      if (e.target instanceof Element && e.target.closest(".composer-box, input, textarea, [contenteditable=true]")) return
      if (!归我(e)) return
      const files = [...(e.clipboardData?.files ?? [])]
      if (files.length === 0) {
        if (从uri单收(e.clipboardData)) {
          e.preventDefault()
          return
        }
        // 光标不在输入框：文本本来也没处去，问一声系统剪贴板不亏
        从系统剪贴板收()
        return
      }
      e.preventDefault()
      const 图 = files.filter((f) => f.type.startsWith("image/"))
      if (图.length && 图.length === files.length) pasteImageText(输入框.current, e.clipboardData)
      const 其余 = files.filter((f) => !f.type.startsWith("image/"))
      if (图.length > 0 && session.kind === "native") {
        receive(图)
        收外部文件(其余)
      } else {
        收外部文件(files)
      }
    }
    document.addEventListener("dragover", onDragover)
    document.addEventListener("drop", onDrop)
    document.addEventListener("paste", onPaste)
    return () => {
      document.removeEventListener("dragover", onDragover)
      document.removeEventListener("drop", onDrop)
      document.removeEventListener("paste", onPaste)
    }
  }, [收外部文件, session.kind, 紧凑, pasteImageText, receive])
  /** 有东西正拖在这张卡上。**看得见才知道松手会发生什么** */
  const [拖着, 设拖着] = useState(false)
  /** 增强带了什么 / 为什么没带（不是错误，灰字） */
  const [增强说明, 设增强说明] = useState<string | undefined>(undefined)
  /**
   * **发出去过几次**——「优化输入」那颗按钮的撤回栈拿它当作用域（2026-09-08 作者报的）。
   *
   * 撤回栈属于**框里这一版草稿**：那句话发走之后，「撤回」不该还立在那儿，
   * 更不该把已经发走的那句话的上一版填回空框。作者的话：
   * *「对话提交上去了，竟然还[能]撤销，我撤销之后竟然还是原来的对话。」*
   */
  const [发过几次, 设发过几次] = useState(0)
  /**
   * 这一次提交要不要**调整方向**（2026-08-15 插队；2026-09-25 换成调整方向）。
   *
   * **用 ref 不用 state**：`requestSubmit()` 是同步的，提交处理器紧接着就跑，
   * 而 state 要等下一次渲染才更新——那时这一条早就发出去了。
   * 每次提交后清回 false：**默认是排队（回车），调整方向要按住 Cmd/Ctrl**——
   * 回车只是把话挂上去，打断 agent 手上这一步要是看清之后的主动选择。
   */
  const 调整ref = useRef(false)
  // hooks 不许条件调用：主槽照订，传了就用传进来的（坞里那段）
  const 主槽待发 = useStore($待发)
  const 待发 = 传进来的待发 ?? 主槽待发
  /**
   * **取回 / 停止时撤下来的图，这个框来领**（2026-09-23）。字走 `$drafts`（外面够得着），
   * 图是这里的本地状态（带名字与预览），只能由这里领走。
   */
  const 退回的图 = useStore($退回的图)[session.sessionId]
  useEffect(() => {
    if (!退回的图) return
    const 图 = 领退回的图(session.sessionId)
    if (图.length === 0) return
    设待发图((前) => [
      ...前,
      ...图.map((x): 待发的图 =>
        x.from === "path"
          ? { ...x, 名: 基名(x.path) }
          : { ...x, 名: "粘贴的图片", 预览: `data:${x.mimeType};base64,${x.data}` },
      ),
    ])
  }, [退回的图, session.sessionId])
  const 全部斜杠 = useStore($slashItems)
  // `/compact` 那一条只给能压的那段（native）；外部 agent 那边 `/compact` 原样发给它，不替它列
  const allowGoal = !!progressDock
  const 斜杠单 = useMemo(() => 按能压滤(全部斜杠, !!onCompact).filter(x =>
    (x.kind !== "bot" || allowBotDispatch) && (x.kind !== "command" || x.name !== "goal" || allowGoal)
  ), [全部斜杠, onCompact, allowBotDispatch, allowGoal])
  const [斜杠选中, 设斜杠选中] = useState(0)
  const [斜杠关了, 设斜杠关了] = useState(false)
  // `@` 菜单：光标位置由输入框报（onSelect），选中下标与 `/` 那份同理由输入框管
  const restoreFailures = useCallback(() => {
    if (输入框.current?.dataset.composing === 'true') return
    const returned = takeFailedDraft(session.sessionId)
    if (!returned) return
    设待发图(current => [...returned.images, ...current])
    设待发文件(current => [...returned.files, ...current])
    补预览(returned.images, 设待发图)
  }, [session.sessionId])
  useEffect(() => { if (failedDraft) restoreFailures() }, [failedDraft, restoreFailures])
  const [艾特选中, 设艾特选中] = useState(0)
  const [艾特关了, 设艾特关了] = useState(false)
  const 艾特位 = !艾特关了 && !disabled ? 在打艾特(draft, 光标) : undefined
  const 艾特态 = use艾特候选(艾特位?.query, 引用文件)
  const 写回 = (r: { draft: string; caret: number }) => {
    setDraft(session.sessionId, r.draft)
    设艾特选中(0)
    // 光标要落在令牌后面——等 React 把值写进去再挪
    requestAnimationFrame(() => {
      输入框.current?.setSelectionRange(r.caret, r.caret)
      设光标(r.caret)
    })
  }
  const 存草稿 = useRef("")
  // 换会话就归位——**在别人的历史里翻到一半，那个位置没有意义**
  useEffect(() => 设位置(-1), [session.sessionId])

  /**
   * **「发出去了，还没回来」那段的记号**（2026-08-13 重做，作者要的：
   * *「kimi 的回复其实略微有点儿慢，导致我以为是端口卡住了，
   * 你其实可以给我一个动态响应的图，让我知道这个对话是在的。」*）。
   *
   * ## 2026-08-10 做过一次，被撤掉了
   *
   * 那一版靠「最后一条是自己说的」判断——**而这个条件在回复到达之后
   * 仍然成立过一会儿**，症状是回来了那三个点还在转。
   * 「一个永远在转的记号比没有更糟」是本项目自己写下的话。
   *
   * ## 这一版换了判据：**有确定的起点，也有确定的终点**
   *
   * 起点是「我刚把一句话发出去」（那一刻只有这里知道）；
   * 终点是**「我发出去之后，又有新东西冒出来了」**——
   * 不管那是回复、是工具调用、还是一条 notice。
   *
   * 它不靠「最后一条是谁的」去推断，所以不会因为顺序或时序而挂住；
   * 而且**换会话时无条件清掉**——别人的历史里不该留着我的等待。
   */
  const [等回话, 设等回话] = useState<number | undefined>(undefined)
  /** 按下发送的那一刻。**秒数从这里数起**——人等的是从他按下开始的那段 */
  const [等回话时刻, 设等回话时刻] = useState(() => Date.now())
  /**
   * 人主动喊过停。**它挡住「从转录推导」那条**——
   * 停下来之后转录里最后一条仍是用户那句，不挡就会被重新推成「在等」。
   * 下一次发送时清掉。
   */
  const [喊停过, 设喊停过] = useState(false)
  useEffect(() => {
    设等回话(undefined)
    设喊停过(false)
  }, [session.sessionId])
  useEffect(() => {
    // **新东西冒出来了就收**：`发出去时的条数 + 我自己那一条` 之后再多，就是对面动了
    const 最后 = items[items.length - 1]
    if (最后?.type === "turn" && 最后.who === "user" && 最后.responseTiming?.endedAt !== undefined) {
      设等回话(undefined)
      return
    }
    if (externalInputRunning === false && 最后?.type === 'turn' && 最后.who === 'user' && 最后.text.startsWith(autoArrangementRequestPrefix)) {
      设等回话(undefined)
      return
    }
    if (stoppedInputId && items.findLast(i => i.type === 'turn' && i.who === 'user')?.id === stoppedInputId) {
      设等回话(undefined)
      return
    }
    /**
     * **从转录推导「在不在等」**（2026-08-14 作者报的）。
     *
     * 此前只有对话里那个输入框会 `设等回话`，而**第一句走的是空态那条路**
     * （`App.tsx` 的 `新建任务` → `writeToSession`），对话视图是随后才挂载的。
     * 于是第一句永远没有等待记号——作者：*「界面没有任何的变化，
     * 我甚至以为是对话死掉了。」*
     *
     * 更坏的是它还牵出第二个 bug：`busy` 也因此为假，
     * 发送按钮没变成停止，**人可以再发一次**，pi 当场回
     * `Agent is already processing`。**两个症状，同一个根。**
     *
     * 记一笔这种做法，只要多一条发送路径就会漏一次；而「最后一条是用户发言」
     * 是**转录自己说得出来的事实**，哪条路发的都算数。
     */
    // 会话已结束就不等了（2026-08-23 审查抓的：死会话以人的发言收尾会永远转「等回话」、发送键变「停止」）
    // 回显（A1）不算：它还没被后端收下——空态第一句的回显若被一份不带那句话的快照冲掉，「在等」就会永远挂着、发送键变「停止」
    const 转录在等 = 最后?.type === "turn" && 最后.who === "user" && !是回显(最后.id) && !disabled
    if (等回话 === undefined) {
      if (转录在等 && !喊停过) {
        设等回话(items.length - 1)
        设等回话时刻(Date.now())
      }
      return
    }
    /**
     * **等到「有东西可读」，不是「有新条目」**（2026-08-14 作者报的）。
     *
     * 上一版的判据是 `items.length > 等回话 + 1`——只要冒出**任何**新条目就撤销。
     * 而带思考的模型，第一个到达的往往是**思考块**，且它整块完成后才落地。
     * 于是屏幕上是这样：等待动画消失 → 弹出一行「53s 想了一下」→
     * 而真正的回答还没开始。作者的原话：
     * *「等待模型响应的动作结束之后，结果还没有映射完，我其实是在等待 DAWN 的回复。」*
     *
     * 现在只认**agent 说出了字**：思考块、工具调用都不算数——
     * 它们是过程，不是结果。
     *
     * **内核会话的「说出字了」是一条输出**（2026-08-15 实测补的）。
     *
     * 内核吐的是 `kernelOutput`，一条 `turn` 都不会有。于是上面那个判据
     * **永远为假**：`print('PROBE', 1+1)` 的结果早就显示在屏幕上了，
     * 那个「正在等模型回话」还在转——探针实测 `等待记号还在: 1`。
     * 而这个文件自己写过：**一个永远在转的记号比没有更糟**。
     *
     * 它同时是 `busy` 恒为真的来源。今天不显形只因为内核会话没有 `onAbort`，
     * 界面从不显示「停止」；但守卫只要挂在 `busy` 上就会误伤它——
     * 2026-08-15 已经当场误伤过一次，两条内核 e2e 全红。
     *
     * `status` 不进转录（它是执行状态不是输出），所以这里不必再筛一次：
     * **能进转录的每一条 `kernelOutput` 都是「有东西可读」**。
     */
    // 判据住在 `state/transcript.ts` 的 `有回音了`（2026-09-28 挪出去，好单测）
    if (有回音了(items, 等回话)) 设等回话(undefined)
  }, [items, 等回话, 喊停过, stoppedInputId, externalInputRunning])

  /**
   * agent 还在说话（最后一条 turn 未收尾），**或者刚发出去还没回音**。
   *
   * 两种都算「这一轮在跑」：停止按钮、模型菜单的禁用都据它——
   * 而**等回音的那段恰恰是最想按停止的时候**。
   */
  // 正在压缩也算（2026-09-27）：与 `$回合进行中` 同一个判据
  const 压缩中 = 在压缩(items)
  const 说着 = items.some((i) => i.type === "turn" && i.who === "agent" && !i.final) || 压缩中
  /**
   * 等待期间模型已经在思考了没有。
   *
   * **两件事合成一条指示**（2026-08-14 作者要的）：
   * *「等待模型响应 以及 模型思考过程，其实可以一起展示给我。」*
   * 分成两个记号的话，思考块一落地等待记号就该消失，而那正是
   * 「等待结束了、结果却还没出来」的来源。
   */
  const 正在想 =
    等回话 !== undefined &&
    items
      .slice(等回话)
      // **思考不是独立条目，它挂在 turn 上**（协议 `thinking` / `thinkingMs`）
      .some((i) => i.type === "turn" && i.who === "agent" && (i.thinking ?? "").length > 0)

  const 本轮提问 = items.findLast(item => item.type === "turn" && item.who === "user")
  const 后端计时中 = 本轮提问?.type === "turn" && 本轮提问.responseTiming !== undefined
    && 本轮提问.responseTiming.endedAt === undefined && stoppedInputId !== 本轮提问.id && !喊停过 && !disabled
  const busy = 说着 || 等回话 !== undefined || 后端计时中
  /**
   * 上下文仪表（2026-09-27，spec §2.1）。`压缩记号` 是字符串——`items` 每个字都换一次，而它只在压缩开始 / 收尾时变。
   */
  const 压缩记号 = useMemo(
    () => items.filter((i) => i.type === "compaction").map((i) => `${i.id}:${i.status}`).join(","),
    [items],
  )
  const 上下文 = use上下文用量(session.sessionId, 取上下文用量, busy, 压缩记号)
  const 仪表 = 读仪表(session.kind, 上下文.usage, 上下文.错)
  /**
   * 每条说完的 agent 发言提到的案例（2026-09-15）。**只随条目变**：流式时每个 token 都重渲染，
   * 而收案例要解析工具返回的 JSON——不记住的话一段长对话每个字都重解析一遍。
   */
  const 案例表 = useMemo(() => {
    const 表 = new Map<string, 本轮案例[]>()
    items.forEach((x, k) => {
      if (x.type !== "turn" || x.who !== "agent" || !x.final) return
      const 有 = 会话提到的案例(items, k, x.text)
      if (有.length > 0) 表.set(x.id, 有)
    })
    return 表
  }, [items])
  /**
   * **给行的回调，身份永远不变**（2026-09-22，`perf-render`）。
   *
   * 行包了 `memo`（写完的消息在流式期间不重渲染），而这里原先每次渲染都造新的箭头函数——
   * memo 等于没包。稳定的壳子调「此刻最新的那个」，所以不会拿着旧闭包去发旧会话的话。
   * 给不给（`undefined` 与否）照旧由调用点按当时的条件决定，那是行上按钮灰不灰的判据。
   */
  const 行回调最新 = useRef({
    nameOf: (_id: string): string | undefined => undefined,
    onPickCase: (_text: string) => {},
    onResend: (_text: string) => {},
    onBranch: (_id: string) => {},
    onRewind: (_id: string) => {},
    确保可见: (_id: string) => {},
    onOpenSubagent: (_toolCallId: string, _index: number) => {},
    onAnswerPlan: async (_planId: string, _action: "approve" | "discard" | "execute" | "stop" | "finish", _text?: string) => {},
  })
  行回调最新.current = {
    nameOf: (id) => services?.find((sv) => sv.providerId === id)?.name,
    onPickCase: (text) => {
      const 撤 = busy && onAbort ? undefined : onEcho?.(剥掉粘贴标记(text))
      void Promise.resolve(onSend(text)).catch((e: unknown) => {
        撤?.()
        设发送出错(e instanceof Error ? e.message : String(e))
      })
      设位置(-1)
    },
    onResend: (text) => {
      const instruction = splitPlot(text)?.instruction ?? splitLinkedScriptPrompt(text)?.instruction ?? originalQuestion(text)
      const restore = (error: unknown) => {
        退回输入框(session.sessionId, [{ text: instruction }])
        设发送出错(error instanceof Error ? error.message : String(error))
      }
      let prepared: string
      try { prepared = prepareMessage && !instruction.trimStart().startsWith("/") ? prepareMessage(instruction) : instruction }
      catch (error) { restore(error); return }
      // A historical edit is a new manual request: use the current draft for both echo and send.
      const 撤 = busy && onAbort ? undefined : onEcho?.(剥掉粘贴标记(originalQuestion(prepared)))
      void (async () => onSend(prepared))().catch((error: unknown) => { 撤?.(); restore(error) })
      设位置(-1)
    },
    onBranch: (id) => onBranch?.(id),
    onRewind: (id) => onRewind?.(id),
    onOpenSubagent: (toolCallId, index) => onOpenSubagent?.(子转录id(session.sessionId, toolCallId, index)),
    /**
     * 方案卡上的「照这个做 / 照改过的做 / 不做了」（2026-09-27）。批准之后**替人发那句执行话**——
     * 它是人的一条发言，与手打同一条路（`onSend`）；发不出去就放回输入框并出声，话不丢。
     * `answerPlan` 自己失败则原样抛回卡片，卡片上说原因（卡片不变、开关不动）。
     */
    onAnswerPlan: async (planId, action, text) => {
      if (!onAnswerPlan) return
      if(action==='stop')planAnswerOwner.current.generation++
      const owner=session.sessionId,generation=planAnswerOwner.current.generation
      const r = await onAnswerPlan(planId, action, text)
      if(!planAnswerOwner.current.mounted||planAnswerOwner.current.owner!==owner||planAnswerOwner.current.generation!==generation)return
      if(action==='approve'&&r.executionTeamId){await onAnswerPlan(planId,'execute');return}
      if (action !== "approve" || !r.savedPath) return
      const 话 = 执行那句(r.savedPath, text !== undefined)
      // 回显（A1）：替人发的这句也是人的一条发言，按下「照这个做」就先画出来
      const 撤 = busy && onAbort ? undefined : onEcho?.(话)
      try {
        await onSend(话)
      } catch (e) {
        撤?.()
        setDraft(session.sessionId, 话)
        设发送出错(e instanceof Error ? e.message : String(e))
      }
    },
    /** 刻度尺点了预算之外的那一轮：把预算放大到刚好含住它（多留 4 条余量），它才有得滚 */
    确保可见: (id) => {
      const 块序 = 块们.findIndex((块) => (块.kind === "group" ? 块.tools.some((t) => t.id === id) : 块.item.id === id))
      if (块序 < 0) return
      if (块序 < 起点) 设预算((旧) => Math.max(旧 ?? 0, 块们.length - 块序 + 4))
    },
  }
  const 行回调 = useMemo(
    () => ({
      nameOf: (id: string) => 行回调最新.current.nameOf(id),
      onPickCase: (text: string) => 行回调最新.current.onPickCase(text),
      onResend: (text: string) => 行回调最新.current.onResend(text),
      onBranch: (id: string) => 行回调最新.current.onBranch(id),
      onRewind: (id: string) => 行回调最新.current.onRewind(id),
      确保可见: (id: string) => 行回调最新.current.确保可见(id),
      onOpenSubagent: (toolCallId: string, index: number) => 行回调最新.current.onOpenSubagent(toolCallId, index),
      onAnswerPlan: (planId: string, action: "approve" | "discard" | "execute" | "stop" | "finish", text?: string) => 行回调最新.current.onAnswerPlan(planId, action, text),
    }),
    [],
  )
  /**
   * **只渲染最近这些条，更早的点一下才出来**（2026-09-22，`perf-render`，学自 Hermes
   * `thread/list.tsx:36-43` 的 render budget——它明说不用虚拟列表，理由是虚拟列表会跟贴底滚动打架，
   * 而我们 09-16 刚在贴底上踩过坑）。
   *
   * 量出来的账：改完重渲染之后，剩下的卡顿是浏览器给整页长文重算样式与布局，
   * 那部分只随**在 DOM 里的条数**涨。少放一点进 DOM 是最直接的一刀。
   *
   * 单位是「转录块」（一条发言 / 一次工具调用 / 一组折叠起来的工具），不是轮。
   */
  const [预算, 设预算] = useState<number>()
  // 换会话就回到默认：上一段翻开过多少，与这一段无关
  useEffect(() => 设预算(undefined), [session.sessionId])
  const 块们 = useMemo(() => 分组转录(items), [items])
  const 起点 = transcriptStart(块们, 预算)
  const 可见块 = 起点 > 0 ? 块们.slice(起点) : 块们
  const 可收过程 = useMemo(() => {
    // 回显只参与本帧展示，后端接收后由真实轮次接管计时和模型身份。
    const last = items.at(-1)
    if (session.kind === "native" && last?.type === "turn" && last.who === "user" &&
        是回显(last.id) && last.at !== undefined && !last.responseTiming) {
      const responseTiming = { startedAt: last.at, provider: model?.provider, model: model?.model }
      return responseProcesses([...items.slice(0, -1), { ...last, responseTiming }])
    }
    return responseProcesses(items)
  }, [items, session.kind, model?.provider, model?.model])
  const 当前过程计时 = 可收过程.at(-1)?.timing
  const 过程产物 = useMemo(() => {
    const output = new Map<string, NonNullable<ArtifactList["artifacts"]>[number][]>()
    for (const artifact of artifacts?.artifacts ?? []) {
      if (!artifact.bornToolCallId) continue
      const group = output.get(artifact.bornToolCallId) ?? []
      group.push(artifact)
      output.set(artifact.bornToolCallId, group)
    }
    return output
  }, [artifacts])
  const 块下标 = useMemo(() => {
    const out = new Map<string, number>()
    块们.forEach((block, index) => {
      if (block.kind === "group") block.tools.forEach((tool) => out.set(tool.id, index))
      else out.set(block.item.id, index)
    })
    return out
  }, [块们])
  // 若过程开头已在历史预算之外，就不收起其中任何部分，避免出现没有对应按钮的答案。
  const 可见过程 = useMemo(() => 可收过程.filter((group) => {
    const firstBlock = 块下标.get(items[group.beforeIndex]?.id ?? group.turnId)
    const answerBlock = 块下标.get(group.turnId)
    return firstBlock !== undefined && answerBlock !== undefined && firstBlock >= 起点 && answerBlock >= 起点
  }), [可收过程, 块下标, 起点, items])
  const 过程归属 = useMemo(() => {
    const out = new Map<string, string>()
    for (const group of 可见过程) for (const id of group.itemIds) out.set(id, group.turnId)
    return out
  }, [可见过程])
  const 思考归属 = useMemo(() => {
    const out = new Map<string, string>()
    for (const group of 可见过程) for (const id of group.thinkingTurnIds) out.set(id, group.turnId)
    return out
  }, [可见过程])
  const 过程标题在 = useMemo(() => {
    const out = new Map<number, (typeof 可见过程)[number]>()
    for (const group of 可见过程) {
      const index = 块下标.get(items[group.beforeIndex]?.id ?? group.turnId)
      if (index !== undefined) out.set(index, group)
    }
    return out
  }, [可见过程, 块下标, items])
  const 过程开着吗 = (turnId: string) => 轮次过程展开[turnId] ?? (workStepMode === "standard")
  /**
   * **从全文搜索点进来：找到那一条 → 放进预算 → 等它画出来 → 滚到中间并高亮**（会话全文搜索，2026-09-27，spec §7）。
   *
   * 旧对话的历史是订阅之后才异步到的，所以跟着 `items` 重试；从点下去那一刻（`起`）算，3 秒还找不到就出声一次。
   * 找的规则与后端同一份（`定位命中`：先 id，再第 nth 处）。放进预算走刻度尺那个 `确保可见`——它认得折起来的工具组。
   * `已跳` 记的是 `起`：同一个目标只跳一次，之后流式来的新条目不会把人拽回去。
   * 滚之前**逐帧找那个节点**（最多 12 帧）：放进预算、工具组展开、工具行展开是接连几次提交，两帧不一定够。
   */
  const 对话根 = useRef<HTMLDivElement>(null)
  const [会话搜索开, 设会话搜索开] = useState(false)
  const [会话搜索目标, 设会话搜索目标] = useState<跳转目标 | undefined>(undefined)
  const [会话搜索错误, 设会话搜索错误] = useState<string | undefined>(undefined)
  const 会话搜索按钮 = useRef<HTMLButtonElement>(null)
  const 会话搜索来源 = useRef<HTMLElement | null>(null)
  const [会话搜索聚焦, 设会话搜索聚焦] = useState(0)
  const 开会话搜索 = useCallback(() => {
    if (!对话根.current?.querySelector(".conversation-search")) 会话搜索来源.current = document.activeElement as HTMLElement | null
    设会话搜索开(true)
    设会话搜索聚焦(n => n + 1)
  }, [])
  const 会话搜索序 = useRef(0)
  const 跳会话命中 = useCallback((id: string, words: string[]) => {
    设会话搜索错误(undefined)
    if (!id) { 设会话搜索目标(undefined); 设搜索命中id(undefined); 清高亮(); return }
    会话搜索序.current = Math.max(Date.now(), 会话搜索序.current + 1)
    设会话搜索目标({ sessionId: session.sessionId, itemId: id, nth: 0, 词们: words, 起: 会话搜索序.current })
  }, [session.sessionId])
  const 关会话搜索 = useCallback(() => {
    设会话搜索开(false)
    设会话搜索目标(undefined)
    设搜索命中id(undefined)
    设会话搜索错误(undefined)
    清高亮()
    const origin = 会话搜索来源.current
    if (origin?.isConnected) origin.focus()
    else 会话搜索按钮.current?.focus()
  }, [])
  useEffect(() => {
    const find = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return
      const target = e.target instanceof HTMLElement ? e.target : document.activeElement as HTMLElement | null
      if (target?.closest('[role="dialog"], [role="menu"], .xterm, .term-host')) return
      const focusedConversation = target?.closest(".conversation")
      if (focusedConversation ? focusedConversation !== 对话根.current : 紧凑 || target?.closest(".right-dock, .settings-column, .dock")) return
      e.preventDefault()
      if (e.repeat) return
      if (会话搜索开) 关会话搜索()
      else 开会话搜索()
    }
    document.addEventListener("keydown", find)
    return () => document.removeEventListener("keydown", find)
  }, [会话搜索开, 关会话搜索, 开会话搜索, 紧凑, session.sessionId])
  useEffect(() => {
    设会话搜索开(false)
    设会话搜索目标(undefined)
  }, [session.sessionId, 搜索跳到])
  /**
   * 贴底滚动的把手（2026-09-28，Task 8 e2e 抓到的，计划「风险 2」）：跳之前先 `stopScroll()` 撒手。
   * 不撒手的话，正看着的这段（贴着底）里点一处预算之外的命中——放进预算让内容变长，库认为还「贴着底」，
   * 就把 `scrollIntoView` 滚上去的视野又拽回底部：`data-search-hit` 在，人却看不见它。
   */
  const 贴底 = useRef<StickToBottomContext>(null)
  // The preceding assistant message may still be shrinking when a redraw starts.
  // Follow the newly loaded plot once, unless the reader has taken control.
  const pendingPlot = useRef<AbortController | null>(null)
  useEffect(() => () => pendingPlot.current?.abort(), [session.sessionId])
  useImperativeHandle(followEditorRun, () => (redraw: boolean) => {
    pendingPlot.current?.abort()
    void 贴底.current?.scrollToBottom({ animation: 'instant' })
    const root = 对话根.current
    if (!redraw || !root) return
    const controller = new AbortController()
    pendingPlot.current = controller
    const stop = () => controller.abort()
    const options = { capture: true, signal: controller.signal }
    const timer = window.setTimeout(stop, 5000)
    controller.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true })
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) root.addEventListener(event, stop, options)
    root.addEventListener('load', event => {
      const img = event.target
      if (!(img instanceof HTMLImageElement) || !img.matches('.science-output .kout-img') ||
          img !== Array.from(root.querySelectorAll('.science-output .kout-img')).at(-1)) return
      stop()
      void 贴底.current?.scrollToBottom({ animation: 'instant' })
    }, options)
  }, [])
  // The scrolling layer reserves symmetric classic-scrollbar gutters. Match
  // the main composer to its actual content width, including when the OS
  // switches between overlay and classic scrollbars. No per-token rerender.
  useLayoutEffect(() => {
    const root = 对话根.current
    const scroll = root?.querySelector<HTMLElement>(".turns > div")
    if (!root || !scroll || 紧凑) return
    const update = () => root.style.setProperty("--dawn-thread-scroll-gutter", `${(scroll.offsetWidth - scroll.clientWidth) / 2}px`)
    const observer = new ResizeObserver(update)
    observer.observe(scroll, { box: "content-box" })
    update()
    return () => { observer.disconnect(); root.style.removeProperty("--dawn-thread-scroll-gutter") }
  }, [session.sessionId, 紧凑])
  const [搜索命中id, 设搜索命中id] = useState<string | undefined>(undefined)
  const 已跳 = useRef<number | undefined>(undefined)
  /** 读最新的：它变了不该让跳转那条 effect 重跑 */
  const on跳完Ref = useRef(on跳完)
  on跳完Ref.current = on跳完
  useEffect(() => {
    设搜索命中id(undefined)
    清高亮()
  }, [session.sessionId])
  useEffect(() => {
    const 目标 = 会话搜索目标 ?? 搜索跳到
    if (!目标 || 目标.sessionId !== session.sessionId || 已跳.current === 目标.起) return
    const id = 定位命中(items, 目标)
    if (id) {
      设搜索命中id(id)
      贴底.current?.stopScroll()
      行回调最新.current.确保可见(id)
      // 命中折叠过程内的工具/消息时，先打开所属过程，再由行/工具组展开命中。
      const owner = 可收过程.find(group => group.itemIds.includes(id))
      if (owner) 设轮次过程展开(old => ({ ...old, [owner.turnId]: true }))
      let 剩 = 12
      let frame = 0
      const 试 = () => {
        贴底.current?.stopScroll()
        const found = 滚到并高亮(对话根.current, id, 目标.词们)
        if (found || --剩 <= 0) {
          已跳.current = 目标.起
          if (!found) {
            const message = t("未能定位匹配内容，请重试")
            if (会话搜索目标) 设会话搜索错误(message)
            else on跳空?.(message)
          }
          if (!会话搜索目标) on跳完Ref.current?.()
          return
        }
        frame = requestAnimationFrame(试)
      }
      frame = requestAnimationFrame(试)
      return () => cancelAnimationFrame(frame)
    }
    const 限 = setTimeout(
      () => {
        if (已跳.current === 目标.起) return
        已跳.current = 目标.起
        on跳空?.(t("打开了，但在这段对话里没找到那一处——这段对话在搜过之后可能变了，或没能续上"))
      },
      Math.max(0, 目标.起 + 3_000 - Date.now()),
    )
    return () => clearTimeout(限)
  }, [搜索跳到, 会话搜索目标, items, session.sessionId, on跳空, 可收过程])
  useEffect(() => {
    const quote = quoteSourceJump?.quote
    if (selectionQuoteSourceHandled(quoteSourceJump)) return
    if (!quote || quote.source.kind !== "conversation" || quote.source.sessionId !== session.sessionId || !quote.source.itemId) return
    const id = quote.source.itemId
    设搜索命中id(id)
    行回调最新.current.确保可见(id)
    const owner = 可收过程.find(group => group.itemIds.includes(id) || group.thinkingTurnIds.includes(id))
    if (owner) 设轮次过程展开(old => ({...old, [owner.turnId]: true}))
    let remaining = 20, frame = 0
    const locate = () => {
      const root = 对话根.current
      const thought = Array.from(root?.querySelectorAll<HTMLElement>('[data-source-turn-id]') ?? []).find(el => el.dataset.sourceTurnId === id && el.textContent?.includes(quote.text))
      if (thought) {
        if (thought instanceof HTMLDetailsElement) thought.open = true
        thought.scrollIntoView?.({block:"center"}); thought.dataset.searchHit = "true"
        setTimeout(() => { delete thought.dataset.searchHit }, 2400)
      } else if (!滚到并高亮(root, id, [quote.text.trim().slice(0, 80).toLowerCase()])) {
        if (--remaining > 0) { frame = requestAnimationFrame(locate); return }
        设发送出错(t("无法定位这段引用，原内容可能已不在当前记录中"))
      }
      acknowledgeSelectionQuoteSource(quoteSourceJump)
      贴底.current?.stopScroll()
    }
    frame = requestAnimationFrame(locate)
    return () => cancelAnimationFrame(frame)
  }, [quoteSourceJump, session.sessionId, 可收过程])
  /**
   * 框里有没有东西可发。**只有图也算**（协议 4.12）：
   * 「看看这张图」这种意图人常常懒得打字。
   */
  const 有东西要发 = !!plotAttachment || draft.trim().length > 0 || 待发图.length > 0 || selectionQuotes.length > 0
  const lastTurn = items.findLast(i => i.type === "turn")
  // 方案卡已有明确的下一步，等待用户决定时不额外请求下一句建议。
  const pendingPlan = useMemo(() => items.some(i => i.type === "plan" && i.status === "proposed"), [items])
  const suggestionTurnId = lastTurn?.type === "turn" && lastTurn.who === "agent" && lastTurn.final ? lastTurn.id : ""
  const nextPrompt = useNextPrompt(
    `${session.sessionId}:${suggestionTurnId}:${model?.provider ?? ""}:${model?.model ?? ""}`,
    session.kind === "native" && !busy && !disabled && !pendingPlan && pendingQuestions.length === 0 && !待答权限 && !plotAttachment && draft === "" && 待发图.length === 0 && 待发文件.length === 0,
    onSuggestNextPrompt,
    suggestionTurnId,
  )

  const [导出中, 设导出中] = useState(false)
  const [导出说, 设导出说] = useState<导出提示态 | undefined>(undefined)

  /**
   * **模型与推理强度从会话开关里挑出来，钉到顶行**（2026-08-27，作者 #3/#4）。
   * 它们不再随其余 ACP 开关掉进底部那颗菜单（那颗挨着权限）。
   */
  const 模型选项 = 会话开关们?.find((o) => o.category === "model")
  const 推理选项 = 会话开关们?.find((o) => o.category === "thought_level")
  const 仅讨论 = session.kind === "native" && 会话开关们?.some(o => o.id === "dawn.discussion" && o.current === "1")
  const 其他开关 = 会话开关们?.filter(o => (session.kind !== "native" || o.id !== "dawn.discussion") && !["mode", "model", "thought_level", "plan"].includes(o.category ?? ""))
  /**
   * 先出方案（2026-09-27，D7）：开关是会话开关 `dawn.plan`（只有 native 有）。内核 / 终端不画（与上下文仪表同一个判据）；
   * 别的外部 agent 照画、灰着、旁边写原因。
   */
  const 方案开关 = 会话开关们?.find((o) => o.id === "dawn.plan")
  const 方案开着 = 方案开关?.current === "1"
  const 画方案开关 = session.kind !== "kernel" && session.kind !== "pty"
  /**
   * native 但还没报上 `dawn.plan`（会话开关还在路上）：同样灰着、同样**写出原因**（D7：灰着就要看得见为什么），
   * 用的是 ⌘K 那一条同一句话。
   */
  const 方案不能 =
    session.kind !== "native"
      ? t("这个 agent 不归 DAWN 管工具，先出方案用不了")
      : !方案开关
        ? t("这段会话还没准备好先出方案，稍等再试")
        : undefined

  const 导出对话 = () => {
    if (!onExport || 导出中) return
    设导出中(true)
    onExport()
      .then((r) => 设导出说((旧) => ({ text: tf("已导出 {0} 轮到 {1}", r.turns, r.path), bad: false, nonce: (旧?.nonce ?? 0) + 1 })))
      .catch((e: unknown) =>
        设导出说((旧) => ({ text: tf("导不了：{0}", e instanceof Error ? e.message : String(e)), bad: true, nonce: (旧?.nonce ?? 0) + 1 })),
      )
      .finally(() => 设导出中(false))
  }

  const 主顶栏 = !紧凑 ? headerTarget : undefined
  const 会话头 = (
      <header className={主顶栏 ? "conv-head conv-head-topbar" : "conv-head"}>
        {/* 会话标题：**人一进来最想知道的是「我在哪段对话里」** */}
        {/* 主区标题进入顶栏，坞内保留本地会话头；累计用量在输入卡下方。 */}
        {!(主顶栏 && headerHasTabs) ? <div className="conv-head-text">
          {紧凑 ? 坞头?.标题 : <>
            {主顶栏 ? workspace || session.remote ? <文件夹描边图标 className="conv-title-icon" /> : <对话描边图标 className="conv-title-icon" /> : null}
            <h1 className="conv-title" title={session.title ?? t("新对话")}>{session.title ?? t("新对话")}</h1>
          </>}
        </div> : null}
        {scriptContext}
        {!主顶栏 ? <Button ref={会话搜索按钮} variant="ghost" size="sm" className="conv-search-toggle" aria-label={t("查找内容")}
            aria-expanded={会话搜索开} onClick={() => 会话搜索开 ? 关会话搜索() : 开会话搜索()}>{t("查找内容")}</Button> : null}
        {/**
          * **不是内置那条时说一声**（2026-08-12）。
          *
          * 「这段会话是外部 CLI / 终端 / 内核，还是内置 API」——
          * 它决定了能不能就地换服务、模型清单从哪来、「CLI 默认」是什么意思。
          *
          * 摆在**对话头上**而不是模型 pill 上：它是**这段会话的属性**，
          * 与「现在用哪个模型」不是一回事；而且模型清单为空时那颗 pill
          * 整个不画，挂在它上面等于「有时说有时不说」。
          *
          * **只在非内置时出现**：内置是常态，常态不占位。
          */}
        {session.kind !== "native" ? (
          <>
            {/**
              * **是哪个 agent 也要说**（2026-08-12）。
              *
              * 对外部 CLI / 终端 / 内核这几类，「claude」还是「codex」
              * 决定了对话里发生什么——而它们**没有 provider**，
              * 模型 pill 上那个服务标记说不出来。
              *
              * 而且这一条守着一个更要紧的不变式：**显示的东西跟着
              * 当前这段会话走，不是某个全局值**——并排开两段对话时，
              * 各自显示各自的（`session-rehome` 那条用例盯的就是它）。
              */}
            <span className="conv-agent">
              {agentLabel ? agentLabel(session.agentId) : session.agentId}
            </span>
            <span className="kind">{KIND_LABEL[session.kind]}</span>
          </>
        ) : null}
        {/**
         * **这一整段对话花了多少**（2026-08-12，作者要的）。
         *
         * 他先问每一轮那个「共 N」是什么意思，然后说：*「其实我想展示的是
         * 某次对话，我们消耗了多少 token。」* ——那才是要对的账。
         *
         * **三项分开列，不合成一个数**：合成需要先确定「`输入` 里是否已经
         * 含了 `缓存`」——各家口径不同，我还没验过。
         * **一个口径不明的合计，比没有合计更容易让人算错账。**
         */}
        {!主顶栏 && onExport && items.some((x) => x.type === "turn") ? (
          /* 浮出提示锚在按钮上（2026-08-27）：此前是一个 span 钉在按钮后面，作者要它浮出来、显示一会儿再淡去 */
          <span className="export-anchor">
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("导出对话")}
              className="conv-export"
              disabled={导出中}
              onClick={导出对话}
            >
              {t("导出对话")}
            </Button>
            {导出说 ? <导出提示 {...导出说} onDone={() => 设导出说(undefined)} /> : null}
          </span>
        ) : null}
        {/**
         * **这段对话的手在哪台机器的哪个目录**（②-B · R4′）。
         *
         * 它不是装饰，是这条线上唯一的防线：
         * *你以为在 A 目录、实际在 B 目录，然后说一句「把这里的文件都删了」。*
         * 所以它常驻在头上，而不是藏在某个面板里。
         */}
        {session.remote ? (
          <span className="conv-remote" title={`${session.remote.label}:${session.remote.cwd}`}>
            <span className="conv-remote-host">{session.remote.label}</span>
            <span className="conv-remote-cwd">{短路径(session.remote.cwd)}</span>
          </span>
        ) : null}
        {/**
         * **顶栏左边是这段对话的名字**（2026-08-12，学自 WorkBuddy）。
         *
         * 此前这里挂的是一个 `alive` —— **那是给开发者看的状态字**，
         * 不该出现在成品里；而人一进来最想知道的是「我在哪段对话里」。
         *
         * **只在不正常时才说状态**：活着是常态，把常态写在屏幕上等于噪声；
         * 而「已结束」是必须说的（规格 7.5：失败与终止不许静默）。
         */}
        {session.state === "alive" || folderNotice ? null : (
          <span className={`state ${session.state}`}>
            {session.state === "exited" ? "已结束" : session.state}
          </span>
        )}
        {/**
          * **「停止」搬到了输入卡上那颗按钮里**（2026-08-13）。
          *
          * 它此前在这儿——而人正盯着输入框等回答，
          * 中止的入口离他的手有半个屏幕。作者的原话是
          * *「我没有看到哪里结束或者中止」*。
          *
          * 不两处都留：**一个动作一个家**。
          */}
        {坞头?.动作}
      </header>
  )

  return (
    <div className="conversation" ref={对话根} data-quote-session-id={session.sessionId}>
      <ButtonHintLayer root={对话根} className="conversation" />
      {!disabled ? <SelectionActions root={对话根} sessionId={session.sessionId} onAdd={quote => { addSelectionQuote(session.sessionId, quote); 对话根.current?.querySelector<HTMLTextAreaElement>("textarea.composer-field")?.focus() }} onSideAsk={onSelectionSideAsk} /> : null}
      {/* agent 名与 kind 已经搬到 composer 的 pill 里——**一个事实只显示一次**。
          这里留下的是会话生死与中止入口，它们属于顶部 */}
      {主顶栏 ? createPortal(会话头, 主顶栏) : 会话头}
      {主顶栏 ? <div className="conversation-toolbar" role="toolbar" aria-label={t("会话工具栏")}>
        <span className="export-anchor"><ConversationActions key={session.sessionId} title={session.title ?? t("新对话")} triggerRef={会话搜索按钮} onFind={开会话搜索}
          onExport={onExport && items.some(x => x.type === "turn") ? 导出对话 : undefined} exporting={导出中} />
          {导出说 ? <导出提示 {...导出说} onDone={() => 设导出说(undefined)} /> : null}</span>
      </div> : null}
      {会话搜索开 ? <ConversationSearch key={session.sessionId} items={items} focusSignal={会话搜索聚焦} onJump={跳会话命中} onClose={关会话搜索} /> : null}
      {会话搜索开 && 会话搜索错误 ? <p className="hint" role="alert">{会话搜索错误}</p> : null}
      {坞头?.注}
      {analysisRoute && onOpenRoute ? <AnalysisRouteSummary route={analysisRoute} onOpen={onOpenRoute} /> : null}

      {/**
       * 贴底滚动交给 `use-stick-to-bottom`。
       *
       * 此前是手写的 `scrollIntoView()`，它有个硬毛病：**只要有新内容就往下拽**——
       * 用户往上翻去看前面说了什么，下一个 token 到达时又被弹回底部。
       * 这个库的行为是：贴在底部时才跟随，**一旦用户主动上滚就撒手**。
       */}
      {/* 轮次导航（2026-08-22，学自 dsh-codex-ui）：左缘一条刻度尺，一刻一轮你说的话 */}
      {/* 坞里也画（2026-09-25）；坞窄到放不下时 CSS 收起它，见 styles.css「坞里的对话」 */}
      <TurnNavigator items={items} 确保可见={行回调.确保可见} />
      <ChatResultFiles actions={chatFileActions}>
      <StickToBottom className="turns" resize="smooth" initial="smooth" contextRef={贴底}>
        {/**
          * **宽度上限挂在这一层，不挂在 `.turn` 上**（2026-08-13，作者提：
          * *「会话里面会有 Linux 的命令……其长度应该和真实回复的内容的宽度保持一致」*）。
          *
          * 他说的是事实：`.tool` / `.caveat` / 子 agent 那几行**根本不在 `.turn` 里**，
          * 它们是这一层的直接子节点。上限只写在 `.turn` 上，于是
          * **只有发言被管住了**，命令行一路铺到窗口右缘。
          *
          * 挂在这里之后，**现在与将来的每一种行都自动被管住**——
          * 而写在 `.turn` 上是「每加一种行就得记得再写一遍」，
          * 那种规则迟早会漏，这一次就是。
          */}
        <StickToBottom.Content className="turns-inner" onPointerDownCapture={event=>{
          if((event.target as Element).closest(".conversation-script")) 贴底.current?.stopScroll()
        }}>
          {terminalTrimmed ? <p className="hint">{t("终端只保留最近的输出，更早的已滚出缓冲")}</p> : null}
          {/**
            * **更早的那些没有渲染，这件事必须写在屏幕上**（2026-09-22）。
            * 看不见的能力等于不存在，看不见的**缺席**更糟：人会以为前面的话丢了。
            * 常驻一行，不是悬停才出现。
            */}
          {起点 > 0 ? (
            <div className="earlier-bar">
              <span className="hint">{tf("更早的 {0} 条没有显示", 起点)}</span>
              <Button variant="ghost" size="sm" onClick={() => 设预算((旧) => (旧 ?? 可见块.length) + 默认转录预算)}>
                {tf("显示更早的 {0} 条", Math.min(起点, 默认转录预算))}
              </Button>
              {起点 > 默认转录预算 ? (
                <Button variant="ghost" size="sm" onClick={() => 设预算(块们.length)}>
                  {t("全部显示")}
                </Button>
              ) : null}
            </div>
          ) : null}
          {items.length === 0 ? (
            <p className="empty">{t("还没有对话")}</p>
          ) : (
            /**
             * **连续两条以上的工具调用折成一行**（2026-09-15，`tool-group.ts`）。
             * 分组只在渲染这一层做：条目本身、产物下标、事件流一概不动。
             */
            可见块.map((块, visibleIndex) => {
              const absoluteIndex = 起点 + visibleIndex
              const previous = 可见块[visibleIndex - 1]
              const priorOutput = previous?.kind === "item" && previous.item.type === "kernelOutput"
                ? previous.item : undefined
              const process = 过程标题在.get(absoluteIndex)
              const open = process ? 过程开着吗(process.turnId) : false
              const header = process ? <>
                <ResponseIdentity provider={process.provider} label={process.provider ? (行回调.nameOf?.(process.provider) ?? process.provider) : agentLabel ? agentLabel(session.agentId) : session.agentId} model={process.model}/>
                <ResponseProcessView key={`${session.sessionId}:${process.turnId}`} process={process} open={open}
                  defaultPhaseOpen={workStepMode === "standard"} revealEntryId={搜索命中id}
                  workspace={session.remote?.cwd ?? processWorkspace ?? workspace}
                  waitingForPermission={process.latest && Boolean(待答权限)}
                  stopped={process.latest && (喊停过 || stoppedInputId === process.turnId)}
                  onToggle={() => 设轮次过程展开(old => ({ ...old, [process.turnId]: !open }))}
                  renderProgress={(id, text) => {
                    // 工具前的说明移入执行过程后，本机地址仍应支持原来的打开方式。
                    const url = onOpenWeb && 头一条网址(text)
                    return url && onOpenWeb ? <>
                      <AgentMarkdown sourceId={id} text={text} streaming={false} onOpenLocal={onOpenWeb} />
                      <网页卡 url={url} onHere={onOpenWeb} onSystem={openSystemWeb} />
                    </> : text
                  }}
                  renderTool={tool => {
                    const file = onOpenReference ? processToolFile(tool, session.remote?.cwd ?? processWorkspace ?? workspace) : undefined
                    const outputs = 过程产物.get(tool.id)
                    const purpose = processToolPurpose(tool)
                    return <ToolRow item={tool} 在组里 展开={搜索命中id === tool.id}
                      summary={{
                        label: tool.name === "skill_read" && tool.skillRead ? t("技能说明") : responseToolLabel(tool.name),
                        detail: purpose ?? (file ? "" : summarize(tool.input).text),
                        keepDetailOpen: Boolean(purpose),
                      }}
                      headingIcon={responseToolIcon(tool.name)}
                      headingLinks={file || outputs?.length ? <ResponseToolFiles file={file} artifacts={outputs}
                        onOpenFile={onOpenReference} onOpenArtifact={onOpenArtifact}/> : undefined}/>
                  }}/>
              </> : null
              const body = 块.kind === "group" ? (
                <ToolGroupRow
                  tools={块.tools}
                  {...(搜索命中id && 块.tools.some((x) => x.id === 搜索命中id) ? { 命中: 搜索命中id } : {})}
                />
              ) : ((item, 下标) => (
              <TranscriptRow
                item={item}
                {...(item.type === "turn" && 思考归属.has(item.id) ? { hideThinking: true } : {})}
                {...(item.type === "turn" && item.who === "agent" && 可见过程.some(group => group.agentTurnIds.includes(item.id)) ? { hideIdentity: true } : {})}
                {...(item.id === 搜索命中id ? { 搜索命中: true } : {})}
                agentId={agentLabel ? agentLabel(session.agentId) : session.agentId}
                currentKernel={kernelInstanceId}
                currentKernels={currentKernels}
                {...(item.type === "kernelOutput" && priorOutput && item.id !== 搜索命中id &&
                  item.language === priorOutput.language && item.kernelInstanceId === priorOutput.kernelInstanceId &&
                  item.kernelRevision === priorOutput.kernelRevision ? {continuedOutput: true} : {})}
                nameOf={行回调.nameOf}
                {...(onOpenSubagent ? { onOpenSubagent: 行回调.onOpenSubagent } : {})}
                {...(onOpenWeb ? { onOpenWeb } : {})}
                {...(loadLocalImage ? { loadLocalImage } : {})}
                {...(案例表.has(item.id) ? { cases: 案例表.get(item.id), loadGalleryRoots } : {})}
                {...(item.type === "plan"
                  ? {
                      onAnswerPlan: 行回调.onAnswerPlan,
                      planCanAnswer: !disabled && !busy && Boolean(onAnswerPlan),
                      ...(artifacts ? { planArtifacts: artifacts } : {}),
                      ...(onOpenReference ? { onOpenPlanFile: onOpenReference } : {}),
                      planRemote: Boolean(session.remote),
                    }
                  : {})}
                {...(disabled || busy
                  ? {}
                  : {
                      /** 「照这篇做」：与 `onResend` 同一条发送路；忙着时不给 → 卡片上的按钮灰着 */
                      onPickCase: 行回调.onPickCase,
                    })}
                {...(artifacts && onOpenArtifact && item.type === "turn" && item.who === "agent" && item.final
                  ? { generated: 本轮产物(items, item.id, artifacts, session.kind, 下标), onOpenArtifact, turnReview }
                  : {})}
                {...(disabled
                  ? {}
                  : {
                      /**
                       * 「修改 → 发送」走的是**与手打完全同一条路**（2026-08-11）。
                       *
                       * 不另开一条：两条路各写一半，迟早有一条忘了清草稿、
                       * 忘了取写权、或者忘了把话回灌进事件流。
                       */
                      onResend: 行回调.onResend,
                    })}
                {...(onBranch && !disabled && !rewinding ? { onBranch: 行回调.onBranch } : {})}
                {...(onRewind && !disabled
                  ? {
                      /**
                       * 回到这句之前（2026-09-27）：给了 `onRewind` 就画、忙着时灰着带理由（不排队：回退改文件，和正在跑的工具抢同一批文件）。
                       * 理由是同一个字符串，行的 memo 比得过去——只在忙 / 不忙翻转时每行重渲染一次。
                       */
                      onRewind: 行回调.onRewind,
                      // 正在回退排在「在跑」前面：那一刻真正挡着的是回退本身
                      ...(rewinding
                        ? { rewindBlocked: t("正在回退，等它做完") }
                        : busy
                          ? { rewindBlocked: t("agent 还在跑，停下之后才能回退") }
                          : {}),
                    }
                  : {})}
              />
              ))(块.item, 块.下标)
              let owner: string | undefined
              if (块.kind === "group") {
                const firstId = 块.tools[0]?.id
                if (firstId && 块.tools.every((tool) => 过程归属.has(tool.id) && 过程归属.get(tool.id) === 过程归属.get(firstId))) {
                  owner = 过程归属.get(firstId)
                }
              } else {
                owner = 过程归属.get(块.item.id)
              }
              return <Fragment key={块.key}>{process?.afterRequest ? null : header}{owner ? null : body}{process?.afterRequest ? header : null}</Fragment>
            })
          )}
          {/**
            * **发出去了、还没回音时的那个动记号**（2026-08-13，作者要的）。
            *
            * 他的原话：*「kimi 的回复其实略微有点儿慢，导致我以为是端口卡住了，
            * 你其实可以给我一个动态响应的图，让我知道这个对话是在的。」*
            *
            * 摆在**转录的末尾**，紧跟着刚发出去那句话——它说的是
            * 「这一句我收到了，正在等对面」，所以它属于那句话的后面，
            * 不属于输入框旁边。
            *
            * `Loader` 的 label 是必填的（primitives 那条纪律：
            * **说不出在等什么的加载指示等于没说**）。
            */}
          {等回话 !== undefined && !正在想 && !(当前过程计时 && 当前过程计时.endedAt === undefined) ? <等着 从={等回话时刻} 在想={false} /> : null}
        </StickToBottom.Content>
        {/**
          * **跟随撒手之后的出路**（2026-09-08，作者：*「分析的内容不更新，
          * 需要我手动往下挪动。」*）。放在 `.Content` 外面：那一层不滚，
          * 浮标因此不会跟着内容滚走。见 `back-to-bottom.tsx` 的文件头。
          */}
        <回到底部 />
      </StickToBottom>
      </ChatResultFiles>

      {folderNotice ?? <form
        className={`composer${拖着 ? " dropping" : ""}`}
        /**
         * **拖一张图进来，和粘贴、和 `＋` 是同一件事**（2026-08-13，作者要的）。
         *
         * `onDragOver` 必须 `preventDefault`——**不拦，浏览器就不认这里能放东西**，
         * 而且松手时它会把整个窗口导航到那张图上（那时对话就没了）。
         *
         * 挂在整张 `form` 上而不是 textarea 上：**人是往「输入卡」上拖的**，
         * 而不是往那个精确的文字区域。命中区小一圈的表现是
         * 「有时候能放、有时候放不进去」。
         */
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return
          e.preventDefault()
          设拖着(true)
        }}
        onDragLeave={(e) => {
          // **只有真的离开这张卡才收**：拖过内部的按钮也会冒出 dragleave
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) 设拖着(false)
        }}
        onDrop={(e) => {
          const 图们 = 捡出图片文件(e.dataTransfer).filter(externalDropFile)
          设拖着(false)
          if (图们.length === 0) return // 拖的不是图：交给浏览器，我们不掺和
          e.preventDefault()
          receive(图们)
        }}
        onSubmit={(e) => {
          e.preventDefault()
          /**
           * **这一次按了什么，先读、当场清**（2026-09-25 复审 I-1）：必须在一切 `return` 之前。
           * 上一版读在「空框就 return」之后——空框按一下 Cmd+回车，ref 留着 true；
           * 接着打字、用鼠标点「排到后面」，这一句就成了调整方向，**停掉了 agent 手上这一步**，
           * 而按钮上写的是「排到后面」。
           */
          const 要调整 = 调整ref.current
          调整ref.current = false
          const form = e.currentTarget
          if (deferSend(() => {
            调整ref.current = 要调整
            form.requestSubmit()
          })) return
          /**
           * **发送这一刻从 DOM 读，不读渲染闭包里的那份草稿**（2026-09-18）。
           *
           * 组词期间输入框不再往外同步（照 Hermes 的做法），所以「组完词紧接着回车」
           * 那一瞬，`draft` 有可能还停在组词之前——那时发出去的是**上一句**或者干脆是空的。
           * 框里的字才是人真正打的那句话，**而这条路上文字的真身本来就归 DOM**。
           * `?? ` 那一侧只是兜底：框还没挂上时退回草稿。
           */
          let text = (输入框.current?.value ?? draft).trim()
          /**
           * **只有图、没有字也算一句话**（协议 4.12）。
           * 「看看这张图」这种意图，人常常懒得打字——
           * 拦下来的话表现是「按了发送什么都没发生」。
           */
          if (!plotAttachment && !text && 待发图.length === 0 && 待发文件.length === 0 && selectionQuotes.length === 0) return
          /**
           * **`/plan`（先出方案，2026-09-27，D4）**：界面拦下来切开关，**不把 `/plan` 送给模型**。
           * `/plan 问题` = 打开开关 + 发「问题」；只打 `/plan` = 只打开开关。
           * 这类会话没有先出方案（D7）→ 说原因、字留在框里，不悄悄按普通方式发出去。
           */
          if (plotAttachment && (text.startsWith("/") || /<!-- dawn-(?:run|script-edit):/.test(text))) {
            设发送出错(t("请先移除引用，再发送命令或其他脚本请求"))
            return
          }
          const 原话 = text
          const 先开方案 = 是方案前缀(text)
          if (先开方案) {
            if (!onSetPlan || 方案不能) {
              设发送出错(方案不能 ?? t("这段会话还没准备好先出方案，稍等再试"))
              return
            }
            text = 去掉方案前缀(text)
            if (!text && 待发图.length === 0 && 待发文件.length === 0) {
              clearDraft(session.sessionId)
              设发送出错(undefined)
              void onSetPlan(true).catch((e: unknown) => {
                设发送出错(e instanceof Error ? e.message : String(e))
                restoreFailedDraft(session.sessionId, 原话)
              })
              return
            }
          }
          /**
           * **`/compact` 不当一句话发**（2026-09-27，spec §2.2）：整句是它、没附图也没附文件、且这段能压（`onCompact` 只有 native 给）→ 走压缩，
           * 后面那句作为摘要的额外要求。外部 agent 那边不拦，原样发——Claude Code 之类自己认这个命令，我们不替它做、也不吞掉它。
           * 失败（这一轮还在跑、写权不在）照「乐观清空、失败还回去」那一套：话放回框里，原因写在框下。
           */
          // `/plan /compact x`：`/plan` 已经被剥掉，余下的是**方案期里的一个问题**，不再当斜杠命令拦（否则开关没开、倒去压缩了）
          const 压缩令 = !先开方案 && onCompact && selectionQuotes.length === 0 && 待发图.length === 0 && 待发文件.length === 0 ? 是压缩命令(text) : undefined
          if (压缩令 && onCompact) {
            clearDraft(session.sessionId)
            设发送出错(undefined)
            void onCompact(压缩令.instructions).catch((e: unknown) => {
              设发送出错(e instanceof Error ? e.message : String(e))
              restoreFailedDraft(session.sessionId, text)
            })
            return
          }
          /**
           * **上一轮还在跑就不许再发**（2026-08-15 作者第三次报同一句报错）。
           *
           * > `[native runtime 错误] Agent is already processing. Specify
           * > streamingBehavior ('steer' or 'followUp') to queue the message.`
           *
           * 守卫此前只挂在那颗按钮上——忙的时候它变成「停止」，于是**用鼠标发不出去**。
           * 但**回车走的是表单提交**（`requestSubmit()`），根本不经过那颗按钮。
           * 实测：屏幕上明明是「停止」，按下回车照样发出去，pi 当场回上面那句。
           *
           * 这是「两条路只堵了一条」的又一次。判据挂在**提交**这一处——
           * 它是所有发送路径的必经之地，按钮也好回车也好都从这儿过。
           *
           * **不清空、不静默**（规格 7.5）：那句话留在框里，并说清为什么没发出去。
           * 上一版的表现是最坏的一种——话被清空、发出去了、然后回来一句
           * 看不懂的英文报错。
           */
          /**
           * **上一轮还在跑：不拦**（2026-08-15 作者要的；2026-09-25 照 Codex 改成两条）：
           *   回车         → `followUp`，排队（这一轮做完才送）；
           *   Cmd/Ctrl+回车 → `redirect`，**调整方向**：停掉当前这一步，按这句接着做，排着的照排。
           * 只有 native 会调整方向（`canRedirect`）；别的会话 Cmd/Ctrl+回车与回车一样是排队——不给一个按了没有那回事的键。
           *
           * **判据仍然挑「界面此刻是不是正告诉你它在忙」**（`busy && onAbort`），
           * 而不是内部那个布尔值：内核会话的 `busy` 恒为真却从不显示「停止」，
           * 上一版只写 `busy` 当场误伤了它，两条内核 e2e 全红。
           */
          if (plotAttachment) text = withPlot(text, plotAttachment)
          if (prepareMessage && !原话.startsWith("/")) {
            try { text = prepareMessage(text) }
            catch (error) {
              设发送出错(error instanceof Error ? error.message : String(error))
              return
            }
          }
          // Resolve attachment tokens only in the instruction; source snapshots are immutable.
          const preparedScript = splitPlot(text) ?? splitLinkedScriptPrompt(text)
          const scriptEnvelope = preparedScript ? text.slice(preparedScript.instruction.length) : undefined
          const 忙着 = busy && !!onAbort
          const 送法 = 忙着 ? (要调整 && canRedirect ? ("redirect" as const) : ("followUp" as const)) : undefined

          /**
           * **乐观清空，失败还回去。**
           *
           * 清空要在前面：不清的话，从按下到回执之间那句话还留在框里，
           * 人会以为没发出去而再按一次。
           * 但**清了就必须接得住失败**——否则字和图一起消失，
           * 而屏幕上什么都没有，那正是作者看见的「没有任何反应」。
           */
          const 这次的引用 = takeSelectionQuotes(session.sessionId)
          const 这次的图 = plotAttachment?.image ? [...待发图, plotAttachment.image] : 待发图
          if (plotAttachment) setPlotAttachment(session.sessionId)
          const 这次的文件 = 待发文件
          设待发图([])
          设待发文件([])
          设附过文件(false)
          clearDraft(session.sessionId)
          // 这一版草稿的一生到此为止：撤回栈与「带上了什么」跟着它一起没（2026-09-08）
          设发过几次((n) => n + 1)
          设增强说明(undefined)
          设位置(-1)
          设发送出错(undefined)
          // **从这一刻起显示「在等它」**，直到有新东西冒出来（见 `等回话` 的注）
          设等回话(items.length)
          设等回话时刻(Date.now())
          设喊停过(false)
          /**
           * **回显**（A1）：不忙时这一帧就把这句画进转录，不等后端推回来。
           * 忙着（进待发条 / 调整方向）不回显——那句话的家是待发条。
           * 附的图有预览就一起画；`@令牌` 原样显示，真的那条（换成落盘路径）落地时顶掉它。
           */
          const 撤回显 = 送法
            ? undefined
            : onEcho?.(
                formatConversationSelectionQuotes(这次的引用, 剥掉粘贴标记(originalQuestion(text))),
                这次的图.flatMap((x) => (x.预览 ? [x.预览] : [])),
              )
          void (async () => {
            /**
             * **外部文件在这一刻落盘**（2026-08-25，学自 dsh-paste-input 的「发送才落盘」）：
             * 写进工作区附件目录，然后以 `@相对路径` 拼进这句话——与手敲 `@` 完全同一条路。
             * 没有工作目录就当场出声（规格 7.5），话与文件都还在。
             */
            // 先切好开关再发：这一句要在方案期里被模型读到。切不成就整句不发（下面 catch 把原话还回去）
            if (先开方案) await onSetPlan!(true)
            let 终文 = preparedScript?.instruction ?? text
            // **令牌还在草稿里的才落盘**：引用栏 ×掉的（令牌被抠掉）就当没发生过——磁盘无痕
            const 活的 = 这次的文件.filter((f) => 终文.includes(`@${f.令牌}`))
            if (活的.length > 0) {
              const save = window.dawn?.attachSave
              if (!save) throw new Error("这个环境里没有落盘通道，外部文件发不出去")
              if (!workspace) throw new Error("这段对话没有工作目录，外部文件没处放——先选择工作目录")
              const 存 = await save(
                workspace,
                session.sessionId,
                await Promise.all(
                  活的.map(async (f) => ({
                    名: f.名,
                    ...(f.源路径 ? { 源路径: f.源路径 } : { 字节: new Uint8Array(await f.file!.arrayBuffer()) }),
                  })),
                ),
              )
              // 逐个把 `@令牌` 换写成落盘后的 `@相对路径`（同名多份时按插入顺序对上第一个未换的）
              // **替换值走函数**（审查 debug J16）：`.replace(串, 串)` 里第二个参数是**替换模式**——
              // 路径含 `$`（`report$1.csv` → `@uploads/report$1.csv`）会被当成 `$1` 捕获组引用而被吃掉/变形。
              // 函数返回值不做任何 `$` 解释，原样写入。
              活的.forEach((f, i) => {
                终文 = 终文.replace(`@${f.令牌}`, () => `@${存.相对路径们[i]!}`)
              })
            }
            /**
             * **不忙时一个多余的参数都不传。**「空数组」「不给」在协议上同义，
             * 在调用点上不是：多一个 `undefined` 会让所有
             * 「这一句是怎么发出去的」的断言都要跟着改，而它们关心的不是这个。
             */
            if (scriptEnvelope) 终文 += scriptEnvelope
            终文 = formatConversationSelectionQuotes(这次的引用, 终文)
            return 这次的图.length > 0
              ? onSend(终文, 这次的图.map(报给协议), ...(送法 ? [送法] : []))
              : 送法
                ? onSend(终文, undefined, 送法)
                : allowGoal && !先开方案 && !scriptEnvelope && !这次的引用.length
                  ? onSend(终文, undefined, undefined, "composer")
                  : onSend(终文)
          })().then(() => finishSelectionQuotes(session.sessionId, 这次的引用)).catch((e: unknown) => {
            restoreSelectionQuotes(session.sessionId, 这次的引用)
            撤回显?.()
            设发送出错(e instanceof Error ? e.message : String(e))
            // **原样还回去**：人不该为一次失败重打一遍、重挑一遍（`/plan` 那句连前缀一起还）
            if (plotAttachment && !$plotAttachments.get()[session.sessionId]) {
              setPlotAttachment(session.sessionId, plotAttachment)
              restoreFailedDraft(session.sessionId, 原话, 待发图, 这次的文件)
            } else restoreFailedDraft(session.sessionId, 原话, 这次的图, 这次的文件)
          })
        }}
      >
        {/**
         * **输入框与它的控件是一个东西，所以它们在同一张卡里。**
         *
         * 上一版是「一个光秃秃的 textarea + 下面散着一排控件」——那是一张表单，
         * 不是一个输入区。规范 §3.5 量到的形态是：一个抬起的面，
         * 22px 圆角，**模型选择器长在它内部**。
         *
         * 聚焦环因此挂在**卡**上（`:focus-within`）而不是 textarea 上：
         * 环画在里面的话，卡的边缘和环会成为两条相距 8px 的线。
         */}
        {!questionTakeover ? progressDock : null}
        {onEditQueue ? (
          <待发条 items={待发} onEdit={onEditQueue} onToDock={onQueueToDock} onNewSession={onNewSession} onError={设发送出错} disabled={queueLocked} />
        ) : null}
        {onAnswerQuestion ? pendingQuestions.map((record) => <QuestionCard key={record.requestId} sessionId={session.sessionId} record={record}
          onStep={onStepQuestion && ((id, action) => onStepQuestion(record.requestId, id, action))}
          onAnswer={(answer) => onAnswerQuestion(record.requestId, answer)} />) : null}
        <div className="composer-card" hidden={questionTakeover}>
        <SelectionQuoteCards quotes={selectionQuotes} onRemove={id => removeSelectionQuote(session.sessionId, id)} />
        <ComposerEnvironment remote={session.remote}>
            {session.remote || onPickWorkspace || workspace ? (
              <WorkspaceEntry key={session.sessionId}
                {...(!session.remote ? { menu: workspaceMenu, onSelect: onSelectWorkspace } : {})}
                {...(session.remote ? { workspace: session.remote.cwd } : workspace ? { workspace } : {})}
                onPick={onPickWorkspace}
                pickLabel={session.remote ? t("设置项目文件夹…") : undefined}
              />
            ) : null}
        </ComposerEnvironment>
        {onResume && (disabled || recovery?.pending || recovery?.error) ? (
          <div className="session-recovery" role="status">
            <span>{recovery?.error ?? (recovery?.pending ? t("正在恢复原会话…") : t("会话已暂停，可以接着聊"))}</span>
            <Button variant="ghost" size="inline" type="button" disabled={recovery?.pending} onClick={onResume}>
              {recovery?.pending ? t("正在恢复…") : t("重新连接并继续")}
            </Button>
          </div>
        ) : null}
        {/* 先出方案开着（2026-09-27，spec §2.1）：按下态的形状不够——扫一眼与读屏都读不出含义，用字说清 */}
        {方案开着 ? (
          <p className="plan-band" role="status">
            {t("先出方案 · 这一段只看不改，方案批了才动手（再按一下「先出方案」退出）")}
          </p>
        ) : null}
        {仅讨论 ? (
          <div className="discussion-band" role="status">
            <strong>{t("仅讨论")}</strong>
            <span>{t("暂不运行代码或写文件，直接提出运行要求即可")}</span>
          </div>
        ) : null}
        <div className="composer-box">
          {/**
            * 待发的图片（协议 4.12，2026-08-13）。
            *
            * **在输入卡里面，不在它上面**（2026-08-13 挪的，作者要的，
            * 也是他那张 Codex 截图的样子）。浮在卡外面时它是**另一个盒子**——
            * 而「这几张图属于我正在写的这句话」这层关系，
            * 只能靠「它们在同一张卡里」来表达。
            *
            * **挑完到发出去之间必须看得见**——否则人不知道自己到底附上没有，
            * 而「附了图它却说没看见」正是这条路上最难查的那种错。
            * 每一张都能单独摘掉：挑错一张不该逼人把三张全清了重来。
            */}
          {plotAttachment ? <div className="plot-attachment">
            {plotAttachment.image ? <Button type="button" variant="ghost" size="inline" onClick={() => 设看大图(plotAttachment.image)}>
              <img src={plotAttachment.image.预览} alt={t("当前图形")} />
            </Button> : null}
            <details key={plotAttachment.label}>
              <summary><code>{plotAttachment.kind === 'selection' ? '</> ' : ''}{plotAttachment.label}</code></summary>
              <pre>{plotAttachment.preview ?? plotAttachment.context.replace(/<!-- dawn-(?:script-edit|run):[\w-]+ -->$/, "").trim()}</pre>
            </details>
            <Button type="button" variant="ghost" size="icon" aria-label={plotAttachment.kind === 'selection' ? t("移除代码引用") : t("移除绘图附件")} onClick={() => setPlotAttachment(session.sessionId)}><关闭图标 /></Button>
          </div> : null}
          {待发图.length > 0 ? (
            <ul className="attached">
              {待发图.map((图, i) => (
                <li key={`${图.名}-${i}`} className="attached-one">
                  {/**
                    * **画图本身，不画文件名**（2026-08-13，作者给了一张 Codex 的截图）。
                    *
                    * 一行文件名回答不了「我挑对了吗」——同一个目录里
                    * `截图 2026-08-13 上午11.02.31.png` 有七张，名字长得一模一样。
                    * **缩略图是唯一能一眼确认的东西。**
                    *
                    * 拿不到预览时退回名字：**缩略图出不来只是看不见，
                    * 图本身还是好的**，不该因此把这一项整个藏起来。
                    */}
                  {图.预览 ? (
                    <Button variant="ghost" size="inline" className="attached-open" aria-label={tf("看大图：{0}", 图.名)} onClick={() => 设看大图(图)}>
                      <img className="attached-thumb" src={图.预览} alt={图.名} />
                    </Button>
                  ) : (
                    <span className="attached-name">{图.名}</span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="attached-x"
                    aria-label={tf("不发这张：{0}", 图.名)}
                    onClick={() => 设待发图((前) => 前.filter((_, j) => j !== i))}
                  >
                    <删除图标 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {看大图 ? <附图大图 src={大图来源(看大图) ?? ""} 名={看大图.名} onClose={() => 设看大图(undefined)} /> : null}
          {在打斜杠(draft) && !斜杠关了 ? (
            <SlashMenu items={斜杠单} draft={draft} selected={斜杠选中} onHover={设斜杠选中} onPick={(x) => { setDraft(session.sessionId, 斜杠选完(x, draft)); 设斜杠选中(0) }} />
          ) : null}
          {艾特位 ? (
            <AtMenu 态={艾特态} selected={艾特选中} 有源={Boolean(引用文件)} onHover={设艾特选中} onPick={(x) => 写回(艾特选完(draft, 艾特位, x.path, x.kind))} />
          ) : null}
          <AtRail draft={draft} 正在打={艾特位?.start} onOpen={onOpenReference} onRemove={(p, kind) => setDraft(session.sessionId, 抠掉引用(draft, p, kind))} />
          <ComposerInputSurface
            fingerprint={[
              session.sessionId,
              session.kind,
              draft,
              高亮滚,
              busy,
              disabled,
              nextPrompt,
              disabled ? readOnlyReason ?? t("会话已结束") : t("输入问题，@ 引用文件，/ 使用指令"),
              history,
              位置,
              斜杠关了,
              斜杠选中,
              斜杠单,
              艾特位?.start,
              艾特位?.end,
              艾特选中,
              艾特关了,
              艾特态.行,
              引用文件,
              护粘贴,
              onSend,
              onAbort,
              onSetPlan,
              onCompact,
              restoreFailures,
              onOpenReference,
            ]}
          >
          <div className="composer-input-wrap">
          <引用高亮层 text={draft} 滚={高亮滚} />
          <草稿输入框
            ref={输入框}
            className="control composer-field"
            值={draft}
            onCompositionEnd={restoreFailures}
            suggestion={nextPrompt}
            on值变={(v, 光标位) => { setDraft(session.sessionId, v); 设光标(光标位); 设斜杠选中(0); 设斜杠关了(false); 设艾特选中(0); 设艾特关了(false) }}
            onSelect={(e) => 设光标(e.currentTarget.selectionStart)}
            onScroll={(e) => 设高亮滚(e.currentTarget.scrollTop)}
            onPaste={(e) => {
              if (接收粘贴附件(e, pasteImageText, receive, 收外部文件)) return
              // Finder 复制的文件：files 空、只有 file:// 的 uri-list（见 `从uri单收` 的注）
              if ((e.clipboardData?.files.length ?? 0) === 0 && 从uri单收(e.clipboardData)) {
                e.preventDefault()
                return
              }
              /**
               * 最后一层（2026-08-25 作者实测：Finder ⌘C 有时 files 与 uri-list 都空，
               * 只给一段文件名文本）：文本长得像**单个文件名**（无换行、带扩展名、不长）就先拦下，
               * 问主进程系统剪贴板里有没有真路径；有 → chip；没有 → 把这段文本原样还进草稿——
               * **宁可多问一次，不把文件名漏进消息里让模型去猜**。
               */
              if (pasteFilename(e)) return
              接管粘贴(e, 引用文件, (草, c) => 写回({ draft: 草, caret: c }), 护粘贴)
            }}
            placeholder={disabled ? readOnlyReason ?? t("会话已结束") : t("输入问题，@ 引用文件，/ 使用指令")}
            disabled={disabled ?? false}
            onKeyDown={(e) => {
              /**
               * **输入法组词途中那一下回车属于输入法，不属于我们**（2026-09-06 作者报的）。
               * 打了一半的拼音按回车，本意是「就用这个候选词」；发出去的话，
               * 屏幕上出现的就是 `woyaoyigewenjian` 这一串字母。
               * **必须在最前面**：`@` 菜单与 `/` 菜单的回车同样不许抢这一下。
               */
              if (在组词(e)) return
              // `@` 菜单开着：上下挑、回车引用、→ 钻目录、Esc 关
              if (艾特位) {
                const 列 = 艾特态.行
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault()
                  if (列.length) 设艾特选中((i) => (i + (e.key === "ArrowDown" ? 1 : 列.length - 1)) % 列.length)
                  return
                }
                const 当前 = 列[Math.min(艾特选中, Math.max(列.length - 1, 0))]
                if (e.key === "Enter" && !e.shiftKey && 当前) {
                  e.preventDefault()
                  写回(艾特选完(draft, 艾特位, 当前.path, 当前.kind))
                  return
                }
                if (e.key === "ArrowRight" && 当前?.kind === "dir" && e.currentTarget.selectionStart === 艾特位.end && e.currentTarget.selectionEnd === 艾特位.end) {
                  e.preventDefault()
                  写回(艾特选完(draft, 艾特位, 当前.path, "dir", true))
                  return
                }
                if (e.key === "Escape") {
                  e.preventDefault()
                  设艾特关了(true)
                  return
                }
              }
              // `/` 菜单开着：上下挑、回车选、Esc 关——都不落到下面的发送逻辑
              if (在打斜杠(draft) && !斜杠关了) {
                const 列 = 筛斜杠(斜杠单, draft)
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault()
                  if (列.length) 设斜杠选中((i) => (i + (e.key === "ArrowDown" ? 1 : 列.length - 1)) % 列.length)
                  return
                }
                if (e.key === "Enter" && !e.shiftKey && 列.length) {
                  e.preventDefault()
                  setDraft(session.sessionId, 斜杠选完(列[Math.min(斜杠选中, 列.length - 1)]!, draft))
                  设斜杠选中(0)
                  return
                }
                if (e.key === "Escape") {
                  e.preventDefault()
                  设斜杠关了(true)
                  return
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                /**
                 * **光回车 = 排队，Cmd/Ctrl+回车 = 调整方向**（2026-09-23 作者照 Codex 定回车排队；
                 * 2026-09-25 Cmd/Ctrl+回车由插队换成调整方向）。
                 *
                 * 记在 ref 上而不是靠事件传下去：这里走的是 `requestSubmit()`，
                 * 提交处理器收到的是 `SubmitEvent`，**按了什么键在那儿已经问不出来了**。
                 */
                调整ref.current = e.metaKey || e.ctrlKey
                e.currentTarget.form?.requestSubmit()
                return
              }
              /**
               * **占位符里承诺的两件事，必须真的会发生**（2026-08-13）。
               *
               * 那句提示写着「@引用工作区文件，/调用技能与指令」。
               * **一句会撒谎的提示比没有提示坏得多**——人照着敲一个 `@`，
               * 什么都不发生，此后他就再也不信这个输入框说的任何话了。
               *
               * 所以：
               *   `@` 在**空输入框的行首**打开文件浏览器（挑完把路径写进来）；
               *   `/` 在同样的位置打开命令面板（技能与指令都在那儿）。
               *
               * **只在行首、且输入框是空的时候拦**：一句话中间打 `@`
               * 多半是在写邮箱或者 handle，那时候弹出个浏览器是在捣乱。
               */
              /**
               * **Esc = 中断这一轮**（2026-08-16 作者要的：*「我在对话的时候，
               * 如果点击 ESC 就是中断对话，模仿一下 Codex」*）。
               *
               * 中止的入口此前只有那颗按钮，而**框里一有字它就变成「排到后面」了**
               * （2026-08-15 学 Hermes 定的）——于是「想停下来」的人得先把
               * 自己打的字删干净。Esc 把这条路补上：**它不看框里有没有东西**。
               *
               * 三件与那颗按钮一模一样，缺一件都会让记号继续转：
               * 收掉 `等回话`、立起 `喊停过`、再 `onAbort()`。
               * （那三个点的终点是「有新东西冒出来」，而**中止不一定产生任何新条目**。）
               *
               * **不忙的时候什么也不做**：不清草稿。Esc 清空输入框是另一些应用的
               * 做法，而在这里它会把人刚打的一段话吃掉——一个不可撤销的动作
               * 不该挂在一个人人乱按的键上。
               */
              if (e.key === "Escape" && busy && onAbort) {
                e.preventDefault()
                设等回话(undefined)
                设喊停过(true)
                onAbort()
                return
              }
              // `/` 不再开命令面板（2026-08-22）：它开的是上面那份只有技能与子 agent 的菜单——打进去自然就弹。
              // `@` 同理（2026-08-23）：打进去就弹路径菜单，不再开系统文件对话框
              /**
               * **↑ / ↓ 翻自己说过的话**（2026-08-11，作者提）。
               *
               * 与 shell 同一套手感，但有一条**不能照抄**：shell 的输入是一行，
               * 我们这里是多行。所以只在**光标在最前 / 最后**时才翻——
               * 否则在一段三行的草稿里按 ↑ 想上移一行，会把整段换掉。
               *
               * 翻之前先把**没发出去的那半句存着**（`草稿位` 为 -1 时），
               * 翻到底再按 ↓ 就回到它。不存的话，翻一下历史就把手上写的弄丢了。
               */
              const el = e.currentTarget
              /**
               * **判据是「光标在第一行 / 最后一行」，不是「在最前 / 最后」。**
               *
               * 第一版写的是后者，于是**一句话的草稿永远翻不了历史**——
               * 人打完字光标就在末尾，`fill` 之后也一样。
               * 而多行草稿里的上下移动仍然要留给光标：
               * 在三行里按 ↑ 想上移一行，不该把整段换掉。
               */
              const 前面 = el.value.slice(0, el.selectionStart)
              const 后面 = el.value.slice(el.selectionEnd)
              const 在最前 = !前面.includes("\n")
              const 在最后 = !后面.includes("\n")
              if (e.key === "ArrowUp" && 在最前 && history.length > 0) {
                e.preventDefault()
                if (位置 < 0) 存草稿.current = el.value
                const 新位 = 位置 < 0 ? history.length - 1 : Math.max(0, 位置 - 1)
                设位置(新位)
                setDraft(session.sessionId, history[新位] ?? "")
                return
              }
              if (e.key === "ArrowDown" && 在最后 && 位置 >= 0) {
                e.preventDefault()
                const 新位 = 位置 + 1
                if (新位 >= history.length) {
                  设位置(-1)
                  // 回到刚才没发出去的那半句
                  setDraft(session.sessionId, 存草稿.current)
                  return
                }
                设位置(新位)
                setDraft(session.sessionId, history[新位] ?? "")
              }
            }}
          />
          </div>
          </ComposerInputSurface>
          {/**
           * 右对齐的控件行。学自 Hermes composer `controls.tsx` 的
           * `<div className="ml-auto flex …">`——**控件靠右，输入区靠左**。
           *
           * pill **不跟着 `disabled` 走**：会话结束时输入框该禁，
           * 但"用另一个 agent 开一个新的"恰恰是那时最该给的出路。
           */}
          {/* 换模型／换服务没成的原因，就摆在按下去的那个地方 */}
          {/**
            * **agent 在问「能不能」**（A2，2026-08-16）。
            *
            * 摆在输入框**上面**而不是转录里：它不是「发生过什么」，
            * 是一个**挡在路上的问题**——它没答完，那一轮就走不下去。
            * 摆进转录的话它会跟着滚上去，而人正低头打字。
            *
            * **按钮文案一律用它给的**（`option.name`）。自己编一套的后果是
            * 屏幕上写着「允许一次」，而它那边根本没有这个概念——
            * 我们回过去的 id 它不认，表现是「点了没反应」。
            */}
          {待答权限 && onAnswerPermission ? (
            <PermissionCard permission={待答权限} onAnswer={onAnswerPermission} />
          ) : null}
          {switchProblem ? <p className="caveat composer-problem">⚠ {switchProblem}</p> : null}
          {/**
            * **发送失败就摆在这儿**（2026-08-13）。
            *
            * 它此前只经 `note()` 走到别处——而那条路人看不见，
            * 于是「发失败」在屏幕上与「什么都没发生」长得一模一样。
            */}
          {发送出错 ? <p className="caveat composer-problem">⚠ {发送出错}</p> : null}
          {增强说明 ? <p className="hint composer-problem">{增强说明}</p> : null}
          {/**
            * **两条路都要看得见**（2026-08-15）。
            *
            * 原生 `title=` 被设计契约挡下（无样式、约 500ms 延迟、与主题不符），
            * 而**只写在无障碍标签里等于没写**——这个项目栽过两次：
            * 「新建项目」是个没标签的 `＋`、删除键是 `opacity: 0` 的裸 `×`，
            * 两次作者的反馈都是「没有这个功能」，而两次代码都是好的。
            *
            * 所以忙着、且框里有东西时，就在这儿明写一行。
            */}
          {busy && onAbort && 有东西要发 ? (
            <p className="caveat composer-hint">
              {canRedirect ? t("回车排到这一轮后面 · Cmd/Ctrl+回车调整方向") : t("回车排到这一轮后面")}
            </p>
          ) : null}



        </div>

          {/* 输入卡底栏：左侧添加、终端与权限，右侧上下文、模型、推理与发送。 */}
          {/* 主区那张报自己几行、坞里那张跟着排（2026-09-29，与主区同高，见 `footer-rows.ts`） */}
          <div className="composer-footer" ref={附栏ref} data-follow-main={紧凑 && 主区附栏行数 ? (主区附栏行数 === 1 ? "one-row" : "two-rows") : undefined}>
            <div className="composer-tools">
            {/**
              * **`＋` 在最左**（2026-08-13，作者截图里的位置）。
              * 它属于「要发出去的这件事」，与右边那些「用谁发」是两类，
              * 所以分居两端——中间那段空白就是它们的分界。
              */}
            <AttachButton
              enhanceControl={(close, open) => (<EnhanceControl
                inMenu onMenuAction={close} menuVisible={open}
              draft={draft}
              setDraft={(text) => setDraft(session.sessionId, text)}
              enhance={onEnhance ?? (async () => { throw new Error(enhanceReason ?? "") })}
              cancel={onCancelEnhance ?? (async () => undefined)}
              reason={onEnhance ? enhanceReason : (enhanceReason ?? t("还没有 API key——填一个就能用"))}
              重置记号={发过几次}
              onProblem={设发送出错}
              onNote={设增强说明}
              坞里={紧凑}
            />)}

              {...(画方案开关 ? { plan: { on: 方案开着, reason: 方案不能, onToggle: 方案开关 && onSetPlan ? (on: boolean) => {
                设发送出错(undefined)
                void onSetPlan(on).catch((e: unknown) => 设发送出错(e instanceof Error ? e.message : String(e)))
              } : undefined } } : {})}
              {...(workspace ? { workspace } : {})}
              ready={待发图.length > 0 || 附过文件 || 待发文件.some((f) => draft.includes(`@${f.令牌}`))}
              /* 草稿住在 `$drafts` 里、按会话分家——不是组件里的一个 useState */
              onInsert={(文本) => {
                setDraft(session.sessionId, draft ? `${draft} ${文本}` : 文本)
                设附过文件(true)
              }}
              /**
               * **去重**：同一张图挑两次只算一张。
               * 不去重的话它会被送两遍，而人在 chip 上看见两个一样的名字，
               * 分不出「我挑重了」还是「界面画重了」。
               */
              /**
               * **只有内置对话收得下图片**（2026-08-13）。
               *
               * cli（claude / codex 的 headless）与 kernel 会话的运行时
               * 没有把图片喂进去的入口——`SessionManager.write` 会当场报错。
               * 报错是对的（**不静默丢掉**），但**更该做的是不摆这个入口**：
               * 一个点下去只会得到「这类会话不能附图片」的菜单项，
               * 比没有更坏。
               *
               * 不给 `onAttachImages` 时，`AttachButton` 自己就不画「上传图片」那一项。
               */
              {...(session.kind !== "native"
                ? {}
                : {
              onAttachImages: (paths: readonly string[]) => {
                设待发图((前) => [
                  ...前,
                  ...paths
                    .filter((p) => !前.some((x) => x.from === "path" && x.path === p))
                    .map((p) => ({ from: "path" as const, path: p, 名: 基名(p) })),
                ])
                /**
                 * **预览后到，chip 先出现。** 反过来的话（等缩略图回来再画）
                 * 人按完「上传图片」会有一段什么都不发生的空窗，
                 * 而那正是「点了没反应」的样子。
                 */
                for (const p of paths) {
                  void 要缩略图(p).then((预览) => {
                    if (!预览) return
                    设待发图((前) =>
                      前.map((x) => (x.from === "path" && x.path === p ? { ...x, 预览 } : x)),
                    )
                  })
                }
              },
                  })}
            />
            <ComposerTerminalButton onToggle={onToggleDock} open={dockOpen} />
            {/**
              * **一颗 pill，不是两颗**（2026-08-12，作者指的那件）。
              *
              * 实测 WorkBuddy 的输入卡右下角只有 `◐ Hy3 ⌃` 一颗。
              * 我们此前是「厂家」+「模型」两颗——2026-08-11 定的「先厂家、
              * 后模型」在那时是对的（那会儿换厂家真的要新建对话），
              * 但**换服务已经能就地换了**，两颗就成了同一个问题的两种问法。
              *
              * 「用别的 agent 开一段新对话」（claude / codex 这类）
              * **留在命令面板**（`⌘K` →「新建会话：…」）：
              * 它与「换模型」不是同一件事，混进同一个菜单正是
              * 2026-08-11 那个「点了以为换模型、结果新开了对话」的来源。
              */}


            {/**
              * **终端的入口在对话这一侧**（2026-08-11）。
              *
               * 作者：*「应该在对话框的这边，侧边栏这边不能有终端。」*
              * 侧栏是导航（我在哪、有什么），而开一个终端是**在这段对话里干活**。
              *
              * pill **不跟着 `disabled` 走**：会话结束了照样可能想敲两条命令。
              */}

            {/* 常驻：做不了时灰着说理由（2026-08-28 作者定的） */}



            {权限 ? <PermissionPill 当前={权限.当前} 跟随默认={权限.跟随默认} onPick={权限.onPick} /> : null}
            </div>
        <div className="composer-status">
            {/**
              * 模型与推理强度紧邻发送，权限在添加入口旁。
              * 这颗菜单只收剩下的 ACP 开关，
              * 一条都不剩时不画（不摆一个点开是空的菜单）。
              */}
            {其他开关?.length && onSetConfigOption ? (
              <SessionConfigMenu options={其他开关} onSet={onSetConfigOption} />
            ) : null}


        </div>

        <div className="composer-controls">
            {仪表 ? (
              <ContextMeter
                读数={仪表}
                onOpen={上下文.重取}
                {...(onCompact ? { onCompact: () => onCompact() } : {})}
                {...(压缩中
                  ? { 不能压的原因: t("正在压缩上下文，压完再说") }
                  : busy
                    ? { 不能压的原因: t("这一轮还在跑，做完再压缩") }
                    : {})}
              />
            ) : null}
            {/**
              * 会话开关（A3，只有 acp 会话有）。**一个都没有时不画**——
              * 不摆一个点开是空的菜单。
              */}
            {models && onPickModel ? (
              <ModelPill
                choices={models}
                current={model}
                busy={busy}
                kind={session.kind}
                label={agentLabel?.(session.agentId) ?? session.agentId}
                currentAgentId={session.agentId}
                acpModelOption={模型选项}
                onLoadAcpModels={onLoadAcpModels}
                onPickAcpModel={onPickAcpModel ?? ((agentId, configId, value) => {
                  if (agentId === session.agentId) onSetConfigOption?.(configId, value)
                })}
                onPick={onPickModel}
                {...(acpAgents ? { agents: acpAgents } : {})}
                {...(onPickAgent ? { onPickAgent } : {})}
                {...(serviceLabel ? { serviceLabel } : {})}
                {...(onOpenSettings ? { onConfigure: onOpenSettings } : {})}
              />
            ) : null}
            {/**
              * **模型固定钉在发送键左边**（2026-08-27，作者 #4）。
              *
              * 内置 / cli 会话走上面那颗 `ModelPill`。ACP 会话在现有模型菜单里切换 API 或适配器，
              * 它自己的模型仍由会话开关里 `category: "model"`
              * 的一条——此前它掉进底部那颗 `SessionConfigMenu`，摆在了权限旁边。
              * 现在把它放在模型同一个槽位：**不论哪类会话，模型都在这儿。**
              */}

            {/**
              * **推理强度紧跟模型、在发送键之前**（2026-08-27，作者 #3）。
              *
              * `thought_level` 此前也在底部那颗菜单里、挨着权限。它与模型是同一类
              * 「这一轮怎么想」的旋钮，归到模型后面这一处，不散在附栏里。
              */}
            {推理选项 && onSetConfigOption ? (
              <ConfigPill option={推理选项} onSet={onSetConfigOption} />
            ) : null}
            {/**
             * **圆形填充的发送键**（2026-08-12，学自 WorkBuddy）。
             *
             * 作者：*「对话框也完全不像啊。」* 最显眼的就是这颗——
             * 它那儿是一个深色圆形，**整屏只有这一处强调色**；
             * 我们是一个绿色方按钮，旁边还有一排绿字，
             * **强调色一多就谁也不强调了**。
             *
             * 文字留在无障碍标签里：**图形按钮不能只有图形**
             * （DESIGN.md：no meaning conveyed by shape alone）。
             */}
            {/**
              * **跑起来之后，这颗按钮就是「停止」**（2026-08-13，作者提：
              * *「我没有看到哪里结束或者中止，我的发送按钮一直是好的。
              * 是不是需要在模型响应的过程中，这个发送按钮要变化一下呢？」*）。
              *
              * 他说的是对的，而且这是这类应用的通行做法：**中止的入口，
              * 应该在你手已经在的地方**。此前它在对话标题栏上——
              * 那儿离输入框很远，而人正盯着输入框等回答。
              *
              * **一个动作一个家**：标题栏那颗同时摘掉了，不是两处都留。
              *
              * `type` 也要跟着换：留着 `submit` 的话，按下停止会顺手提交一次表单
              * （空的，会被 `if (!text …) return` 挡下，但那是靠运气）。
              */}
            {/**
              * **忙着而框里有字：这颗是「排到后面」，不是「停止」**（2026-08-15，学自 Hermes）。
              *
              * Hermes 的原则写在它 composer 的注释里：*「While busy: text redirects
              * the live turn, attachments queue for the next turn, an empty composer stops.」*
              * ——**按钮说的是「你现在按下去会发生什么」**，而那取决于框里有没有东西。
              *
              * 代价说清楚：框里有字时，停止的入口就没了（得先清空）。
              * 换来的是**打了字的人按下去不会把自己的话丢掉**——
              * 而那正是这一版要解决的事。
              */}
            {busy && onAbort && 有东西要发 ? (
              <Button
                type="submit"
                variant="primary"
                className="send-btn"
                aria-label={t("排到后面")}
                disabled={disabled ?? false}
              >
                <上箭头图标 />
              </Button>
            ) : busy && onAbort ? (
              <Button
                type="button"
                variant="primary"
                className="send-btn stopping"
                aria-label={t("停止")}
                onClick={() => {
                  /**
                   * **按下停止，记号也要跟着停**（2026-08-13）。
                   *
                   * `等回话` 的终点是「有新东西冒出来」——**而中止不一定
                   * 产生任何新条目**。不在这里显式收掉的话，人按了停止，
                   * 那三个点还在转：他会以为没停住，而实际上已经停了。
                   *
                   * 这正是 2026-08-10 那一版被撤掉的形态
                   * （**一个永远在转的记号比没有更糟**），只是换了一条触发路径。
                   * 那次的教训是「判据要有确定的终点」——
                   * **而「人主动喊停」本身就是一个终点，只是我上一版漏了它。**
                   */
                  设等回话(undefined)
                  // **喊停也要挡住「从转录推导」那条**：转录里最后一条仍是用户那句，
                  // 不挡的话下一个 tick 就把记号又推回来了
                  设喊停过(true)
                  onAbort()
                }}
              >
                <停止图标 />
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                className="send-btn"
                aria-label={t("发送")}
                disabled={disabled ?? false}
              >
                <上箭头图标 />
              </Button>
            )}
          </div>
          </div>
        </div>
        <ComposerSessionUsage items={items} />
      </form>}
    </div>
  )
}

/**
 * 一条 transcript。
 *
 * **工具调用要显示出来**——①-B 的界面「看不见 agent 在干什么」，
 * 根因之一就是工具调用在 runtime 层就被丢掉了，界面连数据都拿不到。
 */
/**
 * **一行转录，写完了就不再重渲染**（2026-09-22，`perf-render`）。
 *
 * 基线：30 轮历史时，模型每吐一段字，每条写完的历史消息的 markdown 都重渲染一次
 * （每次提交约 27 个 `Streamdown`）。学自 Hermes：行包 `memo`、只让正在写的那一条跟着字走。
 *
 * 比较器**只做身份比**，不做聪明的判断：`item` 是后端推来的整条，其余身份在
 * `state/transcript.ts` 里已经保证「没变就同一个对象」。两个例外按内容比，因为调用点每次都现算：
 * `generated`（产物条，元素是清单里的同一批对象）与 `cases`（案例卡片，小对象）。
 * 回调由 `ConversationView` 给稳定引用。
 */
export const TranscriptRow = memo(TranscriptRowImpl, 行props相同)

function 行props相同(a: 行Props, b: 行Props): boolean {
  const 键 = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof 行Props)[])
  for (const k of 键) {
    if (k === "generated") {
      if (!同产物(a.generated, b.generated)) return false
    } else if (k === "cases") {
      if (!同案例(a.cases, b.cases)) return false
    } else if (a[k] !== b[k]) return false
  }
  return true
}

function 同产物(a: 轮产物 | undefined, b: 轮产物 | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  if (a.kind === "none") return true
  if (a.kind === "unknown") return b.kind === "unknown" && a.reason === b.reason && a.error === b.error
  return (
    b.kind === "some" &&
    a.unknownCount === b.unknownCount &&
    a.changes?.length === b.changes?.length &&
    (!a.changes || a.changes.every((x, i) => x === b.changes?.[i])) &&
    a.artifacts.length === b.artifacts.length &&
    a.artifacts.every((x, i) => x.path === b.artifacts[i]?.path && x.exists === b.artifacts[i]?.exists && x.kind === b.artifacts[i]?.kind)
  )
}

function 同案例(a: readonly 本轮案例[] | undefined, b: readonly 本轮案例[] | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

type 行Props = Parameters<typeof TranscriptRowImpl>[0]

function TranscriptRowImpl({
  item,
  continuedOutput,
  agentId,
  nameOf,
  currentKernel,
  currentKernels,
  onResend,
  hideThinking,
  hideIdentity,
  onBranch,
  onRewind,
  rewindBlocked,
  onOpenWeb,
  generated,
  onOpenArtifact,
  turnReview,
  loadLocalImage,
  onPickCase,
  cases,
  loadGalleryRoots,
  onOpenSubagent,
  搜索命中,
  onAnswerPlan,
  planCanAnswer,
  planArtifacts,
  onOpenPlanFile,
  planRemote,
}: {
  item: TranscriptItem
  agentId: string
  /** 方案卡的回答（2026-09-27，先出方案）。**不给 = 此刻不能答**——按钮照画、灰着 */
  onAnswerPlan?: ((planId: string, action: "approve" | "discard" | "execute" | "stop" | "finish", text?: string) => Promise<void>) | undefined
  /** 此刻能不能按方案卡上的按钮（agent 在说话 / 只读时 false） */
  planCanAnswer?: boolean | undefined
  /** 这段会话的产物清单：批准之后画「对照」（D8）。`$artifacts` 里的同一个对象，`行props相同` 只做身份比 */
  planArtifacts?: ArtifactList | undefined
  /** 「打开方案文件」：与 `@` 引用同一条路（坞里文件格打开） */
  onOpenPlanFile?: ((path: string) => void) | undefined
  /** 远端会话的产物记不下来，对照照实说「对照不了」 */
  planRemote?: boolean | undefined
  /** 全文搜索跳到的就是这一条（2026-09-27）：工具行据此自己展开 */
  搜索命中?: boolean | undefined
  /** 点子 agent 的 chip（2026-09-27）：交出 toolCallId 与序号，由 `ConversationView` 绑上会话 id 再往上交 */
  onOpenSubagent?: ((toolCallId: string, index: number) => void) | undefined
  /** 这条回复提到的、这一轮 MLAI 工具查到的案例（2026-09-15）。只有说完的 agent 发言才有 */
  cases?: readonly 本轮案例[] | undefined
  /** 问一次「MCP 服务器名 → 图廊根地址」（只有 HTTP 接的那种有） */
  loadGalleryRoots?: (() => Promise<Record<string, string>>) | undefined
  /** 案例卡片的封面源（7.34，`fetchLocalImage`）。不给就不取图，卡片封面位置说没取到 */
  loadLocalImage?: ((url: string) => Promise<string | undefined>) | undefined
  /** 「照这篇做」替人发的那句话。**不给 = 此刻不能发**（agent 在忙 / 只读）——按钮照画、灰着 */
  onPickCase?: ((text: string) => void) | undefined
  /** 这一轮的产物（2026-08-26）：只有说完的 agent 轮才有；两个一起给才画产物条 */
  generated?: 轮产物 | undefined
  onOpenArtifact?: ((path: string) => void) | undefined
  turnReview?: import("./turn-changes.js").TurnReview | undefined
  /**
   * provider id → 该怎么称呼（`deepseek` → `DeepSeek`）。
   * **缺省时用 id**——那不好看，但**是实话**。
   */
  nameOf?: ((providerId: string) => string | undefined) | undefined
  continuedOutput?: boolean
  currentKernel?: string | undefined
  currentKernels?: readonly KernelState[] | undefined
  /**
   * 改一句自己说过的话，再发出去（2026-08-11，作者提，仿 Codex）。
   *
   * **不给就没有「修改」这颗**——一个点了没反应的按钮比没有更坏。
   */
  onResend?: ((text: string) => void) | undefined
  /** 已完成轮在简洁模式收纳思考时使用；只隐藏过程字段，答复正文仍留在行内 */
  hideThinking?: boolean | undefined
  hideIdentity?: boolean | undefined
  /**
   * 回到这句之前（2026-09-27）。**不给就不画**；给了就每句自己说的话下面常驻一颗，**带字**——悬停才出现的等于不存在，
   * 只画一个箭头又会被读成「没有这个功能」（「新建项目」那颗裸 `＋` 的教训）。
   */
  onRewind?: ((turnId: string) => void) | undefined
  onBranch?: ((entryId: string) => void) | undefined
  /**
   * 此刻为什么点不了（agent 在跑）。给了就灰着，理由进 `aria-description`，读屏读得到。
   * **不用 `title=`**（设计契约：原生提示无样式、有系统延迟）；**也不改 `aria-label`**——那会把按钮的名字换掉，
   * 按名字找它的人（读屏、用例）就找不到了。看得见的那一半由输入框旁那颗「停止」说：它在，就是在跑。
   * **不在转录里放 `.sr-only` 的隐藏字**：09-16 那片大空白就是它的静态位置逃到 `.turns` 造成的。
   */
  rewindBlocked?: string | undefined
  /**
   * 消息里点到**本机地址**时交给它（批 2，2026-08-18）。
   *
   * **走回调，不在这里改导航状态**——设计契约那一条：
   * 叶子组件自己改的话，同一个跳转就有两个来源，而「谁先谁后」
   * 取决于渲染顺序。动作的家在 `App.tsx`。
   */
  onOpenWeb?: ((url: string) => void) | undefined
}) {
  useStore($lang)
  if (item.type === "notice") {
    if (item.failed) return <FailedNotice text={item.text} {...(item.rawError ? { rawError: item.rawError } : {})} />
    // Collapse only a successful local startup. Keep search hits, remote targets and failures visible.
    if (!搜索命中) {
      if (/^正在起 (Python|R) 内核…$/.test(item.text)) return <p className="kernel-local-start">{item.text}</p>
      const ready = /^内核已起来（(.+)）$/.exec(item.text)
      if (ready) return <details className="kernel-local-ready">
        <summary>{t("本机内核已就绪")}</summary>
        <code>{ready[1]}</code>
      </details>
    }
    return <p className="caveat">{item.text}</p>
  }
  if (item.type === "tool") {
    return <ToolRow item={item} {...(搜索命中 ? { 展开: true } : {})} />
  }
  if (item.type === "subagents") {
    const toolCallId = item.id.slice("sub:".length)
    return <SubagentChips item={item} onOpen={onOpenSubagent ? (i) => onOpenSubagent(toolCallId, i) : undefined} />
  }
  if (item.type === "kernelOutput") {
    const output=<ResultActions id={item.id}><KernelOutputRow item={item} showSource={!continuedOutput} currentKernel={currentKernel} currentKernels={currentKernels} /></ResultActions>
    return 搜索命中 ? output : <StepOutputRow id={item.id}>{output}</StepOutputRow>
  }
  // 笔记本（2026-08-26）：笔记本里有完整 cell，对话里只留一行痕迹（没有不可见的行动）
  if (item.type === "cell") {
    return <CellScript id={item.id}><CellNoteRow item={item} /></CellScript>
  }
  // 压缩标记（2026-09-27，spec §2.3）：一条分界线，不是发言、不是工具
  if (item.type === "compaction") {
    return <CompactionRow item={item} />
  }
  // 先出方案（2026-09-27）：方案卡。答的回调按这一版的 planId 绑
  if (item.type === "plan") {
    return (
      <方案卡
        item={item}
        能答={planCanAnswer ?? false}
        onAnswer={onAnswerPlan ? (action, text) => onAnswerPlan(item.planId, action, text) : undefined}
        onOpenFile={onOpenPlanFile}
        artifacts={planArtifacts}
        remote={planRemote}
      />
    )
  }
  if (item.type === "question") return <QuestionSummary record={item} expanded={搜索命中} />
  const mine = item.who === "user"
  const question = mine ? originalQuestion(item.text) : item.text
  const linkedPrompt = mine ? splitPlot(item.text) ?? splitLinkedScriptPrompt(item.text) : undefined

  /**
   * **一个字都没说的发言，不画**（2026-08-12，作者截图标红的那一块）。
   *
   * 模型「想了想就去调工具」会留下一条空发言：说话人名、一个 0s 的思考、
   * 一行用量、一颗复制键——**正文一个字都没有**。它在屏幕上占四行，
   * 却什么都没告诉人。
   *
   * 那一段思考已经并进了后面那条（见 `events.ts` 的 `吸收只想没说的`）；
   * 这里是**兜底**——万一没并上，宁可少显示一个 0s 的思考，
   * 也不要在答案前面杵一个空壳。
   *
   * **只留一个思考块**（2026-08-12，作者定的）：*「我只想保留 DeepSeek
   * 回复我真实问题请求时候的时间。」*
   *
   * 中间那条（想一下就去调工具）不单独露面——它的思考已经并进了后面那条
   * （`events.ts` 的 `吸收只想没说的`，两边现在共用 `没说话()` 这一个判据）。
   *
   * **代价说清楚**：这条发言的 token 用量因此不在对话里显示。
   * 它没有丢——账本（项目概览）记着，而那本来就是查用量的地方。
   */
  /** 正在改的那份文字。**undefined = 没在改** */
  const [编辑, 设编辑] = useState<string | undefined>(undefined)
  // hooks 之后再判空（2026-08-23 审查抓的：条件 return 在 useState 前面违反 hooks 顺序）
  const thoughtOnly = !mine && 没说话(item) && Boolean(item.thinking) && !hideThinking
  if (没说话(item) && !thoughtOnly) return null

  /**
   * **改一句自己说过的话，再发出去**（2026-08-11，作者提，仿 Codex）。
   *
   * 语义要说准：**它是「照这个再说一遍」，不是「把历史改掉」**。
   * 历史是事实层的一部分（不变式 5）——你上一次确实那么说了，
   * 模型也确实照那句答了。把它就地改掉，等于让记录说一件没发生的事。
   *
   * 所以「发送」= 在对话末尾发一句新的；原来那句留在原处。
   */
  if (编辑 !== undefined) {
    return (
      <div className={`turn ${item.who} editing`} data-turn-id={item.id}>
        <span className="sr-only">{t("正在修改你说过的一段话")}</span>
        <div className="bubble">
          <草稿输入框
            className="control turn-edit"
            autoFocus
            值={编辑}
            aria-label={t("修改这段话")}
            on值变={(v) => 设编辑(v)}
            onKeyDown={(e) => {
              /**
               * **输入法组词途中那一下回车属于输入法，不属于我们**（2026-09-06 作者报的）。
               * 打了一半的拼音按回车，本意是「就用这个候选词」；发出去的话，
               * 屏幕上出现的就是 `woyaoyigewenjian` 这一串字母。
               * **必须在最前面**：`@` 菜单与 `/` 菜单的回车同样不许抢这一下。
               */
              if (在组词(e)) return
              // Esc 是取消——**改到一半按 Esc 却被发出去**是最气人的那种
              if (e.key === "Escape") 设编辑(undefined)
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                if (编辑.trim()) onResend?.(编辑)
                设编辑(undefined)
              }
            }}
          />
          <div className="turn-actions">
            {/* **不叫「取消」**：编辑不是模态——确认框会开在它上面，
                那时屏幕上就有两颗同名的。照着「按下去会变成什么」说 */}
            <Button variant="secondary" size="inline" onClick={() => 设编辑(undefined)}>
              {t("不改了")}
            </Button>
            <Button
              variant="primary"
              size="inline"
              disabled={!编辑.trim()}
              onClick={() => {
                onResend?.(编辑)
                设编辑(undefined)
              }}
            >
              {t("发送")}
            </Button>
          </div>
          {/* **说清楚它会做什么**：不是改掉上面那句，是照这个再说一遍 */}
          <p className="hint">{t("发送会在对话末尾新说一句，上面那句留在原处")}</p>
        </div>
      </div>
    )
  }

  /**
   * **回显**（A1）：人刚按下发送、后端还没推回来的那句。与真的长得一样，只少了操作行——
   * 复制 / 修改 / 回到这句之前都要一个后端认得的 id，它还没有。真的一到就在同一次落地里顶掉它。
   */
  const 回显 = 是回显(item.id)
  const 时间 = mine ? item.at !== undefined ? <time className="turn-time" dateTime={new Date(item.at).toISOString()}>{年月日时分(new Date(item.at).toISOString())}</time> : <span className="turn-time">{t("时间不明")}</span> : null
  return (
    <div className={`turn ${item.who}${thoughtOnly ? " thought-only" : ""}${hideIdentity ? " response-answer" : ""}`} data-turn-id={item.id} {...(回显 ? { "data-echo": "" } : {})}>
      {/**
       * **身份不能只靠底色。**
       *
       * 用户的发言是一颗有底色的气泡、agent 的是通栏正文——这是给眼睛的。
       * 但「谁说的」必须同时留在**文字**里，否则读屏用户拿到的是一串
       * 没有说话人的段落。所以标签一直在，只是用户那一侧视觉上藏起来
       * （`.sr-only`，**不是 `display:none`**——那样读屏也读不到）。
       *
       * 与本项目其他几处同一条：*「符号不够——只靠 ✓/✗ 等于只用颜色表达含义」*。
       */}
      {/**
       * **谁答的这一轮，按这一轮记下的来**（2026-08-12）。
       *
       * 作者截图里 kimi 答的话被标成了「DeepSeek」——那是
       * `session.agentId`（建会话时绑死的），换服务之后不跟着变。
       * **界面在说谎，而作者正是拿它当「没换过去」的证据。**
       *
       * `item.by` 缺省时退回 agent 名：那表示还没换过，那时它本来就是对的。
       * **不拿「当前那家」去盖所有历史**——前面那些确实是 DeepSeek 答的。
       */}
      {/**
       * **头像 + 名字**（2026-08-12，学自 WorkBuddy）。
       *
       * 它那儿是一个圆形标记加粗体名字——**一眼就分出「这是谁在说话」**。
       * 我们此前只有一行字，几段之后就分不清了。
       *
       * 头像取名字首字：**没有素材就不要画一个假的头像**，
       * 一个字母比一个占位图形诚实。
       */}
      {!hideIdentity ? <span className={`who${mine ? " sr-only" : ""}`}>
        {mine ? null : (
          <ServiceMark provider={item.by} label={item.by ? (nameOf?.(item.by) ?? item.by) : agentId}/>
        )}
        {/* **名字单独一个元素**：与头像混在同一个 span 里，
            读到的文本会变成「DDeepSeek」——`who-answered` 那条 e2e 当场抓到 */}
        <span className="who-name">
          {mine ? t("你") : item.by ? (nameOf?.(item.by) ?? item.by) : agentId}
        </span>
      </span> : null}
      <div className="turn-body">
      {/**
        * **思考**（2026-08-12，作者要的形态学自 Hermes）。
        *
        * 作者：*「回复的时候还会有思考，还会有一个方块写 0 1 2 3 s……
        * 然后是 Thought briefly，可以点击展开。」*
        *
        * 两个状态，各说各的事：
        *   - **还在想**：动画与段落摘要更新。它回答的是「它没死，只是在想」——
        *     而那正是作者说的「否则我以为会话可能死掉了」。
        *   - **想完了**：收成一行「深度思考」与末段摘要，点开才是原文。
        *     **默认收起**：思考往往比答案长得多，摊开会把答案挤到屏幕外。
        *
        * **它不是回答**，所以不进气泡、字号更小、颜色更淡——
        * 一眼要能分出「这是它对自己说的」和「这是它对我说的」。
        */}
      {!mine && item.thinking && !hideThinking ? <ThinkingBlock text={item.thinking} ms={item.thinkingMs} active={!item.final && (item.thinkingActive ?? (!item.text && item.thinkingMs === undefined))} /> : null}
      <div className="bubble">
        {/**
          * **发完之后，附的图仍然看得见**（协议 4.14，2026-08-13，
          * 作者：*「能否放入到对话窗口里面？」*）。
          *
          * 只有一句文字的话，**「我到底附上没有」这个问题在发出去之后
          * 就再也答不了了**——而它恰恰是这条路上最容易出错的一环。
          *
          * 画在文字**上面**：先看见附了什么，再读那句话，
          * 与人打字时的顺序一致（图先粘进来，字后打）。
          */}
        {item.images && item.images.length > 0 ? (
          <ul className="turn-images">
            {item.images.map((src, i) => (
              <li key={i}>
                <img className="turn-image" src={src} alt={tf("这一轮附的第 {0} 张图", i + 1)} />
              </li>
            ))}
          </ul>
        ) : null}
        {/**
         * **只有 agent 的发言走 markdown。**
         *
         * 把用户输入也当 markdown 渲染，等于替他改写他说的话——
         * 他写的 `**这里**` 就是想让人看见那四个星号（多半正是在问它为什么报错）。
         */}
        {/**
         * **两边都走 markdown**（2026-08-14，作者定的：*「我输入的内容，
         * 也要写成 markdown 的格式」*）。
         *
         * 此前只有 agent 那侧走，理由是「把用户输入当 markdown 渲染等于替他改写
         * 他说的话——他写的 `**这里**` 可能正是在问它为什么报错」。
         * **那个取舍作者知道，并且选了另一边。**
         *
         * `.text` 必须落在 markdown 自己那个容器上，不能外面再包一层：
         * 「短问句不该被折行」那条判据是量 `.turn.user .text` 的 `scrollHeight`，
         * 包一层就会把里面段落的外边距一起算进去。
         */}
        <ChatResultImages.Provider value={generated?.kind==="some" ? [...generated.artifacts.map(f=>f.path), ...(generated.changes??[]).map(f=>f.path)] : []}>
        <AgentMarkdown
          executable={!mine && item.final}
          sourceId={item.id}
          text={mine ? linkedPrompt ? displayRouteMessage(linkedPrompt.instruction) : originalQuestion(displayRouteMessage(item.text)) : item.text}
          streaming={!mine && !item.final}
          {...(mine ? { className: "text" } : {})}
          {...(onOpenWeb ? { onOpenLocal: onOpenWeb } : {})}
        />
        </ChatResultImages.Provider>
        {linkedPrompt ? <details className="linked-script-snapshot">
          <summary aria-label={tf("本轮脚本快照：{0}", linkedPrompt.label)}>{tf("本轮脚本快照：{0}", linkedPrompt.label.split(/[\\/]/).pop() || linkedPrompt.label)}</summary>
          <pre>{linkedPrompt.context}</pre>
        </details> : null}
        {/**
          * **消息底下那张「网页预览」卡**（批 2，形状照作者的截图）。
          *
          * 只在**模型说完了**之后给：流式过程中地址常常只打了一半，
          * 那时冒出一张卡、地址还在自己变长，是最难看的一种闪烁。
          * 自己说的话不给——那是你自己打的链接，不需要我们再推荐一次。
          *
          * **批 3 起外网也给这张卡**（那一格开得了任意网站了）。
          * 而**直接点链接的去处没变**：本机进坞、外网去系统浏览器——
          * 那是长年的默认，改它是另一个决定。要在坞里开外网，
          * 走这张卡上的「在这儿打开」。
          */}
        {/**
          * **案例卡片**：展示正文明确提及的真实检索案例；本轮无案例数据时可复用本会话历史。
          * 数据由对话层从工具返回里收好传进来（`cases`），这里只管画。
          */}
        {cases && cases.length > 0 && onOpenWeb ? (
          <案例卡片们 案例们={cases} 载图廊根们={loadGalleryRoots} 取图={loadLocalImage} onOpen={onOpenWeb} onPick={onPickCase} />
        ) : null}
        {!mine && item.final && onOpenWeb && 头一条网址(item.text) ? (
          <网页卡
            url={头一条网址(item.text)!}
            onHere={onOpenWeb}
            onSystem={openSystemWeb}
          />
        ) : null}
        {/**
         * **还在说的时候给一个会动的记号**（2026-08-10）。
         *
         * 作者：*「回复的时候应该增加一个类似 hermes 的思考的动图。」*
         * 此前这里是一个静止的 `…`——它与「卡住了」长得一模一样，
         * 而这两件事人最想分清。
         */}
        {/**
         * **还在说的时候给一个会动的记号**（2026-08-10）。
         *
         * 作者：*「回复的时候应该增加一个类似 hermes 的思考的动图。」*
         * 此前这里是一个静止的 `…`——它与「卡住了」长得一模一样，
         * 而这两件事人最想分清。
         *
         * 它一度被撤下过：真链路上「回复到了它还在转」。
         * **根因不在这里**——是协议 `usage` 的 `.strict()` 校验抛出，
         * 掐掉了事件流，于是这一段的 `final` 永远关不掉。修掉那个之后它就正常了。
         */}
        {item.final ? null : <Thinking />}
        {/**
         * **这一句花了多少 token。**
         *
         * 作者：*「我们现在每次消耗的 token，其实也应该展示出来。」*
         * 项目概览的成本栏回答「这个项目一共花了多少」，
         * 而人在对话里想知道的是**这一句花了多少**——两个问题。
         *
         * **没有 `usage` 就什么都不显示**：缺席表示「不知道」
         * （自有订阅额度的 agent、或这一段本来就没有新的模型调用），
         * 显示成 0 是把「不知道」说成了「没花」。
         */}
      </div>
      {/** **这一轮生成了什么**（2026-08-26）：紧贴气泡下面，点一条进坞的「产物」格 */}
      {!mine && item.final && <ReplyScripts id={item.id}/>}
      {generated && onOpenArtifact ? <GeneratedStrip 产物={generated} onOpen={onOpenArtifact} review={turnReview} /> : null}
      {mine && (回显 || !item.final) ? <div className="turn-actions">{时间}</div> : null}

      {/**
       * **操作在这一段的下面**（2026-08-11 挪下来，作者提，仿 Codex）。
       *
       * 上一版浮在右上角——那是「这一段的装饰」的位置。
       * 放在下面读起来才是「对这一段能做什么」：先读完，再决定。
       *
       * **常驻，不做悬停才出现**：本项目已经因为这个被报过两次
       * 「没有这个功能」，而两次代码都是好的。
       */}
      {/**
       * **自己那句的操作靠右排在气泡下面，不撑宽气泡**（2026-09-29，作者批的）。
       *
       * 2026-08-12 起它对齐气泡左缘，代价是包裹层取「气泡 / 动作行」的大者——
       * 动作行多了带字的「回到这句之前」之后，「好」一个字的气泡被撑到约 180px。
       * 现在气泡与动作行是 `.turn-body` 里各自靠右的兄弟，谁也不决定谁的宽度（见 styles.css `.turn.user .turn-body`）。
       */}
      {item.final && !回显 ? (
        <div className="turn-actions">
          {时间}
          <CopyButton text={question} label={mine ? t("复制我说的这段") : t("复制这段回答")} />
          {!mine && item.branchEntryId && onBranch && !item.progress && !thoughtOnly ? (
            <Button variant="ghost" size="icon" className="branch-btn"
              aria-label={t("分支到新聊天")} data-tooltip={t("分支到新聊天")}
              onClick={() => onBranch(item.branchEntryId!)}>
              <分支图标 />
            </Button>
          ) : null}
          {/**
           * **只有自己说的话能改。**
           *
           * 改 agent 的回答再「发送」在语义上说不通——那不是你说的话。
           * 想让它换个说法，是再说一句，不是替它改口。
           */}
          {mine && onResend ? (
            <Button
              variant="ghost"
              size="icon"
              className="edit-btn"
              aria-label={t("修改")}
              onClick={() => 设编辑(linkedPrompt?.instruction ?? question)}
            >
              <铅笔图标 />
            </Button>
          ) : null}
          {/**
           * **回到这句之前**（2026-09-27，spec §2.1）：复制 / 修改之后，动作行里唯一带字的一颗。
           * 忙着时灰着、不藏——藏起来的话「刚才还在的按钮哪去了」又是一次「没有这个功能」。
           */}
          {mine && onRewind ? (
            <Button
              variant="ghost"
              size="inline"
              className="rewind-btn"
              aria-label={t("回到这句之前")}
              disabled={!!rewindBlocked}
              aria-description={rewindBlocked}
              onClick={() => onRewind(item.id)}
            >
              <回退图标 />
              <span className="rewind-label">{t("回到这句之前")}</span>
            </Button>
          ) : null}
          {/**
           * **用量摆在动作行的右端**（2026-08-12，学自 WorkBuddy）。
           *
           * 此前它单独占一行，夹在正文和动作之间——**把一段话和「对它做什么」
           * 隔开了**，而它自己只是个脚注。挪到这一行的尾巴上，
           * 正文与动作就贴在一起了。
           */}
          {item.final && item.usage ? <TurnUsage usage={item.usage} /> : null}
        </div>
      ) : null}
      </div>
    </div>
  )
}

/**
 * 思考中的动记号。**三个点依次起伏**——Hermes 那个的形态，不抄它的实现。
 *
 * 用 CSS 动画而不是逐帧的 gif／svg：一张动图在暗色主题下要么发白边、
 * 要么得再准备一张，而这三个点跟着 `currentColor` 走。
 *
 * **文字也要有**（`.sr-only`）：一个只靠动画表达的状态，读屏用户拿不到。
 */
function Thinking() {
  return (
    <span className="thinking" role="status">
      <span className="sr-only">{t("正在思考")}</span>
      <span className="dot" aria-hidden="true" />
      <span className="dot" aria-hidden="true" />
      <span className="dot" aria-hidden="true" />
    </span>
  )
}

/**
 * 你在内核里自己敲的一段，在对话里留下的一行痕迹（笔记本，2026-08-26）。
 *
 * 笔记本里有完整 cell（代码 + 输出），对话里只留一行痕迹（没有不可见的行动）——
 * 敲了什么、跑没跑完、错没错，一眼看到；完整的代码与富输出去笔记本那格看。
 */
function CellNoteRow({ item }: { item: Extract<TranscriptItem, { type: "cell" }> }) {
  /**
   * **取第一条非空行，不是字面第一行**（2026-08-26 审查补）。
   * 代码以空行开头很常见（比如从别处粘贴过来），字面第一行会是空的——
   * 那一行痕迹本该「一眼看到敲了什么」，一个空 `<code>` 什么都没说。
   */
  const 代码行 = item.code.split("\n")
  const 首行索引 = 代码行.findIndex((行) => 行.trim() !== "")
  const 首行 = 首行索引 >= 0 ? 代码行[首行索引]!.trim() : ""
  const 有更多 = 首行索引 >= 0 && 首行索引 < 代码行.length - 1
  const 语言名 = item.language === "R" ? "R" : "Python"
  return (
    <div className="turn-cellnote" data-cell-id={item.id}>
      {tf("你在 {0} 内核里跑了", 语言名)}{" "}
      <code>
        {首行}
        {有更多 ? "…" : ""}
      </code>
      {item.status === "error" ? " · " + t("报错") : item.status === "running" ? " · " + t("运行中") : ""}
    </div>
  )
}


/** 折叠前展示的结果行数。**十几行足够判断发生了什么**，再多就该主动展开 */
const TOOL_RESULT_HEAD_LINES = 12
/** 入参摘要的字符上界 */
const TOOL_INPUT_MAX = 200

/**
 * 状态的**文字**标签。
 *
 * 图形符号（…/✓/✗）留着，但不能只有它——DESIGN.md 的
 * 「no meaning conveyed by color alone」同样适用于「只靠一个符号」。
 * 无障碍树里必须能读到「执行中 / 成功 / 失败」。
 */
const TOOL_STATUS = {
  running: { mark: "…", label: msgid("执行中") },
  ok: { mark: "✓", label: msgid("成功") },
  error: { mark: "✗", label: msgid("失败") },
} as const
/** 被停下的那一步（停止 / 调整方向，2026-09-25）：没做完，但不是它自己错了——不写「失败」 */
const TOOL_INTERRUPTED = { mark: "■", label: msgid("已中断") } as const

/**
 * 这一条跑了多久。**没有开始时刻就什么都不说**——
 * 拿「现在」当开始时刻会让一条跑了二十分钟的命令显示成「0 秒」，
 * 而看起来很确定的错比明说不知道坏得多。
 *
 * 一秒以内不显示：那个数每次都不一样，除了闪之外不提供任何判断依据。
 */
function useElapsed(item: Extract<TranscriptItem, { type: "tool" }>): string | undefined {
  const 在跑 = item.status === "running" && item.startedAt !== undefined
  const now = useTick(在跑)
  if (item.startedAt === undefined) return undefined
  const 止 = item.status === "running" ? now : item.endedAt
  if (止 === undefined) return undefined
  const ms = 止 - item.startedAt
  if (ms < 1000) return undefined
  return formatDuration(ms)
}

/**
 * **每秒一跳的当前时刻**——只在有东西真的在跑时才跳。
 *
 * 没有运行中的工具时**不装定时器**：一个永远在跳的 setInterval 会让
 * 整个对话区每秒重渲染一次，而屏幕上没有任何东西在变。
 */
function useTick(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

/**
 * 一次工具调用的呈现。
 *
 * 三条纪律，都是踩过或读到的：
 *
 * 1. **长结果默认折叠** —— 一次 `bash` 的输出能把整个对话区淹掉。
 * 2. **截断必须出声，且说清省了多少**（规格 7.5）。一个省略号不构成说明——
 *    Rho 的每个预览字段都配一个显式的 `*_truncated` 布尔，而不是让读者
 *    从标点里猜。这里给的是行数。
 * 3. **失败不许静默** —— `status: "error"` 而 `result` 为空时，界面上此前
 *    什么都不显示，等于一次失败被吞掉。宁可说「没有给出原因」，
 *    也不能让它看起来什么都没发生。
 */
/**
 * 一次工具调用。**整块可折叠**（2026-08-10）。
 *
 * 作者：*「dawn-science 回复的时候我会看到很多 Linux 的命令，
 * 这个在 codex 和 claude 里面，都是可以折叠的。」*
 *
 * ## 默认折叠，**但报错的默认展开**
 *
 * 折叠是为了让对话读得下去——一次分析可能有几十次工具调用，全摊开就没法看了。
 * 但**失败必须出声**（规格 7.5）：一个折叠起来的错误等于没报错，
 * 人要一条条点开才知道哪里出了问题，那正是把「出声」变成「藏着」。
 *
 * 所以判据不是「好不好看」，是**这一条要不要被看见**：
 *   - `error` → 默认展开
 *   - 其余（running / ok）→ 默认折叠，收成一行摘要
 *
 * 折叠状态是**每一条自己的**，不做全局「全部展开」——那会让人一按之后
 * 对话瞬间变成几千行，而他想看的只是其中一条。
 */
export function ToolRow({
  item,
  在组里 = false,
  展开 = false,
  summary,
  headingLinks,
  headingIcon,
}: {
  item: Extract<TranscriptItem, { type: "tool" }>
  /** 窄子面板的可读摘要。真实名称、入参和结果在展开区保留；主区默认不变。 */
  summary?: {label: string; detail: string; keepDetailOpen?: boolean} | undefined
  headingLinks?: React.ReactNode
  headingIcon?: React.ReactNode
  /** 全文搜索跳到这一行（2026-09-27）：参数与输出都要看得见，输出也不折 */
  展开?: boolean
  /**
   * 在「连续几条折成一行」的那一组里（2026-09-15）。**组里的一律先收着，失败的也不自己弹开**：
   * 作者选的是「失败只在汇总行里红字出声、点开才看是哪条」——点开组看到的该是逐条一行，
   * 而不是三段报错输出一起摊开。哪条失败由它自己那道红线和「失败」二字说。
   */
  在组里?: boolean
}) {
  const { mark, label: 状态msgid } = item.interrupted ? TOOL_INTERRUPTED : TOOL_STATUS[item.status]
  /**
   * **被停下的那一步不是「失败」**（2026-09-25 复审 I-2）。协议里它仍是 `status: "error"`（没做完），
   * 但对错固定红绿——红说的是「它错了」，而它是被你停下的。所以：不挂 `error` 类（不画红线、不写红字）、
   * 不自己弹开、不补那句「失败了但没给原因」。只换字不换长相，等于没分开。
   */
  const skillRead = item.status === "ok" && !item.interrupted ? item.skillRead : undefined
  const 失败 = item.status === "error" && !item.interrupted
  // **表是模块级常量**：在那里 `t()` 会在 `loadLang()` 之前跑，取到的是默认语言
  const label = t(状态msgid)
  const 用时 = useElapsed(item)
  const input = summarize(item.input)
  const command = summary ? processToolCommand(item) : undefined
  const rawInput = typeof command === "string" ? { text: command, truncated: false } : input
  /**
   * **报错的默认展开。** 用 `item.status` 做初值而不是在 effect 里改——
   * 后者会让错误先折叠一帧再弹开，那一帧的闪动比不折叠更难受。
   */
  const [open, setOpen] = useState(失败 && !在组里)
  /**
   * **跑着跑着才失败的，也要弹开**（2026-09-15 查到）。真实的一条工具调用总是先以 `running` 挂载、
   * 结束时才变 `error`——上面那个初值只管得了「挂载时就已经是错」的那种（打开旧会话），
   * 于是正在看的这一轮里失败的那条**从来没有自己展开过**。单元测试只喂了初值为 error 的条目，没抓到。
   * 这里只在「变成 error」的那一刻展开一次，人之后手动收起不会被再弹开。
   */
  const 上次状态 = useRef(item.status)
  useEffect(() => {
    if (失败 && 上次状态.current !== "error" && !在组里) setOpen(true)
    上次状态.current = item.status
  }, [item.status, 失败, 在组里])
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!展开) return
    setOpen(true)
    setExpanded(true)
  }, [展开])
  const result = foldResult(item.result, expanded)
  /**
   * 「复制这段输出」要的纯文字：去颜色码、回车进度条只留最后一帧——与 `<AnsiText>` 画出来的同一套规则
   * （`collapseCarriageReturns` 按行作用，预览截前 N 行不影响两边一致）。
   * 缓存住：工具行在流式回复里每一帧都重渲染，结果本身却不变。
   */
  const 复制文字 = useMemo(() => (item.result === undefined ? "" : stripAnsi(item.result)), [item.result])

  const head = (
    <Button
      variant="ghost"
      size="inline"
      className="tool-head"
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
    >
      {headingIcon ?? <三角图标 className={`caret${open ? " open" : ""}`} />}
      <span className="tool-name">
        {headingIcon ? null : mark} {summary?.label ?? (item.name === "skill_read" && skillRead ? t("技能说明") : item.name)}
      </span>
      {/* 有用途时将它留在标题里。原命令和日志放在展开区。 */}
      {(!open || summary?.keepDetailOpen) && (summary ? summary.detail : input.text) ? <>
        {headingIcon ? <span className="response-row-separator" aria-hidden="true">·</span> : null}
        <span className="tool-peek">{summary ? summary.detail : input.text}</span>
      </> : null}
      {用时 ? (
        /**
         * **「已经跑了多久」**（②-B · R2）。
         *
         * 作者：*「可以，不设默认超时，但把『已经跑了多久』显示出来，
         * 中止交给你按。」* 这一句是**成对的**——没有这个数，
         * 「还在跑」与「卡死了」在界面上长得一模一样，
         * 而人要按的那个「停止」就成了一次没有依据的赌。
         */
        <span className="tool-elapsed" title={item.status === "running" ? t("已经跑了") : t("耗时")}>
          {item.status === "running" ? tf("已跑 {0}", 用时) : 用时}
        </span>
      ) : null}
      <span className="tool-status">{label}</span>
      {/**
       * **还在跑的时候要有东西在动**（2026-08-12，作者提）。
       *
       * 作者：*「有些会话会思考以及执行很多时间……否则我以为会话可能死掉了。」*
       *
       * 旁边那个秒表已经在走，但**数字变化太安静**——人扫一眼看不出它在动。
       * 一个会动的记号才是「它还活着」这句话的形状。
       * 复用发言那三个点：同一件事在界面上只有一种长相。
       */}
      {item.status === "running" ? <Thinking /> : null}
    </Button>
  )
  return (
    <div
      className={`tool ${item.interrupted ? "interrupted" : item.status}${open ? " open" : ""}${headingIcon ? " response-tool" : ""}`}
      data-item-id={item.id}
      data-tool-name={item.name}
      data-status={item.status}
      data-interrupted={item.interrupted ? "true" : undefined}
    >
      {/**
       * 折叠开关就是这一行本身。**整行可点**——只让那个小三角可点，
       * 等于给了一个 8×8 的靶子。
       */}
      {headingLinks ? <div className="response-tool-heading">{head}{headingLinks}</div> : head}

      {skillRead ? <SkillReadSummary receipt={skillRead} /> : null}
      {open ? (
        <div className="tool-body">
          {skillRead ? <SkillReadDetails receipt={skillRead} /> : null}
          {summary ? <p className="hint">{item.name}</p> : null}
          {rawInput.text ? <pre className="tool-input">{rawInput.text}</pre> : null}
          {rawInput.truncated ? <span className="hint">{t("入参已截断")}</span> : null}

          {item.resultTruncated ? (
            <p className="hint tool-spill">
              {/* **这一行是修复的证据。** 修复前 runtime 层砍掉 2000 字符之后的内容且
                  不留痕迹，界面却在说「还有 N 行」——那个数是对残缺品数出来的 */}
              {item.resultBytes === undefined ? t("输出已截断") : tf("输出共 {0}，已截断", formatBytes(item.resultBytes))}
              {item.fullOutputPath ? tf("；完整内容：{0}", item.fullOutputPath) : t("，且未能保存全文")}
            </p>
          ) : null}

          {result ? (
            <>
              {/* 命令输出与报错是最常被复制走的东西——贴进搜索框或另一段对话 */}
              {/* 工具结果里也会带颜色码（run_code 的 traceback、命令行输出）：画成颜色，复制时只要文字 */}
              <CopyButton text={复制文字} label={t("复制这段输出")} />
              <pre className="tool-result">
                <AnsiText text={result.text} />
              </pre>
              {result.hidden > 0 ? (
                <Button
                  variant="text"
                  size="inline"
                  className="tool-expand"
                  onClick={() => setExpanded((v) => !v)}
                  aria-expanded={expanded}
                >
                  {expanded ? t("收起") : tf("展开全部（还有 {0} 行）", result.hidden)}
                </Button>
              ) : null}
            </>
          ) : 失败 ? (
            // 失败且无正文。**这一支是本次修复的重点**：此前它渲染成空白
            <p className="caveat">{t("这次调用失败了，但没有给出原因")}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 连续几条工具调用折成的那一行（2026-09-15，作者选的形状）。
 *
 * ```
 * › ✓ 运行了 9 条命令 · 1 条失败(红)          共 26 秒
 * › … 正在运行第 6 条：quota -s …             ⠋
 * ```
 *
 * - **失败只在这一行里红字出声**，点开才看是哪条（作者定的；单独一条报错仍默认展开，见 `ToolRow`）。
 * - **收着的时候组里一条都不画**：整组只占一行，这是折叠的全部意义。
 * - 展开后就是原来的逐条 `ToolRow`，每条还能再点开看输出。
 * - 在跑的时候说「第几条、在跑什么」：只写「运行了 N 条」会让人以为已经跑完了。
 */
/** 工具组也 memo：`分组转录` 每次都 `slice` 出新数组，按元素身份比（2026-09-22） */
export const ToolGroupRow = memo(
  ToolGroupRowImpl,
  (a, b) => a.命中 === b.命中 && a.tools.length === b.tools.length && a.tools.every((x, i) => x === b.tools[i]),
)

function ToolGroupRowImpl({
  tools,
  命中,
}: {
  tools: Extract<TranscriptItem, { type: "tool" }>[]
  /** 全文搜索跳到组里的这一条（2026-09-27）：组展开、那一行也展开 */
  命中?: string | undefined
}) {
  useStore($lang)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (命中) setOpen(true)
  }, [命中])
  const 汇 = 汇总工具组(tools)
  const 短句 = 工具组人话(tools)
  const 当前运行文案 = 短句.find((x): x is Extract<typeof x, { kind: "running" }> => x.kind === "running")
  const [保留运行文案, 设保留运行文案] = useState(当前运行文案)
  const 最近开始时间 = tools.at(-1)?.startedAt
  useEffect(() => {
    if (当前运行文案) {
      if (保留运行文案?.label !== 当前运行文案.label) 设保留运行文案(当前运行文案)
      return
    }
    if (!保留运行文案) return
    const elapsed = 最近开始时间 === undefined ? 150 : Date.now() - 最近开始时间
    const timer = setTimeout(() => 设保留运行文案(undefined), Math.max(0, 150 - elapsed))
    return () => clearTimeout(timer)
  }, [当前运行文案?.label, 保留运行文案?.label, 最近开始时间])
  const 显示运行文案 = 当前运行文案 ?? 保留运行文案
  return (
    <div className={`tool-group${open ? " open" : ""}`} data-running={显示运行文案 ? "true" : "false"}>
      <Button
        variant="ghost"
        size="inline"
        className="tool-group-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="tool-name">{显示运行文案 ? TOOL_STATUS.running.mark : TOOL_STATUS.ok.mark}</span>
        {显示运行文案 ? (
          <span className="tool-peek">{tf("正在运行 · {0}", 显示运行文案.label)}</span>
        ) : (
          <span className="tool-group-say">
            {tf("已执行 {0} 步 · {1}", 汇.条数, 汇.全是命令 ? "Shell" : t("工具"))}
          </span>
        )}
        {汇.失败 > 0 ? <span className="tool-group-failed">{tf("· {0} 条失败", 汇.失败)}</span> : null}
        {汇.总毫秒 !== undefined && 汇.总毫秒 >= 1000 ? (
          <span className="tool-elapsed" title={t("耗时")}>{tf("共 {0}", formatDuration(汇.总毫秒))}</span>
        ) : null}
        {显示运行文案 ? <Thinking /> : null}
        <三角图标 className={`caret${open ? " open" : ""}`} />
      </Button>
      {!open ? tools.filter(x => x.status === "ok" && !x.interrupted && x.skillRead).map(x =>
        <SkillReadSummary key={x.id} receipt={x.skillRead!} />) : null}
      {open ? (
        <div className="tool-group-body">
          {tools.map((x) => (
            <ToolRow key={x.id} item={x} 在组里 {...(x.id === 命中 ? { 展开: true } : {})} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** 按行折叠结果，并如实返回**被藏起来多少行** */
function foldResult(
  result: string | undefined,
  expanded: boolean,
): { text: string; hidden: number } | undefined {
  if (result === undefined) return undefined
  const lines = result.split("\n")
  const hidden = Math.max(0, lines.length - TOOL_RESULT_HEAD_LINES)
  if (expanded || hidden === 0) return { text: result, hidden }
  return { text: lines.slice(0, TOOL_RESULT_HEAD_LINES).join("\n"), hidden }
}

/**
 * 工具入参的一行摘要。**不展开整个对象**——那会把对话区淹掉。
 *
 * 返回值带 `truncated`，因为调用方需要**说出来**，而不是靠省略号暗示。
 */
function summarize(input: unknown): { text: string; truncated: boolean } {
  if (input === undefined || input === null) return { text: "", truncated: false }
  if (typeof input === "string") return clip(input)
  const o = input as Record<string, unknown>
  // 常见工具的主参数直接提出来——`bash` 看命令、读写文件看路径、搜索看模式
  const first = o.command ?? o.path ?? o.pattern ?? o.file_path
  if (typeof first === "string") return clip(first)
  return clip(JSON.stringify(input))
}

function clip(s: string): { text: string; truncated: boolean } {
  return s.length > TOOL_INPUT_MAX
    ? { text: `${s.slice(0, TOOL_INPUT_MAX)}…`, truncated: true }
    : { text: s, truncated: false }
}

/**
 * 开场建议。
 *
 * **每一条都必须是这个工作台真能做的事**——照抄通用聊天应用那种
 * 「写一首诗」「解释量子力学」，第一次点下去就会暴露它不是给那个用的。
 * 这四条对应四种起手：看清现状 → 读数据 → 做分析 → 落成文字。
 */
const OPENERS: readonly { 标题: string; 说明: string; 发出去的话: string }[] = [
  { 标题: msgid("看看这里有什么"), 说明: msgid("先摸清工作区"), 发出去的话: msgid("看一下当前工作区里有哪些文件和数据，说说它的结构。") },
  { 标题: msgid("读一份数据"), 说明: msgid("字段、规模、缺失"), 发出去的话: msgid("找到工作区里的数据文件，读进来，告诉我它有多少行、哪些字段、缺失情况如何。") },
  { 标题: msgid("做一次探索性分析"), 说明: msgid("分布与异常"), 发出去的话: msgid("对工作区里的数据做一次探索性分析：分布、相关性、明显的异常值。") },
  { 标题: msgid("把结果写成说明"), 说明: msgid("给人看的那一版"), 发出去的话: msgid("把目前得到的结果整理成一段能给别人看的说明，写清楚做了什么、发现了什么。") },
]

/** 还没有任何会话时的主区域。**给出下一步动作，而不是一片空白。** */
export function EmptyConversation({
  workspaceIntent,
  agents,
  agentLabel,
  agentKind,
  onStart,
  onToggleDock,
  dockOpen,
  权限,
  引用文件,
  护粘贴,
  onOpenReference,
  onEnhance,
  onCancelEnhance,
  enhanceReason,
  onOpenSettings,
  onOpenSetup,
  onPickDirectory,
  workspaceMenu,
  先出方案,
}: {
  workspaceIntent?: { path: string | undefined; remote?: SessionSummary["remote"] } | undefined
  agents: readonly string[]
  /** agent id → 该怎么称呼（`ds-chat` → `DeepSeek`）。缺省时用 id */
  agentLabel?: ((agentId: string) => string) | undefined
  /**
   * 每一个候选各是哪一路（2026-08-19 作者要的）。
   * **这一屏自己不看它，只是转手给 `AgentPill`**。
   */
  agentKind?: ((agentId: string) => SessionSummary["kind"] | undefined) | undefined
  /** 掀开／收起底部终端。**与 composer 上那颗、命令面板那条是同一个动作** */
  onToggleDock?: (() => void) | undefined
  /** 空态屏上那颗权限改的是默认（2026-08-23） */
  权限?: { 当前: 权限档; onPick: (档: 权限档, 也作为默认: boolean) => void } | undefined
  /** 坞开没开——「终端」那颗的按下态，与对话里那颗同一副 */
  dockOpen?: boolean | undefined
  /** `@` 引用：选了工作目录才有源；没有就在菜单里说清 */
  引用文件?: 引用文件源 | undefined
  护粘贴?: boolean | undefined
  onOpenReference?: ((path: string) => void) | undefined
  /** 提示词增强（2026-08-21）。空态屏用配置里第一个 API 模型 */
  onEnhance?: ((req: { text: string; mode: EnhanceMode; requestId: string }) => Promise<EnhanceOutcome>) | undefined
  onCancelEnhance?: ((requestId: string) => Promise<unknown>) | undefined
  /** 做不了增强时的理由（没 key 等）；给了就灰着显示，按钮本身常驻 */
  enhanceReason?: string | undefined
  /**
   * 第二个参数给了的话，**建完之后把这句话真的发出去**。
   * 第三个是工作目录（2026-08-12）——**给了就归「项目」，不给就归「会话」**。
   */
  /**
   * **返回 Promise 就能被等**（2026-08-13）。
   *
   * 建会话 + 发第一句是**一个意图**：话没送出去，这段对话就不该存在，
   * 而人打的字和挑的图也不该跟着消失。能等，才能在失败时把它们还回去。
   */
  onStart: (
    agentId: string,
    firstMessage?: string,
    workspace?: string,
    images?: readonly 图片来源[],
    /** 空态排队的外部文件（2026-08-25）：会话建出来之后由 App 落盘、拼 `@`——空态自己没有 sessionId */
    files?: readonly 排队的外部文件[],
  ) => void | Promise<void>
  /**
   * 弹原生目录选择器（2026-08-12）。**不给就不画那颗 chip**。
   *
   * 作者：*「默认的 App 的面板，也应该和新建任务一样，带有一个选择工作目录，
   * 因为只有选择了，才归类为项目，如果不选择目录，那么就是会话。」*
   * ——**归类的那个决定应该在开口之前就能做**。
   */
  onPickDirectory?: ((path?: string) => Promise<string | null>) | undefined
  workspaceMenu?: WorkspaceMenuData | undefined
  onOpenSettings: () => void
  onOpenSetup?: (() => void) | undefined
  /**
   * 空态那颗「先出方案」（2026-09-27）：按下只是记住「第一句按先出方案发」，由 App 在会话建出来、第一句发出去之前打开。
   * `不能的原因`：选的 agent 不是 native 时给。
   */
  先出方案?: { on: boolean; 不能的原因?: string | undefined; onToggle: (on: boolean) => void } | undefined
}) {
  const remote = workspaceIntent?.remote
  const [remoteAgent, setRemoteAgent] = useState<string>()
  const first = remote && remoteAgent && agents.includes(remoteAgent) ? remoteAgent : agents[0]
  // 新建任务这一屏的附栏也报行数：坞里那张跟着排（2026-09-29，见 `footer-rows.ts`）
  const 空态附栏ref = use报主区附栏行数(true)
  /** 这一屏的草稿。**不进 `$drafts`**：那份是按会话分的，而这里还没有会话 */
  const [草稿, 设草稿] = useState("")
  const 全部斜杠 = useStore($slashItems)
  // 还没有会话：没有上下文可压，不列 `/compact`
  const 斜杠单 = useMemo(() => 按能压滤(全部斜杠, false), [全部斜杠])
  const [斜杠选中, 设斜杠选中] = useState(0)
  const [斜杠关了, 设斜杠关了] = useState(false)
  const 输入框 = useRef<HTMLTextAreaElement>(null)
  const [光标, 设光标] = useState(0)
  const [艾特选中, 设艾特选中] = useState(0)
  const [艾特关了, 设艾特关了] = useState(false)
  const 艾特位 = !艾特关了 ? 在打艾特(草稿, 光标) : undefined
  const 艾特态 = use艾特候选(艾特位?.query, 引用文件)
  const 写回 = (r: { draft: string; caret: number }) => {
    设草稿(r.draft)
    设艾特选中(0)
    requestAnimationFrame(() => {
      输入框.current?.setSelectionRange(r.caret, r.caret)
      设光标(r.caret)
    })
  }
  /**
   * 还没建任务，所以工作目录先记在这一屏上（2026-08-12）。
   * 发出去的那一刻它跟着 `onStart` 一起走——**归到哪一栏由它决定**。
   */
  const [工作目录, 设工作目录] = useState<string | undefined>(workspaceIntent?.path)
  useLayoutEffect(() => {
    if (workspaceIntent) 设工作目录(workspaceIntent.path)
  }, [workspaceIntent])
  /** 与对话里那份同一个理由（2026-08-25）：插过文件路径也算「带上了」 */
  const [空态附过, 设空态附过] = useState(false)
  /**
   * 这一屏粘/挑进来、还没发出去的图（2026-08-13）。
   *
   * 与对话里那份是两个 state，**因为它们的生命周期不同**：
   * 这一份在「第一句话发出去、会话建出来」的那一刻整个消失。
   */
  const [空态图, 设空态图] = useState<待发的图[]>([])
  /** 空态排队的外部文件（2026-08-25 作者实测在空态粘 / 拖没反应——原来的「空态不收」边界撤了） */
  const [空态文件, 设空态文件] = useState<排队的外部文件[]>([])
  const welcomeRecoveries = useRef<{ text?: string | undefined; images: readonly 待发的图[]; files: readonly 排队的外部文件[] }[]>([])
  const flushWelcomeRecoveries = () => {
    if (输入框.current?.dataset.composing === 'true' || !welcomeRecoveries.current.length) return
    const returned = welcomeRecoveries.current
    welcomeRecoveries.current = []
    设草稿(current => [...returned.map(value => value.text ?? ''), current].filter(value => value.trim()).join("\n\n"))
    设空态图(current => [...returned.flatMap(value => value.images), ...current])
    设空态文件(current => [...returned.flatMap(value => value.files), ...current])
  }
  const recoverWelcome = (text: string | undefined, images: readonly 待发的图[], files: readonly 排队的外部文件[]) => {
    welcomeRecoveries.current.push({ text, images, files })
    flushWelcomeRecoveries()
  }
  const [空看大图, 设空看大图] = useState<待发的图 | undefined>(undefined)
  const [空高亮滚, 设空高亮滚] = useState(0)
  const 空插令牌 = useCallback((令牌们: readonly string[]) => {
    if (令牌们.length === 0) return
    // 尾随一个空格：插完光标若正停在令牌末尾，会被 `在打艾特` 当成「正在打的 @」——菜单弹开、chip 不进栏（2026-08-25 作者截图）
    const 添 = 令牌们.map((t) => `@${t}`).join(" ") + " "
    设草稿((前) => (前 ? (/\s$/.test(前) ? `${前}${添}` : `${前} ${添}`) : 添))
  }, [])
  const 空收 = useCallback((files: readonly File[]) => {
    if (files.length === 0) return
    const 新的 = files.map((f) => {
      const p = window.dawn?.pathForFile?.(f) ?? ""
      return { 名: f.name || "未命名", 令牌: 可令牌名(f.name || "未命名"), 字节数: f.size, ...(p ? { 源路径: p } : { file: f }) }
    })
    设空态文件((前) => [...前, ...新的])
    空插令牌(新的.map((x) => x.令牌))
  }, [空插令牌])
  const 空源收 = useCallback((路径们: readonly string[]) => {
    const 新的 = 路径们.map((p) => {
      const 名 = p.split("/").pop() || "未命名"
      return { 名, 令牌: 可令牌名(名), 字节数: 0, 源路径: p }
    })
    设空态文件((前) => [...前, ...新的.filter((x) => !前.some((y) => y.源路径 === x.源路径))])
    空插令牌(新的.map((x) => x.令牌))
  }, [空插令牌])
  const { pasteFilename, pasteImageText } = useComposerPaste("welcome", (value, caret) => {
    设草稿(value)
    设光标(caret)
  }, 空源收, 护粘贴 ?? 引用文件?.护粘贴 ?? true)
  /** 第一句话没发出去的原因。**摆在输入卡旁边**，不是丢进某个角落的提示 */
  const [开场出错, 设开场出错] = useState<string | undefined>(undefined)
  const { receive, deferSend } = useComposerImages("welcome", 输入框, 设空态图, 设开场出错)
  const 空uri收 = useCallback((dt: DataTransfer | null): boolean => {
    const 列 = (dt?.getData("text/uri-list") ?? "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("file://"))
    if (列.length === 0) return false
    空源收(列.map((u) => decodeURIComponent(new URL(u).pathname)))
    return true
  }, [空源收])
  const 空系统收 = useCallback(() => {
    void window.dawn?.clipboardFiles?.().then((路径们) => {
      if (路径们 && 路径们.length > 0) 空源收(路径们)
    }).catch(() => {})
  }, [空源收])
  useEffect(() => {
    const onDragover = (e: DragEvent) => {
      if ([...(e.dataTransfer?.items ?? [])].some((it) => it.kind === "file")) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      if (e.defaultPrevented) return
      // 落在坞里那段对话上的归它（侧边对话，2026-09-24）
      if (e.target instanceof Element && e.target.closest(".side-chat")) return
      const files = droppedAttachments(e)
      if (files.length === 0) return
      const 图 = files.filter((f) => f.type.startsWith("image/"))
      receive(图)
      空收(files.filter((f) => !f.type.startsWith("image/")))
    }
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return
      if (e.target instanceof Element && e.target.closest(".composer-box, input, textarea, [contenteditable=true]")) return
      // 落在坞里那段对话上的归它（侧边对话，2026-09-24）
      if (e.target instanceof Element && e.target.closest(".side-chat")) return
      const files = [...(e.clipboardData?.files ?? [])]
      if (files.length === 0) {
        if (空uri收(e.clipboardData)) {
          e.preventDefault()
          return
        }
        空系统收()
        return
      }
      e.preventDefault()
      const 图 = files.filter((f) => f.type.startsWith("image/"))
      if (图.length && 图.length === files.length) pasteImageText(输入框.current, e.clipboardData)
      receive(图)
      空收(files.filter((f) => !f.type.startsWith("image/")))
    }
    document.addEventListener("dragover", onDragover)
    document.addEventListener("drop", onDrop)
    document.addEventListener("paste", onPaste)
    return () => {
      document.removeEventListener("dragover", onDragover)
      document.removeEventListener("drop", onDrop)
      document.removeEventListener("paste", onPaste)
    }
  }, [空收, 空uri收, 空系统收, pasteImageText, receive])
  const [空态拖着, 设空态拖着] = useState(false)
  const [增强说明, 设增强说明] = useState<string | undefined>(undefined)
  /** 与对话屏同一条（2026-09-08）：撤回栈属于框里这一版草稿，发出去就作废 */
  const [发过几次, 设发过几次] = useState(0)
  /**
   * **开场卡 / 换 agent 也要带上排队的图和文件**（审查 debug J6）。此前这两条路只把文本草稿交给
   * `onStart`,粘/拖进来还没发的图和文件被静默丢掉——与「打字发送」那条(上面 6028 一带)口径不一致。
   * 抽成一处:快照 → 乐观清空 → 失败还回去,三条路(打字发送、开场卡、换 agent)从此同一个出口。
   */
  const 提交开场 = useComposerCallback((agent: string, 文本: string | undefined) => {
    const 这次的图 = 空态图
    const 这次的文件 = 空态文件
    设空态图([])
    设空态文件([])
    设空态附过(false)
    设开场出错(undefined)
    void Promise.resolve(
      这次的文件.length > 0
        ? onStart(agent, 文本, 工作目录, 这次的图.map(报给协议), 这次的文件)
        : 这次的图.length > 0
          ? onStart(agent, 文本, 工作目录, 这次的图.map(报给协议))
          : onStart(agent, 文本, 工作目录),
    ).catch((e: unknown) => {
      设开场出错(e instanceof Error ? e.message : String(e))
      recoverWelcome(undefined, 这次的图, 这次的文件)
    })
  })
  const 开场 = (agent: string, 文本: string | undefined) => {
    if (!deferSend(() => 提交开场(agent, 文本))) 提交开场(agent, 文本)
  }
  return (
    <div className="conversation empty-conv">
      {first ? (
        <div className="welcome">
          <img className="welcome-mark" src={rpIcon} alt="" aria-hidden="true" />
          <h2 className="welcome-title">{t("今天想分析什么？")}</h2>
          <p className="welcome-sub">{remote ? t("发送第一条消息后，将在此服务器项目中创建会话。") : t("直接输入问题，按需选择本机文件夹。")}</p>

          {/**
           * 建议卡片。**点了要真的发生事情**——建会话，并把这句话发出去。
           * 只把文字填进输入框是做不到的：空态根本没有输入框。
           *
           * **工作目录必须跟着走**（2026-08-13 修，作者报的）：
           * *「这四个，无论你是否选择文件夹，都会进入到会话里面。」*
           *
           * 这一行此前只传两个参数，第三个（`工作目录`）漏了。
           * 于是「选了文件夹 → 归项目」这条规则**只对手打的那句话成立**，
           * 对这四张卡不成立——而它们恰恰是这一屏最显眼的四个入口。
           *
           * 归类的判据一共只有一处（`onStart` 的第三个参数给没给），
           * **调用点漏传就等于悄悄改了规则**，而且不报错。
           */}
          <ul className="openers">
            {OPENERS.map((o) => (
              <li key={o.标题}>
                <Button
                  variant="outline"
                  size="card-compact"
                  onClick={() => 开场(first, t(o.发出去的话))}
                >
                  <span className="opener-title">{t(o.标题)}</span>
                  <span className="opener-sub">{t(o.说明)}</span>
                </Button>
              </li>
            ))}
          </ul>

          {/**
            * **空态也是一个对话窗口**（2026-08-12，作者提）。
            *
            * 作者：*「不要上来就是用 Deepseek 开始，而是要直接是对话窗口。」*
            *
            * 上一版这里是一颗 `＋ 用 DeepSeek 开始`——**它多要了一步**：
            * 人已经知道自己要说什么了，却得先回答「用谁」。
            * 而「用谁」在 composer 的 pill 上一直都能改，**且大多数时候不需要改**。
            * WorkBuddy 的新建任务页就是这样：标题 + 一排起手 +
            * **一个能直接打字的输入卡**。
            *
            * **卡的几何只有一个家**：这里复用的是同一套类名
            * （`.composer` / `.composer-box` / `.composer-field`），
            * 不同的只是行为——这一屏没有历史可翻，也没有按会话分的草稿。
            */}
          <form
            className={`composer${空态拖着 ? " dropping" : ""}`}
            /* 与对话里那一份同一副做法——**同一件事不该有两种手感** */
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return
              e.preventDefault()
              设空态拖着(true)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) 设空态拖着(false)
            }}
            onDrop={(e) => {
              const 图们 = 捡出图片文件(e.dataTransfer).filter(externalDropFile)
              设空态拖着(false)
              if (图们.length === 0) return
              e.preventDefault()
              receive(图们)
            }}
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              if (deferSend(() => form.requestSubmit())) return
              // **与对话里那一份同一条**：组词期间不同步，发送就只能信 DOM（2026-09-18）
              let t = (输入框.current?.value ?? 草稿).trim()
              const 原话 = t
              // **只有图、没有字也算一句话**（与对话里那一份同一条）
              if (!t && 空态图.length === 0 && 空态文件.length === 0) return
              /**
               * `/plan`（先出方案，2026-09-27）：与对话里那一份同一条——界面拦下、切开关、余下的照常发。
               * （这一段里 `t` 盖住了 i18n 的 `t`，不许调 `t()`；原因句由 App 译好了给进来。）
               */
              if (是方案前缀(t) && 先出方案) {
                if (先出方案.不能的原因) {
                  设开场出错(先出方案.不能的原因)
                  return
                }
                先出方案.onToggle(true)
                t = 去掉方案前缀(t)
                if (!t && 空态图.length === 0 && 空态文件.length === 0) {
                  设草稿("")
                  return
                }
              }
              /**
               * **没有图就只传三个参数。**「空数组」与「不给」在协议上是同一个意思，
               * 而在调用点上不是：多传一个 `undefined` 会让所有
               * 「这一屏是怎么开出会话的」的断言都要跟着改，而它们关心的不是图片。
               */
              /**
               * **乐观清空，失败还回去**——与对话里那条同一副做法。
               *
               * 不清的话，从按下到回执之间那句话还留在框里，人会以为没发出去
               * 而再按一次；而清了不接失败，就是作者报过的那个
               * 「字和图一起消失，屏幕上什么都没有」。
               */
              const 这次的图 = 空态图
              const 这次的文件 = 空态文件
              设空态图([])
              设空态文件([])
              设空态附过(false)
              设草稿("")
              // 这一版草稿的一生到此为止（2026-09-08）
              设发过几次((n) => n + 1)
              设增强说明(undefined)
              设开场出错(undefined)
              void Promise.resolve(
                这次的文件.length > 0
                  ? onStart(first, t || undefined, 工作目录, 这次的图.map(报给协议), 这次的文件)
                  : 这次的图.length > 0
                    ? onStart(first, t || undefined, 工作目录, 这次的图.map(报给协议))
                    : onStart(first, t || undefined, 工作目录),
              ).catch((e: unknown) => {
                设开场出错(e instanceof Error ? e.message : String(e))
                recoverWelcome(原话, 这次的图, 这次的文件)
              })
            }}
          >
            <div className="composer-card">
            <ComposerEnvironment remote={remote}>
                {remote ? <WorkspaceEntry workspace={remote.cwd} /> : onPickDirectory ? (
                  <WorkspaceEntry
                    menu={workspaceMenu}
                    onSelect={async path => {
                      if (path === undefined) { 设工作目录(undefined); return }
                      const selected = await onPickDirectory(path)
                      if (selected) 设工作目录(selected)
                    }}
                    {...(工作目录 ? { workspace: 工作目录 } : {})}
                    onPick={() => {
                      void onPickDirectory().then((d) => {
                        // **取消就什么都不做**：改主意不是错误
                        if (d) 设工作目录(d)
                      })
                    }}
                  />
                ) : null}
            </ComposerEnvironment>
            {先出方案?.on && !先出方案.不能的原因 ? <p className="plan-band" role="status">{t("先出方案 · 这一段只看不改，方案批了才动手（再按一下「先出方案」退出）")}</p> : null}
            <div className="composer-box">
              {/**
                * 待发的图（2026-08-13）。**与对话里那一份共用同一套类名**——
                * 它们是同一个东西，长得不一样只会让人以为是两回事。
                */}
              {空态图.length > 0 ? (
                <ul className="attached">
                  {空态图.map((图, i) => (
                    <li key={`${图.名}-${i}`} className="attached-one">
                      {图.预览 ? (
                        <Button variant="ghost" size="inline" className="attached-open" aria-label={tf("看大图：{0}", 图.名)} onClick={() => 设空看大图(图)}>
                          <img className="attached-thumb" src={图.预览} alt={图.名} />
                        </Button>
                      ) : (
                        <span className="attached-name">{图.名}</span>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="attached-x"
                        aria-label={tf("不发这张：{0}", 图.名)}
                        onClick={() => 设空态图((前) => 前.filter((_, j) => j !== i))}
                      >
                        <删除图标 />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {空看大图 ? <附图大图 src={大图来源(空看大图) ?? ""} 名={空看大图.名} onClose={() => 设空看大图(undefined)} /> : null}
              {在打斜杠(草稿) && !斜杠关了 ? (
                <SlashMenu items={斜杠单} draft={草稿} selected={斜杠选中} onHover={设斜杠选中} onPick={(x) => { 设草稿(斜杠选完(x, 草稿)); 设斜杠选中(0) }} />
              ) : null}
              {艾特位 ? (
                <AtMenu 态={艾特态} selected={艾特选中} 有源={Boolean(引用文件)} onHover={设艾特选中} onPick={(x) => 写回(艾特选完(草稿, 艾特位, x.path, x.kind))} />
              ) : null}
              <AtRail draft={草稿} 正在打={艾特位?.start} onOpen={onOpenReference} onRemove={(p, kind) => 设草稿(抠掉引用(草稿, p, kind))} />
              <div className="composer-input-wrap">
              <引用高亮层 text={草稿} 滚={空高亮滚} />
              <草稿输入框
                ref={输入框}
                className="control composer-field"
                值={草稿}
                onCompositionEnd={flushWelcomeRecoveries}
                autoFocus
                on值变={(v, 光标位) => { 设草稿(v); 设光标(光标位); 设斜杠选中(0); 设斜杠关了(false); 设艾特选中(0); 设艾特关了(false) }}
                onSelect={(e) => 设光标(e.currentTarget.selectionStart)}
                onScroll={(e) => 设空高亮滚(e.currentTarget.scrollTop)}
                onPaste={(e) => {
                  if (接收粘贴附件(e, pasteImageText, receive, 空收)) return
                  if ((e.clipboardData?.files.length ?? 0) === 0 && 空uri收(e.clipboardData)) {
                    e.preventDefault()
                    return
                  }
                  if (pasteFilename(e)) return
                  接管粘贴(e, 引用文件, (草, c) => 写回({ draft: 草, caret: c }), 护粘贴)
                }}
                placeholder={t("输入问题，@ 引用文件，/ 使用指令")}
                onKeyDown={(e) => {
                  /**
                   * **输入法组词途中那一下回车属于输入法，不属于我们**（2026-09-06 作者报的）。
                   * 打了一半的拼音按回车，本意是「就用这个候选词」；发出去的话，
                   * 屏幕上出现的就是 `woyaoyigewenjian` 这一串字母。
                   * **必须在最前面**：`@` 菜单与 `/` 菜单的回车同样不许抢这一下。
                   */
                  if (在组词(e)) return
                  if (艾特位) {
                    const 列 = 艾特态.行
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault()
                      if (列.length) 设艾特选中((i) => (i + (e.key === "ArrowDown" ? 1 : 列.length - 1)) % 列.length)
                      return
                    }
                    const 当前 = 列[Math.min(艾特选中, Math.max(列.length - 1, 0))]
                    if (e.key === "Enter" && !e.shiftKey && 当前) {
                      e.preventDefault()
                      写回(艾特选完(草稿, 艾特位, 当前.path, 当前.kind))
                      return
                    }
                    if (e.key === "ArrowRight" && 当前?.kind === "dir" && e.currentTarget.selectionStart === 艾特位.end && e.currentTarget.selectionEnd === 艾特位.end) {
                      e.preventDefault()
                      写回(艾特选完(草稿, 艾特位, 当前.path, "dir", true))
                      return
                    }
                    if (e.key === "Escape") {
                      e.preventDefault()
                      设艾特关了(true)
                      return
                    }
                  }
                  if (在打斜杠(草稿) && !斜杠关了) {
                    const 列 = 筛斜杠(斜杠单, 草稿)
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault()
                      if (列.length) 设斜杠选中((i) => (i + (e.key === "ArrowDown" ? 1 : 列.length - 1)) % 列.length)
                      return
                    }
                    if (e.key === "Enter" && !e.shiftKey && 列.length) {
                      e.preventDefault()
                      设草稿(斜杠选完(列[Math.min(斜杠选中, 列.length - 1)]!, 草稿))
                      设斜杠选中(0)
                      return
                    }
                    if (e.key === "Escape") {
                      e.preventDefault()
                      设斜杠关了(true)
                      return
                    }
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    e.currentTarget.form?.requestSubmit()
                    return
                  }
                  /**
                   * **与对话里那一份同样的 `@` 与 `/`**（2026-08-13）。
                   *
                   * 作者：*「每个对话框都要有这个提示的功能奥。」*
                   * 提示一样，那么提示承诺的事就得一样——**只在一屏上兑现的承诺，
                   * 换一屏就成了谎**。
                   */
                  // `@` 打进去就弹路径菜单（2026-08-23），不再开系统文件对话框
                }}
              />
              </div>
              {/**
                * **第一句没发出去的原因，摆在这儿**（2026-08-13）。
                * 它此前只经 `note()` 走到别处——而那条路人看不见，
                * 于是「发失败」在屏幕上与「什么都没发生」长得一模一样。
                */}
              {开场出错 ? <p className="caveat composer-problem">⚠ {开场出错}</p> : null}
              {增强说明 ? <p className="hint composer-problem">{增强说明}</p> : null}



            </div>

              {/* 输入卡底栏与会话内保持相同顺序。 */}
              <div className="composer-footer" ref={空态附栏ref}>
                <div className="composer-tools">
                {/* 空态这一屏同样给 `＋`：**一个动作只有一个家，但可以有两个入口** */}
                <AttachButton
              enhanceControl={(close, open) => (<EnhanceControl
                inMenu onMenuAction={close} menuVisible={open}
                  draft={草稿}
                  setDraft={设草稿}
                  enhance={onEnhance ?? (async () => { throw new Error(enhanceReason ?? "") })}
                  cancel={onCancelEnhance ?? (async () => undefined)}
                  reason={onEnhance ? enhanceReason : (enhanceReason ?? t("还没有 API key——填一个就能用"))}
                  重置记号={发过几次}
                  onProblem={设开场出错}
                  onNote={设增强说明}
                />)}

                  {...(先出方案 ? { plan: { on: 先出方案.on, reason: 先出方案.不能的原因, onToggle: 先出方案.onToggle } } : {})}
                  {...(工作目录 ? { workspace: 工作目录 } : {})}
                  ready={空态图.length > 0 || 空态附过 || 空态文件.some((f) => 草稿.includes(`@${f.令牌}`))}
                  onInsert={(文本) => {
                    设草稿((前) => (前 ? `${前} ${文本}` : 文本))
                    设空态附过(true)
                  }}
                  onAttachImages={(paths) => {
                    设空态图((前) => [
                      ...前,
                      ...paths
                        .filter((p) => !前.some((x) => x.from === "path" && x.path === p))
                        .map((p) => ({ from: "path" as const, path: p, 名: 基名(p) })),
                    ])
                    // 预览后到，chip 先出现——与对话里那一份同一条
                    for (const p of paths) {
                      void 要缩略图(p).then((预览) => {
                        if (!预览) return
                        设空态图((前) =>
                          前.map((x) => (x.from === "path" && x.path === p ? { ...x, 预览 } : x)),
                        )
                      })
                    }
                  }}
                />
                <ComposerTerminalButton onToggle={onToggleDock} open={dockOpen} />
                {/**
                  * **与对话里那张同一处位置**（2026-08-16 一起搬上来的）。
                  *
                  * 作者 2026-08-12 定的是「它属于要发出去的这件事，
                  * 所以在输入卡下面」——那条没变，变的只是**它不再独占一行**。
                  *
                  * 「改回普通对话」这里没有（2026-08-13 作者圈过两次）：
                  * 选错了文件夹，再点一次换成对的就行；
                  * **一个入口存在的理由不能是「它不会造成伤害」。**
                  */}

                {/**
                  * **空态也要够得着终端**（2026-08-11）。
                  * 入口从侧栏挪到了对话这一侧（作者：*「侧边栏这边不能有终端」*）。
                  */}
                {/* 与对话里那颗同一副样子（2026-08-23 审查抓的：这里是 text、没有 aria-pressed） */}

                {/* 常驻：做不了时灰着说理由（2026-08-28 作者定的） */}

                {/* 先出方案（2026-09-27；09-28 搬到附栏「优化输入」后面）：与对话里同一处。还没有会话，按下只记住「第一句按先出方案发」 */}

                {/* 尚未开会话时修改默认权限。 */}
                {权限 ? <PermissionPill 当前={权限.当前} onPick={(档) => 权限.onPick(档, true)} /> : null}
                </div>
            <div className="composer-controls">
                {/**
                  * **不叫「agent」，叫「LLM」**（2026-08-11）。
                  *
                  * 作者：*「我做的这个就属于是一个 agent，因此首页不应该是
                  * 更换一个 agent，而应该是更换一个 LLM。」*
                  *
                  * 他是对的：**DAWN 自己就是那个 agent**——它有工具、有账本、
                  * 有授权门。人在这一屏挑的是**让哪个模型来跑它**。
                  *
                  * **挑完把手上那句话一起带走**：人可能先打了字才想起来换模型，
                  * 不带走的话那句话就凭空消失了。
                  */}
                {/**
                  * **只配了一家也画这颗 pill**（2026-08-13 去掉 `> 1` 的门槛）。
                  *
                  * 门槛的原意是「只有一家时没什么可挑的」。但这颗 pill 现在
                  * 还挂着「配置自定义模型」——**而只配了一家的人，
                  * 恰恰是最需要那条入口的人**。
                  *
                  * 它同时也是「我这一句会用哪个模型」的唯一答案，
                  * 一家时那句话照样值得说。
                  *
                  * 这个洞是被一条**被跳过的用例**暴露的：那条用例写着
                  * 「没有 pill 就 skip」，于是它在汇总里只是「1 skipped」——
                  * **看起来全绿，而那个功能从来没被验过**。
                  */}
                {first ? (
                  <AgentPill
                    agents={agents}
                    {...(agentKind ? { agentKind } : {})}
                    {...(agentLabel ? { label: agentLabel } : {})}
                    /**
                     * **失败要在这一屏说出来**（T4，2026-08-13 修）。
                     *
                     * 上一版这里是 `onPick={(a) => onStart(...)}`——promise 直接丢掉了。
                     * 于是「挑了一个起不来的 agent」的表现是**什么都不发生**：
                     * pill 上还写着原来那个名字，人站在原地，屏幕上一个字都没有。
                     * 规格 7.5 说的静默失败，就是这个样子。
                     *
                     * 这个洞一直在，只是此前守它的那条 e2e 走的是命令面板里的
                     * 「新建会话：X」；T4 把那条命令收掉之后，**pill 成了唯一的门**，
                     * 用例改走这扇门，当场就红了。
                     *
                     * 走的是与「打字发送」同一个出口（`设开场出错`）——
                     * 一个失败一个家，不再多一处长得不一样的报错。
                     */
                    onPick={(a) => remote ? setRemoteAgent(a) : 开场(a, 草稿.trim() || undefined)}
                    {...(onOpenSettings ? { onConfigure: onOpenSettings } : {})}
                    triggerLabel={agentLabel ? agentLabel(first) : first}
                  />
                ) : null}
                <Button type="submit" variant="primary" className="send-btn" aria-label={t("发送")}>
                  <上箭头图标 />
                </Button>
              </div>

              </div>
            </div>
            <ComposerSessionUsage items={[]} />
          </form>
        </div>
      ) : (
        <EmptyState
          title={t("欢迎使用 DAWN Science")}
          description={t("连接 AI 模型，开始你的研究工作。")}
          action={
            <Button variant="primary" onClick={onOpenSetup ?? onOpenSettings}>
              {t("开始设置")}
            </Button>
          }
        />
      )}
    </div>
  )
}

/* ── PTY 会话的终端视图 ──────────────────────────────────────────── */

/**
 * 托管 CLI（claude / codex）的会话视图。**终端就是这个会话本身。**
 *
 * ## 这是 2026-08-09 对上一版设计的推翻，作者试用后提的
 *
 * 上一版把终端做成默认折叠的抽屉，主区域给对话视图 + 输入框。
 * 实测结果是 **claude / codex 在 app 里「不好使」**，根因两条叠加：
 *
 *   1. **PTY 的输出根本不进对话记录**——`workbench/events.ts` 的 `output`
 *      分支里，pty 只进 `terminal`。所以主区域永远显示「还没有对话」。
 *   2. 那个输入框把文本原样送进 PTY，**不带 `\r`**。CLI 收到了字符，
 *      却永远等不到提交。
 *
 * 合起来是**一个看起来能用、实际把输入送进黑洞的输入框，
 * 配一个默认折叠的、装着全部真相的终端**。
 * **这比彻底起不来更糟——起不来至少会报错。**
 *
 * 现在按键由 xterm 直接交给 PTY：回车天然就是 `\r`，
 * Ctrl-C、方向键、TUI 的一切也都天然可用。**不再有第二条输入通路，
 * 也就不会再有两条通路语义不一致这种问题。**
 *
 * ## 抽屉整个删掉了
 *
 * 它对 native 会话永远是禁用的（"仅外部 CLI 会话有终端"），
 * 对 pty 会话又不该折叠。**一个只在用不上时才出现的抽屉，删掉是净收益。**
 * 连同命令面板里的「切换终端」一并去掉——那个动作现在没有对象。
 */
export function TerminalView({
  chunks,
  onInput,
}: {
  /** 累积的字节片段，交给 xterm */
  chunks: readonly string[]
  onInput?: (data: string) => void
}) {
  return (
    <div className="term-view">
      <TerminalPane chunks={chunks} {...(onInput ? { onInput } : {})} />
    </div>
  )
}
/* ── 子 agent 的 chip 组（①-B″ · S1）────────────────────────────────── */

const CHIP_STATUS = {
  running: { mark: "⏳", label: msgid("运行中") },
  ok: { mark: "✓", label: msgid("完成") },
  error: { mark: "✗", label: msgid("失败") },
} as const

/**
 * 一次 `subagent` 工具调用里那一组子 agent。
 *
 * ## 形态是抄来的，而且抄的是它的**克制**
 *
 * 计划 §6 记下 Codex 桌面版的组件名叫 `subagent-activity-chip-group`，
 * 并附了一句判断：
 *
 * > **chip 组，不是树、也不是日志。** 每个子 agent 一行紧凑状态，点开才展开细节。
 *
 * 它回答的是「N 个并发子 agent 怎么显示才不淹掉对话」。**默认铺开任务全文
 * 就等于把对话变成日志**——8 个并发时那一屏就没法看了。所以默认只有名字、
 * 状态标记和一句概览，细节点开才有。
 *
 * ## 一处不跟着克制：失败原因
 *
 * 失败的那个**不用点开就看得见原因**。规格 7.5：失败必须出声。
 * 把它折进「点开才有」里，等于让一次失败在界面上和成功长得几乎一样——
 * 而那正是本项目反复栽过的那个坑。
 */
export function SubagentChips({
  item,
  onOpen,
}: {
  item: Extract<TranscriptItem, { type: "subagents" }>
  /**
   * 点了在坞里看它（2026-09-27，spec §2.1 / D1）。**给了就不在主转录里展开任何东西**——过程住在坞里「子 agent」那一格。
   * 不给（没接线的调用点）：退回老样子，点开看任务原文。
   */
  onOpen?: ((index: number) => void) | undefined
}) {
  const [open, setOpen] = useState<number | undefined>(undefined)
  // **空表什么都不画**，不留一个空壳占着位置
  if (item.agents.length === 0) return null

  const done = item.agents.filter((a) => a.status !== "running").length

  return (
    <div className="subagents">
      <span className="subagents-summary">
        子 agent {done}/{item.agents.length}
      </span>
      <div className="chip-group">
        {item.agents.map((a) => {
          const { mark, label: 状态msgid } = CHIP_STATUS[a.status]
          const label = t(状态msgid)
          const expanded = open === a.index
          return (
            <div key={a.index} className="chip-slot">
              <Button
                variant="text"
                size="inline"
                className={`chip ${a.status}`}
                data-status={a.status}
                {...(onOpen ? {} : { "aria-expanded": expanded })}
                onClick={() => (onOpen ? onOpen(a.index) : setOpen(expanded ? undefined : a.index))}
              >
                {mark} {a.agent}
                <span className="chip-status">{label}</span>
                {/* 在跑时最近那一句（D5）：只一句、会被下一句替换，跑完就没了——chip 组不是日志 */}
                {a.status === "running" && a.activity ? <span className="chip-activity">{a.activity}</span> : null}
              </Button>
              {/**
               * **失败原因不折叠。** 与上面那句「点开才展开细节」看似矛盾，
               * 但两者管的不是一件事：细节是「它干了什么」，
               * 原因是「它为什么没干成」。后者藏起来就等于没报。
               */}
              {a.status === "error" ? (
                <p className="caveat chip-error">{a.error ?? t("失败了，但没有给出原因")}</p>
              ) : null}
              {!onOpen && expanded ? <pre className="chip-task">{a.task}</pre> : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function openSystemWeb(url: string) {
  window.open(url, "_blank", "noopener,noreferrer")
}
