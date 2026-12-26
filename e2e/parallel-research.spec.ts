import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Locator } from '@playwright/test'
import { selectCollaborationOutcome } from '../src/protocol/collaboration-outcome.js'
import { sameFileVersions } from '../src/protocol/file-versions.js'
import type { RunOverview } from '../src/protocol/run-overview.js'
import { analysis, finding, interpreterResults, parallelTask, samples } from '../tests/helpers/four-role-science.js'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'

test.use({ dawnOptions: { gitInit: true, parallelResearch: true } })

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const evidence = process.env.DAWN_RESEARCH_EVIDENCE_DIR

async function movingChecks(network: Locator, checks: string[]) {
  const sample = () => network.locator('[data-running-task] .research-pulse').evaluateAll(paths =>
    Object.fromEntries(paths.map(path => [path.closest('[data-running-task]')!.getAttribute('data-running-task')!,
      getComputedStyle(path).strokeDashoffset])))
  const before = await sample()
  expect(Object.keys(before).sort()).toEqual([...checks].sort())
  await expect.poll(async () => {
    const after = await sample()
    return checks.every(id => after[id] && after[id] !== before[id])
  }, { timeout: 1500, intervals: [100, 150] }).toBe(true)
}

/** Sample only the real workbench. Clicking a task must not stop either running lane. */
async function recordNetwork(network: Locator, dir: string, stop: AbortSignal) {
  const framesDir = join(dir, 'frames')
  mkdirSync(framesDir, { recursive: true })
  const box = await network.boundingBox()
  if (!box) throw Error('Research network missing')
  const clip = { x: Math.round(box.x), y: Math.round(box.y),
    width: 2 * Math.floor(box.width / 2), height: 2 * Math.floor(box.height / 2) }
  const frames: Array<{ frame: number; elapsedMs: number; running: (string | null)[]; focus: string | null | undefined }> = []
  const start = performance.now()
  while (!stop.aborted && performance.now() - start < 60_000) {
    const state = await network.page().evaluate(() => {
      const root = document.querySelector('.research-network')
      if (!root) return { running: [], focus: null }
      return {
      running: [...root.querySelectorAll('[data-running-task]')].map(el => el.getAttribute('data-running-task')),
      focus: root.querySelector('.research-inspector')?.getAttribute('data-focus-task'),
      }
    })
    const frame = frames.length + 1
    frames.push({ frame, elapsedMs: Math.round(performance.now() - start), ...state })
    await network.page().screenshot({ clip, scale: 'css', type: 'jpeg', quality: 94,
      path: join(framesDir, 'frame-' + String(frame).padStart(4, '0') + '.jpg') })
    const remaining = start + 100 * frame - performance.now()
    if (remaining > 0) await delay(remaining)
  }
  writeFileSync(join(framesDir, 'recording.json'), JSON.stringify({
    clip, count: frames.length, targetFps: 10, durationMs: Math.round(performance.now() - start), frames,
  }, null, 2) + '\n')
}

test('two live research streams execute Python and R, repair only A and jointly deliver', async ({ dawn }) => {
  test.setTimeout(125_000)
  const { page, workspace } = dawn
  const screenshot = async (name: string) => {
    if (!evidence) return
    mkdirSync(evidence, { recursive: true })
    await page.screenshot({ path: join(evidence, name + '.png') })
  }
  for (const plot of samples) {
    const available = spawnSync(plot.executable, ['--version'], { timeout: 5000 }).status === 0
    test.skip(!available && !evidence, 'Requires local Python and Rscript')
    expect(available, 'Interpreter required for evidence: ' + plot.executable).toBe(true)
    writeFileSync(join(workspace, plot.input), plot.raw)
  }
  await dawn.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1520, 1000))
  await 在项目里开会话(page)
  await 进坞(page, '团队')
  const sessionId = await page.evaluate(async () => {
    const response = await window.dawn!.invoke('listTasks', {})
    if (!response.ok) throw Error(response.error?.message)
    return (response.data as { sessionId: string }[])[0]!.sessionId
  })
  const snapshot = () => page.evaluate(async id => {
    const response = await window.dawn!.invoke('getRunOverview', { sessionId: id })
    if (!response.ok) throw Error(response.error?.message)
    return response.data as RunOverview
  }, sessionId)
  const auto = page.getByRole('region', { name: '自动安排', exact: true })
  await auto.getByRole('checkbox', { name: '四角色科研协作', exact: true }).check()
  await auto.getByRole('textbox', { name: '任务目标', exact: true }).fill(parallelTask)
  await auto.getByRole('button', { name: '生成安排', exact: true }).click()
  await page.getByRole('button', { name: '打开编排视图', exact: true }).click()
  const workbench = page.getByRole('dialog', { name: '流程工作台', exact: true })
  const network = workbench.locator('.research-network')
  await expect(network).toHaveAttribute('data-preparing', 'planning')
  await expect(network.locator('[data-running-task="planner"]')).toHaveCount(1)
  await expect(network.locator('[data-branch]')).toHaveCount(0)
  await network.scrollIntoViewIfNeeded()
  await expect(network).toBeInViewport({ ratio: 0.99 })
  const inspector = network.locator('.research-inspector')
  const followDiscussion = async () => {
    await inspector.getByRole('button', { name: '完整讨论' }).click()
    await expect(inspector).not.toHaveAttribute('data-focus-task', /.+/)
  }
  let cycle: NonNullable<NonNullable<NonNullable<RunOverview['team']>['approvedPlan']>['reviewCycle']>
  let other: NonNullable<typeof cycle.additional>[number]
  const stop = new AbortController()
  const recording = evidence ? recordNetwork(network, evidence, stop.signal).catch(error => error) : undefined
  let final: RunOverview
  try {
    await movingChecks(network, ['planner'])
    await screenshot('00-planning')
    await expect(network).toHaveAttribute('data-preparing', 'proposed', { timeout: 20_000 })
    await expect(network.locator('[data-branch]')).toHaveCount(2)
    await expect(network.locator('[data-running-task]')).toHaveCount(0)
    await network.locator('button[data-kind="analysis"]').last().click()
    await expect(inspector).toContainText(samples[1].output)
    await page.mouse.move(1, 1)
    await screenshot('01-parallel-plan')
    if (evidence) await delay(1000)
    await network.getByRole('button', { name: '核对并批准方案', exact: true }).click()
    const card = inspector.locator('.plan-card')
    await expect(card.getByRole('status', { name: '任务块数', exact: true })).toHaveText('6 个任务块')
    await expect(card.locator('.arrangement-planner summary')).toContainText('Planner')
    await expect(card.getByRole('combobox', { name: '自动返工上限', exact: true })).toHaveValue('1')
    await screenshot('01-approve')
    if (evidence) await delay(700)
    await card.getByRole('button', { name: '照这个做', exact: true }).click()
    await expect.poll(async () => (await snapshot()).team?.tasks.filter(t => t.status === 'in_progress').length,
      { timeout: 10_000, intervals: [100, 200] }).toBe(2)
    const admitted = await snapshot()
    cycle = admitted.team!.approvedPlan!.reviewCycle!
    other = cycle.additional![0]!
    const checks = [cycle.checkTaskId, other.checkTaskId]
    expect(admitted.team?.tasks.filter(t => t.status === 'in_progress').map(t => t.id).sort()).toEqual([...checks].sort())
    expect(admitted.team?.tasks).toHaveLength(6)
    expect(cycle.maxRevisions).toBe(1)
    expect(selectCollaborationOutcome(admitted).state).toBe('active')
    await expect(network.locator('[data-running-task]')).toHaveCount(2)
    await network.scrollIntoViewIfNeeded()
    await expect(network).toBeInViewport({ ratio: 0.99 })
    await movingChecks(network, checks)
    for (const id of ['plan', 'dispatch']) {
      await network.locator('button[data-research-id="' + id + '"]').click()
      await page.mouse.move(1, 1)
      await expect(inspector).toHaveAttribute('data-focus-task', id)
      await movingChecks(network, checks)
      if (evidence) await delay(650)
    }
    for (const [i, id] of checks.entries()) {
      await network.locator('button[data-research-id="' + id + '"]').click()
      await page.mouse.move(1, 1)
      await expect(inspector).toHaveAttribute('data-focus-task', id)
      await movingChecks(network, checks)
      await screenshot(i === 0 ? '02-active-a' : '03-active-b')
      if (evidence) await delay(600)
    }
    await followDiscussion()
    const fixId = cycle.analyzeTaskId + '_r1'
    await expect(network.locator('[data-running-task="' + fixId + '"]')).toBeVisible({ timeout: 40_000 })
    expect(selectCollaborationOutcome(await snapshot()).state).toBe('active')
    await expect(network.locator('.research-summary')).toHaveCount(0)
    await network.locator('button[data-research-id="' + fixId + '"]').click()
    await expect(inspector).toContainText(finding)
    await page.mouse.move(1, 1)
    await screenshot('04-repair-a')
    if (evidence) await delay(1300)
    await followDiscussion()
    await expect.poll(async () => selectCollaborationOutcome(await snapshot()).state,
      { timeout: 30_000 }).toBe('accepted')
    final = await snapshot()
    await expect(network).toHaveAttribute('data-delivered', 'true')
    await expect(network.locator('[data-running-task]')).toHaveCount(0)
    await expect(network.locator('.research-pulse:visible')).toHaveCount(0)
    await expect(network.locator('[data-summary-task]')).toHaveCount(2)
    for (const [i, id] of [fixId, other.analyzeTaskId].entries()) {
      const result = network.locator('[data-summary-task="' + id + '"]')
      await expect(result).toContainText('mean = ' + samples[i]!.expectedMean)
      await expect(result).toContainText('n = ' + samples[i]!.expectedN)
    }
    await expect(network.locator('.research-arrival')).toHaveCount(0)
    await page.mouse.move(1, 1)
    await screenshot('05-joint-delivery')
    if (evidence) {
      await network.screenshot({ path: join(evidence, '06-network.png') })
      await delay(1650)
    }
  } finally {
    stop.abort()
    const error = await recording
    if (error) throw error
  }

  const team = final.team!
  const outcome = selectCollaborationOutcome(final)
  const byId = (id: string) => team.tasks.find(task => task.id === id)!
  const original = byId(cycle.analyzeTaskId)
  const returned = byId(cycle.reviewTaskId)
  const fix = byId(cycle.analyzeTaskId + '_r1')
  const repeat = byId(cycle.reviewTaskId + '_r1')
  expect(team.tasks).toHaveLength(8)
  expect(team.tasks.every(task => task.attempt === 1)).toBe(true)
  expect(final.budget).toMatchObject({ consumedRuns: 8, inFlight: 0 })
  expect(returned.receipt?.result?.data).toMatchObject({ verdict: 'revise', findings: [finding] })
  expect(original.receipt?.result?.data).toMatchObject({ sampleCount: 3, metrics: { mean: 10 } })
  expect(sameFileVersions(returned.receipt!.versions!.inputs, original.receipt!.versions!.outputs)).toBe(true)
  expect(original.receipt!.versions!.outputs).toContainEqual(expect.objectContaining({
    path: samples[0].output, sha256: sha256('n,mean,unit\n3,10,g/m2\n'),
  }))
  expect(fix.assignee).toBe(original.assignee)
  expect(repeat.assignee).toBe(returned.assignee)
  expect(fix.dependencies).toEqual([cycle.checkTaskId])
  expect(repeat.dependencies).toEqual([fix.id])
  expect(outcome).toMatchObject({ state: 'accepted', acceptanceScope: 'final' })
  expect(outcome.artifacts).toHaveLength(4)
  const read = (path: string) => readFileSync(join(workspace, path), 'utf8')
  for (const [i, plot] of samples.entries()) {
    const worker = i === 0 ? fix : byId(other.analyzeTaskId)
    const review = i === 0 ? repeat : byId(other.reviewTaskId)
    expect(review.assignee).not.toBe(worker.assignee)
    expect(review.receipt?.result?.data).toMatchObject({ verdict: 'pass' })
    // The desktop ledger assigns a separate observationId to each read of the same bytes.
    expect(sameFileVersions(review.receipt!.versions!.inputs, worker.receipt!.versions!.outputs)).toBe(true)
    const execution = worker.trace?.records.find(record => record.name === 'bash' && record.execution === 'ran')
    expect(execution).toBeTruthy()
    expect(worker.receipt?.result?.execution.toolCallIds).toEqual([execution!.toolCallId])
    expect(read(plot.input)).toBe(plot.raw)
    expect(read(plot.script)).toBe(analysis(plot.language, true, plot))
    expect(read(plot.output)).toBe('n,mean,unit\n' + plot.expectedN + ',' + plot.expectedMean + ',g/m2\n')
    for (const path of [plot.script, plot.output]) {
      expect(outcome.artifacts.find(a => a.version.path === path)).toMatchObject({
        scope: 'final', taskId: worker.id, version: { sha256: sha256(read(path)) },
      })
    }
  }
  await page.getByRole('button', { name: '返回 DAWN 对话', exact: true }).click()
  const dockView = page.locator('.research-dock')
  await expect(dockView).toHaveCount(1)
  await expect(dockView).toHaveAttribute('data-delivered', 'true')
  await expect(dockView.locator('[data-running-task]')).toHaveCount(0)
  await dockView.locator('[data-research-id="' + fix.id + '"]').click()
  await expect(dockView.locator('.research-inspector')).toHaveAttribute('data-focus-task', fix.id)
  const summary = page.locator('[data-research-summary]')
  await expect(summary).toHaveCount(1)
  await expect(summary).toBeVisible()
  await expect(summary).toContainText('第 1 次复审通过')
  for (const plot of samples) await expect(summary).toContainText('mean = ' + plot.expectedMean)
  await expect(summary).not.toContainText('mean = 10')
  // Inspect what actually reached the isolated member, including a resumed
  // Worker. The previous attempt's staging details must not carry over.
  const briefs = new Set<string>()
  for (const { body } of dawn.requests as { body: { messages?: { role: string; content?: unknown }[] } }[]) {
    const messages = body.messages ?? []
    const task = JSON.stringify(messages.findLast(m => m.role === 'user')?.content ?? '')
    if (!task.includes('任务契约（范围已冻结）')) continue
    const system = JSON.stringify(messages.filter(m => m.role === 'system'))
    const prepared = system.includes('宿主已准备本轮独立工作目录')
    expect(prepared).toBe(task.includes('workspace-exec'))
    if (!prepared) continue
    const revision = system.includes('可写产物副本')
    expect(revision).toBe(task.includes('修正轮次 1/'))
    expect(system.includes('首次运行。若要求原样复制')).toBe(!revision)
    briefs.add(revision ? 'revision' : 'initial')
  }
  expect(briefs.size).toBe(2)
  const runs = interpreterResults(dawn.requests)
  expect(runs).toHaveLength(3)
  expect(runs.map(run => run.stdout)).toEqual(expect.arrayContaining([
    expect.stringMatching(/^Python .*\n3,10,g\/m2/), expect.stringMatching(/^Python .*\n2,15,g\/m2/),
    expect.stringMatching(/^R version .*\n4,21,g\/m2/),
  ]))
  if (evidence) {
    mkdirSync(join(evidence, 'case', 'results'), { recursive: true })
    for (const plot of samples) for (const path of [plot.input, plot.script, plot.output]) {
      writeFileSync(join(evidence, 'case', path), read(path))
    }
    writeFileSync(join(evidence, 'research.json'), JSON.stringify({
      inference: 'deterministic localhost fixture', interpreters: samples.map(plot => plot.executable),
      runs, binding: team.approvedPlan, outcome, budget: final.budget,
      tasks: team.tasks.map(({id, assignee, receipt, trace}) => ({id, assignee, receipt, trace})),
      events: final.history?.events.filter(e => ['started', 'stage', 'settled'].includes(e.type)),
    }, null, 2) + '\n')
  }
})
