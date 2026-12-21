/**
 * 侧栏的宽度与折叠（2026-08-13，作者要的）。
 *
 * 作者：*「我们把左侧边栏，做一个折叠，点击可以进入折叠状态」*、
 * *「侧边栏其实可以挪动，往左挪动，可以看到更少的信息，往右挪动，
 * 可以看到更多的信息」*。
 *
 * ## 量出来的做法（CDP 连运行中的 WorkBuddy）
 *
 * ```
 * ._sash_ ._vertical_   width: 4px; cursor: col-resize; position: absolute;
 *                       z-index: 10; background: transparent
 * ._sash_::before       左右居中的 1px 细线，平时透明
 * :hover / _dragging_   细线变 rgba(0,122,204,.6) / 整条 .8
 * ._disabled_           cursor: default; pointer-events: none
 * .conversation-list    transition: width .25s ease-out
 * 侧栏本体              264px
 * ```
 *
 * **上下界它没写在样式里**（在 JS 里），所以那两个数是我们自己定的：
 * 300 是「返回、完整品牌与折叠、快捷键按钮同排且保留内距」的下限，420 是「正文栏还有 420 可用」的上限。
 * 这两个数只有这一个家。
 *
 * ## 为什么是 `global` 而不是 `window`
 *
 * `view.ts` 里那条纪律（**持久化状态必须在 key 里声明作用域**）说的是
 * 「搞错作用域就是一个会话的东西渗进另一个」。侧栏宽度不属于某段会话、
 * 也不属于某个项目——它是**这个人喜欢多宽**，和主题同一类，
 * 所以 key 里写的是 `global`，与 `dawn.global.theme` 并排。
 *
 * 将来真开出第二个窗口、且两个窗口要各记各的，那时 key 要改成带窗口标识的——
 * **改 key 是显式的，而共用一个 key 的渗漏是无声的**，所以现在这样写是安全的一侧。
 */
import { atom } from "nanostores"
import { setValue } from "./identity.js"

export const SIDEBAR_WIDTH_KEY = "dawn.global.sidebar-width"
export const SIDEBAR_COLLAPSED_KEY = "dawn.global.sidebar-collapsed"

/** 2026-11-17：返回首页、完整品牌与两颗导航按钮同排，默认300px。 */
export const SIDEBAR_DEFAULT = 300
/** 再窄会挤到品牌与操作按钮；旧存储宽度也经过此下限清洗。 */
export const SIDEBAR_MIN = 300
/** 再宽，正文栏就低于 `.body` 里那个 `minmax(420px, 1fr)` 的承诺 */
export const SIDEBAR_MAX = 420

export const $sidebarWidth = atom<number>(SIDEBAR_DEFAULT)
export const $sidebarCollapsed = atom<boolean>(false)

/**
 * 夹到上下界之间。**不是 UI 的礼貌，是 UI 的判据**——
 * 拖出界之后侧栏能压到 0 宽，那时它与「折叠」长得一模一样，
 * 而人再也拖不回来（把手跟着宽度走）。折叠有它自己的开关，
 * 拖拽不该能走到那个状态。
 *
 * 非数（拖拽算出 NaN、存储里是垃圾）一律回到默认值，**不静默留成 NaN**。
 */
export function clampWidth(px: number): number {
  if (!Number.isFinite(px)) return SIDEBAR_DEFAULT
  return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(px)))
}

/**
 * 设宽度。**与 `setTheme` 同一条顺序：先生效，再尝试记住。**
 * 存储写不进去（配额满、隐私模式）不该连这次拖拽都不给拖。
 */
/** `记住 = false` 是拖动中途（一帧一次）：只改 store，不落盘；抬手那次才写 */
export function setSidebarWidth(px: number, 记住 = true): void {
  const w = clampWidth(px)
  setValue($sidebarWidth, w)
  if (!记住) return
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w))
  } catch (e) {
    console.error("[sidebar] 宽度保存失败，本次拖动仍然生效，但重启后不会被记住：", e)
  }
}

export function setSidebarCollapsed(collapsed: boolean): void {
  setValue($sidebarCollapsed, collapsed)
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0")
  } catch (e) {
    console.error("[sidebar] 折叠状态保存失败，本次切换仍然生效，但重启后不会被记住：", e)
  }
}

export function toggleSidebar(): void {
  setSidebarCollapsed(!$sidebarCollapsed.get())
}

/**
 * 启动时读回。
 *
 * **存过但读不懂的值要出声**（与 `loadTheme` 同一条）：静默回落会把
 * 「我明明拖宽过」变成一个查不出来的怪事。
 *
 * 没存过就是默认值——**缺失不等于某个具体值**，这里的缺失就是「没表达过偏好」。
 */
export function loadSidebar(): { width: number; collapsed: boolean } {
  let 宽 = SIDEBAR_DEFAULT
  let 折叠 = false
  try {
    const w = localStorage.getItem(SIDEBAR_WIDTH_KEY)
    if (w !== null) {
      const n = Number(w)
      if (Number.isFinite(n)) 宽 = clampWidth(n)
      else console.error(`[sidebar] 存储里的宽度无法识别：${JSON.stringify(w)}，回落到 ${SIDEBAR_DEFAULT}`)
    }
    const c = localStorage.getItem(SIDEBAR_COLLAPSED_KEY)
    if (c !== null) {
      if (c === "1" || c === "0") 折叠 = c === "1"
      else console.error(`[sidebar] 存储里的折叠状态无法识别：${JSON.stringify(c)}，回落到展开`)
    }
  } catch (e) {
    console.error("[sidebar] 读不到已保存的侧栏布局，回落到默认：", e)
  }
  $workspaceFolders.set(readWorkspaceFolders())
  $sidebarWidth.set(宽)
  $sidebarCollapsed.set(折叠)
  return { width: 宽, collapsed: 折叠 }
}

/**
 * **侧栏各组收起 / 展开要跨重启活着**（2026-09-28 作者要的）。
 *
 * 作者：每次打开，「服务器」那组连同机器都摊开着——收起来，重开又弹开。此前这两份状态只在组件的 `useState` 里。
 * 定案：*「记住你的收起 / 展开状态，服务器下的机器默认也按照状态进行」*——**只加记忆，默认值一个不改**
 * （组与机器默认摊开、只有「最近」收着；项目文件夹默认收着、当前会话所在的那个自动展开）。
 *
 * 两份各一个 key，因为它们在组件里本来就是两份 state、语义不同：
 *   - 收起的组与机器：一个集合（「最近」「项目」「服务器」「会话」、机器的 connectionId）；
 *   - 项目文件夹：路径 → 开 / 关。**明确收起（false）也要记**——那是「别再替我自动展开」，与「没表达过」不同。
 *
 * 作用域是 `global`：它们不属于某段会话，是这个人怎么摆侧栏（与侧栏宽度同一类）。
 * 删掉的机器 / 项目留在存储里的那几个名字不清：它们不再有对应的行，多几个字节换不来一次清理的复杂度。
 */
export const SIDEBAR_FOLDED_KEY = "dawn.global.sidebar-folded"
export const SIDEBAR_PROJECTS_OPEN_KEY = "dawn.global.sidebar-projects-open"

/** 没表达过偏好时收着的那些：「最近」的行是下面各列的抄写，两份同时摊开就是两处长得一样 */
const 默认收起 = ["最近"] as const

/** 读回收起的组与机器。没存过 = 默认；存的读不懂要出声，回到默认 */
export function 读收起的组(): ReadonlySet<string> {
  try {
    const 原 = localStorage.getItem(SIDEBAR_FOLDED_KEY)
    if (原 === null) return new Set(默认收起)
    const v: unknown = JSON.parse(原)
    if (Array.isArray(v) && v.every((x) => typeof x === "string")) return new Set(v)
    console.error(`[sidebar] 存储里的收起状态无法识别：${原.slice(0, 200)}，回落到默认`)
  } catch (e) {
    console.error("[sidebar] 读不到已保存的收起状态，回落到默认：", e)
  }
  return new Set(默认收起)
}

/** 与 `setSidebarCollapsed` 同一条：这次切换已经生效，写不进去只是重启后不记得——出声，不抛 */
export function 记收起的组(收起的: ReadonlySet<string>): void {
  try {
    localStorage.setItem(SIDEBAR_FOLDED_KEY, JSON.stringify([...收起的]))
  } catch (e) {
    console.error("[sidebar] 收起状态保存失败，本次切换仍然生效，但重启后不会被记住：", e)
  }
}

/** 读回项目文件夹的开 / 关。没存过 = 空（全走自动展开）；整份读不懂回到空，混进的非布尔条目丢掉——都出声 */
export function 读项目展开(): ReadonlyMap<string, boolean> {
  try {
    const 原 = localStorage.getItem(SIDEBAR_PROJECTS_OPEN_KEY)
    if (原 === null) return new Map()
    const v: unknown = JSON.parse(原)
    if (v === null || typeof v !== "object" || Array.isArray(v)) {
      console.error(`[sidebar] 存储里的项目展开状态无法识别：${原.slice(0, 200)}，回落到默认`)
      return new Map()
    }
    const 条 = Object.entries(v as Record<string, unknown>)
    const 好 = 条.filter((e): e is [string, boolean] => typeof e[1] === "boolean")
    if (好.length !== 条.length) console.error(`[sidebar] 项目展开状态里有 ${条.length - 好.length} 条无法识别，已丢掉`)
    return new Map(好)
  } catch (e) {
    console.error("[sidebar] 读不到已保存的项目展开状态，回落到默认：", e)
    return new Map()
  }
}

export function 记项目展开(展开: ReadonlyMap<string, boolean>): void {
  try {
    localStorage.setItem(SIDEBAR_PROJECTS_OPEN_KEY, JSON.stringify(Object.fromEntries(展开)))
  } catch (e) {
    console.error("[sidebar] 项目展开状态保存失败，本次切换仍然生效，但重启后不会被记住：", e)
  }
}

/** 显式加入的工作区目录；与历史项目、当前会话独立，不改变其工作路径。 */
export const WORKSPACE_FOLDERS_KEY = "dawn.global.workspace-folders"
export const $workspaceFolders = atom<readonly string[]>([])

export function readWorkspaceFolders(): string[] {
  try {
    const raw = localStorage.getItem(WORKSPACE_FOLDERS_KEY)
    if (raw === null) return []
    const value: unknown = JSON.parse(raw)
    if (Array.isArray(value) && value.every(p => typeof p === "string" && p.trim().length > 0)) return [...new Set(value)]
    console.error("[sidebar] 工作区目录列表无法识别")
  } catch (error) { console.error("[sidebar] 读取工作区目录失败：", error) }
  return []
}

function saveWorkspaceFolders(paths: readonly string[]): void {
  setValue($workspaceFolders, paths)
  try { localStorage.setItem(WORKSPACE_FOLDERS_KEY, JSON.stringify(paths)) }
  catch (error) { console.error("[sidebar] 保存工作区目录失败，本次仍然生效：", error) }
}

export function addWorkspaceFolder(path: string): void {
  if (!path.trim() || $workspaceFolders.get().includes(path)) return
  saveWorkspaceFolders([...$workspaceFolders.get(), path])
}

export function relocateWorkspaceFolder(from: string, to: string): void {
  const folders = $workspaceFolders.get()
  if (folders.includes(from)) saveWorkspaceFolders([...new Set(folders.map(path => path === from ? to : path))])
}

export function removeWorkspaceFolder(path: string): void {
  saveWorkspaceFolders($workspaceFolders.get().filter(p => p !== path))
}
