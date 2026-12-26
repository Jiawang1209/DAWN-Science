import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { 方案 } from '../../src/protocol/plan.js'
import type { RoleModel, RoleModels } from '../../src/protocol/planner.js'
import { autoArrangementPrompt } from '../../src/protocol/task-arrangement.js'
import { NativeRuntime } from '../../src/runtime/native.js'
import { fourRoleScenario, input, pythonInterpreter, raw, task } from '../helpers/four-role-science.js'
// @ts-expect-error Shared local inference server has no TypeScript declarations.
import { mockModelsJson, startMockInferenceServer } from '../../scripts/mock-inference-server.mjs'

const owner = 'research-session'
const initial = { provider: 'fixture-a', model: 'conversation' }
const atApproval = { provider: 'fixture-a', model: 'shared-id' }
const explicit = {
  orchestrator: { provider: 'fixture-b', model: 'brief' },
  planner: { provider: 'fixture-a', model: 'planning' },
  worker: { provider: 'fixture-a', model: 'analysis' },
  reviewer: { provider: 'fixture-b', model: 'shared-id' },
}
type Body = Parameters<ReturnType<typeof fourRoleScenario>['scenario']['toolCall']>[0] & {
  model: string
  tools?: { function: { name: string } }[]
}
type Request = { url: string; body: Body }
function expectRoute(request: Request, expected: RoleModel) {
  // Both providers offer the same IDs. Verify the destination as well as the JSON payload.
  expect(request.url).toContain('/' + expected.provider + '/')
  expect(request.body.model).toBe(expected.model)
}

const canRun = process.platform === 'darwin' && spawnSync(pythonInterpreter.executable, ['--version'], { timeout: 5000 }).status === 0
const cases: { name: string; choices: RoleModels }[] = [
  { name: 'all roles selected', choices: explicit },
  { name: 'only reviewer selected', choices: { reviewer: explicit.reviewer } },
]
it.skipIf(!canRun).each(cases)('routes actual requests through planning, repair and re-review ($name)', async ({ choices }) => {
  const root = mkdtempSync(join(tmpdir(), 'dawn-role-models-'))
  const spec = { sessionId: owner, workspace: join(root, 'workspace'), sessionDir: join(root, 'session'), native: initial }
  const modelsPath = join(root, 'models.json'), agents = join(root, 'agents')
  const { scenario, observed, followups } = fourRoleScenario(pythonInterpreter)
  const brief = '请重点核对缺失样方的处理与均值分母。'
  const server: { url: string; requests: Request[]; close(): Promise<void> } = await startMockInferenceServer({
    scenario: {
      reply: (body: Body) => body.tools?.length ? scenario.reply() : brief,
      toolCall: (body: Body) => body.tools?.length ? scenario.toolCall(body) : undefined,
    },
  })
  const providers = ['fixture-a', 'fixture-b']
  const runtime = new NativeRuntime({
    modelsPath, subagentChildEntry: resolve('dist/electron/subagent-child.js'), subagents: { 自带目录: agents },
    credentials: {
      read: async id => providers.includes(id) ? { type: 'api_key', key: 'offline-only' } : undefined,
      list: async () => providers.map(providerId => ({ providerId, type: 'api_key' as const })),
      modify: async () => undefined, delete: async () => {},
    },
  })
  try {
    const models = ['conversation', 'planning', 'analysis', 'brief', 'shared-id', 'agent-default']
    const catalog = providers.map(id => mockModelsJson(server.url + '/' + id, id, models).providers)
    // In the first case the second provider is configured after opening the conversation.
    const hotAdd = !!choices.orchestrator
    writeFileSync(modelsPath, JSON.stringify({ providers: hotAdd ? catalog[0] : Object.assign({}, ...catalog) }))
    mkdirSync(spec.workspace)
    writeFileSync(join(spec.workspace, input), raw)
    mkdirSync(agents)
    for (const name of ['data-auditor', 'ecological-statistician', 'reproducibility-reviewer']) {
      const tools = name === 'ecological-statistician' ? 'read, write, bash' : 'read'
      // A definition's own default must not override a four-role choice or the session fallback.
      writeFileSync(join(agents, name + '.md'), [
        '---', 'name: ' + name, 'description: ' + name, 'model: agent-default', 'tools: ' + tools, '---', name,
      ].join('\n'))
    }
    const proposals: 方案[] = [], modelChanges: RoleModel[] = []
    runtime.attach(owner, event => {
      if (event.kind === 'plan' && event.plan.status === 'proposed') proposals.push(event.plan)
      if (event.kind === 'model') modelChanges.push({ provider: event.provider, model: event.model })
    })
    await runtime.start(spec)
    await runtime.setConfigOption(owner, 'dawn.plan', '1')
    if (hotAdd) {
      const updated = join(root, 'updated-models.json')
      writeFileSync(updated, JSON.stringify({ providers: Object.assign({}, ...catalog) }))
      runtime.useModelsPath(updated)
      expect(await runtime.availableModels(explicit.reviewer.provider)).toContain(explicit.reviewer.model)
    }
    const send = (roles: RoleModels) =>
      runtime.write(owner, autoArrangementPrompt(task, '', 'four-role'), undefined, undefined, false, roles)
    for (const role of Object.keys(choices)) {
      expect(() => send({ ...choices, [role]: { ...initial, model: 'removed' } })).toThrow(/不可用/)
    }
    expect(server.requests).toHaveLength(0)
    modelChanges.length = 0
    send(choices)
    await runtime.waitForIdle(owner)
    expect(proposals).toHaveLength(1)
    const plan = proposals[0]!
    const planner = choices.planner ?? initial
    expect(plan.planner).toMatchObject({ ...planner, roleModels: choices })
    expect(runtime.currentModel(owner)).toEqual(initial)
    expect(modelChanges).toEqual([])
    if (choices.orchestrator) {
      expectRoute(server.requests[0]!, choices.orchestrator)
      expect(server.requests[0]!.body.tools ?? []).toHaveLength(0)
      expect(JSON.stringify(server.requests[1]!.body.messages)).toContain(brief)
    }
    const planning = server.requests.slice(choices.orchestrator ? 1 : 0)
    expect(planning.length).toBeGreaterThan(0)
    for (const request of planning) {
      expectRoute(request, planner)
      expect(request.body.tools?.some(tool => tool.function.name === 'propose_plan')).toBe(true)
    }

    // Explicit choices belong to the proposal across restart. Unset execution roles
    // follow the session at approval, even if the parent switches again before dispatch.
    if (!hotAdd) {
      await runtime.stop(owner)
      await runtime.start({ ...spec, resume: true })
    }
    expect(runtime.currentModel(owner)).toEqual(initial)
    const history = await runtime.history(owner)
    expect(history.flatMap(event => event.kind === 'plan' ? [event.plan.planner?.roleModels] : [])).toEqual([choices])
    await runtime.setModel(owner, atApproval.provider, atApproval.model)
    await runtime.answerPlan(owner, plan.planId, 'approve')
    await runtime.setModel(owner, initial.provider, initial.model)
    const start = server.requests.length
    await runtime.answerPlan(owner, plan.planId, 'execute')
    await vi.waitFor(() => {
      const team = runtime.runOverview(owner)?.team
      expect(team?.tasks.length).toBeGreaterThanOrEqual(3)
      expect(runtime.hasActiveChildren()).toBe(false)
      if (!team?.approvedPlanPaused) expect(team?.tasks.some(t => ['pending', 'claimed', 'in_progress'].includes(t.status))).toBe(false)
    }, { timeout: 40_000, interval: 100 })
    const team = runtime.runOverview(owner)!.team!
    expect(team.tasks.map(t => t.receipt?.state), team.approvedPlanPauseReason)
      .toEqual(['accepted', 'accepted', 'blocked', 'accepted', 'accepted'])
    expect(observed).toHaveLength(2)
    const stages: string[] = []
    for (const request of server.requests.slice(start)) {
      const message = request.body.messages.findLast(m => m.role === 'user')?.content
      const prompt = typeof message === 'string' ? message : message?.map(part => part.text).join('')
      const stage = /"resultType":"([^"]+)"/.exec(prompt ?? '')?.[1]
      expect(stage).toBeDefined()
      if (stage !== stages.at(-1)) stages.push(stage!)
      expectRoute(request, (stage === 'review' ? choices.reviewer : choices.worker) ?? atApproval)
    }
    expect(stages).toEqual(['data-summary', 'model-metrics', 'review', 'model-metrics', 'review'])
    expect(runtime.currentModel(owner)).toEqual(initial)
    runtime.write(owner, '请说明本次修正')
    await runtime.waitForIdle(owner)
    expect(followups).toHaveLength(1)
    expectRoute(server.requests.at(-1)!, initial)
  } finally {
    await runtime.stop(owner)
    await server.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 65_000)
