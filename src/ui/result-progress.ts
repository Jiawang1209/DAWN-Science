import type { TranscriptItem } from "../protocol/index.js"
import type { AnalysisRoute, RouteStep } from "../protocol/analysis-route.js"
import type { SessionProgress } from "../protocol/session-progress.js"
import type { AnalysisStep } from "./conversation-code.js"
import { t, tf } from "./i18n/index.js"

export type StepState =
  | "done"
  | "running"
  | "waiting"
  | "failed"
  | "paused"
  | "stale"
  | "blocked"
  | "skipped"
  | "unknown"
  | "interrupted"
export type Activity = {
  items?: readonly TranscriptItem[] | undefined
  session?: SessionProgress | undefined
  route?: AnalysisRoute | undefined
  workingStepId?: string | undefined
  awaitingInput?: boolean | undefined
  disconnected?: boolean | undefined
}
export type ProgressRow = {
  id: string
  title: string
  state: StepState
  since?: number | undefined
  detail?: string | undefined
  summary?: string | undefined
  extra?: boolean
  itemId?: string | undefined
  step?: AnalysisStep | undefined
  tools?: string[]
  routeStep?: string
}

type Execution = Extract<TranscriptItem, { type: "tool" | "cell" }>
type Slot = { id: string; title: string; attempts: Execution[] }
type Plan = { slots: Slot[]; next: number }
type Input = { language?: unknown; analysisStep?: { number?: unknown; plan?: unknown }; command?: unknown }

function outcome(item: Execution): StepState {
  if (item.interrupted) return "interrupted"
  if (item.status === "running") return "running"
  if (
    item.type === "tool" &&
    item.status === "error" &&
    /^(?:提问须单独进行。)?本次调用未执行/.test(item.result ?? "")
  )
    return "blocked"
  // run_code returns tool success even for a kernel exception so the agent can repair it.
  if (item.type === "tool" && item.name === "run_code") {
    if (/^\[(?:python|R) 内核\]（已中断）/.test(item.result ?? "")) return "interrupted"
    if (/^\[(?:python|R) 内核\]（代码报错）/.test(item.result ?? "")) return "failed"
    if (item.status === "ok" && item.result === undefined) return "unknown"
  }
  return item.status === "error" ? "failed" : "done"
}

// The run_code contract scopes each plan to one user turn and language.
// Names are presentation only. Never match a file or a run by similar names.
function activitySlots(items: readonly TranscriptItem[]) {
  const plans = new Map<string, Plan>()
  let lastPlan: Slot[] = []
  const standalone: Slot[] = []
  let newTurn = false
  for (const item of items) {
    if (item.type === "turn" && item.who === "user") {
      plans.clear()
      newTurn = true
      continue
    }
    if (item.type !== "tool" && item.type !== "cell") continue
    const input = (item.type === "tool" ? item.input : undefined) as Input | undefined
    const language = item.type === "cell" ? item.language : input?.language
    const step = input?.analysisStep
    if (item.type === "tool" && item.name === "run_code" && step && (language === "python" || language === "R")) {
      const { number, plan } = step
      if (typeof number !== "number" || !Number.isInteger(number) || number < 1) continue
      if (
        number === 1 &&
        Array.isArray(plan) &&
        plan.length >= 2 &&
        plan.length <= 12 &&
        plan.every((name) => typeof name === "string" && name.trim() && name.length <= 80 && !/[\r\n]/.test(name))
      ) {
        if (!plans.has(language))
          plans.set(language, {
            next: 1,
            slots: plan.map((title, i) => ({ id: "plan:" + item.id + ":" + i, title, attempts: [] })),
          })
      }
      const current = plans.get(language)
      const slot = current?.slots[number - 1]
      if (!slot || !current || number !== current.next) continue
      if (newTurn) {
        standalone.length = 0
        newTurn = false
      }
      slot.attempts.push(item)
      if (outcome(item) === "done") current.next++
      lastPlan = [...plans.values()].flatMap((p) => p.slots)
      continue
    }
    let title: string
    if (item.type === "tool" && item.name === "bash") {
      const path =
        typeof input?.command === "string" &&
        input.command
          .trim()
          .match(
            /^(?:[^\s;&|]*\/)?(?:python(?:3(?:\.\d+)?)?|Rscript)\s+(?:--vanilla\s+)?["']?([^"'\n;&|<>]+?\.(?:py|r))["']?(?:\s|$)/i,
          )?.[1]
      if (!path) continue
      title = path.split("/").pop()!
    } else if (item.type === "cell" || item.name === "run_code") {
      title = tf("{0} 代码", language === "R" ? "R" : language === "python" ? "Python" : t("内核"))
    } else continue
    if (newTurn) {
      standalone.length = 0
      newTurn = false
    }
    if (!plans.size) lastPlan = []
    standalone.push({ id: "live:" + item.id, title, attempts: [item] })
  }
  return { plan: lastPlan, standalone, newTurn }
}

const recordedState = (step: AnalysisStep): StepState => (step.failed ? "failed" : step.stale ? "stale" : "done")

function routeState(s: RouteStep, step: AnalysisStep | undefined, activity: Activity): StepState {
  if (s.status === "skipped") return "skipped"
  if (s.id === activity.workingStepId) return activity.awaitingInput ? "blocked" : "running"
  if (step?.failed || s.execution.state === "failed") return "failed"
  if (s.needsReview || step?.stale) return "stale"
  if (s.status === "blocked" || s.blockers.length) return "blocked"
  if (s.execution.state === "completed") return "done"
  if (s.status === "in_progress" || s.execution.state === "partial") return "paused"
  return s.status === "delivered" ? "unknown" : "waiting"
}

function overallState(counted: ProgressRow[], current: ProgressRow | undefined, activity: Activity): StepState {
  if (activity.disconnected) return "unknown"
  if (current) return "running"
  const phase = activity.session?.goal?.phase
  if (phase === "paused" || phase === "blocked") return phase
  const issue = counted.find((row) => ["failed", "interrupted", "stale", "blocked", "unknown"].includes(row.state))
  if (issue) return issue.state
  if (counted.some((row) => row.state === "paused")) return "paused"
  return counted.some((row) => row.state === "waiting") ? "waiting" : "done"
}

export function resultProgress(steps: readonly AnalysisStep[], activity: Activity) {
  const { items = [], session, route, workingStepId, awaitingInput, disconnected } = activity
  const { plan, standalone, newTurn } = activitySlots(items)
  const byTool = new Map<string, AnalysisStep>(),
    byRun = new Map<string, AnalysisStep>()
  const used = new Set<string>()
  for (const step of steps) {
    if (step.tool) byTool.set(step.tool, step)
    if (step.latestTool) byTool.set(step.latestTool, step)
    if (step.run) byRun.set(step.run, step)
    if (step.latestRun) byRun.set(step.latestRun, step)
  }
  function row(slot: Slot): ProgressRow {
    const item = slot.attempts.at(-1)
    if (!item) return { id: slot.id, title: slot.title, state: "waiting" }
    const tools = slot.attempts.filter((x) => x.type === "tool").map((x) => x.id)
    const step =
      item.type === "cell"
        ? (item.runId && byRun.get(item.runId)) || undefined
        : (byTool.get(item.id) ?? tools.map((id) => byTool.get(id)).find(Boolean))
    if (step) used.add(step.execution)
    let state = outcome(item)
    // While retrying, the catalog can still describe the previous attempt.
    const current = step && (item.type === "cell" || (step.latestTool ?? step.tool) === item.id)
    if (current && state !== "running" && state !== "interrupted") state = recordedState(step)
    const detail =
      (state === "failed" || state === "blocked") && item.type === "tool" && !(current && step.failed)
        ? item.result?.slice(0, 600)
        : undefined
    const summary =
      state === "done" && item.type === "tool" && item.name === "run_code" && !current
        ? item.result
            ?.replace(/^\[(?:python|R) 内核\]\n/, "")
            .replace(/^（生成了一张 image\/[^，\n]+，已经显示在对话里；图本身不放进这里）$/gm, "")
            .split(/\n(?:\[执行核对\]|下一步 \d+\/\d+：|计划步骤已执行完毕，)/, 1)[0]
            ?.trim()
            .slice(0, 320)
        : undefined
    return {
      id: slot.id,
      title: slot.id.startsWith("plan:") ? slot.title : (step?.title ?? slot.title),
      state,
      step: current && state !== "running" ? step : undefined,
      summary,
      tools,
      since: item.startedAt,
      itemId: item.id,
      detail,
    }
  }
  // A follow-up question keeps the last analysis visible. A new active route
  // or checklist takes precedence over a previous turn's plan.
  const newerPlan = newTurn && (workingStepId || (session?.running && session.todos.length))
  let planned = newerPlan ? [] : plan.map(row)
  let source: "plan" | "route" | "checklist" | undefined = planned.length ? "plan" : undefined
  if (!planned.length && route?.steps.length) {
    source = "route"
    planned = route.steps.map((s) => {
      const tools = s.execution.toolCallIds ?? []
      const step = tools.map((id) => byTool.get(id)).find((match) => match && !used.has(match.execution))
      if (step) used.add(step.execution)
      const state = routeState(s, step, activity)
      return {
        id: "route:" + route.routeId + ":" + s.id,
        title: s.title,
        state,
        step,
        routeStep: s.id,
        tools,
        detail:
          s.blockers.join(" · ") || (state === "failed" || state === "unknown" ? s.execution.note : undefined),
      }
    })
  } else if (!planned.length && session?.todos.length) {
    source = "checklist"
    let activeState: StepState = "running"
    if (session.goal?.phase === "blocked" || awaitingInput) activeState = "blocked"
    else if (!session.running || session.goal?.phase === "paused") activeState = "paused"
    planned = session.todos.map((todo, i) => ({
      id: "todo:" + i,
      title: todo.content,
      state: todo.status === "completed" ? "done" : todo.status === "pending" ? "waiting" : activeState,
    }))
  }
  const other: ProgressRow[] = []
  for (const slot of newerPlan ? [] : standalone) {
    const item = slot.attempts[0]!
    const match = item.type === "tool" ? byTool.get(item.id) : item.runId && byRun.get(item.runId)
    if (match && used.has(match.execution)) continue
    if (match && item.type === "cell" && match.latestRun && match.latestRun !== item.runId) continue
    if (match && item.type === "tool" && match.latestTool && match.latestTool !== item.id) continue
    if (item.type === "tool" && source === "route") {
      const linked = planned.find((s) => s.tools?.includes(item.id))
      if (linked) {
        linked.itemId = item.id
        if (linked.state === "running" && item.status === "running") linked.since = item.startedAt
        continue
      }
    }
    const live = row(slot)
    if (
      source === "route" &&
      workingStepId &&
      live.state === "running" &&
      planned.some((s) => s.routeStep === workingStepId && s.state === "running")
    ) {
      const active = planned.find((s) => s.state === "running")!
      active.since = live.since
      active.itemId = live.itemId
    } else if (match || !planned.length || live.state !== "done") other.push(live)
  }
  const recorded: ProgressRow[] = steps
    .filter((s) => !used.has(s.execution))
    .map((step) => ({
      id: "step:" + step.execution,
      title: step.title,
      state: recordedState(step),
      step,
    }))
  if (planned.length) for (const r of [...recorded, ...other]) r.extra = true
  const rows = [...planned, ...recorded, ...other]
  if (disconnected) for (const r of rows) if (r.state === "running") r.state = "unknown"
  const counted = planned.length ? planned : rows
  const completed = counted.filter((s) => s.state === "done").length
  const total = planned.length ? planned.filter((s) => s.state !== "skipped").length : undefined
  const current =
    rows.find((s) => s.state === "running" && s.since !== undefined) ?? rows.find((s) => s.state === "running")
  const state = overallState(counted, current, activity)
  return {
    rows,
    source,
    state,
    completed,
    total,
    current,
    partial: state !== "done" || (!!total && completed < total),
  }
}

export type ResultProgress = ReturnType<typeof resultProgress>
