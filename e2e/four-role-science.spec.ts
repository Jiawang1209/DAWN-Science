import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Locator } from '@playwright/test'
import { analysis, finding, input, output, pythonInterpreter, raw, task } from '../tests/helpers/four-role-science.js'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'

test.use({ dawnOptions: { gitInit: true, fourRoleScience: true } })

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const record = process.env.DAWN_RECORD_ROLE_FLOW === '1'

/** Sample Electron's actual animation, without manipulating its clock or changing the DOM. */
async function recordSignal(signal: Locator, evidence: string, expected: string[]) {
  const dir = join(evidence, 'live-frames')
  mkdirSync(dir, { recursive: true })
  const page = signal.page()
  await signal.scrollIntoViewIfNeeded()
  await expect(signal).toBeInViewport({ ratio: 0.99 })
  const box = await signal.boundingBox()
  if (!box) throw Error('Signal panel missing')
  // Keep a fixed crop and even dimensions for H.264 encoding.
  const clip = {
    x: Math.round(box.x), y: Math.round(box.y),
    width: 2 * Math.floor(box.width / 2), height: 2 * Math.floor(box.height / 2),
  }
  const frames: { frame: number; elapsedMs: number; step: number; kind: string; mode: string }[] = []
  await signal.getByRole('button', { name: '回放交接', exact: true }).click()
  await page.mouse.move(1, 1)
  const start = performance.now()
  while (performance.now() - start < 35_000) {
    const { mode, step, kind } = await signal.evaluate(el => ({
      mode: el.getAttribute('data-mode')!, step: Number(el.getAttribute('data-step')), kind: el.getAttribute('data-kind')!,
    }))
    const frame = frames.length + 1
    frames.push({ frame, elapsedMs: Math.round(performance.now() - start), mode, step, kind })
    await page.screenshot({ clip, scale: 'css', type: 'png', path: join(dir, 'frame-' + String(frame).padStart(4, '0') + '.png') })
    if (mode === 'ended') break
    const remaining = start + 100 * frame - performance.now()
    if (remaining > 0) await delay(remaining)
  }
  const durationMs = Math.round(performance.now() - start)
  writeFileSync(join(dir, 'recording.json'), JSON.stringify({
    targetFps: 10, durationMs, clip, count: frames.length, frames,
  }, null, 2) + '\n')
  expect(frames.at(-1)).toMatchObject({ mode: 'ended', step: expected.length })
  const seen = new Map(frames.map(f => [f.step, f.kind]))
  expect([...seen]).toEqual(expected.map((kind, i) => [i + 1, kind]))
}

test('a Python correction and re-review open in the Team panel of the same conversation', async ({ dawn }) => {
  const { page, workspace } = dawn
  const evidence = process.env.DAWN_FOUR_ROLE_EVIDENCE_DIR
  if (record) {
    test.setTimeout(110_000)
    expect(evidence, 'Recording requires DAWN_FOUR_ROLE_EVIDENCE_DIR').toBeTruthy()
  }
  const { executable, script } = pythonInterpreter
  const available = spawnSync(executable, ['--version'], { timeout: 5000 }).status === 0
  test.skip(!available && !evidence, 'Requires a local Python interpreter')
  expect(available, `Evidence requires a working ${executable}`).toBe(true)
  const screenshot = async (name: string) => {
    if (!evidence) return
    const dir = join(evidence, 'desktop')
    mkdirSync(dir, { recursive: true })
    await page.screenshot({ path: join(dir, name + '.png') })
  }
  writeFileSync(join(workspace, input), raw)
  await dawn.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 1000))
  await 在项目里开会话(page)
  await 进坞(page, '团队')
  const auto = page.getByRole('region', { name: '自动安排', exact: true })
  await auto.getByRole('checkbox', { name: '四角色科研协作', exact: true }).check()
  await auto.getByRole('textbox', { name: '任务目标', exact: true }).fill(task)
  const roles = auto.locator('details').filter({hasText:'四个角色如何分工'})
  await roles.locator('summary').click()
  for (const role of ['Orchestrator', 'Planner', 'Worker', 'Reviewer']) await expect(roles).toContainText(role)
  await roles.scrollIntoViewIfNeeded()
  await screenshot('00-team-roles')
  await roles.locator('summary').click()
  await auto.getByRole('button', { name: '生成安排', exact: true }).click()
  await expect(auto.getByRole('status', { name: '任务块数', exact: true })).toHaveText('3 个任务块')

  const card = page.locator('main.main .plan-card')
  await expect(card.locator('.arrangement-planner summary')).toContainText('Planner')
  const limit = card.getByRole('combobox', { name: '自动返工上限', exact: true })
  await expect(limit).toHaveValue('1')
  await limit.selectOption('0')
  await expect(card.locator('.arrangement-review-policy')).toContainText('停下等待你处理')
  await limit.selectOption('2')
  await expect(limit).toHaveValue('2')
  await limit.selectOption('1')
  await screenshot('01-approval')
  expect(existsSync(join(workspace, script))).toBe(false)
  await card.getByRole('button', { name: '照这个做', exact: true }).click()
  await expect(card).toHaveAttribute('data-status', 'approved')
  await expect(card.locator('.arrangement-review-policy')).toContainText('允许自动返工 1 次')
  await expect(limit).toHaveCount(0)

  const outcome = page.getByRole('region', { name: '协作成果', exact: true })
  await expect(outcome).toHaveAttribute('data-outcome', 'accepted', { timeout: 40_000 })
  await expect(outcome.locator('.review-cycle-progress')).toContainText('返工 1/1 次')
  await outcome.locator('.collaboration-outcome-inspection > summary').click()
  const files = outcome.locator('.collaboration-outcome-artifact')
  await expect(files).toHaveCount(2)
  const read = (path: string) => readFileSync(join(workspace, path), 'utf8')
  expect(read(input)).toBe(raw)
  expect(read(script)).toBe(analysis('Python', true))
  expect(read(output)).toBe('n,mean,unit\n2,15,g/m2\n')
  for (const path of [script, output]) {
    const file = files.filter({ hasText: path })
    await expect(file).toContainText('最终成果')
    await expect(file).toContainText(sha256(read(path)).slice(0, 12))
  }

  const summary = page.locator('main.main [data-research-summary]')
  await expect(summary).toHaveCount(1)
  await expect(summary).toContainText('第 1 次复审通过')
  const checklist = page.locator('main.main .session-progress')
  // Delivery folds the checklist to make room for the main conversation summary.
  const heading = checklist.getByRole('button', { name: /协作任务/ })
  await expect(heading).toHaveAttribute('aria-expanded', 'false')
  await heading.click()
  await expect(heading).toHaveAttribute('aria-expanded', 'true')
  // The checklist shows the latest attempt per stage. Discussion preserves all five turns.
  const rows = checklist.locator('li[data-state="completed"]')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(1)).toContainText('修正 1')
  await expect(rows.nth(2)).toContainText('复审 1')
  const activity = checklist.getByRole('button', { name: /智能体讨论/ })
  await expect(activity).toContainText('独立审阅通过，可交付')
  await expect(checklist.locator('.session-discussion-log')).toHaveCount(0)
  const history = page.locator('main.main details').filter({has:page.locator('summary').filter({hasText:'成员执行记录'})}).last()
  await history.locator('summary').click()
  await expect(history.locator('.chip.returned')).toContainText('要求返工')
  await expect(history.locator('.chip-error')).toHaveCount(0)
  await history.locator('summary').click()
  await files.first().scrollIntoViewIfNeeded()
  await screenshot('02-delivery')
  await outcome.locator('.collaboration-outcome-inspection > summary').click()
  const panel = page.getByRole('button', { name: /^面板/ })
  await panel.click()
  await expect(panel).toHaveAttribute('aria-expanded', 'false')
  await expect(activity).toBeInViewport()
  await screenshot('03-session-checklist')
  await activity.click()
  await expect(panel).toHaveAttribute('aria-expanded', 'true')
  const discussion = page.locator('.collaboration-panel .session-discussion')
  await expect(discussion.locator('.session-discussion-log')).toBeVisible()
  await expect(discussion.locator('.session-discussion-context')).toContainText('同一模型分角色')
  await expect(discussion.locator(':scope > summary')).toContainText('智能体讨论')
  const entries = discussion.locator('[data-handoff]')
  const expected = ['plan', 'assign', 'submit', 'assign', 'submit', 'review', 'revise',
    'assign', 'repair', 'review', 'pass', 'deliver']
  await expect(entries).toHaveCount(expected.length)
  expect(await entries.evaluateAll(items => items.map(item => item.getAttribute('data-handoff')))).toEqual(expected)
  const returned = discussion.locator('[data-handoff="revise"]')
  await expect(discussion.locator('[data-handoff="submit"]').last()).toContainText('10 g/m²')
  await expect(discussion.locator('[data-handoff="repair"]')).toContainText('15 g/m²')
  await expect(returned).toContainText(finding)
  await expect(returned).toContainText('Reviewer → Worker 02')
  await expect(discussion.locator('[data-handoff="submit"]').first()).toContainText('Worker 01')
  await expect(discussion.locator('[data-handoff="repair"]')).toContainText('Worker 02')
  await expect(returned.getByRole('button', { name: /证据/ })).toBeVisible()
  await returned.evaluate(element => element.scrollIntoView({ block: 'center' }))
  await expect(returned).toBeInViewport()
  await screenshot('04-review-feedback')
  const delivery = discussion.locator('[data-handoff="deliver"]')
  await expect(delivery).toContainText(script)
  await expect(delivery).toContainText(output)
  await delivery.scrollIntoViewIfNeeded()
  await expect(delivery).toBeInViewport()
  await screenshot('05-discussion-delivery')
  if (evidence) {
    const dir = join(evidence, 'desktop')
    writeFileSync(join(dir, 'discussion.txt'), (await discussion.innerText()) + '\n')
    // Capture the actual scrollable log one screen at a time. No changes to layout or content.
    const log = discussion.locator('.session-discussion-log')
    await log.scrollIntoViewIfNeeded()
    const { height, total } = await log.evaluate(el => ({ height: el.clientHeight, total: el.scrollHeight }))
    expect(height).toBeGreaterThan(0)
    const stride = Math.max(1, Math.floor(height * 0.8))
    const screens = 1 + Math.ceil((total - height) / stride)
    for (let i = 0; i < screens; i++) {
      await log.evaluate((el, offset) => { el.scrollTop = offset }, i * stride)
      await discussion.screenshot({ path: join(dir, `discussion-${i + 1}.png`) })
    }
  }
  for (const [kind, corrected] of [['revise', false], ['pass', true]] as const) {
    const versions = discussion.locator(`[data-handoff="${kind}"] .session-discussion-versions`)
    await versions.locator('summary').click()
    await expect(versions.locator('code')).toHaveCount(2)
    await expect(versions).toContainText(sha256(analysis('Python', corrected)))
    await expect(versions).toContainText(sha256(corrected ? read(output) : 'n,mean,unit\n3,10,g/m2\n'))
    await versions.locator('summary').click()
  }
  await page.getByRole('button', { name: '打开编排视图', exact: true }).click()
  const workbench = page.getByRole('dialog', { name: '流程工作台', exact: true })
  await expect(workbench).toBeVisible()
  const signal = workbench.locator('section.role-signal')
  const button = (name: string) => signal.getByRole('button', { name, exact: true })
  const step = async (mode: string, n: number) => {
    await expect(signal).toHaveAttribute('data-mode', mode)
    await expect(signal).toHaveAttribute('data-step', String(n))
    await expect(signal).toHaveAttribute('data-kind', expected[n - 1]!)
  }
  await step('idle', expected.length)
  for (const role of ['Orchestrator', 'Planner', 'Reviewer'])
    await expect(signal.locator(`[data-role="${role}"]`)).toBeVisible()
  const workers = signal.locator('[data-role="Worker"]')
  await expect(workers).toHaveCount(2)
  await expect(workers.nth(0)).toContainText('数据核查')
  await expect(workers.nth(1)).toContainText('统计分析')
  await signal.scrollIntoViewIfNeeded()
  const controlY = await button('回放交接').evaluate(el => el.getBoundingClientRect().top)
  await expect(signal.locator('.signal-current')).toBeInViewport({ ratio: 0.95 })
  await screenshot('07-role-overview')
  const requests = dawn.requests.length
  await button('回放交接').click()
  await step('playing', 1)
  await button('暂停回放').click()
  await step('paused', 1)
  await button('下一步').click()
  await step('paused', 2)
  await button('上一步').click()
  await step('paused', 1)
  for (let n = 2; n <= 6; n++) {
    await button('下一步').click()
    await step('paused', n)
  }
  await button('继续回放').click()
  await page.mouse.move(1, 1)
  await step('playing', 7)
  await expect(workers.nth(1)).toHaveAttribute('data-point','receiver')
  const returnY = await button('暂停回放').evaluate(el => el.getBoundingClientRect().top)
  expect(Math.abs(returnY - controlY)).toBeLessThan(1)
  await expect(workers.nth(0)).toHaveAttribute('data-point','rest')
  await expect(signal.locator('.signal-current')).toContainText(finding)
  await expect(signal.locator('[data-role="Reviewer"] .signal-quote')).toContainText(finding)
  await expect(signal.locator('.signal-prior')).toContainText('10 g/m²')
  if (evidence) {
    // Capture the return pulse mid-flight, while the real animation is still running.
    await delay(600)
    await signal.screenshot({ path: join(evidence, 'desktop', '08-revision-signal.png') })
    await screenshot('09-playing-workbench')
  }
  await button('暂停回放').click()
  await step('paused', 7)
  const nodes = signal.locator('.signal-stage-row')
  await expect(nodes).toHaveCount(7)
  await expect(nodes.nth(3)).toHaveAttribute('aria-current', 'step')
  await expect(nodes.nth(4)).toContainText('Worker 02')
  await expect(signal.locator('[data-edge="return"][data-selected=true]')).toHaveCount(1)
  if (evidence) await signal.screenshot({ path: join(evidence, 'desktop', '10-flow-return.png') })
  await nodes.nth(5).click()
  await step('paused', 11)
  await nodes.nth(3).click()
  await step('paused', 7)
  await signal.locator('.signal-prior').click()
  await step('paused', 5)
  await button('定位最新交接').click()
  await step('idle', expected.length)
  if (record && evidence) {
    await recordSignal(signal, evidence, expected)
    await step('ended', expected.length)
    await signal.screenshot({ path: join(evidence, 'desktop', '11-flow-delivered.png') })
    await button('回放交接').click()
    await step('playing', 1)
    await button('定位最新交接').click()
    await step('idle', expected.length)
  }
  await workbench.getByRole('button', { name: '展开讨论、任务与证据' }).click()
  await expect(workbench.locator('.session-discussion')).toBeVisible()
  await workbench.getByRole('button', { name: '收起讨论、任务与证据' }).click()
  await expect(workbench.locator('.session-discussion')).toHaveCount(0)
  expect(dawn.requests).toHaveLength(requests)
  expect(read(output)).toBe('n,mean,unit\n2,15,g/m2\n')
})
