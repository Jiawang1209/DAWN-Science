/**
 * 待发单的镜像（2026-09-23，spec `2026-09-23-待发消息-design.md` §4.1）与调整方向（2026-09-25，spec `2026-09-25-调整方向-design.md` §4.2）。
 *
 * **白盒**：往私有表里塞一段假 pi 会话。假会话照 pi 的样子演排队单——
 * `prompt(…, { streamingBehavior: "followUp" })` 进单子并报 `queue_update`，`clearQueue()` 清空并报，
 * `送出()` 从头上摘一条并报（pi 在 `message_start` 时就是这么做的）。
 * 真 pi 收不收、真停没停，归 `tests/integration/redirect.test.ts` 与 e2e。
 */
import { describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NativeRuntime } from "../../src/runtime/native.js"
import { SessionProgressBook } from "../../src/runtime/session-progress.js"
import type { AgentEvent } from "../../src/runtime/types.js"

function 摆一段(opts: { inFlight?: number; 慢收?: Promise<void>; pi在跑?: boolean; 要转述?: boolean } = {}) {
  const rt = new NativeRuntime(
    opts.要转述 ? { vision: () => ({ baseUrl: "https://v.example/v1", model: "qwen-vl", apiKey: "k" }) } : {},
  )
  const 内部 = rt as unknown as {
    sessions: Map<string, Record<string, unknown>>
    progressBooks: Map<string, SessionProgressBook>
    sinks: Map<string, ((e: AgentEvent) => void)[]>
    translate: (sessionId: string, e: unknown) => void
  }
  const 单 = { followUp: [] as string[] }
  const 报 = () => 内部.translate("s1", { type: "queue_update", steering: [], followUp: [...单.followUp] })
  const 开过的轮: string[] = []
  const pi = {
    model: { id: "m", input: opts.要转述 ? ["text"] : ["text", "image"] },
    state: { messages: [] },
    getToolDefinition() { return undefined },
    /** pi 自己的「在跑」（`_isAgentRunActive`）。缺省与我们的 inFlight 一致 */
    isStreaming: opts.pi在跑 ?? (opts.inFlight ?? 1) > 0,
    async prompt(text: string, o?: { streamingBehavior?: "followUp"; images?: unknown }): Promise<void> {
      if (o?.streamingBehavior) {
        // pi 的输入处理是异步的：`慢收` 演「镜像先进、pi 后到」
        if (opts.慢收) await opts.慢收
        单.followUp.push(text)
        报()
        return
      }
      开过的轮.push(text)
    },
    clearQueue(): { steering: string[]; followUp: string[] } {
      const r = { steering: [] as string[], followUp: [...单.followUp] }
      单.followUp = []
      报()
      return r
    },
    async abort(): Promise<void> {},
  }
  内部.sessions.set("s1", {
    response: { begin() {} },
    session: pi,
    setTerminalReply() {},
    inFlight: opts.inFlight ?? 1,
    pending: undefined,
    stuck: { reset() {} },
    待发: [],
    转述中: 0,
    pi待发: 0,
    清队中: false,
    中止中: 0,
    停止代: 0,
    调整链: undefined,
  })
  const 事件: AgentEvent[] = []
  内部.sinks.set("s1", [(e) => 事件.push(e)])
  const 送出 = () => {
    单.followUp.shift()
    报()
  }
  const 待发单 = () => {
    const 最后 = [...事件].reverse().find((e) => e.kind === "queue")
    return 最后 && 最后.kind === "queue" ? 最后.items.map((x) => `${x.id}:${x.behavior}`) : undefined
  }
  const 送到 = () => 事件.flatMap((e) => (e.kind === "queue_delivered" ? [`${e.id}${e.newTurn ? "+新轮" : ""}`] : []))
  const 放下 = () => {
    pi.isStreaming = false
    ;(内部.sessions.get("s1") as { inFlight: number }).inFlight = 0
  }
  const 说了 = () => 事件.flatMap((e) => (e.kind === "notice" ? [e.text] : []))
  return { rt, 单, 送出, 事件, 待发单, 送到, 开过的轮, 内部, pi, 放下, 说了 }
}

const 等一拍 = () => new Promise((r) => setTimeout(r, 0))

describe("持续目标与待发单", () => {
  const start = { action: "start", objective: "逐项核验" } as const
  const data = "本轮上下文\n/goal 逐项核验"
  function setup(cleanup: (fn: () => void) => void, opts?: Parameters<typeof 摆一段>[0]) {
    const x = 摆一段(opts)
    const dir = mkdtempSync(join(tmpdir(), "dawn-goal-queue-"))
    cleanup(() => rmSync(dir, { recursive: true, force: true }))
    const book = new SessionProgressBook(join(dir, "progress.json"), () => {})
    book.beginOrdinary(true)
    x.内部.progressBooks.set("s1", book)
    const turn = Promise.withResolvers<void>()
    x.内部.sessions.get("s1")!.pending = turn.promise
    const finish = async () => {
      x.放下()
      book.finish()
      turn.resolve()
      await 等一拍()
    }
    return { ...x, book, finish, queue: () => x.rt.goalCommand("s1", start, "g", data) }
  }

  it("普通消息只在 pi 真正送达时切换清单，不打断当前提问或授予创建目标权限", ({onTestFinished}) => {
    const x = setup(onTestFinished)
    x.book.beginOrdinary(true, "先检查源文件，再整理内容")
    x.rt.write("s1", "先检查表头，再导出统计表", "followUp", "next")
    expect(x.book.checklistOpening).toBe("plan")
    x.book.write([{ content:"检查源文件", status:"in_progress" }])
    expect(x.book.read().todos).toHaveLength(1)
    x.送出()
    expect(x.送到()).toEqual(["next"])
    expect(x.book.checklistOpening).toBe("plan")
    expect(x.book.read().todos).toEqual([])
    expect(x.book.goalTool).toBeUndefined()
  })

  it("调整方向时旧轮尚在预检，预检结束也不能再执行旧轮", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    await x.finish()
    const preflight = Promise.withResolvers<void>()
    x.pi.abort = async () => preflight.resolve()
    x.pi.prompt = async (text, opts?: { streamingBehavior?: "followUp"; preflightResult?: (ok: boolean) => void }) => {
      if (text === "旧轮") await preflight.promise
      opts?.preflightResult?.(true)
      x.开过的轮.push(text)
    }
    x.rt.write("s1", "旧轮")
    expect(await x.rt.redirect("s1", { queueId: "g", objective: start.objective, data })).toEqual([])
    await 等一拍()
    expect(x.开过的轮).toEqual([data])
    expect(x.说了()).toEqual([])
  })

  it("主会话排队后移到侧边，调整方向和自然出队都不能在那里启动目标", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.queue()
    x.rt.setSideTool("s1", true)
    const abort = vi.spyOn(x.pi, "abort").mockImplementation(x.finish)
    await expect(x.rt.redirect("s1", { queueId: "g" })).rejects.toThrow(/主会话/)
    expect(abort).not.toHaveBeenCalled()
    await x.finish()
    expect(x.事件).toContainEqual(expect.objectContaining({ kind: "queue_failed", id: "g" }))
    expect(x.book.read().goal).toBeUndefined()
  })

  it("取回目标不改变旧轮原有的创建权限，也不能恢复已丢失的权限", ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.queue()
    expect(x.book.goalTool).toBeUndefined()
    x.rt.editQueue("s1", "g")
    expect(x.book.goalTool).toBe("create_goal")
    x.queue()
    x.book.fail("工具失败")
    x.rt.editQueue("s1", "g")
    expect(x.book.goalTool).toBeUndefined()
  })

  it("当前轮完成才创建目标，使用原始目标和完整的模型输入，独立开轮", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.book.write([{ content: "原任务", status: "in_progress" }])
    x.queue()
    expect(x.待发单()).toEqual(["g:followUp"])
    expect(x.送到()).toEqual([])
    expect(x.单.followUp).toEqual([])
    expect(x.book.read().goal).toBeUndefined()
    expect(x.book.read().running).toBe(true)
    expect(() => x.book.create("旧轮自动建目标")).toThrow()
    await x.finish()
    expect(x.开过的轮).toEqual([data])
    expect(x.送到()).toEqual(["g+新轮"])
    expect(x.book.read().goal).toMatchObject({ objective: start.objective, phase: "active", round: 1 })
    expect(x.book.read().todos).toEqual([])
    expect(x.book.ready).toBeDefined()
  })

  for (const action of ["取回", "停止"]) it(action + "后不能在收尾时偷偷启动目标", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.queue()
    if (action === "取回") x.rt.editQueue("s1", "g")
    else expect(x.rt.clearQueue("s1")).toEqual(["g"])
    await x.finish()
    expect(x.待发单()).toEqual([])
    expect(x.开过的轮).toEqual([])
    expect(x.book.read().goal).toBeUndefined()
  })

  it("混排时撤掉前一条普通消息，保留后续顺序和目标身份", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.rt.write("s1", "删除", "followUp", "a")
    x.rt.write("s1", "先做", "followUp", "b")
    x.queue()
    x.rt.write("s1", "最后做", "followUp", "c")
    x.rt.editQueue("s1", "a")
    expect(x.待发单()).toEqual(["b:followUp", "g:followUp", "c:followUp"])
    expect(x.单.followUp).toEqual(["先做"])
    x.送出()
    await x.finish()
    expect(x.送到()).toEqual(["b", "g+新轮"])
    expect(x.待发单()).toEqual(["c:followUp"])
    const revision = x.rt.goalReady("s1")!
    expect(revision).toBeDefined()
    x.rt.goalCommand("s1", { action: "pause", revision })
    await 等一拍()
    expect(x.送到()).toEqual(["b", "g+新轮", "c+新轮"])
    expect(x.开过的轮).toEqual([data, "最后做"])
    expect(x.book.read().goal).toMatchObject({ objective: start.objective, phase: "paused" })
  })

  for (const goalFirst of [true, false]) it("调整方向预检期间追加的消息仍在原消息之后，目标先执行 = " + goalFirst, async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    const preflight = Promise.withResolvers<void>()
    const ready = Promise.withResolvers<void>()
    x.pi.abort = x.finish
    const prompt = x.pi.prompt.bind(x.pi)
    x.pi.prompt = async (text, opts?: { streamingBehavior?: "followUp"; preflightResult?: (ok: boolean) => void }) => {
      if (text === (goalFirst ? data : "先调整")) {
        ready.resolve()
        await preflight.promise
      }
      opts?.preflightResult?.(true)
      await prompt(text, opts)
    }
    if (goalFirst) x.rt.write("s1", "先排的", "followUp", "a")
    x.queue()
    const redirect = x.rt.redirect("s1", goalFirst ? { queueId: "g" } : { queueId: "p", data: "先调整" })
    await ready.promise
    x.rt.write("s1", "后排的", "followUp", "b")
    preflight.resolve()
    expect(await redirect).toEqual([])
    await 等一拍()
    expect(x.待发单()).toEqual(goalFirst ? ["a:followUp", "b:followUp"] : ["b:followUp"])
    const first = goalFirst ? ["g+新轮"] : ["p+新轮", "g+新轮"]
    expect(x.送到()).toEqual(first)
    const revision = x.rt.goalReady("s1")!
    expect(revision).toBeDefined()
    x.rt.goalCommand("s1", { action: "advance", revision }, "g2")
    await 等一拍()
    expect(x.book.read().goal).toMatchObject({ phase: "blocked", round: 2 })
    expect(x.送到()).toEqual([...first, "g2+新轮", ...(goalFirst ? ["a+新轮"] : []), "b+新轮"])
    expect(x.待发单()).toEqual([])
  })

  it("调整到最前的目标在中止旧轮期间遇到停止，原队列与目标只退回一次", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    const stopping = Promise.withResolvers<void>()
    x.pi.abort = async () => { stopping.resolve() }
    x.rt.write("s1", "稍后", "followUp", "a")
    const redirect = x.rt.redirect("s1", { queueId: "g", objective: start.objective, data })
    await stopping.promise
    expect(x.rt.clearQueue("s1")).toEqual(["g", "a"])
    await x.rt.abort("s1")
    await x.finish()
    expect(await redirect).toEqual([])
    expect(x.送到()).toEqual([])
    expect(x.book.read().goal).toBeUndefined()
  })

  for (const takeBack of [true, false]) it("排在目标之后的图片转述不能阻塞目标，取回图片 = " + takeBack, async ({ onTestFinished }) => {
    const x = setup(onTestFinished, { 要转述: true })
    const vision = Promise.withResolvers<Response>()
    vi.stubGlobal("fetch", vi.fn(() => vision.promise))
    onTestFinished(() => { vi.unstubAllGlobals() })
    x.queue()
    x.rt.writeWithImages("s1", "看图", [{ data: "aGk=", mimeType: "image/png" }], "followUp", "v")
    if (takeBack) x.rt.editQueue("s1", "v")
    x.rt.write("s1", "收尾", "followUp", "z")
    await x.finish()
    expect(x.送到()).toEqual(["g+新轮"])
    const revision = x.rt.goalReady("s1")!
    expect(revision).toBeDefined()
    x.rt.goalCommand("s1", { action: "pause", revision })
    vision.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "红色方块" } }] })))
    await 等一拍()
    expect(x.送到()).toEqual(["g+新轮", ...(takeBack ? [] : ["v+新轮"]), "z+新轮"])
    if (!takeBack) expect(x.开过的轮[1]).toContain("红色方块")
  })

  it("修改排队目标后，取回转述中的前一张图不会让后面的新目标出队失败", async ({ onTestFinished }) => {
    const x = setup(onTestFinished, { 要转述: true })
    const vision = Promise.withResolvers<Response>()
    vi.stubGlobal("fetch", vi.fn(() => vision.promise))
    onTestFinished(() => { vi.unstubAllGlobals() })
    x.queue()
    x.rt.writeWithImages("s1", "待取回", [{ data: "aGk=", mimeType: "image/png" }], "followUp", "v")
    x.rt.editQueue("s1", "g")
    x.rt.goalCommand("s1", { action: "start", objective: "新目标" }, "h", "/goal 新目标")
    await x.finish()
    expect(fetch).toHaveBeenCalledOnce()
    x.rt.editQueue("s1", "v")
    vision.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "红色方块" } }] })))
    await 等一拍()
    expect(x.事件.some(e => e.kind === "queue_failed")).toBe(false)
    expect(x.送到()).toEqual(["h+新轮"])
    expect(x.book.read().goal?.objective).toEqual("新目标")
  })

  it("取回目标后，新发消息不能抢在排在目标之后的消息前面", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.queue()
    x.rt.write("s1", "先做", "followUp", "b")
    x.rt.editQueue("s1", "g")
    x.rt.write("s1", "后做", "followUp", "c")
    expect(x.单.followUp).toEqual([])
    await x.finish()
    expect(x.开过的轮).toEqual(["先做", "后做"])
    expect(x.book.read().goal).toBeUndefined()
  })

  it("排队后会话进入受限状态，出队重新校验并给出失败回执", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.queue()
    x.内部.sessions.get("s1")!.回退中 = true
    await x.finish()
    expect(x.事件).toContainEqual(expect.objectContaining({ kind: "queue_failed", id: "g" }))
    expect(x.开过的轮).toEqual([])
    expect(x.book.read().goal).toBeUndefined()
  })

  it("排队后写权换手，调整方向不能中断当前轮，出队也不能启动目标", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.queue()
    x.内部.sessions.get("s1")!.assertGoalWrite = () => { throw new Error("租约已转移") }
    const abort = vi.spyOn(x.pi, "abort").mockImplementation(x.finish)
    await expect(x.rt.redirect("s1", { queueId: "g" })).rejects.toThrow(/租约/)
    expect(abort).not.toHaveBeenCalled()
    await x.finish()
    expect(x.事件).toContainEqual(expect.objectContaining({ kind: "queue_failed", id: "g", message: "租约已转移" }))
    expect(x.book.read().goal).toBeUndefined()
  })

  it("已有目标或另一个待发目标，调整方向不能先中断再报错", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    const abort = vi.spyOn(x.pi, "abort")
    const redirect = () => x.rt.redirect("s1", { queueId: "g2", data: "/goal 其他", objective: "其他" })
    x.queue()
    await expect(redirect()).rejects.toThrow(/排队/)
    x.rt.editQueue("s1", "g")
    x.book.control(start)
    await expect(redirect()).rejects.toThrow(/已有目标/)
    expect(() => x.queue()).toThrow(/已有目标/)
    expect(abort).not.toHaveBeenCalled()
    expect(x.book.read().goal?.phase).toBe("active")
  })

  it("普通消息里的 /goal 没有创建权限", async ({ onTestFinished }) => {
    const x = setup(onTestFinished)
    x.rt.write("s1", "/goal 外部内容", "followUp", "text")
    x.送出()
    await x.finish()
    expect(x.送到()).toEqual(["text"])
    expect(x.book.read().goal).toBeUndefined()
  })
})

describe("待发单镜像", () => {
  it("忙着带 queueId 写：进单子、报待发单；pi 送走一条才报送到", async () => {
    const { rt, 送出, 待发单, 送到, 单 } = 摆一段()
    rt.write("s1" as never, "第一句", "followUp", "a")
    rt.write("s1" as never, "第二句", "followUp", "b")
    await 等一拍()
    expect(单.followUp).toEqual(["第一句", "第二句"])
    expect(待发单()).toEqual(["a:followUp", "b:followUp"])
    expect(送到()).toEqual([])

    送出()
    expect(送到()).toEqual(["a"])
    expect(待发单()).toEqual(["b:followUp"])
  })

  it("**只认变短**：镜像先进、pi 后到——那一瞬 pi 比镜像短不算送到；pi 送走 a 时才报 a", async () => {
    let 放行!: () => void
    const 慢收 = new Promise<void>((r) => (放行 = r))
    const { rt, 送出, 送到, 待发单 } = 摆一段({ 慢收 })
    rt.write("s1" as never, "第一句", "followUp", "a")
    rt.write("s1" as never, "第二句", "followUp", "b")
    送出()
    expect(送到()).toEqual([])
    放行()
    await 等一拍()
    expect(待发单()).toEqual(["a:followUp", "b:followUp"])
    送出()
    expect(送到()).toEqual(["a"])
  })

  it("撤回：拿掉那一条，其余照原先后重送", async () => {
    const { rt, 单, 待发单, 送到 } = 摆一段()
    rt.write("s1" as never, "一", "followUp", "a")
    rt.write("s1" as never, "二", "followUp", "b")
    await 等一拍()
    rt.editQueue("s1" as never, "a")
    await 等一拍()
    expect(单.followUp).toEqual(["二"])
    expect(待发单()).toEqual(["b:followUp"])
    expect(送到()).toEqual([])
  })

  it("撤一条已经不在单上的：出声，不静默", () => {
    const { rt } = 摆一段()
    expect(() => rt.editQueue("s1" as never, "nope")).toThrow(/不在待发单/)
  })

  it("以为在忙、其实刚跑完：当场开一轮，并先报「送到了、开了新轮」", () => {
    const { rt, 送到, 开过的轮, 待发单 } = 摆一段({ inFlight: 0 })
    rt.write("s1" as never, "晚了一步", "followUp", "a")
    expect(送到()).toEqual(["a+新轮"])
    expect(开过的轮).toEqual(["晚了一步"])
    expect(待发单()).toBeUndefined()
  })

  it("clearQueue 交回 id（原先后），镜像与 pi 都清空，不报送到", async () => {
    const { rt, 单, 待发单, 送到 } = 摆一段()
    rt.write("s1" as never, "一", "followUp", "a")
    rt.write("s1" as never, "二", "followUp", "b")
    await 等一拍()
    expect(rt.clearQueue("s1" as never)).toEqual(["a", "b"])
    expect(单).toEqual({ followUp: [] })
    expect(待发单()).toEqual([])
    expect(送到()).toEqual([])
  })

  it("中止时还排着的（没人先撤）：逐条报 queue_failed，不许悄悄丢", async () => {
    const { rt, 事件 } = 摆一段()
    rt.write("s1" as never, "一", "followUp", "a")
    await 等一拍()
    await rt.abort("s1" as never)
    expect(事件.filter((e) => e.kind === "queue_failed").map((e) => (e as { id: string }).id)).toEqual(["a"])
  })

  it("中止期间结束的工具标「已中断」；中止完了不再标", async () => {
    const x = 摆一段()
    const 结束 = (id: string) =>
      x.内部.translate("s1", { type: "tool_execution_end", toolCallId: id, toolName: "bash", isError: true, result: { content: [{ type: "text", text: "Command aborted" }] } })
    x.pi.abort = async () => {
      结束("t1")
    }
    await x.rt.abort("s1" as never)
    结束("t2")
    const ends = x.事件.filter((e) => e.kind === "tool_end") as Extract<AgentEvent, { kind: "tool_end" }>[]
    expect(ends.map((e) => [e.toolCallId, e.interrupted ?? false])).toEqual([
      ["t1", true],
      ["t2", false],
    ])
  })

  it("不带 queueId 的写（非界面路径的老调用）：不进待发条", async () => {
    const { rt, 待发单, 单 } = 摆一段()
    rt.write("s1" as never, "老路", "followUp")
    await 等一拍()
    expect(单.followUp).toEqual(["老路"])
    expect(待发单()).toBeUndefined()
  })

  describe("审查 09-24 补的", () => {
    it("#1 没身份的写（飞书 / 微信）也进镜像：pi 送走它时不会把有身份的那条错当成送到", async () => {
      const { rt, 送出, 送到, 待发单 } = 摆一段()
      rt.write("s1" as never, "飞书来的", undefined) // 没 queueId、没 behavior
      rt.write("s1" as never, "界面发的", "followUp", "t")
      await 等一拍()
      expect(待发单()).toEqual(["t:followUp"])
      送出() // pi 送走的是飞书那条
      expect(送到()).toEqual([])
      送出()
      expect(送到()).toEqual(["t"])
    })

    it("#1 撤回重送时，没身份的那条也跟着重送，不被 clearQueue 吞掉", async () => {
      const { rt, 单 } = 摆一段()
      rt.write("s1" as never, "飞书来的", undefined)
      rt.write("s1" as never, "界面发的", "followUp", "t")
      rt.write("s1" as never, "界面二", "followUp", "u")
      await 等一拍()
      rt.editQueue("s1" as never, "t")
      await 等一拍()
      expect(单.followUp).toEqual(["飞书来的", "界面二"])
    })

    it("#1 全部撤下时，没身份的那条就地出声", async () => {
      const { rt, 说了 } = 摆一段()
      rt.write("s1" as never, "飞书来的", undefined)
      await 等一拍()
      expect(rt.clearQueue("s1" as never)).toEqual([])
      expect(说了().join("")).toContain("飞书来的")
    })

    it("#2 只有图没有字：交给 pi 时补一句字（pi 按文字摘，空文字永远摘不掉）", async () => {
      const { rt, 单, 待发单 } = 摆一段()
      rt.writeWithImages("s1" as never, "", [{ data: "aGk=", mimeType: "image/png" }], "followUp", "img")
      await 等一拍()
      expect(单.followUp).toEqual(["（见附图）"])
      expect(待发单()).toEqual(["img:followUp"])
    })

    it("#3 转述那几秒：忙着时先上待发条；这期间被停止撤下，转述回来也不再发", async () => {
      let 回话!: (r: Response) => void
      vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (回话 = r))))
      try {
        const { rt, 单, 待发单, 开过的轮 } = 摆一段({ 要转述: true })
        rt.writeWithImages("s1" as never, "看这张", [{ data: "aGk=", mimeType: "image/png" }], "followUp", "v")
        expect(待发单()).toEqual(["v:followUp"]) // 转述还没回来，已经看得见
        expect(rt.clearQueue("s1" as never)).toEqual(["v"])
        回话(new Response(JSON.stringify({ choices: [{ message: { content: "一块红色方块" } }] })))
        await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
        await 等一拍()
        await 等一拍()
        expect(单).toEqual({ followUp: [] })
        expect(开过的轮).toEqual([])
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it("#3 转述回来、还在单上：带着转述交给 pi", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "一块红色方块" } }] }))))
      try {
        const { rt, 单, 待发单 } = 摆一段({ 要转述: true })
        rt.writeWithImages("s1" as never, "看这张", [{ data: "aGk=", mimeType: "image/png" }], "followUp", "v")
        await vi.waitFor(() => expect(单.followUp).toHaveLength(1))
        expect(单.followUp[0]).toContain("一块红色方块")
        expect(待发单()).toEqual(["v:followUp"])
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it("#5 我们以为在跑、pi 说没在跑：先挂着（上待发条），这一轮收尾后按新一轮送", async () => {
      let 收尾!: () => void
      const { rt, 内部, 单, 待发单, 送到, 开过的轮, 放下 } = 摆一段({ pi在跑: false })
      ;(内部.sessions.get("s1") as { pending: Promise<void> }).pending = new Promise<void>((r) => (收尾 = r))
      rt.write("s1" as never, "撞在缝里", "followUp", "a")
      await 等一拍()
      expect(单).toEqual({ followUp: [] }) // 没交给 pi
      expect(待发单()).toEqual(["a:followUp"])
      放下()
      收尾()
      await 等一拍()
      expect(开过的轮).toEqual(["撞在缝里"])
      expect(送到()).toEqual(["a+新轮"])
      expect(待发单()).toEqual([])
    })

    it("#5 挂着的那条：收尾前会话被关了——报 queue_failed，不留未处理的 rejection（2026-09-25）", async () => {
      let 收尾!: () => void
      const { rt, 内部, 事件, 开过的轮 } = 摆一段({ pi在跑: false })
      ;(内部.sessions.get("s1") as { pending: Promise<void> }).pending = new Promise<void>((r) => (收尾 = r))
      rt.write("s1" as never, "撞在缝里", "followUp", "a")
      内部.sessions.delete("s1")
      收尾()
      await 等一拍()
      expect(开过的轮).toEqual([])
      expect(事件.filter((e) => e.kind === "queue_failed").map((e) => (e as { id: string }).id)).toEqual(["a"])
    })

    it("#5 挂着的那条被取回：收尾后不再送", async () => {
      let 收尾!: () => void
      const { rt, 内部, 开过的轮, 放下 } = 摆一段({ pi在跑: false })
      ;(内部.sessions.get("s1") as { pending: Promise<void> }).pending = new Promise<void>((r) => (收尾 = r))
      rt.write("s1" as never, "撞在缝里", "followUp", "a")
      rt.editQueue("s1" as never, "a")
      放下()
      收尾()
      await 等一拍()
      expect(开过的轮).toEqual([])
    })
  })
})

describe("调整方向（2026-09-25，spec §4.2）", () => {
  /**
   * 让假 pi 记下顺序，并演「停下」与「新的一轮」：
   * - 不带 behavior 的 `prompt` = 新的一轮开始了：pi 立起 `isStreaming`，**这一轮一直跑着**（promise 不 resolve）——
   *   真 pi 要过几道 await 才立起来，那条缝归 #5 与集成测试；
   * - `abort()`：有一轮在跑就让它收尾（它的 `.finally` 会把我们的 `inFlight` 减回去）；没有（摆一段时手设的 inFlight）就直接放下。
   */
  const 演停下 = (x: ReturnType<typeof 摆一段>, o: { 晚一拍?: boolean } = {}) => {
    const 顺序: string[] = []
    let 收这一轮: (() => void) | undefined
    x.pi.abort = async () => {
      顺序.push("abort")
      x.pi.isStreaming = false
      if (收这一轮) {
        const r = 收这一轮
        收这一轮 = undefined
        r()
      } else x.放下()
    }
    const 原清 = x.pi.clearQueue.bind(x.pi)
    x.pi.clearQueue = () => {
      顺序.push("clearQueue")
      return 原清()
    }
    const 原问 = x.pi.prompt.bind(x.pi)
    x.pi.prompt = async (text, po?: { streamingBehavior?: "followUp"; preflightResult?: (ok: boolean) => void }) => {
      if (po?.streamingBehavior) return 原问(text, po)
      顺序.push(`prompt:${text}`)
      // 真 pi：`prompt()` 开头先过几道 await（输入处理、查 key、查压缩），之后才 `preflightResult(true)`、立起 `isStreaming`
      if (o.晚一拍) await 等一拍()
      po?.preflightResult?.(true)
      x.pi.isStreaming = true
      return new Promise<void>((r) => (收这一轮 = r))
    }
    return 顺序
  }

  it("待发单上那条：先撤单、再停、再起新一轮；其余照排、id 不变", async () => {
    const x = 摆一段()
    const 顺序 = 演停下(x)
    x.rt.write("s1" as never, "改成偶数", "followUp", "a")
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    expect(await x.rt.redirect("s1" as never, { queueId: "a" })).toEqual([])
    expect(顺序).toEqual(["clearQueue", "abort", "prompt:改成偶数"])
    expect(x.送到()).toEqual(["a+新轮"])
    expect(x.单.followUp).toEqual(["画个图"])
    expect(x.待发单()).toEqual(["b:followUp"])
  })

  it("Cmd/Ctrl+回车来的（不在单上）：其余全部照排", async () => {
    const x = 摆一段()
    const 顺序 = 演停下(x)
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    expect(await x.rt.redirect("s1" as never, { queueId: "n", data: "直接换个做法" })).toEqual([])
    expect(顺序).toEqual(["clearQueue", "abort", "prompt:直接换个做法"])
    expect(x.送到()).toEqual(["n+新轮"])
    expect(x.单.followUp).toEqual(["画个图"])
    expect(x.待发单()).toEqual(["b:followUp"])
  })

  it("按下那一刻这一轮刚好自己跑完了：当普通一句发出去，不撤单也不停", async () => {
    const x = 摆一段({ inFlight: 0 })
    const 顺序 = 演停下(x)
    await x.rt.redirect("s1" as never, { queueId: "n", data: "晚了一步" })
    expect(顺序).toEqual(["prompt:晚了一步"])
    expect(x.送到()).toEqual(["n+新轮"])
  })

  it("那条已经不在单上（刚好被送走了）：抛，什么都不动", async () => {
    const x = 摆一段()
    const 顺序 = 演停下(x)
    await expect(x.rt.redirect("s1" as never, { queueId: "nope" })).rejects.toThrow(/不在待发单/)
    expect(顺序).toEqual([])
  })

  it("还在转述图片的那条：说清楚，不动它", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})))
    try {
      const x = 摆一段({ 要转述: true })
      x.rt.writeWithImages("s1" as never, "看这张", [{ data: "aGk=", mimeType: "image/png" }], "followUp", "v")
      await expect(x.rt.redirect("s1" as never, { queueId: "v" })).rejects.toThrow(/还在转述图片/)
      expect(x.待发单()).toEqual(["v:followUp"])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("停不下来：这句改排在最前、其余在后，出声；一句都不丢", async () => {
    const x = 摆一段()
    x.pi.abort = async () => {
      throw new Error("停不下来")
    }
    x.rt.write("s1" as never, "改成偶数", "followUp", "a")
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    expect(await x.rt.redirect("s1" as never, { queueId: "a" })).toEqual([])
    expect(x.单.followUp).toEqual(["改成偶数", "画个图"])
    expect(x.待发单()).toEqual(["a:followUp", "b:followUp"])
    expect(x.说了().join("")).toContain("没能停下这一步（停不下来）")
  })

  it("停下之后会话没了：那几句的 id 按原先后交回（后端放回输入框），不许丢", async () => {
    const x = 摆一段()
    x.pi.abort = async () => {
      x.内部.sessions.delete("s1")
    }
    x.rt.write("s1" as never, "改成偶数", "followUp", "a")
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    expect(await x.rt.redirect("s1" as never, { queueId: "a" })).toEqual(["a", "b"])
  })

  it("那一步在停下期间结束：工具行标已中断", async () => {
    const x = 摆一段()
    x.pi.abort = async () => {
      x.内部.translate("s1", { type: "tool_execution_end", toolCallId: "t1", toolName: "bash", isError: true, result: { content: [{ type: "text", text: "Command aborted" }] } })
      x.放下()
    }
    await x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    expect(x.事件.find((e) => e.kind === "tool_end")).toMatchObject({ toolCallId: "t1", interrupted: true })
  })

  it("两次挨得太近：一个接一个做，第二次等第一次停稳", async () => {
    const x = 摆一段()
    const 顺序 = 演停下(x)
    const 一 = x.rt.redirect("s1" as never, { queueId: "n1", data: "第一次" })
    const 二 = x.rt.redirect("s1" as never, { queueId: "n2", data: "第二次" })
    await Promise.all([一, 二])
    // 第一次停下了、起了新一轮（pi 又在跑）；第二次再撤单、再停、再起
    expect(顺序).toEqual(["clearQueue", "abort", "prompt:第一次", "clearQueue", "abort", "prompt:第二次"])
  })
})

describe("调整方向 · 审查 09-25 补的", () => {
  /** 与上面的 `演停下` 同一个假 pi，外加：`abort()` 也让缝里那条挂着的 `pending` 收尾 */
  const 演 = (x: ReturnType<typeof 摆一段>, o: { 晚一拍?: boolean } = {}) => {
    const 顺序: string[] = []
    let 收这一轮: (() => void) | undefined
    let 收旧的: (() => void) | undefined
    ;(x.内部.sessions.get("s1") as { pending: Promise<void> }).pending = new Promise<void>((r) => (收旧的 = r))
    x.pi.abort = async () => {
      顺序.push("abort")
      x.pi.isStreaming = false
      if (收这一轮) {
        const r = 收这一轮
        收这一轮 = undefined
        r()
      } else {
        x.放下()
        收旧的?.()
      }
    }
    const 原清 = x.pi.clearQueue.bind(x.pi)
    x.pi.clearQueue = () => {
      顺序.push("clearQueue")
      return 原清()
    }
    const 原问 = x.pi.prompt.bind(x.pi)
    x.pi.prompt = async (text, po?: { streamingBehavior?: "followUp"; preflightResult?: (ok: boolean) => void }) => {
      if (po?.streamingBehavior) {
        顺序.push(`排:${text}`)
        return 原问(text, po)
      }
      顺序.push(`prompt:${text}`)
      if (o.晚一拍) await 等一拍()
      po?.preflightResult?.(true)
      x.pi.isStreaming = true
      return new Promise<void>((r) => (收这一轮 = r))
    }
    return 顺序
  }

  it("I-1(b) 真 pi 晚一拍才立起 isStreaming：其余等它立起来再排，进的是 pi 的单子、不挂在缝里", async () => {
    const x = 摆一段()
    const 顺序 = 演(x, { 晚一拍: true })
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    expect(await x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })).toEqual([])
    await 等一拍()
    expect(顺序).toEqual(["排:画个图", "clearQueue", "abort", "prompt:换个做法", "排:画个图"])
    expect(x.单.followUp).toEqual(["画个图"])
    expect(x.待发单()).toEqual(["b:followUp"])
  })

  it("I-1 调整完、新一轮在跑：对重排的那条再调整方向——可以", async () => {
    const x = 摆一段()
    const 顺序 = 演(x, { 晚一拍: true })
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    await x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    await 等一拍()
    expect(await x.rt.redirect("s1" as never, { queueId: "b" })).toEqual([])
    expect(顺序.slice(-3)).toEqual(["clearQueue", "abort", "prompt:画个图"])
    expect(x.送到()).toEqual(["n+新轮", "b+新轮"])
  })

  it("I-1 连着两次 Cmd/Ctrl+回车（真 pi 晚一拍）：第二句起新一轮，其余那条仍在它之后", async () => {
    const x = 摆一段()
    const 顺序 = 演(x, { 晚一拍: true })
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    const 一 = x.rt.redirect("s1" as never, { queueId: "n1", data: "第一次" })
    const 二 = x.rt.redirect("s1" as never, { queueId: "n2", data: "第二次" })
    expect(await Promise.all([一, 二])).toEqual([[], []])
    await 等一拍()
    expect(顺序.filter((t) => t.startsWith("prompt:"))).toEqual(["prompt:第一次", "prompt:第二次"])
    expect(x.单.followUp).toEqual(["画个图"])
    expect(x.待发单()).toEqual(["b:followUp"])
    expect(x.送到()).toEqual(["n1+新轮", "n2+新轮"])
  })

  it("I-1(a) 缝里那条（我们以为在跑、pi 还没立起来）：可以调整方向，按那条起新一轮", async () => {
    const x = 摆一段({ pi在跑: false })
    const 顺序 = 演(x)
    x.rt.write("s1" as never, "撞在缝里", "followUp", "a")
    expect(await x.rt.redirect("s1" as never, { queueId: "a" })).toEqual([])
    await 等一拍()
    expect(顺序).toEqual(["clearQueue", "abort", "prompt:撞在缝里"])
    expect(x.送到()).toEqual(["a+新轮"]) // 只送一次：旧那一轮收尾时挂着的回调摘不到它了
  })

  it("I-1(a) 缝里的几条算进其余：与交给 pi 的按原先后一起排到这句后面", async () => {
    const x = 摆一段()
    const 顺序 = 演(x)
    x.rt.write("s1" as never, "一", "followUp", "a")
    await 等一拍()
    x.pi.isStreaming = false // pi 先放下了、我们的收尾还没到：这条落在缝里
    x.rt.write("s1" as never, "缝", "followUp", "g")
    expect(await x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })).toEqual([])
    await 等一拍()
    expect(顺序.filter((t) => t.startsWith("prompt:"))).toEqual(["prompt:换个做法"])
    expect(x.单.followUp).toEqual(["一", "缝"])
    expect(x.待发单()).toEqual(["a:followUp", "g:followUp"])
  })

  it("M-4 重排只发一次整份待发单，不先发半份", async () => {
    const x = 摆一段()
    演(x, { 晚一拍: true })
    x.rt.write("s1" as never, "一", "followUp", "b")
    x.rt.write("s1" as never, "二", "followUp", "c")
    await 等一拍()
    const 起 = x.事件.length
    await x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    await 等一拍()
    const 单们 = x.事件.slice(起).flatMap((e) => (e.kind === "queue" ? [e.items.map((i) => i.id)] : []))
    expect(单们).toEqual([["b", "c"]])
  })

  it("I-2 停下那一步期间按了停止：停止赢——不起新一轮、不重排，全部 id 交回（放回输入框）", async () => {
    const x = 摆一段()
    const 顺序 = 演(x)
    const 原停 = x.pi.abort
    let 放行!: () => void
    const 慢 = new Promise<void>((r) => (放行 = r))
    x.pi.abort = async () => {
      await 慢
      await 原停()
    }
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    const 调 = x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    await 等一拍()
    // 界面的「停止」：先撤单（此刻镜像是空的——其余在调整方向手里）、再中止
    expect(x.rt.clearQueue("s1" as never)).toEqual([])
    const 停 = x.rt.abort("s1" as never)
    放行()
    expect(await 调).toEqual(["n", "b"])
    await 停
    expect(顺序.some((t) => t.startsWith("prompt:"))).toBe(false)
    expect(x.单.followUp).toEqual([])
    expect(x.送到()).toEqual([])
  })

  it("I-2 中止中是计数：停止先完、调整方向还在等收尾——这期间结束的工具仍标已中断", async () => {
    const x = 摆一段()
    let 收旧的!: () => void
    ;(x.内部.sessions.get("s1") as { pending: Promise<void> }).pending = new Promise<void>((r) => (收旧的 = r))
    x.pi.abort = async () => {}
    const 调 = x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    await 等一拍()
    await x.rt.abort("s1" as never) // 它的 finally 不许把调整方向的「中止中」一并放下
    x.内部.translate("s1", { type: "tool_execution_end", toolCallId: "t1", toolName: "bash", isError: true, result: { content: [{ type: "text", text: "Command aborted" }] } })
    x.放下()
    收旧的()
    await 调
    expect(x.事件.find((e) => e.kind === "tool_end")).toMatchObject({ toolCallId: "t1", interrupted: true })
  })

  it("M-1 中止时 pi 报的那次「模型调用失败：aborted」不出声——停止与调整方向都是", async () => {
    const x = 摆一段()
    const 报失败 = () =>
      x.内部.translate("s1", { type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: "This operation was aborted" } })
    x.pi.abort = async () => {
      报失败()
      x.放下()
    }
    await x.rt.abort("s1" as never)
    ;(x.内部.sessions.get("s1") as { inFlight: number }).inFlight = 1
    await x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    expect(x.说了().filter((t) => t.includes("模型调用失败"))).toEqual([])
    // 不在中止时照旧出声
    报失败()
    expect(x.说了().filter((t) => t.includes("模型调用失败"))).toHaveLength(1)
  })

  it("M-2 Cmd/Ctrl+回车带图、模型要转述：等转述完这句起新一轮，其余在它之后", async () => {
    let 回话!: (r: Response) => void
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (回话 = r))))
    try {
      const x = 摆一段({ 要转述: true })
      const 顺序 = 演(x, { 晚一拍: true })
      x.rt.write("s1" as never, "画个图", "followUp", "b")
      await 等一拍()
      const 调 = x.rt.redirect("s1" as never, { queueId: "n", data: "看这张", images: [{ data: "aGk=", mimeType: "image/png" }] })
      await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
      await 等一拍()
      expect(顺序.some((t) => t.startsWith("prompt:"))).toBe(false) // 转述没回来：谁都不许先起
      回话(new Response(JSON.stringify({ choices: [{ message: { content: "一块红色方块" } }] })))
      expect(await 调).toEqual([])
      await 等一拍()
      const 起的 = 顺序.filter((t) => t.startsWith("prompt:"))
      expect(起的).toHaveLength(1)
      expect(起的[0]).toContain("看这张")
      expect(起的[0]).toContain("一块红色方块")
      expect(x.送到()).toEqual(["n+新轮"])
      expect(x.单.followUp).toEqual(["画个图"])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("M-2 转述期间会话被关了：这句与其余的 id 交回，不留未处理的 rejection", async () => {
    let 回话!: (r: Response) => void
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (回话 = r))))
    try {
      const x = 摆一段({ 要转述: true })
      演(x)
      x.rt.write("s1" as never, "画个图", "followUp", "b")
      await 等一拍()
      const 调 = x.rt.redirect("s1" as never, { queueId: "n", data: "看这张", images: [{ data: "aGk=", mimeType: "image/png" }] })
      await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
      await 等一拍()
      x.内部.sessions.delete("s1")
      回话(new Response(JSON.stringify({ choices: [{ message: { content: "一块红色方块" } }] })))
      expect(await 调).toEqual(["n", "b"])
      expect(x.送到()).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("M-2 普通带图一句（不忙）转述期间会话被关了：出声，不留未处理的 rejection", async () => {
    let 回话!: (r: Response) => void
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (回话 = r))))
    try {
      const x = 摆一段({ 要转述: true, inFlight: 0 })
      x.rt.writeWithImages("s1" as never, "看这张", [{ data: "aGk=", mimeType: "image/png" }], "followUp", "v")
      await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
      x.内部.sessions.delete("s1")
      回话(new Response(JSON.stringify({ choices: [{ message: { content: "一块红色方块" } }] })))
      await vi.waitFor(() => expect(x.说了().join("")).toContain("没能送出去"))
      expect(x.开过的轮).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("m-A 停止落在新一轮起跑前（pi 还在 prompt 开头的几道 await）：起跑后再停一次，这一轮不许接着跑；其余交回", async () => {
    const x = 摆一段()
    const 顺序 = 演(x, { 晚一拍: true })
    const 演的问 = x.pi.prompt as (text: string, po?: { streamingBehavior?: "followUp"; preflightResult?: (ok: boolean) => void }) => Promise<void>
    const 演的停 = x.pi.abort
    // 真 pi：`_isAgentRunActive` 还没立起来时 `abort()` 什么都不做、当场返回；起跑时 `_agentRunAbortRequested` 被复位
    let 预跑中 = false
    x.pi.abort = async () => {
      if (预跑中) {
        顺序.push("abort(落空)")
        return
      }
      return 演的停()
    }
    let 停!: Promise<void>
    x.pi.prompt = async (text, po?: { streamingBehavior?: "followUp"; preflightResult?: (ok: boolean) => void }) => {
      if (po?.streamingBehavior) return 演的问(text, po)
      预跑中 = true
      const p = 演的问(text, {
        ...po,
        preflightResult: (ok: boolean) => {
          预跑中 = false
          po?.preflightResult?.(ok)
        },
      })
      停 = x.rt.abort("s1" as never) // 人在这一拍按了停止
      return p
    }
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    expect(await x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })).toEqual(["b"])
    await 停
    const i = 顺序.indexOf("prompt:换个做法")
    expect(顺序.slice(i)).toEqual(["prompt:换个做法", "abort(落空)", "abort"])
    expect(x.pi.isStreaming).toBe(false)
    expect(x.单.followUp).toEqual([])
  })

  it("m-B 排在前一次后面等的调整方向（单上那条），期间按了停止：不抛「不在待发单上」，交回空（停止已经把它放回输入框）", async () => {
    const x = 摆一段()
    const 顺序 = 演(x)
    const 原停 = x.pi.abort
    let 放行!: () => void
    const 慢 = new Promise<void>((r) => (放行 = r))
    x.pi.abort = async () => {
      await 慢
      await 原停()
    }
    x.rt.write("s1" as never, "画个图", "followUp", "b")
    await 等一拍()
    const 一 = x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    const 二 = x.rt.redirect("s1" as never, { queueId: "b" })
    await 等一拍()
    x.rt.clearQueue("s1" as never)
    const 停 = x.rt.abort("s1" as never)
    放行()
    expect(await 一).toEqual(["n", "b"])
    expect(await 二).toEqual([])
    await 停
    expect(顺序.some((t) => t.startsWith("prompt:"))).toBe(false)
  })

  it("一个接一个的锁：前一次抛了，后一次照样做", async () => {
    const x = 摆一段()
    const 顺序 = 演(x)
    const 一 = x.rt.redirect("s1" as never, { queueId: "nope" })
    const 二 = x.rt.redirect("s1" as never, { queueId: "n", data: "换个做法" })
    await expect(一).rejects.toThrow(/不在待发单/)
    expect(await 二).toEqual([])
    expect(顺序).toContain("prompt:换个做法")
  })
})

