import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { input, raw, task } from '../tests/helpers/four-role-science.js'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'

test.use({ dawnOptions: { gitInit: true, fourRoleScience: true } })

test('selects independent role models in the Team dock and keeps the conversation model', async ({ dawn }, testInfo) => {
  test.skip(process.platform !== 'darwin', 'Worker execution requires the macOS sandbox')
  const { page, workspace } = dawn
  writeFileSync(join(workspace, input), raw)
  await 在项目里开会话(page)
  await 进坞(page, '团队')
  const auto = page.getByRole('region', {name:'自动安排', exact:true})
  await auto.getByRole('checkbox', { name:'四角色科研协作' }).check()
  const picker = auto.locator('.role-model-picker')
  await picker.locator('summary').click()
  const choice = (role:string) => picker.getByRole('combobox', { name:role + ' 模型', exact:true })
  await expect(picker.locator('.role-model-source')).toContainText('deepseek-flash')
  for (const role of ['Orchestrator', 'Planner', 'Worker', 'Reviewer']) await expect(choice(role)).toHaveValue('')
  await picker.locator('summary').press('Tab')
  await expect(choice('Orchestrator')).toBeFocused()
  await expect(picker.locator('.role-model-choice').first()).toHaveCSS('outline-style','solid')
  const id = JSON.stringify(['deepseek', 'deepseek-v4-deep'])
  await choice('Worker').selectOption(id)
  await picker.getByRole('button', { name:'恢复默认' }).click()
  await expect(choice('Worker')).toHaveValue('')
  await choice('Planner').selectOption(id)
  await choice('Reviewer').selectOption(id)
  await expect(picker.locator('summary')).toContainText('2/4')
  await expect(picker.locator('[data-assigned="true"] .role-model-value')).toHaveText(['deepseek-v4-deep', 'deepseek-v4-deep'])
  await expect(picker.locator('[data-assigned="false"] .role-model-value')).toHaveText(['跟随会话', '跟随会话'])
  await picker.evaluate(el => el.scrollIntoView({block:'center'}))
  await page.mouse.move(0, 0)
  expect(await picker.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  await picker.screenshot({path:testInfo.outputPath('role-models.png')})
  await page.locator('.right-dock').screenshot({path:testInfo.outputPath('team-dock.png'), scale:'css'})
  await auto.getByRole('textbox', { name:'任务目标' }).fill(task)
  await auto.getByRole('button', { name:'生成安排' }).click()
  const card = page.locator('main.main .plan-card')
  await expect(card.locator('.arrangement-role-models')).toContainText('Reviewer · deepseek-v4-deep')
  await expect(card.locator('.arrangement-planner')).toContainText('deepseek / deepseek-v4-deep')
  await card.getByRole('button', { name:'照这个做' }).click()
  await expect(page.locator('[data-research-summary]')).toContainText('第 1 次复审通过', {timeout: 40000})
  await expect(page.getByRole('button', {name:'当前模型：deepseek-flash',exact:true}).first()).toBeVisible()
  const calls = dawn.requests as {body:{model:string; tools?:{function:{name:string}}[]}}[]
  const routes = (name:string) => calls.filter(c=>c.body.tools?.some(t=>t.function.name===name)).map(c=>c.body.model)
  expect([...new Set(routes('propose_plan'))]).toEqual(['deepseek-v4-deep'])
  const workers = routes('submit_task_result')
  expect(workers.filter((model,i)=>!i || model!==workers[i-1])).toEqual([
    'deepseek-flash', 'deepseek-v4-deep', 'deepseek-flash', 'deepseek-v4-deep',
  ])
})

test('keeps role selections legible in the dark and narrow Team dock', async ({ dawn }, testInfo) => {
  const { page, app } = dawn
  await page.evaluate(() => localStorage.setItem('dawn.global.theme', 'dark'))
  await page.reload()
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 950))
  await expect(page.locator('html')).toHaveClass(/dawn-dark/)
  await 在项目里开会话(page)
  await 进坞(page, '团队')
  await page.getByRole('checkbox', { name:'四角色科研协作' }).check()
  const picker = page.locator('.role-model-picker')
  await picker.locator('summary').click()
  for (const name of ['Planner', 'Reviewer']) {
    await picker.getByRole('combobox', { name:name + ' 模型' }).selectOption(JSON.stringify(['deepseek', 'deepseek-v4-deep']))
  }
  await page.mouse.move(0, 0)
  await picker.evaluate(el => el.scrollIntoView({block:'center'}))
  await picker.screenshot({path:testInfo.outputPath('role-models-dark.png')})
  await page.locator('.body').evaluate(el => el.style.setProperty('--dawn-dock-w', '280px'))
  await expect.poll(() => picker.evaluate(el => el.clientWidth)).toBeLessThan(260)
  await picker.evaluate(el => el.scrollIntoView({block:'center'}))
  expect(await picker.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  const names = picker.locator('.role-model-value > span')
  await expect(names).toHaveCount(2)
  expect(await names.evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true)
  await picker.screenshot({path:testInfo.outputPath('role-models-narrow.png')})
})
