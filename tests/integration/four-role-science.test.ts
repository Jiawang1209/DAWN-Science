import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { NativeRuntime } from '../../src/runtime/native.js'
import type { 方案 } from '../../src/protocol/plan.js'
import { autoArrangementPrompt } from '../../src/protocol/task-arrangement.js'
import { analysis, finding, fourRoleScenario, input, interpreters, output, raw, task } from '../helpers/four-role-science.js'
import { expectSandboxRefusal, supportsApprovedWorker } from '../helpers/approved-worker.js'
import { selectCollaborationOutcome } from '../../src/protocol/collaboration-outcome.js'
import { publicRunOverview } from '../../src/orchestration/run-overview.js'
// @ts-expect-error Local deterministic development server, no declaration.
import { mockModelsJson, startMockInferenceServer } from '../../scripts/mock-inference-server.mjs'

const hash = (data: string) => createHash('sha256').update(data).digest('hex')

for (const config of interpreters) {
  const { executable, language, script } = config
  const evidence = process.env.DAWN_FOUR_ROLE_EVIDENCE_DIR
  const available = supportsApprovedWorker && spawnSync(executable, ['--version'], { timeout: 5000 }).status === 0
  const title = supportsApprovedWorker
    ? `approved science plan runs ${language} twice and delivers only the re-reviewed result`
    : `approved science plan refuses ${language} execution without a supported sandbox`
  it.skipIf(supportsApprovedWorker && !available && !evidence)(title, async () => {
    if (evidence) expect(available, `Evidence requires a supported sandbox and working ${executable}`).toBe(true)
    const entry = resolve('dist/electron/subagent-child.js')
    expect(existsSync(entry), 'Build the actual Pi child before running the integration').toBe(true)
    const root = mkdtempSync(join(tmpdir(), 'dawn-role-cycle-'))
    const workspace = join(root, 'workspace')
    const { scenario, observed, command, followups } = fourRoleScenario(config)
    const server = await startMockInferenceServer({ scenario })
    const modelsPath = join(root, 'models.json')
    writeFileSync(modelsPath, JSON.stringify(mockModelsJson(server.url)))
    mkdirSync(workspace)
    writeFileSync(join(workspace, input), raw)
    const runtime = new NativeRuntime({
      modelsPath, subagentChildEntry: entry, subagents: { 自带目录: resolve('agents') },
      credentials: {
        read: async () => ({ type: 'api_key', key: 'offline-mock' }),
        list: async () => [], modify: async () => undefined, delete: async () => {},
      },
    })
    const parent = 'orchestrator'
    const read = (path: string) => readFileSync(join(workspace, path), 'utf8')
    const proposed: 方案[] = []
    const rounds = new Map<string, Record<string, string>>()
    const decisions = new Map<string, string>()
    runtime.attach(parent, event => {
      if (event.kind === 'plan' && event.plan.status === 'proposed') proposed.push(event.plan)
      if (event.kind !== 'team_changed') return
      for (const t of event.team.tasks) {
        const data = t.receipt?.result?.data
        if (data?.kind === 'review') decisions.set(t.id, data.verdict)
      }
      // Retain the first script and table *before* the repair replaces either file.
      for (const t of event.team.tasks) {
        if (t.contract?.resultType === 'model-metrics' && t.status === 'completed' && !rounds.has(t.id))
          rounds.set(t.id, { [script]: read(script), [output]: read(output) })
      }
    })
    try {
      await runtime.start({ sessionId: parent, workspace, sessionDir: join(root, 'session'),
        native: { provider: 'deepseek', model: 'deepseek-flash' } })
      await runtime.setConfigOption(parent, 'dawn.plan', '1')
      runtime.write(parent, autoArrangementPrompt(task, '', 'four-role'))
      await runtime.waitForIdle(parent)
      expect(proposed).toHaveLength(1)
      const plan = proposed[0]!
      expect(plan.planner).toMatchObject({ role: 'planner', mode: 'four-role', reads: [{ tool: 'read', toolCallId: expect.any(String) }] })
      expect(plan.planner?.id).not.toBe(parent)
      const approved = await runtime.answerPlan(parent, plan.planId, 'approve')
      expect(approved.executionTeamId).toBeTruthy()
      expect(existsSync(join(workspace, script))).toBe(false)
      runtime.configureRunBudget(parent, { maxRuns: 5, reserveReviewRuns: true }, runtime.runOverview(parent)!.budget!.revision)
      await runtime.answerPlan(parent, plan.planId, 'execute')
      await vi.waitFor(() => {
        const { team } = runtime.runOverview(parent)!
        expect(team?.tasks.length).toBeGreaterThanOrEqual(3)
        expect(runtime.hasActiveChildren()).toBe(false)
        // An unreachable review stays pending when its worker cannot start.
        if (!supportsApprovedWorker) expect(team!.tasks[1]?.status).toBe('failed')
        else if (!team!.approvedPlanPaused) expect(team!.tasks.some(t => ['pending', 'claimed', 'in_progress'].includes(t.status))).toBe(false)
      }, { timeout: 40_000, interval: 100 })
      const view = publicRunOverview(runtime.runOverview(parent)!)
      const team = view.team!
      const detail = JSON.stringify({ observed, reason: team.approvedPlanPauseReason, tasks:
        team.tasks.map(t => ({ id: t.id, state: t.status, reason: t.receipt?.reason })) })
      expect(team.id).toBe(approved.executionTeamId)
      if (!supportsApprovedWorker) {
        expect(team.tasks.map(t => t.id), detail).toEqual(['plan_1', 'plan_2', 'plan_3'])
        expect(team.tasks[0]?.receipt?.state).toBe('accepted')
        expectSandboxRefusal(team.tasks)
        expect(view.budget).toMatchObject({ consumedRuns: 2, inFlight: 0 })
        expect(observed).toEqual([])
        expect(decisions.size).toBe(0)
        expect(read(input)).toBe(raw)
        expect(existsSync(join(workspace, script))).toBe(false)
        expect(existsSync(join(workspace, output))).toBe(false)
        expect(selectCollaborationOutcome(view).artifacts).toEqual([])
        return
      }
      expect(team.tasks.map(t => t.id), detail).toEqual(['plan_1', 'plan_2', 'plan_3', 'plan_2_r1', 'plan_3_r1'])
      expect(team.tasks.map(t => t.receipt?.state), detail).toEqual(['accepted', 'accepted', 'blocked', 'accepted', 'accepted'])
      expect(team.approvedPlan).toMatchObject({
        owner: parent, planId: plan.planId, externalInputs: [{ path: input, sha256: hash(raw) }],
        reviewCycle: { checkTaskId: 'plan_1', analyzeTaskId: 'plan_2', reviewTaskId: 'plan_3', maxRevisions: 1 },
      })
      expect(team.tasks[0]!.receipt?.result).toMatchObject({
        summary: expect.stringContaining('1 行缺失'),
        data: { kind: 'data-summary', rows: 3, columns: [{ name: 'biomass' }] },
      })
      expect(team.tasks[3]!.dependencies).toEqual(['plan_1'])
      expect(team.tasks[4]!.dependencies).toEqual(['plan_2_r1'])
      expect(team.tasks[3]!.assignee).toBe(team.tasks[1]!.assignee)
      expect(team.tasks[4]!.assignee).toBe(team.tasks[2]!.assignee)
      expect(view.budget).toMatchObject({ consumedRuns: 5, inFlight: 0 })
      expect(view.budget!.reviewReservations?.map(r => r.phase)).toEqual(['consumed', 'consumed'])
      expect(read(input)).toBe(raw)
      expect(observed).toHaveLength(2)
      for (const [index, t] of [team.tasks[1]!, team.tasks[3]!].entries()) {
        const review = team.tasks[index * 2 + 2]!
        const files = rounds.get(t.id)!
        const row = index === 0 ? '3,10,g/m2' : '2,15,g/m2'
        expect(files[script]).toBe(analysis(language, index === 1))
        expect(files[output]).toBe('n,mean,unit\n' + row + '\n')
        expect(observed[index]).toContain(row)
        expect(observed[index]).toContain(language === 'R' ? 'R version ' : 'Python ')
        expect(t.trace?.records).toContainEqual(expect.objectContaining({ name: 'bash', status: 'done', execution: 'ran' }))
        expect(t.receipt?.versions?.inputs).toEqual(team.approvedPlan!.externalInputs)
        const generated = t.receipt!.versions!.outputs
        expect(generated).toHaveLength(2)
        for (const version of generated) expect(version.sha256).toBe(hash(files[version.path]!))
        expect(review.receipt!.versions!.inputs).toEqual(generated)
        expect(review.assignee).not.toBe(t.assignee)
        expect(review.contract?.access).toBe('read-only')
        expect(review.trace?.records.map(r => [r.name, r.status, r.path])).toEqual([['read', 'done', script], ['read', 'done', output]])
        expect(review.receipt!.result!.data).toMatchObject({
          kind: 'review', verdict: index ? 'pass' : 'revise', findings: index ? [] : [finding],
        })
      }
      expect(read(output)).toBe('n,mean,unit\n2,15,g/m2\n')
      const outcome = selectCollaborationOutcome(view)
      expect(outcome.state).toBe('accepted')
      expect(outcome.artifacts.map(a => a.version)).toEqual(team.tasks[3]!.receipt!.versions!.outputs)
      expect(outcome.artifacts.every(a => a.scope === 'final' && a.taskId === 'plan_2_r1')).toBe(true)
      // Replaying the approved action must not launch another script.
      await runtime.answerPlan(parent, plan.planId, 'execute')
      expect(runtime.runOverview(parent)?.budget?.consumedRuns).toBe(5)
      expect(runtime.hasActiveChildren()).toBe(false)
      expect([...decisions]).toEqual([['plan_3', 'revise'], ['plan_3_r1', 'pass']])
      runtime.write(parent, '请说明本次修正')
      await runtime.waitForIdle(parent)
      expect(followups).toHaveLength(1)
      expect(followups[0]).toContain(finding)
      expect(followups[0]).toContain('"final":true')
      expect(followups[0]).toContain('"mean":15')
      expect(followups[0]).toContain(hash(read(output)))
      expect(followups[0]).not.toContain(hash(rounds.get('plan_2')![output]!))
      if (evidence) {
        const dir = join(evidence, language)
        for (const [id, files] of rounds) {
          mkdirSync(join(dir, id, 'results'), { recursive: true })
          writeFileSync(join(dir, id, input), raw)
          for (const [path, contents] of Object.entries(files)) writeFileSync(join(dir, id, path), contents)
        }
        writeFileSync(join(dir, 'receipts.json'), JSON.stringify({
          inference: 'deterministic localhost fixture', language, command, observed, plan, followups,
          budget: view.budget, binding: team.approvedPlan, outcome,
          tasks: team.tasks.map(({id, status, assignee, receipt, trace}) => ({id, status, assignee, receipt, trace})),
        }, null, 2) + '\n')
      }
    } finally {
      await runtime.stop(parent)
      await server.close()
      rmSync(root, { recursive: true, force: true })
    }
  }, 60_000)
}
