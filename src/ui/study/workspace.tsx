import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { AnalysisTransfer, AnalysisEvidence, type Transfer } from './method.js'
import { pageUpgrade, updatedVersion, UpgradePreview, type ReparsePreview } from './reparse.js'
import { useResearch } from './research-store.js'
import type { ResearchTab } from './research.js'
import type { PdfRect } from '../../protocol/pdf-reading.js'
import type { QuestionSeed } from './selection-question.js'
import { glossaryPrompt } from './glossary.js'
import { Citations } from './citations.js'
import { Discover, type DiscoverySource } from './discover.js'
import type {
  DockProject,
  DockRequest,
  DockResult,
  LiteratureCatalogEntry,
  LiteratureOpen,
  LiteratureTarget,
} from '../../protocol/literature-window.js'
import { Button, Loader } from '../primitives.js'
import {
  关闭图标,
  对话图标,
  返回图标,
  侧栏图标,
  笔记本文件图标,
  文本文件图标,
  分支图标,
  下载图标,
} from '../icons.js'
import { sendDockBytes } from '../../protocol/dock-bytes.js'
import { studyActivity } from './analysis-yield.js'
import { decodePdfBytes } from '../pdf-bytes.js'
import { importReferences } from './duplicates.js'
import { commonPaper, type StudyDoc } from './workspace-helpers.js'
import { x, message, Modal, coverage, goLabel, kindLabel } from './common.js'
import { StudyCollection, EditPaper, Notebook, useLibraryBrowser } from './collection.js'
import { StudySidebar, ResearchGuide, useLibraryIndex, studyViewLabel, type View } from './navigation.js'
import { DiscussionTools } from './discussion-tools.js'
import { AnswerRoute, type Destination, type AnswerDraft } from './discussion-results.js'
import type { StudyLayoutAction } from '../session-layout.js'
import { StudyLayout } from './layout.js'
import { PaperTabs } from './paper-tabs.js'
import { EmptyStudyDiscussion, StudyDiscussion, useStudyAI } from './assistant.js'
import { catalogRow, pageCount } from './catalog.js'
import { useContent } from './use-content.js'
import { applyDockChange, readDockDocument, readDirectory, readOne, writeRecords, downloadText, type Directory } from './storage.js'
import { referenceText } from './reference-files.js'
import { buildMaterials, emptyPaper, indexText, studyBibliography } from './model.js'
import type { StudyPaper, StudyClip, StudyMark, StudyReaderProps, StudyVisual } from './types.js'

const Screen = lazy(() => import('./screen.js').then((m) => ({ default: m.StudyScreen })))
const MindMap = lazy(() => import('./mindmap.js').then((m) => ({ default: m.StudyMindMap })))
const Reader = lazy(() => import('./reader.js').then((m) => ({ default: m.StudyReader })))
const Synthesis = lazy(() => import('./synthesis.js').then((m) => ({ default: m.StudySynthesis })))
const Corpus = lazy(() => import('./corpus.js'))
const Research = lazy(() => import('./research.js').then((m) => ({ default: m.Research })))
type Nav = {
  active: string
  pages: Record<string, number>
  tabs: string[]
  topics: string[]
  projectTopics?: Record<string, string>
  topic: string
}
function savedNav(): Nav {
  const initial = { active: '', tabs: [], pages: {}, topics: [], topic: '' }
  try {
    return { ...initial, ...JSON.parse(localStorage.getItem('study.navigation') ?? '{}') }
  } catch {
    return initial
  }
}
const loading = () => <Loader label={x('正在打开…', 'Opening…')} />
type Job = { abort: AbortController; label: string; paused: boolean }
const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))
export function StudyWorkspace() {
  const [ready, setReady] = useState<Directory>()
  const [err, error] = useState('')
  const activity = useMemo(studyActivity, [])
  useEffect(() => {
    document.title = x('DAWN Science · 文献', 'DAWN Science · Literature')
    const controller = new AbortController()
    const off = window.literature?.onAnalysisBusy?.(activity.update)
    void readDirectory(controller.signal, activity.active, setReady).catch((e) => {
      if (!controller.signal.aborted) error(message(e))
    })
    return () => {
      controller.abort()
      off?.()
    }
  }, [activity])
  return err ? <p role="alert">{err}</p> : ready ? <Desk initial={ready} activity={activity} /> : loading()
}

function Desk({ initial, activity }: { initial: Directory; activity: ReturnType<typeof studyActivity> }) {
  const active = activity.active
  const [rows, list] = useState(initial.papers)
  const catalog = useRef(rows)
  const [owners, setOwners] = useState(initial.owners)
  const ownerIndex = useRef(initial.owners)
  const updateMarks = (change: (rows: Directory['owners']) => Directory['owners']) => {
    ownerIndex.current = change(ownerIndex.current)
    setOwners(ownerIndex.current)
  }
  const received = useRef(initial)
  const indexing = initial.papers.length + initial.owners.length < initial.total || received.current !== initial
  const indexingRef = useRef(indexing)
  useEffect(() => {
    // Keep edits to already visible rows as subsequent directory pages arrive.
    const before = received.current
    if (before !== initial) {
      received.current = initial
      catalog.current = [...catalog.current, ...initial.papers.slice(before.papers.length)]
      list(catalog.current)
      updateMarks((prev) => [...prev, ...initial.owners.slice(before.owners.length)])
    }
    indexingRef.current = initial.papers.length + initial.owners.length < initial.total
  }, [initial])
  const [nav, navigate] = useState(savedNav)
  const projectTopics = useRef<Record<string, string>>(nav.projectTopics ?? {})
  // Per-window provenance, separate from reusable library topics and persisted navigation.
  const origins = useRef(new Map<string, string>())
  const [view, show] = useState<View>('library')
  const [alongside, showCollection] = useState(false)
  const splitLibrary = view === 'read' && alongside
  const research = useResearch()
  const [tab, switchTab] = useState<ResearchTab>('search')
  const [digestSession] = useState<import('./distill-desk.js').DigestSession>(() => ({}))
  const [corpus, showCorpus] = useState(false)
  const [records, showRecords] = useState(false)
  const [anchor, setAnchor] = useState('')
  const [back, previous] = useState<View>('library')
  const [filter, setFilter] = useState('all'),
    [query, search] = useState('')
  const [selected, select] = useState<string[]>([])
  const [focus, setFocus] = useState('')
  const [discussionId, highlight] = useState('')
  const [scopeRevision, changeScope] = useState(0)
  const libraryBrowser = useLibraryBrowser(scopeRevision, nav.topic, filter)
  const libraryIndex = useLibraryIndex(rows, owners, nav.pages, filter)
  const [cursor, locate] = useState<NonNullable<StudyReaderProps['focus']> & { sourceKey?: string }>()
  const [side, split] = useState<{ id: string; page: number }>()
  const [readerPanel, panel] = useState<'notes' | 'comparisonNotes' | 'summary'>()
  const [mapping, map] = useState(false)
  // A late translation is still saved to its source, but must not open a
  // notebook over a different paper or a new comparison.
  const readingRevision = useRef(0)
  useEffect(() => {
    readingRevision.current++
  }, [view, nav.active, side?.id, mapping])
  const [comparePaper, chooseComparison] = useState(false)
  const [proposal, proposeAnswer] = useState<{
    view: View; topic: string; selection: string[]; draft: AnswerDraft
  }>()
  const [toolsSlot, mountTools] = useState<HTMLDivElement | null>(null)
  const tool = view === 'extract' || view === 'review' || view === 'explore' ? view : undefined
  const [collapsed, collapse] = useState({ library: true, read: false, extract: false, review: false, explore: false })
  const railHidden = collapsed[view]
  const expandReader = () => collapse(prev => prev.read ? { ...prev, read: false } : prev)
  const [seed, selectQuote] = useState<QuestionSeed>()
  const [pendingTopic, topicInput] = useState<string>()
  const [discovery, discover] = useState<DiscoverySource>()
  const lastSource = useRef<DiscoverySource>('OpenAlex')
  const [citations, linkPapers] = useState<StudyPaper>()
  const [doi, prepare] = useState('')
  const [screen, screening] = useState(false)
  const [guide, showGuide] = useState(false)
  const [group, discuss] = useState(false)
  const [preview, propose] = useState<ReparsePreview & { source: StudyPaper; summary: StudyPaper }>()
  const [metadata, edit] = useState<StudyPaper>()
  const [target, to] = useState<LiteratureTarget | null>(null)
  const [handoff, stage] = useState<Transfer>()
  const [status, notify] = useState(''),
    [problems, problem] = useState<string[]>([])
  const [busy, setBusy] = useState<{ label: string; paused: boolean }>()
  const [drag, dragging] = useState(false)
  const [returnMark, restore] = useState<StudyMark>()
  const ai = useStudyAI(railHidden)
  // An unaccepted transfer belongs to exactly one topic, selection and destination.
  const previewActive = proposal && proposal.view === view && proposal.topic === nav.topic &&
    proposal.selection === selected && (view !== 'explore' || tab === 'questions')
  useEffect(() => {
    if (proposal && !previewActive) proposeAnswer(undefined)
  }, [proposal, previewActive])
  const processing = useRef<Job | null>(null)
  const dockProject = useRef<string | undefined>(undefined)
  // A single waiting transfer preserves successive explicit project opens
  // while keeping the budget bounded even during a long, paused import.
  const waiting = useRef<LiteratureOpen | null>(null)
  const input = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null),
    attach = useRef('')
  const notebook = (view === 'library' || splitLibrary) && filter === 'notes'
  const demand = useMemo(() => {
    const ids = new Set<string>()
    if (view === 'read') {
      if (nav.active) ids.add(nav.active)
      if (side) ids.add(side.id)
    }
    if (screen) for (const id of selected) ids.add(id)
    if (citations) ids.add(citations.id)
    if (view === 'extract' || view === 'review' || (view === 'explore' && tab === 'terms') || notebook) {
      const selection = new Set(selected)
      const annotated = notebook ? new Set(owners.map((o) => o.paperId)) : undefined
      for (const row of rows) {
        if (row.archived || (nav.topic && !row.topics?.includes(nav.topic))) continue
        if (
          annotated
            ? annotated.has(row.id)
            : selected.length
              ? selection.has(row.id)
              : row.decisions?.findLast((d) => d.topic === nav.topic)?.status !== 'exclude'
        )
          ids.add(row.id)
      }
    }
    if (view === 'explore' && tab === 'questions') {
      for (const q of research.state?.questions ?? []) {
        if (q.topic === nav.topic) for (const note of q.evidence) ids.add(note.paperId)
      }
    }
    return ids
  }, [view, nav.active, nav.topic, selected, side?.id, rows, owners, screen, citations, notebook, research.state, tab])
  const needMarks =
    view === 'read' || view === 'extract' || view === 'review' || (view === 'explore' && tab === 'terms') || notebook
  const content = useContent(rows, owners, demand, needMarks, active, view !== 'explore' || tab !== 'terms')
  const { papers, marks } = content
  const waitingForText = !!content.loading
  const visible = useMemo(() => papers.filter((p) => !p.archived), [papers])
  const ordered = useMemo(
    () => (nav.topic ? visible.filter((p) => p.topics?.includes(nav.topic)) : visible),
    [visible, nav.topic],
  )
  const chosen = useMemo(() => {
    const ids = new Set(selected)
    return ordered.filter((p) => ids.has(p.id))
  }, [selected, ordered])
  const pool = useMemo(
    () =>
      selected.length
        ? chosen
        : ordered.filter((p) => p.decisions?.findLast((d) => d.topic === nav.topic)?.status !== 'exclude'),
    [chosen, ordered, selected.length, nav.topic],
  )
  const poolIds = useMemo(() => new Set(pool.map((p) => p.id)), [pool])
  const main = papers.find((p) => p.id === nav.active)
  const second = side ? papers.find((p) => p.id === side.id) : undefined
  const forReader = useMemo(() => marks.filter((m) => m.paperId === main?.id), [marks, main?.id])
  const forComparison = useMemo(() => second ? marks.filter((m) => m.paperId === second.id) : [], [marks, second?.id])
  const chronological = nav.tabs.map((id) => papers.find((p) => p.id === id)).filter((p): p is StudyPaper => !!p)
  const viewerOpen = view === 'read' && !!main
  // Only the displayed documents require eager hydration. Group questions
  // visit the remaining catalog rows on submission with a bounded excerpt count.
  const keepReader = waitingForText && !group && !side && !!main && !main.deferred &&
    owners.filter(m => m.paperId === main.id).length === forReader.length
  const page = nav.pages[nav.active] ?? 1
  const handleError = (e: unknown) => problem((prev) => [...prev, message(e)])
  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => notify(''), 4500)
      return () => clearTimeout(timer)
    }
  }, [status])
  useEffect(() => {
    try {
      localStorage.setItem('study.navigation', JSON.stringify(nav))
    } catch (e) {
      handleError(e)
    }
  }, [nav])
  const put = (rows: StudyPaper[]) => {
    const ids = new Set(rows.map((p) => p.id))
    const summaries = rows.map(catalogRow)
    if (rows.length === 1 && summaries[0] !== rows[0] && demand.has(rows[0]!.id))
      content.rememberPaper(summaries[0]!, rows[0]!)
    catalog.current = [...summaries, ...catalog.current.filter((p) => !ids.has(p.id))]
    list(catalog.current)
  }
  function addToTopic(topic: string) {
    const changes = chosen
      .filter((p) => !p.topics?.includes(topic))
      .map((p) => ({ ...p, topics: [...(p.topics ?? []), topic], modified: Date.now() }))
    if (!changes.length) return
    put(changes)
    void writeRecords(changes.map((p) => ['papers', p.id, p])).catch(handleError)
  }
  function changed(id: string) {
    window.literature?.dockChanged?.(id)
  }
  function update(p: StudyPaper) {
    const row = { ...p, modified: Date.now() }
    put([row])
    void writeRecords([['papers', row.id, row]]).then(() => changed(row.id)).catch(handleError)
  }
  function publishMark(m: StudyMark, remove = false) {
    const owner = { id: m.id, paperId: m.paperId }
    if (!remove) content.rememberMark(owner, m)
    updateMarks((prev) => [...(remove ? [] : [owner]), ...prev.filter((item) => item.id !== m.id)])
  }
  function editMark(m: StudyMark, remove = false) {
    publishMark(m, remove)
    restore(remove ? m : undefined)
    void writeRecords([['marks', m.id, remove ? null : m]]).then(() => changed(m.paperId)).catch(handleError)
  }
  function remember(paperId: string, clip: StudyClip) {
    editMark({ ...clip, id: crypto.randomUUID(), createdAt: Date.now(), paperId })
    notify(x('已保存到摘录与笔记', 'Saved to notebook'))
  }
  const pendingPage = useRef<{
    id: string
    n: number | undefined
    text: string | undefined
    sourceKey: string | undefined
    visual: StudyVisual | undefined
    region: PdfRect | undefined
  } | null>(null)
  useEffect(() => {
    const page = pendingPage.current
    if (page && (!indexing || rows.some((p) => p.id === page.id))) {
      open(page.id, page.n, page.text, page.sourceKey, page.visual, page.region)
    }
  }, [indexing, rows])
  function open(id: string, n?: number, text?: string, sourceKey?: string, visual?: StudyVisual, region?: PdfRect) {
    pendingPage.current = null
    map(false)
    // Following evidence changes the PDF, not the ongoing multi-paper conversation.
    const keepGroup = group && (selected.includes(id) || side?.id === id)
    if (!sourceKey && !keepGroup) discuss(false)
    const paper = catalog.current.find((p) => p.id === id)
    if (!paper) {
      if (indexingRef.current) {
        pendingPage.current = { id, n, text, sourceKey, visual, region }
        return
      }
      notify(x('本地库中未找到该版本', 'Version unavailable in this library'))
      return
    }
    const next = Math.max(1, Math.min(n ?? nav.pages[id] ?? 1, pageCount(paper) || 1))
    if (view !== 'read') previous(view)
    if ((view === 'library' && !railHidden) || sourceKey) expandReader()
    if (view !== 'read' || sourceKey || nav.active !== id) panel(undefined)
    navigate((v) => ({
      ...v,
      active: id,
      tabs: v.tabs.includes(id) ? v.tabs : [...v.tabs, id],
      pages: { ...v.pages, [id]: next },
    }))
    if (nav.active !== id) {
      split((sourceKey || keepGroup) && side?.id === id && main ? { id: main.id, page } : undefined)
      selectQuote(undefined)
    }
    if (!nav.pages[id] && !paper.progress) update({ ...paper, progress: 'reading' })
    locate({
      page: next,
      text: text ?? '',
      serial: performance.now(),
      ...(sourceKey ? { citation: true, sourceKey } : {}),
      ...(visual ? { visual } : {}),
      ...(region ? { region } : {}),
    })
    setFocus(id)
    show('read')
  }
  function compare(ids: string[]) {
    if (!ids[0] || !ids[1]) return
    open(ids[0])
    split({ id: ids[1], page: nav.pages[ids[1]] ?? 1 })
    collapse(prev => ({ ...prev, read: true }))
  }
  function leave(id: string) {
    const tabs = nav.tabs.filter((key) => key !== id)
    if (nav.active === id) {
      map(false)
      split(undefined)
      panel(undefined)
      selectQuote(undefined)
      locate(undefined)
      if (!tabs.length) show('library')
    }
    navigate((v) => ({ ...v, tabs, active: v.active === id ? (tabs.at(-1) ?? '') : v.active }))
  }
  function setScope(value: string, topic = '') {
    navigate((v) => ({ ...v, topic }))
    setFilter(value)
    changeScope((revision) => revision + 1)
    search('')
    select([])
    if (!splitLibrary) show('library')
  }
  function go(next: View) {
    if (next === 'read' && view !== 'read') {
      if (!railHidden) expandReader()
      previous(view)
      map(false)
      panel(undefined)
      const selectedPaper = group && chosen.length > 1 && !selected.includes(discussionId)
        ? chosen.find(p => p.hasPdf)?.id ?? chosen[0]!.id : discussionId
      const id = tool ? conversation?.id : selectedPaper
      if (id && id !== main?.id) {
        open(id)
        return
      }
    }
    if (next === 'read' && !main) {
      const paper = ordered.find((p) => p.id === focus) ?? ordered[0]
      if (paper) open(paper.id)
      else upload()
      return
    }
    if (view === 'read') highlight(nav.active)
    if (view === 'library' && next !== 'library' && discussionId) setFocus(discussionId)
    show(next)
  }
  function arrange(action: StudyLayoutAction) {
    if (action === 'reset') {
      showCollection(false)
      collapse(prev => ({ ...prev, library: true, read: false }))
      if (!main) show('library')
      return
    }
    if (action === 'discussion') {
      collapse(prev => ({ ...prev, [view]: !prev[view] }))
      return
    }
    if (action === 'reader' && view === 'read') {
      showCollection(false)
      go('library')
      collapse(prev => ({ ...prev, library: railHidden }))
      return
    }
    if (action === 'library' && view === 'read') {
      showCollection(!alongside)
      return
    }
    // Keep either a collection or a reader visible, including for an empty library.
    showCollection(action === 'both' || action === 'reader')
    if (view === 'library') {
      const current = papers.find(p => p.id === discussionId) ?? main ?? ordered[0]
      if (current) open(current.id)
      else { previous('library'); show('read') }
    }
    collapse(prev => ({ ...prev, read: action === 'focus' || (action !== 'both' && railHidden) }))
  }
  function upload(directory = false, id = '') {
    attach.current = id
    const el = (directory ? folder : input).current!
    el.multiple = !id
    el.accept = id ? '.pdf' : '.pdf,.bib,.bibtex,.ris,.json,.xml,.enw,.nbib,.ciw,.txt'
    if (directory) el.setAttribute('webkitdirectory', '')
    el.click()
  }
  async function runJob(action: (tick: (part: string, firstProjectPaper?: boolean) => Promise<void>, signal: AbortSignal) => Promise<void>, dockId?: string) {
    if (processing.current) {
      if (dockId) throw Error(x('请等待文献窗口当前任务结束后重试', 'Wait for the active import'))
      notify(x('请等待当前解析结束后重试', 'Wait for the active import'))
      return
    }
    const job: Job = { abort: new AbortController(), label: '', paused: false }
    const signal = job.abort.signal
    processing.current = job
    dockProject.current = dockId
    const yieldPage = activity.job(signal)
    let lastProgress = -Infinity
    const tick = async (label: string, firstProjectPaper = false) => {
      job.label = label
      // Avoid repainting the entire hidden library for every page. A promoted
      // window still gets progress, and pause/stop act on the job itself.
      if (!dockId || performance.now() - lastProgress >= 150) {
        lastProgress = performance.now()
        setBusy({ label, paused: job.paused })
      }
      await yieldPage(firstProjectPaper)
      while (job.paused && !signal.aborted) await wait(120)
      signal.throwIfAborted()
    }
    try {
      // Deduplication needs a complete directory. A queued project transfer
      // keeps its place while an older library finishes indexing.
      while (indexingRef.current) {
        await tick(x('正在准备文献目录…', 'Preparing directory…'))
        await wait(100)
      }
      signal.throwIfAborted()
      await action(tick, signal)
    } catch (e) {
      if (dockId) throw e
      if (signal.aborted) notify(x('已停止，已保存完成的内容', 'Stopped, completed items retained'))
      else handleError(e)
    } finally {
      processing.current = null
      dockProject.current = undefined
      setBusy(undefined)
      const next = waiting.current
      waiting.current = null
      if (next) {
        try {
          onOpen.current(next)
        } catch (e) {
          handleError(e)
        }
      }
    }
  }
  async function projectFile(id: string, name: string, signal: AbortSignal) {
    const parts: Uint8Array<ArrayBuffer>[] = []
    for (;;) {
      signal.throwIfAborted()
      const { data, end } = await window.literature!.readProject(id)
      signal.throwIfAborted()
      parts.push(decodePdfBytes(data))
      if (end) return new File(parts, name, { type: 'application/pdf' })
    }
  }
  function ingest(
    files: (File | { name: string })[],
    link = '',
    n?: number,
    incoming?: { origin: string | undefined; project?: { group: string; key: string; id: string; dock: boolean } },
  ) {
    const choices = files.filter((f) => /\.(pdf|bib|bibtex|ris|json|xml|enw|nbib|ciw|txt)$/i.test(f.name))
    if (!choices.length) {
      notify(x('请选择 PDF 或题录文件（BibTeX、RIS、JSON、EndNote、PubMed、WoS）', 'Choose a PDF or a bibliography (BibTeX, RIS, JSON, EndNote, PubMed, WoS)'))
      return
    }
    const project = incoming?.project
    const topic = incoming ? (project?.group ?? '') : nav.topic
    const release = () => { if (project) window.literature?.cancelProject(project.id) }
    const incomingIds = new Set<string>()
    const failures: string[] = []
    return runJob(async (tick, signal) => {
      if (project) signal.addEventListener('abort', release, { once: true })
      const { prepareImport } = await import('./parse.js')
      // Open the first usable paper immediately. Completing a long batch must
      // not navigate a second time or reset the reader's page, selection or topic.
      let firstSelection: string[] | undefined
      const include = (id: string) => {
        if (!firstSelection && !project?.dock) setFocus(id)
        if (!incoming) {
          if (choices.length === 1) open(id, n)
          return
        }
        if (incoming.origin && (!project?.dock || !origins.current.has(id))) origins.current.set(id, incoming.origin)
        if (project && !incomingIds.size) {
          projectTopics.current = { ...projectTopics.current, [project.key]: topic }
          const groups = projectTopics.current
          navigate((v) => ({
            ...v,
            projectTopics: groups,
            topics: v.topics.includes(topic) ? v.topics : [...v.topics, topic],
          }))
        }
        incomingIds.add(id)
        if (project?.dock) return
        if (project && choices.length > 1 && !firstSelection) {
          firstSelection = [id]
          navigate(v => ({ ...v, topic }))
          setFilter('all')
          search('')
          select(firstSelection)
          split(undefined)
          selectQuote(undefined)
          open(id, n)
        }
      }
      let count = 0,
        skipped = 0
      for (const [i, choice] of choices.entries()) {
        const title = i + 1 + ' / ' + choices.length + ' · ' + choice.name
        await tick(title)
        // A transfer error terminates this batch. A parsing error applies to
        // one file only and must not prevent the next one from being read.
        const file = choice instanceof File ? choice : await projectFile(project!.id, choice.name, signal)
        try {
          const topicRow = (p: StudyPaper) => (topic ? { ...p, topics: [...new Set([...(p.topics ?? []), topic])] } : p)
          if (!/\.pdf$/i.test(file.name)) {
            if (file.size > 8_000_000) throw Error('Bibliography > 8 MB')
            const list = studyBibliography(await referenceText(file))
            signal.throwIfAborted()
            const { rows: records, reused } = importReferences(catalog.current, list.map(topicRow))
            await writeRecords(records.map((p) => ['papers', p.id, p]))
            put(records)
            count += list.length - reused
            skipped += reused
            setFocus(records[0]!.id)
            continue
          }
          const { hash, parse } = await prepareImport(file, signal)
          signal.throwIfAborted()
          const old = catalog.current.find((p) => p.fingerprint === hash)
          if (old) {
            if (link && link !== old.id)
              throw Error(x('已有同版 PDF，请核对原题录', 'PDF already linked to another record'))
            const restored = topicRow({ ...old, archived: false })
            if (project?.dock) {
              if (old.archived || !old.topics?.includes(topic)) {
                await writeRecords([['papers', old.id, restored]])
                if (catalog.current.find((p) => p.id === old.id) === old) put([restored])
              }
            } else update(restored)
            skipped++
            include(old.id)
            continue
          }
          const foreground = !!project && incomingIds.size === 0
          const parsed = await parse((part) => tick(title + ' · ' + part, foreground))
          signal.throwIfAborted()
          const existing = link ? catalog.current.find((p) => p.id === link) : undefined
          if (link && (!existing || existing.hasPdf)) throw Error(x('附件目标已变更', 'Reference changed'))
          const record = topicRow(existing ? commonPaper(existing, parsed) : parsed)
          await writeRecords([
            ['files', record.id, file],
            ['papers', record.id, record],
          ])
          put([record])
          count++
          include(record.id)
        } catch (error) {
          signal.throwIfAborted()
          const failure = choice.name + ' · ' + message(error)
          if (project?.dock) failures.push(failure)
          else handleError(failure)
        }
      }
      if (project?.dock) {
        if (!incomingIds.size) throw Error(failures[0] || x('未能解析文献', 'No papers could be parsed'))
        if (failures.length) problem((prev) => [...prev, ...failures])
        return
      }
      if (firstSelection && incomingIds.size > 1) {
        const ids = [...incomingIds]
        navigate(v => ({ ...v, tabs: [...new Set([...v.tabs, ...ids.slice(1)])] }))
        select(previous => previous === firstSelection ? ids : previous)
      } else if (!firstSelection && incomingIds.size) {
        const ids = [...incomingIds]
        navigate((v) => ({ ...v, topic, tabs: [...new Set([...v.tabs, ...ids])] }))
        search('')
        setFilter('all')
        select(ids)
        split(undefined)
        selectQuote(undefined)
        open(ids[0]!, n)
      }
      if (count + skipped)
        notify(x('已导入 ' + count + ' 篇，复用 ' + skipped + ' 篇', 'Imported ' + count + ' · reused ' + skipped))
    }, project?.dock ? project.id : undefined).finally(release).then(() => [...incomingIds])
  }
  function receiveCatalog(rows: LiteratureCatalogEntry[]) {
    discover(undefined)
    prepare('')
    const topic = nav.topic
    void runJob(async (tick, signal) => {
      const { parsePDF, fingerprint } = await import('./parse.js')
      let count = 0
      const references: StudyPaper[] = []
      for (const [i, row] of rows.entries()) {
        const name = i + 1 + ' / ' + rows.length + '  ' + row.title.slice(0, 65)
        if (row.pdf || i % 40 === 0) await tick(name)
        signal.throwIfAborted()
        const meta: StudyPaper = {
          ...emptyPaper(crypto.randomUUID(), row.title),
          authors: row.authors.join(', '),
          doi: row.doi ?? '',
          year: String(row.year ?? ''),
          abstract: row.abstract ?? '',
          journal: row.journal ?? '',
          tags: [...new Set([...row.tags, row.library].filter(Boolean))],
          topics: topic ? [topic] : [],
        }
        if (!row.pdf) {
          references.push(meta)
          continue
        }
        try {
          const data = await window.literature!.attachment(row.id)
          const blob = new Blob([new Uint8Array(data)], { type: 'application/pdf' })
          const key = await fingerprint(blob)
          const old = catalog.current.find((p) => p.fingerprint === key)
          if (old) {
            update({ ...old, archived: false, topics: [...new Set([...(old.topics ?? []), ...(meta.topics ?? [])])] })
            count++
            continue
          }
          const parsed = await parsePDF(blob, key, row.title, (part) => tick(name + ' · ' + part), signal)
          signal.throwIfAborted()
          const record = commonPaper({ ...meta, id: key }, parsed)
          await writeRecords([
            ['papers', key, record],
            ['files', key, blob],
          ])
          put([record])
          count++
        } catch (e) {
          signal.throwIfAborted()
          handleError(row.title + ' · ' + message(e))
        }
      }
      const { rows: imported, reused } = importReferences(catalog.current, references)
      await writeRecords(imported.map((item) => ['papers', item.id, item]))
      put(imported)
      search('')
      setFilter('all')
      show('library')
      notify(
        x('已收录', 'Added') +
          ' · ' +
          (count + references.length - reused) +
          (reused ? x('，复用题录 ', ', references reused ') + reused : ''),
      )
    })
  }
  function reparse(id: string, restore: boolean) {
    void runJob(async (tick, signal) => {
      const current = catalog.current.find((p) => p.id === id)
      const paper = await readOne('papers', id)
      if (!paper || !current) return
      if (restore && paper.priorLayout) {
        propose({ ...pageUpgrade(paper, paper.priorLayout, true), source: paper, summary: current })
        return
      }
      const blob = await readOne('files', id)
      if (!blob) throw Error(x('找不到附件', 'Missing PDF'))
      const { parsePDF, fingerprint } = await import('./parse.js')
      const key = await fingerprint(blob)
      if (paper.fingerprint && paper.fingerprint !== key)
        throw Error(x('PDF 版本不一致，未替换解析', 'Different PDF version. No changes applied.'))
      const parsed = await parsePDF(blob, key, paper.title, tick, signal)
      signal.throwIfAborted()
      const summary = catalog.current.find((p) => p.id === id)
      const latest = await readOne('papers', id)
      if (summary && latest) propose({ ...pageUpgrade(latest, parsed.pages, false, parsed), source: latest, summary })
    })
  }
  function ocr(id: string) {
    void runJob(async (tick, signal) => {
      const paper = await readOne('papers', id)
      const blob = await readOne('files', id)
      if (!paper || !blob) throw Error('PDF unavailable')
      const { recogniseBlankPages } = await import('./parse.js')
      await recogniseBlankPages(
        blob,
        paper,
        (part) => tick('OCR · ' + part),
        signal,
        async (pg) => {
          const original = await readOne('papers', id)
          if (!original) throw Error('Paper unavailable')
          if (original.pages[pg.page - 1]?.origin !== 'native') return
          const next = indexText(original, pg.page, pg.text, 'ocr', pg.ocr)
          put([next])
          await writeRecords([['papers', id, next]])
          changed(id)
        },
      )
      notify(x('本机识别已完成', 'Local OCR complete'))
    })
  }
  function importProject({ projectPapers: { label, key, files, id }, origin }: DockProject, dock: boolean) {
    const base = x('项目 · ', 'Project · ') + label
    const existing = projectTopics.current[key]
    const used = new Set([...nav.topics, ...Object.values(projectTopics.current)])
    let group = existing ?? base
    for (let n = 2; !existing && used.has(group); n++) group = base + ' (' + n + ')'
    return ingest(files, '', undefined, { origin, project: { group, key, id, dock } })
  }
  const onDock = useRef<(request: DockRequest) => Promise<DockResult>>(async () => {})
  onDock.current = async (request) => {
    if (request.op === 'project') return importProject(request.source, true)
    if (request.op === 'read') return readDockDocument(request.paperId, request.omitMarks ? undefined : ownerIndex.current, request.textOnly)
    const updated = await applyDockChange(request)
    if (request.op === 'save') publishMark(request.mark)
    else if (updated) put([updated])
  }
  useEffect(() => {
    if (indexing) return
    return window.literature?.onDock?.(
      async (request, accept) => sendDockBytes(await onDock.current(request), accept),
      (id) => { if (dockProject.current === id) processing.current?.abort.abort() },
    )
  }, [indexing])
  const onOpen = useRef<(item: LiteratureOpen) => void>(() => {})
  onOpen.current = (item) => {
    if (processing.current && (item.base64 || item.projectPapers)) {
      if (waiting.current) {
        if (item.projectPapers) window.literature?.cancelProject(item.projectPapers.id)
        handleError(x('已有文献在排队，请稍后重新打开。', 'A transfer is already queued. Try again later.'))
      } else {
        waiting.current = item
        notify(x('已排队，当前任务结束后打开文献。', 'Queued until the active task finishes.'))
      }
      return
    }
    if (item.projectPapers) {
      void importProject({ projectPapers: item.projectPapers, origin: item.origin }, false)
    } else if (item.base64) {
      const filename = (item.path ?? '').split(/[/\\]/).pop() || 'paper.pdf'
      ingest(
        [
          new File([decodePdfBytes(item.base64)], /\.pdf$/i.test(filename) ? filename : filename + '.pdf', {
            type: 'application/pdf',
          }),
        ],
        '',
        item.page,
        { origin: item.origin },
      )
    } else if (item.paperId) {
      if (item.origin && !origins.current.has(item.paperId)) origins.current.set(item.paperId, item.origin)
      open(item.paperId, item.page)
    }
  }
  useEffect(() => {
    const unbind = window.literature?.onOpen((item) => {
      try {
        onOpen.current(item)
      } catch (e) {
        handleError(e)
      }
    })
    const drop = window.literature?.onTarget(to)
    return () => {
      unbind?.()
      drop?.()
      if (waiting.current?.projectPapers) window.literature?.cancelProject(waiting.current.projectPapers.id)
      waiting.current = null
      processing.current?.abort.abort()
    }
  }, [])
  function targetFor(id: string) {
    const origin = origins.current.get(id)
    return origin && origin !== target?.origin ? null : target
  }
  function hand(id: string, page: number, text: string, kind: 'pin' | 'quote', image?: string, plan?: Transfer['plan']) {
    const paper = catalog.current.find((p) => p.id === id)
    if (!paper) return
    stage({
      target: targetFor(id),
      ...(plan && { plan }),
      reference: { title: paper.title, page, paperId: id, text, kind, ...(image ? { image } : {}) },
    })
  }
  function routeAnswer(to: Destination, draft: AnswerDraft) {
    const { source, cited, answer } = draft
    const note = x('AI 解读 · 待核', 'AI interpretation · unverified') + '\n' + answer
    if (to === 'pin' || to === 'quote' || to === 'note' || to === 'method' || to === 'figure') {
      if (!source || !papers.some(p => p.id === source.id)) return
      if (to === 'note') remember(source.id, { kind: 'note', text: source.text, page: source.page, note })
      else {
        const plan = to === 'method' || to === 'figure' ? to : undefined
        const text = '[' + source.label + '] ' + source.text + '\n\n' + note
        hand(source.id, source.page, text, to === 'quote' ? 'quote' : 'pin', undefined, plan)
      }
      return
    }
    if ((to === 'extract' && source ? [source] : cited).some(s => !poolIds.has(s.id))) {
      notify(x('引用不在当前研究范围内，请先调整专题或勾选文献。', 'Select the cited papers in this collection first.'))
      return
    }
    if (to === 'explore') switchTab('questions')
    proposeAnswer({ view: to, topic: nav.topic, selection: selected, draft })
    collapse(prev => prev[to] ? { ...prev, [to]: false } : prev)
    go(to)
  }
  function handMark(m: StudyMark, kind: 'quote' | 'pin', plan?: 'method' | 'figure') {
    hand(m.paperId, m.page, m.text + (m.note ? '\n\n' + x('笔记／解释', 'Notes') + '\n' + m.note : ''), kind, m.image, plan)
  }
  const noteProps = { papers, marks, edit: editMark, hand: handMark, go: open }
  function propsFor(p: StudyPaper, secondary: boolean): Omit<StudyReaderProps, 'pdf'> {
    const prepareQuestion = (selection: QuestionSeed) => {
      if (secondary) open(p.id, selection.page)
      discuss(false)
      selectQuote(selection)
      expandReader()
    }
    return {
      paper: p,
      paperTools: !secondary && (
        <>
          {!side && (
            <Button role="menuitem" size="sm" variant="ghost" onClick={() => chooseComparison(true)}>
              <侧栏图标 />{x('对照阅读', 'Compare papers')}
            </Button>
          )}
          <div role="separator" />
          <Button role="menuitem" size="sm" variant="ghost" aria-pressed={readerPanel === 'notes'}
            onClick={() => panel(readerPanel === 'notes' ? undefined : 'notes')}>
            <笔记本文件图标 />{x('摘录', 'Notes')} <span className="hint">{forReader.length}</span>
          </Button>
          <Button role="menuitem" size="sm" variant="ghost" aria-pressed={readerPanel === 'summary'}
            onClick={() => panel(readerPanel === 'summary' ? undefined : 'summary')}>
            <文本文件图标 />{x('总结', 'Summary')}
          </Button>
          <Button role="menuitem" size="sm" variant="ghost" onClick={() => map(true)}>
            <分支图标 />{x('阅读导图', 'Mind map')}
          </Button>
        </>
      ),
      page: secondary ? side!.page : page,
      marks: secondary ? forComparison : forReader,
      focus: secondary ? undefined : cursor,
      onPage: (n) => {
        if (secondary) split((v) => (v ? { ...v, page: n } : v))
        else {
          if (cursor && cursor.page !== n) locate(undefined)
          navigate((v) => (v.pages[p.id] === n ? v : { ...v, pages: { ...v.pages, [p.id]: n } }))
        }
      },
      onText: (n, text, origin, result) => {
        void applyDockChange({
          op: 'text', paperId: p.id, page: n, text, origin, ocr: result, before: p.pages[n - 1]?.text,
        }).then((updated) => {
          if (updated) put([updated])
          changed(p.id)
        }).catch(handleError)
      },
      onApply: (clip, plan, procedure) => {
        stage({
          target: targetFor(p.id),
          plan,
          ...(procedure ? { procedure } : {}),
          reference: {
            title: p.title,
            paperId: p.id,
            page: clip.page,
            text: clip.text,
            kind: 'pin',
            ...(clip.image ? { image: clip.image } : {}),
          },
        })
      },
      onExcerpt: (clip) => remember(p.id, { ...clip, kind: 'note' }),
      onImageQuestion: (clip, formula) => prepareQuestion({ ...clip, imageQuestion: formula ? 'formula' : 'figure' }),
      onFormulaCode: (clip) => prepareQuestion({
        ...clip,
        ...(clip.image && { imageQuestion: 'formula' }),
        suggestion: x(
          '请用 LaTeX 写出选中的公式，解释变量、单位和适用条件，再用 R 或 Python 给出可运行的实现和示例。标明无法确认的符号，不要猜测。',
          'Transcribe the equation in LaTeX. Explain variables, units and assumptions, then provide a runnable R or Python example. Flag uncertain symbols.',
        ),
      }),
      onClip: (clip, action) => {
        if (action === 'pin' || action === 'quote') {
          hand(p.id, clip.page, clip.text, action, clip.image)
          return
        }
        if (action === 'ask') {
          prepareQuestion({ page: clip.page, text: clip.text, kind: 'question' })
          return
        }
        if (action === 'translate') {
          const revision = readingRevision.current
          void ai
            .ask(
              'Translate into Simplified Chinese. Preserve units, numbers and scientific terms. Return only the translation.' +
                glossaryPrompt(clip.text, 'zh'),
              clip.text,
            )
            .then((note) => {
              remember(p.id, { ...clip, kind: 'translation', note })
              if (revision === readingRevision.current) {
                panel(secondary && p.id !== main?.id ? 'comparisonNotes' : 'notes')
              }
            })
            .catch(handleError)
          return
        }
        remember(p.id, clip)
      },
      ocr: (png) => window.literature?.ocr(png) ?? Promise.reject(Error('Desktop OCR unavailable')),
      ask: ai.ask,
    }
  }
  let windowTitle = studyViewLabel(view)
  if (view === 'read' && main) windowTitle = main.title
  if (view === 'library') {
    const { section } = libraryIndex
    const count = nav.topic ? ordered.length : section?.count
    windowTitle = nav.topic || (filter !== 'all' && section?.title) || windowTitle
    if (count) windowTitle += ' · ' + count
  }
  const reading = viewerOpen && (!waitingForText || keepReader)
  // Keep the same paper across views when it belongs to the tool's scope. Never expand
  // a question to the whole pool: cross-paper chat requires an explicit selection.
  const conversation = viewerOpen ? main
    : tool ? pool.find(p => p.id === discussionId) ?? pool[0]
    : papers.find(p => p.id === discussionId)
  const multi = !!conversation && chosen.length > 1 && (!viewerOpen || selected.includes(conversation.id))
  const transferPaper = view === 'library' ? conversation : viewerOpen ? main : undefined
  const destination = transferPaper?.hasPdf && targetFor(transferPaper.id)
  async function openInConversation() {
    if (!destination || !transferPaper || !window.literature) return
    try {
      await window.literature.send(destination, {
        kind: 'open', paperId: transferPaper.id, title: transferPaper.title.slice(0, 1000) || 'PDF',
        page: nav.pages[transferPaper.id] || 1,
      })
      await window.literature.returnToMain()
    } catch (error) { handleError(error) }
  }
  const chatTools = { modelSlot: ai.mountModel, upload: () => upload(), importing: !!busy, busy: ai.busy }
  const collection = (view === 'library' || splitLibrary) && (
    <StudyCollection
      owners={owners}
      index={libraryIndex}
      onCurrent={highlight}
      browser={libraryBrowser}
      setScope={setScope}
      pending={indexing || waitingForText}
      active={active}
      references={linkPapers}
      screening={() => screening(true)}
      discuss={() => {
        // Keep the current full text in view, even if a newer abstract
        // happens to be the first catalog row. Scope still includes both.
        const first = chosen.find(p => p.id === discussionId && p.hasPdf) ??
          chosen.find(p => p.hasPdf) ?? chosen.find(p => p.id === discussionId) ?? chosen[0]
        if (first) {
          open(first.id)
          selectQuote(undefined)
          expandReader()
          discuss(true)
        }
      }}
      discover={discover}
      {...noteProps}
      topic={nav.topic}
      topics={nav.topics}
      create={() => topicInput('')}
      addToTopic={addToTopic}
      selected={selected}
      select={select}
      update={update}
      focus={focus}
      setFocus={setFocus}
      compare={compare}
      extract={() => go('extract')}
      upload={upload}
      pages={nav.pages}
      ocr={ocr}
      reparse={reparse}
      processing={!!busy}
      filter={filter}
      query={query}
      search={search}
    />
  )
  const rail = (
    <aside className="study-rail" aria-label={x('文献会话', 'Literature conversation')}>
      <div className="study-chat-heading">
        <span><对话图标 />{x('文献问答', 'Discuss')}</span>
        <div className="study-chat-tools" ref={mountTools} />
      </div>
      {conversation ? (
        <StudyDiscussion
          view={view}
          tools={chatTools}
          active={active}
          key={group && (multi || (viewerOpen && second)) ? 'discussion-group' : 'paper-' + conversation.id}
          group={group}
          setGroup={discuss}
          sourceKey={cursor?.sourceKey}
          paper={conversation}
          others={multi ? chosen
            : viewerOpen && second && second.id !== conversation.id ? [conversation, second] : [conversation]}
          seed={!tool && conversation.id === main?.id ? seed : undefined}
          clear={() => { if (!tool) selectQuote((current) => (current === seed ? undefined : current)) }}
          ask={ai.discuss}
          open={open}
          save={(clip) => remember(conversation.id, clip)}
          notify={notify}
        />
      ) : (
        <EmptyStudyDiscussion tools={chatTools} />
      )}
    </aside>
  )
  return (
    <div
      className="study"
      data-file-drop-target=""
      onDragOver={(e) => {
        e.preventDefault()
        if (!corpus && e.dataTransfer.types.includes('Files')) dragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) dragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragging(false)
        if (!corpus && e.dataTransfer.files.length) ingest([...e.dataTransfer.files])
      }}
    >
      <input
        type="file"
        hidden
        multiple
        ref={input}
        data-testid="study-import"
        onChange={(e) => {
          ingest([...(e.target.files ?? [])], attach.current)
          e.target.value = ''
          attach.current = ''
        }}
      />
      <input
        type="file"
        hidden
        multiple
        ref={folder}
        onChange={(e) => {
          ingest([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      <StudyLayout
        rail={<AnswerRoute.Provider value={routeAnswer}>{rail}</AnswerRoute.Provider>}
        toolsSlot={toolsSlot}
        preview={previewActive && proposal ? { draft: proposal.draft, close: () => proposeAnswer(undefined) } : null}
        railHidden={railHidden}
        primary={view === 'read' ? 'reader' : view === 'library' ? 'library' : undefined}
        collection={splitLibrary && collection}
        arrange={arrange}
        title={windowTitle}
        onBack={() => void window.literature?.returnToMain().catch(handleError)}
        onHome={() => go('library')}
        navigation={
          <StudySidebar view={view} go={go} index={libraryIndex} tabs={chronological}
            current={nav.active} open={open} topic={nav.topic} topics={nav.topics} filter={filter}
            scope={setScope} upload={upload} discover={() => discover(lastSource.current)} busy={!!busy}
            archive={() => showCorpus(true)} create={() => topicInput('')} guide={() => showGuide(true)}
            add={() => edit(emptyPaper(crypto.randomUUID(), ''))}
            search={() => {
              if (filter === 'notes') setScope('all')
              else if (!splitLibrary) show('library')
              requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.study-search input')?.focus())
            }}
          />
        }
        actions={
          <div className="study-actions">
            {tool && conversation && (
              <Button variant="ghost" size="sm" onClick={() => go('read')}>
                <返回图标 />{x('查看原文', 'View paper')}
              </Button>
            )}
            {destination && (
              <Button variant="ghost" size="sm" className="study-transfer-page"
                aria-label={x('在会话中打开', 'Open in conversation')}
                data-tooltip={x('在会话中打开', 'Open in conversation') + ' · ' + destination.project + ' / ' + destination.title}
                onClick={() => void openInConversation()}>
                <分支图标 /><span>{x('在会话中打开', 'Open in conversation')}</span>
              </Button>
            )}
            {ai.picker}
            {ai.busy && (!ai.replying || railHidden) && (
              <Button variant="outline" size="sm" onClick={ai.cancel}>
                {x('停止 AI', 'Stop AI')}
              </Button>
            )}
            <Button
              variant="ghost"
              size={view === 'library' ? 'sm' : 'icon'}
              aria-label={x('切换文献问答', 'Toggle assistant')}
              data-tooltip={railHidden ? x('展开文献问答', 'Show discussion') : x('收起文献问答', 'Hide discussion')}
              aria-expanded={!railHidden}
              aria-controls="study-discussion"
              onClick={() => collapse(prev => ({ ...prev, [view]: !prev[view] }))}
            >
              <对话图标 />{view === 'library' && x('文献问答', 'Discuss')}
            </Button>
          </div>
        }
      >
        {busy && (
          <div className="study-job" role="status">
            <span>{busy.label}</span>
            <Button
              size="sm"
              onClick={() => {
                const job = processing.current
                if (job) {
                  job.paused = !job.paused
                  setBusy({ label: job.label, paused: job.paused })
                }
              }}
            >
              {busy.paused ? x('继续', 'Resume') : x('暂停', 'Pause')}
            </Button>
            <Button size="sm" onClick={() => processing.current?.abort.abort()}>
              {x('停止', 'Stop')}
            </Button>
          </div>
        )}
        {indexing && (
          <div className="study-job" role="status">
            <span>
              {x('正在读取文献目录', 'Reading directory')} · {initial.papers.length + initial.owners.length} /{' '}
              {initial.total}
            </span>
          </div>
        )}
        {content.loading && (
          <div className="study-job" role={content.loading.error ? 'alert' : 'status'}>
            <span>
              {content.loading.error ?? x('正在读取所需全文与摘录', 'Loading selected papers and notes')} ·{' '}
              {content.loading.done} / {content.loading.total}
            </span>
            {(screen || citations) && (
              <Button
                size="sm"
                onClick={() => {
                  screening(false)
                  linkPapers(undefined)
                }}
              >
                {x('取消', 'Cancel')}
              </Button>
            )}
          </div>
        )}
        {view === 'library' && collection}
        {view === 'read' && !main && (
          <div className="study-empty-reader">
            <文本文件图标 />
            <strong>{x('选择一篇文献开始阅读', 'Select a paper to read')}</strong>
            {alongside && <span>{x('双击文献库中的题名打开原文', 'Double-click a title in the library to open it.')}</span>}
            {!alongside && <Button variant="outline" size="sm" onClick={() => go('library')}>{x('打开文献库', 'Open library')}</Button>}
            <Button variant="secondary" size="sm" onClick={() => upload()}>{x('导入 PDF', 'Import PDF')}</Button>
          </div>
        )}
        {view === 'explore' && !waitingForText && !indexing && (
          <Suspense fallback={loading()}>
            <Research
              active={active}
              key={nav.topic}
              papers={pool}
              all={visible}
              marks={marks}
              topic={nav.topic}
              selected={selected.length}
              clear={() => select([])}
              ledger={research}
              digestSession={digestSession}
              tab={tab}
              switchTab={switchTab}
              open={open}
              ask={ai.ask}
              startReader={(hit, ask) => {
                open(hit.paperId, hit.page, hit.text)
                if (ask) {
                  selectQuote({ page: hit.page, text: hit.text, kind: 'question' })
                  expandReader()
                }
              }}
              saveHit={(hit) =>
                remember(hit.paperId, {
                  page: hit.page,
                  text: hit.text,
                  kind: hit.chapter === 'methods' ? 'method' : hit.chapter === 'results' ? 'result' : 'note',
                })
              }
              send={(hit) => hand(hit.paperId, hit.page, hit.text, tab === 'digest' ? 'pin' : 'quote')}
              lookup={(query) => {
                prepare(query)
                discover('Crossref')
              }}
              add={receiveCatalog}
              updateMark={editMark}
              analysis={() => showRecords(true)}
              initialPaper={anchor || focus || nav.active}
              selectPaper={setAnchor}
              busy={!!busy}
            />
          </Suspense>
        )}
        {corpus && <Suspense fallback={loading()}><Corpus active={active} close={() => showCorpus(false)} bring={(files, n) => ingest(files, '', n)} /></Suspense>}
        <AnalysisEvidence papers={papers} open={open} visible={records} close={() => showRecords(false)} />
        {reading && main && (
          <>
            <div className="study-tabs">
              <Button
                size="icon"
                variant="ghost"
                aria-label={x('返回上一视图', 'Back')}
                data-tooltip={x('返回上一视图', 'Back')}
                onClick={() => show(back)}
              >
                <返回图标 />
              </Button>
              <PaperTabs tabs={chronological} current={nav.active} select={open} close={leave} />
              {side && (
                <Button variant="ghost" size="sm" onClick={() => {
                  split(undefined)
                  if (readerPanel === 'comparisonNotes') panel(undefined)
                  expandReader()
                }}>
                  {x('结束对照', 'End comparison')}
                </Button>
              )}
              {!mapping && readerPanel && (
                <Button size="sm" variant="ghost" onClick={() => panel(undefined)}>
                  {readerPanel === 'summary' ? x('收起总结', 'Close summary') : x('收起摘录', 'Close notes')}
                  <关闭图标 />
                </Button>
              )}
            </div>
            {comparePaper && (
              <Modal title={x('对照阅读', 'Compare papers')} close={() => chooseComparison(false)}>
                <label>
                  {x('选择另一篇文献，或同时查看本文的两个位置', 'Choose another paper or view two locations in this one')}
                  <select className="control" aria-label={x('对照文献', 'Comparison paper')} value=""
                    onChange={(e) => {
                      chooseComparison(false)
                      compare([main.id, e.target.value])
                    }}>
                    <option value="" disabled>{x('选择文献', 'Choose a paper')}</option>
                    <option value={main.id}>{x('同文分屏', 'Split this paper')}</option>
                    {visible.filter((p) => p.id !== main.id).map((p) => (
                      <option value={p.id} key={p.id}>{p.title}</option>
                    ))}
                  </select>
                </label>
              </Modal>
            )}
            {mapping ? (
              <div className="study-map">
                <Suspense fallback={loading()}>
                  <MindMap key={main.id} paper={main} marks={forReader} ask={ai.ask} go={open} close={() => map(false)} />
                </Suspense>
              </div>
            ) : (
              <div className="study-reading" data-comparing={!!second}>
                <Suspense fallback={loading()}>
                  <DocumentPane key={main.id} {...propsFor(main, false)} />
                </Suspense>
                {second && side && (
                  <Suspense fallback={loading()}>
                    <DocumentPane key={'compare-' + second.id} {...propsFor(second, true)} />
                  </Suspense>
                )}
              </div>
            )}
            {!mapping && readerPanel && (
              <div className="study-reader-results">
                {readerPanel !== 'summary' ? (
                  <Notebook key={readerPanel} {...noteProps} marks={readerPanel === 'comparisonNotes' ? forComparison : forReader} />
                ) : (
                  <PaperSummary key={main.id} paper={main} marks={forReader} go={open} hand={hand}
                    ask={ai.ask} save={(clip) => remember(main.id, clip)} />
                )}
              </div>
            )}
          </>
        )}
        {(view === 'extract' || view === 'review') && !waitingForText && !indexing && (
          <div className="study-synthesis">
            <div className="study-scope">
              <Button size="sm" variant="ghost" onClick={() => show('library')}>
                <返回图标 />
                {nav.topic || x('全部文献', 'All papers')}
              </Button>
              <span>
                {selected.length ? x('手动选择', 'Selected') : x('未排除', 'Not excluded')} · {pool.length}{' '}
                {x('篇', 'papers')}
              </span>
              {!!selected.length && (
                <Button variant="text" size="xs" onClick={() => select([])}>
                  {x('清除选择', 'Clear selection')}
                </Button>
              )}
            </div>
            <div>
              <Suspense fallback={loading()}>
                <Synthesis
                  active={active}
                  key={nav.topic}
                  mode={view}
                  papers={pool}
                  topic={nav.topic || '全部文献'}
                  marks={marks.filter((m) => poolIds.has(m.paperId))}
                  ask={ai.ask}
                  onOpen={open}
                  onSend={hand}
                />
              </Suspense>
            </div>
          </div>
        )}
      </StudyLayout>
      <footer className="study-foot">
        <span>
          {x('本机文献库', 'Local library')} · {visible.length}
        </span>
        {main && viewerOpen && <span>{coverage(main)}</span>}
        <Button variant="text" size="xs" className="study-project-link"
          data-tooltip={target
            ? x('回到主窗口查看项目与文献参考', 'Return to the project and its references')
            : x('在主窗口打开项目会话，再回到这里引用文献', 'Open a project session in the main window, then return to use a paper')}
          onClick={() => void window.literature?.returnToMain().catch(handleError)}>
          <span>
            {x('分析会话', 'Analysis')} ·{' '}
            {target ? [target.project, target.title].join(' / ') : x('去关联', 'Connect')}
          </span>
        </Button>
      </footer>
      {preview && (
        <UpgradePreview
          plan={preview}
          close={() => propose(undefined)}
          apply={async (fields) => {
            try {
              const expected = catalog.current.find((p) => p.id === preview.id)
              if (expected !== preview.summary)
                throw Error(x('本文已更新，请重新预览', 'The paper changed. Preview again.'))
              if (expected) {
                const updated = updatedVersion(preview.source, preview, fields)
                await writeRecords([['papers', updated.id, updated]])
                changed(updated.id)
                if (catalog.current.find((p) => p.id === updated.id) === expected) put([updated])
                else
                  notify(
                    x('文献刚刚发生变动，请重新检查。', 'The document changed during the update. Please check it.'),
                  )
              }
            } catch (e) {
              handleError(e)
            } finally {
              propose(undefined)
            }
          }}
        />
      )}
      {screen && !waitingForText && !indexing && (
        <Suspense fallback={loading()}>
          <Screen
            topic={nav.topic}
            papers={chosen}
            ask={ai.ask}
            update={update}
            published={items => {
              put(items)
              for (const item of items) changed(item.id)
            }}
            go={open}
            close={() => screening(false)}
          />
        </Suspense>
      )}
      {citations && !waitingForText && !indexing && (
        <Citations
          active={active}
          paper={papers.find(p => p.id === citations.id) ?? citations}
          network={() => {
            setAnchor(citations.id)
            if (!poolIds.has(citations.id)) {
              if (citations.archived) {
                notify(x('请先恢复已归档的文献', 'Restore the archived paper first.'))
                linkPapers(undefined)
                return
              }
              // Keep the previous scope, adding just the requested paper explicitly.
              select([...pool.map((p) => p.id), citations.id])
            }
            linkPapers(undefined)
            switchTab('network')
            show('explore')
          }}
          papers={visible}
          go={open}
          close={() => linkPapers(undefined)}
          query={(key) => {
            prepare(key)
            discover('Crossref')
          }}
        />
      )}
      {discovery && !indexing && (
        <Discover
          doi={doi}
          papers={rows}
          initial={discovery}
          onSource={source => { lastSource.current = source }}
          accept={receiveCatalog}
          commit={async (expected,next)=>{
            if(catalog.current.find(p=>p.id===next.id)!==expected)
              throw Error(x('本机题录已更新，请重新核对','Local metadata changed. Review again.'))
            const row=expected||!nav.topic?next:{...next,topics:[nav.topic]}
            await writeRecords([['papers',row.id,row]])
            if(catalog.current.find(p=>p.id===row.id)!==expected)
              throw Error(x('本机题录已更新，请重新核对','Local metadata changed. Review again.'))
            put([row])
          }}
          close={() => {
            discover(undefined)
            prepare('')
          }}
        />
      )}
      {metadata && (
        <EditPaper
          original={metadata}
          close={() => edit(undefined)}
          save={(p) => {
            update({ ...p, topics: nav.topic ? [nav.topic] : [] })
            setFocus(p.id)
            setFilter('all')
            search('')
          }}
        />
      )}
      {pendingTopic !== undefined && (
        <Modal title={x('新建专题', 'New collection')} close={() => topicInput(undefined)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const topic = pendingTopic.trim()
              if (!topic || nav.topics.includes(topic)) return
              addToTopic(topic)
              navigate((v) => ({ ...v, topics: [...v.topics, topic], topic }))
              select([])
              topicInput(undefined)
              setFilter('all')
              search('')
              show('library')
            }}
          >
            <label>
              {x('专题名称', 'Collection name')}
              <input
                className="control"
                autoFocus
                required
                value={pendingTopic}
                maxLength={80}
                onChange={(e) => topicInput(e.target.value)}
              />
            </label>
            <p>
              {x('将加入所选文献', 'Selected papers to include')} · {chosen.length}
            </p>
            <Button
              type="submit"
              variant="primary"
              disabled={!pendingTopic.trim() || ['__new__', '全部文献', ...nav.topics].includes(pendingTopic.trim())}
            >
              {x('创建专题', 'Create collection')}
            </Button>
          </form>
        </Modal>
      )}
      {guide && <ResearchGuide topic={nav.topic} count={pool.length} manual={!!selected.length} go={go} close={() => showGuide(false)} />}
      {handoff && (
        <AnalysisTransfer
          ask={ai.ask}
          target={target}
          pending={handoff}
          stage={stage}
          confirm={async (destination, reference) => {
            try {
              await window.literature!.send(destination, reference)
              stage(undefined)
              const source = catalog.current.find((p) => p.id === reference.paperId)
              if (source)
                update({
                  ...source,
                  transfers: [
                    ...(source.transfers ?? []),
                    {
                      project: destination.project,
                      session: destination.title,
                      page: reference.page,
                      at: Date.now(),
                      kind: reference.kind,
                    },
                  ],
                })
              if (reference.reviewScript) await window.literature!.returnToMain()
              else notify(x('已交给目标会话，尚未发送', 'Staged in analysis, not sent'))
            } catch (e) {
              handleError(e)
            }
          }}
        />
      )}
      {ai.dialog}
      {!!problems.length && (
        <Modal title={x('需要处理', 'Attention')} close={() => problem([])}>
          <pre role="alert">{problems.join('\n')}</pre>
          <Button onClick={() => problem([])}>{x('知道了', 'Dismiss')}</Button>
        </Modal>
      )}
      {(status || returnMark) && (
        <div role="status" className="study-toast">
          {returnMark ? (
            <>
              <Button size="sm" onClick={() => editMark(returnMark)}>
                {x('撤销移除', 'Undo removal')}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={x('关闭', 'Close')}
                data-tooltip={x('关闭', 'Close')}
                onClick={() => restore(undefined)}
              >
                <关闭图标 />
              </Button>
            </>
          ) : (
            status
          )}
        </div>
      )}
      {drag && <div className="study-drop">{x('放入本机文献库', 'Drop into local library')}</div>}
    </div>
  )
}

function DocumentPane(props: Omit<StudyReaderProps, 'pdf'>) {
  const [file, store] = useState<StudyDoc>({})
  const { id, hasPdf } = props.paper
  useEffect(() => {
    let ok = true
    if (hasPdf)
      void readOne('files', id)
        .then((blob) => {
          if (ok) store(blob ? { blob } : { error: x('找不到附件', 'Missing PDF') })
        })
        .catch((e) => {
          if (ok) store({ error: message(e) })
        })
    return () => {
      ok = false
    }
  }, [id, hasPdf])
  return hasPdf && !file.blob && !file.error ? (
    loading()
  ) : (
    <Reader {...props} pdf={file.blob} {...(file.error ? { attachmentError: file.error } : {})} />
  )
}

function PaperSummary({
  paper,
  marks,
  go,
  hand,
  ask,
  save,
}: {
  paper: StudyPaper
  marks: StudyMark[]
  go: (id: string, n: number, text?: string) => void
  hand: (id: string, n: number, text: string, k: 'pin' | 'quote') => void
  ask: StudyReaderProps['ask']
  save: (clip: StudyClip) => void
}) {
  const excerpts = buildMaterials([paper], '', 120, 110000)
  const draftKey = 'study.summary.' + paper.id
  const [text, changeText] = useState(
    () =>
      localStorage.getItem(draftKey) ?? marks.find((m) => m.note?.startsWith('Reading brief\n'))?.note?.slice(14) ?? '',
  )
  const set = (next: string) => {
    changeText(next)
    localStorage.setItem(draftKey, next)
  }
  const [pending, start] = useState(false),
    [error, fail] = useState('')
  const [candidate, suggest] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const run = async () => {
    const job = new AbortController()
    controller.current = job
    fail('')
    start(true)
    try {
      const answer = await ask(
        x(
          '请用中文写阅读记录，依次列出研究问题、设计、数据、方法、发现、局限和需要核对的项目。',
          'Write a reading brief in English covering question, design, data, methods, results, limitations and missing information.',
        ) + ' Use only supplied pages. Add source identifiers [S1] etc after each finding. Mark unsupported items.',
        excerpts.text,
        job.signal,
      )
      job.signal.throwIfAborted()
      if (text.trim()) suggest(answer)
      else set(answer)
    } catch (e) {
      fail(message(e))
    } finally {
      start(false)
    }
  }
  const exportText = () =>
    [
      '# ' + paper.title,
      text,
      ...marks.map(
        (m) => '## ' + kindLabel(m.kind) + ' · ' + goLabel(m.page) + '\n\n' + m.text + '\n\n' + (m.note ?? ''),
      ),
    ].join('\n\n')
  return (
    <section className="study-summary">
      <strong>{x('单篇阅读记录', 'Reading brief')}</strong>
      <p>
        {coverage(paper)} · {x('本轮可用材料', 'Source excerpts')} {excerpts.used.length}
      </p>
      <details>
        <summary>{x('查看来源范围', 'Inspect sources')}</summary>
        {excerpts.used.map((m) => (
          <Button variant="ghost" size="sm" className="study-hit" key={m.label} onClick={() => go(m.id, m.page, m.text)}>
            {m.label} · {goLabel(m.page)} {m.cut ? x('节选', 'excerpt') : ''}
          </Button>
        ))}
      </details>
      <DiscussionTools>
        <Button size="sm" variant="outline" disabled={!excerpts.used.length || pending} onClick={() => void run()}>
          {x('提炼研究问题与方法', 'Prepare brief')}
        </Button>
      </DiscussionTools>
      {error && <p role="alert">{error}</p>}
      {!!candidate && (
        <details open>
          <summary>{x('新候选，原记录未变', 'Draft suggestion')}</summary>
          <pre>{candidate}</pre>
          <Button
            size="sm"
            onClick={() => {
              set(candidate)
              suggest('')
            }}
          >
            {x('采用新稿', 'Use draft')}
          </Button>
          <Button size="sm" onClick={() => suggest('')}>
            {x('保留原稿', 'Keep original')}
          </Button>
        </details>
      )}
      <textarea
        className="control"
        disabled={pending}
        rows={14}
        placeholder={x('记录研究设计、结论、局限和疑问…', 'Design, findings, limitations…')}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <div className="study-actions">
        <Button
          variant="primary"
          size="sm"
          disabled={!text.trim()}
          onClick={() =>
            save({
              kind: 'note',
              page: excerpts.used[0]?.page ?? 0,
              text: excerpts.used[0]?.text.slice(0, 160) ?? '',
              note: 'Reading brief\n' + text,
            })
          }
        >
          {x('存为笔记', 'Save note')}
        </Button>
        <Button
          size="sm"
          disabled={!text.trim()}
          onClick={() =>
            hand(
              paper.id,
              excerpts.used[0]?.page ?? 0,
              x('阅读记录（非逐字引文）', 'Reader interpretation') + '\n' + text,
              'quote',
            )
          }
        >
          {x('带入分析', 'Use in analysis')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => downloadText('reading-notes.md', 'text/markdown', exportText())}
        >
          <下载图标 />
          {x('导出笔记', 'Export notes')}
        </Button>
      </div>
    </section>
  )
}
