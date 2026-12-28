import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfAnnotation } from '../../protocol/pdf-reading.js'
import { pdfTextTarget } from '../../protocol/pdf-contents.js'
import {
  上箭头图标,
  下箭头图标,
  关闭图标,
  加号图标,
  图片文件图标,
  搜索图标,
  更多图标,
  概览图标,
  分析趋势图标,
  研究文稿图标,
  设置图标,
  返回图标,
} from '../icons.js'
import { SessionMenu } from '../session-menu-items.js'
import { 在组词 } from '../ime.js'
import { PdfContentsNavigation } from '../pdf-contents-navigation.js'
import { PdfNavigationHistory } from '../pdf-navigation.js'
import { PdfOutline } from '../pdf-outline.js'
import { PdfPage } from '../pdf-page.js'
import type { PdfRegion } from '../pdf-region-selector.js'
import { pageLayout, visiblePages } from '../pdf-reading-model.js'
import { readPdfSelection } from '../pdf-selection.js'
import { studyTextLayer } from './structure-fonts.js'
import { tableSegments } from './visual-tables.js'
import { visualName } from './visual-sources.js'
import { citationSpan, locateStudyCitation } from './pdf-locator.js'
import { PdfThumbnails } from '../pdf-thumbnails.js'
import { Button, Loader } from '../primitives.js'
import { StudyPageText, StudyTranslation } from './reader-panels.js'
import { PlotReader } from './reader-plot.js'
import { ProcedurePanel } from './procedure-panel.js'
import { ReferenceFigures } from './reference-figures.js'
import { StudyStructure } from './reader-structure.js'
import { StudyPageFigures } from './reader-figures.js'
import { x as l } from './common.js'
import { pageMarks, pageNumber, pageScale, readerPages, searchPages, type ReaderSize } from './reader-model.js'
import type { StudyClip, StudyReaderProps } from './types.js'
import './reader.css'

type Panel =
  | 'procedure'
  | 'referenceFigures'
  | 'outline'
  | 'pages'
  | 'figures'
  | 'references'
  | 'text'
  | 'translation'
  | 'graphics'
  | 'structure'
type Visual = NonNullable<StudyReaderProps['focus']>['visual']
type Location = { page: number; offset: number; quote?: string | undefined; citation?: boolean; visual?: Visual; region?: import('../../protocol/pdf-reading.js').PdfRect | undefined }
type CitationState =
  | ReturnType<typeof locateStudyCitation>['state']
  | 'abstract'
  | 'text'
  | 'table'
  | 'figure-body'
  | 'table-body'
  | 'caption'
  | 'locating'
function citationStatus(state: CitationState) {
  switch (state) {
    case 'figure-body':
      return l('已定位原图', 'Figure highlighted')
    case 'table-body':
      return l('已定位原表', 'Table highlighted')
    case 'locating':
      return l('正在定位图表…', 'Locating the figure or table…')
    case 'caption':
      return l('仅定位到图注或表题，请核对原页', 'Caption only. Check the original page.')
    case 'found':
      return l('已高亮引用原文', 'Cited passage highlighted')
    case 'table':
      return l('已高亮引用单元格，请核对表格行列', 'Cited cells highlighted. Check the rows and columns.')
    case 'ocr':
      return l('已高亮 OCR 文字，请核对原图', 'OCR text highlighted. Check the scan.')
    case 'region':
      return l('已定位图表或公式区域，请核对原页', 'Check the highlighted table or equation.')
    case 'partial':
      return l('仅高亮匹配的段落，请核对原页', 'Only the matching passage was highlighted. Check the page.')
    case 'ambiguous':
      return l('本页有多处相同文字，请核对原页', 'Multiple matches. Check the page.')
    case 'missing':
      return l('已到原页，未匹配到完整原句。', 'Page located. Check the original wording.')
    case 'page':
      return l('仅定位到引用页，请核对原文', 'Page only. Check the original wording.')
    case 'abstract':
      return l('已高亮摘要，未核对全文', 'Abstract highlighted. Full text not verified.')
    case 'text':
      return l('已高亮提取文字，未核对原页', 'Extracted text highlighted. Page not verified.')
  }
}
const firstSize = { width: 612, height: 792 }
const blank: PdfAnnotation[] = []

function useReaderDocument(pdf: StudyReaderProps['pdf'], inDock: boolean, page: number) {
  const [opened, setOpened] = useState<{ doc: PDFDocumentProxy; sheet: ReaderSize }>()
  const [error, setError] = useState('')
  const requested = useRef(page)
  useLayoutEffect(() => {
    requested.current = page
  }, [page])
  useEffect(() => {
    const controller = new AbortController()
    setOpened(undefined)
    setError('')
    if (pdf)
      void import('./reader-document.js')
        .then(({ openStudyDocument }) => openStudyDocument(pdf, controller.signal, true, undefined, inDock))
        .then(async (doc) => {
          if (controller.signal.aborted) return
          let sheet = firstSize
          if (inDock) {
            // PDF.js caches getPage. Measure the requested sheet once so
            // non-letter PDFs don't allocate a second set of canvases when
            // the first render discovers their actual width.
            const n = pageNumber(requested.current, 1, doc.numPages)
            const proxy = await doc.getPage(n).catch(() => undefined)
            if (controller.signal.aborted) return
            if (proxy) {
              const { width, height } = proxy.getViewport({ scale: 1 })
              sheet = { width, height }
            }
          }
          setOpened({ doc, sheet })
        })
        .catch((reason) => {
          if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason))
        })
    return () => controller.abort()
  }, [pdf, inDock])
  return { doc: opened?.doc, initialSheet: opened?.sheet ?? firstSize, error }
}

function ClipBar({
  inDock,
  clip,
  send,
  apply,
  onImageQuestion,
  onFormulaCode,
  onExcerpt,
  close,
  paper,
}: {
  inDock: boolean
  paper: StudyReaderProps['paper']
  clip: StudyClip
  send: StudyReaderProps['onClip']
  apply: StudyReaderProps['onApply']
  onImageQuestion: StudyReaderProps['onImageQuestion']
  onFormulaCode: StudyReaderProps['onFormulaCode']
  onExcerpt: StudyReaderProps['onExcerpt']
  close: () => void
}) {
  const [note, setNote] = useState(clip.note ?? '')
  const [expanded, setExpanded] = useState(false)
  const [caption, setCaption] = useState(clip.text)
  const [extra, showExtra] = useState(false)
  const [digitize, showPlot] = useState(false)
  const [full, setFull] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  // Keep the floating controls next to the selection, including after a zoom
  // or an expanded note. No observers run while the user is just reading.
  useLayoutEffect(() => {
    const bar = actions.current
    const body = bar?.parentElement
    const view = body?.querySelector<HTMLElement>('.pdf-reader-viewport')
    const rects = clip.rects
    if (inDock || !bar || !body || !view || !rects?.length) return
    const top = Math.min(...rects.map(r => r[1]))
    const bottom = Math.max(...rects.map(r => r[3]))
    const selector = `.pdf-page[data-page="${clip.page}"]`
    const place = () => {
      const sheet = view.querySelector<HTMLElement>(selector)
      if (!sheet) {
        bar.style.removeProperty('top')
        return
      }
      const page = sheet.getBoundingClientRect()
      const start = page.top - body.getBoundingClientRect().top
      const height = bar.offsetHeight
      const above = start + page.height * top - height - 8
      const below = start + page.height * bottom + 8
      const limit = body.clientHeight - height - 8
      const preferAbove = above >= 8 || above > limit - below
      const y = below <= limit || !preferAbove ? below : above
      bar.style.top = Math.min(limit, Math.max(8, y)) + 'px'
    }
    const resize = new ResizeObserver(place)
    resize.observe(bar)
    resize.observe(view)
    const sheet = view.querySelector<HTMLElement>(selector)
    if (sheet) resize.observe(sheet)
    view.addEventListener('scroll', place)
    place()
    return () => {
      resize.disconnect()
      view.removeEventListener('scroll', place)
    }
  }, [clip, inDock])
  const submit = (action: Parameters<typeof send>[1], kind = clip.kind) => {
    send(
      {
        ...clip,
        text: caption.trim() || l('图表截图', 'Figure crop'),
        kind,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      action,
    )
    close()
  }
  const project = apply && (
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        apply({ ...clip, text: caption.trim() || l('图表截图', 'Figure crop') }, clip.image ? 'figure' : 'method')
        close()
      }}
    >
      {clip.image ? l('用项目数据绘图', 'Plot project data') : l('用项目数据分析', 'Analyze project data')}
    </Button>
  )
  const noteButton = (
    <Button size="sm" variant="ghost" onClick={() => setExpanded((x) => !x)} aria-expanded={expanded}>
      {l('批注', 'Annotate')}
    </Button>
  )
  const ask = (
    <Button size="sm" variant="ghost" disabled={!!clip.image && !caption.trim()} onClick={() => submit('ask')}>
      {clip.image ? l('问图注', 'Ask about caption') : l('提问', 'Ask')}
    </Button>
  )
  const additionalActions = (
    <>
      {!clip.image && (
        <Button size="sm" variant="ghost" onClick={() => submit('save', 'method')}>
          {l('存为方法', 'Method')}
        </Button>
      )}
      {onFormulaCode && (
        <Button size="sm" variant="ghost" onClick={() => {
          onFormulaCode({ ...clip, text: caption.trim() || l('公式截图', 'Equation crop') })
          close()
        }}>
          {l('公式转代码', 'Equation to code')}
        </Button>
      )}
      {(inDock || !clip.image) && project}
      <Button size="sm" variant="ghost" onClick={() => submit('pin')}>
        {l('在 IDE 旁看', 'Pin to IDE')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => submit('quote')}>
        {l('引用到会话', 'Quote in chat')}
      </Button>
      {inDock && noteButton}
    </>
  )
  return (
    <>
      <div
        ref={actions}
        className="study-reader-clip"
        role="group"
        aria-label={l('选区操作', 'Selection actions')}
        onMouseDown={(event) => {
          if ((event.target as HTMLElement).closest('button')) event.preventDefault()
        }}
      >
        {clip.image && (
          <div className="study-reader-action-row">
            <img src={clip.image} alt={l('截图预览', 'Crop preview')} />
            <input
              className="control"
              aria-label={l('图号与图注', 'Figure and caption')}
              maxLength={6000}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={inDock ? l('图号与图注', 'Figure and caption') : l('图注或公式说明（可选）', 'Caption or equation note (optional)')}
            />
          </div>
        )}
        {clip.image && (
          <span className="hint">
            {(inDock || extra) && l('问图注只发送文字。', 'Caption questions send only text. ')}
            {onImageQuestion &&
              (inDock
                ? l('带图提问和识别公式会加入当前会话草稿。', 'Image and equation questions go to the current chat draft.')
                : l('发送图片前会在会话中请你确认。', 'Confirm the image in chat before sending.'))}
          </span>
        )}
        {expanded && (
          <textarea
            autoFocus
            rows={2}
            className="control"
            value={note}
            maxLength={10000}
            placeholder={l('添加批注…', 'Add a note…')}
            aria-label={l('选区批注', 'Selection note')}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
        <div className="study-reader-action-row">
          <Button size="sm" variant="secondary" onClick={() => submit('save')}>
            {clip.image
              ? l('收藏图表', 'Save figure')
              : clip.rects
                ? l('高亮', 'Highlight')
                : l('收藏选段', 'Save passage')}
          </Button>
          {(inDock || !clip.image) && ask}
          {clip.image && onImageQuestion && [false, true].map(formula => (
            <Button key={String(formula)} size="sm" variant="ghost" onClick={() => {
              onImageQuestion({ ...clip, text: caption.trim() || (formula ? l('公式截图', 'Equation crop') : l('图表截图', 'Figure crop')) }, formula)
              close()
            }}>
              {formula ? l('识别公式', 'Read equation') : l('带图提问', 'Ask with image')}
            </Button>
          ))}
          {!clip.image && onExcerpt && (
            <Button size="sm" variant="ghost" onClick={() => { onExcerpt(clip); close() }}>
              {l('摘录', 'Excerpt')}
            </Button>
          )}
          {clip.image ? (
            <Button size="sm" variant="ghost" onClick={() => showPlot(true)}>
              {l('曲线取点', 'Read plotted values')}
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => submit('translate')}>
              {l('翻译', 'Translate')}
            </Button>
          )}
          {inDock ? additionalActions : (
            <>
              {clip.image ? project : noteButton}
              <Button size="icon" variant="ghost" aria-expanded={extra}
                aria-label={l('更多选区操作', 'More selection actions')}
                data-tooltip={l('更多选区操作', 'More selection actions')}
                onClick={() => showExtra(!extra)}>
                <更多图标 />
              </Button>
            </>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label={l('关闭选区', 'Dismiss selection')}
            data-tooltip={l('关闭选区', 'Dismiss selection')}
            onClick={close}
          >
            <关闭图标 />
          </Button>
        </div>
        {extra && (
          <div className="study-reader-action-row study-clip-extra">
            {clip.image && <>{ask}{noteButton}</>}
            {additionalActions}
          </div>
        )}
        {expanded && (
          <div className="study-reader-action-row">
            <Button size="sm" variant="secondary" onClick={() => submit('save', clip.image ? 'figure' : 'note')}>
              {l('保存批注', 'Save note')}
            </Button>
            {!clip.image && (
              <>
                <Button size="sm" variant="ghost" onClick={() => submit('save', 'intro')}>
                  {l('存为导言', 'Introduction')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => submit('save', 'result')}>
                  {l('存为结果', 'Result')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => submit('save', 'question')}>
                  {l('记疑问', 'Question')}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {digitize && (
        <PlotReader
          paper={paper}
          clip={clip}
          caption={caption}
          close={() => showPlot(false)}
          save={(txt) => {
            const next = [note.trim(), txt].filter(Boolean).join('\n\n')
            if (next.length > 10000) {
              setFull(true)
              return
            }
            setFull(false)
            setNote(next)
            setExpanded(true)
            showPlot(false)
          }}
        />
      )}
      {full && (
        <span role="alert" className="caveat">
          {l('批注过长，请导出 CSV。', 'Note too long. Export CSV instead.')}
        </span>
      )}
    </>
  )
}

/** A pane owns its PDF, selection and navigation. No shared jump signal,
 * analysis session subscriptions, document shortcuts or global zoom. */
export function StudyReader(props: StudyReaderProps) {
  return <ReaderPane key={props.paper.id} {...props} />
}

function ReaderPane({
  inDock = false, paper, pdf, attachmentError, page, marks, onPage, onApply, onClip, onText, ocr, ask,
  focus, onImageQuestion, onFormulaCode, onExcerpt, paperTools,
}: StudyReaderProps) {
  const { doc, initialSheet, error: openError } = useReaderDocument(pdf, inDock, page)
  const error = attachmentError || openError
  const [panel, setPanel] = useState<Panel>()
  const [matchNumber, setMatchNumber] = useState<string>()
  const moreButton = useRef<HTMLButtonElement>(null)
  const [more, setMore] = useState<{ left: number; top: number; dialog: HTMLDialogElement | null; page?: boolean }>()
  const [zoom, setZoom] = useState(1)
  const [wholePage, setWholePage] = useState(false)
  // Until blur, the user's typed number wins over a late PDF load or focus
  // request. Outside editing the control follows the reader's current page.
  const [pageDraft, setPageDraft] = useState<string>()
  const [crop, setCrop] = useState(false)
  const [selection, setSelection] = useState<StudyClip>()
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState(false)
  const [found, setFound] = useState<ReturnType<typeof searchPages>>([])
  const [index, setIndex] = useState(0)
  const [searched, setSearched] = useState(false)
  const [target, setTarget] = useState<Location>()
  const [citation, setCitation] = useState<CitationState>()
  const [turn, setTurn] = useState(0)
  const viewport = useRef<HTMLDivElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [box, setBox] = useState<ReaderSize>({ width: 560, height: 700 })
  const [sizes, setSizes] = useState(new Map<number, ReaderSize>())
  const [top, setTop] = useState<number>()
  const count = doc?.numPages ?? Math.max(1, paper.pages.length)
  const current = pageNumber(page, 1, count)
  const hasPages = paper.pages.length > 0
  const fallbackVisible = !doc && (!!error || (!pdf && !paper.hasPdf))
  const rows = useMemo(() => new Map(paper.pages.map((row) => [row.page, row])), [paper.pages])
  const row = rows.get(current) ?? { page: current, text: '', origin: 'native' as const }
  const annotations = useMemo(() => pageMarks(paper.id, marks), [marks, paper.id])
  const history = useRef(new PdfNavigationHistory())
  const pending = useRef<Location | undefined>({ page: current, offset: 0 })
  const active = useRef(current)
  const position = useRef(0)
  const lastFocus = useRef<number | undefined>(undefined)
  const chart = useMemo(() => {
    const sheet = sizes.get(1) ?? initialSheet
    const scale = (s: ReaderSize) => pageScale(s, box, wholePage, zoom)
    const layout = pageLayout(
      count,
      sheet.height * scale(sheet),
      new Map([...sizes].map(([n, s]) => [n, s.height * scale(s)])),
    )
    return { layout, sheet, scale }
  }, [count, box, wholePage, zoom, sizes, initialSheet])
  const { layout } = chart
  const range = readerPages(layout, top, box.height, current, inDock)
  // Opening a procedure shrinks the viewport and often removes the next
  // page entirely. Avoid decoding that page while quickly switching papers.
  // Never delay the requested page, a citation, or a scroll to another page.
  const [settled, settle] = useState(!inDock)
  const nextPage = range.start + 1
  const edge = (top ?? layout.offsets[current - 1] ?? 0) + box.height - (layout.offsets[nextPage] ?? 0)
  const deferEdge = !settled && nextPage === range.end && edge < (layout.sizes[nextPage] ?? 0) / 3
  useEffect(() => {
    if (!doc || !inDock || settled) return
    const timer = setTimeout(() => settle(true), window.literatureHost?.dockPressure?.() ? 340 : 160)
    return () => clearTimeout(timer)
  }, [doc, inDock, settled])
  const isVisible = (n: number) => n > range.start && n <= range.end + 1
  const captureRegion = useCallback((region: PdfRegion) => {
    setCrop(false)
    setSelection({ page: region.page, text: '', image: region.image, rects: [region.rect], kind: 'figure' })
  }, [])
  const onSize = useCallback(
    (n: number, width: number, height: number) =>
      setSizes((before) => {
        const old = before.get(n)
        if (old?.width === width && old.height === height) return before
        return new Map(before).set(n, { width, height })
      }),
    [],
  )
  const closeSelection = () => {
    setSelection(undefined)
    const selection = window.getSelection()
    if (selection?.anchorNode && viewport.current?.contains(selection.anchorNode)) selection.removeAllRanges()
  }
  const go = (n: number, quote?: string, offset = 0, record = true, citation = false, visual?: Visual, region?: Location['region']) => {
    const next = pageNumber(n, current, count)
    if (record) {
      history.current.updateCurrent(active.current, position.current)
      history.current.visit(next, offset)
    }
    active.current = next
    position.current = offset
    const location = { page: next, quote, offset, citation, visual, region }
    setCitation(undefined)
    pending.current = location
    setTarget(location)
    setTurn((t) => t + 1)
    closeSelection()
    setCrop(false)
    setNotice('')
    if (current !== next) onPage(next)
  }
  const historyGo = (direction: 'back' | 'forward') => {
    history.current.updateCurrent(current, position.current)
    const n = history.current[direction]()
    if (n) go(n, undefined, history.current.offset, false)
  }
  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const measure = () =>
      setBox((prev) => {
        const width = element.clientWidth
        const height = element.clientHeight
        return !width || !height || (width === prev.width && height === prev.height) ? prev : { width, height }
      })
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (focus && focus.serial !== lastFocus.current && (doc || (focus.citation ? fallbackVisible : !pdf))) {
      lastFocus.current = focus.serial
      if (focus.citation) {
        setMore(undefined)
        setSearch(false)
        // Keep editing panels mounted, but dismiss overlays obscuring the PDF.
        setPanel((p) => (p && ['outline', 'pages', 'figures', 'references', 'graphics'].includes(p) ? undefined : p))
        go(focus.page, focus.text, 0, true, true, focus.visual, focus.region)
        return
      }
      const figure = marks.find(
        (m) => m.kind === 'figure' && m.paperId === paper.id && m.page === focus.page && m.text === focus.text,
      )
      if (figure?.rects?.[0]) go(focus.page, undefined, Math.max(0, figure.rects[0][1] - 0.08))
      else go(focus.page, focus.text)
    } else if (active.current !== current) {
      go(current)
    }
  }, [focus?.serial, current, doc, pdf, fallbackVisible])
  useLayoutEffect(() => {
    const el = viewport.current
    if (!el || !doc) return
    const n = pending.current?.page ?? active.current
    const offset = pending.current?.offset ?? position.current
    const desired = (layout.offsets[n - 1] ?? 0) + (layout.sizes[n - 1] ?? 0) * offset
    if (Math.abs(desired - el.scrollTop) > 1) el.scrollTop = desired
    setTop(el.scrollTop)
    if (sizes.has(n)) pending.current = undefined
  }, [layout, doc, turn])
  const scroll = () => {
    const el = viewport.current
    if (!el || !doc || pending.current) return
    const y = el.scrollTop
    const visible = readerPages(layout, y, box.height, current, inDock)
    const atBottom = y > 0 && y + el.clientHeight >= el.scrollHeight - 2
    // PdfPage scrolls a cited passage to the first quarter of the viewport.
    // A sliver of the preceding page may still be visible above the passage.
    const n = atBottom ? count : visiblePages(layout, y + el.clientHeight * 0.25, 0, 0).start + 1
    position.current = Math.max(0, (y - (layout.offsets[n - 1] ?? 0)) / (layout.sizes[n - 1] ?? 1))
    if (range.start !== visible.start || range.end !== visible.end || n !== active.current) setTop(y)
    if (n !== active.current) {
      active.current = n
      onPage(n)
    }
  }
  const locate = useCallback((result: 'found' | 'missing' | 'partial') => {
    setNotice(
      result === 'missing'
        ? l('已到原页，未匹配到完整原句。', 'Page located. Check the original wording.')
        : result === 'partial'
          ? l('仅部分文字匹配，请核对原页。', 'Partial text match. Check the original page.')
          : '',
    )
  }, [])
  // Source geometry is relative to the immutable PDF, not a zoom or viewport.
  // A question about many papers skips preview generation. Resolve only
  // the clicked page in that case and discard a late answer after navigation.
  const [locatedVisual, setLocatedVisual] = useState<{ target: Location; result: Visual }>()
  const visual = target?.visual
  const parts = useMemo(() => (visual?.kind === 'table' ? tableSegments(paper, visual) : []), [paper, visual])
  const partIndex = parts.findIndex((p) => p.page === target?.page)
  const verified =
    visual &&
    rows.get(visual.page)?.text.includes(visual.caption) &&
    (!visual.row || parts[partIndex]?.text.includes(visual.row)) &&
    (visual.kind !== 'table' || visual.page === target?.page || partIndex >= 0)
  const match = verified
    ? visual.rect
      ? visual
      : locatedVisual?.target === target
        ? locatedVisual?.result
        : undefined
    : undefined
  const region = match?.rect ?? target?.region
  const switchPart = (delta: number) => {
    const part = parts[partIndex + delta]
    if (!part || !visual) return
    const { kind, number, page, caption } = visual
    go(part.page, part.text.trim().split('\n')[0], 0, true, true, { kind, number, page, caption, bodyPage: part.page })
  }
  useEffect(() => {
    if (
      !target ||
      !visual ||
      !verified ||
      !doc ||
      visual.rect ||
      target.page !== current ||
      locatedVisual?.target === target
    )
      return
    const job = new AbortController()
    void import('./visual-resolver.js')
      .then(async ({ resolveVisual }) => {
        const result = await resolveVisual(doc, visual, job.signal, paper)
        if (job.signal.aborted || active.current !== target.page) return
        if (result && result.bodyPage !== target.page) go(result.bodyPage, visual.caption, 0, false, true, result)
        else setLocatedVisual({ target, result })
      })
      .catch(() => {
        if (!job.signal.aborted) setLocatedVisual({ target, result: undefined })
      })
    return () => job.abort()
  }, [target, visual, verified, doc, current, locatedVisual, paper])
  // PdfPage calls this only after the canvas and the selectable text layer
  // for this scale are ready. The callback is local to this pane, never the IDE.
  const locateEvidence = useCallback(
    (layer: HTMLElement) => {
      const el = viewport.current
      if (!target?.citation || !el || !el.contains(layer)) return []
      const onCaptionPage = !visual || visual.page === target.page || visual.kind === 'table'
      const result = locateStudyCitation(layer, onCaptionPage ? (target.quote ?? '') : '', rows.get(target.page))
      // Re-mounting an overscan page must not pull the reader back to a past citation.
      if (active.current !== target.page) return result.rects
      if (target.region && !visual) setCitation('region')
      else if (visual && region) setCitation(visual.kind === 'figure' ? 'figure-body' : 'table-body')
      else if (visual && verified && locatedVisual?.target !== target) setCitation('locating')
      else if (visual && !visual.row && visual.page === target.page && result.rects.length) setCitation('caption')
      else setCitation(result.kind ?? result.state)
      const first = region ?? result.rects[0]
      if (first) {
        const bounds = layer.getBoundingClientRect()
        const view = el.getBoundingClientRect()
        // Keep the top of a tall figure in view. For shorter figures leave
        // room above the object for a table heading or nearby context.
        const allowance = region
          ? Math.max(
              10,
              Math.min(el.clientHeight * 0.18, (el.clientHeight - (region[3] - region[1]) * bounds.height) / 2),
            )
          : el.clientHeight * 0.25
        const top = Math.max(0, el.scrollTop + bounds.top - view.top + first[1] * bounds.height - allowance)
        const x = bounds.left - view.left + first[0] * bounds.width
        const width = (first[2] - first[0]) * bounds.width
        const left =
          x < 0 || x + width > el.clientWidth
            ? Math.max(0, el.scrollLeft + x - Math.max(12, (el.clientWidth - width) / 2))
            : el.scrollLeft
        el.scrollTo({ top, left, behavior: 'instant' })
      }
      return result.rects
    },
    [target, rows, visual, verified, region, locatedVisual],
  )
  const fallback = row.text || paper.abstract
  const span = useMemo(
    () => (target?.citation && fallbackVisible ? citationSpan(fallback, target.quote ?? '') : undefined),
    [target, fallbackVisible, fallback],
  )
  useLayoutEffect(() => {
    const el = viewport.current
    if (!el || !target?.citation || !fallbackVisible) return
    const mark = el.querySelector('mark')
    if (mark) {
      el.scrollTop += mark.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight * 0.25
      setCitation(row.text ? 'text' : 'abstract')
    } else {
      el.scrollTop = 0
      setCitation(target.quote ? 'missing' : 'page')
    }
  }, [target, span, fallbackVisible, row.text])
  const textNavigate = useCallback((text: string, offset: number) => {
    const ref = pdfTextTarget(text, offset)
    if (ref) {
      setMatchNumber(ref.number)
      setPanel(ref.kind === 'reference' ? 'references' : 'figures')
    }
  }, [])
  const select = () => {
    if (crop || !viewport.current) return
    const selection = window.getSelection()
    const result = readPdfSelection(viewport.current, selection)
    if (result.state === 'selected') {
      setSelection({ page: result.page, text: result.text, rects: result.rects, kind: 'highlight' })
      setNotice('')
    } else if (
      !doc &&
      selection &&
      !selection.isCollapsed &&
      viewport.current.contains(selection.anchorNode) &&
      viewport.current.contains(selection.focusNode) &&
      selection.toString().trim().length <= 20000
    ) {
      setSelection({ page: hasPages ? current : 0, text: selection.toString().trim(), kind: 'note' })
    } else {
      setSelection(undefined)
      if (result.state === 'invalid')
        setNotice(
          result.reason === 'cross-page'
            ? l('请按页分别摘录。', 'Select text within one page at a time.')
            : l('每次最多摘录 20,000 字。', 'Select at most 20,000 characters.'),
        )
    }
  }
  useEffect(() => {
    setSearched(false)
    setFound([])
  }, [paper.pages])
  const find = (step: number) => {
    const results = searched ? found : searchPages(paper.pages, query)
    const next = !results.length
      ? 0
      : !searched
        ? step < 0
          ? results.length - 1
          : 0
        : (index + step + results.length) % results.length
    setFound(results)
    setIndex(next)
    setSearched(true)
    const hit = results[next]
    if (hit) go(hit.page, hit.quote)
  }
  const toggleSearch = () => {
    if (search) setTarget(undefined)
    setSearch(!search)
  }
  const openPanel = (next: Panel) => {
    setCrop(false)
    setSelection(undefined)
    setMatchNumber(undefined)
    setPanel(next === panel ? undefined : next)
    setMore(undefined)
  }
  const scaleBy = (factor: number) => setZoom((x) => Math.min(4, Math.max(0.4, x * factor)))
  const toggleCrop = () => {
    setCrop(!crop)
    setSelection(undefined)
    setPanel(undefined)
    setMore(undefined)
  }
  const navigation = (page: number, quote?: string, offset?: number) => {
    go(page, quote, offset)
    setPanel(undefined)
  }
  const handleKey = (event: KeyboardEvent) => {
    if (在组词(event) || (event.target as HTMLElement).closest('dialog')) return
    if (event.key === 'Escape') {
      if (more) {
        setMore(undefined)
        moreButton.current?.focus()
      } else if (selection) closeSelection()
      else if (crop) setCrop(false)
      else if (panel) setPanel(undefined)
      else if (search) toggleSearch()
      else return
    } else if (hasPages && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      setSearch(true)
      searchInput.current?.select()
    } else if (event.target === viewport.current && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      go(current + (event.key === 'ArrowLeft' ? -1 : 1))
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  const currentTitle = (row.origin === 'native' && row.heading) || paper.title
  const showNav = panel && !['text', 'translation', 'structure', 'procedure', 'referenceFigures'].includes(panel)
  const panelLabels = {
    outline: l('目录', 'Outline'),
    pages: l('缩略图', 'Pages'),
    figures: l('图表', 'Figures'),
    references: l('参考文献', 'References'),
    graphics: l('识图', 'Detect'),
  }
  const dismiss = () => setPanel(undefined)
  const moreLabel = l('更多阅读工具', 'More reading tools')
  const methodsLabel = l('深度解析', 'Methods')
  const plotLabel = l('参考绘图', 'Plot design')
  const pageTools = inDock || more?.page
  const showStatus = inDock || crop || notice || (target?.citation && current === target.page) ||
    (hasPages && (row.origin !== 'native' || !row.text))
  const panelExtras =
    panel === 'procedure' ||
    panel === 'referenceFigures' ||
    panel === 'translation' ||
    panel === 'text' ||
    panel === 'structure'
  return (
    <section className="study-reader" data-standalone={!inDock} aria-label={paper.title} onKeyDown={handleKey} data-paper={paper.id}>
      <div className="pdf-reader-toolbar study-reader-toolbar" role="toolbar" aria-label={l('PDF 阅读工具', 'PDF reading tools')}>
        {hasPages && (
          <div className="pdf-page-navigation">
            <Button
              variant="ghost"
              size="icon"
              disabled={current <= 1}
              aria-label={l('上一页', 'Previous page')}
              data-tooltip={l('上一页', 'Previous page')}
              onClick={() => go(current - 1)}
            >
              <上箭头图标 className="pdf-page-previous" />
            </Button>
            <input
              type="number"
              min={1}
              max={count}
              value={pageDraft ?? String(current)}
              className="control pdf-page-input"
              aria-label={l('PDF 页码', 'PDF page')}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setPageDraft(e.target.value)}
              onKeyDown={(e) => {
                if (在组词(e)) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  go(pageNumber(e.currentTarget.value, current, count))
                  e.currentTarget.blur()
                } else if (e.key === 'Escape') {
                  e.stopPropagation()
                  e.currentTarget.blur()
                }
              }}
              onBlur={() => setPageDraft(undefined)}
            />
            <span className="hint">/ {count}</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={l('下一页', 'Next page')}
              data-tooltip={l('下一页', 'Next page')}
              disabled={current >= count}
              onClick={() => go(current + 1)}
            >
              <下箭头图标 className="pdf-page-next" />
            </Button>
          </div>
        )}
        <div className="study-reader-zoom">
          <Button
            variant="ghost"
            size="icon"
            disabled={zoom <= 0.4}
            aria-label={l('缩小', 'Zoom out')}
            data-tooltip={l('缩小', 'Zoom out')}
            onClick={() => scaleBy(1 / 1.15)}
          >
            −
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={l('还原缩放', 'Reset zoom')}
            data-tooltip={l('还原缩放', 'Reset zoom')}
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={zoom >= 4}
            aria-label={l('放大', 'Zoom in')}
            data-tooltip={l('放大', 'Zoom in')}
            onClick={() => scaleBy(1.15)}
          >
            <加号图标 />
          </Button>
        </div>
        <div className="pdf-reader-actions">
          {!inDock && hasPages && onApply && (
            <Button variant="ghost" size="sm" className="study-method-shortcut"
              aria-pressed={panel === 'procedure'}
              data-tooltip={l('查找算法、变量和原文，用于项目分析', 'Find methods and source passages for your project')}
              onClick={() => panel === 'procedure' ? dismiss() : openPanel('procedure')}>
              <研究文稿图标 />{methodsLabel}
            </Button>
          )}
          {hasPages && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={l('查找原文', 'Find text')}
              data-tooltip={l('查找原文', 'Find text')}
              onClick={toggleSearch}
              aria-expanded={search}
            >
              <搜索图标 />
            </Button>
          )}
          {inDock && (
            <>
              <Button
                variant="ghost"
                size="icon"
                aria-label={l('目录与图表', 'Contents and figures')}
                data-tooltip={l('目录与图表', 'Contents and figures')}
                aria-expanded={!!showNav}
                disabled={!doc}
                onClick={() => (showNav ? dismiss() : openPanel('outline'))}
              >
                <概览图标 />
              </Button>
              {hasPages && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={l('截取图表', 'Capture figure')}
                    data-tooltip={l('截取图表', 'Capture figure')}
                    disabled={!doc}
                    aria-pressed={crop}
                    onClick={toggleCrop}
                  >
                    <图片文件图标 />
                  </Button>
                  {onApply && (
                    <div className="study-reader-research">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={methodsLabel}
                        data-tooltip={methodsLabel}
                        aria-pressed={panel === 'procedure'}
                        onClick={() => openPanel('procedure')}
                      >
                        <研究文稿图标 />
                        <span>{methodsLabel}</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={plotLabel}
                        data-tooltip={plotLabel}
                        aria-pressed={panel === 'referenceFigures'}
                        onClick={() => openPanel('referenceFigures')}
                      >
                        <分析趋势图标 />
                        <span>{plotLabel}</span>
                      </Button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {(hasPages || paperTools) && (
            <Button
              ref={moreButton}
              variant="ghost"
              size="icon"
              aria-label={moreLabel}
              data-tooltip={more ? undefined : moreLabel}
              aria-haspopup="menu"
              aria-expanded={!!more}
              onClick={({ currentTarget }) => {
                const { bottom, left } = currentTarget.getBoundingClientRect()
                setMore({ top: bottom + 4, left, dialog: currentTarget.closest('dialog') })
              }}
            >
              <更多图标 />
            </Button>
          )}
        </div>
      </div>
      {more && (
        <SessionMenu
          key={pageTools ? 'page' : 'paper'}
          label={moreLabel}
          position={{ top: more.top, left: more.left }}
          onClose={() => setMore(undefined)}
          restoreFocus={() => moreButton.current?.focus()}
          {...(more.dialog ? { portalRoot: more.dialog } : {})}
        >
          <div
            className={'pdf-options-actions study-reader-tools' + (inDock ? '' : ' study-paper-menu')}
            onClick={(event) => {
              const item = (event.target as Element).closest('[role="menuitem"]')
              if (!item) return
              if (item.hasAttribute('data-menu-page')) {
                setMore({ ...more, page: !pageTools })
                return
              }
              setMore(undefined)
              moreButton.current?.focus()
            }}
            onKeyDown={(event) => {
              if (!inDock && ((pageTools && event.key === 'ArrowLeft') ||
                (!pageTools && event.key === 'ArrowRight' && (event.target as Element).closest('[data-menu-page]')))) {
                event.preventDefault()
                setMore({ ...more, page: !pageTools })
              } else if (event.key === 'Tab') {
                setMore(undefined)
                moreButton.current?.focus()
              }
            }}
          >
            {!pageTools ? (
              <>
                {hasPages && (
                  <>
                    <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={crop} onClick={toggleCrop}>
                      <图片文件图标 />{l('框选图表或公式', 'Capture figure or equation')}
                    </Button>
                    <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={!!showNav}
                      onClick={() => showNav ? dismiss() : openPanel('outline')}>
                      <概览图标 />{l('目录与图表', 'Contents and figures')}
                    </Button>
                  </>
                )}
                {paperTools}
                {hasPages && onApply && (
                  <>
                    <div role="separator" />
                    <Button role="menuitem" variant="ghost" size="sm" aria-pressed={panel === 'procedure'} onClick={() => openPanel('procedure')}>
                      <研究文稿图标 />{methodsLabel}
                    </Button>
                    <Button role="menuitem" variant="ghost" size="sm" aria-pressed={panel === 'referenceFigures'} onClick={() => openPanel('referenceFigures')}>
                      <分析趋势图标 />{plotLabel}
                    </Button>
                  </>
                )}
                {hasPages && (
                  <>
                    <div role="separator" />
                    <Button role="menuitem" variant="ghost" size="sm" data-menu-page="" aria-haspopup="menu">
                      <设置图标 />{l('页面工具', 'Page tools')}<返回图标 className="study-menu-next" />
                    </Button>
                  </>
                )}
              </>
            ) : (
              <>
                {!inDock && (
                  <>
                    <Button role="menuitem" variant="ghost" size="sm" data-menu-page="">
                      <返回图标 />{l('返回阅读工具', 'Back to reading tools')}
                    </Button>
                    <div role="separator" />
                  </>
                )}
                <Button role="menuitem" variant="ghost" size="sm" aria-pressed={panel === 'structure'} onClick={() => openPanel('structure')}>
                  {l('结构', 'Structure')}
                </Button>
                <Button role="menuitem" variant="ghost" size="sm" aria-pressed={panel === 'text'} onClick={() => openPanel('text')}>
                  {l('解析文本与 OCR', 'Page text and OCR')}
                </Button>
                <Button role="menuitem" variant="ghost" size="sm" aria-pressed={panel === 'translation'} onClick={() => openPanel('translation')}>
                  {l('译文', 'Translate')}
                </Button>
                <div role="separator" />
                <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={panel === 'figures'} onClick={() => openPanel('figures')}>
                  {l('图表', 'Figures')}
                </Button>
                <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={panel === 'graphics'} onClick={() => openPanel('graphics')}>
                  {l('识别本页图表', 'Detect figures on page')}
                </Button>
                <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={panel === 'references'} onClick={() => openPanel('references')}>
                  {l('参考文献', 'References')}
                </Button>
                <div role="separator" />
                <Button
                  role="menuitem"
                  variant="ghost"
                  size="sm"
                  disabled={!doc}
                  onClick={() => {
                    setZoom(1)
                    setWholePage(!wholePage)
                  }}
                >
                  {wholePage ? l('适合宽度', 'Fit width') : l('整页', 'Fit page')}
                </Button>
                <Button role="menuitem" variant="ghost" size="sm" disabled={!history.current.canBack} onClick={() => historyGo('back')}>
                  {l('上一位置', 'Back')}
                </Button>
                <Button role="menuitem" variant="ghost" size="sm" disabled={!history.current.canForward} onClick={() => historyGo('forward')}>
                  {l('下一位置', 'Forward')}
                </Button>
              </>
            )}
          </div>
        </SessionMenu>
      )}
      {search && (
        <div className="pdf-search">
          <input
            ref={searchInput}
            autoFocus
            className="control"
            value={query}
            maxLength={500}
            type="search"
            aria-label={l('查找本篇', 'Find in paper')}
            placeholder={l('查找已解析页面…', 'Search extracted pages…')}
            onChange={(e) => {
              setQuery(e.target.value)
              setSearched(false)
              setTarget(undefined)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !在组词(e)) {
                e.preventDefault()
                find(e.shiftKey ? -1 : 1)
              }
            }}
          />
          <Button size="sm" variant="ghost" disabled={!query.trim()} onClick={() => find(1)}>
            {l('查找', 'Find')}
          </Button>
          {searched && (
            <span role="status" className="hint">
              {found.length ? index + 1 + ' / ' + found.length + l(' 页', ' pages') : l('未找到', 'No matches')}
            </span>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label={l('上一命中页', 'Previous match')}
            data-tooltip={l('上一命中页', 'Previous match')}
            disabled={!searched || !found.length}
            onClick={() => find(-1)}
          >
            <上箭头图标 />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={l('下一命中页', 'Next match')}
            data-tooltip={l('下一命中页', 'Next match')}
            disabled={!searched || !found.length}
            onClick={() => find(1)}
          >
            <下箭头图标 />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={l('关闭查找', 'Close search')}
            data-tooltip={l('关闭查找', 'Close search')}
            onClick={toggleSearch}
          >
            <关闭图标 />
          </Button>
        </div>
      )}
      <div className="pdf-reader-body study-reader-body" data-paired={panelExtras}>
        {showNav && doc && (
          <div className="pdf-navigation-overlay">
            <div className="study-reader-action-row">
              {(Object.keys(panelLabels) as (keyof typeof panelLabels)[]).map((key) => (
                <Button
                  size="xs"
                  variant={panel === key ? 'secondary' : 'ghost'}
                  key={key}
                  onClick={() => openPanel(key)}
                >
                  {panelLabels[key]}
                </Button>
              ))}
              <Button
                size="icon"
                variant="ghost"
                aria-label={l('关闭目录', 'Close contents')}
                data-tooltip={l('关闭目录', 'Close contents')}
                onClick={dismiss}
              >
                <关闭图标 />
              </Button>
            </div>
            {panel === 'pages' && <PdfThumbnails doc={doc} page={current} onJump={navigation} isVisible={isVisible} />}
            {panel === 'outline' && <PdfOutline doc={doc} onJump={navigation} isVisible={isVisible} />}
            {panel === 'graphics' && (
              <StudyPageFigures
                key={current}
                doc={doc}
                page={current}
                manual={toggleCrop}
                capture={(clip) => {
                  dismiss()
                  setSelection(clip)
                }}
              />
            )}
            {(panel === 'figures' || panel === 'references') && (
              <PdfContentsNavigation
                doc={doc}
                mode={panel}
                number={matchNumber}
                onJump={navigation}
                isVisible={isVisible}
              />
            )}
          </div>
        )}
        <div
          className="pdf-reader-viewport"
          tabIndex={0}
          ref={viewport}
          role="region"
          aria-label={l('原文阅读区', 'Paper view')}
          onWheel={deferEdge ? () => settle(true) : undefined}
          onPointerDownCapture={deferEdge ? () => settle(true) : undefined}
          onScroll={scroll}
          onMouseUp={(e) => {
            if (!(e.target as Element).closest('.pdf-region-selector')) select()
          }}
          onKeyUp={(e) => {
            if (e.key === 'Shift') select()
          }}
        >
          {doc ? (
            <>
              <div style={{ height: layout.offsets[range.start] ?? 0 }} />
              {Array.from({ length: range.end - range.start + 1 }, (_, i) => {
                const n = range.start + i + 1
                const size = sizes.get(n) ?? chart.sheet
                const scale = chart.scale(size)
                if (deferEdge && n !== current && target?.page !== n && n === nextPage + 1) {
                  return <div key={n} aria-hidden="true" style={{ height: size.height * scale + (n < count ? 12 : 0) }} />
                }
                const parsed = rows.get(n)
                const ocrLayer = parsed?.origin === 'ocr' ? parsed.ocr : undefined
                return (
                  <PdfPage
                    textSource={studyTextLayer}
                    key={n}
                    page={n}
                    doc={doc}
                    scale={scale}
                    width={size.width * scale}
                    height={size.height * scale}
                    annotations={annotations.get(n) ?? blank}
                    onSize={onSize}
                    crop={crop}
                    ocr={ocrLayer}
                    onRegion={captureRegion}
                    onRegionError={setNotice}
                    onTextNavigate={textNavigate}
                    {...(region && target?.page === n ? { region } : {})}
                    query={target?.page === n ? target.quote : undefined}
                    querySequence={turn}
                    locateEvidence={target?.citation && target.page === n ? locateEvidence : undefined}
                    onLocated={locate}
                  />
                )
              })}
              {range.end < count - 1 && (
                <div style={{ height: Math.max(0, layout.total - (layout.offsets[range.end + 1] ?? 0)) }} />
              )}
            </>
          ) : !error && (pdf || paper.hasPdf) ? (
            <Loader label={l('正在打开文献', 'Opening paper')} />
          ) : (
            <article className="study-reader-fallback" style={{ fontSize: zoom + 'em' }}>
              {error && (
                <p className="caveat" role="alert">
                  {error}
                </p>
              )}
              <h2>{paper.title}</h2>
              <p className="hint">
                {[paper.authors, paper.year, paper.journal, paper.doi].filter(Boolean).join(' · ')}
              </p>
              <h3>
                {row.text
                  ? l('已提取文字', 'Extracted text')
                  : paper.abstract
                    ? l('仅摘要', 'Abstract only')
                    : l('仅题录', 'Metadata only')}
              </h3>
              <p>
                {span ? (
                  <>
                    {fallback.slice(0, span.start)}
                    <mark className="pdf-evidence-match" style={{ color: 'inherit' }}>
                      {fallback.slice(span.start, span.end)}
                    </mark>
                    {fallback.slice(span.end)}
                  </>
                ) : (
                  fallback || l('暂无可读全文。', 'Full text is unavailable.')
                )}
              </p>
            </article>
          )}
        </div>
        {panelExtras && (
          <aside className="study-reader-side">
            <Button
              size="icon"
              variant="ghost"
              aria-label={l('关闭对照区', 'Close comparison')}
              data-tooltip={l('关闭对照区', 'Close comparison')}
              onClick={dismiss}
            >
              <关闭图标 />
            </Button>
            {panel === 'procedure' && onApply ? (
              <ProcedurePanel
                inDock={inDock}
                key={paper.id}
                paper={paper}
                onJump={(p, s) => go(p, s.slice(0, 500))}
                onApply={(item) => onApply({ kind: 'method', text: item.text, page: item.page }, 'method', item)}
              />
            ) : panel === 'referenceFigures' && onApply ? (
              <ReferenceFigures
                key={paper.id}
                paper={paper}
                doc={doc}
                current={current}
                jump={(p, s) => go(p, s)}
                crop={toggleCrop}
                apply={onApply}
              />
            ) : panel === 'structure' ? (
              <StudyStructure
                key={paper.id}
                paper={paper}
                marks={marks}
                page={current}
                onClip={onClip}
                locate={(hit) => go(hit.page, hit.text.slice(0, 500), hit.rect ? Math.max(0, hit.rect[1] - 0.12) : 0)}
                edit={() => openPanel('text')}
              />
            ) : panel === 'text' ? (
              <StudyPageText
                key={current}
                row={row}
                doc={doc}
                onText={onText}
                ocr={ocr}
                onClip={onClip}
                close={dismiss}
              />
            ) : (
              <StudyTranslation
                paper={paper}
                page={current}
                marks={marks}
                ask={ask}
                onClip={onClip}
                locate={(n, q) => go(n, q)}
              />
            )}
          </aside>
        )}
        {selection && (
          <ClipBar
            key={selection.page + ':' + selection.text + ':' + selection.rects?.[0]?.join('/')}
            paper={paper}
            inDock={inDock}
            clip={selection}
            apply={onApply}
            onImageQuestion={onImageQuestion}
            onFormulaCode={onFormulaCode}
            onExcerpt={onExcerpt}
            send={onClip}
            close={closeSelection}
          />
        )}
      </div>
      {showStatus && <div className="study-reader-status">
        <span>{currentTitle}</span>
        {crop ? (
          <Button variant="text" size="sm" onClick={toggleCrop}>
            {inDock ? l('拖动框选图表 · 取消', 'Drag over a figure · Cancel')
              : l('拖动框选图表或公式 · 取消', 'Drag over a figure or equation · Cancel')}
          </Button>
        ) : notice ? (
          <span role="status">{notice}</span>
        ) : citation && target?.citation && target.page === current ? (
          <span
            role="status"
            data-citation={['table', 'figure-body', 'table-body'].includes(citation) ? 'found' : citation}
            data-citation-kind={citation === 'found' ? 'passage' : citation}
          >
            {visual ? visualName(visual) + ' · ' : ''}
            {match?.detail === 'panel'
              ? l('已定位子图', 'Panel highlighted')
              : match?.detail === 'row'
                ? l('已定位目标行', 'Row highlighted')
                : visual?.panel && region
                  ? l('仅定位到整图', 'Full figure only')
                  : visual?.row && region
                    ? l('仅定位到表体', 'Table only')
                    : citationStatus(citation)}
            {region && row.origin === 'ocr' && l(' · 核对扫描原图', ' · Check scan')}
            {visual?.kind === 'figure' &&
              target.page !== visual.page &&
              region &&
              l(' · 图注见第 ' + visual.page + ' 页', ' · Caption on p. ' + visual.page)}
            {parts.length > 1 && partIndex >= 0 && verified && (
              <span className="study-table-steps" role="group" aria-label={l('跨页表格','Table pages')}>
                <Button variant="text" size="xs" disabled={partIndex === 0} onClick={() => switchPart(-1)}>
                  {l('上一段', 'Previous')}
                </Button>
                {partIndex + 1}/{parts.length}
                <Button
                  variant="text"
                  size="xs"
                  disabled={partIndex === parts.length - 1}
                  onClick={() => switchPart(1)}
                >
                  {l('下一段', 'Next')}
                </Button>
              </span>
            )}
          </span>
        ) : (
          hasPages && (
            <Button variant="text" size="xs" onClick={() => openPanel('text')}>
              {row.origin === 'ocr'
                ? l('OCR · 核对原图', 'OCR · Check original')
                : row.origin === 'edited'
                  ? l('已校正', 'Edited')
                  : row.text
                    ? l('原生文本', 'Native text')
                    : doc
                      ? l('无文字 · 识别当前页', 'No text · Run OCR')
                      : l('查看材料', 'View material')}
            </Button>
          )
        )}
      </div>}
    </section>
  )
}
