import { executionRequest, 执行指令 } from '../policy/execution-boundary.js'

export type ChecklistOpening = 'plan' | 'assess' | 'omit'

// A model can postpone its own question by putting it on the checklist.
// Limit this check to the opening step. Later approvals and inspecting
// supplied material are legitimate work, not missing user decisions.
export function startsWithUserDecision(title: string) {
  return /^(?:(?:先|首先)\s*)?(?:向用户(?:询问|确认|征询)|(?:与|跟)用户(?:确认|澄清|商定)|询问用户|等待用户(?:选择|确认|回答|决定)|请用户(?:选择|确认|回答|决定))/.test(title)
    || /^(?:(?:明确|确认|澄清)(?:需求|关键条件)|明确.{0,18}基本信息(?:与约束)?)$/.test(title)
    || /^(?:ask the user\b|wait for (?:the )?user(?:'s)? (?:answer|input|choice)\b|clarify requirements$)/i.test(title)
}

// Only enforce an unambiguous, explicitly commissioned single session.
// Leave comparisons, mixed schedules and counts inside a session to the model.
export function requestsOneSession(input: string) {
  const { text } = executionRequest(input)
  if (/系列|多场|多次|分期|(?:或|至|到|[-–~～])\s*[二两三四五六七八九十\d]/.test(text)) return false
  return /(?:设计|安排|组织|筹备|策划|准备|举办|规划|开设|办)\s*(?:一|1)\s*(?:堂|节|场)[^，,。；;\n]{0,24}(?:课|活动|会|讲座|培训|工作坊)/.test(text)
}

export function offersMultipleSessions(label: string) {
  // The leading count must describe sessions, not exercises, groups or minutes.
  return /^(?:(?:共|分|安排|连续|共计)\s*)?(?:[2-9]|[1-9]\d+|[二两三四五六七八九十]+)\s*(?:[堂节]\s*课|场\s*(?:活动|会议|讲座|培训|工作坊|分享会)|次\s*(?:课(?!堂|间|前|后|内)|活动|会议|培训|工作坊|[×xX]|每次|\d+\s*(?:小时|分钟)))/.test(label)
}

// Keep only the instruction for this heuristic. A translation or explanation
// can include an entire sequence of commands as its input after the colon.
function checklistInstruction(text: string) {
  const colon = text.search(/[:：]/)
  if (colon > 0 && /(?:翻译|译成|解释|讲解|\b(?:translate|explain)\b)[^，,；;。\n]*$/i.test(text.slice(0, colon))) {
    text = text.slice(0, colon)
  }
  return text
    // A step-by-step explanation describes the answer format.
    .replace(/(?:一步一步|逐步|分步骤|逐项)地?\s*(?=(?:给我|帮我)?(?:说明|解释|讲解|解读))/g, '')
    // A position or timestamp is a lookup, even after a clause boundary.
    // Keep the rest of the clause so a subsequent action still counts.
    .replace(/最后\s*(?:一次\s*)?(?:修改|更新|保存|访问)(?=时间|日期|是|在)/g, ' ')
    .replace(/最后(?=\s*(?!一步|一次性|一并|一起)[的是\d一二三四五六七八九十百千万两几])/g, ' ')
}

// This decides which tools to advertise first. It never creates a goal, grants
// execution permission or derives steps from an attachment or a previous turn.
export function checklistOpening(input: string, goal: boolean): ChecklistOpening | undefined {
  const { text, kernel } = executionRequest(input)
  const instruction = text.trim()
  const task = checklistInstruction(instruction)
  if (!task || kernel || 执行指令(input) === true) return
  if (/(?:不用|无需|不要|不必|别|跳过|省略|不需要)\s*(?:再|先|给我)?(?:列出?|写|创建|生成|显示|做)?(?:任务|步骤|待办)?清单|\b(?:no|skip|without|don't (?:make|create)) (?:a |the )?(?:checklist|task list|todos?)\b/i.test(task)) return 'omit'
  if (/^(?:请\s*)?(?:如果|例如|假设|怎么|怎样|如何|为什么|问一下|请问|解释|what\b|why\b|how\b|explain\b|discuss\b)/i.test(task)
    || /(?:合适|合理|对|正确|可行)吗[?？。]*$/.test(task)) return

  // A sequence or several distinct actions is a stronger signal than length,
  // the number of filenames, or the number of tools a step might need.
  const sequence = /(?:一步一步|逐步|分步骤|分阶段|逐项|依次|整套|全流程|端到端|先.{1,100}再|[，,；;。\n]\s*(?:然后|再|接着|最后|随后)|\b(?:then|afterwards|finally|step by step|end[- ]to[- ]end)\b)/i
  const action = /核对|检查|核验|查明|清洗|整理|合并|生成|修复|修改|统计|汇总|计算|分析|绘制|画图|导出|保存|写入|验证|测试|复核|翻译|润色|提取|提交|运行|执行|读取|重命名|\b(?:check|clean|read|write|fix|merge|test|build|verify|run|export|review|update|summarize|rename)\b/i
  const actions = task.split(/[，,；;。\n]|(?<!合)并(?!发|行)且?|以及|\band\b/i).filter(clause => action.test(clause))
  if (sequence.test(task) || actions.length >= 2) return 'plan'
  // A broad goal can need planning even when it has no explicit substeps.
  // Leave a single lookup or text transformation to the model in both modes.
  if (goal && task === instruction && !actions.length && !/查一下|查询|查看|打开|列出|显示|看看|看下|解释|讲解|解读|\b(?:show|list|open|find)\b/i.test(task)) return 'plan'
  return 'assess'
}
