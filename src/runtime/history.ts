import { z } from "zod"
import { ResearchSummaryItemSchema, type ResearchSummaryItem } from "../protocol/events.js"
import { researchSummaryEntry } from "./research-summary.js"
import { SkillReadSchema, type SkillReadReceipt } from "../protocol/skill-reads.js"
import { ASK_USER_QUESTION, QuestionRecordSchema, QuestionsSchema, validateQuestionAnswer } from "../protocol/questions.js"
import { displayTerminalRequest } from '../terminal/request.js'
/**
 * pi 的会话记录 → 界面认识的历史条目（会话续接 2026-08-11；2026-09-27 从 `native.ts` 搬出来）。
 *
 * **两处共用**：主对话续接（`native.ts` 的 `history()`）、子 agent 的会话文件读回（`subagent/run-dir.ts`）。
 * 抄一份就是第二个家——两份翻法迟早各自漂。
 *
 * 工具调用还原成「已完成」，压缩条目还原成压缩标记，思考只投影模型提供的可见文本。
 *
 * **第三个读者**（2026-09-27，会话全文搜索）：搜索在**不起运行时**时读旧对话（`pi-record.ts`），
 * 它数出来的第几条必须与点进去之后转录里的第几条是同一个数——否则「跳到那一处」跳到的是别处。
 * 所以三处都调 `还原历史`，由结构保证一致，而不是由几份相似的代码碰巧一致。
 */
import type { RestoredItem } from "./types.js"
import { 提取案例字段 } from "../cases/results.js"
import { 出方案工具名, type 方案 } from "../protocol/plan.js"

// A symbol cannot be forged by JSON in a chat message. Only host custom entries get this marker.
const hostSkillRead = Symbol("host-skill-read")
const hostResearchSummary = Symbol("host-research-summary")
const customSkillReadSchema = z.object({
  id: z.string().min(1).max(512), skillRead: SkillReadSchema,
  at: z.number().int().nonnegative().max(8_640_000_000_000_000).optional(),
}).strict()
const trustedSkillTools = new Set(["use_skill", "read", "resource_read"])

/** pi 记下的一条消息。**只声明我们真的读的那几个字段** */
export type 历史消息 =
  | { role: "research_summary"; item: ResearchSummaryItem; [hostResearchSummary]: true }
  | { role: "user"; content: string | { type: string; text?: string }[]; timestamp?: number }
  | {
      role: "assistant"
      branchEntryId?: string
      provider?: string
      model?: string
      content: ({ type: "text"; text: string } | { type: "toolCall"; id: string; name: string; arguments: unknown } | { type: "thinking"; thinking?: string; redacted?: boolean })[]
      timestamp?: number
    }
  | { role: "toolResult"; toolCallId: string; toolName: string; content: { type: string; text?: string }[]; isError?: boolean; details?: { truncation?: { truncated?: boolean }; fullOutputPath?: string; skillRead?: unknown }; timestamp?: number }
  /** 不是 pi 的消息：`getBranch()` 里的 `compaction` 条目，`history()` 自己造的记号（2026-09-27） */
  | { role: "compaction"; summary: string; tokensBefore: number }
  | { role: "skill_read"; id: string; skillRead: SkillReadReceipt; timestamp?: number; [hostSkillRead]: true }

/** 内容可能是一段字符串，也可能是一串块。**图片不还原成文字**，如实标一下 */
export function 取文本(content: string | { type: string; text?: string }[]): string {
  if (typeof content === "string") return content
  return content
    .map((c) => (c.type === "text" ? (c.text ?? "") : c.type === "image" ? "（图片）" : ""))
    .join("")
}

/** pi 的 `timestamp` 是毫秒数；缺了、坏了就不给——**缺失不等于 0**（2026-09-27） */
function 时刻(m: { timestamp?: unknown }): { at: number } | Record<string, never> {
  return typeof m.timestamp === "number" && Number.isFinite(m.timestamp) && m.timestamp > 0 ? { at: m.timestamp } : {}
}

/**
 * `SessionManager.getBranch()`（从根到当前叶子的全部条目）→ 历史消息。
 * 走完整的那条路径、不走 `buildSessionContext()`（那是给模型的，压缩过就只剩摘要），见 `native.ts` 的 `history()`。
 */
export function 分支转消息(分支: readonly unknown[]): 历史消息[] {
  return (分支 as { type: string; id?: string; message?: unknown; summary?: string; tokensBefore?: number; customType?: string; data?: unknown }[]).flatMap((x): 历史消息[] => {
    if (x.type === "message" && x.message) {
      // Internal synthetic records must come from a host custom entry, never a message role.
      const role = (x.message as { role?: unknown }).role
      if (role === "skill_read" || role === "research_summary") return []
      const message = x.message as 历史消息
      return [message.role === "assistant" && x.id ? { ...message, branchEntryId: x.id } : message]
    }
    if (x.type === "compaction") return [{ role: "compaction", summary: x.summary ?? "", tokensBefore: x.tokensBefore ?? 0 }]
    if (x.type === "custom" && x.customType === researchSummaryEntry) {
      const parsed = ResearchSummaryItemSchema.safeParse(x.data)
      if (parsed.success) return [{ role: "research_summary", item: parsed.data, [hostResearchSummary]: true }]
    }
    if (x.type === "custom" && x.customType === "dawn-skill-read") {
      const parsed = customSkillReadSchema.safeParse(x.data)
      if (parsed.success) return [{ role: "skill_read", id: parsed.data.id, skillRead: parsed.data.skillRead,
        ...(parsed.data.at === undefined ? {} : { timestamp: parsed.data.at }), [hostSkillRead]: true }]
    }
    return []
  })
}

export function 消息转历史(消息: readonly 历史消息[]): RestoredItem[] {
  const 出: RestoredItem[] = []
  const 待补结果 = new Map<string, RestoredItem & { kind: "tool" }>()
  const summaries = new Set<string>()

  for (const m of 消息) {
    if (m.role === "research_summary") {
      if (m[hostResearchSummary] && !summaries.has(m.item.id)) {
        summaries.add(m.item.id)
        出.push({ kind: "research_summary", item: m.item, at: m.item.at })
      }
      continue
    }
    if (m.role === "skill_read") {
      if (m[hostSkillRead]) 出.push({ kind: "tool", id: m.id, name: "skill_read", input: {}, result: "", skillRead: m.skillRead, ...时刻(m) })
      continue
    }
    if (m.role === "compaction") {
      出.push({ kind: "compaction", summary: m.summary, tokensBefore: m.tokensBefore })
      continue
    }
    if (m.role === "user") {
      const text = displayTerminalRequest(取文本(m.content))
      if (text.trim()) 出.push({ kind: "text", who: "user", text, ...时刻(m) })
      continue
    }
    if (m.role === "assistant") {
      const text = (m.content ?? [])
        .filter((c): c is { type: "text"; text: string } => c.type === "text")
        .map((c) => c.text)
        .join("")
      const thinkingSegments: { text: string; afterToolCallId?: string }[] = []
      let lastToolInMessage: string | undefined
      for (const block of m.content ?? []) {
        if (block.type === "toolCall") lastToolInMessage = block.id
        if (block.type === "thinking" && !block.redacted && typeof block.thinking === "string" && block.thinking.trim()) {
          thinkingSegments.push({ text: block.thinking, ...(lastToolInMessage ? { afterToolCallId: lastToolInMessage } : {}) })
        }
      }
      const thinking = thinkingSegments.map(segment => segment.text).join("\n")
      if (text.trim() || thinking) 出.push({
        kind: "text", who: "agent", text,
        ...(text.trim() && !lastToolInMessage && m.branchEntryId ? { branchEntryId: m.branchEntryId } : {}),
        ...(text.trim() && lastToolInMessage ? { progress: true } : {}),
        ...(thinking ? { thinking } : {}),
        ...(thinkingSegments.some(segment => segment.afterToolCallId) ? { thinkingSegments } : {}),
        ...(m.provider ? { provider: m.provider } : {}), ...(m.model ? { model: m.model } : {}), ...时刻(m),
      })
      for (const c of m.content ?? []) {
        if (c.type !== "toolCall") continue
        const 条: RestoredItem & { kind: "tool" } = {
          kind: "tool",
          id: c.id,
          name: c.name,
          input: c.arguments,
          ...时刻(m),
        }
        出.push(条)
        待补结果.set(c.id, 条)
      }
      continue
    }
    if (m.role === "toolResult") {
      const 条 = 待补结果.get(m.toolCallId)
      const skillRead = !m.isError && trustedSkillTools.has(m.toolName) && (!条 || 条.name === m.toolName)
        ? SkillReadSchema.safeParse(m.details?.skillRead) : undefined
      const caseResults = 提取案例字段(条?.name ?? m.toolName, m.content)
      const metadata = {
        ...(caseResults ? { caseResults } : {}),
        ...(skillRead?.success ? { skillRead: skillRead.data } : {}),
        ...(typeof m.isError === 'boolean' ? { isError: m.isError } : {}),
        ...(m.details?.truncation?.truncated ? { truncated: true } : {}),
        ...(typeof m.details?.fullOutputPath === 'string' && m.details.fullOutputPath ? { fullOutputPath: m.details.fullOutputPath } : {}),
      }
      // **没见过对应调用的结果也照记**——宁可多一条，不可丢一条
      if (!条) {
        出.push({
          kind: "tool",
          id: m.toolCallId,
          name: m.toolName,
          input: undefined,
          result: 取文本(m.content),
          ...metadata,
          ...时刻(m),
        })
        continue
      }
      条.result = 取文本(m.content)
      delete 条.skillRead
      Object.assign(条, metadata)
    }
  }
  return 出.map((item): RestoredItem => {
    if (item.kind !== "tool" || item.name !== ASK_USER_QUESTION) return item
    const parsed = QuestionsSchema.safeParse((item.input as { questions?: unknown } | undefined)?.questions)
    if (!parsed.success) return item
    let question: import("../protocol/questions.js").QuestionRecord = { requestId: item.id, questions: parsed.data, state: "interrupted" }
    if (item.result) {
      try {
        const result = JSON.parse(item.result)
        if (result.answers) {
          const { modelAnswerIds, message, ...answer } = result
          question = QuestionRecordSchema.parse({
            ...question, state: "answered", answer: validateQuestionAnswer(parsed.data, modelAnswerIds ? answer : result),
            ...(modelAnswerIds ? { modelAnswerIds } : {}),
          })
        }
        else if (result.state === "cancelled") question = { ...question, state: "cancelled" }
      } catch { /* Unreadable or interrupted results stay visibly interrupted. */ }
    }
    return { kind: "question", question, ...(item.at ? { at: item.at } : {}) }
  })
}

/**
 * `getBranch()` 的条目 → 恢复条目（2026-09-27）。续接（`native.ts`）、子 agent 读回（`run-dir.ts`）、
 * 全文搜索（`pi-record.ts`）都调这一个——见文件头「第三个读者」。
 */
export function 还原历史(分支: readonly unknown[]): RestoredItem[] {
  return 消息转历史(分支转消息(分支))
}

/**
 * 先出方案（2026-09-27；2026-09-28 从 `native.ts` 的 `history()` 搬到这里）：方案簿里记着的那次 `propose_plan` 调用**原位**换成方案卡，
 * 簿里没有的（簿读坏了、老记录、交失败的那次）照旧是工具行，不编一个状态。一换一，条数不变。
 *
 * **续接（`history()`）与全文搜索（`pi-record.ts` 的 `读记录`）都调这一个**——搜索此前不换，同一次调用在搜索那边是 id `<toolCallId>` 的工具行，
 * 点开后却是 `plan:<toolCallId>` 的卡片：按 id 找不到、按 nth 数也歪（卡片之后的每一处都错一位）。
 */
export function 换上方案卡(条: readonly RestoredItem[], 找: (planId: string) => 方案 | undefined): RestoredItem[] {
  return 条.map((x) => {
    if (x.kind !== "tool" || x.name !== 出方案工具名) return x
    const 记 = 找(x.id)
    return 记 ? { kind: "plan" as const, plan: 记 } : x
  })
}
