import { Type } from "typebox"
import { ASK_USER_QUESTION, QuestionsSchema, type Question, type QuestionRecord } from "../protocol/questions.js"

export function createAskUserQuestionTool(ask: (id: string, questions: Question[], signal?: AbortSignal) => Promise<QuestionRecord>) {
  return {
    name: ASK_USER_QUESTION,
    // Pause subsequent tools in the same model message until the human answers.
    executionMode: "sequential" as const,
    label: ASK_USER_QUESTION,
    description: "当不同选择会改变核心结果，且用户尚未决定或授权自定时，在列清单前单独提问并等待回答。一次 1–3 题，每题一个决定，优先问影响最大的。可自行核实的事实和执行细节不问。" +
      "每个选项都要符合用户已定的对象、数量、单位、范围和限制，不得扩大范围。已指定单次就只在单次内选择，不提供系列方案；不把人数改成组数。" +
      "选项能覆盖主要情况时给出 2–4 个，说明差别。有依据才推荐，推荐项放在首位，注明理由。开放题或需要用户提供具体内容时省略 options，直接让用户输入文字。跳过或取消不代表授权。",
    promptSnippet: "ask_user_question: ask the human for missing information or a choice",
    promptGuidelines: ["需要用户决定的分析范围、分组或方法时，调用 ask_user_question；已有明确指示不重复询问。取消或跳过不代表批准；不得编造答案。"],
    parameters: Type.Object({ questions: Type.Array(Type.Object({
      id: Type.String({ description: "本批次内唯一，用于匹配回答" }), question: Type.String(), header: Type.Optional(Type.String()),
      options: Type.Optional(Type.Array(Type.Object({
        label: Type.String(),
        description: Type.Optional(Type.String({ description: "选项的影响或推荐理由" })),
      }, { additionalProperties: false }), { maxItems: 8 })),
      multi_select: Type.Optional(Type.Boolean()),
    }), { minItems: 1, maxItems: 3 }) }),
    async execute(id: string, params: { questions?: unknown }, signal?: AbortSignal) {
      try {
        const questions = QuestionsSchema.parse(params.questions)
        const record = await ask(id, questions, signal)
        const result = record.state === "answered"
          ? record.modelAnswerIds ? { ...record.answer, modelAnswerIds: record.modelAnswerIds,
            message: "标记的题目由模型超时代答，只是可调整的假设，不代表用户授权或已核实事实。保留真人回答，按这些条件调用 todo_write，最终说明采用的假设。" } : record.answer
          : { cancelled: true, state: record.state, message: "用户未提供答案；这不代表授权。不要自行猜测需要用户确认的信息。" }
        return { content: [{ type: "text" as const, text: JSON.stringify(result) }], details: undefined }
      } catch (error) {
        return { content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }], isError: true, details: undefined }
      }
    },
  }
}
