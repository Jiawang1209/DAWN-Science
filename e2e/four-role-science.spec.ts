import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { analysis, finding, input, output, pythonInterpreter, raw, task } from '../tests/helpers/four-role-science.js'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'

test.use({ dawnOptions: { gitInit: true, fourRoleScience: true } })

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

test('a Python correction and re-review open in the Team panel of the same conversation', async ({ dawn }) => {
  const { page, workspace } = dawn
  const evidence = process.env.DAWN_FOUR_ROLE_EVIDENCE_DIR
  const { executable, script } = pythonInterpreter
  const available = spawnSync(executable, ['--version'], { timeout: 5000 }).status === 0
  test.skip(!available && !evidence, 'Requires a local Python interpreter')
  expect(available, `Evidence requires a working ${executable}`).toBe(true)
  const screenshot = async (name: string) => {
    if (!evidence) return
    const dir = join(evidence, 'desktop')
    mkdirSync(dir, { recursive: true })
    await page.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' })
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

  const checklist = page.locator('main.main .session-progress')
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
      await discussion.screenshot({ path: join(dir, `discussion-${i + 1}.png`), animations: 'disabled' })
    }
  }
  for (const [kind, corrected] of [['revise', false], ['pass', true]] as const) {
    const versions = discussion.locator(`[data-handoff="${kind}"] .session-discussion-versions`)
    await versions.locator('summary').click()
    await expect(versions.locator('code')).toHaveCount(2)
    await expect(versions).toContainText(sha256(analysis('Python', corrected)))
    await expect(versions).toContainText(sha256(corrected ? read(output) : 'n,mean,unit\n3,10,g/m2\n'))
  }
})
