import { Type } from "typebox"
import { ASK_USER_QUESTION, QuestionsSchema, type Question, type QuestionRecord } from "../protocol/questions.js"

export function createAskUserQuestionTool(ask: (id: string, questions: Question[], signal?: AbortSignal) => Promise<QuestionRecord>) {
  return {
    name: ASK_USER_QUESTION,
    // Pause subsequent tools in the same model message until the human answers.
    executionMode: "sequential" as const,
    label: ASK_USER_QUESTION,
    description: "需要用户决定关键条件时，先单独调用此工具，再根据回答制定方案。一次集中问 1–3 个真正影响结果的问题，先问最重要的。每题只问一个决定，给出简短标题。能明确列举时提供 2–4 个有区别的选项，说明差别；适合推荐时标明理由，可提供“由 DAWN 推荐”。事实、路径或具体数值允许自由填写，不编造默认值。已有答案或仅属实现细节时直接继续。跳过或取消不代表授权。",
    promptSnippet: "ask_user_question: ask the human for missing information or a choice",
    promptGuidelines: ["需要用户决定的分析范围、分组或方法时，调用 ask_user_question；已有明确指示不重复询问。取消或跳过不代表批准；不得编造答案。"],
    parameters: Type.Object({ questions: Type.Array(Type.Object({
      id: Type.String(), question: Type.String(), header: Type.Optional(Type.String()),
      options: Type.Optional(Type.Array(Type.Object({ label: Type.String(), description: Type.Optional(Type.String()) }), { maxItems: 8 })),
      multi_select: Type.Optional(Type.Boolean()),
    }), { minItems: 1, maxItems: 3 }) }),
    async execute(id: string, params: { questions?: unknown }, signal?: AbortSignal) {
      try {
        const questions = QuestionsSchema.parse(params.questions)
        const record = await ask(id, questions, signal)
        const result = record.state === "answered" ? record.answer : { cancelled: true, state: record.state, message: "用户未提供答案；这不代表授权。不要自行猜测需要用户确认的信息。" }
        return { content: [{ type: "text" as const, text: JSON.stringify(result) }], details: undefined }
      } catch (error) {
        return { content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }], isError: true, details: undefined }
      }
    },
  }
}
