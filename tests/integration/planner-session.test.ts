import { afterEach, expect, it, vi } from "vitest"
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { input, pythonScienceScenario, raw, task as scienceTask } from "../helpers/four-role-science.js"
import { NativeRuntime, type ToolGate } from "../../src/runtime/native.js"
import { PlanItemSchema } from "../../src/protocol/events.js"
import { autoArrangementPrompt } from "../../src/protocol/task-arrangement.js"
import type { 方案 } from "../../src/protocol/plan.js"
// @ts-expect-error local deterministic model endpoint
import { startMockInferenceServer, mockModelsJson } from "../../scripts/mock-inference-server.mjs"

type Request = {
  messages: { role: string; content: unknown }[]
  tools: { function: { name: string } }[]
}
const cleanup: (() => Promise<void>)[] = []
afterEach(async () => { for (const close of cleanup.splice(0)) await close() })

async function fixture(options = {}, gate?: ToolGate) {
  const root = mkdtempSync(join(tmpdir(), "dawn-planner-it-"))
  const server: { url: string; requests: { body: Request }[]; close(): Promise<void> } =
    await startMockInferenceServer(options)
  const modelsPath = join(root, "models.json")
  writeFileSync(modelsPath, JSON.stringify(mockModelsJson(server.url)))
  const spec = {
    sessionId: "owner", workspace: join(root, "workspace"), sessionDir: join(root, "session"),
    native: { provider: "deepseek", model: "deepseek-flash" },
  }
  mkdirSync(spec.workspace)
  writeFileSync(join(spec.workspace, "input.csv"), "x\n1\n2\n")
  const runtime = new NativeRuntime({
    modelsPath, subagents: { 自带目录: resolve("agents") }, subagentChildEntry: join(root, "never-launched.mjs"),
    ...(gate ? { gate } : {}),
  })
  cleanup.push(async () => {
    await runtime.stop(spec.sessionId)
    await server.close()
    rmSync(root, { recursive: true, force: true })
  })
  const proposals: 方案[] = []
  runtime.attach(spec.sessionId, e => {
    if (e.kind === "plan" && e.plan.status === "proposed") proposals.push(e.plan)
  })
  await runtime.start(spec)
  const send = async (text: string) => {
    runtime.write(spec.sessionId, text)
    await runtime.waitForIdle(spec.sessionId)
  }
  return { runtime, spec, send, proposals, requests: server.requests }
}

it("isolates automatic planning, carries scientific facts and revises the pending draft in a fresh context", async () => {
  const { runtime, spec, send, proposals, requests } = await fixture()
  const id = spec.sessionId
  await send("上轮私有说明 PRIVATE_SENTINEL")
  runtime.confirmPlanningSource(id, {
    template: { id: "tabular-ecology", version: 1, language: "python", method: "arithmetic mean",
      units: "m", missingValues: "block" },
    inputs: ["input.csv"], dataPath: "input.csv", outputRoot: "results/study",
    requireExecution: true, independentReview: true,
  }, 0)
  await runtime.setConfigOption(id, "dawn.plan", "1")
  const start = requests.length
  const task = "分析已确认数据，独立复核。"
  await send(autoArrangementPrompt(task))
  const first = proposals[0]!
  expect(first).toMatchObject({ version: 1, planner: { role: "planner", provider: "deepseek",
    model: "deepseek-flash", reads: [{ tool: "get_plan_contracts", toolCallId: expect.any(String) }] } })
  expect(PlanItemSchema.parse({ type: "plan", id: "plan:" + first.planId, ...first }).planner).toEqual(first.planner)
  expect(requests.slice(start)).toHaveLength(2)
  const firstRequest = requests[start]!.body
  const names = firstRequest.tools.map(t => t.function.name)
  expect(names.sort()).toEqual(["find", "get_plan_contracts", "grep", "ls", "propose_plan", "read"])
  const input = JSON.stringify(firstRequest.messages)
  for (const part of ["只读规划员 Planner", task, "arithmetic mean", "单位规则：m", "input.csv", "results/study"]) {
    expect(input).toContain(part)
  }
  expect(input).not.toContain("PRIVATE_SENTINEL")
  expect(runtime.hasActiveChildren()).toBe(false)
  expect(existsSync(join(spec.workspace, "results"))).toBe(false)

  const revision = requests.length
  await send(autoArrangementPrompt(task, "补充验收依据"))
  const second = proposals[1]!
  expect(second).toMatchObject({ version: 2, planner: { priorPlanId: first.planId } })
  expect(second.planner!.id).not.toBe(first.planner!.id)
  const revisionInput = JSON.stringify(requests[revision]!.body.messages)
  expect(revisionInput).toContain(first.title)
  expect(revisionInput).toContain("补充验收依据")
  expect(revisionInput).not.toContain("PRIVATE_SENTINEL")
  const stale = "[plan_clarification] " + JSON.stringify({ planId: first.planId, version: first.version, answers: [] })
  expect(() => runtime.write(id, autoArrangementPrompt(task, stale))).toThrow(/方案已变化/)
  await runtime.stop(id)
  await runtime.start({ ...spec, resume: true })
  const history = await runtime.history(id)
  expect(history.flatMap(e => e.kind === "plan" ? [e.plan] : [])).toEqual([{ ...first, status: "superseded" }, second])
  await runtime.answerPlan(id, second.planId, "discard")
  await runtime.setConfigOption(id, "dawn.plan", "")
  expect(() => runtime.write(id, autoArrangementPrompt(task))).toThrow(/只读方案期/)
  await send("继续讨论")
  const owner = JSON.stringify(requests.at(-1)!.body.messages)
  expect(owner).toContain("PRIVATE_SENTINEL")
  expect(owner).toContain(task)
  expect(owner).not.toContain("待修订旧稿")
})

it("does not execute an undeclared write even when the model calls it directly", async () => {
  const { runtime, spec, send, requests } = await fixture({
    scenario: {
      reply: () => "已停止。",
      toolCall: (body: Request) => body.messages.at(-1)?.role === "user"
        ? { toolName: "write", args: { path: "unsafe.txt", content: "unsafe" } } : undefined,
    },
  })
  await runtime.setConfigOption(spec.sessionId, "dawn.plan", "1")
  await send(autoArrangementPrompt("只读核查 input.csv"))
  expect(requests).toHaveLength(2)
  expect(requests[1]!.body.messages.at(-1)).toMatchObject({ role: "tool", content: expect.stringMatching(/not found|unknown tool/i) })
  expect(existsSync(join(spec.workspace, "unsafe.txt"))).toBe(false)
})

it.each(["", null])("submits a four-role plan without another turn for an empty optional fingerprint (%j)", async catalogFingerprint => {
  const base = pythonScienceScenario()
  const { runtime, spec, send, proposals, requests } = await fixture({
    scenario: {
      ...base,
      toolCall(body: Parameters<typeof base.toolCall>[0]) {
        const call = base.toolCall(body)
        return call?.toolName === "propose_plan" ? { ...call, args: { ...call.args, catalogFingerprint } } : call
      },
    },
  })
  writeFileSync(join(spec.workspace, input), raw)
  await runtime.setConfigOption(spec.sessionId, "dawn.plan", "1")
  await send(autoArrangementPrompt(scienceTask, "", "four-role"))
  expect(requests).toHaveLength(2)
  expect(proposals).toHaveLength(1)
  expect(proposals[0]?.planner?.reads.map(read => read.tool)).toEqual(["read"])
})

it("accepts a complete science proposal with single-source file lists in the same Pi turn", async () => {
  const base = pythonScienceScenario()
  const { runtime, spec, send, proposals, requests } = await fixture({
    scenario: {
      ...base,
      toolCall(body: Parameters<typeof base.toolCall>[0]) {
        const call = base.toolCall(body)
        if (call?.toolName !== "propose_plan" || !("arrangement" in call.args)) return call
        const { questions, tasks, ...arrangement } = call.args.arrangement!
        return { ...call, args: { ...call.args, arrangement: {
          ...arrangement, tasks: tasks.map(({ inputs, outputs, ...task }) => task),
        } } }
      },
    },
  })
  writeFileSync(join(spec.workspace, input), raw)
  await runtime.setConfigOption(spec.sessionId, "dawn.plan", "1")
  await send(autoArrangementPrompt(scienceTask, "", "four-role"))
  expect(requests).toHaveLength(2)
  expect(proposals).toHaveLength(1)
  expect(proposals[0]?.markdown).toContain("- 输入：" + input)
  expect(proposals[0]?.status).toBe("proposed")
})

it("keeps explicit four-role planning through restart and freezes three built-in members on one model", async () => {
  const { runtime, spec, send, proposals, requests } = await fixture({ scenario: pythonScienceScenario() })
  const id = spec.sessionId
  writeFileSync(join(spec.workspace, input), raw)
  await runtime.setConfigOption(id, "dawn.plan", "1")
  await send(autoArrangementPrompt(scienceTask, "", "four-role"))
  const plan = proposals[0]!
  expect(plan.planner?.mode).toBe("four-role")
  const roster = JSON.stringify(requests[0]!.body.messages)
  const members = ["data-auditor", "ecological-statistician", "reproducibility-reviewer"]
  for (const member of members) expect(roster).toContain(member)
  for (const rule of ["核查和分析任务填 review=false", "只有独立审阅任务填 review=true", "核查员用 read 读已声明数据", "需要定位时可用已提供的 grep", "禁止把检查运行环境", "环境未验证不等于数据缺陷", "代码 Worker 按批准命令实际运行", "不额外安排目录、版本或解释器可用性预检", "不把环境预检列入步骤或验收条件",
    "可并行安排", "宿主分配的临时目录", "主要统计量", "不要把 contract 字段平铺到 execution"]) {
    expect(roster).toContain(rule)
  }
  const proposeTool = requests[0]!.body.tools.find(t => t.function.name === "propose_plan")
  expect(JSON.stringify(proposeTool)).toContain("必填字符串数组")
  expect(JSON.stringify(proposeTool)).toContain("嵌套对象 contract")
  expect(plan.markdown).toContain("自动修正上限：1")
  await runtime.stop(id)
  await runtime.start({ ...spec, resume: true })
  await expect(runtime.answerPlan(id, plan.planId, "approve", plan.markdown.replace("自动修正上限：1", "")))
    .rejects.toThrow(/四角色科研协作/)
  const edited = plan.markdown.replace("自动修正上限：1", "自动修正上限：0")
  const approval = await runtime.answerPlan(id, plan.planId, "approve", edited)
  expect(approval.executionTeamId).toBeTruthy()
  const snapshot = JSON.parse(readFileSync(join(spec.sessionDir, "plans.json"), "utf8")).方案们[0].executionSnapshot
  expect(snapshot.binding.reviewCycle.maxRevisions).toBe(0)
  expect(snapshot.frozenTasks).toMatchObject(members.map(name => ({
    definition: { name, from: "builtin" }, provider: "deepseek", model: "deepseek-flash",
  })))
  expect(snapshot.frozenTasks[2].settings.scope.tools).not.toContain("bash")
  expect(existsSync(join(spec.workspace, "results"))).toBe(false)
})

it("rejects a two-stage shortcut when four roles are requested but accepts unresolved questions", async () => {
  const { runtime, spec, send, requests, proposals } = await fixture()
  const id = spec.sessionId
  runtime.confirmPlanningSource(id, {
    template: { id: "tabular-ecology", version: 1, language: "python", method: "mean", units: "m", missingValues: "block" },
    inputs: ["input.csv"], dataPath: "input.csv", outputRoot: "results/study", requireExecution: true, independentReview: true,
  }, 0)
  await runtime.setConfigOption(id, "dawn.plan", "1")
  // The default mock only proposes analysis and review for a confirmed catalog.
  await send(autoArrangementPrompt("分析已确认数据", "", "four-role"))
  expect(proposals).toHaveLength(0)
  expect(requests.at(-1)!.body.messages.at(-1)).toMatchObject({ role: "tool", content: expect.stringMatching(/完整三阶段/) })
  runtime.confirmPlanningSource(id, null, 1)
  await send(autoArrangementPrompt("单位未提供", "", "four-role"))
  expect(proposals[0]!.planner?.mode).toBe("four-role")
  expect(proposals[0]!.markdown).toContain("待确认：")
  await expect(runtime.answerPlan(id, proposals[0]!.planId, "approve")).rejects.toThrow(/待确认项/)
})

it("uses the owner permission gate and excludes denied attempts from the Planner read receipt", async () => {
  const denied: (string | undefined)[] = []
  const { runtime, spec, send, requests, proposals } = await fixture({
    toolCall: (body: Request) => {
      if (body.messages.at(-1)?.role === "user") return { toolName: "read", args: { path: "input.csv" } }
      if (body.messages.at(-1)?.content === "owner denied input.csv") return { toolName: "get_plan_contracts", args: {} }
    },
  }, (name, _params, context) => {
    if (name !== "read") return { kind: "allow" }
    denied.push(context.sessionId)
    return { kind: "deny", reason: "owner denied input.csv" }
  })
  await runtime.setConfigOption(spec.sessionId, "dawn.plan", "1")
  await send(autoArrangementPrompt("单位未提供"))
  expect(denied).toEqual([spec.sessionId])
  expect(requests[1]!.body.messages.at(-1)).toMatchObject({ role: "tool", content: "owner denied input.csv" })
  expect(proposals[0]!.planner?.reads.map(read => read.tool)).toEqual(["get_plan_contracts"])
})

it("stops an explicit coordinator before the planner and does not reuse its route on the next turn", async () => {
  const { runtime, spec, send, proposals, requests } = await fixture({ firstChunkDelayMs: 800, reply: "请核对输入" })
  const id = spec.sessionId
  await runtime.setConfigOption(id, "dawn.plan", "1")
  const goal = autoArrangementPrompt("核对样方单位", "", "four-role")
  const selection = {orchestrator:{provider:"deepseek",model:"deepseek-v4-deep"}}
  runtime.write(id, goal, undefined, undefined, false, selection)
  await vi.waitFor(() => expect(requests.length).toBe(1))
  expect(requests[0]?.body).toMatchObject({ model: "deepseek-v4-deep" })
  expect(requests[0]?.body.tools ?? []).toHaveLength(0)
  expect(() => runtime.write(id, goal, undefined, undefined, false, selection)).toThrow(/等待/)
  await runtime.abort(id)
  await runtime.waitForIdle(id)
  expect(proposals).toHaveLength(0)
  expect(requests).toHaveLength(1)
  await send(autoArrangementPrompt("核对新目标"))
  expect(requests[1]?.body).toMatchObject({ model: "deepseek-flash" })
})

it("aborts a live Planner without saving a late proposal, then allows an ordinary planning turn", async () => {
  const { runtime, spec, send, proposals, requests } = await fixture({ firstChunkDelayMs: 500 })
  const id = spec.sessionId
  await runtime.setConfigOption(id, "dawn.plan", "1")
  runtime.write(id, autoArrangementPrompt("分析已确认数据"))
  await vi.waitFor(() => expect(requests.length).toBe(1))
  await expect(runtime.setConfigOption(id, "dawn.plan", "")).rejects.toThrow(/规划中/)
  await runtime.abort(id)
  await runtime.waitForIdle(id)
  expect(proposals).toEqual([])
  await send("分析一下吸烟和肺功能")
  expect(proposals).toHaveLength(1)
  expect(proposals[0]!.planner).toBeUndefined()
})
