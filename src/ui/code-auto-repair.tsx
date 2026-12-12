import { useEffect, useRef, useState } from 'react'
import type { CodeDocument, CodeEditorStore, CodeSelection } from './state/code-editor.js'
import type { Cell } from '../protocol/notebook-cells.js'
import { Button } from './primitives.js'
import { kernelIssue } from './code-navigation.js'
import { reviewedRange, scriptEditDiff, needsReview } from './code-editor-ai.js'
import { unfence } from './code-revisions.js'
import type { DirectChange } from './code-direct-edit.js'
import { t, tf } from './i18n/index.js'

// Deliberately small grammar. No strings, member access, shell escapes, dynamic calls or imports.
export function retryable(code: string, language: string) {
  if (!code.trim() || code.length > 2000 || (language !== 'python' && language !== 'R')) return false
  const lines = code.trim().split(/\r?\n/)
  if (lines.length > 12) return false
  return lines.every((raw) => {
    let line = raw.trim()
    if (!line) return true
    const assignment = /^([A-Za-z][\w]*)\s*(=|<-)\s*/.exec(line)
    if (assignment) {
      if (assignment[2] === '<-' && language !== 'R') return false
      line = line.slice(assignment[0].length)
    }
    const output = /^print\(([^()]*)\)$/.exec(line)
    if (output) line = output[1]!.trim()
    return (
      !!line &&
      !/\*\*|\/\/|\+\+|--|\b(?:import|from|del|global|return|raise|yield|quit|exit|break|next|pass)\b/.test(
        line,
      ) &&
      /^[+-]?(?:[A-Za-z]\w*|\d{1,16}(?:\.\d{1,16})?)(?:[ \t]*[+*/-][ \t]*(?:[A-Za-z]\w*|\d{1,16}(?:\.\d{1,16})?))*$/.test(
        line,
      )
    )
  })
}

export function AutoRepair({
  doc,
  store,
  cells,
  commit,
  close,
  interrupt,
}: {
  doc: CodeDocument
  store: CodeEditorStore
  cells: readonly Cell[]
  commit: (change: DirectChange) => void
  close: (reason?: string) => void
  interrupt: (() => void) | undefined
}) {
  const [attempts, setAttempts] = useState(0)
  const [step, setStep] = useState<{ id: string; attempt: number }>()
  const job = useRef({ cancelled: false, ticket: '', running: false })
  const start = useRef(doc)
  function cancel() {
    const j = job.current
    j.cancelled = true
    if (j.ticket && doc.scope.sessionId) void store.progress?.(doc.scope.sessionId, j.ticket, true).catch(() => {})
  }
  async function execute(attempt: number, selection?: CodeSelection, expectedCellId?: string) {
    const j = job.current
    if (j.cancelled) return
    setAttempts(attempt)
    j.running = true
    try {
      const id = await store.run(doc.id, selection, expectedCellId)
      if (!j.cancelled && id) setStep({ id, attempt })
      else if (!j.cancelled) close()
    } catch (e) {
      if (!j.cancelled) close(String(e))
    } finally {
      j.running = false
    }
  }
  useEffect(() => {
    // Defer past StrictMode's mount/cleanup probe, before launching real work.
    const timer = setTimeout(() => {
      const original = start.current
      const live = store.current(original.scope.key)
      if (live !== original || original.saving || original.running) return close(t("脚本状态已改变，请重试"))
      const code = original.selection?.text || original.text
      if (!retryable(code, original.language))
        return close(t("自动调试仅支持简单赋值、四则运算和 print，请手动运行其他代码"))
      void execute(0, original.selection)
    }, 0)
    job.current.cancelled = false
    return () => {
      clearTimeout(timer)
      cancel()
    }
  }, [])
  useEffect(() => {
    const j = job.current
    if (!step || j.cancelled || j.running) return
    const last = doc.lastRun
    if (
      !last ||
      last.cellId !== step.id ||
      last.snapshot !== doc.text ||
      last.language !== doc.language ||
      doc.saving ||
      doc.running
    ) {
      cancel()
      close(t("脚本状态已改变，请重试"))
      return
    }
    const cell = cells.find((c) => c.id === step.id)
    if (!cell || cell.status === 'running') {
      const timer = setTimeout(() => close(t("未取得执行结果，自动调试已停止")), 15000)
      return () => clearTimeout(timer)
    }
    if (cell.status === 'ok' || cell.interrupted) {
      close()
      return
    }
    if (j.ticket) return
    const issue = kernelIssue(doc, cell)
    if (!issue || step.attempt >= 3) {
      close(t("自动调试已停止，请检查报错"))
      return
    }
    const ticket = crypto.randomUUID()
    j.ticket = ticket
    void store
      .suggest(
        doc.id,
        'selection',
        {
          language: doc.language,
          selection: last.code,
          diagnostic: issue.message,
          instruction:
            'Correct only this failed fragment. Return the complete replacement, no prose. Use simple arithmetic, assignments and print only.',
        },
        ticket,
      )
      .then((raw) => {
        if (j.cancelled || j.ticket !== ticket) return
        const live = store.current(doc.scope.key)
        if (live?.id !== doc.id || live.lastRun !== last || live.text !== doc.text || live.running || live.saving)
          return close(t("脚本状态已改变，请重试"))
        const code = unfence(raw)
          .trim()
          .replace(/\r?\n/g, doc.text.includes('\r\n') ? '\r\n' : '\n')
        if (!retryable(code, doc.language) || code === last.code.trim())
          return close(t("建议超出自动执行范围或没有变化，请手动检查"))
        const from = last.selection ? last.from : 0
        if (from === undefined) return close(t("脚本状态已改变，请重试"))
        const prefix = doc.text.replace(/\r\n/g, '\n').slice(0, from)
        const offset = doc.text.includes('\r\n') ? prefix.replace(/\n/g, '\r\n').length : from
        if (doc.text.slice(offset, offset + last.code.length) !== last.code)
          return close(t("脚本状态已改变，请重试"))
        const replacement = code + (last.code.endsWith('\n') ? (last.code.endsWith('\r\n') ? '\r\n' : '\n') : '')
        const after = doc.text.slice(0, offset) + replacement + doc.text.slice(offset + last.code.length)
        const range = reviewedRange(doc.text, after, from, last.code)
        const lines = scriptEditDiff(doc.text, after)
        if (!range || needsReview(lines)) return close(t("建议超出自动执行范围或没有变化，请手动检查"))
        commit({ after, lines, target: last.selection ? range : 'all' })
        if (store.current(doc.scope.key)?.text !== after) return close(t("脚本状态已改变，请重试"))
        j.ticket = ''
        setStep(undefined)
        void execute(step.attempt + 1, last.selection ? range : undefined, step.id)
      })
      .catch((e) => {
        if (!j.cancelled) close(String(e))
      })
  }, [step, doc, cells])
  return (
    <div className="studio-row" role="status">
      <span>{tf("自动调试 · 已重试 {0}/3", attempts)}</span>
      <Button
        size="sm"
        onClick={() => {
          cancel()
          interrupt?.()
          close()
        }}
      >
        {t("结束自动调试")}
      </Button>
    </div>
  )
}
