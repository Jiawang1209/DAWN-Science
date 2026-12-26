import {taskTrace} from '../orchestration/task-trace.js'
import {advanceApprovedReview,verifyRevisionTarget} from './approved-revisions.js'
import {branchForTask} from '../protocol/review-cycle.js'
import {approvedTaskSettings,assertBranchFiles} from './approved-plan.js'
import {prepareApprovedReviewReservations,approvedReviewAdmission,resumeApprovedReviewReservations,releaseApprovedReviewReservations} from './approved-plan-budget.js'
import {childDiagnostics} from '../subagent/diagnostics.js'
import {assertFileVersions,versionInputReceipt,finalizeTaskVersions,validateVersionReceipt} from '../artifacts/task-versions.js'
/**
 * 团队调度器（team-board，2026-08-22，学自 dsh-agent-teams `scheduler.ts`）。
 *
 * **事件驱动，不轮询。** 每次状态变了（建任务、转派、一轮结束、来了消息）都 `踢一下()`：
 * 对每个空闲成员——先送未送达的邮件，再挑一项就绪任务领了起一轮；同时跑着的成员轮次不超过 `maxConcurrent`。
 * 一轮结束：结果出示领取时的令牌去结算；令牌对不上（中途被转派 / 接管）就**丢掉并出声**。
 *
 * 真相在磁盘：每次变更「读 → 变 → 写」，内存里不留一份会过期的副本。
 * 一个会话一个调度器。旧子 agent 使用独立子进程；托管 Bot 使用注入的 Native 执行器与各自持久会话。
 */
import {acceptTaskResult,taskInputReceipt,taskPrompt,TaskSettingsSchema,type TaskSettings} from "../orchestration/task-contract.js"
import {prepareWorkerWorkspace, workerExecutionBrief} from './worker-workspace.js'
import {isolatedWorkerReservation,taskOutputReservation} from "../bot/output-locks.js"
import {reportExecutionStage} from '../orchestration/execution-context.js'
import {advanceScienceBatch,recoverScienceBatch} from './science-batch.js'
import {runScienceSummary} from './science-summary.js'
import {advancePipeline,recoverPipeline,pipelineBudgetId,pipelineRemainingRuns,scienceBudgetPipelines,blockPipelineBudget} from './science-pipeline.js'
import {reviewReservationKey,type ReviewRunAdmission} from '../orchestration/budget.js'
import {recoverTeamExecution} from './recovery.js'
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { SubagentDefinition } from "../subagent/definitions.js"
import { 跑一轮, type 跑一轮选项 } from "./runner.js"
import {
  memberGeneration, 读团队, 写团队, 团队目录, 团队错误, 挑就绪任务, 领取, 开始做, 结算, 未送达的消息, 标记送达, 找成员, 发消息, 成员手上的任务, 统计, 未满足的依赖, 代入上游, 死掉的依赖, 取消任务,
} from "./state.js"
import { 团队上限, type 团队, type 成员, type BotExchange, type BotTeamMessage, type 成员轮结果 } from "./types.js"
import { enqueueBotExchange, reconcileBotExchanges, sourceIsCurrent, botRequestPrompt, botReplyPrompt, type BotRequestInput, type BotMessageInput, appendBotMessage, appendBotEvent, validateBotMessage, botRoomPrompt } from "../bot/collaboration.js"

export interface BotMemberRun {
  settings?: TaskSettings
  team: 团队
  member: 成员
  taskId?: string | undefined
  collaboration?: { exchangeId: string; phase: "request" | "reply" } | undefined
  conversation?: { messageId: string } | undefined
  prompt: string
  signal: AbortSignal
  onSession: (sessionId: string) => void
}

export interface 调度器选项 {
  /** Resolve the frozen role's current endpoint and only its own credential. */
  roleConnection?: (provider: string, model: string) => Promise<Pick<跑一轮选项['context'], 'credentials' | 'modelsPath'>>
  recordReceipt?:(receipt:import('../protocol/task-contract.js').TaskReceipt)=>import('../protocol/task-contract.js').TaskReceipt
  prepareTask?: (member:成员,task:import("./types.js").任务|undefined)=>TaskSettings|undefined
  orchestration?: import("../orchestration/service.js").OrchestrationService | undefined
  memberRunner?: (request: BotMemberRun) => Promise<成员轮结果>
  onResult?: (event: { team: 团队; member: 成员; taskId: string; attemptId: string; result: 成员轮结果 }) => void | Promise<void>
  sessionDir: string
  /** 名册：按名字找定义（每轮重读，改了定义不用重启） */
  定义: () => readonly SubagentDefinition[]
  跑: Pick<跑一轮选项, "childOf" | "context">
  /** 状态变了（给界面与账本） */
  onChange: (team: 团队) => void
  /** 一轮开始 / 结束（账本记 Run 用） */
  onTurn?: (e: { runId: string; team: 团队; member: string; taskId?: string | undefined; phase: "start" | "end"; ok?: boolean; error?: string }) => void
  /** 一轮最多跑多久 */
  turnTimeoutMs?: number
  now?: () => number
}

export class 团队调度器 {
  private readonly 跑着 = new Map<string, AbortController>()
  private readonly stoppedTeams = new Set<string>()
  private readonly stoppedAttempts = new Set<string>()
  private readonly botTurns = new Map<string, { task?: { taskId: string; attemptId: string } | undefined; collaboration?: BotMemberRun["collaboration"]; handlingExchangeId?: string | undefined; conversation?: BotMemberRun["conversation"]; requested: Set<string>; botId: string; scope?: string | undefined; sessionId?: string | undefined }>()
  private 踢中 = false
  private 再踢 = false
  private readonly 等着的 = new Set<() => void>()

  constructor(private readonly opts: 调度器选项) {}

  get workspace(): string {return this.opts.跑.context.cwd}

  dir(teamId: string) {
    return 团队目录(this.opts.sessionDir, teamId)
  }

  读(teamId: string): 团队 {
    const t = 读团队(this.dir(teamId))
    if (!t) throw new 团队错误(`没有 id 为「${teamId}」的团队。`)
    return t
  }

  assertExternalMutation(teamId: string): void {
    const team=this.读(teamId)
    if(team.approvedPlan)throw new 团队错误('批准方案的分工与权限已冻结；请使用方案的停止、继续或结束入口')
    if(team.pipeline)throw new 团队错误('科研流程使用固定阶段；请使用专用状态/取消/恢复入口，后续任务请结束旧团队后另建团队')
  }

  /** 读 → 改 → 写 → 通知。所有变更都走这里 */
  改(teamId: string, f: (team: 团队) => void): 团队 {
    const team = this.读(teamId)
    f(team)
    if(!team.scienceBatch||team.scienceBatch.concurrency!==2)advancePipeline(team,this.now())
    advanceScienceBatch(team,this.now())
    advanceApprovedReview(team,this.now())
    reconcileBotExchanges(team, this.now())
    写团队(this.dir(teamId), team)
    // Persist the batch stop before aborting any backend, including hidden parallel items.
    if(team.scienceBatch&&!['running','aggregating'].includes(team.scienceBatch.status)) {
      for(const [key,ctrl] of this.跑着)if(key.startsWith(`${teamId}/`))ctrl.abort()
    }
    // Persist invalidation before aborting delegated tools; their late completion cannot publish a reply.
    for (const [key, turn] of this.botTurns) {
      if (!key.startsWith(`${teamId}/`)) continue
      if (turn.conversation) {
        const member = key.slice(teamId.length + 1)
        const delivery = team.conversationTurns?.find(d => d.messageId === turn.conversation!.messageId && d.member === member && d.botId === turn.botId)
        if (delivery?.status !== "working") this.跑着.get(key)?.abort()
      }
      if (!turn.collaboration) continue
      const exchange = team.collaboration?.find(x => x.id === (turn.handlingExchangeId ?? turn.collaboration!.exchangeId))
      if (!exchange || exchange.status === "cancelled" || exchange.status === "interrupted" || !sourceIsCurrent(team, exchange)) this.跑着.get(key)?.abort()
    }
    this.releasePipelineReviewReservations(team)
    this.opts.onChange(team)
    for (const w of this.等着的) w()
    this.等着的.clear()
    return team
  }

  /** Called only from the managed Bot tool context while its original task turn is active. */
  requestBot(teamId: string, from: string, input: BotRequestInput): BotExchange {
    const team=this.读(teamId)
    if(team.approvedPlan)throw new 团队错误('批准方案的分工与权限已冻结；请使用方案的停止、继续或结束入口')
    if(team.pipeline)throw new 团队错误('科研流程使用固定阶段，不能递归委派；需要帮助时提交 blockers')
    const key = `${teamId}/${from}`
    const turn = this.botTurns.get(key)
    if (!turn || !this.跑着.has(key) || this.跑着.get(key)!.signal.aborted) throw new 团队错误("Bot 协作请求必须来自正在执行的活动 Bot 轮次。")
    if (!turn.task && !turn.handlingExchangeId && !turn.conversation) throw new 团队错误("Bot 协作请求必须来自原任务、公共消息或回复续接轮次。")
    let exchange!: BotExchange
    this.改(teamId, team => {
      const sender = 找成员(team, from)
      if (sender?.botId !== turn.botId || sender.botScopeKey !== turn.scope) throw new 团队错误("活动 Bot 的身份或项目范围已改变。")
      const parent = turn.handlingExchangeId ? team.collaboration?.find(x => x.id === turn.handlingExchangeId) : undefined
      if (turn.handlingExchangeId && parent?.status !== "working") throw new 团队错误("父协作已失效。")
      exchange = enqueueBotExchange(team, from, parent?.taskId ?? turn.task?.taskId, parent?.attemptId ?? turn.task?.attemptId, input, this.now(), {
        parentExchangeId: parent?.id, rootOwner: parent?.rootOwner ?? parent?.from ?? from,
        rootOwnerBotId: parent?.rootOwnerBotId ?? parent?.fromBotId ?? turn.botId,
        rootMessageId: parent?.rootMessageId ?? turn.conversation?.messageId,
      })
    })
    if (exchange.resumedAt === undefined) turn.requested.add(exchange.id)
    return exchange
  }

  /** Authenticated public statement. Publishing alone never wakes other Bots. */
  sayBot(teamId: string, from: string, input: BotMessageInput): BotTeamMessage {
    const key = `${teamId}/${from}`; const turn = this.botTurns.get(key)
    if (!turn || !this.跑着.has(key) || this.跑着.get(key)!.signal.aborted) throw new 团队错误("公开消息必须来自正在执行的活动 Bot 轮次。")
    validateBotMessage(input)
    let message!: BotTeamMessage
    this.改(teamId, team => {
      const member = 找成员(team, from)
      if (team.finishedAt || member?.status === "removed" || member?.botId !== turn.botId || member.botScopeKey !== turn.scope) throw new 团队错误("活动 Bot 的身份或项目范围已改变。")
      message = appendBotMessage(team, {id: input.id, role: "bot", from, botId: turn.botId, content: input.message, createdAt: this.now(), kind: "message"})
    })
    return message
  }

  /** User identity is assigned here, never accepted from model/tool content. */
  messageTeam(teamId: string, input: BotMessageInput & {toBotId?: string | undefined}): BotTeamMessage {
    this.assertExternalMutation(teamId)
    validateBotMessage(input)
    let message!: BotTeamMessage
    this.改(teamId, team => {
      if (team.finishedAt || this.stoppedTeams.has(teamId)) throw new 团队错误("团队已停止，不能发送新消息。")
      const prior = team.conversation?.find(m => m.id === input.id)
      const candidate: BotTeamMessage = {id: input.id, role: "user", from: "user", content: input.message, createdAt: this.now(), kind: "message", ...(input.toBotId ? {toBotId: input.toBotId} : {})}
      if (prior) { message = appendBotMessage(team, candidate); return }
      const members = team.members.filter(m => m.botId && m.status !== "removed" && (!input.toBotId || m.botId === input.toBotId))
      if (!members.length || (input.toBotId && members.length !== 1)) throw new 团队错误("接收 Bot 必须是同团队的唯一活动成员。")
      if (new Set(members.map(m => m.botScopeKey)).size !== 1) throw new 团队错误("Bot 项目范围不一致，不能广播消息。")
      message = appendBotMessage(team, candidate)
      for (const member of members) (team.conversationTurns ??= []).push({messageId: message.id, member: member.name, botId: member.botId!, scopeKey: member.botScopeKey, status: "queued", updatedAt: this.now()})
    })
    void this.踢一下(teamId).catch(error => console.error("[Bot] 公共消息调度失败", error))
    return message
  }

  /**
   * 等到状态变一次（某个成员一轮结束、来了消息），或超时。给队长的 `team_wait` 用——
   * 队长的那一轮不用一遍遍 `team_status` 空转。返回 true = 变了，false = 超时。
   */
  等变化(timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.等着的.delete(w)
        resolve(false)
      }, timeoutMs)
      const w = () => {
        clearTimeout(timer)
        resolve(true)
      }
      this.等着的.add(w)
    })
  }

  几个在跑(): number {
    return this.跑着.size
  }

  hasActiveTeam(teamId: string): boolean {
    return [...this.跑着.keys()].some(key => key.startsWith(`${teamId}/`))
  }

  正在跑的成员(): string[] {
    return [...this.跑着.keys()].map((k) => k.split("/")[1]!)
  }

  /** Cancel only this assignment root; member-wide stop is a separate operation. */
  stopTask(teamId: string, taskId: string): void {
    const original = this.读(teamId).tasks.find(task => task.id === taskId)
    if (original?.attemptId) this.stoppedAttempts.add(`${teamId}/${taskId}/${original.attemptId}`)
    this.改(teamId, team => { 取消任务(team, taskId, this.now()) })
    // 改 reconciles and aborts only descendants of the invalidated root.
    for (const [key, turn] of this.botTurns) {
      if (key.startsWith(`${teamId}/`) && turn.task?.taskId === taskId) this.跑着.get(key)?.abort()
    }
  }

  /** 中止某个成员正在跑的那一轮（转派 / 移除 / 结束团队时） */
  中止(teamId: string, member: string): void {
    this.跑着.get(`${teamId}/${member}`)?.abort()
    for (const task of this.读(teamId).tasks) if (task.assignee === member && task.attemptId) this.stoppedAttempts.add(`${teamId}/${task.id}/${task.attemptId}`)
    this.改(teamId, team => {
      if(team.scienceBatch&&(team.tasks.some(t=>t.assignee===member&&[team.pipeline?.currentTaskId,...team.scienceBatch!.items.map(i=>i.checkpoint?.currentTaskId)].includes(t.id))||member==='aggregate'))recoverScienceBatch(team,this.now())
      if(team.pipeline&&team.tasks.find(t=>t.id===team.pipeline!.currentTaskId)?.assignee===member)recoverPipeline(team,this.now(),'执行已停止，流程已暂停；核对产物后显式恢复，未自动重放')
      for (const turn of team.conversationTurns ?? []) if (turn.member === member && ["queued", "working"].includes(turn.status)) { turn.status = "cancelled"; turn.updatedAt = this.now() }
      for (const exchange of team.collaboration ?? []) if (exchange.resumedAt === undefined && exchange.status !== "interrupted" && (exchange.from === member || exchange.to === member || exchange.rootOwner === member)) {
        exchange.status = "cancelled"; exchange.reply = "协作取消：成员执行已停止。"; exchange.updatedAt = this.now()
      }
    })
  }

  /** Only a new, explicitly requested dispatch may reopen scheduling after a team-wide stop. */
  resumeApprovedPlan(teamId:string):void {
    if(this.hasActiveTeam(teamId))throw new 团队错误('旧执行尚未排空')
    if(this.opts.orchestration)resumeApprovedReviewReservations(this.读(teamId),this.opts.orchestration)
  }
  resumeTeam(teamId: string): void {
    if (this.读(teamId).finishedAt) throw new 团队错误("团队已经结束，不能恢复执行。")
    this.stoppedTeams.delete(teamId)
  }

  中止全部(teamId: string): void {
    this.stoppedTeams.add(teamId)
    // A corrupt/unwritable snapshot must not prevent live backend cancellation.
    for (const [k, c] of this.跑着) if (k.startsWith(`${teamId}/`)) c.abort()
    const team = this.读(teamId)
    const bots = new Set(team.members.filter(member => member.botId).map(member => member.name))
    // A later intentional dispatch reopens the team, never these previously stopped attempts.
    for (const task of team.tasks) if (task.assignee && bots.has(task.assignee) && task.attemptId && ["claimed", "in_progress"].includes(task.status)) {
      this.stoppedAttempts.add(`${teamId}/${task.id}/${task.attemptId}`)
    }
    this.改(teamId, team => {
      if(team.approvedPlan&&(!team.approvedPlan.reviewCycle||team.tasks.some(t=>['pending','claimed','in_progress'].includes(t.status)))){team.approvedPlanPaused=true;team.approvedPlanPauseReason='用户已停止执行；等待旧任务排空后，核对产物再继续。'}
      recoverScienceBatch(team,this.now())
      recoverPipeline(team,this.now(),'执行已停止，流程已暂停；核对产物后显式恢复，未自动重放')
      for (const turn of team.conversationTurns ?? []) if (["queued", "working"].includes(turn.status)) { turn.status = "cancelled"; turn.updatedAt = this.now() }
      for (const exchange of team.collaboration ?? []) if (exchange.resumedAt === undefined && exchange.status !== "interrupted") {
        exchange.status = "cancelled"; exchange.reply = "协作取消：团队执行已停止。"; exchange.updatedAt = this.now()
      }
    })
  }

  /**
   * 踢一下：给每个空闲成员找活。**可重入**——跑着的时候又被踢，记一笔，跑完再来一遍。
   */
  async 踢一下(teamId: string): Promise<void> {
    if (this.踢中) {
      this.再踢 = true
      return
    }
    this.踢中 = true
    try {
      do {
        this.再踢 = false
        this.派一轮(teamId)
      } while (this.再踢)
    } finally {
      this.踢中 = false
    }
  }

  private 派一轮(teamId: string): void {
    const team = this.读(teamId)
    if(team.approvedPlanPaused)return
    if (team.finishedAt || this.stoppedTeams.has(teamId) || (team.scienceBatch?!['running','aggregating'].includes(team.scienceBatch.status):team.pipeline&&team.pipeline.status!=='running')) return
    if(team.approvedPlan&&this.opts.orchestration){try{prepareApprovedReviewReservations(team,this.opts.orchestration)}catch(error){this.改(teamId,t=>{t.approvedPlanPaused=true;t.approvedPlanPauseReason=String(error).slice(0,8000);发消息(t,{from:'captain',to:'captain',content:t.approvedPlanPauseReason},this.now())});return}}
    if(!this.preparePipelineReviewReservations(teamId))return
    for (const m of team.members) {
      // A four-role turn can fail synchronously before reaching its first await.
      if(team.approvedPlan?.reviewCycle&&this.stoppedTeams.has(teamId))return
      if (m.status === "removed") continue
      if (this.跑着.has(`${teamId}/${m.name}`)) continue
      if (this.跑着.size >= 团队上限.maxConcurrent) return
      const current = this.读(teamId)
      if (m.botId) {
        // One persistent Bot session must never receive concurrent turns, including across teams.
        if ([...this.botTurns.values()].some(turn => (turn.botId === m.botId && turn.scope === m.botScopeKey) || (!!m.sessionId && turn.sessionId === m.sessionId))) continue
        const incoming = current.collaboration?.find(x => x.to === m.name && x.status === "queued" && sourceIsCurrent(current, x) && !this.botTurns.get(`${teamId}/${x.from}`)?.requested.has(x.id))
        if (incoming) {
          this.改(teamId, t => { const x = t.collaboration!.find(x => x.id === incoming.id)!; x.status = "working"; x.updatedAt = this.now() })
          void this.起一轮(teamId, m.name, undefined, botRequestPrompt(incoming), { exchangeId: incoming.id, phase: "request" })
          continue
        }
        const intervention = current.conversationTurns?.find(t => t.member === m.name && t.botId === m.botId && t.status === "queued" && t.scopeKey === m.botScopeKey)
        if (intervention) {
          const message = current.conversation!.find(msg => msg.id === intervention.messageId)!
          this.改(teamId, t => { const delivery = t.conversationTurns!.find(d => d.messageId === message.id && d.member === m.name)!; delivery.status = "working"; delivery.updatedAt = this.now() })
          void this.起一轮(teamId, m.name, undefined, `[team-user:${message.id}]\n用户在团队公共对话中说：\n${message.content}\n\n请回应这条消息；这是独立轮次，不结算你暂停的原任务。可按需要请求同团队 Bot。`, undefined, {messageId: message.id})
          continue
        }
        const reply = current.collaboration?.find(x => x.from === m.name && ["replied", "failed", "cancelled"].includes(x.status) && x.resumedAt === undefined && sourceIsCurrent(current, x) && !this.stoppedAttempts.has(`${teamId}/${x.taskId}/${x.attemptId}`))
        if (reply) {
          this.改(teamId, t => { const x = t.collaboration!.find(x => x.id === reply.id)!; x.resumedAt = this.now(); x.updatedAt = this.now() })
          const parent = reply.parentExchangeId ? current.collaboration?.find(x => x.id === reply.parentExchangeId) : undefined
          void this.起一轮(teamId, m.name, parent || reply.rootMessageId ? undefined : { taskId: reply.taskId!, attemptId: reply.attemptId! }, botReplyPrompt(reply, parent), { exchangeId: reply.id, phase: "reply" }, reply.rootMessageId && !parent ? {messageId: reply.rootMessageId} : undefined)
          continue
        }
        // The original task stays in_progress while awaiting its peer; do not dispatch mailbox turns into it.
        if (current.collaboration?.some(x => x.from === m.name && x.resumedAt === undefined && sourceIsCurrent(current, x))) continue
      }
      const 信 = 未送达的消息(current, m.name)
      if (信.length > 0&&!current.approvedPlan) {
        // 先送信：消息本身就是一轮的输入
        this.改(teamId, (t) => 标记送达(t, 信.map((x) => x.id), this.now()))
        void this.起一轮(teamId, m.name, undefined, 信件文本(信))
        continue
      }
      // 每个成员前重读一遍（2026-08-23 审查抓的）：上一个成员刚领走的任务，按循环开头那份快照还是「待领」，第二个人会去领同一项
      const 任务 = 挑就绪任务(this.读(teamId), m.name)
      if (任务) {
        let attemptId = ""
        try {
          this.改(teamId, (t) => {
            attemptId = 领取(t, 任务.id, m.name, this.now()).attemptId
          })
          const 最新 = this.读(teamId)
          const 派单 = 派单文本(最新, 任务.id)
          void this.起一轮(teamId, m.name, { taskId: 任务.id, attemptId }, 派单)
        } catch (e) {
          if((team.pipeline||team.approvedPlan?.reviewCycle)&&attemptId){
            // A claim can be durable even though its observer/read failed before admission.
            // No backend owns this token yet; keep all real siblings fenced until they drain.
            this.stoppedTeams.add(teamId)
            for(const [key,controller] of this.跑着)if(key.startsWith(`${teamId}/`))controller.abort()
            const reason=`阶段领取未能完整发布，流程已暂停；核对后恢复：${e instanceof Error?e.message:String(e)}`
            try{
              const paused=this.读(teamId),claim=paused.tasks.find(task=>task.id===任务.id)
              if(claim?.status==='claimed'&&claim.attemptId===attemptId){
                结算(paused,任务.id,attemptId,{ok:false,output:reason},this.now());delete claim.attemptId
              }
              if(paused.approvedPlan?.reviewCycle){paused.approvedPlanPaused=true;paused.approvedPlanPauseReason=reason.slice(0,8000)}
              else {recoverScienceBatch(paused,this.now());recoverPipeline(paused,this.now(),reason)}
              if(!this.hasActiveTeam(teamId))recoverTeamExecution(paused)
              写团队(this.dir(teamId),paused)
              try{this.opts.onChange(paused)}catch(notification){console.error('[团队] 暂停通知失败',notification)}
            }catch(pauseError){console.error('[团队] 领取失败检查点无法保存，核对记录后需重开恢复',pauseError)}
            throw e // Preserve the caller's failed-admission signal after safe cleanup.
          }
          // 领不了（磁盘上刚被别人改过）：**跳过这一项，别让整轮派活中断**——2026-08-22 一个重名 id 曾把调度器绊倒，
          // 队长收一条系统消息，人在坞里看得到
          this.改(teamId, (t) => 发消息(t, { from: m.name, to: "captain", content: `（系统）没能领下 ${任务.id}：${e instanceof Error ? e.message : String(e)}` }, this.now()))
          continue
        }
      }
    }
  }

  private async 起一轮(teamId: string, member: string, 任务: { taskId: string; attemptId: string } | undefined, prompt: string, collaboration?: BotMemberRun["collaboration"], conversation?: BotMemberRun["conversation"]): Promise<void> {
    const routeContext = { ...this.opts.跑.context }
    const key = `${teamId}/${member}`
    const ctrl = new AbortController()
    const runId = randomUUID()
    this.跑着.set(key, ctrl)
    let snapshot: 团队 | undefined
    let ended = false
    try {
      let team = this.改(teamId, (t) => {
        const m = 找成员(t, member)
        if (m) m.status = "working"
        if (任务) {
          开始做(t, 任务.taskId, 任务.attemptId, this.now())
          const assigned = t.tasks.find(task => task.id === 任务.taskId)!
          if (m?.botId && !collaboration) appendBotEvent(t, {id: `assignment:${任务.taskId}:${任务.attemptId}`, role: "captain", from: "captain", toBotId: m.botId, content: `请负责：${assigned.subject}${assigned.description ? `\n${assigned.description}` : ""}`, createdAt: this.now(), kind: "request"})
        }
      })
      snapshot = team
      const m = 找成员(team, member)!
      const assignment=任务?team.tasks.find(t=>t.id===任务.taskId):undefined
      const candidate=team.approvedPlan&&assignment?approvedTaskSettings(team,assignment):assignment?.settings??(!任务?m.taskSettings:undefined)??this.opts.prepareTask?.(m,assignment)
      const settings=candidate?TaskSettingsSchema.parse(candidate):undefined
      if(settings)team=this.改(teamId,t=>{const active=找成员(t,member)!;active.taskSettings=settings;if(任务){const task=t.tasks.find(x=>x.id===任务.taskId)!;if(t.approvedPlan)task.settings=settings;else task.settings??=settings}})
      const child = collaboration?.phase === "reply" ? team.collaboration?.find(x => x.id === collaboration.exchangeId) : undefined
      const handlingExchangeId = collaboration?.phase === "request" ? collaboration.exchangeId : child?.parentExchangeId
      const botTurn = m.botId ? { task: 任务, collaboration, conversation, handlingExchangeId, requested: new Set<string>(), botId: m.botId, scope: m.botScopeKey, sessionId: m.sessionId } : undefined
      if (botTurn) this.botTurns.set(key, botTurn)
      const def = m.frozenAgentDefinition??this.opts.定义().find((d) => d.name === m.agent)
      this.opts.onTurn?.({ runId, team, member, taskId: 任务?.taskId, phase: "start" })
      let 结果: 成员轮结果
      const isolated = !!(team.approvedPlan && assignment && !m.botId && settings?.scope.access === 'workspace-exec')
      type WorkerCopy = Awaited<ReturnType<typeof prepareWorkerWorkspace>>
      const backend = async (runSignal: AbortSignal, copy?: WorkerCopy): Promise<成员轮结果> => {
        const privateRoot = copy?.root
        if(team.scienceBatch?.aggregateTaskId===任务?.taskId&&m.name==='aggregate'&&settings)return runScienceSummary(team,settings,this.workspace,runSignal)
        if (m.botId && this.opts.memberRunner) {
          try {
            return await this.opts.memberRunner({ team, member: m, ...(settings?{settings}:{}), taskId: 任务?.taskId, collaboration, conversation, prompt: taskPrompt(prompt,settings?.contract) + botRoomPrompt(team), signal: runSignal, onSession: (sessionId) => {
              if (this.跑着.get(key) !== ctrl || runSignal.aborted) return
              if (botTurn) botTurn.sessionId = sessionId
              this.改(teamId, t => { const member = 找成员(t, m.name); if (member && memberGeneration(member) === memberGeneration(m)) member.sessionId = sessionId })
            } })
          } catch (error) {
            return { ok: false, output: "", error: error instanceof Error ? error.message : String(error) }
          }
        } else if (!def || m.botId) {
          return { ok: false, output: "", error: `名册里没有叫「${m.agent}」的子 agent（成员「${member}」用的人设）。` }
        } else {
          const 成员目录 = join(this.dir(teamId), m.sessionDir)
          if (team.approvedPlan?.reviewCycle && this.opts.roleConnection) {
            if (!m.provider || !m.model) throw new 团队错误("科研成员缺少已批准的模型配置")
            const connection = await this.opts.roleConnection(m.provider, m.model)
            runSignal.throwIfAborted()
            delete routeContext.modelsPath
            delete routeContext.credentials
            Object.assign(routeContext, connection)
          }
          return await 跑一轮(
            {
              ...(settings?{settings:privateRoot ? {...settings, isolatedExecution:true as const} : settings}:{}),
              definition: def,
              memberName: member,
              teamId,
              prompt,
              systemPrompt: [
                成员人设(def.systemPrompt, team, m, settings?.contract?.submission),
                ...(copy ? [workerExecutionBrief(copy.prepared, settings?.contract?.acceptance)] : []),
              ].join('\n'),
              sessionDir: 成员目录,
              // A review reads the current evidence in a fresh context, even during re-review.
              resume: m.turns > 0 && settings?.contract?.resultType !== 'review',
              agentDir: join(成员目录, "agent", String(m.turns)),
              ...(m.provider && m.model ? { provider: m.provider, model: m.model } : {}),
            },
            {
              childOf: this.opts.跑.childOf,
              context: privateRoot ? { ...routeContext, cwd: privateRoot } : routeContext,
              signal: runSignal,
              timeoutMs: this.opts.turnTimeoutMs ?? 30 * 60_000,
              onCall: (name, params) => this.答成员(teamId, member, name, params),
            },
          )
        }
      }
      const execute=async(runSignal:AbortSignal):Promise<成员轮结果>=>{
        const record=(result:成员轮结果):成员轮结果=>({...result,...(result.evidence?{trace:taskTrace(result.evidence)}:{}),...(result.receipt?.versions&&this.opts.recordReceipt?{receipt:this.opts.recordReceipt(result.receipt)}:{})})
        const release = settings && isolated
          ? await isolatedWorkerReservation(this.workspace, settings.scope.inputs, settings.scope.outputs, runSignal)
          : settings && !m.botId ? await taskOutputReservation(this.workspace,settings,runSignal) : ()=>{}
        let copy: WorkerCopy | undefined
        let diagnostics:ReturnType<typeof childDiagnostics>={}
        try {
          reportExecutionStage('preflight')
          if(runSignal.aborted)return{ok:false,output:'',error:'已中止'}
          if(team.approvedPlan?.reviewCycle?.additional)assertBranchFiles(team,this.workspace)
          const revision = assignment && team.approvedPlan?.reviewCycle
            ? await verifyRevisionTarget(team,assignment,this.workspace,runSignal) : undefined
          const inputProblem=settings?.contract?taskInputReceipt(settings.contract,this.opts.跑.context.cwd):undefined
          if(inputProblem)return{ok:false,output:'',error:inputProblem.reason??inputProblem.summary,receipt:inputProblem}
          const versionProblem=!m.botId?await versionInputReceipt(settings,this.opts.跑.context.cwd,runSignal):undefined
          if(versionProblem)return{ok:false,output:'',error:versionProblem.reason??versionProblem.summary,receipt:versionProblem}
          if (isolated) {
            if (!settings?.versions || !settings.contract) throw Error('独立执行需要已冻结的输入版本与契约')
            copy = await prepareWorkerWorkspace(this.workspace,settings.versions.inputs,settings.scope.outputs,revision,runSignal)
          }
          reportExecutionStage('execution')
          const reviewInputs=assignment&&team.approvedPlan?.reviewCycle&&settings?.contract?.resultType==='review'
            ? branchForTask(team,assignment.id)!.approvedPlan!.externalInputs : undefined
          if(reviewInputs)await assertFileVersions(this.workspace,reviewInputs,runSignal)
          const result=await backend(runSignal,copy)
          diagnostics=childDiagnostics(result)
          if(team.approvedPlan?.reviewCycle?.additional)assertBranchFiles(team,this.workspace)
          if(reviewInputs)await assertFileVersions(this.workspace,reviewInputs,runSignal)
          if(result.ok&&settings?.contract&&!result.receipt){
            reportExecutionStage('acceptance')
            const cwd = copy?.root ?? this.workspace
            const receipt = await finalizeTaskVersions(settings,
              acceptTaskResult(settings.contract,result.output,result.evidence??[],cwd),cwd,runSignal,
              {required:settings.contract.submission==='tool',submitted:result.versions,evidence:result.evidence??[]})
            if (copy && receipt.state === 'accepted') {
              if (!receipt.versions || !任务) throw Error('缺少 Worker 交付版本，未发布')
              await copy.publish(receipt.versions.outputs, () => {
                const current = this.读(teamId)
                const task = current.tasks.find(t=>t.id===任务.taskId)
                return !ctrl.signal.aborted && !current.approvedPlanPaused && !current.finishedAt &&
                  task?.status === 'in_progress' && task.attemptId === 任务.attemptId && task.assignee === member
              })
            }
            return record({...result,receipt,ok:receipt.state==='accepted',...(receipt.state!=='accepted'?{error:receipt.reason??receipt.result?.blockers.join('；')??'未通过契约验收'}:{})})
          }
          if(result.receipt&&settings&&(settings.versions||settings.contract?.acceptance)){
            reportExecutionStage('acceptance')
            const receipt=validateVersionReceipt(settings,result.receipt);return record({...result,receipt,ok:result.ok&&receipt.state==='accepted',...(receipt.state!=='accepted'?{error:receipt.reason??receipt.summary}:{})})
          }
          return record(result)
        }catch(error){return{ok:false,output:'',error:error instanceof Error?error.message:String(error),...diagnostics}}finally{try{copy?.dispose()}finally{release()}}
      }
      try {
        const coordinator = this.opts.orchestration
        if (coordinator) {
          const child = coordinator.register(m.botId ? "bot" : "team", [teamId, member, memberGeneration(m)], m.agent)
          const taskAttempt=任务&&assignment?.attemptId===任务.attemptId?{teamId,taskId:任务.taskId,attemptId:任务.attemptId,attempt:assignment.attempt}:undefined
          const admission=taskAttempt?(team.approvedPlan?approvedReviewAdmission(team,taskAttempt.taskId,coordinator):this.pipelineReviewAdmission(team,taskAttempt.taskId)):undefined
          结果 = await coordinator.run(child.id, async signal=>{const {evidence: _evidence,versions:_versions,...outcome}=await execute(signal);return {...outcome,...(_evidence?{trace:taskTrace(_evidence)}:{})}}, ctrl.signal,taskAttempt,admission)
        } else 结果 = await execute(ctrl.signal)
      } catch (error) {
        结果 = {ok: false, output: "", error: error instanceof Error ? error.message : String(error)}
      }
      if (m.botId) {
        const bytes = Buffer.byteLength(结果.output, "utf8")
        const limit = handlingExchangeId || conversation ? 16 * 1024 : 团队上限.maxOutputBytes
        if (bytes > limit) 结果 = {ok: false, output: "", error: `Bot 最终回复 ${bytes} 字节，超过 ${limit === 团队上限.maxOutputBytes ? "64 KiB" : "16 KiB"} 上限；省略全部 ${bytes} 字节，未接收截断的回复或产物列表。请提供更短摘要与完整产物列表。`}
        if (结果.error && Buffer.byteLength(结果.error, "utf8") > 16 * 1024) 结果 = {ok: false, output: "", error: `Bot 错误报告 ${Buffer.byteLength(结果.error, "utf8")} 字节，超过 16 KiB 上限；省略全部错误原文，未接收截断的结果。`}
      }
      if (ctrl.signal.aborted) 结果 = { ...(结果.trace?{trace:结果.trace}:{}),...(结果.observation?{observation:结果.observation}:{}),ok: false, output: "", error: m.botId ? "Bot 执行已停止。" : "已中止，未采用迟到结果。" }
      this.跑着.delete(key)
      this.botTurns.delete(key)
      // 结算：令牌对不上就丢掉并出声（转派 / 接管 / 取消都会让它对不上）
      let 丢了: string | undefined
      let yielded = false
      team = this.改(teamId, (t) => {
        const mm = 找成员(t, member)
        if (!mm || memberGeneration(mm) !== memberGeneration(m)) {
          丢了 = "成员已移除或由新成员替代，旧轮次不能修改新身份"
          return
        }
        if (mm && mm.status !== "removed") {
          mm.status = "idle"
          mm.turns += 1
        }
        const outstanding = t.collaboration?.some(x => x.from === member && x.resumedAt === undefined && x.parentExchangeId === handlingExchangeId && (handlingExchangeId || (conversation ? x.rootMessageId === conversation.messageId : x.taskId === 任务?.taskId && x.attemptId === 任务?.attemptId)) && sourceIsCurrent(t, x))
        if (handlingExchangeId) {
          const exchange = t.collaboration?.find(x => x.id === handlingExchangeId)
          yielded = !ctrl.signal.aborted && !!outstanding
          if (exchange?.status === "working" && sourceIsCurrent(t, exchange) && mm?.status !== "removed" && !ctrl.signal.aborted && !yielded) {
            exchange.status = 结果.ok ? "replied" : "failed"
            exchange.reply = 结果.ok ? 结果.output : `协作失败：${结果.error ?? "没有说原因"}`
            exchange.updatedAt = this.now()
            if (结果.ok) appendBotEvent(t, {id: `reply:${exchange.id}`, role: "bot", from: member, botId: m.botId!, toBotId: exchange.fromBotId, content: exchange.reply, createdAt: this.now(), exchangeId: exchange.id, kind: "reply"})
          }
        } else if (conversation) {
          const delivery = t.conversationTurns?.find(d => d.messageId === conversation.messageId && d.member === member && d.botId === m.botId)
          yielded = !ctrl.signal.aborted && !!outstanding
          if (delivery?.status === "working" && !ctrl.signal.aborted && !yielded && mm?.status !== "removed") {
            delivery.status = 结果.ok ? "replied" : "failed"; delivery.reply = 结果.ok ? 结果.output : `回复失败：${结果.error ?? "没有说原因"}`; delivery.updatedAt = this.now()
            if (结果.ok) appendBotEvent(t, {id: `answer:${conversation.messageId}:${m.botId}`, role: "bot", from: member, botId: m.botId!, content: delivery.reply, createdAt: this.now(), kind: "reply"})
          }
        } else if (任务) {
          yielded = !ctrl.signal.aborted && !!outstanding
          if (yielded) return
          try {
            结算(t, 任务.taskId, 任务.attemptId, { ok: 结果.ok, output: 结果.ok ? 结果.output : 结果.error ?? "失败，没有说原因",...(结果.receipt?{receipt:结果.receipt}:{}),...(结果.observation?{observation:结果.observation}:{}),...(结果.trace?{trace:结果.trace}:{}) }, this.now())
          if (m.botId) appendBotEvent(t, {id: `result:${任务.taskId}:${任务.attemptId}`, role: 结果.ok ? "bot" : "system", from: 结果.ok ? member : "system", botId: m.botId, content: 结果.ok ? 结果.output : 结果.error ?? "失败，没有说原因", createdAt: this.now(), kind: 结果.ok ? "result" : "status"})
          } catch (e) {
            丢了 = e instanceof Error ? e.message : String(e)
          }
        } else if (!结果.ok && mm && mm.status !== "removed") {
          // 送信那一轮挂了：把原因寄给队长，别静默（成员已被移除就不寄——`发消息` 不认已移除的发件人）
          发消息(t, { from: member, to: "captain", content: `（系统）这一轮处理消息时失败：${结果.error}` }, this.now())
        }
      })
      if (丢了) {
        // 系统消息用 `from: "captain"`（2026-08-23 审查抓的）：成员可能已经被移除 / 团队已结束，`发消息` 会因「不是这支团队的人」再抛一次——而这里是 void 调用，抛出去就是 unhandledRejection
        try {
          this.改(teamId, (t) => 发消息(t, { from: "captain", to: "captain", content: `（系统）「${member}」迟到的结果被丢弃：${丢了}` }, this.now()))
        } catch (e) {
          console.error("[团队] 记不下迟到结果的说明：", e instanceof Error ? e.message : String(e))
        }
      }
      if (任务 && !丢了 && !yielded) {
        try { await this.opts.onResult?.({ team, member: 找成员(team, member) ?? m, taskId: 任务.taskId, attemptId: 任务.attemptId, result: 结果 }) }
        catch(error) { console.error("[Bot] 结果持久化失败", error); this.改(teamId, t => 发消息(t, {from: "captain", to: "captain", content: "成员结果已保存在任务中，但自动送达失败；请通过 team_status 读取结果。"})) }
      }
      this.opts.onTurn?.({ runId, team, member, taskId: 任务?.taskId, phase: "end", ok: 结果.ok, ...(结果.error ? { error: 结果.error } : {}) })
      ended = true
      // 它空闲了、任务图变了——再踢
      await this.踢一下(teamId)
    } catch (error) {
      // Background turns are intentionally not awaited by dispatch. Persistence failure must be visible,
      // settle the UI event and stop further admission instead of becoming an unhandled rejection.
      this.stoppedTeams.add(teamId)
      // Cancellation must not depend on the snapshot or observer being writable.
      // A parallel sibling may still own tools and locks after this turn has settled.
      for(const [activeKey,controller] of this.跑着)if(activeKey.startsWith(`${teamId}/`))controller.abort()
      ctrl.abort()
      const reason = `团队状态无法保存或读取，执行已暂停；请核对已有产物与记录后再继续：${error instanceof Error ? error.message : String(error)}`
      console.error("[团队]", reason)
      // This turn has either not entered its backend or has awaited its cleanup already.
      if(this.跑着.get(key)===ctrl){this.跑着.delete(key);this.botTurns.delete(key)}
      try{
        const paused=this.读(teamId)
        if(paused.pipeline||paused.approvedPlan?.reviewCycle){
          // This turn has drained, but its settlement may be the write that failed.
          // Close only its own still-current attempt; siblings stay live until they drain.
          const orphan=任务?paused.tasks.find(task=>task.id===任务.taskId):undefined
          if(orphan&&任务&&orphan.attemptId===任务.attemptId&&['claimed','in_progress'].includes(orphan.status)){
            结算(paused,任务.taskId,任务.attemptId,{ok:false,output:reason},this.now());delete orphan.attemptId
          }
          if(paused.approvedPlan?.reviewCycle){
            paused.approvedPlanPaused=true
            paused.approvedPlanPauseReason=reason.slice(0,8000)
            const drained=找成员(paused,member)
            if(drained?.status==='working'&&!this.跑着.has(key))drained.status='idle'
          }else{
            recoverScienceBatch(paused,this.now())
            recoverPipeline(paused,this.now(),'阶段保存或通知失败，流程已暂停；核对检查点后显式恢复')
          }
          if(!this.hasActiveTeam(teamId))recoverTeamExecution(paused)
          写团队(this.dir(teamId),paused);snapshot=paused
          // Persist the pause independently of the observer which may have caused the failure.
          try{this.opts.onChange(paused)}catch(notification){console.error('[团队] 暂停通知失败',notification)}
        }
      }catch(pauseError){console.error('[团队] 暂停检查点未能保存，核对记录后需重开恢复',pauseError)}
      if (snapshot && !ended) {
        try { this.opts.onTurn?.({runId, team: snapshot, member, taskId: 任务?.taskId, phase: "end", ok: false, error: reason}) }
        catch(notification){if(!snapshot.approvedPlan?.reviewCycle)throw notification;console.error('[团队] 暂停通知失败',notification)}
      }
    } finally {
      if (this.跑着.get(key) === ctrl) {this.跑着.delete(key); this.botTurns.delete(key)}
      try{this.releasePipelineReviewReservations(this.读(teamId))}catch(error){
        if(this.opts.orchestration)this.opts.orchestration.observationIssue='审阅预留收尾未能保存；已用额度保留，核对账本后再继续'
        console.error('[团队] 审阅预留收尾失败',error)
      }
    }
  }

  private preparePipelineReviewReservations(teamId:string):boolean {
    const coordinator=this.opts.orchestration
    if(!coordinator)return true
    const team=this.读(teamId),budget=coordinator.budgetSnapshot()
    const cycles=scienceBudgetPipelines(team).filter(p=>p.status==='running').map(p=>{
      const pipelineId=pipelineBudgetId(team,p),key=reviewReservationKey(coordinator.store.ownerSessionId,pipelineId,p.round)
      return{p,pipelineId,key,task:team.tasks.find(task=>task.id===p.currentTaskId),reservation:budget.reviewReservations?.find(r=>r.key===key)}
    })
    const pending=cycles.filter(cycle=>cycle.task?.status==='pending'&&(budget.limits.reserveReviewRuns||cycle.reservation?.remainingRuns===1))
    if(!pending.length)return true
    // A new cycle must fit beside the remaining work in every live checkpoint.
    // Already admitted stages are charged in consumedRuns, including when diagnostic history was truncated.
    const newCycles=pending.filter(cycle=>!cycle.reservation)
    const assertCapacity=()=>{
      if(!newCycles.length)return
      const current=coordinator.budgetSnapshot()
      let needed=0
      for(const cycle of cycles){
        const own=current.reviewReservations?.find(r=>r.key===cycle.key)
        if(!current.limits.reserveReviewRuns&&own?.remainingRuns!==1)continue
        const task=cycle.task
        const admitted=!!task?.attemptId&&['claimed','in_progress'].includes(task.status)&&coordinator.store.reviewRunAdmitted({key:cycle.key,stage:cycle.p.stage},{teamId:team.id,taskId:task.id,attemptId:task.attemptId,attempt:task.attempt})
        needed+=Math.max(0,pipelineRemainingRuns(cycle.p)-(admitted?1:0)-(own?.remainingRuns??0))
      }
      const available=current.limits.maxRuns===undefined?Infinity:Math.max(0,current.limits.maxRuns-current.consumedRuns-(current.reviewReservedRuns??0))
      if(available<needed)throw new 团队错误(`并行流程剩余阶段至少需要 ${needed} 个未预留执行轮次，当前仅 ${available} 个；新周期未启动`)
    }
    const failedPipelineId=(newCycles[0]??pending[0])!.pipelineId
    try{
      assertCapacity()
      for(const {p,pipelineId} of pending){
        const reservation=coordinator.reserveReviewRuns(pipelineId,p.round,pipelineRemainingRuns(p))
        if(reservation&&reservation.phase!=='held')throw new 团队错误('审阅预留恢复待核对；请通过科研流程专用恢复入口核验后继续')
      }
      assertCapacity()
    }catch(error){
      this.改(teamId,saved=>{const current=scienceBudgetPipelines(saved).find(item=>pipelineBudgetId(saved,item)===failedPipelineId);if(current)blockPipelineBudget(current,error instanceof Error?error.message:String(error),this.now())})
      return false
    }
    return true
  }

  private pipelineReviewAdmission(team:团队,taskId:string):ReviewRunAdmission|undefined {
    const coordinator=this.opts.orchestration,p=scienceBudgetPipelines(team).find(p=>p.taskIds.includes(taskId))
    if(!coordinator||!p)return
    if(p.status!=='running'||p.currentTaskId!==taskId)throw new 团队错误('科研任务不是当前流程阶段，未启动')
    const budget=coordinator.budgetSnapshot(),key=reviewReservationKey(coordinator.store.ownerSessionId,pipelineBudgetId(team,p),p.round)
    if(!budget.limits.reserveReviewRuns&&!budget.reviewReservations?.some(r=>r.key===key&&r.remainingRuns===1))return
    const reservation=coordinator.reserveReviewRuns(pipelineBudgetId(team,p),p.round,pipelineRemainingRuns(p))
    if(!reservation)return
    if(reservation.phase!=='held')throw new 团队错误('本周期审阅预留尚未核验或已结束，未启动')
    return{key:reservation.key,stage:p.stage}
  }

  private releasePipelineReviewReservations(team:团队):void {
    const coordinator=this.opts.orchestration
    if(!coordinator)return
    releaseApprovedReviewReservations(team,coordinator)
    const reservations=coordinator.budgetSnapshot().reviewReservations??[]
    const batchTerminal=!!team.scienceBatch&&['blocked','completed','cancelled'].includes(team.scienceBatch.status)
    for(const p of scienceBudgetPipelines(team)){
      if(!batchTerminal&&!['blocked','completed','cancelled'].includes(p.status))continue
      const key=reviewReservationKey(coordinator.store.ownerSessionId,pipelineBudgetId(team,p),p.round)
      if(!reservations.some(reservation=>reservation.key===key&&reservation.remainingRuns===1))continue
      if(coordinator.hasReviewWork(key)||coordinator.hasTaskWork(team.id,p.taskIds))continue
      if(team.tasks.some(task=>p.taskIds.includes(task.id)&&['claimed','in_progress'].includes(task.status)))continue
      coordinator.releaseReviewReservation(key)
    }
  }

  /** Explicit cancel retry may reconcile a persisted terminal checkpoint after a failed ledger write. */
  reconcileTerminalPipelineReservations(teamId:string):void {
    const team=this.读(teamId),status=team.scienceBatch?.status??team.pipeline?.status
    if(!status||!['blocked','completed','cancelled'].includes(status))throw new 团队错误('流程尚未终结，不能释放审阅预留')
    this.releasePipelineReviewReservations(team)
  }

  /** Called only by explicit recovery after frozen file versions and route/CAS have been verified. */
  resumePipelineReservationsVerified(teamId:string):void {
    const coordinator=this.opts.orchestration
    if(!coordinator)return
    const team=this.读(teamId),budget=coordinator.budgetSnapshot(),reservations=budget.reviewReservations??[]
    const plans=scienceBudgetPipelines(team).filter(p=>p.status==='running').map(p=>{
      const key=reviewReservationKey(coordinator.store.ownerSessionId,pipelineBudgetId(team,p),p.round)
      return{pipelineId:pipelineBudgetId(team,p),p,reservation:reservations.find(r=>r.key===key)}
    }).filter(plan=>budget.limits.reserveReviewRuns||plan.reservation?.remainingRuns===1)
    if(!plans.length)return
    if(budget.blocked&&budget.blocked.code!=='runs')throw new 团队错误(budget.blocked.message)
    const needed=plans.reduce((sum,plan)=>sum+pipelineRemainingRuns(plan.p)-(plan.reservation?.remainingRuns??0),0)
    const available=budget.limits.maxRuns===undefined?0:budget.limits.maxRuns-budget.consumedRuns-(budget.reviewReservedRuns??0)
    if(available<needed)throw new 团队错误(`恢复后剩余阶段至少需要 ${needed} 个未预留执行轮次；当前预算不足，未启动`)
    if(plans.some(plan=>plan.reservation?.phase==='released'))throw new 团队错误('流程预留已释放，不能沿用旧恢复身份')
    const retryIds=new Set(plans.filter(plan=>plan.reservation?.phase==='consumed').map(plan=>plan.pipelineId))
    if(retryIds.size)this.改(teamId,saved=>{for(const p of scienceBudgetPipelines(saved))if(retryIds.has(pipelineBudgetId(saved,p))){p.budgetGeneration=(p.budgetGeneration??0)+1;p.stateRevision++;p.updatedAt=this.now()}})
    const current=this.读(teamId)
    for(const p of scienceBudgetPipelines(current).filter(p=>p.status==='running')){
      const budget=coordinator.budgetSnapshot(),key=reviewReservationKey(coordinator.store.ownerSessionId,pipelineBudgetId(current,p),p.round)
      if(!budget.limits.reserveReviewRuns&&!budget.reviewReservations?.some(r=>r.key===key&&r.remainingRuns===1))continue
      const reservation=coordinator.reserveReviewRuns(pipelineBudgetId(current,p),p.round,pipelineRemainingRuns(p))
      if(reservation?.phase==='recovery-check')coordinator.resumeReviewReservation(reservation.key)
    }
  }

  /** 成员的工具调用：`team_send` / `team_status`。成员不能冒名——`from` 永远是它自己 */
  private async 答成员(teamId: string, member: string, name: string, params: unknown): Promise<string> {
    const p = (params ?? {}) as Record<string, unknown>
    if (name === "team_send") {
      const to = typeof p.to === "string" ? p.to : ""
      if(this.读(teamId).pipeline&&to!=='captain')throw new 团队错误('科研流程成员不能触发阶段外执行；请提交 blockers 或报告队长')
      const content = typeof p.content === "string" ? p.content : ""
      this.改(teamId, (t) => 发消息(t, { from: member, to, content }, this.now()))
      // 后台踢一下:失败(如会话目录被外部删)只记一笔,不冒泡成 unhandledRejection 炸进程(审查 debug H12)
      if (to !== "captain") void this.踢一下(teamId).catch((e) => console.error(`[团队] 踢一下失败 ${teamId}：${e instanceof Error ? e.message : String(e)}`))
      return `已送到「${to}」的邮箱。`
    }
    if (name === "team_status") return 状态文本(this.读(teamId), member)
    throw new 团队错误(`没有叫「${name}」的团队工具。`)
  }

  private now() {
    return (this.opts.now ?? Date.now)()
  }
}

function 信件文本(信: { from: string; content: string }[]): string {
  return `你收到了 ${信.length} 条消息：\n\n${信.map((m) => `【来自 ${m.from}】\n${m.content}`).join("\n\n")}\n\n按消息行事；需要回话就用 team_send。`
}

function 派单文本(team: 团队, taskId: string): string {
  const t = team.tasks.find((x) => x.id === taskId)!
  const 描述 = 代入上游(team, t.description ?? "")
  const 上游 = t.dependencies
    .map((d) => team.tasks.find((x) => x.id === d))
    .filter((x): x is NonNullable<typeof x> => !!x)
    .map((x) => `- ${x.id}「${x.subject}」的结果：\n${(x.output ?? "").slice(0, 8000)}`)
  return [
    `任务 ${t.id}：${t.subject}`,
    描述.text ? `\n${描述.text}` : "",
    上游.length ? `\n上游任务的结果：\n${上游.join("\n")}` : "",
    描述.missing.length ? `\n（注意：文本里的 ${描述.missing.map((x) => `{${x}}`).join("、")} 还没有结果，留了原样）` : "",
    t.outputs?.length ? `\n产物预留路径：${t.outputs.join("、")}。写入限于这些路径；需要新增共享产物时先通知队长。` : "",
    "\n做完之后，最后一条回复写清结果——它会原样记为这项任务的 output，下游任务靠它。",
  ].join("\n")
}

/** 成员人设 = 名册里那份 + 团队规则（照 dsh-agent-teams 的 memberPersona 写） */
export function 成员人设(定义提示: string, team: 团队, m: 成员, submission?: 'tool'): string {
  const delivery = submission === 'tool'
    ? '按本轮契约用 submit_task_result 交付。先填写必填 summary 和 blockers，再按本角色要求填写 data 和证据。结论与发现简明扼要，勿逐行复述文件。工具成功后结束本轮，无需再发文字报告。'
    : '派给你的任务做完之后，最后一条回复就是任务的结果（会原样记录，下游任务靠它）——写清做了什么、关键结论、产物在哪。**哪怕全文已经写进了文件，最后也必须回一段要点**：文件路径 + 三五条结论；什么都不说会被记成「没有文字结果」。'

  return `${定义提示}

---
你现在是团队「${team.name}」的成员，名字叫 ${m.name}${m.role ? `，角色：${m.role}` : ""}。团队目标：${team.goal}
队长（captain）带队；你是干活的成员。每条派单或消息都是新的一轮。

工作规则：
1. ${delivery}
2. 卡住了或发现问题，用 team_send 发给 captain；要问队友就 team_send 发给队友（to 填名字），不用经过队长。
3. team_status 能看团队现状。
4. 你是成员：不建团队、不建任务、不转派、不加减人——那是队长的事。
5. 一次只做手上这一项；别抢别人的活。`
}

export function 状态文本(team: 团队, 视角?: string): string {
  const c = 统计(team)
  const 行: string[] = [
    `团队「${team.name}」（${team.id}）${team.finishedAt ? "（已结束）" : ""}`,
    `目标：${team.goal}`,
    `任务：${team.tasks.length}（待领 ${c.pending} · 已领 ${c.claimed} · 进行中 ${c.in_progress} · 完成 ${c.completed} · 失败 ${c.failed} · 取消 ${c.cancelled}）`,
    "",
    "成员：",
    ...team.members.map((m) => `- ${m.name}（${m.agent}${m.role ? `，${m.role}` : ""}${m.model ? `，模型 ${m.provider}/${m.model}` : ""}）：${m.status}${成员手上的任务(team, m.name) ? `，手上 ${成员手上的任务(team, m.name)!.id}` : ""}，跑过 ${m.turns} 轮`),
    "",
    "任务：",
    ...team.tasks.map((t) => {
      const 缺 = 未满足的依赖(team, t)
      const 死 = 死掉的依赖(team, t)
      return `- ${t.id}「${t.subject}」：${t.status}${t.assignee ? ` @${t.assignee}` : ""}${t.dependencies.length ? `，依赖 ${t.dependencies.join("、")}` : ""}${缺.length && t.status === "pending" ? `（等 ${缺.join("、")}）` : ""}${死.length ? `（依赖 ${死.join("、")} 已失败/取消，永远等不到）` : ""}${t.output ? `\n  结果：${t.output.slice(0, 300)}${t.output.length > 300 ? "…" : ""}` : ""}`
    }),
  ]
  const 信 = 视角 ? 未送达的消息(team, 视角) : 未送达的消息(team, "captain")
  if (信.length) 行.push("", `${视角 ?? "队长"}邮箱里未读 ${信.length} 条：`, ...信.map((x) => `- 来自 ${x.from}：${x.content.slice(0, 300)}`))
  return 行.join("\n")
}
