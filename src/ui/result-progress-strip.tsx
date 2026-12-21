import { useEffect, useState } from "react"
import type { ResultProgress, StepState } from "./result-progress.js"
import { t, tf } from "./i18n/index.js"

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  const two = (n: number) => String(n).padStart(2, "0")
  return (
    <span className="result-clock">
      {seconds >= 3600 ? Math.floor(seconds / 3600) + ":" : ""}
      {two(Math.floor(seconds / 60) % 60)}:{two(seconds % 60)}
    </span>
  )
}

function statusLabel(state: StepState) {
  return {
    running: t("运行中"),
    done: t("已完成"),
    paused: t("已暂停"),
    waiting: t("等待执行"),
    interrupted: t("已中断"),
    failed: t("运行失败"),
    stale: t("待更新"),
    unknown: t("待确认"),
    blocked: t("受阻"),
    skipped: t("已跳过"),
  }[state]
}

export function ResultState({ state }: { state: StepState }) {
  return (
    <span className="result-state" data-state={state}>
      <span aria-hidden="true">
        {
          {
            done: "✓",
            waiting: "○",
            running: "",
            failed: "!",
            interrupted: "■",
            paused: "Ⅱ",
            stale: "↻",
            blocked: "!",
            skipped: "–",
            unknown: "?",
          }[state]
        }
      </span>
      {statusLabel(state)}
    </span>
  )
}

export function ResultProgressStrip({
  progress,
  remoteLabel,
  disconnected,
  report,
  awaitingInput,
}: {
  progress: ResultProgress
  remoteLabel?: string | undefined
  disconnected?: boolean | undefined
  report?: boolean
  awaitingInput?: boolean | undefined
}) {
  const { state, completed, total, current, source } = progress
  if (!progress.rows.length && !disconnected) return null
  let status = statusLabel(state)
  if (disconnected) status = t("连接中断")
  else if (awaitingInput && state !== "done") status = t("等待确认")
  else if (state === "running") status = t("分析中")
  else if (state === "waiting" && completed) status = t("未完成")
  else if (state === "done" && !total) status = t("执行记录")
  const scope = source === "route" ? t("路线") : source === "checklist" ? t("清单进度") : ""
  return (
    <section className="result-progress" aria-label={t("分析进度")} data-state={state}>
      <div className="result-progress-head" aria-live="polite">
        <span>{[remoteLabel || t("本机"), status].join(" · ")}</span>
        {!!progress.rows.length && (
          <span>
            {[scope, total ? tf("已完成 {0} / {1}", completed, total) : tf("已完成 {0} 步", completed)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>
      {!!total && <progress max={total} value={completed} aria-label={t("分析进度")} />}
      {current && (
        <div className="result-current">
          <span className="result-spinner" aria-hidden="true" />
          <span data-authored="1">{current.title}</span>
          {current.since !== undefined && <Clock key={current.since} since={current.since} />}
        </div>
      )}
      {report && progress.partial && <p className="hint">{t("阶段性报告 · 仅展示已有结果")}</p>}
    </section>
  )
}
