import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@nanostores/react'
import { useJumpDockSource } from './pdf-reading-context.js'
import { analysisOptions, ReviewAnalysis } from './literature-evidence.js'
import type {Cell} from '../protocol/notebook-cells.js'
import { atom } from 'nanostores'
import type { LiteraturePage, LiteratureReference, LiteratureTarget } from '../protocol/literature-window.js'
import type { CodeDocument, CodeEditorStore, EditorScope } from './state/code-editor.js'
import { 主槽 } from './state/transcript.js'
import { $activeSessionId } from './state/view.js'
import { stageSelectionQuestion } from './state/selection-quotes.js'
import { fail } from './state/sync.js'
import { Button } from './primitives.js'
import { t, tf } from './i18n/index.js'
import { LiteratureIcon } from './icons.js'

interface Entry {
  id: string
  scope: string
  script?: string | undefined
  item: LiteratureReference
  dockKey?: string
}

export function incomingReference(
  entries: readonly Entry[],
  scope: string,
  script: string | undefined,
  item: LiteratureReference,
): Entry[] {
  const entry = { id: crypto.randomUUID(), scope, script: item.kind === 'pin' ? script : undefined, item }
  const rest = entries.filter(
    (previous) =>
      !(
        previous.scope === scope &&
        previous.script === entry.script &&
        previous.item.paperId === item.paperId &&
        previous.item.page === item.page &&
        previous.item.text === item.text &&
        previous.item.image === item.image &&
        previous.item.kind === item.kind
      ),
  )
  if (rest.length >= 40 || rest.reduce((n, e) => n + (e.item.image?.length ?? 0), item.image?.length ?? 0) > 24_000_000)
    throw Error(t("工作台的文献参考已满，请先移除不再使用的材料"))
  return [entry, ...rest]
}

/** Keep navigation and drafts untouched on receipt. Only the explicit
 * accept action stages a quote using the existing reversible selection UI. */
export function acceptLiterature(sessionId: string, item: LiteratureReference, dockKey?: string) {
  if (sessionId !== $activeSessionId.get()) throw Error(t("目标会话已变化，请重新确认"))
  const label = item.title.slice(0, 160) + ' · ' + (item.page ? tf("第 {0} 页", item.page) : t("文献摘要"))
  const image = item.image?.startsWith('data:image/png;base64,')
    ? { data: item.image.slice('data:image/png;base64,'.length), mimeType: 'image/png' }
    : undefined
  stageSelectionQuestion(
    sessionId,
    {
      id: crypto.randomUUID(),
      text: dockKey ? `[S1 · p.${item.page}](#dawn-ref-${dockKey})\n${item.text}` : item.text,
      source: {
        kind: 'literature', label,
        ...(dockKey ? { sessionId } : {}),
        literature: { paperId: item.paperId, page: item.page, ...(dockKey ? { dockKey } : {}) },
      },
    },
    undefined,
    image,
  )
}

const LiteratureRevision = lazy(() => import('./literature-revision.js'))
const noScripts = atom<Readonly<Record<string, string>>>({})

export function useLiteratureHandoff(
  editor: CodeEditorStore,
  scope: EditorScope | undefined,
  title: string | undefined,
  project: string,
  editing: boolean,
  remote: boolean,
  cells: readonly Cell[],
  showEditor: () => void,
  analysisBusy: boolean,
  openPage: (item: LiteraturePage) => void,
  modelContext: { session: string | undefined; provider: string | undefined; model: string | undefined; directory: object },
) {
  const bridge = window.literatureHost
  const onOpenPage = useRef(openPage)
  useLayoutEffect(() => { onOpenPage.current = openPage }, [openPage])
  const [active, setActive] = useState(false)
  const [entries, setEntries] = useState<Entry[]>([])
  const inbox = useRef(entries)
  const [review, setReview] = useState<{entry:Entry, choices:ReturnType<typeof analysisOptions>, owner:string}>()
  const [revision, revise] = useState<{ entry: Entry, doc: CodeDocument, owner: string }>()
  const [expanded, setExpanded] = useState<string>()
  const [pins, setPins] = useState<Record<string, string>>({})
  const sessionId = scope?.sessionId
  const key = sessionId && scope?.kind && scope.kind !== 'pty' ? scope.key : undefined
  // Subscribe to tab activation only, never the live document/keystroke stream.
  const scripts = useStore(active || entries.length ? editor.$active : noScripts)
  const script = key && editing ? scripts[key] : undefined
  const pinScope = JSON.stringify([key, script])
  useEffect(() => {
    setReview(undefined)
    revise(previous => previous?.owner === pinScope ? previous : undefined)
  }, [pinScope])
  const local = scope?.kind === 'native' && !remote && !scope.owner.connectionId
  function reviewDocument(expected: string | undefined) {
    const doc = key ? editor.current(key) : undefined
    if (!local || !doc || doc.id !== expected || doc.scope.key !== key || !sessionId || sessionId !== $activeSessionId.get() ||
        !['python','R'].includes(doc.language) || !doc.text.trim())
      throw Error(t("请在 IDE 中打开要对照的 R 或 Python 脚本"))
    return doc
  }
  const pinned = pins[pinScope]
  const setPinned = (id?: string) =>
    setPins((old) => {
      const next = { ...old }
      if (id) next[pinScope] = id
      else delete next[pinScope]
      return next
    })
  // Keep a paper tied to its workbench across tab switches. Only the opaque
  // origin is reusable. The delivery token below must change on every return.
  const origins = useMemo(() => new Map<string, string>(), [bridge])
  const scopeKey = scope?.key
  const origin = useMemo(() => bridge ? (scopeKey && origins.get(scopeKey)) || crypto.randomUUID() : undefined,
    [bridge, origins, scopeKey])
  useLayoutEffect(() => {
    if (scopeKey && origin) origins.set(scopeKey, origin)
  }, [origins, scopeKey, origin])
  const token = useMemo(() => (key && active ? crypto.randomUUID() : undefined), [active, key, script])
  const current = entries.filter((entry) => entry.scope === key && (!entry.script || entry.script === script))
  // A pinned reference can still be used after the hidden reader has gone.
  // Only a mounted local review for this editor may ask for a column preview.
  const localReview = revision?.owner === pinScope && revision.doc.id === script && revision.entry.dockKey &&
    current.includes(revision.entry) && scope?.kind === 'native' && !remote && !scope.owner.connectionId
  const reviewId = useMemo(() => localReview ? crypto.randomUUID() : undefined, [localReview, revision, sessionId])
  useLayoutEffect(() => {
    if (!bridge || !reviewId || !sessionId || sessionId !== $activeSessionId.get()) return
    bridge.setDockReview(reviewId, sessionId)
    return () => bridge.setDockReview(reviewId, null)
  }, [bridge, reviewId, sessionId])

  function update(next: Entry[]) {
    inbox.current = next
    setEntries(next)
  }
  useLayoutEffect(() => bridge?.onActive(setActive), [bridge])
  const { session: modelSession, provider, model, directory } = modelContext
  useLayoutEffect(() => {
    if (bridge && active) void bridge.setModelContext(modelSession ?? null).catch(fail)
  }, [bridge, active, modelSession, provider, model, directory])
  // No activity IPC while the library is closed. Never subscribe to tokens or editor changes.
  useEffect(() => {
    if (bridge && active) void bridge.setAnalysisBusy(analysisBusy).catch(fail)
  }, [bridge, active, analysisBusy])
  useLayoutEffect(() => {
    if (!bridge || !active) return
    const destination: LiteratureTarget | null = token
      ? {
          id: token,
          origin,
          project: project.slice(0, 200),
          remote,
          ...(local && script ? { canReviewScript: true } : {}),
          title: (title || t("新会话")).slice(0, 200),
        }
      : null
    void bridge.setTarget(destination, remote || scope?.owner.connectionId ? undefined : sessionId).catch(fail)
  }, [bridge, active, token, origin, title, project, remote, local, script, scope?.owner.connectionId, sessionId])
  useLayoutEffect(() => {
    if (!bridge || !active) return
    return bridge.onReceive((id, item) => {
      if (
        !key ||
        !sessionId ||
        !token ||
        id !== token ||
        sessionId !== $activeSessionId.get() ||
        (editing && editor.$active.get()[key] !== script)
      )
        throw Error(t("目标会话已变化，请重新确认"))
      if (item.kind === 'open') {
        onOpenPage.current(item)
        return
      }
      // Resolve only on an explicit user action, against the still-active editor.
      const doc = item.reviewScript ? reviewDocument(script) : undefined
      const next = incomingReference(inbox.current, key, script, item)
      // A second window must not replace an open comparison or deduplicate its source away.
      if (revision?.owner === pinScope && (doc || !next.includes(revision.entry)))
        throw Error(t("请先关闭主窗口中的脚本对照"))
      update(next)
      if (item.kind === 'pin') setPinned(next[0]!.id)
      if (doc) {
        setExpanded(undefined)
        revise({ entry: next[0]!, doc, owner: pinScope })
      }
    })
  }, [bridge, active, token, key, sessionId, editing, editor, script, local, pinScope, revision])
  const selected = current.find((entry) => entry.id === pinned)
  const entry = current.find((row) => row.id === expanded)
  const close = () => setExpanded(undefined)
  const remove = (row: Entry) => {
    update(inbox.current.filter((candidate) => candidate.id !== row.id))
    if (pinned === row.id) setPinned(undefined)
    if (expanded === row.id) close()
  }
  const accept = (row: Entry) => {
    if (!sessionId) return
    try {
      acceptLiterature(sessionId, row.item, row.dockKey)
      if (row.item.kind === 'quote') remove(row)
      close()
    } catch (error) {
      fail(error)
    }
  }
  const display = (row: Entry, beside: boolean) => (
    <ReferencePanel
      key={row.id}
      row={row}
      list={current}
      remote={remote}
      beside={beside}
      onPick={(next) => (beside ? setPinned(next.id) : setExpanded(next.id))}
      onAccept={() => accept(row)}
      onDraft={row.item.draft && !remote && !scope?.owner.connectionId ? () => {
        if (!scope || !key || !sessionId || !row.item.draft || sessionId !== $activeSessionId.get() ||
            (editing && editor.$active.get()[key] !== script)) {
          fail(Error(t("目标会话已变化，请重新确认")))
          return
        }
        const draft = row.item.draft
        // Never evaluate text extracted from the paper. A separate typed payload
        // is shown only when explicitly attached and already visible in this entry.
        if (!row.item.text.includes(draft.code)) return
        const documentId = editor.openSource(scope, 'literature-' + row.id, draft.code, draft.language)
        // Preserve the original tab, pin and chat binding. Place a copy of the
        // source by the new tab, with a fresh entry but no nested draft action.
        const {draft: _draft,...reference} = row.item
        try {
          const next = incomingReference(inbox.current, key, documentId, {...reference,kind:'pin'})
          update(next)
          setPins(old=>({...old,[JSON.stringify([key,documentId])]:next[0]!.id}))
        } catch (error) { fail(error) }
        close()
        showEditor()
      } : undefined}
      onRevise={local ? () => {
        try {
          revise({entry:row,doc:reviewDocument(script),owner:pinScope})
          close()
        } catch (error) { fail(error) }
      } : undefined}
      onEvidence={() => {
        if (!sessionId || !key || sessionId !== $activeSessionId.get()) return
        const activeDoc = script ? editor.$documents.get()[script] : undefined
        const choices = analysisOptions(activeDoc?.scope.key === key ? activeDoc : undefined, cells, 主槽.$items.get())
        setReview({entry:row, choices, owner:pinScope})
        close()
      }}
      onRemove={() => remove(row)}
      onPin={
        editing && !beside
          ? () => {
              setPinned(row.id)
              close()
            }
          : undefined
      }
      onClose={beside ? () => setPinned(undefined) : close}
    />
  )
  return {
    origin,
    fromDock(item: LiteratureReference, dockKey: string) {
      if (!sessionId || !key || sessionId !== $activeSessionId.get()) throw Error(t("目标会话已变化，请重新确认"))
      const doc = editor.current(key)
      if (item.reviewScript) reviewDocument(doc?.id)
      const next = incomingReference(inbox.current, key, doc?.id, item)
      const row = next[0]!
      row.dockKey = dockKey
      update(next)
      if (!doc) {
        setExpanded(row.id)
        return false
      }
      const owner = JSON.stringify([key, doc.id])
      setPins(old => ({ ...old, [owner]:row.id }))
      if (item.reviewScript) revise({ entry: row, doc, owner })
      close()
      showEditor()
      return true
    },
    inbox: current.length ? (
      <>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={!!entry}
          data-tooltip={t("查看待接收的文献参考")}
          onClick={() => (entry ? close() : setExpanded(current[0]!.id))}
        >
          <LiteratureIcon />
          {tf("文献参考 {0}", current.length)}
        </Button>
        {entry && createPortal(display(entry, false), document.body)}
        {revision && revision.owner === pinScope && current.includes(revision.entry) && createPortal(
          <Suspense fallback={null}>
            <LiteratureRevision editor={editor} doc={revision.doc} initial={revision.entry} available={current}
              cells={cells} token={reviewId ?? token} close={()=>revise(undefined)}/>
          </Suspense>,document.body)}
        {review && review.owner === pinScope && createPortal(<ReviewAnalysis
          item={review.entry.item} choices={review.choices} project={project.slice(0,200)}
          session={(title||t("新会话")).slice(0,200)} close={()=>setReview(undefined)}
          valid={()=>!!key && sessionId === $activeSessionId.get() && (!editing || editor.$active.get()[key] === script)}
        />,document.body)}
      </>
    ) : null,
    sidecar: selected && editing ? display(selected, true) : null,
  }
}

function ReferencePanel({
  row,
  list,
  remote,
  beside,
  onPick,
  onAccept,
  onDraft,
  onRevise,
  onEvidence,
  onPin,
  onRemove,
  onClose,
}: {
  row: Entry
  list: Entry[]
  remote: boolean
  beside: boolean
  onPick: (entry: Entry) => void
  onAccept: () => void
  onDraft: (()=>void) | undefined
  onRevise: (()=>void) | undefined
  onEvidence: () => void
  onPin: (() => void) | undefined
  onRemove: () => void
  onClose: () => void
}) {
  const jump = useJumpDockSource()
  const place = list.indexOf(row)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (beside) return
    const previous = document.activeElement
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target) && !previous?.contains(event.target))
        onClose()
    }
    document.addEventListener('pointerdown', outside, true)
    ref.current?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      if (previous instanceof HTMLElement && previous.isConnected && !previous.closest('[inert], [hidden]'))
        previous.focus({ preventScroll: true })
    }
  }, [beside])
  const item = row.item
  return (
    <section
      ref={ref}
      className={beside ? 'lit-sidecar' : 'lit-inbox'}
      tabIndex={-1}
      aria-label={beside ? t("IDE 文献旁读") : t("待接收的文献参考")}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="lit-actions">
        <strong title={item.title}>{item.title}</strong>
        <span>{item.page ? tf("第 {0} 页", item.page) : t("文献摘要")}</span>
        <Button variant="ghost" size="icon" aria-label={t("收起文献参考")} onClick={onClose}>
          ×
        </Button>
      </div>
      <div className="lit-quote">
        {item.image && <img src={item.image} alt={item.title} />}
        {item.text}
      </div>
      <div className="lit-actions">
        {list.length > 1 && (
          <>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("上一条文献参考")}
              onClick={() => onPick(list[(place + list.length - 1) % list.length]!)}
            >
              ‹
            </Button>
            <span>
              {place + 1} / {list.length}
            </span>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("下一条文献参考")}
              onClick={() => onPick(list[(place + 1) % list.length]!)}
            >
              ›
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => row.dockKey ? void jump(row.dockKey).then(() => { if (!beside) onClose() }).catch(fail) : void window.literatureHost?.open({ paperId: item.paperId, page: item.page }).catch(fail)}
        >
          {t("回文献原页")}
        </Button>
        {onPin && (
          <Button variant="ghost" size="sm" onClick={onPin}>
            {t("在 IDE 旁看")}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onAccept}>
          {remote ? t("加入远程会话草稿") : t("加入会话草稿")}
        </Button>
        {onRevise&&<Button variant="outline" size="sm" onClick={onRevise}>{t("对照当前脚本")}</Button>}
        {onDraft&&<Button variant="outline" size="sm" onClick={onDraft}>{t("在 IDE 新建草稿")}</Button>}
        <Button variant="ghost" size="sm" onClick={onEvidence}>{t("关联分析证据")}</Button>
        <Button variant="ghost" size="sm" onClick={onRemove}>
          {t("移除此条参考")}
        </Button>
      </div>
    </section>
  )
}
