import {scientificStages} from '../protocol/review-cycle.js'
import {bindPlanContracts,planContractCatalog} from './plan-contract-bindings.js'
import type {TaskContract} from '../protocol/task-contract.js'
import {assertPlanningArrangement,type PlanningContractContext} from '../runtime/planning-contract-context.js'
import {z} from 'zod'
import {TaskArrangementSchema,TaskArrangementInputSchema,serializeTaskArrangement,parseTaskArrangement,planningClarificationGuidance,type TaskArrangement,type TaskArrangementInput} from '../protocol/task-arrangement.js'
import {validateExecutableArrangement} from '../protocol/executable-arrangement.js'
/**
 * `propose_plan`：先出方案时，agent 把分析方案交给人审（2026-09-27，spec `2026-09-27-先出方案-design.md` §4.3）。
 *
 * - **只在方案期启用**（`NativeRuntime` 用 `setActiveToolsByName` 启停，与 `read_main_session` 同一条路）。
 * - **方案期指引就是它的 `promptGuidelines`**：pi 只在这件工具启用时把它们拼进系统提示——开关一关，指引跟着走，
 *   不必去改建会话时算一次的 `appendSystemPromptOverride`。
 * - 交完 `terminate: true`：这一轮到此为止，等人回话（pi-agent-core `AgentToolResult.terminate`）。
 */
import { Type } from "typebox"
import { 图目录, 旧图目录, 表目录, 脚本目录 } from "../policy/science-layout.js"
import { 出方案工具名, 缺的小节, 必填小节 } from "../protocol/plan.js"

interface ToolResult {
  content: { type: "text"; text: string }[]
  isError?: boolean
  details?: undefined
  terminate?: boolean
}

const text = (s: string, isError = false): ToolResult => ({
  content: [{ type: "text", text: s }],
  ...(isError ? { isError: true } : {}),
  details: undefined,
})

type ExecutionAgent = {name:string; description:string; tools?:string[]}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

// File lists can be supplied once, in a full contract. Never derive contract
// permissions or paths from a task description, or replace an explicit list.
const taskWire = TaskArrangementInputSchema.shape.tasks.element
const { questions, ...arrangementFields } = TaskArrangementInputSchema.shape
const compactArrangement = z.object({
  questions, ...arrangementFields,
  tasks: z.array(taskWire.partial({inputs:true, outputs:true})).min(1).max(12),
}).strict()

const tailFields = ['inputs','outputs','dependencies','acceptance','review','execution'] as const
function prepareProposal(raw: Record<string, unknown>): Record<string, unknown> {
  const arrangement = raw.arrangement
  if (!record(arrangement) || !Array.isArray(arrangement.tasks) || arrangement.tasks.length > 12) return raw
  const proposal = {...raw}
  const tasks = arrangement.tasks.map(task => {
    if (!record(task) || !record(task.execution) || !record(task.execution.contract) || 'contractRef' in task.execution) return task
    const contract = task.execution.contract
    const copy = {...task}
    for (const key of ['inputs','outputs'] as const)
      if (!(key in copy) && Array.isArray(contract[key])) copy[key] = [...contract[key]]
    return copy
  })
  const value: Record<string, unknown> = {...arrangement, tasks}
  // A misplaced clarification must never disappear into optional metadata.
  if ('questions' in proposal && !('questions' in value)) {
    value.questions = proposal.questions
    delete proposal.questions
  }
  const missingQuestions = !('questions' in value)
  const displaced = tailFields.some(key => key in proposal)
  if (displaced) {
    // A model sometimes closes the last object after its role. Only a whole
    // suffix and a single unambiguous destination can be reattached.
    const last = tasks.at(-1)
    if (!record(last) || !tailFields.every(key => key in proposal && !(key in last))) return raw
    const restored = {...last}
    for (const key of tailFields) {
      restored[key] = proposal[key]
      delete proposal[key]
    }
    tasks[tasks.length - 1] = restored
  }
  if (missingQuestions || displaced) {
    // Omitted questions are only recoverable for an otherwise complete set
    // of scientific triples. Live source, clarification and approval gates
    // are still mandatory in execute and in the host.
    if (missingQuestions) value.questions = []
    const parsed = TaskArrangementSchema.safeParse(value)
    if (!parsed.success || !scientificStages(parsed.data) ||
        parsed.data.tasks.some(t => t.execution?.contract.acceptance?.unitStatus === 'missing')) return raw
    try { validateExecutableArrangement(parsed.data) } catch { return raw }
  }
  return {...proposal, arrangement:value}
}

/** Fail while the Planner can still correct an impossible assignment. The
 * approved definition and the actual tools are frozen separately at approval. */
function checkScienceAgents(plan:TaskArrangement, roster:ExecutionAgent[]) {
  for (const task of plan.tasks) {
    const {agent, contract} = task.execution!
    const definition = roster.find(d => d.name === agent)
    if (!definition) throw Error(`任务 ${task.id} 的 execution.agent 不在当前名册，请使用可用执行者的 name`)
    const tools = definition.tools
    if (!tools || tools.includes('*')) continue
    if ((contract.resultType === 'data-summary' || contract.resultType === 'review') && contract.inputs.length && !tools.includes('read'))
      throw Error(`任务 ${task.id} 需要逐项 read 文件，请改选有 read 的成员`)
    if (contract.requireExecution && !tools.includes('bash'))
      throw Error(`任务 ${task.id} 要求实际运行，请改选有 bash 的分析成员，保留原执行要求`)
    if (contract.access === 'workspace-write' && !tools.some(t => t === 'write' || t === 'edit'))
      throw Error(`任务 ${task.id} 需要写入产物，请改选有写入工具的成员`)
  }
}

function arrangementError(error:unknown) {
  if (!(error instanceof z.ZodError)) return error instanceof Error ? error.message : String(error)
  return error.issues.slice(0,5).map(issue => {
    const path = ['arrangement',...issue.path].join('.')
    const detail = issue.path[0] === 'questions' ? '请传字符串数组，例如 [] 或 ["问题正文"]' :
      issue.path.at(-1) === 'execution' ? 'execution 仅放 agent 和嵌套 contract；仅有目录引用时才用 contractRef 代替 contract' :
      issue.message
    return path + ' ' + detail
  }).join('；')
}

export const 方案期指引 = [
  planningClarificationGuidance,
  "现在是「先出方案」：你只能看、不能改。写文件、run_code、装包、派子 agent 都会被拒——被拒了不要换个办法再试，把那一步写进方案。",
  '要了解数据，用 read 看小文本文件。仅当工具列表有 inspect_data 时可用它查看表格结构，示例 {"language":"R","path":"data.csv","rows":5}。language 只用 "R" 或 "python"，path 和 variable 二选一。不做相关、不拟合模型。',
  `想清楚之后调用 propose_plan 交方案。方案是 markdown，必须有这五个二级标题：${必填小节.map((h) => `「## ${h}」`).join("")}。`,
  `「## 产物」下每行一个产物，路径写在反引号里。优先沿用已有目录和项目约定。默认图 ${图目录}/（旧项目已有 ${旧图目录}/ 时沿用）、表 ${表目录}/、模型 results/models/、报告 results/reports/、脚本 ${脚本目录}/。`,
  "自动安排用 arrangement。按目标和依赖分工，普通简单任务可用一块。四角色科研协作每组均含核查、分析和独立审阅。每项写清目标、输入输出、依赖与验收，禁止并行共写。",
  'propose_plan 的 title、plan 是字符串，arrangement 为嵌套对象。先填 arrangement.questions，无问题写 []，有疑问写 ["需确认的具体问题"]。任务只写在 arrangement.tasks 数组中，勿在 plan 中重复分工。各任务必须写 dependencies 数组与 review 布尔值。',
  "交完方案这一轮就结束了，等用户看。用户说要改，就改完再交一版。",
]

export function createProposePlanTool(opts: {
  /** 交给运行时：记进方案簿、发 `plan` 事件。回第几版 */
  contracts?:()=>Record<string,TaskContract>
  planningContext?:()=>PlanningContractContext|undefined
  requireArrangement?:()=>boolean
  executionAgents?:()=>ExecutionAgent[]
  交: (toolCallId: string, 方案: { title: string; plan: string }) => { version: number }
}) {
  return {
    name: 出方案工具名,
    label: 出方案工具名,
    description:
      "先出方案时，把分析方案交给用户审。用户批了才开始执行。" +
      `plan 是 markdown，必须有五个二级标题：${必填小节.join("、")}；「产物」一节里每个产物的路径写在反引号里。`,
    promptSnippet: "propose_plan：先出方案时把分析方案交给用户审",
    promptGuidelines: [...方案期指引,...(opts.planningContext?['如用户已确认科研约束，先用 get_plan_contracts 只读查询当前目录。available=true 时将 fingerprint 原样填入顶层 catalogFingerprint，按任务选取完整 catalog[].reference 填入 contractRef，不能降低科学验收或扩大权限。available=false 且无来源时用完整 contract，省略 catalogFingerprint 和 contractRef，不传空值。来源异常须交还用户重新确认。']:opts.contracts?['宿主契约目录：'+JSON.stringify(planContractCatalog(opts.contracts())),'已有精确契约时使用 execution={agent,contractRef} 选择目录引用，宿主将展开完整冻结字段；不要同时提供contract，也不要猜测引用。没有目录契约时沿用完整contract。']:[]),...(opts.executionAgents?[
      '自动安排应使用 dispatch="team-v1"，无目录时每项 execution={agent,contract}，有宿主目录时使用 execution={agent,contractRef}，最多 8 项。agent 必须来自下列名册；contract.submission="tool"。用完整 contract 时只在 contract 内写 inputs 和 outputs，宿主会自动复制到任务。使用 contractRef 时须在任务填入目录中的 inputs 和 outputs。只读使用 read-only，写声明产物使用 workspace-write，需要实际运行才使用 workspace-exec/requireExecution。科研三阶段可提交 maxRevisions=0/1/2，用户明确不要自动修正时填 0。方法变更须另提方案。独立审阅必须与分析使用不同专业定义、单独成员、只读 resultType="review" 且没有输出文件；报告写入交给执行任务。缺信息保留 questions，不能发明路径、科学阈值或扩大工具权限。',
      '四角色科研协作用 mode="science"。核查和分析任务填 review=false，只有独立审阅任务填 review=true。contract.requireReview 是证据要求，不能照抄到任务的 review。根据目标安排一组或两组独立三阶段任务，不要用 mode="parallel" 表示带组内依赖的任务。每组 3 个独立 ID（例如 a_check、a_analyze、a_review），核查无依赖，分析仅依赖本组核查，审阅仅依赖本组分析。可以共享只读输入，不能共写或跨组依赖。各组独立计算返工轮次，共用方案中的 maxRevisions 上限。有确认目录时只安排原目录授权的单组。',
      '可用执行者：'+JSON.stringify(opts.executionAgents()),
      '无目录时 execution 的结构示例（替换为名册 name 和实际路径）："execution":{"agent":"成员名","contract":{"version":1,"submission":"tool","resultType":"data-summary","access":"read-only","inputs":["data.csv"],"outputs":[],"requireExecution":false,"requireReview":true}}。不要把 contract 字段平铺到 execution。任务 acceptance 为单行文字，勿复制到 contract.acceptance。',
      '核查与审阅只安排有 read 的成员静态读文件，无输出。由有 bash 的分析 Worker 直接运行，除明确要求外，不把环境预检列入步骤或验收条件。实际运行时 contract 内填 "resultType":"model-metrics","access":"workspace-exec","requireExecution":true。指定的解释器路径和参数保留在分析目标中，不能当作输入文件。',
    ]:[])],
    parameters: Type.Object({
      title: Type.String({ description: "一句话标题，会成为存档文件名的一部分" }),
      plan: Type.String({ description: "方案全文（markdown，五个必填二级标题）" }),
      arrangement: Type.Optional(Type.Unsafe<TaskArrangementInput>(z.toJSONSchema(opts.contracts||opts.planningContext?compactArrangement:TaskArrangementSchema))),
      ...(opts.planningContext?{catalogFingerprint:Type.Optional(Type.String({pattern:'^[a-f0-9]{64}$',description:'仅在 get_plan_contracts 返回 available=true 时原样复制 fingerprint。无目录时省略本字段，不传空字符串或 null。仅核对来源，不授予权限。'}))}:{}),
    }, {additionalProperties:false}),
    // Pi validates before execute. Treat only an empty optional field as omitted.
    // A confirmed source still requires an exact fingerprint at submission time.
    prepareArguments(input: unknown) {
      if (!record(input)) return input
      const proposal = prepareProposal(input)
      if (!opts.planningContext || (proposal.catalogFingerprint !== '' && proposal.catalogFingerprint !== null)) return proposal
      const { catalogFingerprint, ...rest } = proposal
      return rest
    },
    async execute(toolCallId: string, params: { title?: unknown; plan?: unknown; arrangement?:unknown;catalogFingerprint?:unknown }, signal?: AbortSignal): Promise<ToolResult> {
      if(signal?.aborted)return text('本轮已停止，方案未提交。',true)
      let context:PlanningContractContext|undefined
      try{
        context=opts.planningContext?.()
        if(context&&params.catalogFingerprint!==context.fingerprint||!context&&params.catalogFingerprint!==undefined)return text('科研约束来源已变化或未查询；请重新get_plan_contracts后提交新方案。',true)
      }catch(error){return text('科研约束不可用：'+(error instanceof Error?error.message:String(error)),true)}
      const title = typeof params.title === "string" ? params.title.trim() : ""
      let plan = typeof params.plan === "string" ? params.plan.trim() : ""
      if (!title) return text("title 是空的。给方案起一句话的标题再交。", true)
      const 缺 = 缺的小节(plan)
      if (缺.length > 0) {
        return text(`方案缺这几节：${缺.map((h) => `「## ${h}」`).join("")}。补齐再交（二级标题要一字不差）。`, true)
      }
      if(params.arrangement!==undefined){
        let value:unknown
        try{value=bindPlanContracts(params.arrangement,context?.contracts??opts.contracts?.()??{})}catch(error){return text('任务安排无效：'+arrangementError(error)+'；请修正后重新提交完整参数。',true)}
        const arrangement=TaskArrangementSchema.safeParse(value)
        if(!arrangement.success)return text('任务安排无效：'+arrangement.error.issues.map(i=>i.message).join('；'),true)
        if(parseTaskArrangement(plan).state!=='absent')return text('请仅通过 arrangement 提交任务结构，不要在 plan 中重复任务安排节。',true)
        // Make the proposed limit visible before approval. Reading an old proposal never opts it in.
        const proposal=arrangement.data
        if(!proposal.questions.length&&proposal.maxRevisions===undefined&&scientificStages(proposal))proposal.maxRevisions=1
        plan+='\n\n'+serializeTaskArrangement(proposal)
      }
      const parsed=parseTaskArrangement(plan)
      if(opts.requireArrangement?.()&&parsed.state==='absent')return text('自动安排请求必须提交 arrangement，任务块数由具体方案决定，不能省略分工与依赖。',true)
      if(parsed.state==='invalid')return text('任务安排无效：'+parsed.reason,true)
      if(parsed.state==='valid'&&!parsed.arrangement.questions.length)try{
        validateExecutableArrangement(parsed.arrangement)
        if(opts.executionAgents && parsed.arrangement.dispatch && parsed.arrangement.mode==='science')
          checkScienceAgents(parsed.arrangement,opts.executionAgents())
      }catch(error){return text('任务安排无效：'+(error instanceof Error?error.message:String(error))+'；请修正 arrangement 后重新提交，当前方案未保存。',true)}
      if(opts.executionAgents&&opts.requireArrangement?.()&&parsed.state==='valid'&&!parsed.arrangement.questions.length&&!parsed.arrangement.dispatch)return text('自动安排需要可执行绑定：dispatch=team-v1，并为每项提供名册中的 agent 和冻结 contract。',true)
      if(params.arrangement!==undefined&&parsed.state!=='valid')return text('任务安排未能保存到正文，请检查未闭合的 Markdown 代码块。',true)
      if(context)try{assertPlanningArrangement(context,parsed.state==='valid'?parsed.arrangement:undefined)}catch(error){return text('任务安排无效：'+(error instanceof Error?error.message:String(error)),true)}
      /**
       * 交不上（方案簿写盘失败等）要出声（规格 7.5）：原因原样回给模型，**不 terminate**——
       * 这一轮没有东西可等，停下来只会让人对着一张不存在的卡发呆。
       */
      let version: number
      try {
        version = opts.交(toolCallId, { title, plan }).version
      } catch (e) {
        return text(`方案没交上：${e instanceof Error ? e.message : String(e)}`, true)
      }
      return {
        ...text(`方案第 ${version} 版已交给用户。这一轮到此为止——等用户看；用户要改就改完再交一版。`),
        terminate: true,
      }
    },
  }
}
