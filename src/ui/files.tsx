import { ProjectPreviewDock, ProjectPaperActions, ProjectPaperMenu, useProjectLiterature, type ProjectLiterature } from "./project-literature.js"
import { useDockActions, type ManageEntry } from "./file-dock-actions.js"
import { ButtonHintLayer } from "./topbar.js"
import { DockIcon } from "./dock-icons.js"
import { FileTurnContext, useChangeHover } from "./change-hover.js"
import { 行数统计 } from "./review.js"
import { FileSortMenu, sortedEntries, useFileSort, type FileSort } from "./file-sort.js"
import { FileMachine, FileToolbar } from "./file-toolbar.js"
import { fileMenuKey } from "./file-tool-menu.js"
import { PublishAnalysis, type ReportOptions } from "./conversation-code.js"
import { FileUploadMenu } from "./file-upload-menu.js"
import { FileNavigationBar } from "./file-navigation-bar.js"
import { absoluteFilePath, parentFilePath } from "./file-navigation.js"
import type { DirectoryNavigation } from "./state/file-navigation.js"
/**
 * 文件浏览与预览（②-A′ · F3/F4）。
 *
 * ## 它回答的问题
 *
 * 作者 2026-08-10：*「agent 调本地 R/Python 跑完分析，**这时候我们又需要查看结果**
 * ——查看项目文件夹、查看生成的图片、查看保存好的 png 或 pdf。」*
 *
 * ## 两个入口，主次分明
 *
 * **产出栏里那些文件名，本来就该能点开**——不变式 5 让我们已经知道
 * agent 写了哪些文件，那是最短的路径。这里的目录树是**补充**：
 * agent 没碰过的数据文件、上一次会话留下的东西，那些只能靠翻。
 */
import { CodeEditingContext } from './code-editing-context.js'
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { createPortal } from "react-dom"
import { 在组词 } from "./ime.js"
import type { ResponseOf } from "../protocol/index.js"
import { Button, EmptyState, Loader, Row } from "./primitives.js"
import { VisualFilePreview, type PreviewNavigation } from "./visual-file-preview.js"
import { AgentMarkdown } from "./markdown.js"
import { ScriptPreview } from "./script-preview.js"
import { PdfCanvas } from "./pdf-canvas.js"
import { PreviewCloseButton } from "./preview-close-button.js"
import {
  三角图标,
  搜索图标,
  文件夹图标,
  文件夹描边图标,
  面板宽度图标,
  下拉图标,
  文件图标,
  文本文件图标,
  Markdown图标,
  表格文件图标,
  图片文件图标,
  代码文件图标,
  脚本文件图标,
  笔记本文件图标,
  压缩包文件图标,
  PDF文件图标,
  下载图标,
  删除图标,
  放大预览图标,
  返回图标,
  外部打开图标,
} from "./icons.js"
import { 文件类按名字, type 文件类 } from "./file-kind.js"

import { t, tf, msgid } from "./i18n/index.js"
import { useStore } from "@nanostores/react"
import { SideSash } from "./sash.js"
import { HoverCard, 浮层事件, type 悬停浮层, type 详情行 } from "./hover-card.js"
import { $fileTreeHeight, $fileTreeWidth, FILE_TREE_MIN, clampFileTree, setFileTreeHeight, setFileTreeWidth } from "./state/right-dock.js"
import { 年月日时分 } from "./format.js"
/**
 * 目录与文件内容的类型**从协议推导**，不在这里再抄一份。
 * 抄一份的代价：协议改了之后两边各自自洽，编译器一句话都不会说。
 */
export type Listing = ResponseOf<"listDirectory">
export type FileContent = ResponseOf<"readFile">
export type DirEntry = Listing["entries"][number]

/** 字节数的人类可读形式。**不四舍五入到 0**——「0 KB」会让人以为文件是空的 */
export function bytes(n: number): string {
  if (n < 1024) return tf("{0} 字节", n)
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  if (n < 1024 ** 4) return `${(n / 1024 ** 3).toFixed(1)} GB`
  return `${(n / 1024 ** 4).toFixed(1)} TB`
}

/* ── 目录树 ──────────────────────────────────────────────────────── */

/**
 * 每一类一个图标（2026-08-20，作者要的）。**映射只有这一张表**，
 * 树里目录行与文件行都从这儿取。类别怎么判在 `file-kind.ts`。
 */
export function 类型图标({ 类 }: { 类: 文件类 }) {
  switch (类) {
    case "dir": return <文件夹图标 className="row-icon" />
    case "markdown": return <Markdown图标 className="row-icon" />
    case "text": return <文本文件图标 className="row-icon" />
    case "table": return <表格文件图标 className="row-icon" />
    case "image": return <图片文件图标 className="row-icon" />
    case "code": return <代码文件图标 className="row-icon" />
    case "shell": return <脚本文件图标 className="row-icon" />
    case "notebook": return <笔记本文件图标 className="row-icon" />
    case "archive": return <压缩包文件图标 className="row-icon" />
    case "pdf": return <PDF文件图标 className="row-icon" />
    default: return <文件图标 className="row-icon" />
  }
}

/**
 * 拖进来的那些东西，哪些是**本机文件**（2026-08-18）。
 *
 * 上传走的是 `localPath`——**拿不到磁盘路径就传不了**，
 * 而那时必须响亮地说出来：从浏览器里拖来一张图、从压缩包里拖一个条目，
 * 都是「看起来拖进去了，其实什么都没发生」。
 *
 * `pathForFile` 是 preload 暴露的那一个（composer 的附件拖拽用的同一条）——
 * **Electron 32 起 `File.path` 已经没有了**。
 */
export function 拖进来的本机路径(files: readonly File[]): { 有: string[]; 没有: number } {
  const w = window as unknown as { dawn?: { pathForFile?: (f: File) => string } }
  const 有: string[] = []
  let 没有 = 0
  for (const f of files) {
    const p = w.dawn?.pathForFile?.(f) ?? ""
    if (p) 有.push(p)
    else 没有 += 1
  }
  return { 有, 没有 }
}

/**
 * 一层目录。**按需展开，不预取整棵树**——
 * 一个 `node_modules` 就能让「打开文件视图」变成几十秒。
 */
/**
 * 树行上的操作（dock-polish ⑤，2026-08-21，学自 DSH-better-sidebar 的右键菜单）：
 * 复制相对 / 绝对路径、把 `@路径` 塞进输入框、删除。
 * **两个入口**：行上那颗常驻的「⋯」与右键——右键是看不见的能力，所以「⋯」不能省。
 * 路径怎么算由 `FilesView` 给（本地 = 工作区 + 相对；远端 = 本来就是绝对的）。
 */
export interface 行操作 {
  papers?: ProjectLiterature | undefined
  dock?: ReturnType<typeof useDockActions>
  canModify?: ((path: string) => boolean) | undefined
  onDownloadFile?: ((path: string) => void) | undefined
  onDownloadDir?: ((path: string) => void) | undefined
  /** 项目外没有可复制的相对路径。插入文本可以独立于项目路径，跟随会话的当前目录。 */
  路径: (path: string) => { 相对: string | undefined; 绝对: string; 插入?: string }
  /** 给了才有「插进输入框」 */
  onInsert?: ((text: string) => void) | undefined
  /** 给了才有「删除」。目录与文件各自的删法由调用方按 `kind` 分 */
  onDelete?: ((path: string, kind: "file" | "dir") => void) | undefined
  /** 复制成没成，往面板顶上那句说 */
  onNote: (msg: string) => void
}

type TreeMenuPosition = { top: number; left: number; anchorLeft?: number; origin?: HTMLElement }

/** Move between visible rows without opening a file. Tab still reaches the per-row controls. */
function navigateTree(e: ReactKeyboardEvent<HTMLElement>) {
  if (e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || 在组词(e)) return
  const row = e.target as HTMLButtonElement
  if (!row.matches(".tree-row")) return
  const node = row.parentElement!
  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
    const more = node.querySelector<HTMLButtonElement>(":scope > .row-actions .row-more")
    if (!more) return
    e.preventDefault()
    e.stopPropagation()
    more.click()
    return
  }
  if (e.shiftKey) return
  let next: HTMLButtonElement | undefined | null
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const open = row.getAttribute("aria-expanded")
    const forward = e.key === "ArrowRight"
    if ((forward && open === "false") || (!forward && open === "true")) {
      e.preventDefault()
      row.click()
      return
    }
    next = forward ? node.querySelector(":scope > .tree-list > li > .tree-row")
      : node.parentElement?.closest(".tree-node")?.querySelector(":scope > .tree-row")
  } else if (["Home", "End", "ArrowDown", "ArrowUp"].includes(e.key)) {
    const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".tree-row")]
    next = e.key === "Home" ? rows[0] : e.key === "End" ? rows.at(-1)
      : rows[rows.indexOf(row) + (e.key === "ArrowDown" ? 1 : -1)]
  }
  if (next) {
    e.preventDefault()
    next.focus()
  }
}

function TreeRowMenu({ path, name, kind, 操作, 位置, onClose }: { path: string; name: string; kind: "file" | "dir"; 操作: 行操作; 位置: TreeMenuPosition; onClose: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose() } }
    window.addEventListener("keydown", escape, true)
    return () => window.removeEventListener("keydown", escape, true)
  }, [onClose])
  const [position, setPosition] = useState({ top: 位置.top, left: 位置.left })
  useLayoutEffect(() => {
    const place = () => {
      const menu = menuRef.current
      if (!menu) return
      const margin = 8
      const width = menu.offsetWidth, height = menu.offsetHeight
      const preferredLeft = 位置.left + width > window.innerWidth - margin && 位置.anchorLeft !== undefined
        ? 位置.anchorLeft - width - 6
        : 位置.left
      setPosition({
        left: Math.max(margin, Math.min(preferredLeft, window.innerWidth - width - margin)),
        top: Math.max(margin, Math.min(位置.top, window.innerHeight - height - margin)),
      })
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [位置])
  const { 相对, 绝对, 插入 } = 操作.路径(path)
  const 复制 = (文本: string, 成了: string) => {
    onClose()
    navigator.clipboard
      .writeText(文本)
      .then(() => 操作.onNote(成了))
      // **复制失败要出声**：剪贴板被拒（焦点不在窗口里）时，人以为粘出来的是刚才那条
      .catch((e: unknown) => 操作.onNote(tf("复制不了：{0}", e instanceof Error ? e.message : String(e))))
  }
  return createPortal(
    <>
      <div className="menu-scrim" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose() }} />
      <div ref={menuRef} className="row-menu tree-row-menu" role="menu" onKeyDown={event => fileMenuKey(event, onClose)}
        aria-label={kind === "dir" ? tf("目录操作：{0}", name) : tf("文件操作：{0}", name)} style={position}>
        {kind === "file" && 操作.papers?.allows(path) && <ProjectPaperMenu data={操作.papers} path={path} close={onClose} />}
        {操作.dock?.menu({ path, name, file: kind === "file" }, onClose)}
        {相对 !== undefined ? (
          <Button variant="ghost" size="inline" role="menuitem" onClick={() => 复制(相对 || ".", tf("已复制相对路径：{0}", 相对 || "."))}>
            {t("复制相对路径")}
          </Button>
        ) : null}
        <Button variant="ghost" size="inline" role="menuitem" onClick={() => 复制(绝对, tf("已复制绝对路径：{0}", 绝对))}>
          {t("复制绝对路径")}
        </Button>
        {操作.onInsert && 操作.canModify?.(path) !== false ? (
          <Button variant="ghost" size="inline" role="menuitem" onClick={() => { onClose(); 操作.onInsert!(插入 ?? (相对 ? `@${相对}` : 绝对)) }}>
            {t("插进输入框")}
          </Button>
        ) : null}
        {kind === "file" && 操作.onDownloadFile ? <Button variant="ghost" size="inline" role="menuitem" onClick={() => { onClose(); 操作.onDownloadFile!(path) }}>{t("下载")}</Button> : null}
        {kind === "dir" && 操作.onDownloadDir ? <Button variant="ghost" size="inline" role="menuitem" onClick={() => { onClose(); 操作.onDownloadDir!(path) }}>{t("下载文件夹")}</Button> : null}
        {操作.onDelete && 相对 !== "" && 操作.canModify?.(path) !== false ? (
          <Button variant="text" size="inline" role="menuitem" className="menu-danger" onClick={() => { onClose(); 操作.onDelete!(path, kind) }}>
            {t("删除")}
          </Button>
        ) : null}
      </div>
    </>, document.body
  )
}

/** 菜单开在哪：按钮旁边（点「⋯」）或指针处（右键）。下面放不下就往上翻 */
function 菜单位置(e: { clientX: number; clientY: number }, 按钮?: HTMLElement | null): TreeMenuPosition {
  const 高 = 160
  if (按钮) {
    const r = 按钮.getBoundingClientRect()
    return { top: Math.min(Math.max(8, r.top - 4), window.innerHeight - 高 - 8), left: r.right + 6, anchorLeft: r.left }
  }
  return { top: Math.min(Math.max(8, e.clientY), window.innerHeight - 高 - 8), left: Math.min(e.clientX, window.innerWidth - 220) }
}

/** 行上那颗「⋯」+ 它开出来的菜单。文件行与目录行共用 */
function 行操作钮({ path, name, kind, 操作, 菜单, 设菜单 }: { path: string; name: string; kind: "file" | "dir"; 操作: 行操作; 菜单: TreeMenuPosition | undefined; 设菜单: (p: TreeMenuPosition | undefined) => void }) {
  const 按钮 = useRef<HTMLButtonElement>(null)
  return (
    <span className="row-actions">
      <Button
        variant="ghost"
        size="icon"
        className="row-more"
        ref={按钮}
        aria-haspopup="menu"
        aria-label={kind === "dir" ? tf("目录操作：{0}", name) : tf("文件操作：{0}", name)}
        aria-expanded={Boolean(菜单)}
        onClick={(e) => {
          const row = e.currentTarget.closest(".tree-node")?.querySelector<HTMLElement>(":scope > .tree-row")
          const origin = row && row === document.activeElement ? row : e.currentTarget
          设菜单(菜单 ? undefined : { ...菜单位置(e, 按钮.current), origin })
        }}
      >
        ⋯
      </Button>
      {菜单 ? <TreeRowMenu path={path} name={name} kind={kind} 操作={操作} 位置={菜单} onClose={() => {
        设菜单(undefined)
        const origin = 菜单.origin ?? 按钮.current
        origin?.focus({ preventScroll: true })
      }} /> : null}
    </span>
  )
}

/** 悬停卡往哪儿开：标题是 `.name`、贴坞的左缘（坞贴着屏幕右缘，往右开就出屏了） */
const 树上的卡 = { 标题: ".name", 容器: ".right-dock", 开在: "左边" as const }
/** 路径里最后一个斜杠之前的那段；根写成「／」 */
const 所在目录 = (path: string) => {
  const i = path.lastIndexOf("/")
  return i > 0 ? path.slice(0, i) : "／"
}

/** 文件那一行。拆出来是因为每一行要有自己的菜单状态 */
function FileRow({ path, entry: e, depth, selected, onSelect, 操作, 浮 }: { path: string; entry: Listing["entries"][number]; depth: number; selected: string | undefined; onSelect: (path: string) => void; 操作?: 行操作; 浮?: ((x: 悬停浮层 | undefined) => void) | undefined }) {
  const editing = useContext(CodeEditingContext)
  const turn = useContext(FileTurnContext)
  const change = turn?.files.get(path)
  const fileKind = 文件类按名字(e.name, "file")
  const hover = useChangeHover(change === "new" ? undefined : change, turn?.review)
  const [菜单, 设菜单] = useState<TreeMenuPosition | undefined>(undefined)
  /**
   * 悬停卡（2026-08-21 作者要的：*「鼠标悬浮在文件/文件夹上的时候，弹出文件信息，模仿左边侧边栏」*）。
   * 文件行保留文件名、修改时间和大小，**详情卡上是全的**：所在目录、修改时间、大小。
   */
  const modified = 年月日时分(e.modifiedAt)
  const today = 年月日时分(new Date().toISOString()).slice(0, 10)
  const shortTime = modified.startsWith(today) ? modified.slice(11)
    : modified.startsWith(today.slice(0, 5)) ? modified.slice(5, 10) : modified.slice(0, 10)
  const 详情: 详情行[] = [
    { 图: "文件夹", 文: 所在目录(path) },
    { 图: "时钟", 文: modified },
    ...(e.size === undefined ? [] : [{ 图: "文件" as const, 文: bytes(e.size) }]),
  ]
  return (
    <li className="tree-node">

                  <Row
                    className="tree-row"
                    data-dock-path={path} data-dock-kind="file" data-dock-dir={parentFilePath(path) ?? undefined}
                    data-file-kind={fileKind}
                    data-literature-selected={操作?.papers?.selection.includes(path) || undefined}
                    aria-pressed={操作?.papers?.allows(path) ? 操作.papers.selection.includes(path) : undefined}
                    aria-current={selected === path || undefined}
                    active={selected === path}
                    style={{ paddingLeft: `calc(var(--dawn-space-2) + ${depth + 1} * var(--dawn-space-3))` }}
                    onClick={event => {
                      if ((event.metaKey || event.ctrlKey) && 操作?.papers?.allows(path)) 操作.papers.toggle(path)
                      else onSelect(path)
                    }}
                    onDoubleClick={editing && /\.(py|pyw|r)$/i.test(e.name) ? () => editing.openFile(path) : undefined}
                    {...(hover?.handlers ?? 浮层事件(浮, e.name, undefined, 详情, "文件", 树上的卡))}
                    onContextMenu={
                      操作
                        ? (ev) => {
                            ev.preventDefault()
                            ev.stopPropagation()
                            设菜单({ ...菜单位置(ev), origin: ev.currentTarget })
                          }
                        : undefined
                    }
                  >
                    <span className="name">
                      <类型图标 类={fileKind} />
                      {e.name}
                    </span>
                    {change ? <span className="file-turn-status">
                      {change === "new" ? t("新建") : change.stats.kind === "text"
                        ? <行数统计 新增={change.stats.added} 删除={change.stats.removed} /> : t("已修改")}
                    </span> : <span className="sub">
                      <span className="file-when">{modified}</span>
                      <span className="file-when-short" data-full-date={shortTime.length > 5 || undefined}>{shortTime}</span>
                      {e.size !== undefined && <span className="file-size"> · {bytes(e.size)}</span>}
                    </span>}
                  </Row>
      {hover?.preview}

      {操作 ? <行操作钮 path={path} name={e.name} kind="file" 操作={操作} 菜单={菜单} 设菜单={设菜单} /> : null}
    </li>
  )
}

function DirNode({
  sort,
  path,
  name,
  depth,
  selected,
  onSelect,
  load,
  操作,
  dropDirectory,
  刷新令牌,
  展开,
  onToggle,
  浮,
  onBrowse,
  focusedDirectory,
  projectRoot,
}: {
  sort: FileSort
  projectRoot?: boolean
  onBrowse?: ((path: string) => void) | undefined
  focusedDirectory?: string | undefined
  path: string
  name: string
  depth: number
  selected: string | undefined
  onSelect: (path: string) => void
  load: (path: string, signal: AbortSignal) => Promise<Listing>
  /** 悬停卡往哪儿报。树根那一行不弹 */
  浮?: ((x: 悬停浮层 | undefined) => void) | undefined
  /** 行上的操作（复制路径、插进输入框、删）。**给了才画那颗「⋯」**；树根那一行不画 */
  操作?: 行操作
  dropDirectory?: string | undefined
  /**
   * 变一下这个数，**这一层就重读一遍——但不重新挂载**（2026-08-19）。
   *
   * 上一版是把它拌进树根的 `key` 里，靠整棵树重挂来刷新。那确实会刷新，
   * 代价是**每个人展开过的目录全部塌回去**：传完一个文件，
   * 你刚翻到第三层的位置就没了。上传不常做，所以一直没人报。
   *
   * 现在它进 effect 的依赖：**展开状态是这一层自己的 `useState`，不动它**。
   */
  刷新令牌?: number | undefined
  /**
   * **展开状态由外面给**（2026-08-21）：此前住在每个节点自己的 `useState` 里，树一重挂全塌。
   * 现在是一张按路径记的表，面板切走再切回来照样展开着（`state/files-memory.ts`）。
   * 不给就退回旧行为（根展开、别的收着）。
   */
  展开?: ReadonlySet<string> | undefined
  onToggle?: ((path: string, open: boolean) => void) | undefined
}) {
  const [自开, 设自开] = useState(depth === 0)
  const open = 展开 ? 展开.has(path) : 自开
  const setOpen = (f: (v: boolean) => boolean) => {
    const 下 = f(open)
    if (展开 && onToggle) onToggle(path, 下)
    else 设自开(下)
  }
  const [菜单, 设菜单] = useState<TreeMenuPosition | undefined>(undefined)
  const [listing, setListing] = useState<Listing | undefined>(undefined)
  const entries = useMemo(() => listing && sortedEntries(listing.entries, sort), [listing, sort])
  const [error, setError] = useState<string | undefined>(undefined)

  /**
   * **收到过的那个令牌**。用来分辨「第一次读」与「被要求重读」——
   * 后者要清掉上一次的错误（上一次读失败的目录，重读时应当有机会成功）。
   */
  const snapshot = useRef<{ path: string; token: number | undefined } | undefined>(undefined)
  // Callers can pass an inline loader. Only opening or refreshing starts a new read.
  const loader = useRef(load)
  useEffect(() => { loader.current = load }, [load])

  useEffect(() => {
    if (!open) return
    if (snapshot.current?.path === path && snapshot.current.token === 刷新令牌) return
    const controller = new AbortController()
    const request = { path, token: 刷新令牌 }
    loader.current(path, controller.signal)
      .then((r) => {
        if (controller.signal.aborted) return
        snapshot.current = request
        setListing(r)
        // **重读成功就把上一次的错抹掉**：留着的话人看到的是一段过期的坏消息
        setError(undefined)
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return
        snapshot.current = request
        setError(e instanceof Error ? e.message : String(e))
      })
    return () => controller.abort()
  }, [open, path, 刷新令牌])

  return (
    <li
      data-dock-dir={path}
      className={`tree-node${dropDirectory === path ? " drop-on" : ""}`}
    >
      {/* Local navigation already shows its open root in the address bar.
          Keep the remote root for drag-and-drop and folder downloads. */}
      {depth > 0 || !onBrowse || 操作?.onDownloadDir ? <Row
        className="tree-row"
        data-dock-path={path} data-dock-kind="dir" data-dock-dir={path}
        aria-expanded={open}
        active={focusedDirectory === path}
        /* 缩进量**是数据**（树的层级），不是设计决定——与内核占比条同一条理由 */
        style={{ paddingLeft: `calc(var(--dawn-space-2) + ${depth} * var(--dawn-space-3))` }}
        onClick={() => setOpen((v) => !v)}
        {...(depth > 0 ? 浮层事件(浮, name, undefined, [{ 图: "文件夹", 文: 所在目录(path) }], "文件夹", 树上的卡) : {})}
        onContextMenu={
          操作 && depth > 0
            ? (e) => {
                e.preventDefault()
                e.stopPropagation()
                设菜单({ ...菜单位置(e), origin: e.currentTarget })
              }
            : undefined
        }
      >
        <span className="name">
          {/* 一个三角靠旋转表达两态：两个不同的字形会让展开看起来像换了个东西 */}
          <三角图标 className={`tree-caret${open ? " open" : ""}`} />
          <类型图标 类="dir" />
          {name || "／"}
        </span>
      </Row> : null}
      {onBrowse && depth > 0 ? <Button variant="ghost" size="icon" className="tree-browse-button" aria-label={tf("在此处浏览：{0}", name)} onClick={() => onBrowse(path)}><span className="files-forward-icon"><返回图标 /></span></Button> : null}
      {/**
        * **目录的删除入口：一颗常驻的「⋯」**（2026-08-18）。
        *
        * 照会话行那颗——**不做成悬停才出现的**。这个项目为
        * 「看不见的能力等于不存在」栽过两次（没标签的 `＋`、
        * `opacity: 0` 的删除键），两次作者的话都是「没有这个功能」，
        * 而两次代码都是好的。
        *
        * **必须在 `</Row>` 外面**：`Row` 自己就是个 `<button>`，
        * 套进去既是非法的 HTML，也会让外层那颗的可及名字**吞掉**
        * 内层的 `aria-label`——`getByRole` 于是一次匹配到两个元素。
        * （2026-08-18 e2e 当场抓到。）
        *
        * 树根仅在支持文件夹下载时提供菜单，且不提供删除。删掉正在查看的根目录会使树失去位置。
        */}
      {操作 && (depth > 0 || 操作.onDownloadDir) ? <行操作钮 path={path} name={name} kind="dir" 操作={depth === 0 ? { ...操作, onDelete: undefined } : 操作} 菜单={菜单} 设菜单={设菜单} /> : null}
      {open && error ? <p className="caveat tree-note" role="alert">{error}</p> : null}
      {open ? (
        !listing ? (error ? null :
          <Loader label={t("正在读目录")} inline />
        ) : (
          <ul className="tree-list">
            {(projectRoot || !listing.ignored) && !listing.entries.length && !listing.omitted &&
              <li className="tree-note hint">{t("暂无可显示的文件")}</li>}
            {entries?.map((e) =>
              e.kind === "dir" ? (
                <DirNode
                  key={e.name}
                  sort={sort}
                  path={path ? absoluteFilePath(e.name, path) : e.name}
                  name={e.name}
                  depth={depth + 1}
                  selected={selected}
                  onSelect={onSelect}
                  onBrowse={onBrowse}
                  focusedDirectory={focusedDirectory}
                  load={load}
                  {...(刷新令牌 === undefined ? {} : { 刷新令牌 })}
                  {...(操作 ? { 操作 } : {})}
                  {...(浮 ? { 浮 } : {})}
                  dropDirectory={dropDirectory}
                  {...(展开 ? { 展开 } : {})}
                  {...(onToggle ? { onToggle } : {})}
                />
              ) : (
                <FileRow
                  key={e.name}
                  path={path ? absoluteFilePath(e.name, path) : e.name}
                  entry={e}
                  depth={depth}
                  selected={selected}
                  onSelect={onSelect}
                  {...(操作 ? { 操作 } : {})}
                  {...(浮 ? { 浮 } : {})}
                />
              ),
            )}
            {/* **忽略与省略都要出声**，否则人会以为那些文件不存在 */}
            {listing.ignored > 0 || listing.omitted > 0 ? (
              <li>
                <p className="hint tree-note">
                  {listing.ignored > 0 ? tf("已忽略 {0} 项（.git / node_modules 等）", listing.ignored) : ""}
                  {listing.ignored > 0 && listing.omitted > 0 ? "；" : ""}
                  {listing.omitted > 0 ? tf("另有 {0} 项未列出（一层最多 1000）", listing.omitted) : ""}
                </p>
              </li>
            ) : null}
          </ul>
        )
      ) : null}
    </li>
  )
}

/* ── 预览面 ──────────────────────────────────────────────────────── */

/**
 * 一个文件的预览。
 *
 * **三态各说各的话**：图直接显示、文本显示内容、**其它说清是什么多大**——
 * 一片空白会被读成「这个文件是空的」。
 */
export function canExpandFilePreview(content: FileContent | undefined): boolean {
  return content?.kind === "text" || content?.kind === "table"
}

export function FilePreview({
  path,
  content,
  onOpenExternally,
  onDownload,
  onDelete,
  进废纸篓,
  navigation,
  fitContainer = false,
  readingExpanded = false,
  onToggleReading,
  onClosePreview,
  readFile,
  onOpenFile,
  onLocate,
  reportAction,
}: {
  reportAction?: React.ReactNode
  onLocate?: (() => void) | undefined
  path: string | undefined
  content: FileContent | undefined
  onOpenExternally?: ((path: string) => void) | undefined
  /** 给了才画「下载」。**本地文件不给**——它已经在这台机器上了 */
  onDownload?: (path: string) => void
  /** 给了才画那颗删除。**文案跟着 `进废纸篓` 走** */
  onDelete?: (path: string) => void
  /** 这台机器上删了还回得来吗。**本地 true、远端 false** */
  进废纸篓?: boolean
  navigation?: PreviewNavigation | undefined
  fitContainer?: boolean
  /** 阅读只在所属坞里展开，由容器隐藏导航；不改变坞宽度。 */
  readingExpanded?: boolean
  onToggleReading?: () => void
  onClosePreview?: (() => void) | undefined
  readFile?: ((path: string) => Promise<FileContent>) | undefined
  onOpenFile?: ((path: string) => void) | undefined
}) {
  if (!path) {
    return <EmptyState icon={<DockIcon who="files" />} title={t("选一个文件")} description={t("上面是这台机器上的目录。")} />
  }
  if (!content) return <Loader label={t("正在读文件")} />
  if (content.kind === "pdf" || content.kind === "image") return <VisualFilePreview path={path} content={content} onOpenExternally={onOpenExternally} onDownload={onDownload} onDelete={onDelete} 进废纸篓={进废纸篓} navigation={navigation} fitContainer={fitContainer} onClosePreview={onClosePreview} onLocate={onLocate} />
  const script = content.kind === "text" && content.mediaType !== "text/markdown"
  const readingLabel = readingExpanded ? t("还原") : t("展开阅读")
  const deleteLabel = 进废纸篓 ? t("移到废纸篓") : t("永久删除")
  const actions = <>
    {onLocate ? <Button variant="ghost" size="icon" aria-label={t("打开所在目录")} data-tooltip={t("打开所在目录")} onClick={onLocate}><文件夹描边图标 /></Button> : null}
    {onLocate && onOpenExternally ? <Button variant="ghost" size="icon" aria-label={t("用系统程序打开")} data-tooltip={t("用系统程序打开")} onClick={() => onOpenExternally(path)}><外部打开图标 /></Button> : null}
    {canExpandFilePreview(content) && onToggleReading ? <Button variant="ghost" size="sm" aria-expanded={readingExpanded} aria-label={readingLabel} data-tooltip={readingLabel} onClick={onToggleReading}>
        {readingExpanded ? <面板宽度图标 expand={false} /> : <放大预览图标 />}<span>{readingLabel}</span>
      </Button> : null}
    {onDownload ? (
      <Button variant="ghost" size="sm" aria-label={t("下载")} data-tooltip={t("下载")} onClick={() => onDownload(path)}>
        <下载图标 /><span>{t("下载")}</span>
      </Button>
    ) : null}
    {/**
      * **本地删和远端删不是同一个操作，所以文案必须不同**（批 5）。
      *
      * 本地走 Electron 的废纸篓（后悔得回来），远端只有 SFTP `unlink`
      * （没了就是没了）。同一颗按钮、同一个「删除」二字，
      * 一边可恢复一边不可恢复——**这次的代价是数据**。
      */}
    {onDelete && !script ? (
      <Button variant="ghost" size="sm" aria-label={deleteLabel} data-tooltip={deleteLabel} onClick={() => onDelete(path)}>
        <删除图标 /><span>{deleteLabel}</span>
      </Button>
    ) : null}
  </>

  return (
    <div className={`preview${script ? " preview-script" : " preview-document"}${onClosePreview ? " preview-collapsible" : ""}`}>
      <header className="preview-head" tabIndex={0}>
        <span className="name" tabIndex={0} aria-label={path} title={path}>{path.split("/").pop() || path}</span>
        <div className="script-preview-actions">{actions}</div>
        {onClosePreview ? <PreviewCloseButton onClose={onClosePreview} /> : null}
      </header>

      {script ? <FilePreviewContent path={path} content={content} onOpenExternally={onOpenExternally} /> : (
        <div className="preview-body">{reportAction}<FilePreviewContent path={path} content={content} readFile={readFile} onOpenFile={onOpenFile} onOpenExternally={onOpenExternally} /></div>
      )}
    </div>
  )
}


/** Shared read-only content; callers own their toolbar and collapse behavior. */
export function FilePreviewContent({path,content,onOpenExternally,readFile,onOpenFile}: {
  path: string; content: FileContent; onOpenExternally?: ((path: string) => void) | undefined
  readFile?: ((path: string) => Promise<FileContent>) | undefined
  onOpenFile?: ((path: string) => void) | undefined
}) {
  if(content.kind === "image") return <div className="visual-preview-stage"><img className="preview-img" src={`data:${content.mediaType};base64,${content.base64}`} alt={tf("预览：{0}",path)} /></div>
  if(content.kind === "pdf") return <PdfCanvas path={path} base64={content.base64} range={content.range}/>
  return <>
      {content.kind === "table" ? (
        <数据表 key={path} path={path} t={content.table} />
      ) : content.kind === "text" ? (
        <>
          {/* Markdown渲染，脚本只上色；不通过Markdown重写代码原文。 */}
          {content.mediaType === "text/markdown" ? (
            <AgentMarkdown key={path} text={content.text} streaming={false} file={readFile && onOpenFile ? { path, readFile, onOpenFile } : undefined} />
          ) : (
            <ScriptPreview key={path} path={path} text={content.text} mediaType={content.mediaType} wrap={true} />
          )}
          {content.truncated ? (
            <p className="hint">
              {tf("文件较大，只显示了前 {0}（共 {1}）", bytes(content.truncated.keptBytes), bytes(content.truncated.originalBytes))}
            </p>
          ) : null}
        </>
      ) : (
        <div className="preview-other">
          {/* **说清是什么、多大**，并给一条出路 */}
          <p className="unknown">{t("不能在应用里预览")}</p>
          <p className="caveat">{content.reason}</p>
          {onOpenExternally ? <div className="state-action">
            <Button variant="outline" size="sm" onClick={() => onOpenExternally(path)}>
              {t("用系统程序打开")}
            </Button>
          </div> : null}
        </div>
      )}
  </>
}


/* ── 整个视图 ────────────────────────────────────────────────────── */

/**
 * 一张表（2026-08-14）。
 *
 * **摘要在上、数据在下**：人打开一个数据文件，第一个问题是「多大、有哪些列」，
 * 第二个才是「长什么样」。反过来排的话，得先滚过一屏数据才知道它有多少行。
 *
 * **推断出来的类型要写着「推断」**：CSV 没有 schema，
 * 把猜出来的摆成事实，下一步就会有人拿它当依据。
 *
 * 类型**从协议推导**（`FileContent`），不从 `files/table.ts` 引——
 * 那是后端模块，而这一屏与后端之间只该有协议这一层
 * （本文件头注的原话：*「目录与文件内容的类型从协议推导，不在这里再抄一份」*）。
 */
/**
 * 推断出来的那几个类型名。**它们既是值又是标签**——
 * 与命令分组（`commands.ts` 的 `COMMAND_GROUPS`）同一个形状：
 * 协议上传过来的是中文原文，那就是 msgid；翻译发生在渲染处。
 *
 * `msgid()` 只是让扫描看得见这几句，运行时什么都不做。
 * 不写的话，英文表里那六条会被判成「谁也不用的孤儿」——
 * 而它们其实天天在用，只是调用点是个变量。
 */
const 类型名 = [
  msgid("数值"),
  msgid("整数"),
  msgid("布尔"),
  msgid("日期"),
  msgid("文本"),
  msgid("空"),
] as const

function 数据表({ path, t: 表 }: { path: string; t: Extract<FileContent, { kind: "table" }>["table"] }) {
  const summary = useId()
  return (
    <div className="table-preview">
      <p className="table-summary" id={summary}>
        {表.totalRows === undefined
          ? tf("{0} 列 · 行数未知（文件没读完）", String(表.columns.length))
          : tf("{0} 行 × {1} 列", String(表.totalRows), String(表.columns.length))}
      </p>
      {/* **截断要出声**（规格 7.5）：一份被砍过的表和完整的长得一模一样 */}
      {表.truncated ? <p className="caveat">{表.truncated}</p> : null}
      {表.columns.length === 0 ? (
        <EmptyState title={t("这个文件里没有列")} description={t("它可能是空的，或者不是分隔文本。")} />
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={path} aria-describedby={summary}>
          <table className="data-table" aria-label={path}>
            <thead>
              <tr>
                {表.columns.map((c, i) => (
                  <th scope="col" key={`${c.name}-${i}`}>
                    <span className="col-name">{c.name}</span>
                    {/* 类型与缺失各占一行：**它们是两个问题**，挤在一起谁都看不清 */}
                    <span className="col-type">{tf("推断：{0}", t(c.inferred))}</span>
                    {c.missing > 0 ? (
                      <span className="col-missing">{tf("缺 {0}", String(c.missing))}</span>
                    ) : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {表.rows.map((r, i) => (
                <tr key={i}>
                  {表.columns.map((_c, j) => (
                    <td key={j} title={r[j] || undefined}>{r[j] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export type SearchResult = ResponseOf<"searchFiles">

/**
 * 搜索结果单（dock-polish ③）。**截断要出声**：停在哪条预算上、看了多少、跳过了几个目录，
 * 一句话说清——「只有这些」与「只看了这些」在屏幕上必须长得不一样。
 */
function SearchResults({
  查询,
  结果,
  错,
  忙,
  根,
  selected,
  onPick,
}: {
  查询: string
  结果: SearchResult | undefined
  错: string | undefined
  忙: boolean
  根: string
  selected: string | undefined
  onPick: (m: SearchResult["matches"][number]) => void
}) {
  if (!查询) return <div className="files-search-results"><EmptyState title={t("输文件名的一部分开始搜")} /></div>
  if (错) return <div className="files-search-results"><EmptyState title={t("搜不了")} description={错} /></div>
  if (!结果) return <Loader label={t("搜索中")} />
  const 根前缀 = 根 === "" ? "" : `${根.replace(/\/+$/, "")}/`
  const 显示 = (p: string) => (根前缀 && p.startsWith(根前缀) ? p.slice(根前缀.length) : p)
  const 截断句 = 结果.truncated
    ? 结果.truncated === "matches"
      ? tf("只列了前 {0} 条就停了——再打几个字缩小范围", 结果.matches.length)
      : 结果.truncated === "visited"
        ? tf("看了 {0} 条还没看完就停了——换个起点或再打几个字", 结果.visited)
        : tf("搜了一会儿没搜完（看了 {0} 条）——换个起点或再打几个字", 结果.visited)
    : undefined
  const 跳过句 = 结果.skippedDirs > 0 ? tf("没进 {0} 个默认忽略的目录（.git、node_modules 这类）", 结果.skippedDirs) : undefined
  return (
    <nav className="file-tree files-search-results" aria-label={t("搜索结果")} aria-busy={忙}>
      {结果.matches.length === 0 ? (
        <EmptyState title={tf("没有名字里带「{0}」的", 查询)} description={tf("看了 {0} 条", 结果.visited)} />
      ) : (
        <ul className="tree-list">
          {结果.matches.map((m) => {
            const 相 = 显示(m.path)
            const 斜 = 相.lastIndexOf("/")
            const 名 = 斜 >= 0 ? 相.slice(斜 + 1) : 相
            const 在 = 斜 >= 0 ? 相.slice(0, 斜) : ""
            return (
              <li key={m.path}>
                <Row active={m.path === selected} className="tree-row search-hit" onClick={() => onPick(m)}>
                  {m.kind === "dir" ? <文件夹图标 className="row-icon" /> : <文件图标 className="row-icon" />}
                  <span className="sess">
                    <span className="name">{名}</span>
                    {在 ? <span className="sub">{在}</span> : null}
                  </span>
                </Row>
              </li>
            )
          })}
        </ul>
      )}
      {截断句 || 跳过句 ? (
        <p className="caveat files-search-note">
          {截断句}
          {截断句 && 跳过句 ? " · " : ""}
          {跳过句}
        </p>
      ) : null}
    </nav>
  )
}

export function FilesView({
  previewOpen = true,
  onClosePreview,
  onRefreshPreview,
  selected,
  content,
  loadDir,
  readFile,
  onSelect,
  onOpenExternally,
  onCreateFolder,
  onChooseProject,
  workingDirectoryOnly = false,
  onInitLayout,
  report,
  previewingReport,
  机器,
  serverAddress,
  初始根,
  onDownload,
  onUploadDirectory,
  onDownloadDirectory,
  directoryTransfers,
  onUpload,
  onDelete,
  onDeleteDir,
  onDropUpload,
  onDropDownload,
  进废纸篓,
  刷新令牌 = 0,
  铺开,
  onExpand,
  onShrink,
  search,
  路径,
  onInsert,
  展开,
  onToggle,
  navigation,
  canModifyPath,
  onManage,
}: {
  onManage?: ManageEntry | undefined
  navigation?: DirectoryNavigation | undefined
  canModifyPath?: ((path: string) => boolean) | undefined
  previewOpen?: boolean
  onRefreshPreview?: (path: string) => Promise<void>
  onClosePreview?: (() => void) | undefined
  selected: string | undefined
  content: FileContent | undefined
  loadDir: (path: string) => Promise<Listing>
  readFile?: ((path: string) => Promise<FileContent>) | undefined
  onSelect: (path: string) => void
  onOpenExternally?: ((path: string) => void) | undefined
  /**
   * 按科研目录结构初始化（2026-08-14）。
   *
   * **入口放在文件这一屏**，因为它做的事就是在这棵树上建目录——
   * 放进设置里的话，人得先想到「这是个设置」才找得到它。
   */
  report?: ReportOptions & { scope: string | undefined }
  previewingReport?: boolean
  onCreateFolder?: ((path: string, name: string) => Promise<void>) | undefined
  workingDirectoryOnly?: boolean
  onChooseProject?: ((path: string) => void) | undefined
  onInitLayout?: () => void
  serverAddress?: string | undefined
  机器?: string
  /**
   * 树从哪儿开始（批 3，2026-08-17）。
   *
   * **跟着你点进来的那个东西**：项目 → 工作区根（空串）；
   * 远端会话 → 那段会话在服务器上的当前目录；服务器 → 家目录。
   * 换机器时 `App` 会给这个组件换 `key`，于是状态从头来——
   * **上一台机器的路径留在这儿，比空着更坏**。
   */
  初始根?: string
  /** 给了才画「下载」。**本地文件不给**——它已经在这台机器上了 */
  onDownload?: (path: string) => void
  onUploadDirectory?: (path: string) => void
  onDownloadDirectory?: (path: string) => void
  directoryTransfers?: import("react").ReactNode
  /**
   * 传一个本机文件到**树上当前这个目录**。给了才画那颗按钮。
   *
   * **不长第二棵树**：另一头永远交给系统对话框，
   * 与 composer 里那颗「上传文件」是同一条路。两棵树的话，
   * 「我现在看的是哪边」就得靠人一直盯着。
   */
  onUpload?: (dir: string) => void
  /**
   * 变一下这个数，树就重读一遍（2026-08-17，e2e 撞出来的）。
   *
   * `DirNode` 读过一次就缓存住了——**传完一个文件之后树不会自己跟上**，
   * 屏幕上说「传好了」而树里没有它。那正是「看起来一切正常」的反面。
   */
  刷新令牌?: number
  onDelete?: (path: string) => void
  /** 删一个目录（树行上那颗「⋯」）。**与删文件分开传**：调用方要能只给其中一个 */
  onDeleteDir?: (path: string) => void
  /**
   * 把本机文件拖到某个目录上（2026-08-18）。
   *
   * **拖到哪一行就传到哪个目录**，而不是一律传到「当前目录」——
   * 后者要人自己记住当前是哪儿，而**拖拽这个动作本身就在指位置**。
   * 代价是每一行都要有放置高亮，不然人不知道会落在哪儿。
   */
  onDropUpload?: (dir: string, files: readonly File[], folders: readonly File[]) => void
  onDropDownload?: (path: string, folder: boolean) => void
  进废纸篓?: boolean
  /**
   * **横着分两栏的那一种摆法**（2026-08-19）。
   *
   * 同一个组件两种排布，**由坞的宽度决定**（`RIGHT_DOCK_两栏起点`）：
   *   - 窄：**上下**摞——树在上、预览在下。280px 横着切两半，两边都读不出来。
   *   - 宽：**左树、右预览**（08-20 作者定的；08-19 那版是反过来的，理由见 `.files-wide`）。
   *
   * **不为此复制一个组件**：两份长得一样的东西迟早各自漂移，
   * 而这里真正不同的只有一件事——横着还是竖着。
   */
  铺开?: boolean
  /** 展开状态与切换（按路径记，面板外面持有；见 `DirNode.展开`） */
  展开?: ReadonlySet<string> | undefined
  onToggle?: ((path: string, open: boolean) => void) | undefined
  /**
   * 「加宽」那颗按钮。**给了才画**——已经宽了的那一份不给：
   * 一颗按下去什么都不变的按钮，比没有这颗更让人怀疑自己点错了。
   */
  onExpand?: () => void
  /**
   * 「收窄」——加宽的反向（2026-08-21，作者：*「有加宽选项，怎么能没有恢复选项呢」*）。
   * 当前面板比本窗口默认宽度更宽时给；与「加宽」互斥，同一位置只给一颗。
   */
  onShrink?: () => void
  /** 按名字搜（dock-polish ③）。没给就不画那颗放大镜 */
  search?: ((query: string, 根: string) => Promise<SearchResult>) | undefined
  /**
   * 行菜单要的两样（dock-polish ⑤）：怎么把树上的路径算成「相对 / 绝对」，
   * 以及「插进输入框」往哪儿插。`路径` 没给就没有行菜单（连「⋯」也不画）。
   */
  路径?: 行操作["路径"] | undefined
  onInsert?: ((text: string) => void) | undefined
}) {
  const [跳到, 设跳到] = useState("")
  const treeFocusPending = useRef(false)
  const treeScrollBeforeReading = useRef<number | undefined>(undefined)
  const treeScrollAtClose = useRef<{ before: number; closed?: number } | undefined>(undefined)
  const closePreview = () => {
    const tree = 容器.current?.querySelector<HTMLElement>('.file-tree, .files-search-results')
    // hidden 树的 getter 为0，展开阅读用隐藏前的位置。
    const before = readingExpanded ? treeScrollBeforeReading.current : tree?.scrollTop
    treeScrollAtClose.current = before === undefined ? undefined : { before }
    treeFocusPending.current = true
    setReadingPath(undefined)
    onClosePreview?.()
  }
  useLayoutEffect(() => {
    const tree = 容器.current?.querySelector<HTMLElement>('.file-tree, .files-search-results')
    if (treeFocusPending.current && !previewOpen) {
      treeFocusPending.current = false
      const target = tree?.querySelector<HTMLElement>('.active') ?? tree?.querySelector<HTMLElement>('button') ?? 容器.current?.querySelector<HTMLInputElement>('.files-jump')
      target?.focus({ preventScroll: true })
    }
    const saved = treeScrollAtClose.current
    if (!previewOpen && tree && saved) {
      tree.scrollTop = saved.before
      // 目录变高会自然夹限，记下夹限后的实际值，以区分后续新滚动。
      saved.closed = tree.scrollTop
    } else if (previewOpen && saved) {
      if (tree && tree.scrollTop === saved.closed) tree.scrollTop = saved.before
      treeScrollAtClose.current = undefined
    }
  }, [previewOpen])
  const [sort, setSort] = useFileSort()
  const [readingPath, setReadingPath] = useState<string>()
  const readingExpanded = previewOpen && readingPath === selected && selected !== undefined && canExpandFilePreview(content)
  // 换文件立即退出，并清掉旧路径，返回旧文件也不继承阅读状态。
  useEffect(() => { setReadingPath(undefined) }, [selected, previewOpen])
  /**
   * **搜索模式**（2026-08-21，dock-polish ③）。放大镜一按，路径框换成搜索框，
   * 树换成结果单；Esc 或再按一次放大镜退出。两个框**占位符不同**——
   * 长得一样的两个输入框等于没有判据（2026-08-12 那三次）。
   */
  const [搜着, 设搜着] = useState(false)
  const [查询, 设查询] = useState("")
  const [结果, 设结果] = useState<SearchResult | undefined>(undefined)
  const [搜错, 设搜错] = useState<string | undefined>(undefined)
  const [搜忙, 设搜忙] = useState(false)
  /**
   * 树根。**跳转就是换根**（批 2，2026-08-17）。
   *
   * 只跳转，不搜索（见设计文档第三节）：跳转是一次 `readdir`，
   * 而搜索在 SFTP 里**没有原语**，得递归走目录或者在别人机器上起一个 `find`
   * ——那要有上界，而且截断了必须出声。等真的点累了再做。
   *
   * **路径不存在不用我们报**：换了根之后 `DirNode` 自己会把 `readdir`
   * 的错误显示出来。多写一处校验就是多一份会说不同话的实现。
   */
  const [legacyRoot, setLegacyRoot] = useState(初始根 ?? "")
  const 根 = navigation?.directory?.path ?? legacyRoot
  const 设根 = (path: string) => { if (navigation) void navigation.navigate(path); else setLegacyRoot(path) }
  const previousRoot = useRef(根)
  const [focusedDirectory, setFocusedDirectory] = useState<string>()
  useEffect(() => {
    setFocusedDirectory(parentFilePath(previousRoot.current) === 根 ? previousRoot.current : undefined)
    previousRoot.current = 根
  }, [根])
  const rootExpanded = useMemo(() => navigation && 展开 ? new Set([...展开, 根]) : 展开, [navigation, 展开, 根])
  // 仅作位置说明：本地操作仍传相对路径，远端仍传原绝对路径。
  const 根目录路径 = 路径?.(初始根 ?? "").绝对 || 初始根 || ""
  const projectPath = navigation?.directory?.projectPath ?? 根目录路径
  const remoteMachine = !!onUpload || serverAddress !== undefined
  const machineAddress = remoteMachine ? serverAddress : projectPath
  const 根目录名称 = 根目录路径.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || 根目录路径
  const 上级目录名 = 根目录路径.replace(/[\\/]+$/, "").split(/[\\/]/).slice(0, -1).filter(Boolean).at(-1)
  const 路径分隔符 = 根目录路径.includes("\\") ? "\\" : "/"
  const 上级目录提示 = 上级目录名 ? `… ${路径分隔符} ${上级目录名} ${路径分隔符}` : 路径分隔符
  const 路径区域Id = useId()
  const [路径展开, 设路径展开] = useState(false)
  useEffect(() => 设路径展开(false), [根目录路径])
  /**
   * **手动刷新**（2026-08-19，作者要的）。
   *
   * 作者：*「可以给 DAWN 的文件里面增加一个刷新的按钮，这样就不需要
   * 试试更新了，多刷新其实就好了。」*
   *
   * 自动刷新只管三件事（传完、删完、切回窗口）；在服务器上跑着的脚本
   * 把文件写出来的那一刻，**界面上没有任何东西会知道**。与其替它猜
   * 什么时候该刷，不如给一颗按钮——**自己按一下，比「怎么还不出来」好**。
   *
   * 它与外面传进来的令牌**相加**：两个来源，任一个动一下这一层就重读，
   * 而且走的是同一条路（展开状态不丢）。
   */
  const [手动刷新, 设手动刷新] = useState(0)
  const 合令牌 = (刷新令牌 ?? 0) + 手动刷新
  const [directoryLoads, setDirectoryLoads] = useState(0)
  const [refreshingPreview, setRefreshingPreview] = useState(false)
  const refreshing = directoryLoads > 0 || 搜忙 || refreshingPreview
  const refresh = async () => {
    设手动刷新(n => n + 1)
    if (!previewOpen || !selected || !onRefreshPreview) return
    setRefreshingPreview(true)
    try {
      await onRefreshPreview(selected)
    } finally {
      setRefreshingPreview(false)
    }
  }
  // An unchanged Markdown document may reference a newly overwritten figure.
  // Scope its image reads to the current snapshot, not to every tree render.
  const readPreviewAsset = useMemo(() => readFile && ((path: string) => readFile(path)), [readFile, content])
  const trackedLoadDir = useMemo(() => async (path: string, signal: AbortSignal) => {
    // Retire superseded reads immediately. The transport may still be waiting on a remote host.
    const finish = () => setDirectoryLoads(n => n - 1)
    setDirectoryLoads(n => n + 1)
    signal.addEventListener("abort", finish, { once: true })
    try {
      return await loadDir(path)
    } finally {
      signal.removeEventListener("abort", finish)
      if (!signal.aborted) finish()
    }
  }, [loadDir])
  /** 悬停在哪一行上（那张卡是 fixed 的，画在面板最外层） */
  const [浮着的, 设浮着的] = useState<悬停浮层 | undefined>(undefined)
  /** 行菜单做完一件事说一句（复制成没成）；三秒后自己消失 */
  const [行注, 设行注] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!行注) return
    const id = setTimeout(() => 设行注(undefined), 3000)
    return () => clearTimeout(id)
  }, [行注])
  const dock = useDockActions({
    scope: navigation?.identity ?? 根目录路径, manage: onManage, current: 根, project: projectPath,
    machine: 机器 ?? t("本机"), upload: onDropUpload, download: onDropDownload, note: 设行注, paths: 拖进来的本机路径, expand: onToggle,
  })
  const papers = useProjectLiterature({
    identity: navigation?.identity ?? 根目录路径, root: workingDirectoryOnly ? "" : projectPath,
    read: readFile, paths: 路径, insert: onInsert, note: 设行注,
  })
  const 操作: 行操作 | undefined = useMemo(
    () =>
      路径
        ? {
            路径,
            papers,
            onInsert,
            onDelete: onDelete || onDeleteDir ? (p, kind) => (kind === "dir" ? onDeleteDir?.(p) : onDelete?.(p)) : undefined,
            onNote: 设行注,
            onDownloadFile: onDownload, onDownloadDir: onDownloadDirectory,
            canModify: canModifyPath, dock,
          }
        : undefined,
    [路径, papers, onInsert, onDelete, onDeleteDir, onDownload, onDownloadDirectory, canModifyPath, dock],
  )
  // 打字停 250ms 再搜；结果回来时查询已经变了就丢掉——晚到的旧结果不许盖新的
  const searchTrigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const q = 查询.trim()
    if (!搜着 || !search || !q) {
      设搜忙(false)
      设结果(undefined)
      设搜错(undefined)
      return
    }
    设结果(undefined)
    设搜错(undefined)
    let 作废 = false
    const id = setTimeout(() => {
      设搜忙(true)
      search(q, 根)
        .then((r) => {
          if (作废) return
          设结果(r)
          设搜错(undefined)
        })
        .catch((e: unknown) => {
          if (作废) return
          设搜错(e instanceof Error ? e.message : String(e))
        })
        .finally(() => {
          if (!作废) 设搜忙(false)
        })
    }, 250)
    return () => {
      作废 = true
      clearTimeout(id)
    }
  }, [搜着, 查询, 根, search, 合令牌])
  const 树宽 = useStore($fileTreeWidth)
  const 树高 = useStore($fileTreeHeight)
  const 容器 = useRef<HTMLDivElement>(null)
  const [可用, 设可用] = useState({ width: 0, height: 0, transferMaxHeight: 0, toolbarMaxHeight: Infinity, treeMinimumHeight: 0 })
  // 文件读取期间仍按后缀识别，切换两张图时不闪回旧树高。
  const 文件类 = selected ? 文件类按名字(selected, "file") : undefined
  const 视觉文件 = content ? content.kind === "pdf" || content.kind === "image" : 文件类 === "pdf" || 文件类 === "image"
  const [手调视觉树, 设手调视觉树] = useState(false)
  useEffect(() => { if (!视觉文件) 设手调视觉树(false) }, [视觉文件])
  useEffect(() => {
    const el = 容器.current
    if (!el) return
    const fixedSelector = ":scope > .files-where, :scope > .files-transfers, :scope > .files-row-note"
    const measure = () => {
      const fixed = [...el.querySelectorAll<HTMLElement>(fixedSelector)]
        .reduce((sum, child) => sum + child.getBoundingClientRect().height, 0)
      const footer = el.querySelector<HTMLElement>(":scope > .files-transfers")
      const footerHeight = footer?.getBoundingClientRect().height ?? 0
      const details = footer?.querySelector<HTMLElement>(".transfer-scroll")
      // 展开后至少留到首条任务的进度线和实时速度，窄窗需算上换行。
      // 通常占三分之一，必要时增长到一半；仍给目录32px、带内边距的预览96px留空间。
      const firstProgress = details?.querySelector<HTMLElement>(".transfer-job:first-child > .transfer-actions:has(.transfer-timing)")
        ?? details?.querySelector<HTMLElement>(".transfer-job > .transfer-progress")
      const detailMinimum = details && firstProgress
        ? Math.ceil(firstProgress.getBoundingClientRect().bottom - details.getBoundingClientRect().top + details.scrollTop) + 1
        : 32
      const surface = footer?.querySelector<HTMLElement>(".xfer")
      const summary = surface?.querySelector<HTMLElement>(":scope > .transfer-summary")
      const progress = surface?.querySelector<HTMLElement>(":scope > .transfer-progress")
      const timing = surface?.querySelector<HTMLElement>(":scope > .transfer-timing")
      const css = surface ? getComputedStyle(surface) : undefined
      const px = (key: keyof CSSStyleDeclaration) => css ? parseFloat(String(css[key])) || 0 : 0
      // Measure the unshrinkable summary separately: clipped flex children can
      // have zero clientHeight, which must not erase the space needed to reopen details.
      const minimumFooter = surface ? (summary?.getBoundingClientRect().height ?? 0) + (progress?.getBoundingClientRect().height ?? 0)
        + px("paddingTop") + px("paddingBottom") + px("marginTop") + px("marginBottom")
        + px("borderTopWidth") + px("borderBottomWidth") + px("rowGap") * (details ? 2 : 1)
        + (timing ? timing.getBoundingClientRect().height + px("rowGap") : 0)
        + (details ? detailMinimum : 0) : 0
      const toolbarHeight = el.querySelector<HTMLElement>(":scope > .files-where")?.getBoundingClientRect().height ?? 0
      const otherFixed = fixed - footerHeight - toolbarHeight
      const tree = el.querySelector<HTMLElement>(".file-tree")
      const treeCss = tree ? getComputedStyle(tree) : undefined
      const treePx = (key: keyof CSSStyleDeclaration) => treeCss ? parseFloat(String(treeCss[key])) || 0 : 0
      const treeScrollbarHeight = tree ? Math.max(0, tree.offsetHeight - tree.clientHeight - treePx('borderTopWidth') - treePx('borderBottomWidth')) : 0
      // The directory row budget includes margins, padding, borders and the
      // horizontal scrollbar, which consumes content height in narrow panels.
      // Reserving only 32 outer pixels can leave its actual content viewport empty.
      const treeMinimumHeight = Math.ceil((tree?.querySelector(".tree-row")?.getBoundingClientRect().height || 24)
        + treePx("marginTop") + treePx("marginBottom") + treePx("paddingTop") + treePx("paddingBottom")
        + treePx("borderTopWidth") + treePx("borderBottomWidth") + treeScrollbarHeight)
      const bodyMinimum = treeMinimumHeight + 96
      // In a narrow/short dock the wrapped toolbar can consume almost all height.
      // Keep every action reachable by scrolling that toolbar, rather than hiding preview or transfer controls.
      const toolbarMaxHeight = Math.max(0, el.clientHeight - otherFixed - bodyMinimum - Math.min(el.clientHeight / 2, minimumFooter))
      const transferMaxHeight = Math.min(el.clientHeight / 2, Math.max(0, el.clientHeight - fixed + footerHeight - bodyMinimum), Math.max(
        minimumFooter,
        (el.clientHeight - fixed + footerHeight) / 3,
      ))
      const next = { width: el.clientWidth, height: Math.max(0, el.clientHeight - fixed), transferMaxHeight, toolbarMaxHeight, treeMinimumHeight }
      设可用(prev => prev.width === next.width && prev.height === next.height && prev.transferMaxHeight === next.transferMaxHeight && prev.toolbarMaxHeight === next.toolbarMaxHeight && prev.treeMinimumHeight === next.treeMinimumHeight ? prev : next)
    }
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure)
    observer?.observe(el)
    for (const child of el.querySelectorAll<HTMLElement>(fixedSelector)) observer?.observe(child)
    const footerContent = el.querySelector(":scope > .files-transfers")
    const contentObserver = typeof MutationObserver === "undefined" ? undefined : new MutationObserver(measure)
    if (footerContent) contentObserver?.observe(footerContent, { childList: true, subtree: true, characterData: true })
    const treeContent = el.querySelector(".file-tree")
    if (treeContent) contentObserver?.observe(treeContent, { childList: true, subtree: true, characterData: true })
    window.addEventListener("resize", measure)
    measure()
    return () => { observer?.disconnect(); contentObserver?.disconnect(); window.removeEventListener("resize", measure) }
  }, [铺开, directoryTransfers !== undefined, 行注 !== undefined])
  const 期望树高 = 可用.height > 0
    ? clampFileTree(视觉文件 && !手调视觉树 ? Math.min(树高, 可用.height * .3) : 树高, 可用.height)
    : 树高
  // 矮窗临时缩小目录，避免最小树高把预览挤出网格；不改写用户拖动偏好。
  const 显示树高 = 可用.height > 0 && 可用.height < FILE_TREE_MIN + 160
    ? Math.min(期望树高, Math.max(可用.treeMinimumHeight, Math.min(可用.height * .4, 可用.height - 96)))
    : 期望树高
  const resizeLabel = onExpand ? t("加宽") : t("收窄")
  const resizeAction = onExpand || onShrink ? (
    <Button variant="ghost" size="icon" aria-label={resizeLabel} data-tooltip={resizeLabel} onClick={onExpand ?? onShrink}>
      <面板宽度图标 expand={!!onExpand} />
    </Button>
  ) : null
  const searchField = 搜着 && search ? (
    <input
      className="control files-jump files-search"
      value={查询}
      autoFocus
      aria-label={t("搜文件名")}
      placeholder={t("输文件名的一部分，Esc 退出搜索")}
      onChange={(e) => 设查询(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !在组词(e)) {
          e.preventDefault()
          e.stopPropagation()
          设搜着(false)
          设查询("")
          searchTrigger.current?.focus({ preventScroll: true })
        }
      }}
    />
  ) : null
  const 显示树宽 = 可用.width > 0 ? clampFileTree(树宽, 可用.width) : 树宽
  return (
    <div
      ref={容器}
      {...dock?.handlers}
      data-file-drop={dock?.outgoing ? "out" : dock?.incoming ? "in" : undefined}
      className={`files-view${铺开 ? " files-wide" : ""}${视觉文件 ? " files-view-visual" : ""}${readingExpanded ? " files-view-reading" : ""}${!previewOpen ? " files-preview-closed" : ""}`}
      /**
       * **树那一栏的尺寸由人拖**（2026-08-21，作者：*「面板中的文件和预览之间，应该可以挪动」*）。
       * 宽坞是列宽、窄坞是行高——两个数两个键，上下界按容器此刻的尺寸夹。
       */
      style={{
        ...(可用.width > 0 ? { "--file-transfer-max-height": `${可用.transferMaxHeight}px` } : {}),
        ...(可用.width > 0 ? { "--file-toolbar-max-height": `${可用.toolbarMaxHeight}px` } : {}),
        ...(!previewOpen
          ? { gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "auto auto minmax(0, 1fr) auto", gridTemplateAreas: '"where" "note" "tree" "xfer"' }
          : readingExpanded
          ? { gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "auto minmax(0, 1fr) auto", gridTemplateAreas: '"note" "preview" "xfer"' }
          : 铺开
          ? { gridTemplateColumns: `${显示树宽}px minmax(0, 1fr)` }
          : { gridTemplateRows: `auto auto ${显示树高}px minmax(0, 1fr) auto` })
      } as CSSProperties}
    >
      {dock?.overlays}
      <HoverCard 浮着的={dock?.outgoing ? undefined : 浮着的} />
      <ButtonHintLayer root={容器} className="files-view" />
      <div className="files-where" hidden={readingExpanded}>
        <div className="files-command-row">
          <FileMachine key={machineAddress} name={机器 ?? t("本机")} remote={remoteMachine}
            target={machineAddress} note={设行注} />
          {navigation ? null : searchField ?? (
            <input
              className="control files-jump"
              value={跳到}
              aria-label={t("跳到路径")}
              placeholder={t("输一个目录路径，回车跳过去")}
              onChange={(e) => 设跳到(e.target.value)}
              onKeyDown={(e) => {
                // 输入法组词途中那一下按键属于输入法（2026-09-06，`src/ui/ime.ts`）
                if (在组词(e)) return
                if (e.key !== "Enter") return
                const p = 跳到.trim()
                // **空的就不跳**：那不是「回到根目录」，那是「什么都没输」
                /**
                 * **只削结尾的斜杠，不削开头的**（2026-08-17 修）。
                 *
                 * 削开头对本地是对的（那边是相对工作区的路径），
                 * 对远端是错的——**那边绝对路径才是常态**，
                 * `/home/dawn` 被削成 `home/dawn` 之后 `readdir` 当然找不到。
                 *
                 * 本地输了绝对路径会被守卫**响亮拒绝**，那比悄悄改写它好：
                 * 悄悄改写等于替人决定他想去哪儿。
                 */
                if (p) 设根(p.replace(/\/+$/, ""))
              }}
            />
          )}
          <FileToolbar
            sort={!搜着 && <FileSortMenu sort={sort} onChange={setSort} />}
            navigation={navigation} workingDirectoryOnly={workingDirectoryOnly}
            onHome={() => { 设搜着(false); 设查询("") }}
            refresh={refresh} refreshing={refreshing}
            search={search ? (
              <Button
                ref={searchTrigger}
                variant="ghost"
                size="icon"
                aria-label={搜着 ? t("退出搜索") : t("搜文件名")}
                data-tooltip={搜着 ? t("退出搜索") : t("搜文件名")}
                aria-pressed={搜着}
                onClick={() => {
                  设搜着((v) => !v)
                  设查询("")
                }}
              >
                <搜索图标 />
              </Button>
            ) : null}
            upload={onUpload && <FileUploadMenu onFile={() => onUpload(根)} onFolder={onUploadDirectory ? () => onUploadDirectory(根) : undefined} />}
            folder={onCreateFolder ? {
              path: 根, machine: 机器 ?? t("本机"), create: onCreateFolder,
              unavailable: !navigation?.directory || navigation.busy ? t("正在读目录") :
                canModifyPath && !canModifyPath(根) ? t("请在当前工作区内新建文件夹") : undefined,
            } : undefined}
            more={{
              report, note: 设行注,
              choose: onChooseProject ? () => onChooseProject(根 || navigation?.directory?.projectPath || 根目录路径) : undefined,
              initialize: onInitLayout, reveal: dock?.revealCurrent,
            }}
            legacy={<>
              {!navigation && 根 !== (初始根 ?? "") ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    设根(初始根 ?? "")
                    设跳到("")
                  }}
                >
                  {t("回到根目录")}
                </Button>
              ) : null}
              {!navigation && resizeAction}
            </>}
          />
        </div>
        {navigation && searchField}
        {navigation ? <FileNavigationBar
          path={navigation.directory?.path ?? ""}
          projectPath={projectPath}
          navigate={navigation.navigate}
          workingDirectoryOnly={workingDirectoryOnly}
          pasteAction={dock?.paste}
          resizeAction={resizeAction}
        /> : null}
        {navigation?.busy ? <span className="hint" role="status">{t("正在读目录")}</span> : null}
        {navigation?.error ? <p className="caveat files-navigation-error" role="alert">{navigation.error}</p> : null}
        {!navigation && 根目录路径 ? (
          <div className="files-root-context" role="group" aria-label={t("文件根目录")}>
            <div className="files-root-header">
              <div className="files-root-identity">
                <span className="files-root-icon"><文件夹描边图标 /></span>
                <div className="files-root-name">
                  <span className="files-root-label">{t("项目文件夹")}</span>
                  <strong>{根目录名称}</strong>
                </div>
              </div>
            </div>
            <div className="files-root-location">
              <span className="files-root-parent">{上级目录提示}</span>
              <Button variant="text" size="inline" aria-expanded={路径展开} aria-controls={路径区域Id} onClick={() => 设路径展开(v => !v)}>
                {路径展开 ? t("收起路径") : t("完整路径")}<下拉图标 />
              </Button>
            </div>
            <code id={路径区域Id} className="files-root-path" hidden={!路径展开}>{根目录路径}</code>
          </div>
        ) : null}
      </div>
      {/**
        * 树外面套一层盒子，缝贴在盒子的尾边（宽坞在右、窄坞在下）。
        * **不能直接贴在 `nav` 上**：它 `overflow: auto`，贴在外沿的 4px 会被裁掉、点不到
        * （e2e 第一次跑就是这么红的）。
        */}
      {dock?.pending || 行注 || papers?.progress || papers?.selection.length ? (
        <div className="files-row-note">
          {(dock?.pending || 行注) && <span title={dock?.pending ?? 行注} role="status">{dock?.pending ?? 行注}</span>}
          {papers && <ProjectPaperActions data={papers}/>}
        </div>
      ) : null}
      <div className="file-tree-box" hidden={readingExpanded}>
      {搜着 && search ? (
        <SearchResults
          查询={查询.trim()}
          结果={结果}
          错={搜错}
          忙={搜忙}
          根={根}
          selected={selected}
          onPick={(m) => {
            if (m.kind === "dir") {
              // 选中目录 = 跳过去；搜索到此为止
              设根(m.path)
              设搜着(false)
              设查询("")
            } else onSelect(m.path)
          }}
        />
      ) : (
      <nav className="file-tree" data-dock-dir={根} aria-label={t("工作区文件")} onKeyDown={navigateTree}>
        <ul className="tree-list">
          {/**
            * `key` **只跟着根走**：换根要重新挂载，否则上一处的列表还留在那儿。
            *
            * **令牌不再拌进 key**（2026-08-19）：拌进去等于「刷新 = 重挂整棵树」，
            * 而重挂会把每一层展开状态清零。它现在作为 prop 往下走，
            * 每一层自己重读——**展开的还展开着**。
            */}
          {navigation && !navigation.directory ? null : <DirNode
            key={根}
            sort={sort}
            path={根}
            name={navigation ? 根.split("/").filter(Boolean).at(-1) || 根 : 根 || 根目录名称}
            depth={0}
            projectRoot={!!onInitLayout && 根 === navigation?.directory?.projectPath}
            selected={selected}
            onSelect={onSelect}
            onBrowse={navigation ? 设根 : undefined}
            focusedDirectory={focusedDirectory}
            load={trackedLoadDir}
            刷新令牌={合令牌}
            {...(操作 ? { 操作 } : {})}
            浮={设浮着的}
            dropDirectory={dock?.dropDirectory}
            {...(rootExpanded ? { 展开: rootExpanded } : {})}
            {...(onToggle ? { onToggle } : {})}
          />}
        </ul>
      </nav>
      )}
        {previewOpen ? <SideSash
          attach="edge"
          orientation={铺开 ? "vertical" : "horizontal"}
          width={铺开 ? 显示树宽 : 显示树高}
          min={FILE_TREE_MIN}
          max={Math.max(FILE_TREE_MIN, (铺开 ? 可用.width : 可用.height) - 160)}
          onResize={(px, phase) => {
            if (铺开) setFileTreeWidth(px, 可用.width, phase === "commit")
            else {
              if (视觉文件) 设手调视觉树(true)
              setFileTreeHeight(px, 可用.height, phase === "commit")
            }
          }}
          label={铺开 ? t("调整文件树宽度") : t("调整文件树高度")}
        /> : null}
      </div>
      {previewOpen ? <section className="file-preview">
        <ProjectPreviewDock.Provider value={papers}>
        <FilePreview
          reportAction={readingExpanded && previewingReport && report ? <PublishAnalysis key={report.scope} {...report} /> : null}
          path={selected}
          content={content}
          readFile={readPreviewAsset}
          onOpenFile={onSelect}
          onOpenExternally={onOpenExternally}
          onLocate={navigation && selected ? () => { const parent = parentFilePath(selected); if (parent) 设根(parent) } : undefined}
          fitContainer
          {...(onClosePreview ? { onClosePreview: closePreview } : {})}
          readingExpanded={readingExpanded}
          onToggleReading={() => {
            if (!readingExpanded) treeScrollBeforeReading.current = 容器.current?.querySelector<HTMLElement>('.file-tree, .files-search-results')?.scrollTop
            setReadingPath(readingExpanded ? undefined : selected)
          }}
          {...(onDownload ? { onDownload } : {})}
          {...(onDelete && (!selected || canModifyPath?.(selected) !== false) ? { onDelete } : {})}
          {...(进废纸篓 === undefined ? {} : { 进废纸篓 })}
        />
        </ProjectPreviewDock.Provider>
      </section> : null}
      {/** 传输固定在面板底部并独立于预览；没有选中文件、收起预览时也能查看任务。 */}
      {directoryTransfers ? <div className="files-transfers">{directoryTransfers}</div> : null}
    </div>
  )
}
