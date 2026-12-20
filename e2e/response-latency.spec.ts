import {readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {test, expect, 开一段临时会话} from './fixtures.js'

test.use({dawnOptions:{builtinFlash:true,firstChunkDelayMs:180}})
test('Flash 自动问答、科研任务与手动推理切换逐次核对实际请求', async ({dawn},info) => {
  const {page,requests,dir} = dawn
  await 开一段临时会话(page)
  const pill = page.locator('.composer [data-config="thought_level"]')
  const trigger = pill.locator('.sess-config-trigger')
  await expect(trigger).toHaveText('自动')
  await trigger.click()
  await expect(pill.getByRole('menuitemradio')).toHaveText(['自动','关闭','低','高','最高'])
  await page.screenshot({animations:'disabled',path:info.outputPath('levels.png')})
  await trigger.click()
  const select = async (name:string) => {
    await trigger.click()
    await pill.getByRole('menuitemradio',{name,exact:true}).click()
    await expect(trigger).toHaveText(name)
    await expect(pill.getByRole('menu')).toHaveCount(0)
  }
  const ask = async (question:string) => {
    const n = requests.length
    const box = page.locator('textarea.composer-field')
    await box.fill(question)
    await box.press('Enter')
    await expect(page.locator('.turn.agent .bubble').nth(n)).toContainText('假模型已应答')
    expect(requests.length).toBe(n+1)
    return (requests[n] as {body:{tools?:unknown[],reasoning_effort?:string,thinking?:{type:string}}}).body
  }
  const chat = '是的，所以我设置这个白名单限制，你觉得可以吗？'
  const quick = await ask(chat)
  expect(quick.thinking?.type).toBe('disabled')
  expect(quick.tools).toBeUndefined()
  expect(quick.reasoning_effort).toBeUndefined()
  const task = await ask('请读取数据并完成回归分析')
  // Keep high reasoning for multi-step work, but only offer planning tools before the checklist.
  expect(task.tools?.map(t=>(t as {function:{name:string}}).function.name).sort()).toEqual(['ask_user_question','create_goal','todo_write'])
  expect(task.reasoning_effort).toBe('high')
  for (const [name,effort] of [['低','low'],['高','high'],['最高','max'],['关闭',undefined]] as const) {
    await select(name)
    const manual = await ask('你好')
    expect(manual.tools ?? []).toHaveLength(0)
    expect(manual.thinking?.type).toBe(effort?'enabled':'disabled')
    expect(manual.reasoning_effort).toBe(effort)
  }
  await select('自动')
  expect((await ask('你觉得这样合理吗？')).tools).toBeUndefined()
  const files = readdirSync(dir,{recursive:true,encoding:'utf8'}).filter(path=>path.endsWith('response-timings.jsonl'))
  expect(files).toHaveLength(1)
  const raw = readFileSync(join(dir,files[0]!),'utf8')
  expect(raw).not.toContain('白名单')
  const rows = raw.trim().split('\n').map(line=>JSON.parse(line))
  expect(rows.map(r=>r.quick)).toEqual([true,false,false,false,false,false,true])
  for (const r of rows) {
    expect(r.headersMs).toBeGreaterThanOrEqual(r.prepareMs)
    expect(r.firstTextMs).toBeGreaterThanOrEqual(r.headersMs)
    expect(r.totalMs).toBeGreaterThanOrEqual(r.firstTextMs)
  }
})

test('手动选择高推理即使与 SDK 默认值相同也能跨重启保留', async ({dawn}) => {
  await 开一段临时会话(dawn.page)
  const selector = '.composer [data-config="thought_level"]'
  const pill = dawn.page.locator(selector)
  await pill.locator('.sess-config-trigger').click()
  await pill.getByRole('menuitemradio',{name:'高',exact:true}).click()
  await expect(pill.locator('.sess-config-trigger')).toHaveText('高')
  const box = dawn.page.locator('textarea.composer-field')
  await box.fill('你好')
  await box.press('Enter')
  await expect(dawn.page.locator('.turn.agent .bubble')).toContainText('假模型已应答')
  const page = await dawn.重开()
  await page.locator('.session-list .sess-item .row').first().click()
  await expect(page.locator(selector+' .sess-config-trigger')).toHaveText('高')
  const next = page.locator('textarea.composer-field')
  await next.fill('谢谢')
  await next.press('Enter')
  await expect(page.locator('.turn.agent .bubble').nth(1)).toContainText('假模型已应答')
  expect((dawn.requests[1] as {body:unknown}).body).toMatchObject({thinking:{type:'enabled'},reasoning_effort:'high'})
})

test('手动关闭后换模型不会把新模型的推理也关掉', async ({dawn}) => {
  const {page} = dawn
  await 开一段临时会话(page)
  const pill = page.locator('.composer [data-config="thought_level"]')
  const trigger = pill.locator('.sess-config-trigger')
  await trigger.click()
  await pill.getByRole('menuitemradio',{name:'关闭',exact:true}).click()
  await expect(trigger).toHaveText('关闭')
  const switchTo = async (id:string) => {
    await page.locator('.composer .model-pill').getByRole('button').click()
    await page.getByRole('menuitem',{name:new RegExp(id)}).click()
    await expect(page.locator('.composer .model-pill')).toContainText(id)
  }
  await switchTo('deepseek-v4-pro')
  await expect(trigger).toHaveText('自动',{timeout:4000})
  await switchTo('deepseek-flash')
  await expect(trigger).toHaveText('关闭')
})

test.describe('不支持推理的原生模型',()=>{
  test.use({dawnOptions:{providersYaml:`agents:
  demo:
    kind: native
    provider: groq
    model: groq-mock
    capabilities: [chat, exec]
`}})
  test('Groq 简单对话省略工具，下一轮多步分析先提供规划工具',async({dawn})=>{
    const {page,requests}=dawn
    await 开一段临时会话(page)
    await expect(page.locator('.composer .model-pill')).toContainText('groq-mock')
    await expect(page.locator('.composer [data-config="thought_level"]')).toHaveCount(0)
    const box=page.locator('textarea.composer-field')
    for (const [i,text] of ['你好','请读取文件，分析回归结果'].entries()) {
      await box.fill(text)
      await box.press('Enter')
      await expect(page.locator('.turn.agent .bubble').nth(i)).toContainText('假模型已应答')
      const {body}=requests[i] as {body:{tools?:unknown[],model:string}}
      expect(body.model).toBe('groq-mock')
      expect(body).not.toHaveProperty('reasoning_effort')
      if (i===0) expect(body.tools??[]).toHaveLength(0)
      else expect(body.tools?.map(t=>(t as {function:{name:string}}).function.name).sort()).toEqual(['ask_user_question','create_goal','todo_write'])
    }
  })
})
