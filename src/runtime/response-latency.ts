import {appendFile} from 'node:fs'
import {join} from 'node:path'
import {
  clampThinkingLevel, getCurrentTools, getSupportedThinkingLevels,
  type Api, type Model, type SimpleStreamOptions, type TranscriptContext,
} from '@earendil-works/pi-ai'
import { SUMMARY_OUTPUT_LIMIT } from './compaction-policy.js'
import type { GoalTool } from './session-progress.js'
import {projectTools, withTools} from './tool-demand.js'
import type {AgentSession, AgentSessionEvent} from '@earendil-works/pi-coding-agent'

// An affirmative "好" or "继续" can authorize a pending action. Only match
// self-contained conversation, never infer intent from prompt length alone.
export function isQuickChat(text: string): boolean {
  const line = text.trim()
  if (line.length > 80 || /[\r\n]/.test(line)) return false
  if (/^(?:你好呀?|您好|早上好|晚上好|在吗|谢谢你?|多谢|辛苦了|你是谁|你是什么模型|hi|hello|thanks|thank you|who are you)[呀啊吗]?[！!。.？?～~]*$/i.test(line)) return true
  if (/分析|研究|科研|数据|论文|文献|实验|模型|回归|统计|显著|验证|检验|计算|公式|推导|代码|程序|文件|目录|路径|项目|搜索|查询|检查|查看|读|写|运行|执行|操作|调用|修改|删除|生成|保存|画|图|测试|评估|风险|安全|思考|仔细|详细|帮|请|能否|需要你/.test(line)) return false
  if (/^(?:你怎么看|你觉得呢|(?:这样|这么做|这个方案)(?:可以|合适|合理|可行)吗)[？?。!！]*$/.test(line)) return true
  return /^(?:是的[，, ]*)?(?:所以)?(?:我(?:想|打算|准备)?[\u4e00-\u9fff]{1,24}[，, ]+)?(?:你觉得|你认为)(?:这样|这么做|这个(?:方案|想法|做法|建议|设置|限制)?)?(?:(?:可以|合适|合理|可行|好|妥当|有道理)吗|怎么样|如何)[？?。!！]*$/.test(line)
}

// Project one request before provider encoding. The SDK owns each protocol's
// thinking flags, tool history, cache controls and message representation.
export function quickRequest(model: Model<Api>, context: TranscriptContext, options: SimpleStreamOptions = {}, source?: AgentSession['messages']) {
  const last = context.messages.at(-1)
  if (last?.role !== 'user') return
  // Pi encodes hidden model changes as user messages. Match their original
  // metadata, never a prefix in untrusted text. Keep the notices on the wire.
  // The terminal folds system updates into the initial prompt, so their
  // positions in the native transcript and the outgoing request may differ.
  let offset = 2
  for (let i = 2; ; i++) {
    const prior = context.messages.at(-i)
    if (prior?.role !== 'user') break
    while (source?.at(-offset)?.role === 'system') offset++
    const original = source?.at(-offset++)
    if (original?.role !== 'custom' || original.customType !== 'dawn-model-change' ||
        original.display !== false || original.timestamp !== prior.timestamp ||
        typeof prior.content === 'string' || prior.content.length !== 1 ||
        prior.content[0]?.type !== 'text' || prior.content[0].text !== original.content) return
  }
  const content = last.content
  const text = typeof content === 'string' ? content :
    content.length === 1 && content[0]?.type === 'text' ? content[0].text : undefined
  if (!text || !isQuickChat(text)) return

  const lowest = getSupportedThinkingLevels(model)[0]
  if (!lowest) return
  const next = {...options}
  if (lowest === 'off') delete next.reasoning
  else next.reasoning = lowest
  return {context:withTools(context,[]), options:next}
}

interface Timing {
  tools: number
  quick: boolean
  prepareMs: number
  headersMs?: number
  firstThinkingMs?: number
  firstTextMs?: number
}

// All milestones are offsets from prompt submission (subsequent tool steps
// start at turn_start). HTTP response headers are not a generated token.
export class RequestTimer {
  private start: number | undefined
  private active: Timing | undefined
  constructor(private readonly now = () => performance.now()) {}
  begin() { this.start = this.now() }
  turn() { this.start ??= this.now() }
  private elapsed() { return Math.round(this.now() - this.start!) }
  send(tools: number, quick: boolean) {
    this.turn()
    this.active = {tools, quick, prepareMs:this.elapsed()}
  }
  headers() {
    if (this.active) this.active.headersMs ??= this.elapsed()
  }
  delta(type: string, delta: string) {
    if (!this.active || !delta) return
    if (type === 'thinking_delta') this.active.firstThinkingMs ??= this.elapsed()
    if (type === 'text_delta') this.active.firstTextMs ??= this.elapsed()
  }
  end(stop: string) {
    const row = this.active && {...this.active, totalMs:this.elapsed(), stop}
    this.active = undefined
    this.start = undefined
    return row
  }
}

const labels: Record<AgentSession["thinkingLevel"], string> = {
  off:'关闭', minimal:'最少', low:'低', medium:'中', high:'高', xhigh:'更高', max:'最高',
}

export function responsePolicy(session: AgentSession, dir: string, localChat: boolean, planning: () => boolean, readOnlyMcp: ReadonlySet<string>, goalTool: () => GoalTool | undefined = () => undefined) {
  const timer = new RequestTimer()
  const {agent, settingsManager} = session
  const stream = agent.streamFunction
  const defaultLevel = (model: Model<Api>) =>
    clampThinkingLevel(model, settingsManager.getDefaultThinkingLevel() ?? 'medium')
  const automatic = () => {
    const model = session.model
    if (!localChat || !model) return false
    if (!model.reasoning) return true
    return !settingsManager.getModelThinkingLevel(model.provider, model.id) &&
      session.thinkingLevel === defaultLevel(model)
  }
  let eligible = false

  agent.streamFunction = (model, context, options) => {
    if (session.isCompacting && options?.maxTokens && options.maxTokens > SUMMARY_OUTPUT_LIMIT) {
      options = { ...options, maxTokens: SUMMARY_OUTPUT_LIMIT }
    }
    const candidate = eligible ? quickRequest(model, context, options, session.messages) : undefined
    const goal = goalTool()
    const quick = candidate && goal !== 'report_goal' && !planning() ? candidate : undefined
    eligible = false
    const request = quick?.context ?? projectTools(context,readOnlyMcp,goal)
    const autoQuick = quick && automatic()
    const params = autoQuick ? quick.options : options
    return stream(model, request, {
      ...params,
      async onPayload(payload, target) {
        const transformed = await params?.onPayload?.(payload, target)
        timer.send(getCurrentTools(request.messages).length, !!autoQuick)
        return transformed
      },
      onResponse(response, target) {
        timer.headers()
        return params?.onResponse?.(response, target)
      },
    })
  }
  return {
    modelChanged() {
      // Pi falls back to the PREVIOUS model's level when there is no preference.
      // A manual "off" must not silently disable analysis on a different model.
      const model = session.model
      if (localChat && model?.reasoning && !settingsManager.getModelThinkingLevel(model.provider, model.id)) {
        session.setThinkingLevel(defaultLevel(model))
      }
    },
    begin(plain: boolean) {
      eligible = plain && localChat
      timer.begin()
    },
    observe(event: AgentSessionEvent) {
      if (event.type === 'turn_start') timer.turn()
      if (event.type === 'message_update') {
        const e = event.assistantMessageEvent
        if (e.type === 'text_delta' || e.type === 'thinking_delta') timer.delta(e.type, e.delta)
      }
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        const row = timer.end(event.message.stopReason)
        // Best-effort per-session diagnostics. No prompt, answer, headers or credentials.
        if (row) appendFile(join(dir,'response-timings.jsonl'), JSON.stringify({at:Date.now(),...row})+'\n', {mode:0o600}, () => {})
      }
    },
    options() {
      const items = session.getAvailableThinkingLevels().map(value => ({value:String(value),name:labels[value]}))
      if (localChat) items.unshift({value:'auto',name:'自动'})
      return {current:automatic() ? 'auto' : session.thinkingLevel, options:items,
        description:localChat ? '自动模式下，简短闲聊优先快速回答，分析和工具任务保留正常推理。' : '推理强度越高，通常耗时越长。'}
    },
    async select(value: string) {
      const model = session.model
      const level = session.getAvailableThinkingLevels().find(level => level === value)
      if (!session.supportsThinking() || !model || (!level && !(localChat && value === 'auto'))) throw new Error('当前模型不支持该推理强度')
      // The SDK keeps per-model preferences in this session's isolated pi directory.
      if (localChat) {
        if (level) settingsManager.setModelThinkingLevel(model.provider, model.id, level)
        else settingsManager.removeModelThinkingLevel(model.provider, model.id)
      }
      session.setThinkingLevel(level ?? defaultLevel(model))
      await settingsManager.flush()
    },
  }
}
