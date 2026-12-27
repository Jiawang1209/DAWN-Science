import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { reviewedRange, type ReviewRun, scriptEditDiff, scriptEditResult, type ScriptEditRequest, type ScriptDiffLine } from './code-editor-ai.js'
import { blockStarts, acceptBlocks, type PreparedRevision, type Revision } from './code-revisions.js'
import { Button } from './primitives.js'
import { 关闭图标 } from './icons.js'
import { reviewCue } from './literature-checks.js'
import { t, tf } from './i18n/index.js'

/** Keep three lines around each change. Hidden rows are never removed from the candidate. */
export function DiffLines({ lines, omitted, update }: {
  lines: ScriptDiffLine[]; omitted: number[]; update?: (next: number[]) => void
}) {
  const [full, setFull] = useState(false)
  const [current, setCurrent] = useState(0)
  const container = useRef<HTMLDivElement>(null)
  const { blocks, rows } = useMemo(() => {
    const blocks = blockStarts(lines)
    const rows: (number | { hidden: number })[] = []
    for (let i = 0; i < lines.length;) {
      if (lines[i]!.kind !== 'context') {
        rows.push(i++)
        continue
      }
      const start = i
      while (i < lines.length && lines[i]!.kind === 'context') i++
      const left = start === 0 ? start : start + 3
      const right = i === lines.length ? i : i - 3
      for (let j = start; j < i;) {
        if (!full && j === left && right - left > 1) {
          rows.push({ hidden: right - left })
          j = right
        } else rows.push(j++)
      }
    }
    return { blocks, rows }
  }, [lines, full])
  useEffect(() => {
    container.current?.querySelector<HTMLElement>(`[data-row="${blocks[current]}"]`)?.scrollIntoView?.({ block: 'center' })
  }, [current, blocks])
  const ignored = useMemo(() => {
    const result = new Set<number>()
    for (const start of omitted) {
      for (let i = start; i < lines.length && lines[i]!.kind !== 'context'; i++) result.add(i)
    }
    return result
  }, [lines, omitted])
  const toggle = full || rows.length < lines.length
  return <>
    {toggle || blocks.length > 1 ? <div className="code-editor-diff-nav">
      {blocks.length > 1 ? <>
        <Button size="sm" variant="ghost" disabled={current === 0} onClick={() => setCurrent(current - 1)}>{t("前一处变更")}</Button>
        <span aria-live="polite">{current + 1} / {blocks.length}</span>
        <Button size="sm" variant="ghost" disabled={current + 1 === blocks.length} onClick={() => setCurrent(current + 1)}>{t("后一处变更")}</Button>
      </> : null}
      {update && blocks.length > 1 ? <label>
        <input type="checkbox" checked={!omitted.includes(blocks[current]!)}
          onChange={event => update(event.target.checked ? omitted.filter(i => i !== blocks[current]) : [...omitted, blocks[current]!])} />
        {tf("采用此处（已选 {0}/{1}）", blocks.length - omitted.length, blocks.length)}
      </label> : null}
      {toggle ? <Button size="sm" variant="ghost" onClick={() => setFull(!full)}>{full ? t("折叠未改行") : t("显示完整代码")}</Button> : null}
    </div> : null}
    <div ref={container} className="code-editor-diff-lines" tabIndex={0}>
      {rows.map((row, index) => {
        if (typeof row !== 'number') return <div key={'gap-' + index} className="code-editor-diff-gap">{tf("已折叠 {0} 行未改代码", row.hidden)}</div>
        const line = lines[row]!
        return <div key={row} data-row={row} data-omitted={ignored.has(row) || undefined} className="code-editor-diff-line" data-kind={line.kind} data-current={row === blocks[current] || undefined}>
          <span className="code-editor-diff-number">{line.oldLine ?? ''}</span>
          <span className="code-editor-diff-number">{line.newLine ?? ''}</span>
          <span className="code-editor-diff-sign">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>
          <code className="code-editor-diff-text">{line.text || ' '}</code>
        </div>
      })}
    </div>
  </>
}

function runLabel(target: ReviewRun) {
  if (target === 'all') return t("应用并运行整个脚本")
  return target.fromLine === target.toLine ? tf("应用并运行 L{0}", target.fromLine) : tf("应用并运行 L{0}–{1}", target.fromLine, target.toLine)
}
export function CodeEditorDiff({ request, code, onApply, onClose, problem, targetLabel, canRun }: {
  request: ScriptEditRequest
  code: string
  onApply: (mode: 'document' | 'selection', omitted?: number[], run?: ReviewRun) => void
  canRun?: boolean
  onClose: () => void
  problem?: string | undefined
  targetLabel?: string | undefined
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<'document' | 'selection'>('document')
  const [omitted, setOmitted] = useState<number[]>([])
  useEffect(() => { setMode('document'); setOmitted([]) }, [request.id, code])
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    // Lazy highlighting can replace the trigger's inner subtree while this modal is open.
    const openerBlock = opener?.closest<HTMLElement>('[data-code-highlighted]')
    const node = dialog.current
    node?.showModal()
    return () => {
      node?.close()
      const target = opener?.isConnected ? opener : openerBlock?.isConnected
        ? openerBlock.querySelector<HTMLButtonElement>('button.code-edit-action:not(:disabled)') : undefined
      target?.focus()
    }
  }, [])
  const review = useMemo(() => {
    try {
      const candidate = scriptEditResult(request, code, mode)
      const lines = scriptEditDiff(request.baseline, candidate)
      return {
        lines,
        target: mode === 'selection' ? reviewedRange(request.baseline, candidate, request.selection.from, request.selection.text)
          : candidate.trim() ? 'all' as const : undefined,
        added: lines.filter(line => line.kind === 'add').length,
        deleted: lines.filter(line => line.kind === 'del').length,
        changed: candidate !== request.baseline,
      }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }, [request, code, mode])
  const failure = problem ?? review.error
  const unavailable = Boolean((review.lines && omitted.length >= blockStarts(review.lines).length) || failure || !review.changed || !((review.added ?? 0) + (review.deleted ?? 0)))
  const target = canRun && request.source !== 'literature' && !omitted.length ? review.target : undefined
  const fromLine = request.selection.fromLine ?? request.baseline.slice(0, request.selection.from).split('\n').length
  const toLine = request.selection.toLine ?? fromLine + request.selection.text.split('\n').length - 1
  return createPortal(<dialog ref={dialog} className="code-editor-diff" aria-label={t("审阅脚本修改")}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <header>
      <strong>{t("审阅脚本修改")}</strong>
      <Button variant="ghost" size="icon" aria-label={t("收起差异预览")} onClick={onClose}><关闭图标 /></Button>
    </header>
    <div className="code-editor-diff-meta">
      <span>{tf("修改目标：{0}", targetLabel ?? request.label)}</span>
      <span>{request.source === 'insert' ? tf("仅插入新代码，起始位置 L{0}", fromLine) : request.source === 'linked' ? t("基于发送时的完整草稿") : tf("原选区：L{0}–{1}", fromLine, toLine)}</span>
    </div>
    {request.source==='literature' && <div className="lit-diff-check">
      {request.studyReview && <details><summary>{tf("文献参考 {0}",request.studyReview.sources.length)}</summary>
        {request.studyReview.sources.map((source,i)=><div key={i}>{source}</div>)}</details>}
      <p>{reviewCue(code,!!request.studyReview?.figure)}</p>
    </div>}
    {(!request.source || request.source === 'selection') ? <fieldset className="code-editor-diff-modes">
      <legend>{t("应用范围")}</legend>
      <label>
        <input type="radio" name={`script-edit-mode-${request.id}`} checked={mode === 'document'} onChange={() => { setOmitted([]); setMode('document') }} />
        {t("更新完整脚本")}
      </label>
      <label>
        <input type="radio" name={`script-edit-mode-${request.id}`} checked={mode === 'selection'} onChange={() => { setOmitted([]); setMode('selection') }} />
        {t("仅替换所选代码")}
      </label>
    </fieldset> : null}
    {!failure && (!request.source || request.source === 'selection') && mode === 'document' && review.lines?.some(line =>
      line.kind === 'del' && line.oldLine !== undefined && (line.oldLine < fromLine || line.oldLine > toLine)
    ) ? <p role="status" className="code-editor-diff-warning">{t("完整脚本会改动选区以外的行。如果回复只有片段，请改选「仅替换所选代码」。")}</p> : null}
    {failure ? <p className="field-error" role="alert">{failure}</p> : null}
    {!failure && !review.changed ? <p role="status">{t("AI 回复与原脚本相同，没有可应用的修改")}</p> : null}
    {review.changed && review.lines ? <>
      <p className="code-editor-diff-meta">{tf("新增 {0} 行，删除 {1} 行", review.added!, review.deleted!)}</p>
      <DiffLines key={mode} lines={review.lines} omitted={omitted} update={setOmitted} />
    </> : null}
    <p className="hint">{target ? t("运行使用当前内核，脚本不会自动保存。") : t("确认差异后，修改将进入原脚本草稿；保存和运行仍由你操作。")}</p>
    <footer>
      <Button variant="ghost" size="sm" onClick={onClose}>{t("暂不应用")}</Button>
      {target ? <Button size="sm" disabled={unavailable} onClick={() => onApply(mode, omitted, target)}>{runLabel(target)}</Button> : null}
      <Button variant="primary" size="sm" disabled={unavailable} onClick={() => { if (!unavailable) omitted.length ? onApply(mode, omitted) : onApply(mode) }}>{t("应用到原脚本")}</Button>
    </footer>
  </dialog>, document.body)
}

export function RevisionReview({ changes: files, title, close, apply, target }: {
  changes: PreparedRevision[]; title: string; close: () => void; apply: (changes: Revision[], run?: ReviewRun) => void
  target?: ReviewRun | undefined
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [excluded, setExcluded] = useState<string[]>([])
  const [omitted, setOmitted] = useState<Record<string, number[]>>({})
  const [error, setError] = useState('')
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  const selected = files.filter(file => !excluded.includes(file.id) && (omitted[file.id]?.length ?? 0) < blockStarts(file.lines).length)
  const run = selected.length === 1 && !omitted[selected[0]!.id]?.length ? target : undefined
  function accept(execute?: ReviewRun) {
    try {
      apply(selected.map(file => ({ ...file, after: acceptBlocks(file.before, file.after, omitted[file.id] ?? [], file.lines) })), execute)
      close()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  return createPortal(<dialog className="code-editor-diff" aria-label={title} ref={dialog} onCancel={close}>
    <header><strong>{title}</strong><Button size="sm" onClick={close}>{t("暂不应用")}</Button></header>
    <div className="revision-files">{files.map(file => <section key={file.id}>
      <label>
          <input type="checkbox" checked={!excluded.includes(file.id)} onChange={e =>
        setExcluded(e.target.checked ? excluded.filter(id => id !== file.id) : [...excluded, file.id])} />{file.label}</label>
      {!excluded.includes(file.id) ? <DiffLines lines={file.lines} omitted={omitted[file.id] ?? []}
        update={values => setOmitted({ ...omitted, [file.id]: values })} /> : null}
    </section>)}</div>
    {error ? <p role="alert" className="field-error">{error}</p> : null}
    <footer><span className="hint">{run ? t("运行使用当前内核，脚本不会自动保存。") : t("只更新草稿，不保存或运行")}</span>
      {run ? <Button size="sm" onClick={() => accept(run)}>{runLabel(run)}</Button> : null}
      <Button size="sm" variant="primary" disabled={!selected.length} onClick={() => accept()}>{t("采用勾选的变更")}</Button>
    </footer>
  </dialog>, document.body)
}

export function AppliedDiff({ lines, close }: { lines: ScriptDiffLine[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return createPortal(<dialog className="code-editor-diff" aria-label={t("AI 变更")} ref={dialog} onCancel={close}>
    <header><strong>{t("AI 变更")}</strong>
      <Button size="icon" variant="ghost" aria-label={t("收起差异预览")} onClick={close}><关闭图标 /></Button>
    </header>
    <DiffLines lines={lines} omitted={[]} />
  </dialog>, document.body)
}
