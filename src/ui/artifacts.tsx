import { ButtonHintLayer } from "./topbar.js"
import { DockIcon } from "./dock-icons.js"
import { imageShortcutTarget } from "./image-inspection.js"
import { ResultFiles, defaultFileLayout, useResultMetadata } from "./result-files.js"
import { useResultFileMenu, type ResultFileActions } from "./result-file-menu.js"
import type { Cell } from "../protocol/notebook-cells.js"
import { KernelPlotGallery } from "./kernel-plot-gallery.js"
import { isKernelPlotOutput } from "./kernel-plot-model.js"
import { resultProgress, type Activity } from "./result-progress.js"
import { ResultProgressStrip } from "./result-progress-strip.js"
import { resultSections } from "./result-sections.js"
import { ResultSteps, ResultReport, ResultViewButtons, type ResultView } from "./result-views.js"
import type { ResultLinks } from "./science-results.js"
import { useFigureMenu, type FigureMenuProps } from "./figure-menu.js"
import { ResultThumbnail } from "./result-previews.js"
import { fileRef, categories, resultCategory, resultSource, resultStage, type ResultCategory } from "./result-model.js"
import {TaskArtifactVersions,type CheckTaskArtifact} from './task-artifacts.js'
/**
 * 坞的「产物」格（spec 2026-08-26-产物 §5）：本会话生成了什么，实时列出来，点一个能看。
 * 保留清单和预览；保留/来源控件由父级注入，不替换结果预览。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { artifactEntries, type ArtifactTurn, type DisplayedArtifact } from "./artifact-list.js"
import type { ArtifactList } from "./state/catalog.js"
import { Button, EmptyState, Loader } from "./primitives.js"
import { canExpandFilePreview, FilePreview, 类型图标, type FileContent } from "./files.js"
import { 文件类按名字 } from "./file-kind.js"
import { $lang, t, tf } from "./i18n/index.js"
import { PreviewCloseButton } from "./preview-close-button.js"
import { 刷新图标 } from "./icons.js"

function ArtifactThumb({ a, dir, onOpen, loadThumb, refreshToken, current, menuProps, more }: {
  a: DisplayedArtifact
  dir: string
  onOpen: (path: string) => void
  loadThumb?: ((path: string) => Promise<string | undefined>) | undefined
  refreshToken: number
  current?: boolean
  more?: ReactNode
  menuProps: FigureMenuProps
}) {
  return (
    <li className={`artifact-thumb${a.exists === false ? " gone" : ""}`}>
      <Button variant="ghost" size="inline" className="artifact-thumb-open" {...menuProps} aria-current={current} aria-label={a.path} disabled={a.exists === false} onClick={() => onOpen(a.path)}>
        <ResultThumbnail path={a.path} load={a.exists===false ? undefined : loadThumb} refresh={refreshToken}/>
        <span className="name" title={a.path}>{a.path.slice(dir.length)}</span>
        {'routeId' in a ? <span className="artifact-source">{t("路线登记")}</span> : null}
                    {('target' in a)?<span className="artifact-source">{t("任务验收")}</span>:null}
        {a.exists === false ? <span className="caveat">{t("已不存在")}</span> : null}
      </Button>
      {more}
    </li>
  )
}

export function ArtifactsPanel({
  data,
  activityItems, sessionProgress, workingStepId, awaitingInput, route, disconnected, remoteLabel, onRevealRun,
  resultLinks, reportTitle, initialView = "steps", onViewChange,
  checkTaskArtifact,
  readFile,
  loadThumb,
  onOpenInFiles,
  onDownload,
  onOpenExternally,
  focus,
  onReload,
  renderPreviewActions,
  refreshToken = 0,
  hideRefreshAction = false,
  onAttachFigure, onOpenScript, kernelCells, fileActions,
}: {
  fileActions?: ResultFileActions | undefined
  checkTaskArtifact?:CheckTaskArtifact|undefined
  data: ArtifactList | undefined
  activityItems?: Activity["items"]
  sessionProgress?: Activity["session"]
  workingStepId?: Activity["workingStepId"]
  route?: Activity["route"]
  awaitingInput?: boolean | undefined
  disconnected?: boolean | undefined
  remoteLabel?: string | undefined
  onRevealRun?: (itemId:string) => void
  resultLinks?: ResultLinks | undefined
  reportTitle?: string | undefined
  initialView?: ResultView | undefined
  onViewChange?: (mode: ResultView) => void
  kernelCells?: readonly Cell[]
  onOpenScript?: ((path:string)=>void) | undefined
  onAttachFigure?: ((path:string, file:Extract<FileContent,{kind:"image"}>,script?:string)=>void) | undefined
  renderPreviewActions?: ((path: string) => ReactNode) | undefined
  readFile: (path: string) => Promise<FileContent>
  /** 图片产物的缩略图源（2026-08-27）：给它返回 data URL 才画格子里的小图，缺省就都退回占位方块 */
  loadThumb?: ((path: string) => Promise<string | undefined>) | undefined
  onOpenInFiles: (path: string) => void
  /**
   * 下载 = 远端拉到本机，本地文件没有这一说（与文件格同一契约）。
   * 缺省时不画下载：清单行不给那颗 ⤓，预览头也不转给 `FilePreview`。
   */
  onDownload?: ((path: string) => void) | undefined
  onOpenExternally: (path: string) => void
  /**
   * 外面（产物条）点了某个产物：直接进它的预览。
   * `nonce` 每次点击都要变——同一个 path 从「回到清单」再点回来也得能重新打开，
   * 光看 `path` 没变不会触发（effect 只挂在 `nonce` 上）。
   */
  focus?: { path: string; nonce: number; turn?: ArtifactTurn | undefined } | undefined
  /** 重读已登记的产物清单，不扫描工作区中未登记的文件。 */
  onReload?: (() => void | Promise<void>) | undefined
  refreshToken?: number | undefined
  /** 父面板已有常驻刷新入口时，复用父级的刷新令牌。 */
  hideRefreshAction?: boolean | undefined
}) {
  const figureMenu = useFigureMenu()
  const [attachError, setAttachError] = useState<string>()
  const [view,setResultView] = useState<ResultView>(initialView)
  const [layout,setLayout] = useState(defaultFileLayout)
  const [chapter,setChapter] = useState<string>()
  const [expanded,setExpanded] = useState<Record<string,boolean>>({})
  const [category,setCategory] = useState<ResultCategory>()
  const [stage,setStage] = useState("")
  const [grid,setGrid] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState<string>()
  const [localRefresh, setLocalRefresh] = useState(0)
  const refreshVersion = refreshToken + localRefresh
  const refreshPending = useRef(false)
  const refresh = async () => {
    if (!onReload || refreshPending.current) return
    refreshPending.current = true
    setRefreshing(true)
    setRefreshError(undefined)
    try {
      await onReload()
      setLocalRefresh(n => n + 1)
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : String(error))
    } finally {
      refreshPending.current = false
      setRefreshing(false)
    }
  }
  // 取清单失败时保留上一份清单和当前预览，错误仍在常驻入口旁显示。
  const lastData = useRef<ArtifactList | undefined>(undefined)
  if (!data) lastData.current = undefined
  if (data && !data.error) lastData.current = data
  const catalog = data?.error && lastData.current ? lastData.current : data
  const refreshAction = !hideRefreshAction && onReload ? <div className="artifacts-head">
    <Button variant="ghost" size="sm" aria-label={t("刷新产物")} aria-busy={refreshing} disabled={refreshing} onClick={() => void refresh()}>
      <刷新图标 />{refreshing ? t("正在刷新") : t("刷新")}
    </Button>
  </div> : null
  const refreshNotice = refreshError || (data?.error && lastData.current ? data.error : undefined)
  const listRoot = useRef<HTMLDivElement>(null)
  const scrollPosition = useRef(0)
  const previewRoot = useRef<HTMLDivElement>(null)
  const imagePosition = useRef<HTMLSpanElement>(null)
  const focusedClose = useRef<HTMLElement | null>(null)
  const returnFocusPath = useRef<string | undefined>(undefined)
  const [fromChat, setFromChat] = useState(false)
  const [看的, 设看的] = useState<string | undefined>(undefined)
  const [preview, setPreview] = useState<{ path: string; content: FileContent }>()
  const 内容 = preview?.path === 看的 ? preview?.content : undefined
  const [读错, 设读错] = useState<string | undefined>(undefined)
  const [重试次数, 设重试次数] = useState(0)
  const [readingPath, setReadingPath] = useState<string>()
  const readingExpanded = readingPath === 看的 && 看的 !== undefined && canExpandFilePreview(内容)
  useEffect(() => {
    setReadingPath(undefined)
    setPreview(undefined)
  }, [看的])
  useLayoutEffect(() => {
    // 读取中的外层关闭入口换成文件自身的关闭入口时，只接回原本属于关闭按钮的焦点。
    if (focusedClose.current && !focusedClose.current.isConnected && document.activeElement === document.body) {
      previewRoot.current?.querySelector<HTMLButtonElement>('.preview-close-button')?.focus({ preventScroll: true })
    }
  }, [内容, 读错, 看的])
  const closePreview = () => {
    returnFocusPath.current = 看的
    setReadingPath(undefined)
    setFromChat(false)
    设看的(undefined)
  }
  useLayoutEffect(() => {
    if (看的 || !returnFocusPath.current) return
    const button = [...(listRoot.current?.querySelectorAll<HTMLButtonElement>('button[aria-label]') ?? [])]
      .find(el => el.getAttribute('aria-label') === returnFocusPath.current)
    const body = listRoot.current?.closest(".delivery-body")
    if (body) body.scrollTop = scrollPosition.current
    button?.focus({ preventScroll: true })
    returnFocusPath.current = undefined
  }, [看的])

  /**
   * `readFile` 常常是父组件每次渲染新建的内联函数（`(p) => client.readFile(p)`）。
   * 挂进下面那个 effect 的依赖数组会导致它在每次父组件渲染时都被判定为「变了」，
   * 于是重新发起一次读取——用 ref 存住最新的一份，effect 只在真正该重跑时才跑。
   */
  const readFileRef = useRef(readFile)
  useEffect(() => {
    readFileRef.current = readFile
  })

  useLayoutEffect(() => {
    if (focus) {
      scrollPosition.current = 0
      returnFocusPath.current = undefined
      setFromChat(Boolean(focus.path))
      setCategory(undefined)
      setStage("")
      设看的(focus.path || undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只认 nonce：同一个 path 再点一次也要能重新打开
  }, [focus?.nonce])

  useEffect(() => {
    if (!看的) return
    let 活 = true
    设读错(undefined)
    readFileRef
      .current(看的)
      .then((c) => {
        if (活) setPreview({ path: 看的, content: c })
      })
      .catch((e: unknown) => {
        if (活) 设读错(e instanceof Error ? e.message : String(e))
      })
    return () => {
      // 读到一半用户已经点了「回到清单」或换看别的文件：迟到的内容/错误不许再冒出来
      活 = false
    }
    // 重试次数只用来强制重跑这个 effect——同一个 看的 也要能再读一遍
  }, [看的, 重试次数, refreshVersion, Boolean(data?.offlineResults)])

  const fileMenu = useResultFileMenu(disconnected ? undefined : fileActions, onOpenInFiles, onDownload, (path,next) => {
    if (看的 !== path) return
    if (next) 设看的(next)
    else closePreview()
  })
  const refreshStatus = <>{figureMenu.menu}{fileMenu.overlays}{attachError && <p role="alert" className="caveat">{attachError}</p>}{refreshNotice ? <p className="caveat" role="alert">{refreshNotice}</p> : null}{catalog?.taskArtifactsIssue?<p className="hint" role="status" data-authored="1">{catalog.taskArtifactsIssue}</p>:null}</>
  const turn = focus?.turn
  const unknownCount = turn?.unknownCount ?? catalog?.unknown.length ?? 0
  const entries = useMemo(() => {
    const all = artifactEntries(catalog)
    if (!turn) return all
    const byPath = new Map(all.map(file => [file.path, file]))
    // A modified file on a mixed card may have no separate creation record.
    return turn.paths.map(path => byPath.get(path) ?? fileRef(path))
  }, [catalog, turn])
  const metadata = useResultMetadata(entries, fileActions?.root,
    !turn && view==="details" && !disconnected ? fileActions?.directory : undefined, refreshVersion)
  const language = $lang.get()
  const progress = useMemo(()=>resultProgress(catalog?.analysisSteps ?? [], {
    items:activityItems, session:sessionProgress, workingStepId, awaitingInput, route, disconnected,
  }),[catalog?.analysisSteps,activityItems,sessionProgress,workingStepId,awaitingInput,route,disconnected,language])
  const plots = useMemo(() => {
    const cells = kernelCells?.filter(cell => cell.outputs.some(isKernelPlotOutput)) ?? []
    return { cells, count: cells.reduce((n,cell)=>n + cell.outputs.filter(isKernelPlotOutput).length,0) }
  }, [kernelCells])
  const kernelPlotCount = plots.count
  const sections = useMemo(()=>resultSections(entries, progress.rows, plots.cells),
    [entries,progress,plots,language])
  const galleryFor = (cells: readonly Cell[]) => cells.length
    ? <KernelPlotGallery resultPanel cells={cells} results={resultLinks} /> : null
  const kernelGallery = galleryFor(plots.cells)
  const progressStrip = <ResultProgressStrip progress={progress} remoteLabel={remoteLabel}
    disconnected={disconnected} awaitingInput={awaitingInput} report={view==="report"}/>
  if (!catalog) return <div className="artifacts-pane">{refreshAction}{refreshStatus}{progressStrip}<Loader label={t("正在取产物清单")} /></div>
  // **取失败要出声**（规格 7.5）：与「还在取」分开，否则转圈转到天荒地老
  if (catalog.error) {
    return (
      <div className="artifacts-pane">{refreshAction}{refreshStatus}{progressStrip}
      <EmptyState
        title={t("取不到产物清单")}
        description={catalog.error}
        {...(onReload ? { action: <Button size="sm" disabled={refreshing} onClick={() => void refresh()}>{t("重试")}</Button> } : {})}
      />
      </div>
    )
  }

  const showListTop = () => {
    const body = listRoot.current?.closest(".delivery-body")
    if (body) body.scrollTop = 0
  }
  function openFile(path: string) {
    scrollPosition.current = listRoot.current?.closest(".delivery-body")?.scrollTop ?? 0
    showListTop()
    设看的(path)
  }

  // The grid only has thumbnails. Read the selected original on demand using
  // the same session/connection and script provenance as the detail view.
  const attachment = (file: DisplayedArtifact) => {
    if (!onAttachFigure || file.kind !== "image" || file.exists === false) return undefined
    const { path } = file
    return async () => {
      setAttachError(undefined)
      try {
        const image = path === 看的 && 内容?.kind === "image" ? 内容 : await readFile(path)
        if (image.kind !== "image") throw Error(t("预览不可用"))
        onAttachFigure(path, image, resultSource(catalog, path)?.script)
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : t("读不到这个文件"))
      }
    }
  }
  const figureProps = (file: DisplayedArtifact) => file.exists === false ? {} :
    fileMenu.available(file.path) ? fileMenu.bind(file.path,attachment(file)) : figureMenu.bind(attachment(file))
  const more = (file: DisplayedArtifact, preview=false) => file.exists === false ? null :
    fileMenu.more(file.path,attachment(file),preview)
  const images = entries.filter(f=>f.kind==="image")
  const groups = sections.filter(section=>section.images.length)
  const selectedStage = groups.some(section=>section.id===stage) ? stage : ""
  const defaultCategory = kernelPlotCount || images.length ? "figures" : "all"
  const selected = category && (category==="all" || (category==="figures" && kernelPlotCount) ||
    entries.some(file=>resultCategory(file)===category)) ? category : defaultCategory
  const tabs = !turn && view==="types" && (entries.length || kernelPlotCount) ? <nav className="result-tabs" aria-label={t("结果类型")}>
    {(Object.entries(categories()) as [ResultCategory,string][]).map(([key,label])=>{
      const count = key==="all" ? entries.length : key==="figures" ? images.length + kernelPlotCount
        : entries.filter(f=>resultCategory(f)===key).length
      return <Button key={key} size="sm" variant="ghost" aria-pressed={selected===key} disabled={!count}
        onClick={()=>{setCategory(key);setStage("");if(看的)closePreview()}}>{label} <span>{count}</span></Button>
    })}
  </nav> : null
  const offline = catalog.offlineResults ? <p className="caveat" role="status">
    {catalog.offlineResults.length ? t("服务器分析记录暂不可用，已保留上次读取的文件清单。") : t("暂时无法读取服务器分析记录。")}
  </p> : null
  if (看的) {
    const source = resultSource(catalog,看的)
    const section = sections.find(group=>group.images.some(file=>file.path===看的))
    const label = section?.title ?? resultStage(看的)
    const series = (section?.images ?? []).filter(f=>f.exists!==false)
    const index = series.findIndex(f=>f.path===看的)
    const visual = 内容?.kind === "pdf" || 内容?.kind === "image"
    const currentFile = entries.find(file=>file.path===看的)
    const previewMenu = currentFile && more(currentFile,true)
    const previewProps = currentFile && previewMenu ? figureProps(currentFile) : undefined
    const pending = !内容
    const navigation = !visual ? <header className="artifacts-head" hidden={readingExpanded}>
      <Button variant="ghost" size="sm" onClick={closePreview}>
        {t("回到清单")}
      </Button>
      {pending ? <span className="name">{看的.split("/").pop()}</span> : null}
      <Button variant="ghost" size="sm" onClick={() => onOpenInFiles(看的)}>
        {t("在文件里定位")}
      </Button>
      {previewMenu}
      {pending ? <PreviewCloseButton onClose={closePreview} /> : null}
    </header> : null
    return (
      <div ref={previewRoot} className="artifacts-pane artifacts-preview" data-from-chat={fromChat || undefined}
        onKeyDown={event => {
          if (index < 0 || series.length < 2 || event.shiftKey) return
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
          const target = imageShortcutTarget(event)
          if (!target || !event.currentTarget.contains(target) ||
            !target.closest(".result-nav [aria-keyshortcuts], .result-nav [aria-live], .result-neighbours .artifact-thumb-open, .image-zoom")) return
          const next = series[index + (event.key === "ArrowLeft" ? -1 : 1)]
          if (!next) return
          event.preventDefault()
          event.stopPropagation()
          // The image button and thumbnails disappear while the next original is loading.
          imagePosition.current?.focus({ preventScroll: true })
          设看的(next.path)
        }}
        onContextMenu={event=>{
          if (!event.defaultPrevented && !window.getSelection()?.toString() && (event.target as Element).closest(".preview"))
            previewProps?.onContextMenu?.(event)
        }}
        onFocusCapture={e => { focusedClose.current = e.target.closest<HTMLElement>('.preview-close-button') }}
        onBlurCapture={e => { if (e.target.isConnected) focusedClose.current = null }}>
        <ButtonHintLayer root={previewRoot} className="artifacts-preview" />
        {refreshAction}{refreshStatus}{offline}
        {view==="types" && index>=0 && tabs}
        {index>=0 && series.length>1 && <div className="result-nav">
          <span className="name" title={看的}>{label}</span>
          <Button variant="ghost" size="sm" aria-keyshortcuts="ArrowLeft" disabled={!index} onClick={()=>设看的(series[index-1]!.path)}>{t("上一张图")}</Button>
          <span ref={imagePosition} aria-live="polite" tabIndex={-1}>{index+1} / {series.length}</span>
          <Button variant="ghost" size="sm" aria-keyshortcuts="ArrowRight" disabled={index===series.length-1} onClick={()=>设看的(series[index+1]!.path)}>{t("下一张图")}</Button>
        </div>}
        <TaskArtifactVersions artifacts={catalog.taskArtifacts?.filter(a=>a.path===看的)??[]} check={checkTaskArtifact}/>
        {index < 0 && renderPreviewActions?.(看的)}
        {fromChat || turn || index>=0 ? null : <ul className="artifacts-compact" aria-label={t("产物")} hidden={readingExpanded}>
          {entries.map(a => <li key={a.path} className={a.path === 看的 ? "current" : undefined}>
            <Button variant="ghost" size="sm" {...figureProps(a)} aria-label={a.path} aria-pressed={a.path === 看的} disabled={a.exists === false} onClick={() => 设看的(a.path)}>
              <span className="artifact-row-icon"><类型图标 类={文件类按名字(a.path, "file")} /></span>
              <span className="name">{a.path.split("/").pop()}</span>
              <span className="kind-tag">{a.kind.toUpperCase()}</span>
              {'routeId' in a ? <span className="artifact-source">{t("路线登记")}</span> : null}
                    {('target' in a||catalog.taskArtifacts?.some(file=>file.path===a.path))?<span className="artifact-source">{t("任务验收")}</span>:null}
              {a.exists === false ? <span className="caveat">{t("已不存在")}</span> : null}
            </Button>
            {more(a)}
          </li>)}
        </ul>}
        {navigation}
        {读错 && 内容 ? <p className="caveat" role="alert">
          {t("读不到这个文件")}：{读错}
          <Button variant="text" size="xs" onClick={() => 设重试次数(n => n + 1)}>{t("重试")}</Button>
        </p> : null}
        {读错 && !内容 ? (
          <EmptyState
            title={t("读不到这个文件")}
            description={读错}
            action={
              <Button size="sm" onClick={() => 设重试次数((n) => n + 1)}>
                {t("重试")}
              </Button>
            }
          />
        ) : (
          <FilePreview
            path={看的}
            content={内容}
            readFile={readFile}
            onOpenFile={onOpenInFiles}
            {...(!onDownload ? {onOpenExternally} : {})}
            onClosePreview={closePreview}
            readingExpanded={readingExpanded}
            onToggleReading={() => setReadingPath(readingExpanded ? undefined : 看的)}
            {...(visual ? { navigation: {
              fileMenu: previewMenu, menuProps: previewProps,
              onBack: closePreview, onLocate: () => onOpenInFiles(看的),
              onAttach: onAttachFigure && 内容?.kind==="image" ? () => onAttachFigure(看的,内容,source?.script) : undefined,
            } } : {})}
            {...(onDownload ? { onDownload } : {})}
          />
        )}
        {内容?.kind==="image" && <>
          {index >= 0 && series.length>1 && <ul className="artifact-thumb-grid result-neighbours">
            {series.slice(Math.max(0,Math.min(index-1,series.length-4))).slice(0,4).map(a=>
              <ArtifactThumb key={a.path} a={a} menuProps={figureProps(a)} more={more(a)} current={a.path===看的} dir={a.path.slice(0,a.path.lastIndexOf("/")+1)} loadThumb={loadThumb} refreshToken={refreshVersion} onOpen={设看的}/>)}
          </ul>}
          {source?.script && onOpenScript && <div className="result-nav">
            <Button variant="outline" size="sm" onClick={()=>onOpenScript(source.script!)}>{t("查看脚本")}</Button>
          </div>}
          <div className="result-source hint">{看的}{source?.script && <div>{tf("来源脚本：{0}",source.script)}</div>}
            {source?.stale && <span className="caveat">{t("待更新")}</span>}
            {source?.failed && <span className="caveat">{t("运行失败")}</span>}
          </div>
        </>}
        {index >= 0 && renderPreviewActions?.(看的)}
        {unknownCount > 0 ? <p className="caveat">{tf("另有 {0} 次运行产出未知", unknownCount)}</p> : null}
      </div>
    )
  }

  if (entries.length === 0 && !progress.rows.length && !disconnected && catalog.unknown.length === 0 && !kernelGallery && !offline) {
    return <div className="artifacts-pane">{refreshAction}{refreshStatus}<EmptyState icon={<DockIcon who="artifacts" />} title={t("这段会话还没有生成文件")} description={t("agent 新建的文件会实时出现在这里。")} /></div>
  }

  const thumbnails = (files: DisplayedArtifact[]) => files.length ? (
    <ul className="artifact-thumb-grid">
      {files.map(a => <ArtifactThumb key={a.path} a={a} menuProps={figureProps(a)} more={more(a)}
        dir={a.path.slice(0,a.path.lastIndexOf("/")+1)} onOpen={openFile} loadThumb={loadThumb} refreshToken={refreshVersion} />)}
    </ul>
  ) : null
  const rows = (files: DisplayedArtifact[], dir?: string) => files.length ? (
    <ul className="artifacts-list">
      {files.map(a => (
        <li key={a.path} className={`artifact-row${a.exists === false ? " gone" : ""}`}>
          <Button variant="ghost" size="inline" className="artifact-open" {...figureProps(a)}
            aria-label={a.path} disabled={a.exists === false} onClick={() => openFile(a.path)}>
            <span className="result-file-icon"><类型图标 类={文件类按名字(a.path,"file")} /></span>
            <span className="name" title={a.path}>
              {dir ? a.path.slice(dir.length) : a.path.split("/").pop()}
              {dir==="" && a.path.includes("/") &&
                <span className="result-folder">{a.path.slice(0,a.path.lastIndexOf("/")+1)}</span>}
            </span>
            <span className="kind-tag">{(a.path.match(/\.([a-z0-9]{1,10})$/i)?.[1] ?? a.kind).toUpperCase()}</span>
            {"routeId" in a && <span className="artifact-source">{t("路线登记")}</span>}
            {("target" in a || catalog.taskArtifacts?.some(file=>file.path===a.path)) && <span className="artifact-source">{t("任务验收")}</span>}
            {a.exists===false && <span className="caveat">{t("已不存在")}</span>}
          </Button>
          <span className="artifact-actions">
            {more(a)}
            {onDownload && <Button variant="ghost" size="inline" aria-label={tf("下载 {0}",a.path)}
              disabled={a.exists===false} onClick={()=>onDownload(a.path)}>⤓</Button>}
            <Button variant="ghost" size="inline" aria-label={tf("在文件里定位 {0}",a.path)}
              onClick={()=>onOpenInFiles(a.path)}>⌖</Button>
          </span>
        </li>
      ))}
    </ul>
  ) : null
  if (turn) return (
    <div className="artifacts-pane result-catalog turn-artifacts" ref={listRoot}>
      {refreshAction}{refreshStatus}{offline}
      <ButtonHintLayer root={listRoot} className="result-catalog" />
      {rows(entries, "")}
      {unknownCount > 0 && <p className="caveat">{tf("另有 {0} 次运行产出未知", unknownCount)}</p>}
    </div>
  )
  const shared = {sections,galleryFor,kernelPlotCount,thumbnails,rows,onRevealRun}
  const header = <>
    {refreshAction}{refreshStatus}{offline}
    <ButtonHintLayer root={listRoot} className="result-catalog" />
    <ResultViewButtons view={view} change={mode=>{
      setResultView(mode)
      onViewChange?.(mode)
      showListTop()
    }}/>
    {progressStrip}
    {unknownCount>0 && <p className="caveat">{tf("另有 {0} 次运行产出未知",unknownCount)}</p>}
  </>
  if (view==="icons" || view==="details") return (
    <div className="artifacts-pane result-catalog" ref={listRoot}>
      {header}
      <ResultFiles files={entries} root={fileActions?.root} view={view} layout={layout} change={setLayout}
        metadata={metadata}
        loadThumb={disconnected ? undefined : loadThumb} refresh={refreshVersion}
        open={openFile} menuProps={figureProps} more={more} />
    </div>
  )
  if (view!=="types") return (
    <div className="artifacts-pane result-catalog" ref={listRoot}>
      {header}
      {view==="steps" ? <ResultSteps {...shared} expanded={expanded}
        toggle={(id,open)=>setExpanded(prev=>({...prev,[id]:open}))}/>
        : <ResultReport {...shared} sections={sections.filter(s=>s.files.length || s.cells.length || s.step ||
            (s.progress?.state==="done" && s.progress.itemId))} title={reportTitle} links={resultLinks} chapter={chapter}
          select={id=>{setChapter(id);showListTop()}}/>}
    </div>
  )

  const gallery = selected==="figures"
  const directories = new Map<string, DisplayedArtifact[]>()
  if (!gallery) for (const file of entries) {
    if (selected!=="all" && resultCategory(file)!==selected) continue
    const dir = file.path.slice(0,file.path.lastIndexOf("/")+1)
    if (!directories.has(dir)) directories.set(dir,[])
    directories.get(dir)!.push(file)
  }
  const compactGallery = gallery && grid && !selectedStage && images.length<=8
  const lists = gallery
    ? groups.filter(section=>!selectedStage || section.id===selectedStage)
        .map(section=>({key:section.id,title:section.title,list:section.images}))
    : [...directories].sort(([a],[b])=>a.localeCompare(b)).map(([dir,list])=>({key:dir,title:dir,list}))

  return (
    <div className="artifacts-pane result-catalog" ref={listRoot}>
      {header}{tabs}
      {selected==="figures" && images.length>0 && <div className="result-nav">
        <select className="control" aria-label={t("分析阶段")} value={selectedStage} onChange={e=>setStage(e.target.value)}>
          <option value="">{t("全部阶段")}</option>
          {groups.map(s=><option key={s.id} value={s.id}>{s.title} ({s.images.length})</option>)}
        </select>
        <Button size="sm" variant="ghost" aria-pressed={grid} onClick={()=>setGrid(true)}>{t("网格")}</Button>
        <Button size="sm" variant="ghost" aria-pressed={!grid} onClick={()=>setGrid(false)}>{t("列表视图")}</Button>
      </div>}
      {selected==="figures" && !selectedStage && kernelGallery}
      {!entries.length && !kernelGallery && <p className="hint">{progress.partial?t("文件生成后会显示在这里。"):t("这段会话还没有生成文件")}</p>}
      {compactGallery ? thumbnails(groups.flatMap(s=>s.images)) : lists.map(({key,title,list}) => {
          const collapsed = gallery && grid && !selectedStage && list.length>8
          const 图片 = gallery && !grid ? [] : list.filter(a=>a.kind==="image")
          const 其它 = gallery && !grid ? list : list.filter(a=>a.kind!=="image")
          return (
          <section key={key} className="artifacts-group">
            <h4 className="artifacts-group-title">
              <span>{title || t("（工作区根）")}</span>
              <span className="count">{list.length}</span>
              {collapsed && <Button variant="text" size="xs" onClick={()=>setStage(key)}>{t("查看全部")}</Button>}
            </h4>
            {thumbnails(collapsed ? 图片.slice(0,2) : 图片)}
            {rows(其它, gallery ? "" : key)}
          </section>
          )
        })}
    </div>
  )
}
