import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, 在项目里开会话, 进设置 } from './fixtures.js'

test('welcome slash menu creates the goal on the first message', async ({ dawn }) => {
  const { page } = dawn
  const input = page.locator('.welcome .composer-field')
  await input.fill('/goa')
  await page.getByRole('option', { name: /持续目标/ }).click()
  await expect(input).toHaveValue('/goal ')
  await input.fill('/goal 演示持续目标')
  await input.press('Enter')
  await expect(page.locator('.goal-strip')).toContainText('目标受阻')
  await expect(page.locator('.progress-strip li')).toHaveCount(6)
  const gap = await page.locator('.session-progress').evaluate((dock) => {
    const [tasks, goal] = dock.children
    return goal!.getBoundingClientRect().top - tasks!.getBoundingClientRect().bottom
  })
  expect(gap).toBeGreaterThan(0)
  expect(gap).toBeLessThanOrEqual(8)
})

function offeredTools(requests: unknown[]) {
  return requests.map(r => (r as {body:{ tools?: { function?: { name: string } }[] }})
    .body.tools?.map(t => t.function?.name) ?? [])
}

// Only the model is scripted. These tool calls must reach the live session
// through the same declarations and execution checks as a real response.
for (const text of [
  '① 队列崩溃恢复；② 深色表格 hover；③ 大库导出性能；④ Work ID 稳定化；⑤ 前端轮询缓存。\n逐项进行修复',
  '请接手这个项目，把还没解决的缺陷都处理好，测试通过再交付给我。',
  'Take this project through the remaining fixes and verification until it is ready to hand over.',
]) {
  test.describe(text.slice(0,20), () => {
    const objective = '修复遗留问题并通过回归验证'
    const steps = ['检查队列', '调整表格', '优化导出', '稳定编号', '核对缓存']
    test.use({ dawnOptions: { toolCall: [
      { toolName: 'create_goal', args: { objective } },
      { toolName: 'todo_write', args: { todos: steps.map(content => ({ content, status: 'pending' })) } },
      { toolName: 'report_goal', args: { action: 'blocked', note: '请提供项目目录' } },
    ] } })
    test('the model can create a goal from a direct request without /goal', async ({ dawn }) => {
      const { page } = dawn
      const input = page.locator('.welcome textarea.composer-field')
      await input.fill(text)
      await input.press('Enter')
      await expect(page.locator('.goal-strip')).toContainText('请提供项目目录')
      await expect(page.locator('.goal-text')).toHaveText(objective)
      await expect(page.locator('.progress-strip li')).toHaveText(steps)
      await expect(page.locator('main.main .turns')).not.toContainText('/goal')
      const tools = offeredTools(dawn.requests)
      expect(tools.some(names => names.includes('create_goal') && !names.includes('report_goal'))).toBe(true)
      expect(tools.some(names => names.includes('report_goal') && !names.includes('create_goal'))).toBe(true)
    })
  })
}

test.describe('waiting outside a goal round', () => {
  const duringTask = '继续推进第 2 轮'
  test.use({ dawnOptions: { toolCall: [
    { toolName:'read', args:{path:'input.csv'} },
    { toolName:'create_goal', args:{objective:'核对复测数据'} },
    { toolName:'report_goal', args:{action:'continue',note:'等待复测文件',wait_for_file:'late.csv'} },
    { duringTask, toolName:'report_goal', args:{action:'complete',note:'已复核'} },
  ] } })
  test('investigation retains goal authority and file arrival wakes the idle session', async ({dawn}) => {
    const {page, workspace} = dawn
    writeFileSync(join(workspace,'input.csv'), 'n\\n1')
    await 在项目里开会话(page)
    const input = page.locator('main.main textarea.composer-field')
    await input.fill('按文件里的口径核对数据，复测到齐后验收交付。')
    await input.press('Enter')
    await expect(page.locator('.goal-strip')).toContainText('等待复测文件')
    await expect(page.locator('main.main .turns')).not.toContainText('自动继续目标')
    expect(offeredTools(dawn.requests).filter(names=>names.includes('create_goal'))).toHaveLength(2)
    writeFileSync(join(workspace,'late.csv'), 'n\\n2')
    await expect(page.locator('main.main .turns').getByText('自动继续目标 · 核对复测数据', {exact:true})).toHaveCount(1)
    await expect(page.locator('.goal-strip')).toHaveCount(0)
  })
})

test.describe('natural continuation', () => {
  const content = '独立复核结果'
  const duringTask = '继续推进第 2 轮'
  test.use({ dawnOptions: { toolCall: [
    { toolName: 'create_goal', args: { objective: '清洗并复核所有数据' } },
    { toolName: 'todo_write', args: { todos: [{ content, status: 'pending' }] } },
    { duringTask, toolName: 'todo_write', args: { todos: [{ content, status: 'completed' }] } },
    { duringTask, toolName: 'report_goal', args: { action: 'complete', note: '验算一致' } },
  ] } })
  test('idle advances a still-active goal without an explicit continue call', async ({ dawn }) => {
    const { page } = dawn
    const input = page.locator('.welcome textarea.composer-field')
    await input.fill('把这批数据清洗好，复核后交付。')
    await input.press('Enter')
    await expect(page.locator('.progress-heading')).toContainText('1 已完成')
    await expect(page.locator('.goal-strip')).toHaveCount(0)
    await expect(page.locator('main.main .turns').getByText('自动继续目标 · 清洗并复核所有数据', { exact: true })).toHaveCount(1)
    expect(offeredTools(dawn.requests).filter(names => names.includes('create_goal'))).toHaveLength(1)
  })
})

test.describe('discussion authority', () => {
  test.use({ dawnOptions: { toolCall: {toolName:'create_goal', args:{objective:'错误的目标'}} } })
  test('discussion mode rejects an unsolicited model call even if it guesses the tool name', async ({dawn}) => {
    const {page} = dawn
    const input = page.locator('.welcome textarea.composer-field')
    await input.fill('先只讨论，不要执行。请解释下面的示例：“把软件修好并交付。”')
    await input.press('Enter')
    await expect(page.locator('main.main .turns')).toContainText('假模型已应答')
    expect(offeredTools(dawn.requests).flat()).not.toContain('create_goal')
    await expect(page.locator('.session-progress')).toHaveCount(0)
  })
})

test('numbering and imperative wording alone do not start a goal', async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const input = page.locator('main.main textarea.composer-field')
  await input.fill('① 样方；② 重复编号。逐项进行修复')
  await input.press('Enter')
  await expect(page.locator('main.main .turns')).toContainText('假模型已应答')
  await expect(page.locator('.goal-strip')).toHaveCount(0)
})

for (const explicit of [true, false]) test.describe(explicit ? 'explicit goal' : 'model-created goal', () => {
  if (!explicit) test.use({ dawnOptions: { toolCall: [
    { toolName: 'create_goal', args: { objective: '演示十轮目标' } },
    { toolName: 'todo_write', args: { todos: Array.from({length:10}, (_,i) =>
      ({content:'核对第 '+(i+1)+' 组数据', status:i === 0 ? 'completed' : 'pending'})) } },
    { toolName: 'report_goal', args: { action: 'continue', note: '已完成第一组，继续核对' } },
  ] } })
  test('continues past five rounds and clears on completion', async ({ dawn }) => {
    const { page } = dawn
    await 在项目里开会话(page)
    const input = page.locator('main.main textarea.composer-field')
    await input.fill(explicit ? '/goal 演示十轮目标' : '把这批数据全部核对好，直到十组都检查完再汇总。')
    await input.press('Enter')
    await expect(page.locator('.progress-heading')).toContainText('10 已完成', { timeout: 30000 })
    await expect(page.locator('.goal-strip')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^第 \d+ 轮：自动继续目标/ })).toHaveCount(9)
    await expect(page.locator('.progress-strip li')).toHaveCount(10)
    await input.fill('你好')
    await input.press('Enter')
    await expect(page.locator('.session-progress')).toHaveCount(0)
  })
})

test.describe('session dock', () => {
  test.use({ dawnOptions: { firstChunkDelayMs: 900 } })
  test('dark checklist collapses independently and keeps the active task visible', async ({ dawn }, info) => {
    const { page } = dawn
    await 进设置(page, '外观')
    await page.getByRole('radio', { name: '暗色', exact: true }).click()
    await expect(page.locator('html')).toHaveClass(/dawn-dark/)
    await page.getByRole('button', { name: '返回', exact: true }).click()
    await 在项目里开会话(page)
    const input = page.locator('main.main .composer-field')
    await input.fill('/goal 演示持续目标，核对样方数据并导出报告')
    await input.press('Enter')
    const heading = page.locator('.progress-heading')
    await expect(heading).toContainText('1 进行中')
    const conversation = page.locator('main.main .conversation')
    await page.mouse.move(750, 100)
    await conversation.screenshot({ path: info.outputPath('dark.png'), scale: 'css' })
    await heading.click()
    await page.mouse.move(750, 100)
    await expect(heading.locator('.progress-current')).toHaveText('核对字段和单位')
    await expect(page.locator('.progress-strip ul')).toBeHidden()
    await expect(page.locator('.goal-strip')).toBeInViewport({ ratio: 1 })
    await conversation.screenshot({ path: info.outputPath('collapsed.png'), scale: 'css' })
    await heading.click()
    await expect(page.locator('.goal-strip')).toContainText('目标受阻')
    await page.mouse.move(750, 100)
    await conversation.screenshot({ path: info.outputPath('blocked.png'), scale: 'css' })
  })
  test('ordinary checklist and explicit stop in narrow layout', async ({ dawn }, info) => {
    const { page, app } = dawn
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(900, 650))
    await 在项目里开会话(page)
    await page.mouse.move(720, 100)
    const input = page.locator('main.main .composer-field')
    await input.fill('演示任务清单')
    await input.press('Enter')
    await expect(page.locator('.progress-heading')).toContainText('1 进行中')
    await expect(page.locator('.goal-strip')).toHaveCount(0)
    await expect(page.locator('.progress-heading')).toContainText('1 未完成')
    await input.fill('/goal 演示十轮目标，核对所有数据，逐项复查汇总结果和输出文件')
    await input.press('Enter')
    await expect(page.locator('.progress-heading')).toContainText('1 已完成')
    await expect(input).toBeInViewport()
    const send = page.locator('main.main .composer-card .send-btn')
    await expect(send).toBeInViewport({ ratio: 1 })
    expect(
      await send.evaluate(
        (el) => el.getBoundingClientRect().bottom <= el.closest('.conversation')!.getBoundingClientRect().bottom,
      ),
    ).toBe(true)
    await expect(page.locator('main.main .turns .brain-circuit-icon').last()).toBeInViewport()
    expect(await page.locator('.session-progress').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.locator('main.main .conversation').screenshot({ path: info.outputPath('narrow.png'), scale: 'css' })
    await page.getByRole('button', { name: '停止', exact: true }).click()
    await expect(page.locator('.goal-strip')).toContainText('目标已暂停')
    await expect(page.locator('.progress-heading')).toContainText('1 未完成')
    await expect(page.getByRole('button', { name: /^第 \d+ 轮：自动继续目标/ })).toHaveCount(0)
  })
  test('existing composer stays available, pause, edit, resume and clear', async ({ dawn }, info) => {
    const { page } = dawn
    await 在项目里开会话(page)
    const input = page.locator('main.main .composer-field')
    const card = page.locator('main.main .composer-card')
    const before = await card.boundingBox()
    await page.mouse.move(750, 100)
    await input.fill('/goal 演示持续目标，核对样方数据并导出报告')
    await input.press('Enter')
    await expect(page.locator('.progress-heading')).toContainText('1 进行中')
    await expect(page.locator('.brain-circuit-icon').first()).toBeVisible()
    await page.locator('main.main .conversation').screenshot({ path: info.outputPath('running.png'), scale: 'css' })
    await page.locator('main.main .composer').screenshot({ path: info.outputPath('composer.png'), scale: 'css' })
    await page.getByRole('button', { name: '暂停自动继续' }).click()
    await expect(page.locator('.goal-strip')).toContainText('目标已暂停')
    await input.fill('保留这份草稿')
    await page.locator('.progress-heading').click()
    await expect(page.locator('.progress-strip ul')).toBeHidden()
    await page.getByRole('button', { name: '调整目标' }).click()
    await page.getByLabel('目标内容').fill('演示持续目标，复核单位')
    await page.getByRole('button', { name: '更新目标' }).click()
    await expect(page.locator('.goal-strip')).toContainText('复核单位')
    await expect(input).toHaveValue('保留这份草稿')
    await expect(page.getByRole('button', { name: '恢复目标执行' })).toBeEnabled()
    await page.getByRole('button', { name: '恢复目标执行' }).click()
    await expect(page.locator('.goal-strip')).toContainText('请补充样方数据文件')
    expect((await card.boundingBox())?.width).toBe(before?.width)
    await page.getByRole('button', { name: '清除目标', exact: true }).click()
    await page.getByRole('button', { name: '确认清除', exact: true }).click()
    await expect(page.locator('.goal-strip')).toHaveCount(0)
    await expect(input).toHaveValue('保留这份草稿')
  })
})

test.describe('independent review of an ordinary goal', () => {
  const duringTask = '继续推进第 2 轮'
  const objective = '复核返修演示'
  const done = Array.from({length:10}, (_, i) => ({content:'已核对第 '+(i+1)+' 组',status:'completed'}))
  test.use({ dawnOptions: { toolCall: [
    { toolName:'create_goal', args:{objective} },
    { toolName:'todo_write', args:{todos:done} },
    { toolName:'report_goal', args:{action:'complete',note:'已导出'} },
    { duringTask, toolName:'read', args:{path:'output.csv'} },
    { duringTask, toolName:'todo_write', args:{todos:[{content:'核对行数',status:'completed'}]} },
    { duringTask, toolName:'report_goal', args:{action:'complete',note:'已核对一行数据'} },
  ] } })
  test('reviews without tools, reveals the gap and rechecks before completion', async ({ dawn }) => {
    const { page, workspace } = dawn
    writeFileSync(join(workspace,'output.csv'),'value\n43')
    await 在项目里开会话(page)
    // The deterministic provider may answer before the next Playwright poll.
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const row = document.querySelector('.progress-strip li[data-state="pending"]')
        if (!row?.textContent?.includes('缺少导出行数核对')) return
        const box = row.parentElement!.getBoundingClientRect()
        const item = row.getBoundingClientRect()
        if (item.top >= box.top - 1 && item.bottom <= box.bottom + 1 && item.height > 0) {
          document.body.dataset.repairVisible = 'yes'
          observer.disconnect()
        }
      })
      observer.observe(document.body, {childList:true,subtree:true})
    })
    const input = page.locator('main.main textarea.composer-field')
    await input.fill('导出并核查结果')
    await input.press('Enter')
    await expect(page.locator('main.main .turns').getByText('自动继续目标 · '+objective,{exact:true})).toHaveCount(1)
    await expect(page.locator('.progress-heading')).toContainText('11 已完成')
    await expect(page.locator('.goal-strip')).toHaveCount(0)
    expect(await page.locator('body').getAttribute('data-repair-visible')).toBe('yes')
    const reviews = dawn.requests.filter(r=>JSON.stringify(r).includes('DAWN_GOAL_REVIEW_V1'))
    expect(reviews).toHaveLength(2)
    expect(offeredTools(reviews)).toEqual([[],[]])
    expect(JSON.stringify(reviews[1])).toContain('缺少导出行数核对')
    expect(JSON.stringify(reviews[1])).toContain('43')
  })
})

test.describe('recoverable goal errors', () => {
  const row = (status: string) => ({ toolName: 'todo_write', args: { todos: [{ content:'修复导入', status }] } })
  const report = (note: string) => ({toolName:'report_goal', args:{action:'complete',note}})
  test.use({dawnOptions: {toolCall:[
    {toolName:'bash',args:{command:'exit 1'}},
    {toolName:'create_goal',args:{objective:'修复导入并检查'}},
    row('in_progress'),
    {toolName:'write', args:{path:'result.txt',content:'ready'}},
    report('长'.repeat(8001)),
    report('过早申请'),
    {toolName:'read',args:{path:'result.txt'}},
    row('completed'),
    report('已检查'.repeat(400)),
  ]}})
  test('retains human authority, reminds stale progress and accepts a corrected report', async ({dawn})=>{
    const {page}=dawn
    await 在项目里开会话(page)
    const input=page.locator('main.main textarea.composer-field')
    await input.fill('请全面修复数据导入，写入结果并检查。')
    await input.press('Enter')
    await expect(page.locator('.progress-heading')).toContainText('1 已完成')
    await expect(page.locator('.goal-strip')).toHaveCount(0)
    expect(offeredTools(dawn.requests).filter(names=>names.includes('create_goal'))).toHaveLength(2)
    const requests = dawn.requests.map(r=>JSON.stringify(r))
    expect(requests.some(r=>r.includes('先核对进度'))).toBe(true)
    expect(requests.some(r=>r.includes('仍有未完成任务'))).toBe(true)
    expect(requests.filter(r=>r.includes('DAWN_GOAL_REVIEW_V1'))).toHaveLength(1)
  })
})
