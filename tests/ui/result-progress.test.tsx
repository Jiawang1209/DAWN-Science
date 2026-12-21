import { route } from "./analysis-route-fixture.js"
import { render, screen, fireEvent, act } from "@testing-library/react"
import { it, expect, vi } from "vitest"
import { resultProgress } from "../../src/ui/result-progress.js"
import { ArtifactsPanel } from "../../src/ui/artifacts.js"
import type { TranscriptItem } from "../../src/protocol/index.js"
import type { AnalysisStep } from "../../src/ui/conversation-code.js"

const titles = ["整理样本", "划分样本组", "汇总统计", "核对结果"]
const tool = (
  id: string,
  n: number,
  status: "ok" | "running" | "error" = "ok",
  result = "[python 内核]\n42",
): TranscriptItem => ({
  type: "tool",
  id,
  name: "run_code",
  status,
  startedAt: 1000,
  ...(status === "running" ? {} : { result }),
  input: {
    language: "python",
    code: "print(42)",
    ...(n ? { analysisStep: n === 1 ? { number: n, plan: titles } : { number: n } } : {}),
  },
})
const first: AnalysisStep = {
  execution: "e",
  title: "整理样本",
  tool: "a",
  outputs: ["data.csv"],
  summary: "已读取样本",
  failed: false,
  stale: false,
  attempts: 1,
  dependencies: [],
}
const items = [tool("a", 1), tool("b", 2), tool("c", 3, "running")]
const common = {
  data: { artifacts: [], unknown: [], analysisSteps: [first] },
  activityItems: items,
  onOpenInFiles: vi.fn(),
  onOpenExternally: vi.fn(),
  readFile: vi.fn(),
}

it.each([undefined, "计算机房"])(
  "shares a live count, clock and interim report across views and environments (%s)",
  (remoteLabel) => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(2000)
      const { container, rerender } = render(<ArtifactsPanel {...common} remoteLabel={remoteLabel} />)
      expect(container.querySelector(".result-progress-head")?.textContent).toContain(
        (remoteLabel ?? "本机") + " · 分析中",
      )
      const bar = screen.getByRole("progressbar") as HTMLProgressElement
      expect([bar.value, bar.max]).toEqual([2, 4])
      expect(container.querySelector(".result-clock")?.textContent).toBe("00:01")
      act(() => vi.advanceTimersByTime(2000))
      expect(container.querySelector(".result-clock")?.textContent).toBe("00:03")
      fireEvent.click(screen.getByRole("button", { name: "按文件类型" }))
      expect(screen.getByText("已完成 2 / 4")).toBeTruthy()
      expect(screen.getByRole("button", { name: "data.csv" })).toBeTruthy()
      fireEvent.click(screen.getByRole("button", { name: "分析报告" }))
      expect(screen.getByText(/阶段性报告/)).toBeTruthy()
      expect(screen.getByText("已读取样本")).toBeTruthy()
      expect(screen.getAllByRole("option")).toHaveLength(2)
      rerender(
        <ArtifactsPanel
          {...common}
          remoteLabel={remoteLabel}
          activityItems={[...items.slice(0, 2), tool("c", 3), tool("d", 4)]}
        />,
      )
      expect(screen.queryByText(/阶段性报告/)).toBeNull()
      expect(screen.getAllByRole("option")).toHaveLength(4)
      expect(container.querySelector(".result-clock")).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  },
)
it("stops the remote timer when disconnected and restores only confirmed progress", () => {
  const { container, rerender } = render(<ArtifactsPanel {...common} remoteLabel="集群" disconnected />)
  expect(screen.getByText("集群 · 连接中断")).toBeTruthy()
  expect(container.querySelector(".result-clock")).toBeNull()
  expect(screen.getByText("待确认")).toBeTruthy()
  rerender(
    <ArtifactsPanel
      {...common}
      remoteLabel="集群"
      activityItems={[...items.slice(0, 2), tool("c", 3, "ok", "[python 内核]（已中断）")]}
    />,
  )
  expect(screen.getByText("集群 · 已中断")).toBeTruthy()
  expect(screen.getByText("已完成 2 / 4")).toBeTruthy()
})
it("distinguishes kernel errors from tool success and keeps retries in a single slot", () => {
  const failed = tool("b", 2, "ok", "[python 内核]（代码报错）\nNameError")
  const initial = [items[0]!, failed]
  const reveal = vi.fn()
  render(<ArtifactsPanel {...common} activityItems={initial} onRevealRun={reveal} />)
  fireEvent.click(screen.getByRole("button", { name: "查看运行记录" }))
  expect(reveal).toHaveBeenCalledWith("b")
  expect(screen.getByText(/NameError/)).toBeTruthy()
  const prev = { ...first, tool: "b", execution: "b", failed: true, outputs: [], title: titles[1]! }
  const retry = resultProgress([first, prev], { items: [...initial, tool("c", 2, "running")] })
  expect(retry.current?.itemId).toBe("c")
  const success = resultProgress([first, { ...prev, failed: false, latestTool: "c" }], {
    items: [...initial, tool("c", 2)],
  })
  expect(success.rows.map((s) => s.state)).toEqual(["done", "done", "waiting", "waiting"])
  expect(success.completed).toBe(2)
})
it("does not manufacture a denominator and counts stale results separately", () => {
  const p = resultProgress([{ ...first, stale: true }], { items: [tool("a", 0), tool("b", 0, "running")] })
  expect(p.total).toBeUndefined()
  expect(p.completed).toBe(0)
  expect(p.rows.map((s) => s.state)).toEqual(["stale", "running"])
  expect(resultProgress([], { items: [tool("a", 1)] }).state).toBe("waiting")
})
it("uses a checklist without claiming that paused work is still running", () => {
  const session = {
    version: 3,
    running: false,
    todos: [
      { content: "准备", status: "completed" as const },
      { content: "分析", status: "in_progress" as const },
    ],
  }
  expect(resultProgress([], { session })).toMatchObject({
    source: "checklist",
    state: "paused",
    completed: 1,
    total: 2,
  })
  expect(resultProgress([], { session: { ...session, running: true }, awaitingInput: true }).state).toBe("blocked")
})

it("distinguishes blocked attempts, interruptions and code errors", () => {
  expect(
    resultProgress([], { items: [tool("a", 1, "error", "本次调用未执行。关键选择未定时先提问")] }).state,
  ).toBe("blocked")
  const cell: TranscriptItem = {
    type: "cell",
    id: "c",
    language: "python",
    code: "...",
    startedAt: 1,
    runId: "r",
    interrupted: true,
    status: "error",
  }
  const result = resultProgress([{ ...first, run: "r", failed: true }], { items: [cell] })
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0]).toMatchObject({ state: "interrupted", itemId: "c" })
})

it("does not count delivered route steps without execution evidence or count skipped steps in the total", () => {
  const r = route()
  const s = r.steps[0]!
  s.status = "delivered"
  r.steps.push(
    { ...s, id: "S2", status: "skipped" },
    { ...s, id: "S3", status: "blocked", blockers: ["缺少数据"] },
  )
  const progress = resultProgress([], { route: r })
  expect(progress.rows.map((row) => row.state)).toEqual(["unknown", "skipped", "blocked"])
  expect(progress.total).toBe(2)
  expect(progress.completed).toBe(0)
  s.execution = { state: "completed", note: "运行结束", toolCallIds: ["a"] }
  const current = resultProgress([first], { route: r, workingStepId: "S3" })
  expect(current.current?.routeStep).toBe("S3")
  expect(current.completed).toBe(1)
  expect(current.rows).toHaveLength(3)
})

it("shows the next plan slot without a timer if the agent stopped after two steps", () => {
  const session = { version: 2, running: false, todos: [] }
  render(<ArtifactsPanel {...common} activityItems={items.slice(0, 2)} sessionProgress={session} />)
  expect(screen.getByText("本机 · 未完成")).toBeTruthy()
  expect(screen.getByText("已完成 2 / 4")).toBeTruthy()
  expect(screen.getAllByText("等待执行")).toHaveLength(2)
  expect(screen.queryByText("运行中")).toBeNull()
})

it("keeps one row for a rerun and does not count the earlier notebook error", () => {
  const previous: TranscriptItem = {
    type: "cell",
    id: "c1",
    language: "python",
    startedAt: 1,
    code: "bad",
    status: "error",
    runId: "r1",
  }
  const latest: TranscriptItem = { ...previous, id: "c2", code: "good", status: "ok", runId: "r2" }
  const p = resultProgress([{ ...first, run: "r1", latestRun: "r2" }], { items: [previous, latest] })
  expect(p.rows).toHaveLength(1)
  expect(p.rows[0]).toMatchObject({ itemId: "c2", state: "done" })
})

it("resets plan numbering across turns and keeps unrelated output out of the new plan", () => {
  const next: TranscriptItem = { type: "turn", id: "turn", who: "user", text: "下一批", final: true }
  const p = resultProgress([first], { items: [...items.slice(0, 2), next, tool("x", 1, "running")] })
  expect(p.current?.itemId).toBe("x")
  expect(p.completed).toBe(0)
  expect(p.total).toBe(4)
  expect(p.rows.at(-1)).toMatchObject({ extra: true, step: first })
  const r = route()
  expect(resultProgress([], { items: [...items.slice(0, 2), next], route: r, workingStepId: "S1" }).source).toBe(
    "route",
  )
})

it("keeps transcript-only summaries free of model-facing image notices and suggested next steps", () => {
  const only = tool(
    "x",
    1,
    "ok",
    "[python 内核]\n样本总数 4\n（生成了一张 image/png，已经显示在对话里；图本身不放进这里）\n下一步 2/4：划分样本组",
  )
  expect(resultProgress([], { items: [only] }).rows[0]?.summary).toBe("样本总数 4")
})
