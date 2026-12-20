import { needsHuman, requestsManualAnswer } from './model-answer.js'
import {
  validateQuestionAnswer, type Question, type QuestionAction, type QuestionAnswer,
  type QuestionItem, type QuestionRecord,
} from '../protocol/questions.js'

export type ModelAnswer = (input: {
  question: Question
  previous: { question: Question; answer: QuestionItem; byModel?: true }[]
  signal: AbortSignal
}) => Promise<unknown>

type Timer = NonNullable<QuestionRecord['step']>['timer']
const perQuestionMs = 60_000

/** A single clock per pending request. Only confirmed steps enter the next model prompt. */
export class QuestionCountdown {
  private index = 0
  private timer: Timer = 'paused'
  private timeout?: ReturnType<typeof setTimeout>
  private generating: AbortController | undefined
  private readonly paused = new Set<string>()
  private readonly given = new Map<string, QuestionItem>()
  private readonly modelIds = new Set<string>()

  constructor(
    private questions: Question[],
    private model: ModelAnswer,
    private publish: () => void,
    private finish: (answer: QuestionAnswer, modelIds: string[]) => void,
  ) {}

  snapshot() {
    const answers = this.questions.flatMap(q => this.given.get(q.id) ?? [])
    return {
      step: { index: this.index, timer: this.timer, answers },
      ...(this.modelIds.size ? { modelAnswerIds: [...this.modelIds] } : {}),
    }
  }

  stop() {
    clearTimeout(this.timeout)
    this.generating?.abort()
    this.generating = undefined
  }

  pauseAll() {
    for (const q of this.questions) this.paused.add(q.id)
    this.show(this.index)
  }

  private requiresManualAnswer() {
    return this.questions.some(q => {
      const answer = this.given.get(q.id)
      if (!answer || this.modelIds.has(q.id)) return false
      // Do not forward answers to sensitive questions to the defaults call.
      return needsHuman(q) || answer.selected.some(requestsManualAnswer) || requestsManualAnswer(answer.custom ?? '')
    })
  }

  show(index: number) {
    const question = this.questions[index]
    if (!question) throw new Error('没有这道题')
    this.stop()
    this.index = index
    if (this.paused.has(question.id) || this.given.has(question.id)) this.timer = 'paused'
    else if (needsHuman(question) || this.requiresManualAnswer()) this.timer = 'manual'
    else {
      this.timer = Date.now() + perQuestionMs
      this.timeout = setTimeout(() => void this.generate(question), perQuestionMs)
      this.timeout.unref()
    }
    this.publish()
  }

  act(id: string, action: QuestionAction) {
    if (id !== this.questions[this.index]!.id) throw new Error('当前题目已改变')
    if (action === 'pause') {
      this.paused.add(id)
      this.revise(id)
      this.show(this.index)
    } else if (action === 'back' || action === 'forward') {
      this.show(this.index + (action === 'back' ? -1 : 1))
    } else {
      this.accept(action.answer, false)
    }
  }

  private revise(id: string) {
    // The model saw all answers confirmed before its call. Navigation can make
    // this order different from the order of the questions on the card.
    const order = [...this.given.keys()]
    const start = order.indexOf(id)
    if (start < 0) return
    for (const key of order.slice(start)) {
      if (key !== id && !this.modelIds.has(key)) continue
      this.given.delete(key)
      this.modelIds.delete(key)
    }
  }

  private accept(value: unknown, byModel: boolean) {
    const question = this.questions[this.index]!
    const answer = validateQuestionAnswer([question], { answers: [value] }).answers[0]!
    if (byModel && !answer.selected.length && !answer.custom) throw new Error('模型未能代答')
    // Skipping a previously answered question can replace it without a pause.
    if (!byModel && JSON.stringify(this.given.get(question.id)) !== JSON.stringify(answer)) this.revise(question.id)
    const missing = this.questions.findIndex(q => q.id !== question.id && !this.given.has(q.id))
    if (missing < 0) {
      // Commit only after persistence succeeds. An I/O failure leaves this step retryable.
      const ids = [...this.modelIds]
      if (byModel) ids.push(question.id)
      this.finish({ answers: this.questions.map(q => q.id === question.id ? answer : this.given.get(q.id)!) }, ids)
      return
    }
    this.given.set(question.id, answer)
    if (byModel) this.modelIds.add(question.id)
    const next = this.questions.findIndex((q, i) => i > this.index && !this.given.has(q.id))
    this.show(next < 0 ? missing : next)
  }

  private async generate(question: Question) {
    const controller = new AbortController()
    this.generating = controller
    this.timer = 'generating'
    this.publish()
    const previous = this.questions.flatMap(q => {
      const answer = this.given.get(q.id)
      return answer ? [{ question: q, answer, ...(this.modelIds.has(q.id) ? { byModel: true as const } : {}) }] : []
    })
    try {
      const answer = await this.model({ question, previous, signal: controller.signal })
      if (!controller.signal.aborted) this.accept(answer, true)
    } catch {
      if (controller.signal.aborted) return
      this.paused.add(question.id)
      this.timer = 'manual'
      this.publish()
    }
  }
}
