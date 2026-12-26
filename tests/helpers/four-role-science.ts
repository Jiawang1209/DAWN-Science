/**
 * Offline inference controls the *sequence of decisions*. Real Pi children read,
 * write and run scripts. Both verdicts come from the CSV seen by the reviewer.
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { stageContract } from '../../src/protocol/science-pipeline.js'

export const input = 'biomass.csv'
export const raw = 'biomass\n10\n20\nNA\n'
export const output = 'results/mean.csv'
export const finding = 'F-01 分母应为有效样方数 2，均值应为 15。'
const stages = ['check', 'analyze', 'review'] as const
export const task = '计算 biomass.csv 的均值，排除缺失样方，保留脚本并独立复核，允许修正一次。'

export const interpreters = [
  { language: 'R', executable: existsSync('/usr/local/bin/Rscript') ? '/usr/local/bin/Rscript' : 'Rscript',
    flags: '--vanilla', script: 'results/mean.R' },
  { language: 'Python', executable: existsSync('.venv-kernel/bin/python') ? resolve('.venv-kernel/bin/python') : 'python3',
    flags: '-I', script: 'results/mean.py' },
] as const
type Interpreter = typeof interpreters[number]
export const pythonInterpreter = interpreters[1]
export const pythonScienceScenario = () => fourRoleScenario(pythonInterpreter).scenario

export const parallelTask = '并行计算两组样方的生物量均值。A 组用 Python 读取 plots-a.csv，B 组用 R 读取 plots-b.csv。剔除缺失值，分别保留脚本和结果表，独立复核后统一交付。每组允许返工一次。'
export const samples = [
  { ...pythonInterpreter, prefix: 'a_', label: '样地 A · ', input: 'plots-a.csv', output: 'results/a.csv',
    raw, expectedN: 2, expectedMean: 15, correctInitially: false },
  { ...interpreters[0], prefix: 'b_', label: '样地 B · ', input: 'plots-b.csv', output: 'results/b.csv',
    raw: 'biomass\n12\n14\nNA\n28\n30\n', expectedN: 4, expectedMean: 21, correctInitially: true },
] as const
type Sample = Interpreter & {
  prefix: string; label: string; input: string; output: string
  expectedN: number; expectedMean: number; correctInitially: boolean
}

export function analysis(language: Interpreter['language'], corrected: boolean, paths = { input, output }) {
  if (language === 'R') return `x <- read.csv("${paths.input}")$biomass
n <- ${corrected ? 'sum(!is.na(x))' : 'length(x)'}
value <- sum(x, na.rm = TRUE) / n
row <- sprintf("%d,%g,g/m2", n, value)
writeLines(c("n,mean,unit", row), "${paths.output}")
cat(R.version.string, "\\n", row, "\\n", sep = "")
`
  return `import csv, platform
with open("${paths.input}") as f:
    x = [r["biomass"] for r in csv.DictReader(f)]
valid = [float(v) for v in x if v != "NA"]
n = len(${corrected ? 'valid' : 'x'})
row = f"{n},{sum(valid) / n:g},g/m2"
with open("${paths.output}", "w") as f:
    print("n,mean,unit", row, sep="\\n", file=f)
print("Python", platform.python_version())
print(row)
`
}

const assignments = {
  check: { agent: 'data-auditor', title: '核查样方与缺失值', goal: '核对输入行数、字段和缺失值。' },
  analyze: { agent: 'ecological-statistician', title: '计算生物量均值', goal: '按有效样方数计算均值，保存脚本与结果表。' },
  review: { agent: 'reproducibility-reviewer', title: '复核均值与脚本', goal: '独立核对脚本和结果，复查缺失样方处理。' },
}

function proposal(plots: readonly Sample[]) {
  const plan = [
    '## 问题与假设', '草地样方生物量均值', '## 数据与切分', ...plots.map(p => p.label + p.input),
    '## 统计检验与模型', '剔除 NA 后计算均值（g/m2）', '## 图', '本次只交表格和脚本。',
    '## 产物', ...plots.flatMap(p => [p.script, p.output]).map(path => '`' + path + '`'),
  ].join('\n')
  const tasks = plots.flatMap(p => stages.map((stage, i) => {
    const contract = stageContract({ inputs: [p.input], outputs: [p.script, p.output], requireExecution: true }, stage)
    const { agent, title, goal } = assignments[stage]
    return {
      id: p.prefix + stage, title: p.label + (stage === 'analyze' ? p.language + ' ' : '') + title, goal, role: title,
      inputs: contract.inputs, outputs: contract.outputs, dependencies: i ? [p.prefix + stages[i - 1]!] : [],
      acceptance: '文件及本轮证据核验', review: stage === 'review',
      execution: { agent, contract },
    }
  }))
  return { title: '样方均值与独立审阅', plan, arrangement: {
    dispatch: 'team-v1', mode: 'science', independentReview: true,
    rationale: plots.length > 1 ? '两组输入与产物相互独立，可并行核查、分析、复审，再统一交付。' : '核查后计算，再独立复核。',
    questions: [], maxRevisions: 1, tasks,
  } }
}

interface ToolCall { id: string; function: { name: string; arguments: string } }
interface Message {
  role: string
  tool_call_id?: string
  content?: string | { text?: string }[]
  tool_calls?: ToolCall[]
}
const text = (m?: Message) => typeof m?.content === 'string' ? m.content : m?.content?.map(c => c.text).join('') ?? ''
const rowPattern = /(\d+),(\d+),g\/m2/

/** Each subsequent prompt includes earlier tool replies. Only count a real shell call once. */
export function interpreterResults(requests: unknown[]) {
  const runs = new Map<string, string>()
  for (const { body } of requests as { body: { messages?: Message[] } }[]) {
    for (const m of body.messages ?? []) {
      if (m.role !== 'tool' || !m.tool_call_id) continue
      const stdout = text(m).split('[task_tool_evidence]')[0]!.trim()
      if (/^(?:Python |R version )/.test(stdout) && rowPattern.test(stdout)) runs.set(m.tool_call_id, stdout)
    }
  }
  return Array.from(runs, ([toolCallId, stdout]) => ({ toolCallId, stdout }))
}

const runCommand = ({ executable, flags, script }: Interpreter) =>
  "'" + executable.replaceAll("'", "'\\''") + "' " + flags + ' ' + script

export function fourRoleScenario(config: Interpreter) {
  const single = { ...config, input, output, prefix: '', label: '', expectedN: 2, expectedMean: 15, correctInitially: false }
  return { ...scienceScenario([single], task), command: runCommand(config) }
}

export const parallelResearchScenario = () => scienceScenario(samples, parallelTask).scenario

function scienceScenario(plots: readonly Sample[], request: string) {
  const parallel = plots.length > 1
  const observed: string[] = []
  const followups: string[] = []
  const scenario = {
    reply: () => '本轮工作已提交，结果以实际文件和审阅记录为准。',
    toolCall({ messages }: { messages: Message[] }) {
      const start = messages.findLastIndex(m => m.role === 'user')
      const prompt = text(messages[start])
      if (prompt.includes('请说明本次修正')) { followups.push(prompt); return }
      const current = messages.slice(start + 1)
      const calls = current.flatMap(m => m.tool_calls ?? [])
      const first = (name: string) => calls.find(c => c.function.name === name)
      const result = (call: ToolCall) => text(current.find(m => m.tool_call_id === call.id))
      const reads = calls.filter(c => c.function.name === 'read')
      const readCall = (path: string) => reads.find(c => JSON.parse(c.function.arguments).path === path)
      if (first('submit_task_result') || first('propose_plan')) return
      const rawContract = /任务契约（范围已冻结）：([^\n]+)/.exec(prompt)?.[1]
      if (!rawContract) {
        if (!prompt.includes(request)) return
        const next = plots.find(p => !readCall(p.input))
        if (next) return { toolName: 'read', args: { path: next.input } }
        return { toolName: 'propose_plan', argumentsDelayMs: parallel ? 5_000 : 0, args: proposal(plots) }
      }
      const contract = JSON.parse(rawContract) as { resultType: string; inputs: string[] }
      const plot = plots.find(p => contract.inputs.includes(p.input) || contract.inputs.includes(p.output))
      if (!plot) return
      const { input, output, script, language, expectedN, expectedMean } = plot
      const missing = contract.inputs.find(path => !readCall(path))
      if (missing) return { toolName: 'read', args: { path: missing } }
      // Exercise pre-validation expansion across the real child boundary.
      // Non-parallel fixtures keep exercising the original full wire format.
      const base = {
        summary: '核对冻结输入', blockers: [],
        ...(!parallel && { deliverables: [], execution: { state: 'not_run', note: '只读' } }),
        verification: { state: 'reviewed', note: '已读取全部声明输入', ...(!parallel && {toolCallIds: reads.map(c => c.id)}) },
      }
      if (contract.resultType === 'data-summary') {
        const csv = result(readCall(input)!).split('[task_tool_evidence]')[0]!.trim()
        const [name, ...rows] = csv.split(/\r?\n/)
        // Delay inference only, so both genuine check attempts can be inspected before they settle.
        return { toolName: 'submit_task_result', argumentsDelayMs: parallel ? 8_000 : 0, args: {
          ...base, summary: `核对冻结输入，${rows.filter(row => row === 'NA').length} 行缺失，分析时剔除。`,
          data: { kind: 'data-summary', rows: rows.length, columns: [{ name, unit: 'g/m2' }], issues: [] },
        } }
      }
      if (contract.resultType === 'review') {
        const actual = rowPattern.exec(result(readCall(output)!))?.[0]
        if (!actual) return
        const pass = actual === `${expectedN},${expectedMean},g/m2`
        return { toolName: 'submit_task_result', argumentsDelayMs: parallel ? 2_000 : 0, args: {
          ...base, summary: pass ? `已复核脚本和结果，${expectedN} 个有效样方的均值为 ${expectedMean} g/m²。` : '缺失样方被计入了均值分母。',
          verification: { ...base.verification, state: pass ? 'reviewed' : 'issues' },
          data: { ...(!parallel && {kind: 'review', reviewedPaths: contract.inputs}), verdict: pass ? 'pass' : 'revise',
            ...(parallel && pass && {revisionInstructions: ''}),
            findings: pass ? [] : [finding], ...(!pass && { revisionInstructions: '排除缺失样方后重新计算分母。' }) },
        } }
      }
      // A new turn alone cannot repair the bug. The original finding must be handed back.
      if (!first('write')) return { toolName: 'write', args: {
        path: script, content: analysis(language, plot.correctInitially || prompt.includes(finding), plot),
      } }
      const run = first('bash')
      if (!run) return { toolName: 'bash', argumentsDelayMs: parallel ? 2_000 : 0, args: { command: runCommand(plot) } }
      const stdout = result(run).split('[task_tool_evidence]')[0]!.trim()
      // Exercise the actual short references in a full Pi round. Single-route
      // scenarios continue to cover providers that return full IDs.
      const shortRef = /"shortRef":"(E[0-9]+)"/.exec(result(run))?.[1]
      if (parallel && !shortRef) throw Error('Missing host evidence reference')
      observed.push(stdout)
      const match = rowPattern.exec(stdout)
      if (!match) return
      return { toolName: 'submit_task_result', args: {
        summary: `已执行 ${language} 脚本，计入 ${match[1]} 个样方，均值为 ${match[2]} g/m²。`,
        blockers: [], deliverables: [script, output].map(path => ({ path })),
        execution: { state: 'completed', note: '执行实际脚本', toolCallIds: [parallel ? shortRef! : run.id] },
        verification: { state: 'unreviewed', note: '待独立复核' },
        data: { kind: 'model-metrics', method: 'arithmetic mean', metrics: { mean: Number(match[2]) },
          sampleCount: Number(match[1]), caveats: [] },
      } }
    },
  }
  return { scenario, observed, followups }
}
