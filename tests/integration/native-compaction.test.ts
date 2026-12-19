/**
 * 压缩的**真实链路**（2026-09-27，spec `2026-09-27-上下文用量与压缩-design.md` §7）。
 *
 * 真的 `ModelRuntime`、真的 pi agent loop 与压缩（`prepareCompaction` / 摘要调用 / `appendCompaction`）；
 * 只有模型回复是确定的——假模型认出 pi 的摘要请求回 `假摘要`，带「塞满上下文」的一句报 12 万输入 token。
 * `compaction: { keepRecentTokens: 1 }`：pi 默认要保留最近 2 万 token，两三句话的对话「没有可压缩的」。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NativeRuntime } from "../../src/runtime/native.js"
import type { AgentEvent } from "../../src/runtime/types.js"
// @ts-expect-error -- .mjs 脚本，无类型声明；它同时服务于 npm run dev:mock
import { startMockInferenceServer, mockModelsJson } from "../../scripts/mock-inference-server.mjs"

let server: { url: string; requests: { body: unknown }[]; close: () => Promise<void> }
let dir: string
let workspace: string
let modelsPath: string

beforeAll(async () => {
  server = await startMockInferenceServer({
    toolCall: (body: { messages: { role: string; content: unknown }[] }) => {
      const last = body.messages.at(-1)
      if (last?.role !== "user" || !JSON.stringify(last.content).includes("读取大表")) return
      return { toolName: "read", args: { path: "data.txt" },
        usage: { prompt_tokens: 799_900, completion_tokens: 8, total_tokens: 799_908 } }
    },
  })
  dir = mkdtempSync(join(tmpdir(), "dawn-compaction-"))
  workspace = join(dir, "workspace")
  mkdirSync(workspace, { recursive: true })
  writeFileSync(join(workspace, "data.txt"), "DATA_ROW 1234\n".repeat(200))
  modelsPath = join(dir, "models.json")
  const catalog = mockModelsJson(server.url)
  for (const contextWindow of [8_192, 145_000, 160_000, 1_000_000]) {
    const id = `window-${contextWindow}`
    catalog.providers.deepseek.models.push({ id, name: id, contextWindow, maxTokens: 64_000, reasoning: contextWindow === 1_000_000 })
  }
  writeFileSync(modelsPath, JSON.stringify(catalog, null, 2))
})
afterAll(async () => {
  await server?.close()
})

async function 起一段(id: string, resume = false, model = "deepseek-flash") {
  const runtime = new NativeRuntime({ modelsPath, ...(model === "deepseek-flash" ? { compaction: { keepRecentTokens: 1 } } : {}) })
  const 事件: AgentEvent[] = []
  runtime.attach(id as never, (e) => 事件.push(e))
  await runtime.start({
    sessionId: id as never,
    workspace,
    sessionDir: join(dir, id),
    native: { provider: "deepseek", model },
    ...(resume ? { resume: true } : {}),
  })
  const 说 = async (话: string) => {
    runtime.write(id as never, 话)
    await runtime.waitForIdle(id as never)
  }
  return { runtime, 事件, 说 }
}

describe("真 pi · 压缩", () => {
  it("普通长对话在旧触发线前压缩，摘要输出有界，原会话继续", async () => {
    const id = "s-early"
    const { runtime, 事件, 说 } = await 起一段(id, false, "window-145000")
    try {
      await 说("最早的记录")
      await 说("a".repeat(82_000))
      const start = server.requests.length
      await 说("塞满上下文")
      expect(事件.filter(e => e.kind === "compaction_end")).toMatchObject([
        { reason: "threshold", status: "done", tokensBefore: 120_008 },
      ])
      const requests = server.requests.slice(start).map(r => r.body as { max_tokens?: number; max_completion_tokens?: number })
      const limits = requests.map(r => r.max_tokens ?? r.max_completion_tokens)
      expect(limits[0]).toBe(64_000)
      expect(limits[1]).toBe(13_107)
      await 说("接着分析")
      expect(JSON.stringify(server.requests.at(-1)?.body)).toContain("假摘要")
      expect(事件.filter(e => e.kind === "turn_usage")).toHaveLength(4)
    } finally {
      await runtime.stop(id)
    }
  })

  it("上一轮未过线，计入新输入后先压缩再提交，长输入只发一次", async () => {
    const id = "s-preflight"
    const { runtime, 事件, 说 } = await 起一段(id, false, "window-160000")
    try {
      await 说("第一批记录")
      await 说("a".repeat(82_000))
      await 说("塞满上下文")
      expect(事件.some(e => e.kind === "compaction_start")).toBe(false)
      const start = server.requests.length
      await 说("第二批记录" + "b".repeat(36_000))
      const calls = server.requests.slice(start).map(r => JSON.stringify(r.body))
      expect(calls.filter(body => body.includes("第二批记录"))).toHaveLength(1)
      expect(calls.at(-1)?.includes("假摘要")).toBe(true)
      expect(calls.at(-1)?.includes("第二批记录")).toBe(true)
      expect(runtime.contextUsage(id)?.compactAt).toBe(128_000)
    } finally {
      await runtime.stop(id)
    }
  })

  it("百万窗口在工具结果越线时压缩，下次请求含摘要与本次工具结果", async () => {
    const id = "s-tool"
    const { runtime, 事件, 说 } = await 起一段(id, false, "window-1000000")
    try {
      await 说("第一批记录")
      await 说("a".repeat(82_000))
      await 说("读取大表")
      expect(事件.filter(e => e.kind === "compaction_end")).toMatchObject([{ reason: "threshold", status: "done" }])
      const final = JSON.stringify(server.requests.at(-1)?.body)
      expect(final.includes("假摘要")).toBe(true)
      expect(final.includes("DATA_ROW")).toBe(true)
      expect(事件.filter(e => e.kind === "tool_start")).toHaveLength(1)
    } finally {
      await runtime.stop(id)
    }
  })

  it("在发送前的压缩阶段按停止，不能继续提交被取消的长输入", async () => {
    const id = "s-cancel"
    const { runtime, 事件, 说 } = await 起一段(id, false, "window-160000")
    try {
      await 说("第一批记录")
      await 说("a".repeat(82_000))
      await 说("塞满上下文")
      const off = runtime.attach(id, e => {
        if (e.kind === "compaction_start") void runtime.abort(id)
      })
      const start = server.requests.length
      await 说("不要发出" + "b".repeat(36_000))
      off()
      expect(事件).toContainEqual(expect.objectContaining({ kind: "compaction_end", status: "cancelled" }))
      expect(server.requests.slice(start).some(r => JSON.stringify(r.body).includes("不要发出"))).toBe(false)
      expect(runtime.contextUsage(id)?.compactAt).toBe(128_000)
      await 说("恢复对话")
      expect(JSON.stringify(server.requests.at(-1)?.body).includes("恢复对话")).toBe(true)
    } finally {
      await runtime.stop(id)
    }
  })

  it("尊重会话中关闭自动压缩的设置", async () => {
    const id = "s-disabled"
    mkdirSync(join(dir, id, "pi"), { recursive: true })
    writeFileSync(join(dir, id, "pi", "settings.json"), JSON.stringify({ compaction: { enabled: false } }))
    const { runtime, 事件, 说 } = await 起一段(id)
    try {
      await 说("第一批记录")
      await 说("塞满上下文")
      await 说("继续")
      expect(runtime.contextUsage(id)?.compactAt).toBeUndefined()
      expect(事件.some(e => e.kind === "compaction_start")).toBe(false)
    } finally {
      await runtime.stop(id)
    }
  })

  it("按模型指定的预留值在发送后恢复，切换时沿用会话设置", async () => {
    const id = "s-override"
    const compaction = { reserveTokens: 30_000, modelOverrides: { "deepseek/window-160000": { reserveTokens: 42_000 } } }
    mkdirSync(join(dir, id, "pi"), { recursive: true })
    writeFileSync(join(dir, id, "pi", "settings.json"), JSON.stringify({ compaction }))
    const { runtime, 说 } = await 起一段(id, false, "window-160000")
    try {
      await 说("生成测试数据")
      expect(runtime.contextUsage(id)?.compactAt).toBe(118_000)
      await runtime.setModel(id, "deepseek", "window-145000")
      expect(runtime.contextUsage(id)?.compactAt).toBe(115_000)
      const saved = JSON.parse(readFileSync(join(dir, id, "pi", "settings.json"), "utf8"))
      expect(saved.compaction).toEqual(compaction)
    } finally {
      await runtime.stop(id)
    }
  })

  it("切换模型按新窗口调整，短窗口仍有可用空间", async () => {
    const id = "s-switch"
    const { runtime } = await 起一段(id, false, "window-1000000")
    try {
      expect(runtime.contextUsage(id)?.compactAt).toBe(800_000)
      await runtime.setConfigOption(id, "dawn.thinking", "high")
      expect(runtime.contextUsage(id)?.compactAt).toBe(800_000)
      await runtime.setModel(id, "deepseek", "window-8192")
      expect(runtime.contextUsage(id)?.compactAt).toBeGreaterThan(4_096)
      await runtime.setModel(id, "deepseek", "window-1000000")
      expect(runtime.contextUsage(id)?.compactAt).toBe(800_000)
      const saved = JSON.parse(readFileSync(join(dir, id, "pi", "settings.json"), "utf8"))
      expect(saved.compaction).toBeUndefined()
    } finally {
      await runtime.stop(id)
    }
  })

  it("手动：两句之后压 → start / end 各一条、摘要是假模型写的；仪表说刚压过；再说一句仪表回来；续接时前后都在、中间一条压缩", { timeout: 60_000 }, async () => {
    const { runtime, 事件, 说 } = await 起一段("s-manual")
    await 说("第一句")
    await 说("第二句")
    expect(runtime.contextUsage("s-manual" as never)).toMatchObject({ usedTokens: 20, contextWindow: 128_000, compactAt: 102_400 })

    runtime.compact("s-manual" as never, "保留暗号")
    await runtime.waitForIdle("s-manual" as never)

    const 压 = 事件.filter((e) => e.kind === "compaction_start" || e.kind === "compaction_end")
    expect(压.map((e) => e.kind)).toEqual(["compaction_start", "compaction_end"])
    const 收 = 压[1] as Extract<AgentEvent, { kind: "compaction_end" }>
    expect(收.status, 收.error).toBe("done")
    expect(收.reason).toBe("manual")
    expect(收.summary).toContain("假摘要：用户在试压缩")
    // 我们给的要求真的进了摘要请求。**不是「最后一问」**：keepRecentTokens 1 会把最后一轮切开，
    // pi 先摘要切点之前的历史（带要求）、再单独摘要被切开那一轮的前半截（不带要求）——两问并发，最后一问是后者
    expect(server.requests.some((r) => JSON.stringify(r.body).includes("保留暗号"))).toBe(true)

    expect(runtime.contextUsage("s-manual" as never)).toMatchObject({ afterCompaction: true })
    expect(runtime.contextUsage("s-manual" as never)?.usedTokens).toBeUndefined()

    await 说("第三句")
    expect(runtime.contextUsage("s-manual" as never)?.usedTokens).toBe(20)
    // 压缩前那两次回复的用量没有被再报一次：一共三次回复、三次用量
    expect(事件.filter((e) => e.kind === "turn_usage")).toHaveLength(3)

    const 史 = await runtime.history("s-manual" as never)
    const 形 = 史.map((x) => (x.kind === "text" ? `${x.who}:${x.text}` : x.kind))
    expect(形.indexOf("user:第一句"), JSON.stringify(形)).toBeGreaterThanOrEqual(0)
    expect(形.indexOf("user:第一句")).toBeLessThan(形.indexOf("compaction"))
    expect(形.indexOf("compaction")).toBeLessThan(形.indexOf("user:第三句"))
    const 点 = 史.find((x) => x.kind === "compaction")
    expect(点 && 点.kind === "compaction" ? 点.summary : "").toContain("假摘要")
    await runtime.stop("s-manual" as never)

    // 真续接（换一个运行时、从记录里读回来）：压缩点与压缩前的来往都在；接着说一句只报这一句的用量
    const 续 = await 起一段("s-manual", true)
    const 续史 = await 续.runtime.history("s-manual" as never)
    const 续形 = 续史.map((x) => (x.kind === "text" ? `${x.who}:${x.text}` : x.kind))
    expect(续形, JSON.stringify(续形)).toEqual(形)
    await 续.说("第四句")
    expect(续.事件.filter((e) => e.kind === "turn_usage"), "续接前那条老回复不许被当成新用量再报一次").toHaveLength(1)
    await 续.runtime.stop("s-manual" as never)
  })

  it("自动：「塞满上下文」那一轮收尾时 pi 自己压 → 一条 threshold 的 end", { timeout: 60_000 }, async () => {
    const { 事件, 说 } = await 起一段("s-auto")
    await 说("你好")
    await 说("塞满上下文")
    const 收 = 事件.find((e) => e.kind === "compaction_end") as Extract<AgentEvent, { kind: "compaction_end" }> | undefined
    expect(收, "过线之后 pi 该自己压").toBeDefined()
    expect(收!.reason).toBe("threshold")
    expect(收!.status, 收!.error).toBe("done")
    expect(收!.tokensBefore).toBeGreaterThanOrEqual(120_000)
  })
})
