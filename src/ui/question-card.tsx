import { useEffect, useMemo, useRef, useState } from "react"
import { useStore } from "@nanostores/react"
import { computed } from "nanostores"
import type { QuestionAction, QuestionAnswer, QuestionRecord } from "../protocol/index.js"
import { Button } from "./primitives.js"
import { 返回图标, 下拉图标, 关闭图标 } from "./icons.js"
import { t, tf } from "./i18n/index.js"
import { 在组词 } from "./ime.js"
import { questionDraftStore, type QuestionDraft } from "./question-drafts.js"

/** The same persisted collapse state owns the composer seat in every view. */
export function useQuestionTakeover(sessionId: string, records: readonly QuestionRecord[]) {
  const seat = useMemo(() => computed(records.map((record) => questionDraftStore(sessionId, record)),
    (...drafts) => drafts.some((draft) => !draft.collapsed)), [sessionId, records])
  return useStore(seat)
}

export function QuestionSummary({ record, expanded }: { record: QuestionRecord; expanded?: boolean | undefined }) {
  const status = record.state === "pending" ? t("等你回答") : record.state === "answered" ? t("已回答") : record.state === "cancelled" ? t("已取消提问") : t("提问已中断，请继续对话重新确认")
  return <details className="question-summary" open={expanded || undefined}><summary>{status} · {record.questions[0]?.header ?? t("澄清问题")}</summary>
    {record.questions.map((q) => {
      const a = record.answer?.answers.find((x) => x.id === q.id)
      return <div key={q.id}><p>{q.question}</p>{a ? <p className="hint">{record.modelAnswerIds?.includes(q.id) && <strong>{t("模型代答")} · </strong>}{[...a.selected, ...(a.custom ? [a.custom] : [])].join(" · ") || t("已跳过")}</p> : null}</div>
    })}
  </details>
}

function Countdown({ timer, takeOver }: {
  timer: NonNullable<QuestionRecord["step"]>["timer"]
  takeOver: () => void
}) {
  const remaining = () => typeof timer === "number" ? Math.max(0, Math.ceil((timer - Date.now()) / 1000)) : 0
  const [seconds, setSeconds] = useState(remaining)
  useEffect(() => {
    if (typeof timer !== "number") return
    const tick = setInterval(() => setSeconds(remaining()), 250)
    return () => clearInterval(tick)
  }, [timer])
  const paused = timer === "paused" || timer === "manual"
  const running = typeof timer === "number" && seconds > 0
  const hint = timer === "manual" ? t("需要你回答") : paused ? t("计时已暂停") :
    running ? tf("{0} 秒后模型代答", seconds) : t("模型正在代答…")
  const face = <span className="question-watch" data-mode={paused ? "paused" : running ? "running" : "generating"}
    role={paused ? "img" : "timer"} aria-label={hint} data-tooltip={paused ? hint : undefined}>
    <svg viewBox="0 0 30 34" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M12.5 1.8h5M15 2v2.8M25.5 7l1.5-1.5" />
      <circle cx="15" cy="19" r="12.5" opacity={paused ? 0.65 : 0.17} />
      {paused ? <path d="M12.5 15.5v7m5-7v7" /> :
        <circle className="question-watch-arc" cx="15" cy="19" r="12.5" transform="rotate(-90 15 19)"
          pathLength="60" strokeDasharray="60" strokeDashoffset={running ? 60 - seconds : 39} />}
      {timer === "generating" && <rect x="11" y="15" width="8" height="8" rx="1.6" fill="currentColor" stroke="none" />}
    </svg>
    {running && <span>{seconds}</span>}
  </span>
  if (paused) return face
  const action = running ? t("暂停计时") : t("停止代答")
  return <Button variant="ghost" size="icon" aria-label={action} data-tooltip={running ? t("倒计时结束后由模型代答，点击暂停计时") : action} onClick={takeOver}>{face}</Button>
}

function answerItem(question: QuestionRecord["questions"][number], value: QuestionDraft["drafts"][number]) {
  const custom = value.custom.trim()
  return { id: question.id, selected: value.skipped || (!question.multi_select && custom) ? [] : value.selected,
    ...(!value.skipped && custom ? { custom } : {}) }
}

export function QuestionCard({ sessionId, record, onAnswer, onStep }: {
  sessionId: string
  record: QuestionRecord
  onStep?: ((id: string, action: QuestionAction) => Promise<void>) | undefined
  onAnswer: (answer?: QuestionAnswer) => Promise<void>
}) {
  const store = useMemo(() => questionDraftStore(sessionId, record), [sessionId, record.requestId])
  const progress = useStore(store)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState("")
  const locked = useRef(false)
  const step = record.step
  const index = step?.index ?? progress.index
  const q = record.questions[index]!
  const previous = step?.answers.find(a => a.id === q.id)
  // Keep local edits visible while the host is still acknowledging the pause.
  const [editing, setEditing] = useState<string>()
  useEffect(() => setEditing(undefined), [q.id])
  const draft = previous && editing !== q.id ? { selected: previous.selected, custom: previous.custom ?? "", skipped: !previous.selected.length && !previous.custom } : progress.drafts[index]!
  const pausing = useRef<string | undefined>(undefined)
  const dispatch = async (action: QuestionAction) => {
    if (!onStep || locked.current) return
    if (action === "pause") {
      if (pausing.current === q.id || (step?.timer === "paused" && !previous)) return
      pausing.current = q.id
    } else { locked.current = true; setSending(true) }
    setProblem("")
    try { await onStep(q.id, action) }
    catch (error) { setProblem(error instanceof Error ? error.message : String(error)) }
    finally {
      if (action === "pause") pausing.current = undefined
      else { locked.current = false; setSending(false) }
    }
  }
  const move = (offset: 1 | -1) => {
    if (step) void dispatch(offset === 1 ? "forward" : "back")
    else store.set({ ...progress, index: index + offset })
  }
  const last = step
    ? record.questions.every(other => q.id === other.id || step.answers.some(a => a.id === other.id))
    : index === record.questions.length - 1
  const answered = (d: QuestionDraft["drafts"][number]) => d.selected.length > 0 || d.custom.trim().length > 0 || d.skipped
  const change = (next: Partial<typeof draft>) => {
    if (previous) setEditing(q.id)
    if (step) void dispatch("pause")
    store.set({ ...progress, drafts: progress.drafts.map((d, i) => i === index ? { ...draft, ...next, skipped: false } : d) })
    setProblem("")
  }
  const submit = async (drafts: QuestionDraft["drafts"], cancel = false) => {
    if (locked.current) return
    const missing = drafts.findIndex((d) => !answered(d))
    if (!cancel && missing >= 0) { store.set({ ...progress, drafts, index: missing }); return }
    locked.current = true; setSending(true); setProblem("")
    try {
      await onAnswer(cancel ? undefined : { answers: record.questions.map((question, i) => answerItem(question, drafts[i]!)) })
      // Stay frozen until the authoritative question event removes this card.
    } catch (error) {
      locked.current = false; setSending(false); setProblem(error instanceof Error ? error.message : String(error))
    }
  }
  const next = () => {
    if (!answered(draft) || sending) return
    if (step) void dispatch({ answer: answerItem(q, draft) })
    else if (index < record.questions.length - 1) store.set({ ...progress, index: index + 1 })
    else void submit(progress.drafts)
  }
  const skip = () => {
    if (step) { void dispatch({ answer: { id: q.id, selected: [] } }); return }
    const drafts = progress.drafts.map((d, i) => i === index ? { selected: [], custom: "", skipped: true } : d)
    store.set({ ...progress, drafts, index: Math.min(index + 1, record.questions.length - 1) })
    if (index === record.questions.length - 1) void submit(drafts)
  }
  return <section className="question-card" aria-label={t("澄清问题")} data-request-id={record.requestId}>
    <div className="question-card-head"><span>{q.header ?? t("澄清问题")}</span>
      <div className="question-head-actions">
        {step && (
          record.modelAnswerIds?.includes(q.id) ? <span>{t("模型代答")}</span> :
          <Countdown key={q.id} timer={step.timer} takeOver={() => void dispatch("pause")} />
        )}
        <Button variant="ghost" size="icon" aria-label={progress.collapsed ? t("展开提问") : t("收起提问")} disabled={sending} onClick={() => store.set({ ...progress, collapsed: !progress.collapsed })}><下拉图标 {...(progress.collapsed ? { className: "question-expand-icon" } : {})} /></Button>
        <Button variant="ghost" size="icon" aria-label={t("不再提问")} disabled={sending} onClick={() => void submit(progress.drafts, true)}><关闭图标 /></Button>
      </div>
    </div>
    {!progress.collapsed ? <>
      <div className="question-card-body" key={q.id}>
        <h3>{q.question}</h3>
        {q.options?.length ? <div className="question-options" role="group" aria-label={q.question}>
          {q.options.map((o, i) => <label key={o.label} className={draft.selected.includes(o.label) ? "question-option selected" : "question-option"}>
            <input className="control question-choice" type={q.multi_select ? "checkbox" : "radio"} name={`${sessionId}:${record.requestId}:${q.id}`} checked={draft.selected.includes(o.label)} disabled={sending}
              onChange={() => change({ selected: q.multi_select ? draft.selected.includes(o.label) ? draft.selected.filter((x) => x !== o.label) : [...draft.selected, o.label] : [o.label], custom: q.multi_select ? draft.custom : "" })} />
            <span className="question-number" aria-hidden>{i + 1}</span><span><strong>{o.label}</strong>{o.description ? <span className="question-description">{o.description}</span> : null}</span>
          </label>)}
        </div> : null}
      </div>
      <div className="question-card-footer">
        <textarea className="control question-answer" aria-label={t("输入你的答案")} placeholder={q.options?.length ? q.multi_select ? t("也可以输入或补充答案") : t("也可以直接输入答案") : t("输入你的答案")} value={draft.custom} disabled={sending} rows={1}
          onCompositionStart={() => { if (step && !previous) void dispatch("pause") }}
          onChange={(e) => change({ custom: e.target.value, selected: q.multi_select ? draft.selected : [] })}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !在组词(e)) { e.preventDefault(); next() } }} />
        <div className="question-card-actions">
          <div className="question-progress">
            <Button variant="ghost" size="icon" aria-label={t("上一题")} disabled={sending || index === 0} onClick={() => move(-1)}><返回图标 /></Button>
            <span>{index + 1}/{record.questions.length}</span>
            <Button variant="ghost" size="icon" aria-label={t("后一题")} disabled={sending || index === record.questions.length - 1} onClick={() => move(1)}><返回图标 className="question-next-icon" /></Button>
          </div>
          <div className="question-primary-actions">
          <Button variant="outline" size="xs" disabled={sending} onClick={skip}>{t("跳过")}</Button>
          <Button variant="primary" size="xs" disabled={sending || !answered(draft)} onClick={next}>{last ? t("提交答案") : t("下一题")}</Button>
          </div>
        </div>
        {problem ? <p className="question-card-problem caveat" role="alert">{problem}</p> : null}
      </div>
    </> : <div className="question-card-collapsed">
      <p className="hint">{t("等你回答")}</p>
      {problem ? <p className="question-card-problem caveat" role="alert">{problem}</p> : null}
    </div>}
  </section>
}
