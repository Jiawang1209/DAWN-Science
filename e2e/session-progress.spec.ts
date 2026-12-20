import { existsSync, writeFileSync } from 'node:fs'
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

test.describe('任务清单出现时机', () => {
  test.use({ dawnOptions: { firstChunkDelayMs: 1000 } })
  test('新目标首个请求就提示列步骤，上一份清单收起不影响新任务', async ({dawn}, info) => {
    const { page } = dawn
    await 在项目里开会话(page)
    await page.mouse.move(750, 100)
    const main = page.locator('main.main')
    const input = main.locator('.composer-field')
    await input.fill('演示任务清单')
    await input.press('Enter')
    await expect(main.locator('.progress-heading')).toContainText('1 未完成')
    await main.locator('.progress-heading').click()
    await expect(main.locator('.progress-strip ul')).toBeHidden()
    const from = dawn.requests.length
    await input.fill('/goal 演示持续目标，读取样方数据，运行脚本，核对结果并写入报告')
    const start = Date.now()
    await input.press('Enter')
    await expect(main.locator('.progress-heading')).toContainText('1 进行中')
    const elapsed = Date.now() - start
    await expect(main.locator('.checklist-start')).toHaveCount(0)
    await expect(main.locator('.progress-heading')).toHaveAttribute('aria-expanded','true')
    await expect(main.locator('.progress-strip li').first()).toBeVisible()
    await main.locator('.conversation').screenshot({path:info.outputPath('goal-first-checklist.png'),scale:'css'})
    await expect(main.locator('.goal-strip')).toContainText('目标受阻')
    const requests = dawn.requests.slice(from).filter(r => offeredTools([r])[0]!.includes('report_goal'))
    const [first, next] = offeredTools(requests)
    expect(first).toEqual(expect.arrayContaining(['todo_write','report_goal']))
    for (const name of ['read','bash','write','run_code','load_tools']) expect(first).not.toContain(name)
    expect(JSON.stringify(requests[0])).toContain('当前目标还没有任务清单')
    expect(next).toEqual(expect.arrayContaining(['read','bash','write']))
    expect(JSON.stringify(requests[1])).not.toContain('当前目标还没有任务清单')
    console.log('模拟首段延迟 1000 ms，目标提交至首份清单可见',elapsed,'ms')
  })
})

test.describe('/goal 和任务清单', () => {
  const steps = ['核对样方表字段', '按年份汇总', '复核总数并导出']
  test.use({ dawnOptions: { firstChunkDelayMs: 700, toolCall: [
    { toolName: 'todo_write', args: { todos: steps.map((content, i) => ({ content, status: i === 0 ? 'in_progress' : 'pending' })) } },
    { toolName: 'read', args: { path: 'plots.csv' } },
    { toolName: 'report_goal', args: { action: 'blocked', note: '请补充年份列' } },
  ] } })
  test('显式多步目标在读文件之前展开清单，并保留目标栏', async ({ dawn }, info) => {
    const { page, workspace } = dawn
    writeFileSync(join(workspace, 'plots.csv'), 'plot_id,count\nP01,17\n')
    await 在项目里开会话(page)
    await page.mouse.move(750, 100)
    const main = page.locator('main.main')
    const input = main.locator('.composer-field')
    const objective = '核对 plots.csv 的字段，按年份汇总，复核总数并导出结果。'
    await input.fill('/goal ' + objective)
    await input.press('Enter')
    await expect(main.locator('.goal-text')).toHaveText(objective)
    await expect(main.locator('.progress-strip li')).toHaveText(steps)
    await expect(main.locator('.progress-heading')).toContainText('1 进行中')
    await main.locator('.conversation').screenshot({ path: info.outputPath('goal-and-tasks.png'), scale: 'css' })
    await expect(main.locator('.goal-strip')).toContainText('请补充年份列')
    const requests = dawn.requests.filter(r => offeredTools([r])[0]!.includes('report_goal')).map(r => JSON.stringify(r))
    expect(requests[0]).toContain('当前目标还没有任务清单')
    expect(requests[1]).toContain('清单已更新')
    expect(requests[1]).not.toContain('P01,17')
    expect(requests[2]).toContain('P01,17')
  })
})

test.describe('普通会话的工作量复判', () => {
  const steps = ['核对两份输入', '汇总数据', '核验结果']
  test.use({ dawnOptions: { firstChunkDelayMs: 750, toolCall: [
    {toolName:'read', args:{path:'a.csv'}},
    {toolName:'read', args:{path:'b.csv'}},
    {toolName:'todo_write', args:{todos: steps.map((content,i)=>({content,status:['completed','in_progress','pending'][i]}))}},
  ] } })
  test('两次实际读取后提醒普通会话补清单，保持单轮执行', async ({dawn},info) => {
    const {page, workspace} = dawn
    for (const name of ['a.csv','b.csv']) writeFileSync(join(workspace,name),'value\n43')
    await 在项目里开会话(page)
    await page.mouse.move(750, 100)
    const main=page.locator('main.main')
    const input=main.locator('.composer-field')
    await input.fill('看看 a.csv 和 b.csv 能不能直接合在一起。')
    await input.press('Enter')
    await expect(main.locator('.progress-strip li')).toHaveText(steps)
    await expect(main.locator('.goal-strip')).toHaveCount(0)
    await main.locator('.conversation').screenshot({path:info.outputPath('ordinary-checklist.png'),scale:'css'})
    await expect(main.locator('.progress-heading')).toContainText('1 未完成')
    const requests=dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write')).map(r=>JSON.stringify(r))
    expect(offeredTools(dawn.requests).find(names => names.includes('todo_write'))).toContain('read')
    expect(requests[0]).toContain('首个实际操作前')
    expect(requests.map(text=>text.includes('已取得初步结果，请重新判断工作范围'))).toEqual([false,false,true,false])
    await input.fill('你好')
    await input.press('Enter')
    await expect(main.locator('.session-progress')).toHaveCount(0)
  })
})

test.describe('单步工作跳过清单', () => {
  test.use({ dawnOptions: { toolCall: { toolName: 'read', args: {path: 'sample.txt'}, perTurn: true } } })
  test('单步请求和明确省略清单时第一条请求直接提供读取工具', async ({ dawn }) => {
    const { page, workspace } = dawn
    writeFileSync(join(workspace,'sample.txt'), 'sample-entry-24')
    await 在项目里开会话(page)
    const main = page.locator('main.main')
    const input = main.locator('.composer-field')
    const questions = [
      '请读取文件 sample.txt',
      '帮我看看 sample.txt，最后一行是什么？',
      '帮我看看 sample.txt 最后一行是什么？',
      '不用列清单，先读取文件 sample.txt，再核对它的内容。',
    ]
    for (const [index, question] of questions.entries()) {
      const start = dawn.requests.length
      await input.fill(question)
      await input.press('Enter')
      await expect(main.locator('.turn.agent .bubble').nth(index)).toContainText('假模型已应答')
      await expect(main.locator('.session-progress')).toHaveCount(0)
      const requests = dawn.requests.slice(start).filter(r => offeredTools([r])[0]!.includes('read'))
      expect(requests).toHaveLength(2)
      if (question.startsWith('不用列清单')) expect(offeredTools(requests).flat()).not.toContain('todo_write')
      expect(JSON.stringify(requests[1])).toContain('sample-entry-24')
    }
  })
})

test.describe('规划中的等待反馈', () => {
  test.use({dawnOptions:{firstChunkDelayMs:1900,toolCall:[
    {toolName:'ask_user_question',args:{questions:[{id:'unit',question:'按什么分组？'}]}},
    {toolName:'todo_write',args:{todos:[{content:'按区域汇总',status:'in_progress'},{content:'核验合计',status:'pending'}]}},
  ]}})
  for(const prefix of ['', '/goal ']){
    test((prefix || '普通会话')+'在首段之前提示，等待回答时隐藏，提交后再提示',async({dawn},info)=>{
      const {page}=dawn
      await 在项目里开会话(page)
      const main=page.locator('main.main')
      const input=main.locator('textarea.composer-field')
      const hint=main.locator('.checklist-start')
      await input.fill(prefix+'先核对数据，再分组汇总，最后验证合计')
      await input.press('Enter')
      await expect(hint).toContainText('正在梳理需求',{timeout:1700})
      await expect(main.locator('.progress-strip li')).toHaveCount(0)
      await hint.screenshot({path:info.outputPath('reviewing.png')})
      const card=main.locator('.question-card')
      await expect(card).toBeVisible()
      await expect(hint).toHaveCount(0)
      await card.getByRole('textbox').fill('按区域')
      await card.getByRole('button',{name:'提交答案'}).click()
      await expect(hint).toContainText('正在根据回答整理步骤',{timeout:1700})
      await expect(main.locator('.progress-strip li')).toHaveCount(0)
      await expect(main.locator('.progress-strip li')).toHaveText(['按区域汇总','核验合计'])
      await expect(hint).toHaveCount(0)
    })
  }
})

test.describe('单次活动的提问选项', () => {
  const options = (labels: string[]) => labels.map(label => ({label}))
  test.use({dawnOptions:{toolCall:[
    {toolName:'ask_user_question',args:{questions:[{id:'sessions',question:'共安排几次？',options:options(['一次课','四次课（推荐）'])}]}},
    {toolName:'ask_user_question',args:{questions:[{id:'duration',question:'单次多长时间？',options:options(['45 分钟','90 分钟'])}]}},
    {toolName:'todo_write',args:{todos:[{content:'规划 45 分钟流程',status:'in_progress'},{content:'制作讲义',status:'pending'}]}},
  ]}})
  test('不展示扩大场次的选项，模型更正后可正常回答和列单', async ({dawn})=>{
    await 在项目里开会话(dawn.page)
    const main=dawn.page.locator('main.main')
    const input=main.locator('textarea.composer-field')
    await input.fill('帮我设计一堂绘画入门课，先定内容，再准备教案')
    await input.press('Enter')
    const card=main.locator('.question-card')
    await expect(card).toContainText('单次多长时间？')
    await expect(card).not.toContainText('四次课')
    expect(JSON.stringify(dawn.requests[1])).toContain('用户已限定单次')
    await card.getByRole('radio',{name:/45 分钟/}).check()
    await card.getByRole('button',{name:'提交答案'}).click()
    await expect(main.locator('.progress-strip li')).toHaveText(['规划 45 分钟流程','制作讲义'])
    await expect(main.locator('.question-summary')).toHaveCount(1)
  })
})

test.describe('把待确认的关键决定退回提问', () => {
  test.use({dawnOptions:{toolCall:[
    {toolName:'todo_write',args:{todos:[{content:'向用户确认目标读者',status:'in_progress'},{content:'编写说明',status:'pending'}]}},
    {toolName:'ask_user_question',args:{questions:[{id:'audience',question:'说明面向谁？'}]}},
    {toolName:'todo_write',args:{todos:[{content:'编写新手说明',status:'in_progress'},{content:'核对示例',status:'pending'}]}},
    {toolName:'read',args:{path:'manual.txt'}},
  ]}})
  for (const prefix of ['', '/goal ']) {
    test((prefix || '普通会话')+'忽略占位清单，用户回答后才显示步骤并读取资料',async({dawn})=>{
      await 在项目里开会话(dawn.page)
      writeFileSync(join(dawn.workspace,'manual.txt'),'document-649')
      const main=dawn.page.locator('main.main')
      const input=main.locator('textarea.composer-field')
      await input.fill(prefix+'先基于 manual.txt 撰写说明，再核对示例')
      await input.press('Enter')
      const card=main.locator('.question-card')
      await expect(card).toContainText('说明面向谁？')
      await expect(main.locator('.progress-strip li')).toHaveCount(0)
      const requests=()=>dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write'))
      expect(requests()).toHaveLength(2)
      expect(JSON.stringify(requests()[1])).toContain('不要把提问列为待办')
      await card.getByRole('textbox').fill('新手')
      await card.getByRole('button',{name:'提交答案'}).click()
      await expect(main.locator('.progress-strip li')).toHaveText(['编写新手说明','核对示例'])
      await expect.poll(()=>requests().length).toBeGreaterThanOrEqual(5)
      for (const names of offeredTools(requests()).slice(0,3)) expect(names).not.toContain('read')
      expect(JSON.stringify(requests()[4])).toContain('document-649')
    })
  }
})

test.describe('先询问细节再列清单', () => {
  const steps = ['按报名人数核对记录', '汇总各月人数']
  test.use({ dawnOptions: { toolCall: [
    { toolName:'ask_user_question', args:{questions:[
      {id:'unit',header:'统计口径',question:'统计哪项人数？',options:[
        {label:'报名人数',description:'我在计划批准后核对报名记录。'},
        {label:'到场人数'},
      ]},
      {id:'period',question:'按什么周期汇总？'},
    ]}},
    { toolName:'todo_write',args:{todos:steps.map((content,i)=>({content,status:i?'pending':'in_progress'}))} },
    { toolName:'read',args:{path:'events.csv'} },
  ] } })
  for (const goal of [false,true]) {
    test((goal ? '/goal' : '普通会话') + '等待用户提交后按答案列单，再开放读取', async ({dawn},info) => {
      const {page,workspace}=dawn
      writeFileSync(join(workspace,'events.csv'),'n\n4187')
      await 在项目里开会话(page)
      const main=page.locator('main.main')
      const input=main.locator('.composer-field')
      await input.fill((goal?'/goal ':'')+'先检查 events.csv，再统计活动参与情况。')
      await input.press('Enter')
      const card=main.locator('.question-card')
      await expect(card.getByRole('timer')).toHaveText(/^(60|59|58)$/)
      await card.screenshot({path:info.outputPath('options-countdown.png')})
      await card.getByRole('radio',{name:/报名人数/}).check()
      await expect(card.getByLabel('计时已暂停')).toBeVisible()
      await card.getByRole('button',{name:'下一题'}).click()
      await expect(card).toContainText('按什么周期汇总')
      await expect(card.getByRole('timer')).toHaveText(/^(60|59|58)$/)
      await expect(card.getByRole('group')).toHaveCount(0)
      await card.screenshot({path:info.outputPath('text-countdown.png')})
      if (goal) await card.getByRole('button',{name:'暂停计时'}).click()
      else await card.getByRole('textbox').fill('每月')
      await expect(card.getByLabel('计时已暂停')).toBeVisible()
      await card.getByRole('textbox').fill('每月')
      const requests=()=>dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write'))
      expect(requests()).toHaveLength(1)
      await expect(main.locator('.progress-strip li')).toHaveCount(0)
      await card.getByRole('button',{name:'提交答案'}).click()
      await expect(main.locator('.progress-strip li')).toHaveText(steps)
      await expect.poll(()=>requests().length).toBeGreaterThanOrEqual(4)
      const [first,afterAnswer,work]=offeredTools(requests())
      for(const names of [first,afterAnswer]){
        expect(names).toContain('ask_user_question')
        expect(names).not.toContain('read')
        expect(names).not.toContain('load_tools')
      }
      expect(JSON.stringify(requests()[1])).toContain('每月')
      expect(JSON.stringify(requests()[1])).toContain('本次回答')
      expect(JSON.stringify(requests()[2])).toContain('清单规划已结束')
      expect(JSON.stringify(requests()[3])).not.toContain('清单规划已结束')
      expect(work).toContain('read')
      expect(JSON.stringify(requests()[3])).toContain('4187')
      await expect(main.locator('.goal-strip')).toHaveCount(goal?1:0)
    })
  }
  test('先手答第一题，次题独立计时，超时后模型只补该题，再按整组答案出清单', async ({dawn}) => {
    test.setTimeout(95000)
    const { page, workspace } = dawn
    writeFileSync(join(workspace,'events.csv'),'n\n4187')
    await 在项目里开会话(page)
    const main = page.locator('main.main')
    const input = main.locator('.composer-field')
    await input.fill('先检查 events.csv，再统计活动参与情况。')
    await input.press('Enter')
    const card = main.locator('.question-card')
    await card.getByRole('radio',{name:/报名人数/}).check()
    const submitted = Date.now()
    await card.getByRole('button',{name:'下一题'}).click()
    await expect(card.getByRole('timer')).toHaveText(/^(60|59|58)$/)
    await expect(main.locator('.progress-strip li')).toHaveCount(0)
    await expect(main.locator('.progress-strip li')).toHaveText(steps, {timeout:75000})
    expect(Date.now()-submitted).toBeGreaterThanOrEqual(60000)
    const summary = main.locator('.question-summary')
    await summary.locator('summary').click()
    await expect(summary.locator('p.hint')).toHaveText(['报名人数', '模型代答 · 按月汇总'])
    const requests = dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write'))
    expect(JSON.stringify(requests[1])).toContain('按月汇总')
    expect(JSON.stringify(requests[1])).toContain('不代表用户授权')
    expect(offeredTools(requests)[1]).not.toContain('read')
    expect(dawn.requests.filter(r=>JSON.stringify(r).includes('DAWN_PLANNING_DEFAULT_V1'))).toHaveLength(1)
  })
  test('提问期间暂停目标，也会停止当前和后续题的自动代答', async ({dawn}) => {
    await 在项目里开会话(dawn.page)
    const main = dawn.page.locator('main.main')
    const input = main.locator('.composer-field')
    await input.fill('/goal 先检查 events.csv，再统计活动参与情况。')
    await input.press('Enter')
    const card = main.locator('.question-card')
    await expect(card.getByRole('timer')).toBeVisible()
    await card.getByRole('button', {name: '收起提问'}).click()
    await main.getByRole('button', {name: '暂停自动继续'}).click()
    await expect(main.locator('.goal-strip')).toContainText('目标已暂停')
    await card.getByRole('button', {name: '展开提问'}).click()
    await expect(card.getByLabel('计时已暂停')).toBeVisible()
    await card.getByRole('button', {name: '后一题'}).click()
    await expect(card).toContainText('按什么周期汇总')
    await expect(card.getByLabel('计时已暂停')).toBeVisible()
    await expect(main.locator('.progress-strip li')).toHaveCount(0)
  })
  test('取消提问时目标受阻，不自动执行或列单', async ({dawn})=>{
    await 在项目里开会话(dawn.page)
    const main=dawn.page.locator('main.main')
    const input=main.locator('.composer-field')
    await input.fill('/goal 先检查 events.csv，再统计活动参与情况。')
    await input.press('Enter')
    await main.getByRole('button',{name:'不再提问'}).click()
    await expect(main.locator('.goal-strip')).toContainText('未收到关键问题的回答')
    await expect(main.locator('.progress-strip li')).toHaveCount(0)
    expect(dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write'))).toHaveLength(1)
  })
})

test.describe('普通清单与持续目标权限分离', () => {
  const task='先读取 input.csv，再汇总记录数'
  test.use({dawnOptions:{toolCall:[
    {when:'稍等一会',toolName:'bash',args:{command:'sleep 2'},say:'开始等待。'},
    {when:task,toolName:'todo_write',args:{todos:[
      {content:'核对记录',status:'in_progress'},{content:'汇总记录数',status:'pending'},
    ]}},
  ]}})
  for(const queued of [true,false]){
    test(queued?'普通消息出队时先规划':'有受阻目标时普通任务也能先规划',async({dawn})=>{
      const {page}=dawn
      await 在项目里开会话(page)
      const main=page.locator('main.main')
      const input=main.locator('.composer-field')
      await input.fill(queued?'稍等一会':'/goal 演示持续目标')
      await input.press('Enter')
      if(queued) await expect(main.locator('.turns')).toContainText('开始等待。')
      else await expect(main.locator('.goal-strip')).toContainText('目标受阻')
      const from=dawn.requests.length
      await input.fill(task)
      await input.press('Enter')
      if(queued) await expect(main.locator('.queued-strip')).toContainText(task)
      await expect(main.locator('.progress-strip li')).toHaveText(['核对记录','汇总记录数'])
      const calls=dawn.requests.slice(from).filter(r=>JSON.stringify(r).includes(task)&&offeredTools([r])[0]!.includes('todo_write'))
      expect(offeredTools(calls)[0]!.sort()).toEqual(['ask_user_question','todo_write'])
      await expect(main.locator('.goal-strip')).toHaveCount(queued?0:1)
    })
  }
})

test.describe('清单前的工具参数错误', () => {
  test.use({ dawnOptions: { toolCall: [
    {toolName:'read',args:{}},
    {toolName:'todo_write',args:{todos:[{content:'核对文件',status:'in_progress'}]}},
    {toolName:'read',args:{path:'input.csv'}},
  ]}})
  test('SDK 在调用前拒绝无效参数时，下一次仍须先列清单',async({dawn})=>{
    const {page,workspace}=dawn
    writeFileSync(join(workspace,'input.csv'),'row-check-889')
    await 在项目里开会话(page)
    const main=page.locator('main.main')
    const input=main.locator('.composer-field')
    await input.fill('先读取 input.csv，再核对文件。')
    await input.press('Enter')
    await expect(main.locator('.turn.agent .bubble').last()).toContainText('假模型已应答')
    const calls=dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write'))
    const [first,retry,work]=offeredTools(calls)
    expect(first).not.toContain('read')
    expect(JSON.stringify(calls[1])).toContain('Validation failed')
    expect(retry).not.toContain('read')
    expect(work).toContain('read')
    expect(JSON.stringify(calls[3])).toContain('row-check-889')
  })
})

test.describe('清单前的工具加载', () => {
  test.use({ dawnOptions: { toolCall: [
    { toolName:'load_tools',args:{groups:['core']} },
    { toolName:'todo_write',args:{todos:[{content:'检查字段',status:'in_progress'},{content:'复核合计',status:'pending'}]} },
    { toolName:'load_tools',args:{groups:['files']} },
    { toolName:'read',args:{path:'input.csv'} },
  ] } })
  test('先拒绝猜测的加载请求，列单后能正常加载和读取', async ({dawn}) => {
    const {page,workspace} = dawn
    writeFileSync(join(workspace,'input.csv'),'v,n\nexample,731')
    await 在项目里开会话(page)
    const main=page.locator('main.main')
    const input=main.locator('.composer-field')
    await input.fill('先检查 input.csv 的字段，再复核合计。')
    await input.press('Enter')
    await expect(main.locator('.turn.agent .bubble').last()).toContainText('假模型已应答')
    const calls = dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write'))
    const [first, retry, after] = offeredTools(calls)
    expect(first).not.toContain('load_tools')
    expect(retry).not.toContain('load_tools')
    expect(JSON.stringify(calls[1])).toContain('本次调用未执行')
    expect(JSON.stringify(calls[1])).not.toContain('未找到可用工具')
    expect(after).toContain('load_tools')
    expect(JSON.stringify(calls[3])).toContain('本轮已加载')
    expect(JSON.stringify(calls[4])).toContain('example,731')
    await expect(main.locator('.goal-strip')).toHaveCount(0)
  })
})

test.describe('清单规划阶段', () => {
  test.use({ dawnOptions: { toolCall: [
    { toolName: 'bash', args: { command: 'echo early > premature.txt' } },
    { toolName: 'todo_write', args: { todos: [{ content: '读取输入', status: 'in_progress' }, { content: '核对合计', status: 'pending' }] } },
    { toolName: 'read', args: { path: 'input.csv' } },
    { toolName: 'report_goal', args: { action: 'blocked', note: '需补充单位' } },
  ] } })
  test('模型猜到未提供的命令工具也不能抢跑，随后仍可列清单和执行', async ({dawn}) => {
    const {page,workspace} = dawn
    writeFileSync(join(workspace,'input.csv'),'a,b\n3,13')
    await 在项目里开会话(page)
    const input = page.locator('main.main .composer-field')
    await input.fill('/goal 先读取 input.csv，再核对合计，最后运行命令保存结果。')
    await input.press('Enter')
    await expect(page.locator('.goal-strip')).toContainText('需补充单位')
    expect(existsSync(join(workspace,'premature.txt'))).toBe(false)
    const calls = dawn.requests.filter(r=>offeredTools([r])[0]!.includes('report_goal'))
    const [first, retry, work] = offeredTools(calls)
    expect(first).not.toContain('bash')
    expect(retry).not.toContain('bash')
    expect(JSON.stringify(calls[1])).toContain('本次调用未执行')
    expect(work).toContain('read')
    expect(JSON.stringify(calls[3])).toContain('3,13')
  })
})

test.describe('普通会话首个操作', () => {
  const steps = ['核对字段', '汇总各组记录数', '比对合计']
  test.use({dawnOptions:{firstChunkDelayMs:600, toolCall:[
    {toolName:'todo_write',argumentsDelayMs:1100,args:{todos:steps.map((content,i)=>({content,status:i===0?'in_progress':'pending'}))}},
    {toolName:'read',args:{path:'input.csv'}},
  ]}})
  test('清单尚在生成时停止，准备提示随即消失', async ({ dawn }) => {
    const { page } = dawn
    await 在项目里开会话(page)
    const main = page.locator('main.main')
    const input = main.locator('.composer-field')
    await input.fill('核对 input.csv 的字段，汇总记录并验证。')
    await input.press('Enter')
    await expect(main.locator('.checklist-start')).toBeVisible()
    await main.getByRole('button', {name:'停止', exact:true}).click()
    await expect(main.locator('.session-progress')).toHaveCount(0)
    await expect(main.locator('.send-btn')).toBeVisible()
  })
  test('自然语言委托可以先显示清单再读文件，无需 /goal',async({dawn},info)=>{
    const {page, workspace} = dawn
    writeFileSync(join(workspace,'input.csv'),'group,value\n甲,43\n')
    await 在项目里开会话(page)
    await page.mouse.move(750,100)
    const main = page.locator('main.main')
    const input = main.locator('.composer-field')
    await input.fill('帮我核对 input.csv 的字段，按组汇总记录数，再和总行数比对。')
    await input.press('Enter')
    await expect(main.locator('.checklist-start')).toBeVisible({timeout:3500})
    await expect(main.locator('.progress-strip li')).toHaveCount(0)
    await main.locator('.conversation').screenshot({path:info.outputPath('ordinary-preparing.png'),scale:'css'})
    await expect(main.locator('.progress-strip li')).toHaveText(steps)
    await expect(main.locator('.checklist-start')).toHaveCount(0)
    await expect(main.locator('.goal-strip')).toHaveCount(0)
    await expect(main.locator('.progress-heading')).toContainText('1 进行中')
    await main.locator('.conversation').screenshot({path:info.outputPath('ordinary-first.png'),scale:'css'})
    await expect(main.locator('.progress-heading')).toContainText('1 未完成')
    const requests = dawn.requests.filter(r=>offeredTools([r])[0]!.includes('todo_write'))
    expect(requests).toHaveLength(3)
    const [first, afterList] = offeredTools(requests)
    expect(first).not.toContain('read')
    expect(first).not.toContain('load_tools')
    expect(first).not.toContain('bash')
    expect(afterList).toContain('read')
    expect(JSON.stringify(requests[0])).toContain('首个实际操作前')
    expect(JSON.stringify(requests[1])).toContain('清单已更新')
    expect(JSON.stringify(requests[1])).toContain('本轮继续')
    expect(JSON.stringify(requests[2])).toContain('甲,43')
    await expect(main.locator('.goal-strip')).toHaveCount(0)
  })
})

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
