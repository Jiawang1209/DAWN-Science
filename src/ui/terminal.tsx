import { locateTerminalQuote } from './terminal-quote-source.js'
import { installTerminalTextSelection } from './terminal-text-selection.js'
import type { TextSelection } from './selection-actions.js'
import { $selectionQuoteJump, selectionQuoteSourceHandled, acknowledgeSelectionQuoteSource } from './state/selection-quotes.js'
import { TerminalFindBar } from './terminal-find.js'
/**
 * 终端窗格（Task 2.20）。
 *
 * **用 xterm.js，不用 `<pre>`。** 裸 `pre` 渲染 claude / codex 的 TUI
 * 就是一团 ANSI 乱码——光标移动、清屏、颜色全变成可见的转义字符，
 * 等于没做。终端的价值恰恰在于它能正确解释这些控制序列。
 *
 * 组件只做三件事：建实例、把字节写进去、把键盘敲的送出来。
 * **不解析、不过滤字节**——那是 xterm 的职责，中间再加一层只会引入第二套解释。
 */
import { terminalSearchKey, type TerminalSearchRequest, dawnEditorKey } from './terminal-keys.js'
import { terminalImageDecorations, type TerminalPicture } from './terminal-image-decorations.js'
import { terminalContextDecoration, type ContextAnchor } from './terminal-context-decoration.js'
import { terminalThinkingDecorations, type ThinkingAnchor } from './terminal-thinking-decoration.js'
import { terminalModelDecorations, type ModelAnchor } from './terminal-model-decoration.js'
import { ServiceMark } from './service-mark.js'
import { BrainCircuitIcon } from './brain-circuit.js'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from "react"
import { useStore } from "@nanostores/react"
import { $theme, resolveTheme } from "./state/theme.js"
import { t } from "./i18n/index.js"
// xterm 的样式必须随组件一起进包。**静态 import 而非动态**——
// 样式晚于实例到达会让首帧的行高算错，进而 fit() 出错误的列数
import "@xterm/xterm/css/xterm.css"

/**
 * 从 CSS 令牌里读出终端要用的几个颜色。
 *
 * **`getComputedStyle` 读的是当前生效的那一份**——明暗主题、以后换配色，
 * 都自动跟上，因为它们改的就是这些令牌。
 *
 * 读不到时不编一个：xterm 会用它自己的默认，那至少不会假装是我们的配色。
 */
function 读主题配色(el: HTMLElement): Record<string, string> {
  const cs = getComputedStyle(el)
  const 取 = (name: string) => cs.getPropertyValue(name).trim()
  const bg = 取("--dawn-surface-sidebar")
  const fg = 取("--dawn-text-1")
  const 选中 = 取("--dawn-accent")
  return {
    ...(bg ? { background: bg } : {}),
    ...(fg ? { foreground: fg, cursor: fg } : {}),
    ...(选中 ? { selectionBackground: 选中 + "40" } : {}),
  }
}

export function TerminalPane({
  chunks,
  onInput,
  onResize,
  readImage,
  onOpenImage,
  agentEditing = false,
  onContextAnchor,
  searchRequest,
  selectionSource,
  onSelection,
}: {
  selectionSource?: TextSelection["source"] | undefined
  onSelection?: ((value: TextSelection | undefined) => void) | undefined
  searchRequest?: TerminalSearchRequest | undefined
  onContextAnchor?: ((anchor: ContextAnchor | undefined) => void) | undefined
  agentEditing?: boolean | undefined
  /** 累积的字节片段。已写过的不重复写——靠下标游标记住写到哪了 */
  chunks: readonly string[]
  onInput?: ((data: string) => void) | undefined
  readImage?: ((id: string) => Promise<TerminalPicture>) | undefined
  onOpenImage?: ((image: TerminalPicture) => void) | undefined
  onResize?: ((cols: number, rows: number) => void) | undefined
}) {
  const [findOpen, setFindOpen] = useState(false), [findText, setFindText] = useState('')
  const [sourceNotice, setSourceNotice] = useState('')
  const [modelAnchors,setModelAnchors]=useState<ModelAnchor[]>([])
  const [thinkingAnchors,setThinkingAnchors]=useState<ThinkingAnchor[]>([])
  const [findResult, setFindResult] = useState({ resultIndex: -1, resultCount: 0 })
  const search = useRef<import('@xterm/addon-search').SearchAddon | undefined>(undefined)
  const searchRef = useRef(searchRequest); searchRef.current = searchRequest
  const handledSearch = useRef(0)
  const findState = useRef({ open: findOpen, text: findText }); findState.current = { open: findOpen, text: findText }
  const imageRef = useRef({ readImage, onOpenImage }); imageRef.current = { readImage, onOpenImage }
  const contextRef = useRef(onContextAnchor); contextRef.current = onContextAnchor
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<import("@xterm/xterm").Terminal | undefined>(undefined)
  const fit = useRef<import("@xterm/addon-fit").FitAddon | undefined>(undefined)
  /** 已经写进 xterm 的片段数。**不是字符数**——片段是原子的 */
  const written = useRef(0)
  /**
   * **chunks 的最新值放 ref**（审查 debug J17）。挂载那个 effect 只跑一次,里面的异步 `import`
   * 完成后调的 `flush()` 闭包捕获的是**首帧的 chunks**(那时还是空的)。秒结束的命令,输出全在
   * import 那段窗口里到达——首帧闭包看不到,而每次 chunks 变触发的 `[chunks]` flush 又都因终端
   * 还没就绪早早 return。结果 import 完成后那次 flush 写的是空,终端一片白。让 flush 从 ref 读最新值。
   */
  const chunksRef = useRef(chunks)
  chunksRef.current = chunks
  const inputRef = useRef(onInput)
  const resizeRef = useRef(onResize)
  resizeRef.current = onResize
  /**
   * **换主题时终端要跟着换**（2026-08-11）。
   *
   * 只在创建时读一次的话，开着终端切明暗会留下一块**上一套配色的砖**——
   * 而它就贴在对话下面，两者挨着，差一点都看得出来。
   */
  const quoteJump = useStore($selectionQuoteJump)
  const quoteJumpRef = useRef(quoteJump); quoteJumpRef.current = quoteJump
  const navigatingQuote = useRef(false)
  const selectingMatch = useRef(false)
  const selectionRef = useRef({ source: selectionSource, report: onSelection }); selectionRef.current = { source: selectionSource, report: onSelection }
  const theme = useStore($theme)
  inputRef.current = onInput
  const editingRef = useRef(agentEditing); editingRef.current = agentEditing

  useEffect(() => {
    const el = host.current
    if (!el) return
    let disposeImages: (() => void) | undefined
    let disposeContext: (() => void) | undefined
    let disposeThinking: (() => void) | undefined
    let disposeModels: (() => void) | undefined
    let disposeTextSelection: (() => void) | undefined
    let disposed = false
    let instance: import("@xterm/xterm").Terminal | undefined

    // 动态 import：xterm 只在真的要显示终端时才加载。
    // 它带样式与字体度量，放进首屏包会拖慢启动，而多数会话根本没有终端。
    void (async () => {
      const [{ Terminal }, { FitAddon }, { Unicode11Addon }, { WebLinksAddon }, { SearchAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-unicode11"),
        import("@xterm/addon-web-links"),
        import("@xterm/addon-search"),
      ])
      if (disposed) return
      instance = new Terminal({
        convertEol: true,
        /**
         * **Unicode11Addon 用的是 proposed API，不开这个开关它会抛。**
         *
         * 2026-08-09 由第一条 PTY e2e 撞出来。此前的表现是
         * **一个尺寸正常、但永远空白的终端**——因为异常被上面那个没有 catch 的
         * 异步 IIFE 吞掉了。作者报的「claude / codex 在 app 里不好使」，
         * 最深的一层就是它：**终端从来没有渲染过任何东西。**
         *
         * 讽刺的是这行开关的缺失，恰恰是「补齐 CJK 宽度」那次改动引入的——
         * 一个为中文而加的 addon，把整个终端弄哑了，而且没人听见。
         */
        allowProposedApi: true,
        // Spike C 的结论：scrollback 是内存的主控参数，不是显示偏好
        scrollback: 5000,
        fontSize: 12,
        /**
         * **配色跟着 App 走**（2026-08-11，作者：*「终端的背景颜色，
         * 随着 App 的配色变化」*）。
         *
         * xterm 自带的是一块死黑，暗色主题下还好，**亮色主题下就是
         * 一块与四周毫无关系的黑砖**——而它现在贴在对话下面，两者挨着。
         *
         * 值从**令牌里读**，不在这里再写一份十六进制：
         * 令牌是配色的唯一事实来源（作者打算换配色，见 `tokens.css`），
         * 手抄一份的那天起，换配色就会漏掉终端。
         */
        theme: 读主题配色(el),
      })
      const addon = new FitAddon()
      instance.loadAddon(addon)
      /**
       * **CJK 宽度。** 没有它，中文与 emoji 按一格算，
       * 而终端里它们占两格——整行会错位，claude/codex 的 TUI 框线会散架。
       * 本项目界面全中文，这条不是可选项。
       */
      const unicode = new Unicode11Addon()
      instance.loadAddon(unicode)
      instance.unicode.activeVersion = "11"
      // 输出里的 URL 可点。agent 经常吐出文档链接与报错页地址
      instance.loadAddon(new WebLinksAddon())
      const finder = new SearchAddon({ highlightLimit: 1000 })
      instance.loadAddon(finder); search.current = finder
      finder.onDidChangeResults(result => { if (!disposed) setFindResult(result) })
      instance.open(el)
      disposeContext = terminalContextDecoration(instance, anchor => contextRef.current?.(anchor))
      disposeThinking=terminalThinkingDecorations(instance,anchors=>{if(!disposed)setThinkingAnchors(anchors)})
      disposeModels=terminalModelDecorations(instance,anchors=>{if(!disposed)setModelAnchors(anchors)})
      if (imageRef.current.readImage) disposeImages = terminalImageDecorations(instance,
        id => imageRef.current.readImage!(id), image => imageRef.current.onOpenImage?.(image))
      const reportSelection = () => {
        if (navigatingQuote.current) return
        // SearchAddon selects its current match synchronously. Only manual selections open the quote toolbar.
        if (selectingMatch.current) { selectionRef.current.report?.(undefined); return }
        const source = selectionRef.current.source, text = instance?.getSelection(), position = instance?.getSelectionPosition()
        if (!source || !text || !position) { selectionRef.current.report?.(undefined); return }
        const screen = instance!.element?.querySelector('.xterm-screen')
        if (!screen) return
        const bounds = screen.getBoundingClientRect(), cw = bounds.width / instance!.cols, ch = bounds.height / instance!.rows
        const row = Math.max(0, Math.min(instance!.rows - 1, position.start.y - instance!.buffer.active.viewportY))
        selectionRef.current.report?.({text, source: {...source, itemId: `row:${position.start.y}:${position.start.x}`}, rect: {left: bounds.left + position.start.x * cw, top: bounds.top + row * ch, width: Math.max(cw, (position.end.x-position.start.x)*cw), height: ch}})
      }
      instance.onSelectionChange(reportSelection)
      disposeTextSelection = installTerminalTextSelection(instance, () => editingRef.current && !!selectionRef.current.source, reportSelection)
      instance.onResize(size => resizeRef.current?.(size.cols, size.rows))
      addon.fit()
      instance.attachCustomKeyEventHandler(event => {
        const kind = terminalSearchKey(event)
        if (kind) { event.preventDefault(); openSearch(kind); return false }
        if (event.metaKey && event.key.toLowerCase() === 'c' && instance?.getSelection()) return true
        const data = dawnEditorKey(event, editingRef.current && instance?.buffer.active.type === 'alternate')
        if (!data) return true
        event.preventDefault(); inputRef.current?.(data); return false
      })
      instance.onData((d) => inputRef.current?.(d))
      term.current = instance
      fit.current = addon
      // 挂载前已经堆着的历史要补写，否则打开 dock 只能看到之后的输出
      instance.onWriteParsed(() => { if (!disposed) applyQuoteSource() })
      flush(); refreshAgent(); applySearchRequest(); applyQuoteSource()
    })().catch((err: unknown) => {
      /**
       * **失败必须出声**（规格 7.5）。
       *
       * 2026-08-09：这里此前是 `void (async () => {…})()`，**一个 catch 都没有**。
       * 于是 xterm 的动态 import 或初始化只要失败一次，表现就是
       * **一个尺寸正常、但永远空白的终端**——没有报错、没有提示、什么都没有。
       * 而 PTY 会话的全部内容都在那块空白里。
       *
       * 这是本项目反复栽的那一类：**丢东西而不出声**。
       */
      const msg = err instanceof Error ? err.message : String(err)
      console.error("[终端] xterm 初始化失败：", msg)
      if (el && !disposed) {
        el.textContent = `终端加载失败：${msg}`
        el.setAttribute("data-term-error", msg)
      }
    })

    const onResize = () => fit.current?.fit()
    window.addEventListener("resize", onResize)

    return () => {
      disposed = true
      window.removeEventListener("resize", onResize)
      disposeImages?.()
      disposeContext?.()
      disposeThinking?.()
      disposeModels?.()
      disposeTextSelection?.()
      instance?.dispose()
      term.current = undefined
      fit.current = undefined
      search.current = undefined
      written.current = 0
    }
    // 只在挂载时建一次实例。chunks 的增量由下面那个 effect 负责写入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function closeFind() { setFindOpen(false); setSourceNotice(''); search.current?.clearDecorations(); term.current?.focus() }
  function openSearch(kind: TerminalSearchRequest['kind']) {
    const terminal = term.current
    if (!terminal) return
    if (kind === 'input' || editingRef.current && terminal.buffer.active.type === 'alternate') {
      closeFind(); inputRef.current?.(kind === 'input' ? '\x12' : '\x1b[102;6u'); terminal.focus()
    } else { setFindOpen(true) }
  }
  function applySearchRequest() {
    const request = searchRef.current
    if (!term.current || !request || request.sequence === handledSearch.current) return
    handledSearch.current = request.sequence; openSearch(request.kind)
  }
  function find(text: string, direction: 1 | -1 = 1, incremental = false) {
    if (!text) { search.current?.clearDecorations(); setFindResult({ resultIndex: -1, resultCount: 0 }); return }
    const el = host.current
    const accent = el ? getComputedStyle(el).getPropertyValue('--dawn-accent').trim() : ''
    const options = { incremental, decorations: { matchBorder: accent, matchOverviewRuler: accent, activeMatchBorder: accent, activeMatchColorOverviewRuler: accent } }
    selectingMatch.current = true
    try {
      const found = direction > 0 ? search.current?.findNext(text, options) : search.current?.findPrevious(text, options)
      if (!found) setFindResult({ resultIndex: -1, resultCount: 0 })
      return Boolean(found)
    } finally { selectingMatch.current = false }
  }
  function applyQuoteSource() {
    const quote = quoteJumpRef.current?.quote
    if (selectionQuoteSourceHandled(quoteJumpRef.current)) return
    if (!term.current || !quote || quote.source.kind !== "terminal" || quote.source.terminalId !== selectionRef.current.source?.terminalId) return
    const text = quote.text.split(/\r?\n/).find(line => line.trim()) ?? quote.text
    setFindText(text); setFindOpen(true)
    navigatingQuote.current = true
    const found = find(text, 1, true)
    const anchored = locateTerminalQuote(term.current, quote.source.itemId, text)
    if (anchored || found) acknowledgeSelectionQuoteSource(quoteJumpRef.current)
    setSourceNotice(anchored ? '' : t("原位置已变化，正在查找引用文字"))
    requestAnimationFrame(() => { navigatingQuote.current = false })
  }
  useEffect(applyQuoteSource, [quoteJump])
  useEffect(applySearchRequest, [searchRequest])
  useEffect(() => { setFindOpen(false); setFindText(''); search.current?.clearDecorations() }, [agentEditing])
  function flush() {
    const t = term.current
    if (!t) return
    const 现 = chunksRef.current // 读最新,不读闭包里可能过时的 chunks（J17）
    for (let i = written.current; i < 现.length; i++) t.write(现[i]!, () => { if (term.current === t && findState.current.open) find(findState.current.text, 1, true) })
    written.current = 现.length
  }

  // A bounded PTY snapshot may no longer contain the original alternate-screen
  // entry sequence. Ask the live DAWN UI for a keyframe after replay completes.
  function refreshAgent() {
    const terminal = term.current
    if (!terminal || !editingRef.current) return
    terminal.write('', () => {
      if (term.current === terminal && editingRef.current) inputRef.current?.('\x0c')
    })
  }
  useEffect(() => { if (agentEditing) refreshAgent() }, [agentEditing])

  // 只写新增的部分。整份重写会让光标位置与滚动全部错乱
  useEffect(flush, [chunks])

  // 主题变了：把新的几个颜色交给 xterm（它自己会重画）
  useEffect(() => {
    const el = host.current
    if (!el || !term.current) return
    term.current.options.theme = 读主题配色(el)
    // `resolveTheme` 把「跟随系统」解析成明或暗——依赖它才会在系统切换时也重跑
  }, [theme, resolveTheme(theme)])

  /**
   * 从隐藏变回可见时重新 `fit()`。
   *
   * **隐藏的元素尺寸是 0**，此间到达的 resize 会把终端算成 0 列。
   * 不重算的话展开后看到的是一团按错误宽度折行的内容——
   * 这正是「不卸载」换来的新问题，得一并处理。
   */
  useEffect(() => {
    const el = host.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => {
      if (el.offsetParent !== null) fit.current?.fit()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return <div className="terminal-pane">
    <div className="term-host" ref={host} />
    {modelAnchors.map(a=>createPortal(<ServiceMark provider={a.provider} label={a.provider||a.model}/>,a.element,a.id))}
    {thinkingAnchors.map(a=>createPortal(<BrainCircuitIcon active={a.active}/>,a.element,a.id))}
    {findOpen ? <TerminalFindBar text={findText} result={findResult} onQuery={text => { setFindText(text); find(text, 1, true) }} onNavigate={direction => find(findText, direction)} onClose={closeFind} /> : null}
    {findOpen && sourceNotice ? <div className="terminal-source-note" role="status">{sourceNotice}</div> : null}
  </div>
}
