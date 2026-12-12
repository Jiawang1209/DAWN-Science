import { plotSignature } from './plot-redraw.js'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { isolateHistory, undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import type { TranscriptItem } from '../protocol/index.js'
import { reviewedRange, scriptEditForReply, type ReviewRun, type ScriptDiffLine } from './code-editor-ai.js'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
import { t } from './i18n/index.js'

export interface ReplyStream {
  listen: (listener: (items: readonly TranscriptItem[], previous?: readonly TranscriptItem[]) => void) => () => void
}

export type DirectChange = {
  after: string
  lines: ScriptDiffLine[]
  target?: ReviewRun | undefined
  range?: { from: number; to: number }
}

export function useDirectEdit(doc: CodeDocument | undefined, store: CodeEditorStore, editor: RefObject<EditorView | null>,
  stream: ReplyStream | undefined, clear: () => void, report: (message: string) => void) {
  const [recent, setRecent] = useState<{ id: string; lines: ScriptDiffLine[]; added: number[]; snapshot: EditorView['state']['doc'] }>()
  const [open, setOpen] = useState(false)
  const current = recent && recent.id === doc?.id && recent.snapshot === editor.current?.state.doc ? recent : undefined
  useEffect(() => {
    if (!current) { setRecent(undefined); setOpen(false); return }
    if (open) return
    const timer = setTimeout(() => setRecent(undefined), 10000)
    return () => clearTimeout(timer)
  }, [current, open])

  function commit({ after, lines, target, range }: DirectChange) {
    const view = editor.current
    const live = doc && store.current(doc.scope.key)
    if (!doc || !view || view.composing || !live || live.id !== doc.id || live.running || live.saving ||
      live.text !== doc.text || live.path !== doc.path || live.draftPath !== doc.draftPath || live.language !== doc.language ||
      live.lastRun !== doc.lastRun || view.state.sliceDoc() !== doc.text)
      throw new Error(t("文件内容或状态已变，请重新生成建议"))
    const offset = range ? view.state.doc.lineAt(range.from).number - 1 : 0
    const added = lines.flatMap(line => line.kind === 'add' ? [line.newLine! + offset] : [])
    const changes = { from: range?.from ?? 0, to: range?.to ?? view.state.doc.length, insert: after }
    const changeSet = view.state.changes(changes)
    const next = changeSet.apply(view.state.doc)
    const line = added[0] ?? lines.find(row => row.kind === 'del')?.oldLine ?? 1
    const anchor = next.line(Math.min(line, next.lines)).from
    const selection = target && target !== 'all' ? { anchor: target.from, head: target.to } : { anchor }
    store.checkpoint(doc.id)
    view.dispatch({ changes: changeSet, selection, effects: EditorView.scrollIntoView(selection.anchor, { y: 'center' }),
      annotations: isolateHistory.of('full'), userEvent: 'input.aiEdit' })
    clear()
    setOpen(false)
    setRecent({ id: doc.id, lines, added, snapshot: view.state.doc })
  }

  // Listen only to new final replies, without re-rendering the editor on streaming tokens.
  const latest = useRef({ commit, report })
  latest.current = { commit, report }
  useEffect(() => {
    if (!doc || !stream) return
    return stream.listen((items, previous) => {
      const reply = items.at(-1)
      if (!previous?.length || reply?.type !== 'turn' || reply.who !== 'agent' || !reply.final) return
      if (previous.some(item => item.id === reply.id && item.type === 'turn' && item.final)) return
      const request = scriptEditForReply(store.$editRequests.get(), items, doc.scope.key, reply.id)
      if (!request?.source || request.documentId !== doc.id) return
      if (request.source === 'linked') {
        const user = items.findLast(item => item.type === 'turn' && item.who === 'user')
        if (user?.type !== 'turn' || user.text.replace(/\r\n/g, '\n') !== request.prompt.replace(/\r\n/g, '\n')) return
      }
      try {
        store.applyReply(request.id, doc.scope.key, reply.text, (after, lines) => {
          const target = request.source === 'plot' ? reviewedRange(request.baseline, after, request.selection.from, request.selection.text) : undefined
          latest.current.commit({ after, lines, target })
          if (!target || !request.redrawCellId) return
          const live = store.current(doc.scope.key)
          const data = plotSignature(request.selection.text, request.language)
          if (!data || plotSignature(target.text, request.language) !== data || live?.id !== request.documentId ||
              live.lastRun?.cellId !== request.redrawCellId || live.text !== after) {
            latest.current.report(t("已修改草稿，绘图范围或数据已改变，请手动运行"))
            return
          }
          void store.run(live.id, target, request.redrawCellId).catch(error => latest.current.report(String(error)))
        })
      } catch (error) { latest.current.report(error instanceof Error ? error.message : String(error)) }
    })
  }, [stream, store, doc?.id, doc?.scope.key])

  function revert() {
    const view = editor.current
    if (view && current && view.state.doc === current.snapshot && !view.composing) {
      undo(view)
      view.focus()
    }
  }
  return { commit, current, open, setOpen, revert }
}
