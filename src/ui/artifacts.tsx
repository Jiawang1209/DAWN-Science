import {TaskArtifactVersions,type CheckTaskArtifact} from './task-artifacts.js'
/**
 * 坞的「产物」格（spec 2026-08-26-产物 §5）：本会话生成了什么，实时列出来，点一个能看。
 * 保留清单和预览；保留/来源控件由父级注入，不替换结果预览。
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { artifactEntries, type DisplayedArtifact } from "./artifact-list.js"
import type { ArtifactList } from "./state/catalog.js"
import { Button, EmptyState, Loader } from "./primitives.js"
import { canExpandFilePreview, FilePreview, 类型图标, type FileContent } from "./files.js"
import { 文件类按名字 } from "./file-kind.js"
import { t, tf } from "./i18n/index.js"
import { PreviewCloseButton } from "./preview-close-button.js"
import { 刷新图标 } from "./icons.js"

/**
 * 坞清单里的一个图片格子（2026-08-27）：缩略图 + 文件名，点开走与文本行同一条预览。
 * `loadThumb` 缺省 / 返回 undefined / 图片已不在时，格子里是一个占位方块（**不画断图**），
 * 已不存在的还要划掉文件名。缩略图按 path 缓在本组件 state，卸载时用 `活` 挡迟到的 setState。
 */
function ArtifactThumb({ a, dir, onOpen, loadThumb, refreshToken }: { a: DisplayedArtifact; dir: string; onOpen: (path: string) => void; loadThumb?: ((path: string) => Promise<string | undefined>) | undefined; refreshToken: number }) {
  const 可缩略 = a.exists !== false && !!loadThumb
  const [缩略, 设缩略] = useState<string | undefined>(undefined)
  /** 解码失败（读得到但不是一张能画的图，比如生成到一半的文件）→ 留占位方块，绝不画断图 */
  const [失败, 设失败] = useState(false)
  const [进视野, 设进视野] = useState(false)
  const 格子 = useRef<HTMLLIElement | null>(null)
  /**
   * **大图不预读——只有滚进视野的格子才去读，别让一坞图把内存吃穿。**
   * 一坞 50 张大 PNG 若全预读，就是 50 份满分辨率 data URL + 50 张解码位图同时压在内存里，
   * 外加打开面板那一刻 50 个并发 `readFile`。用 IntersectionObserver 只在格子滚进视野时才读，读到就断开。
   * 环境没有 IO（jsdom / 老壳）时不吞功能：直接当作已在视野。
   */
  useEffect(() => {
    if (!可缩略 || 进视野) return
    const el = 格子.current
    if (!el) return
    if (typeof IntersectionObserver === "undefined") {
      设进视野(true)
      return
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        设进视野(true)
        io.disconnect()
      }
    })
    io.observe(el)
    return () => io.disconnect()
  }, [可缩略, 进视野])
  useEffect(() => {
    if (!可缩略 || !进视野 || !loadThumb) return
    let 活 = true
    设缩略(undefined)
    设失败(false)
    loadThumb(a.path)
      .then((u) => {
        if (活 && u) 设缩略(u)
      })
      .catch(() => {
        // 失败就留占位——不画断图
      })
    return () => {
      活 = false
    }
  }, [可缩略, 进视野, a.path, loadThumb, refreshToken])
  // **在渲染这一刻再判 exists**：读完之后又被删的图要立刻退回占位方块，不留一张划掉名字的旧图
  const 显缩略 = 缩略 && !失败 && a.exists !== false
  return (
    <li ref={格子} className={`artifact-thumb${a.exists === false ? " gone" : ""}`}>
      <Button variant="ghost" size="inline" className="artifact-thumb-open" aria-label={a.path} disabled={a.exists === false} onClick={() => onOpen(a.path)}>
        <span className="artifact-thumb-img">{显缩略 ? <img src={缩略} alt="" onError={() => 设失败(true)} /> : null}</span>
        <span className="name">{a.path.slice(dir.length)}</span>
        {'routeId' in a ? <span className="artifact-source">{t("路线登记")}</span> : null}
                    {('target' in a)?<span className="artifact-source">{t("任务验收")}</span>:null}
        {a.exists === false ? <span className="caveat">{t("已不存在")}</span> : null}
      </Button>
    </li>
  )
}

export function ArtifactsPanel({
  data,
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
}: {
  checkTaskArtifact?:CheckTaskArtifact|undefined
  data: ArtifactList | undefined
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
  focus?: { path: string; nonce: number } | undefined
  /** 重读已登记的产物清单，不扫描工作区中未登记的文件。 */
  onReload?: (() => void | Promise<void>) | undefined
  refreshToken?: number | undefined
  /** 父面板已有常驻刷新入口时，复用父级的刷新令牌。 */
  hideRefreshAction?: boolean | undefined
}) {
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
  const refreshStatus = <>{refreshNotice ? <p className="caveat" role="alert">{refreshNotice}</p> : null}{catalog?.taskArtifactsIssue?<p className="hint" role="status" data-authored="1">{catalog.taskArtifactsIssue}</p>:null}</>
  const listRoot = useRef<HTMLDivElement>(null)
  const previewRoot = useRef<HTMLDivElement>(null)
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

  useEffect(() => {
    if (focus) {
      setFromChat(true)
      设看的(focus.path)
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
  }, [看的, 重试次数, refreshVersion])

  if (!catalog) return <div className="artifacts-pane">{refreshAction}{refreshStatus}<Loader label={t("正在取产物清单")} /></div>
  const entries = artifactEntries(catalog)
  // **取失败要出声**（规格 7.5）：与「还在取」分开，否则转圈转到天荒地老
  if (catalog.error) {
    return (
      <div className="artifacts-pane">{refreshAction}{refreshStatus}
      <EmptyState
        title={t("取不到产物清单")}
        description={catalog.error}
        {...(onReload ? { action: <Button size="sm" disabled={refreshing} onClick={() => void refresh()}>{t("重试")}</Button> } : {})}
      />
      </div>
    )
  }

  if (看的) {
    const visual = 内容?.kind === "pdf" || 内容?.kind === "image"
    const pending = !内容
    const navigation = !visual ? <header className="artifacts-head" hidden={readingExpanded}>
      <Button variant="ghost" size="sm" onClick={closePreview}>
        {t("回到清单")}
      </Button>
      {pending ? <span className="name">{看的.split("/").pop()}</span> : null}
      <Button variant="ghost" size="sm" onClick={() => onOpenInFiles(看的)}>
        {t("在文件里定位")}
      </Button>
      {pending ? <PreviewCloseButton onClose={closePreview} /> : null}
    </header> : null
    return (
      <div ref={previewRoot} className="artifacts-pane artifacts-preview" data-from-chat={fromChat || undefined}
        onFocusCapture={e => { focusedClose.current = e.target.closest<HTMLElement>('.preview-close-button') }}
        onBlurCapture={e => { if (e.target.isConnected) focusedClose.current = null }}>
        {refreshAction}{refreshStatus}
        <TaskArtifactVersions artifacts={catalog.taskArtifacts?.filter(a=>a.path===看的)??[]} check={checkTaskArtifact}/>
        {renderPreviewActions?.(看的)}
        {fromChat ? null : <ul className="artifacts-compact" aria-label={t("产物")} hidden={readingExpanded}>
          {entries.map(a => <li key={a.path} className={a.path === 看的 ? "current" : undefined}>
            <Button variant="ghost" size="sm" aria-label={a.path} aria-pressed={a.path === 看的} disabled={a.exists === false} onClick={() => 设看的(a.path)}>
              <span className="artifact-row-icon"><类型图标 类={文件类按名字(a.path, "file")} /></span>
              <span className="name">{a.path.split("/").pop()}</span>
              <span className="kind-tag">{a.kind.toUpperCase()}</span>
              {'routeId' in a ? <span className="artifact-source">{t("路线登记")}</span> : null}
                    {('target' in a||catalog.taskArtifacts?.some(file=>file.path===a.path))?<span className="artifact-source">{t("任务验收")}</span>:null}
              {a.exists === false ? <span className="caveat">{t("已不存在")}</span> : null}
            </Button>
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
            onOpenExternally={onOpenExternally}
            onClosePreview={closePreview}
            readingExpanded={readingExpanded}
            onToggleReading={() => setReadingPath(readingExpanded ? undefined : 看的)}
            {...(visual ? { navigation: { onBack: closePreview, onLocate: () => onOpenInFiles(看的) } } : {})}
            {...(onDownload ? { onDownload } : {})}
          />
        )}
        {catalog.unknown.length > 0 ? <p className="caveat">{tf("另有 {0} 次运行产出未知", catalog.unknown.length)}</p> : null}
      </div>
    )
  }

  if (entries.length === 0 && catalog.unknown.length === 0) {
    return <div className="artifacts-pane">{refreshAction}{refreshStatus}<EmptyState title={t("这段会话还没有生成文件")} description={t("agent 新建的文件会实时出现在这里。")} /></div>
  }

  const 组 = new Map<string, DisplayedArtifact[]>()
  for (const a of entries) {
    const i = a.path.lastIndexOf("/")
    const dir = i < 0 ? "" : a.path.slice(0, i + 1)
    组.set(dir, [...(组.get(dir) ?? []), a])
  }

  return (
    <div className="artifacts-pane" ref={listRoot}>
      {refreshAction}{refreshStatus}
      {catalog.unknown.length > 0 ? <p className="caveat">{tf("另有 {0} 次运行产出未知", catalog.unknown.length)}</p> : null}
      {[...组.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dir, list]) => {
          /**
           * 图片格子化、其余留文本行（2026-08-27）。两支各自**保留生成先后**（`list` 已是 bornAt 序），
           * 不重排。格子在上、文本行在下。
           */
          const 图片 = list.filter((a) => a.kind === "image")
          const 其它 = list.filter((a) => a.kind !== "image")
          return (
          <section key={dir || "."} className="artifacts-group">
            <h4 className="artifacts-group-title">
              <span>{dir || t("（工作区根）")}</span>
              <span className="count">{list.length}</span>
            </h4>
            {图片.length > 0 ? (
              <ul className="artifact-thumb-grid">
                {图片.map((a) => (
                  <ArtifactThumb key={a.path} a={a} dir={dir} onOpen={设看的} loadThumb={loadThumb} refreshToken={refreshVersion} />
                ))}
              </ul>
            ) : null}
            {其它.length > 0 ? (
            <ul className="artifacts-list">
              {其它.map((a) => (
                <li key={a.path} className={`artifact-row${a.exists === false ? " gone" : ""}`}>
                  <Button
                    variant="ghost"
                    size="inline"
                    className="artifact-open"
                    aria-label={a.path}
                    disabled={a.exists === false}
                    onClick={() => 设看的(a.path)}
                  >
                    <span className="name">{a.path.slice(dir.length)}</span>
                    <span className="kind-tag">{a.kind.toUpperCase()}</span>
                    {'routeId' in a ? <span className="artifact-source">{t("路线登记")}</span> : null}
                    {('target' in a||catalog.taskArtifacts?.some(file=>file.path===a.path))?<span className="artifact-source">{t("任务验收")}</span>:null}
                    {a.exists === false ? <span className="caveat">{t("已不存在")}</span> : null}
                  </Button>
                  <span className="artifact-actions">
                    {onDownload ? (
                      <Button
                        variant="ghost"
                        size="inline"
                        aria-label={tf("下载 {0}", a.path)}
                        disabled={a.exists === false}
                        onClick={() => onDownload(a.path)}
                      >
                        ⤓
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="inline" aria-label={tf("在文件里定位 {0}", a.path)} onClick={() => onOpenInFiles(a.path)}>
                      ⌖
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
            ) : null}
          </section>
          )
        })}
    </div>
  )
}
