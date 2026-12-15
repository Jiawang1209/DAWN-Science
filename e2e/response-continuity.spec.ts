import { test, expect, 开一段临时会话 } from './fixtures.js'

test.describe('普通问答的首帧与后续状态', () => {
  const thought = 'Checking the stated restriction. '.repeat(12)
  const reply = '可以。白名单能限定可访问的范围。建议先确认需要访问的目录，再检查是否遗漏必要文件。'
  test.use({dawnOptions:{firstChunkDelayMs:2000, thinking:thought, thinkingHoldMs:2500, reply}})
  test('等待、思考、回复和结束共用一行，模型名和计时位置稳定', async ({dawn}, info) => {
    const {page} = dawn
    // The fixture reloads the app before entering the new conversation.
    await page.evaluate(()=>localStorage.setItem('dawn.global.work-step-mode','standard'))
    await 开一段临时会话(page)
    await page.mouse.move(0,0)
    const box = page.getByPlaceholder(/输入问题/)
    await box.fill('我设置这个白名单限制，你觉得可以吗？请慢慢说。')
    await expect(page.locator('.composer .model-pill')).toContainText('deepseek-flash')
    const firstFrame = await page.evaluateHandle(() => {
      const first: {model?:string, status?:string} = {}
      const observer = new MutationObserver(() => {
        if (!document.querySelector('.turn.user[data-echo]')) return
        first.model = document.querySelector('.response-model')?.textContent ?? ''
        first.status = document.querySelector('.response-process-title')?.textContent ?? ''
        observer.disconnect()
      })
      observer.observe(document.body, {childList:true, subtree:true})
      return first
    })
    const start = Date.now()
    await box.press('Enter')
    const process = page.locator('.response-process').last()
    const clock = process.locator('.response-process-clock')
    const header = page.locator('.response-identity').last()
    await expect(page.locator('.turn.user:not([data-echo])')).toHaveCount(1)
    expect(await firstFrame.jsonValue()).toEqual({model:'deepseek-flash', status:'等待响应'})
    await expect(clock).toBeVisible()
    // Capture even very short states between Playwright polling intervals.
    const history = await clock.evaluateHandle(node => {
      const frames = new Map<string, number[]>()
      const record = () => {
        const title = node.querySelector('.response-process-title')?.textContent
        if (!title || frames.has(title)) return
        const header = node.closest('.response-process')!.previousElementSibling!
        const rect = node.getBoundingClientRect()
        const offset = (selector:string) => node.querySelector(selector)!.getBoundingClientRect().left - rect.left
        frames.set(title, [rect.top - header.getBoundingClientRect().top, rect.height,
          offset('.brain-circuit-icon'), offset('.response-process-title'), offset('.response-elapsed')])
      }
      const observer = new MutationObserver(record)
      observer.observe(node, {subtree:true, characterData:true, childList:true})
      record()
      return {frames, observer}
    })
    const shot = async (name:string) => {
      const rect = (await header.boundingBox())!
      const width = Math.min(rect.width+24, name==='03-done' ? 800 : 440)
      const height = name==='03-done' ? 158 : 90
      await page.screenshot({path:info.outputPath(name+'.png'), clip:{
        x:Math.max(0,rect.x-12), y:Math.max(0,rect.y-12), width, height,
      }})
    }
    await expect(clock.locator('.response-elapsed')).toHaveText('1 秒', {timeout:1800})
    await shot('01-wait')
    expect(await header.innerText()).toContain('deepseek-flash')
    await expect(clock).toContainText('等待响应', {timeout:1000})
    await expect(clock).toContainText('正在思考')
    await expect(process).not.toContainText('Checking')
    await shot('02-think')
    const toggle = clock.getByRole('button')
    await toggle.focus()
    await page.keyboard.press('Enter')
    await expect(process.locator('.response-thought-text')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.locator('.turn.agent .bubble').last()).toHaveText(reply)
    await expect(clock).toHaveAttribute('data-active','false')
    await expect(toggle).toHaveText('思考过程')
    const frames = await history.evaluate(({frames, observer}) => {
      observer.disconnect()
      return Object.fromEntries(frames)
    })
    expect(Object.keys(frames)).toEqual(['等待响应','正在思考','正在回复','思考过程'])
    for (const shape of Object.values(frames)) expect(shape).toEqual(frames['等待响应'])
    await box.focus()
    await shot('03-done')
    console.log('status geometry',frames,'elapsed including mock delay (ms)',Date.now()-start)
    await page.setViewportSize({width:680,height:720})
    await toggle.click()
    await expect(process.locator('.response-thought-text')).toHaveText(thought)
    expect(await process.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
    await header.scrollIntoViewIfNeeded()
    await page.mouse.move(0,0)
    await page.screenshot({path:info.outputPath('04-narrow.png')})
  })
})

test('简短问答不需要额外的预处理模型请求',async({dawn})=>{
  const {page,requests}=dawn
  await 开一段临时会话(page)
  const box=page.getByPlaceholder(/输入问题/)
  await box.fill('你好')
  const start=Date.now()
  await box.press('Enter')
  await expect.poll(()=>requests.length,{intervals:[10,20,30]}).toBeGreaterThan(0)
  const first=Date.now()
  await expect(page.locator('.turn.agent .bubble').last()).toContainText('假模型已应答')
  const {body} = requests[0] as {body:{messages:{role:string, content:unknown}[], tools?:unknown[]}}
  console.log('local mock timings (ms)',{toFirstRequest:first-start,toAnswer:Date.now()-start,
    requests:requests.length, tools:body.tools?.length ?? 0, requestBytes:Buffer.byteLength(JSON.stringify(body))})
  expect(requests).toHaveLength(1)
  expect(body.tools ?? []).toHaveLength(0)
  expect(body.messages.at(-1)?.role).toBe('user')
  expect(JSON.stringify(body.messages.at(-1)?.content)).toContain('你好')
})
