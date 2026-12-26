import { computed } from 'nanostores'
import { useId, useLayoutEffect, useRef, useState } from "react"
import { useStore } from "@nanostores/react"
import type { GoalChange, SessionProgress } from "../protocol/session-progress.js"
import { $团队, 主槽 } from "./state/transcript.js"
import { approvedPlanRows } from "./approved-plan-model.js"
import type { WorkbenchClient } from "./client.js"
import { SessionDiscussionLink } from "./session-discussion.js"
import { Button } from "./primitives.js"
import { 下拉图标 } from "./icons.js"
import { t } from "./i18n/index.js"

const $latestResearchSummary = computed(主槽.$items, items =>
  items.findLast(item => item.type === "researchSummary")?.id,
)

function Glyph({ kind }: { kind: "list" | "target" | "pause" | "resume" | "edit" | "clear" }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "list" ? (
        <>
          <circle cx="4" cy="6" r="2" />
          <circle cx="4" cy="14" r="2" />
          <path d="M10 6h7M10 14h7" />
        </>
      ) : kind === "target" ? (
        <path d="M10 2a8 8 0 1 0 8 8M10 6a4 4 0 1 0 4 4M10 10l5-5m0 0V2l-2 2v3h3l2-2z" />
      ) : kind === "edit" ? (
        <path d="m3 17 1-4 10-10a2.12 2.12 0 0 1 3 3L7 16zM12.5 4.5l3 3" />
      ) : kind === "clear" ? (
        <path d="M3 5h14M7 5V3h6v2m-8 0 .8 11a1.3 1.3 0 0 0 1.3 1.2h5.8a1.3 1.3 0 0 0 1.3-1.2L15 5M8.5 8.5v5m3-5v5" />
      ) : (
        <>
          <circle cx="10" cy="10" r="8" />
          <path d={kind === "pause" ? "M8 7v6m4-6v6" : "M8 6.5v7l5-3.5z"} />
        </>
      )}
    </svg>
  )
}

type Change = (change: GoalChange) => Promise<void>
type Goal = NonNullable<SessionProgress["goal"]>
function GoalStrip({ goal, running, onChange }: { goal: Goal; running: boolean; onChange: Change }) {
  const [edit, setEdit] = useState<{ text: string; revision: number }>()
  const [confirm, setConfirm] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const active = goal.phase === "active"
  const action = active ? t("暂停自动继续") : t("恢复目标执行")
  const label = active
    ? goal.review === "checking" ? t("独立复核中") : goal.review === "repair" ? t("返修中") : t("进行中的目标")
    : goal.phase === "blocked" ? t("目标受阻") : t("目标已暂停")
  function cancel() {
    setEdit(undefined)
    setConfirm(undefined)
    setError("")
  }
  async function change(command: GoalChange) {
    setBusy(true)
    try {
      await onChange(command)
      cancel()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const startEdit = () => setEdit({ text: goal.objective, revision: goal.revision })
  return (
    <section className="progress-strip goal-strip" data-phase={goal.phase} aria-label={t("持续目标")}>
      {edit ? (
        <div className="goal-line goal-edit">
          <textarea
            className="control"
            aria-label={t("目标内容")}
            value={edit.text}
            maxLength={4000}
            rows={2}
            onChange={(e) => setEdit({ ...edit, text: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation()
                cancel()
              }
            }}
          />
          <Button
            size="sm"
            disabled={busy || !edit.text.trim()}
            onClick={() => void change({ action: "edit", revision: edit.revision, objective: edit.text })}
          >
            {t("更新目标")}
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={cancel}>
            {t("取消")}
          </Button>
        </div>
      ) : confirm !== undefined ? (
        <div className="goal-line goal-edit">
          <span>{t("清除目标并取消后续自动执行？当前轮和已有文件不受影响。")}</span>
          <Button size="sm" disabled={busy} onClick={() => void change({ action: "clear", revision: confirm })}>
            {t("确认清除")}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={cancel}>
            {t("取消")}
          </Button>
        </div>
      ) : (
        <div className="goal-line">
          <Glyph kind="target" />
          <strong aria-live="polite">{label}</strong>
          <Button
            className="goal-text"
            variant="ghost"
            size="inline"
            data-tooltip={goal.objective}
            onClick={startEdit}
          >
            <span data-authored="1">{goal.objective}</span>
          </Button>
          <div className="goal-actions">
            <Button
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={t("调整目标")}
              data-tooltip={t("调整目标")}
              onClick={startEdit}
            >
              <Glyph kind="edit" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={busy}
              className="goal-clear"
              aria-label={t("清除目标")}
              data-tooltip={t("清除目标")}
              onClick={() => setConfirm(goal.revision)}
            >
              <Glyph kind="clear" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={busy || (!active && running)}
              className="goal-toggle"
              aria-label={action}
              data-tooltip={action}
              onClick={() => void change({ action: active ? "pause" : "resume", revision: goal.revision })}
            >
              <Glyph kind={active ? "pause" : "resume"} />
            </Button>
          </div>
        </div>
      )}
      {edit ? <p>{t("保存后暂停自动继续，恢复时使用新目标。")}</p> : null}
      {(!active || !running) && goal.note ? <p data-authored="1">{goal.note}</p> : null}
      {!active && running ? <p>{t("当前轮仍在执行，结束后不会自动继续。")}</p> : null}
      {error ? (
        <p role="alert" data-authored="1">
          {error}
        </p>
      ) : null}
    </section>
  )
}

export function SessionProgressDock({
  owner,
  client,
  onChange,
  onTeam,
}: {
  owner: string
  client?: WorkbenchClient
  onChange: Change
  onTeam: () => void
}) {
  const progress = useStore(主槽.$progress)
  const team = useStore($团队)
  const [collapsed, setCollapsed] = useState(false)
  const id = useId()
  const goal = progress?.goal
  const running = !!progress?.running
  const showTeam =
    team?.captainSessionId === owner &&
    !team.finishedAt &&
    team.approvedPlan?.owner === owner &&
    team.approvedPlan.teamId === team.id
  const teamRows = !showTeam ? [] : team.approvedPlan?.reviewCycle
    ? approvedPlanRows(team)
    : team.tasks.map(task => ({task, accepted: task.receipt?.state === "accepted", returned: false, review: false}))
  const rows = showTeam
    ? teamRows.map(({task, accepted, returned, review}) => ({
        content: task?.subject ?? t("任务映射缺失"),
        role: team.approvedPlan?.reviewCycle ? (review ? "Reviewer" : "Worker") : undefined,
        status:
          !task ? "review" : returned ? "returned" :
          team.approvedPlanPaused && ["claimed", "in_progress"].includes(task.status)
            ? "paused"
            : task.status === "claimed"
              ? "in_progress"
              : task.status === "completed" && !accepted
                ? "review"
                : task.status,
      }))
    : (progress?.todos ?? []).map((item) => ({
        ...item,
        role: undefined,
        status: !running && item.status === "in_progress" ? "paused" : item.status,
      }))
  const list = useRef<HTMLUListElement>(null)
  const working = rows.findIndex((row) => row.status === "in_progress")
  const revealRepairs = !showTeam && goal?.review === "repair" && working < 0
  const current = revealRepairs ? rows.findIndex((row) => row.status === "pending") : working
  // 折叠只属于这一份清单。换任务后第一份清单要可见，原任务更新时尊重手动折叠。
  const hasRows = rows.length > 0
  const latest = useStore($latestResearchSummary)
  const delivered = showTeam && latest === "research-summary:" + team.id + ":" + team.approvedPlan?.planVersion
  // Make room for the automatic summary once, while preserving manual re-opening.
  useLayoutEffect(() => {
    if (delivered) setCollapsed(true)
  }, [delivered, latest])
  useLayoutEffect(() => {
    if (!hasRows) setCollapsed(false)
  }, [hasRows])
  useLayoutEffect(() => {
    const parent = list.current
    const row = parent?.children[current]
    if (!parent || !row || collapsed) return
    const box = parent.getBoundingClientRect(),
      item = row.getBoundingClientRect()
    if (revealRepairs) parent.scrollTop += item.top - box.top
    else if (item.bottom > box.bottom) parent.scrollTop += item.bottom - box.bottom
    else if (item.top < box.top) parent.scrollTop -= box.top - item.top
  }, [current, collapsed, revealRepairs])
  const labels: Record<string, string> = {
    completed: showTeam ? t("已验收") : t("已完成"),
    in_progress: t("进行中"),
    pending: t("待处理"),
    paused: t("未完成"),
    failed: t("执行失败"),
    cancelled: t("已取消"),
    review: t("待验收"),
    returned: t("要求返工"),
  }
  const counts = Object.entries(labels).flatMap(([status, label]) => {
    const n = rows.filter((row) => row.status === status).length
    return n ? [{ status, text: n + " " + label }] : []
  })
  const heading = showTeam ? t("协作任务") : t("任务")
  const visible = goal && goal.phase !== "complete"
  const stage = progress?.preparingChecklist ? "checklist" : progress?.planningStage
  const preparing = !showTeam && !hasRows && stage
  const discussion = client && team?.captainSessionId === owner && !team.scienceBatch &&
    (showTeam && team.approvedPlan?.reviewCycle || !hasRows && !preparing && (team.pipeline || team.approvedPlan?.reviewCycle))
    ? <SessionDiscussionLink key={team.id} client={client} owner={owner} teamId={team.id} onTeam={onTeam}/> : null
  if (!hasRows && !visible && !preparing && !discussion) return null
  return (
    <div className="session-progress">
      {preparing ? (
        <div className="progress-strip checklist-start" role="status" data-stage={stage}>
          <Glyph kind="list" />
          <strong>{heading}</strong>
          <span>{stage === "reviewing" ? t("正在梳理需求…")
            : stage === "incorporating" ? t("正在根据回答整理步骤…") : t("正在整理步骤…")}</span>
        </div>
      ) : null}
      {discussion && !hasRows ? <section className="progress-strip">{discussion}</section> : null}
      {rows.length ? (
        <section className="progress-strip">
          <Button
            variant="ghost"
            size="inline"
            className="progress-heading"
            onClick={() => setCollapsed(!collapsed)}
            aria-expanded={!collapsed}
            aria-controls={id}
          >
            <Glyph kind="list" />
            <strong>{heading}</strong>
            <span className="progress-counts" aria-live="polite">
              {counts.map(({ status, text }) => (
                <span key={status} data-state={status}>
                  {text}
                </span>
              ))}
            </span>
            {collapsed && current >= 0 ? (
              <span className="progress-current" data-authored="1">
                {rows[current]!.role ? rows[current]!.role + " · " : null}{rows[current]!.content}
              </span>
            ) : null}
            {rows.length > 1 && rows.length <= 12 ? (
              <span className="progress-steps" aria-hidden="true">
                {rows.map((row, i) => (
                  <span key={i} data-state={row.status} />
                ))}
              </span>
            ) : null}
            <下拉图标 />
          </Button>
          <div id={id} hidden={collapsed}>
            {discussion}
            <ul ref={list}>
              {rows.map((row, i) => (
                <li key={i} data-state={row.status}>
                  <span className="progress-mark" role="img" aria-label={labels[row.status]} />
                  <span data-authored="1">{row.role ? <strong>{row.role} · </strong> : null}{row.content}</span>
                </li>
              ))}
            </ul>
            {showTeam && !discussion ? (
              <Button size="xs" variant="ghost" onClick={onTeam}>
                {t("查看协作记录")}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}
      {visible ? <GoalStrip goal={goal} running={running} onChange={onChange} /> : null}
    </div>
  )
}
