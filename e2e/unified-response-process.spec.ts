import { mkdirSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import { test,expect,开一段临时会话,在项目里开会话,等进了对话 } from './fixtures.js'
import type { Page,Locator } from '@playwright/test'
const evidence='artifacts/unified-response-process'
async function shot(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:`${evidence}/${name}.png`})}
async function dark(page:Page){await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('button',{name:'展开',exact:true}).click();await page.getByRole('radio',{name:'暗色',exact:true}).click();await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page.locator('html.dawn-dark')).toHaveCount(1)}
async function clickRow(page:Page,pane:Locator,label:string){const row=pane.locator('.xterm-rows>div').filter({hasText:label}).first();await expect(row).toBeVisible();const box=await row.boundingBox();if(!box)throw Error('missing row');await page.mouse.click(box.x+65,box.y+box.height/2)}
test.describe('unified response identity and process',()=>{
  test.use({dawnOptions:{thinking:'准备检查并核对执行结果。',thinkingBeforeTools:true,thinkingHoldMs:1800,toolCall:{toolName:'bash',args:{command:'printf UNIFIED_DETAIL_OK'},repeat:2}}})
  test('conversation keeps the logo first and preserves ordered thinking/tool fragments inside one fold',async({dawn})=>{
    const {page}=dawn;await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill('检查目录和环境');await page.getByRole('button',{name:'发送',exact:true}).click()
    const process=page.locator('.response-process').last(),identity=page.locator('.response-identity').last()
    await expect(identity.locator('[data-service-mark="deepseek"]')).toBeVisible()
    await expect(identity).toContainText('deepseek-flash')
    const logoBox=await identity.locator('.service-mark').boundingBox(),brainBox=await process.locator('.brain-circuit-icon').boundingBox()
    const nameBox=await identity.locator('.response-provider').boundingBox(),titleBox=await process.locator('.response-process-title').boundingBox()
    expect(Math.abs(logoBox!.x-brainBox!.x),'model and process icons align').toBeLessThan(1)
    expect(Math.abs(nameBox!.x-titleBox!.x),'model and process labels align').toBeLessThan(1)
    expect(logoBox!.width,'brand logo stays compact').toBeLessThanOrEqual(22)
    const titleSize=await process.locator('.response-process-title').evaluate(e=>parseFloat(getComputedStyle(e).fontSize))
    expect(brainBox!.width,'brain icon is larger than its label').toBeGreaterThan(titleSize)
    expect(await identity.locator('.response-provider').evaluate(e=>getComputedStyle(e).fontWeight)).toBe('500')
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','true')
    expect(await process.locator('.brain-circuit-brain').evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
    expect(await process.locator('.brain-circuit-wires').evaluate(e=>e.getAnimations({subtree:true}).length)).toBeGreaterThan(0)
    expect((await identity.boundingBox())!.y).toBeLessThan((await process.boundingBox())!.y)
    await expect(page.locator('.waiting')).toHaveCount(0)
    if(await process.locator('.response-process-head').getAttribute('aria-expanded')==='false')await process.locator('.response-process-head').click()
    await shot(page,'01-conversation-thinking')
    await expect(page.getByText('假模型已应答：DAWN 的整条链路是通的。',{exact:true})).toBeVisible()
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','false')
    expect(await process.locator('.brain-circuit-icon').evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
    await expect(page.locator('.response-process')).toHaveCount(1)
    await expect(page.locator('.completed-process-head')).toHaveCount(0)
    await expect(page.locator('.turn.agent .who')).toHaveCount(0)
    await expect(process.locator('.tool')).toHaveCount(2)
    const kinds=await process.locator('.response-process-body').evaluate(e=>Array.from(e.children).map(x=>x.classList.contains('response-thought')?'thought':'tool'))
    expect(kinds).toEqual(['thought','tool','thought','tool','thought'])
    await process.locator('.tool-head').first().click();await expect(process).toContainText('UNIFIED_DETAIL_OK')
    await shot(page,'02-conversation-expanded')
    await page.locator('main.main').getByRole('button',{name:'查找当前对话',exact:true}).click()
    await page.getByRole('searchbox',{name:'搜索当前会话内容'}).fill('假模型已应答')
    await expect(page.locator('.turn.agent[data-search-hit="true"]')).toContainText('假模型已应答')
    await expect(page.locator('.response-thought[data-search-hit="true"]')).toHaveCount(0)
    await expect.poll(()=>page.evaluate(()=>CSS.highlights.get('dawn-search-hit')?.size??0)).toBeGreaterThan(0)
    await page.getByRole('searchbox',{name:'搜索当前会话内容'}).press('Escape')
    await process.locator('.response-process-head').click();await expect(process.locator('.tool')).toHaveCount(0)
    await expect(page.getByText('假模型已应答：DAWN 的整条链路是通的。',{exact:true})).toBeVisible()
    await dark(page);await page.setViewportSize({width:700,height:800});await shot(page,'03-conversation-dark-narrow')
  })
  for(const home of [false,true])test(`${home?'homepage':'dock'} terminal uses the local model logo and unified mouse-folding with draft intact`,async({dawn})=>{
    const {page}=dawn
    if(home){await page.getByRole('button',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'终端模式',exact:true}).click()}
    else{await 在项目里开会话(page);await 等进了对话(page);await page.getByRole('button',{name:'终端面板',exact:true}).click()}
    const pane=home?page.locator('.main .terminal-workspace'):page.locator('.dock'),screen=pane.locator('.xterm-screen'),input=pane.locator('.xterm-helper-textarea')
    await expect.poll(async()=>stripVTControlCharacters(await screen.innerText()).trimEnd().endsWith('$')).toBe(true)
    await pane.getByRole('button',{name:'DAWN 模式',exact:true}).click();await expect(screen).toContainText('> DAWN')
    await input.focus();await page.keyboard.type('检查目录和环境');await page.keyboard.press('Enter')
    const logo=pane.locator('.terminal-model-anchor .service-mark').last(),brain=pane.locator('.terminal-thinking-anchor .brain-circuit-icon').last()
    await expect(logo).toHaveAttribute('data-service-mark','deepseek');await expect(brain).toHaveAttribute('data-active','true')
    expect((await logo.boundingBox())!.y).toBeLessThan((await brain.boundingBox())!.y)
    expect((await brain.boundingBox())!.y-(await logo.boundingBox())!.y,'blank line separates identity and process').toBeGreaterThanOrEqual((await logo.boundingBox())!.height*1.8)
    await shot(page,home?'06-home-thinking':'04-terminal-thinking')
    await expect(screen).toContainText('假模型已应答');await expect(brain).toHaveAttribute('data-active','false')
    await expect(screen).not.toContainText('运行命令')
    await input.focus();await page.keyboard.type('KEEP_UNIFIED_DRAFT')
    await clickRow(page,pane,'已执行 2 步');await expect(screen).toContainText('运行命令')
    await clickRow(page,pane,'运行命令')
    await expect.poll(async()=>(await screen.locator('.xterm-rows>div').allTextContents()).some(row=>row.trim()==='UNIFIED_DETAIL_OK')).toBe(true)
    await shot(page,home?'07-home-expanded':'05-terminal-expanded')
    await clickRow(page,pane,'已执行 2 步');await expect(screen).not.toContainText('运行命令');await expect(screen).toContainText('假模型已应答')
    await expect(screen).toContainText('KEEP_UNIFIED_DRAFT')
    if(!home){await dark(page);await page.setViewportSize({width:900,height:750});await expect(logo).toBeVisible();await shot(page,'08-terminal-dark-narrow')}
    await pane.getByRole('button',{name:'Normal 模式',exact:true}).click();await expect(pane.locator('.terminal-model-anchor')).toHaveCount(0);await expect(pane.locator('.terminal-thinking-anchor')).toHaveCount(0)
  })
})
