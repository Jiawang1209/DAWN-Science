import { mathDelimiters } from './math-delimiters.js'
import { BlockRun } from './chat-block.js'
import { CodeLines, useScriptHighlight } from "./code-lines.js"
import {parsePdfReference} from './pdf-reading-model.js'
import {fail as reportStudyError} from './state/sync.js'
import {requestPdfJump,useJumpDockSource} from './pdf-reading-context.js'
/**
 * agent 发言的 markdown 渲染。
 *
 * 此前是 `<pre>` 纯文本：**列表是星号、标题是井号、代码块是三个反引号**。
 * 对一个以「读代码、给方案」为主要输出的工具来说，等于把它最主要的形态废掉了。
 *
 * ## 为什么是 `streamdown` 而不是普通 markdown 渲染器
 *
 * 流式的难点不在渲染，在**中间态**。模型一个 token 一个 token 地吐，
 * 任意时刻都可能停在一个**未闭合的代码围栏**上。天真的实现会在那一帧把后面
 * 所有内容都吞进代码块，下一帧又吐出来——界面一跳一跳地闪。
 * `parseIncompleteMarkdown` 就是为这件事存在的。
 *
 * ## 实测发现：streamdown 是 Tailwind 优先的（按此修正了接法）
 *
 * 它默认把 `**粗体**` 渲染成 `<span class="font-semibold" data-streamdown="strong">`，
 * 而不是 `<strong>`。两个后果：
 *
 *   1. **可访问性退化** —— 读屏软件把 `<strong>` 念成强调，
 *      一个带 class 的 `span` 只是普通文本。语义标签不是装饰。
 *   2. 它发的是 **Tailwind 类名**（`space-y-4` / `font-semibold`），
 *      而本项目**没有 Tailwind**（那是个「坐在哪一层」的决策，不在计划里）。
 *      那些类名在我们这儿什么都不做。
 *
 * 所以这里用 `components` 把行内语义标签换回真的 HTML 标签，
 * 样式由 `styles.css` 里的 `.md` 一段用我们自己的令牌给。
 * 代码块沿用 Streamdown 的工具栏，正文与脚本预览共用 Shiki 高亮和行号。
 *
 * ## 为什么不引入 `@assistant-ui/react`
 *
 * Hermes 的 transcript 建在它上面，但那是一个**「坐在哪一层」的决策**：
 * 它会决定整个对话区的形态，而 DAWN 的 transcript 要显示 Run 与来源，
 * 与通用聊天不同。我们只取下层三件可替换的叶子依赖
 * （`streamdown` / `shiki` / `use-stick-to-bottom`），
 * 放弃项是自己维护消息、工具调用、审批三类渲染器——**那正是我们本来就要自己定的东西**。
 */
import { Component, createContext, useContext, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react"
import {
  CodeBlockContainer,
  CodeBlockCopyButton,
  CodeBlockDownloadButton,
  CodeBlockHeader,
  Streamdown,
  defaultRemarkPlugins,
  useIsCodeFenceIncomplete,
  type Components,
  type CustomRendererProps,
} from "streamdown"
import { t } from "./i18n/index.js"
import { createMathPlugin } from "@streamdown/math"
import "katex/dist/katex.min.css"
import { 像本机地址吗 } from "../policy/local-url.js"
import { observeCodeBlockVisibility } from "./code-block-visibility.js"
import { CODE_LANGUAGES } from "./code-languages.js"
import { CodeEditingContext } from './code-editing-context.js'
import { MarkdownTable } from "./markdown-table.js"
import { Button } from './primitives.js'
import { 差异图标 } from './icons.js'
import { fileReferencePlugin, markdownFilePath, MarkdownFileImage, type MarkdownFileContext } from './markdown-files.js'

const ExecutableReply = createContext(false)
const MarkdownStreamingContext = createContext(false)
const MarkdownCodeSourceContext = createContext('')

function LazyCodeRenderer({ code, language: rawLanguage, isIncomplete }: CustomRendererProps) {
  const language = rawLanguage.toLowerCase()
  const waitForTurn = useContext(MarkdownStreamingContext)
  const editing = useContext(CodeEditingContext)
  const prefix = useContext(MarkdownCodeSourceContext)
  // Stable across transcript remounts/session switches; identical blocks in one message share a draft.
  const source = JSON.stringify([prefix, language, code])
  const element = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (visible || !element.current) return
    return observeCodeBlockVisibility(element.current, () => setVisible(true))
  }, [visible])

  const deferHighlight = waitForTurn || isIncomplete || !visible
  // Markdown 解析器为代码围栏补的最后一个换行不占展示行。保留其余空行和操作使用的原始 code。
  const display = code.endsWith("\n") ? code.slice(0, -1) : code
  const syntax = language === "python3" ? "python" : language
  const highlight = useScriptHighlight(display, deferHighlight ? undefined : CODE_LANGUAGES.find(id => id === syntax))
  const reply = editing?.editReply?.(prefix)
  const reviewable = reply?.status === 'pending'
  const executable = useContext(ExecutableReply)
  // 待审阅的建议沿用聊天代码块的独立副本，只有显式应用差异才改动原稿。
  const run = executable && (!reply || reviewable) && !deferHighlight && editing?.results?.runBlock &&
    /^(python3?|py|r)$/.test(language) && code.trim() && code.length<=128000 ?
    <BlockRun links={editing.results} replyId={prefix} source={source} language={language} code={code}/> : null
  const matched = run && !reply ? editing?.results?.executed?.(prefix,language,code) : undefined
  const script = matched && editing?.results?.conversation?.steps.find(s=>s.tool===matched.id)?.script
  const editLabel = reply?.status === 'expired' ? t("修改请求已失效") : reply?.status === 'applied' ? t("回到原脚本") : t("查看差异")
  const edit = !editing ? null : reply ? (
    <Button
      className={reviewable ? "code-edit-action" : "code-edit-action code-block-label"}
      variant="ghost"
      size={reviewable ? "inline" : "sm"}
      aria-label={editLabel}
      data-tooltip={reviewable ? editLabel : undefined}
      disabled={waitForTurn || isIncomplete || reply.status === 'expired'}
      onClick={event => {
        if (!reply.requestId) return
        if (reply.status === 'applied') editing.returnToScript?.(reply.requestId)
        else {
          // macOS pointer clicks may leave the composer focused. Give the dialog its actual return target.
          event.currentTarget.focus({ preventScroll: true })
          editing.reviewCode?.({ requestId: reply.requestId, code, language })
        }
      }}
    >
      {reviewable ? <差异图标 /> : editLabel}
    </Button>
  ) : (
    <Button className="code-block-label" variant="ghost" size="sm" disabled={waitForTurn || isIncomplete}
      onClick={() => script ? editing.openFile(script) : editing.openCode({ code, language, source })}>
      {t("在旁边编辑")}
    </Button>
  )
  return (
    <div data-code-highlighted={String(!deferHighlight)} ref={element}>
      <CodeBlockContainer language={language} dir="ltr" isIncomplete={waitForTurn || isIncomplete}>
        <CodeBlockHeader language={language} />
        <div>
          <div data-streamdown="code-block-actions">
            {!script && run}{edit}
            <CodeBlockDownloadButton code={code} language={language} />
            <CodeBlockCopyButton code={code} />
          </div>
        </div>
        <div data-streamdown="code-block-body" data-language={language}>
          <pre><code><CodeLines text={display} tokens={highlight?.tokens} /></code></pre>
        </div>
      </CodeBlockContainer>
    </div>
  )
}

const MARKDOWN_PLUGINS = {
  // Keep math in Streamdown's parser so inline/fenced code stays literal.
  // KaTeX's default trust=false also applies to model-provided formulas.
  math: createMathPlugin({ singleDollarTextMath: true, errorColor: "var(--dawn-danger)" }),
}

function ReportScript({path, open, children}: {path: string; open: (path: string) => void; children: React.ReactNode}) {
  const editing = useContext(CodeEditingContext)
  return <a href="#" title={path} onClick={event => {
    event.preventDefault()
    if (editing) editing.openFile(path)
    else open(path)
  }}>{children}</a>
}

/**
 * 把语义标签换回真的 HTML 标签。
 *
 * 表格沿用 Streamdown 解析的行和单元格，工具栏提供直接复制、下载和全屏。
 */
/**
 * 组件表是**按调用点造的**（批 2，2026-08-18）。
 *
 * 以前它是模块级常量。现在链接要认得「本机地址点了进坞」，
 * 而那个动作是调用点给的回调——闭包得进得来。
 */
// Do not resolve model-authored paths against the Electron document. Only
// registered outputs get a reader (in GeneratedStrip). Keep code spans literal.
const localImageMarker = "https://dawn-result.invalid/"
type ImageNode = {type:string;url?:string;identifier?:string;alt?:string;children?:ImageNode[]}
function chatImages() {
  return (tree:ImageNode) => {
    const definitions = new Map<string,string>()
    function visit(node:ImageNode, apply:(n:ImageNode)=>void) {
      apply(node)
      node.children?.forEach(child=>visit(child,apply))
    }
    visit(tree,n=>{if(n.type==="definition" && n.identifier && n.url)definitions.set(n.identifier,n.url)})
    visit(tree,n=>{
      const url=n.type==="imageReference" ? definitions.get(n.identifier ?? "") : n.type==="image" ? n.url : undefined
      if(url && !/^(https?:|data:)/i.test(url)) {
        n.type="image"
        n.url=localImageMarker+encodeURIComponent(url)
      }
    })
  }
}

export const ChatResultImages = createContext<readonly string[]>([])
function ChatImage({src,alt}:{src:string;alt:string}) {
  const paths=useContext(ChatResultImages)
  const [failed,setFailed]=useState<string>()
  if(src.startsWith(localImageMarker)){
    let path=src.slice(localImageMarker.length)
    try { path=decodeURIComponent(path) } catch { /* display as text */ }
    path=path.replace(/^(?:sandbox:|file:\/\/)/i,"").replace(/^(?:\.\/)+/,"")
    if(paths.some(p=>path===p || path.endsWith("/"+p)))return null
    return <span className="hint">{path.split("/").pop() || alt} · {t("未关联到本轮文件")}</span>
  }
  return src && failed!==src ? <img src={src} alt={alt} onError={()=>setFailed(src)}/> :
    <span className="hint">{alt} · {t("预览不可用")}</span>
}

function StudyLink({link,children}:{link:string;children:import('react').ReactNode}){
  const jump=useJumpDockSource()
  return <a href={'#dawn-ref-'+link} className="study-source-link" onClick={e=>{e.preventDefault();void jump(link).catch(reportStudyError)}}>{children}</a>
}

function 造组件(onOpenLocal?: (url: string) => void, file?: MarkdownFileContext): Components {
  const components: Components = {
    // Streamdown 的自定义语言映射跳过无语言的围栏。按块和行内语义区分，未知语言也能逐行复制。
    code: function MarkdownCode({ node, className, children, ...props }) {
      const isIncomplete = useIsCodeFenceIncomplete()
      if (!("data-block" in props)) {
        return <code {...props} className={className} data-streamdown="inline-code">{children}</code>
      }
      const language = className?.match(/language-([^\s]+)/)?.[1] ?? ""
      const code = typeof children === "string" ? children
        : node?.children.map(child => child.type === "text" ? child.value : "").join("") ?? ""
      return <LazyCodeRenderer code={code} language={language} isIncomplete={isIncomplete} />
    },
    table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
    strong: ({ children }) => <strong>{children}</strong>,
    em: ({ children }) => <em>{children}</em>,
    /**
     * **本机地址点了进坞，其余去系统浏览器。**
     *
     * 外链那一半：`target="_blank"` + 主进程的 `setWindowOpenHandler`
     * （批 0 补的）把它交给系统浏览器。`rel` 是必须的——
     * `noopener` 防止被打开的页面拿到 `window.opener`。
     *
     * 本机那一半是这一批新加的：**当场拦下**，交给坞里那一格。
     * 判据用的是 `policy/local-url.ts`，与主进程那道门**同一份规则**——
     * 各写一份的话，一条链接会在「界面说能开」与「主进程说不能」之间打架。
     */
    a: ({ href, children }) => {
      if (!file && href?.startsWith('#dawn-ref-')) {
        return /^#dawn-ref-[a-f0-9]{12}$/.test(href) ? <StudyLink link={href.slice(10)}>{children}</StudyLink> : <span>{children}</span>
      }
      const pdf = parsePdfReference(href)
      if (pdf) return <a href={href} onClick={event => { event.preventDefault(); requestPdfJump(pdf) }}>{children}</a>
      const path = file ? markdownFilePath(href) : undefined
      if (path && file && /(?:^|\/)results\/reports\/[^/]+\.md$/i.test(file.path) && /\.(?:py|r)$/i.test(path))
        return <ReportScript path={path} open={file.onOpenFile}>{children}</ReportScript>
      if (path && file) return <a href="#" onClick={e => { e.preventDefault(); file.onOpenFile(path) }}>{children}</a>
      return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        onClick={(e) => {
          if (!href || !onOpenLocal || !像本机地址吗(href)) return
          e.preventDefault()
          onOpenLocal(href)
        }}
      >
        {children}
      </a>
    )},
  }
  if (file) components.img = ({ src, alt }) => {
    const path = markdownFilePath(src)
    return path ? <MarkdownFileImage key={file.path + ':' + path} path={path} alt={alt ?? ''} context={file} /> : <img src={src} alt={alt ?? ''} />
  }
  else components.img = ({src,alt}) => <ChatImage src={src ?? ""} alt={alt ?? ""}/>
  return components
}

/**
 * 渲染塌了就退回纯文本（2026-08-13，作者撞到的）。
 *
 * ## 它塌的是什么
 *
 * 作者的窗口整屏变成「界面崩溃了」，报错是
 * `Failed to fetch dynamically imported module: …/highlighted-body-…js`。
 *
 * `streamdown` 把**代码块的语法高亮做成懒加载分片**。那次的直接原因是
 * 开发时反复重建：每次 `npm run build` 都把 `dist/ui/assets/` 换成新哈希，
 * 而**开着的那个窗口引的还是旧文件名**——取不到，`lazy()` 抛，
 * 一路冒到顶层 `ErrorBoundary`，整屏没了。
 *
 * ## 但根子不是「开发时重建」
 *
 * **应用更新之后窗口没关，在真实世界里一样会撞上。** 而那时的代价是：
 * 一个代码块高亮不了 → **整个界面塌掉**。
 * 这两件事的严重程度差着好几个量级，不该被同一个边界接住。
 *
 * 所以这里放一道**局部**的边界：塌了就把原文照直印出来。
 * **内容一个字都不会少**——丢的只是配色。
 *
 * `getDerivedStateFromError` 之外还留 `componentDidCatch`：
 * **失败必须出声**（规格 7.5），控制台要留得下那条真正的报错。
 */
class 渲染兜底 extends Component<
  { text: string; children: ReactNode },
  { 塌了: boolean }
> {
  override state = { 塌了: false }

  static getDerivedStateFromError(): { 塌了: boolean } {
    return { 塌了: true }
  }

  override componentDidCatch(err: Error, info: ErrorInfo): void {
    console.error("[markdown] 渲染失败，已退回纯文本：", err, info.componentStack)
  }

  override render(): ReactNode {
    if (!this.state.塌了) return this.props.children
    return (
      <>
        <p className="caveat">{t("这段内容没能排版，下面是原文")}</p>
        <pre className="md-raw">{this.props.text}</pre>
      </>
    )
  }
}

export function AgentMarkdown({
  text,
  streaming,
  className,
  onOpenLocal,
  file,
  sourceId,
  executable=false,
}: {
  executable?: boolean
  text: string
  streaming: boolean
  /**
   * 点到**本机地址**时交给它（批 2）。不给就退回老样子：
   * 所有链接一律去系统浏览器。
   */
  onOpenLocal?: (url: string) => void
  file?: MarkdownFileContext | undefined
  sourceId?: string | undefined
  /**
   * 额外的类名，落在**同一个元素**上（2026-08-14）。
   *
   * 用户那条气泡要带 `.text`——包一层 `<div class="text">` 的话，
   * 量 `scrollHeight` 时会把里面段落的外边距算进去，
   * 而 `composer-history-copy` 那条判据正是按「占几行」量的。
   */
  className?: string
}) {
  const components = useMemo(() => 造组件(onOpenLocal, file), [onOpenLocal, file])
  // Streamdown's top-level memo ignores component/callback changes. Remount on reader identity changes.
  const fileIdentity = useRef({ path: file?.path, readFile: file?.readFile, onOpenFile: file?.onOpenFile, revision: 0 })
  if (fileIdentity.current.path !== file?.path || fileIdentity.current.readFile !== file?.readFile || fileIdentity.current.onOpenFile !== file?.onOpenFile) {
    fileIdentity.current = { path: file?.path, readFile: file?.readFile, onOpenFile: file?.onOpenFile, revision: fileIdentity.current.revision + 1 }
  }
  // Streamdown caches processors by plugin name + serialized options, not closure identity.
  const remarkPlugins = useMemo(() => file ? [...Object.values(defaultRemarkPlugins), [fileReferencePlugin, { document: file.path }] as [typeof fileReferencePlugin, { document: string }]] : [...Object.values(defaultRemarkPlugins),chatImages], [file?.path])
  return (
    <div className={className ? `md ${className}` : "md"}>
      <渲染兜底 text={text}>
        <ExecutableReply.Provider value={executable}>
        <MarkdownStreamingContext.Provider value={streaming}>
        <MarkdownCodeSourceContext.Provider value={sourceId ?? text}>
          <Streamdown
            key={fileIdentity.current.revision}
            // File documents parse as a whole so reference-style links can use definitions below.
            // Chat keeps the same parser through streaming → completed transitions.
            mode={file ? 'static' : 'streaming'}
            // **半截围栏不吞掉后文。** 没有它，流式过程中界面会一跳一跳
            parseIncompleteMarkdown
            // 动效会跟流式更新抢帧；DESIGN.md：动效跟随状态，永不延迟状态
            animated={false}
            // Preserve transcript scrolling and sticky headers across Streamdown upgrades.
            codeBlockMaxHeight={0}
            tableMaxHeight={0}
            components={components}
            {...(remarkPlugins ? { remarkPlugins } : {})}
            plugins={MARKDOWN_PLUGINS}
          >
            {!file && text.includes('#dawn-ref-') ? mathDelimiters(text) : text}
          </Streamdown>
        </MarkdownCodeSourceContext.Provider>
        </MarkdownStreamingContext.Provider>
        </ExecutableReply.Provider>
      </渲染兜底>
    </div>
  )
}
