import { readyPrompt } from '../src/terminal/commands.js'
import {mkdirSync} from 'node:fs'
import {stripVTControlCharacters} from 'node:util'
import {test,expect,开一段临时会话,在项目里开会话,等进了对话,进坞} from './fixtures.js'
import type {Page,Locator} from '@playwright/test'
const shots='test-results/validation/artifacts/selection-chat-actions'
async function shot(page:Page,name:string){mkdirSync(shots,{recursive:true});await page.screenshot({path:`${shots}/${name}.png`})}
async function selectText(page:Page,element:Locator){await element.selectText();await element.dispatchEvent('mouseup');await expect(page.getByRole('toolbar',{name:'选中文字操作'})).toBeVisible()}
async function checkSegments(toolbar: Locator) {
  const edges = await toolbar.evaluate(el => {
    const [left, right] = [...el.querySelectorAll('button')]
    const frame = getComputedStyle(el)
    const probe = document.createElement('span')
    document.body.append(probe)
    const tint = (percent: number) => {
      probe.style.color = `color-mix(in srgb, var(--dawn-accent) ${percent}%, var(--dawn-surface-elevated))`
      return getComputedStyle(probe).color
    }
    probe.style.color = 'var(--dawn-accent)'
    const accent = getComputedStyle(probe).color
    const border = tint(52), background = tint(6), hover = tint(17)
    probe.remove()
    const a = left!.getBoundingClientRect(), b = right!.getBoundingClientRect()
    const first = getComputedStyle(left!), second = getComputedStyle(right!)
    return {
      frame: frame.borderWidth,
      gap: b.left - a.right,
      divider: parseFloat(first.borderRightWidth) + parseFloat(second.borderLeftWidth),
      themed: second.borderLeftColor === border && frame.borderTopColor === border && frame.backgroundColor === background &&
        [left!, right!].every(button => getComputedStyle(button.querySelector('.icon')!).color === accent),
      fullHeight: b.height === el.clientHeight,
      hover,
    }
  })
  expect(edges).toMatchObject({ frame: '1px', gap: 0, divider: 1, themed: true, fullHeight: true })
  const buttons = toolbar.getByRole('button')
  await buttons.last().hover()
  await expect(buttons.last()).toHaveCSS('background-color', edges.hover)
  await expect(buttons.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
}
async function selectTerminalRow(page:Page,pane:Locator,text:string){
  const row=pane.locator('.xterm-rows>div').filter({hasText:text}).first();await expect(row).toBeVisible();const box=(await row.boundingBox())!
  await page.mouse.move(box.x+1,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width-3,box.y+box.height/2,{steps:16});await page.mouse.up()
  await expect(page.getByRole('toolbar',{name:'选中文字操作'})).toBeVisible()
}
async function getTarget(page:Page){return page.evaluate(async()=>{
  const terminalId=Object.keys(JSON.parse(sessionStorage.getItem('dawn.window.terminal-owner')||'{}'))[0]!
  const r=await window.dawn!.invoke('getTerminalAgentMode',{terminalId}) as any
  return {terminalId,sessionId:r.data.sessionId as string}
})}
async function transcript(page:Page,sessionId:string){return page.evaluate(async sessionId=>(await window.dawn!.invoke('subscribeSession',{sessionId}) as any).data.items,sessionId)}
test('conversation selection adds removable context, preserves both drafts, navigates to source and sends only on Enter',async({dawn})=>{
  const {page}=dawn;await 开一段临时会话(page,'会话选中文字示例')
  const main=page.locator('main.main'),input=main.locator('textarea.composer-field')
  await expect(main.locator('.turn.agent').last()).toContainText('假模型已应答')
  await input.fill('保留原有草稿')
  await input.blur()
  const border=await main.locator('.composer-card').evaluate(e=>{const c=getComputedStyle(e);return{width:c.borderTopWidth,color:c.borderTopColor,outline:c.outlineStyle}})
  expect(border.width).toBe('1px');expect(border.color).not.toBe('rgba(0, 0, 0, 0)');expect(border.outline).toBe('none')
  const reply=main.locator('.turn.agent .md').first()
  const before=dawn.requests.length
  await selectText(page,reply);await shot(page,'01-chat-selection')
  const toolbar = page.getByRole('toolbar',{name:'选中文字操作'})
  await checkSegments(toolbar)
  const placement = await toolbar.evaluate(el => {
    const bar = el.getBoundingClientRect()
    const range = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
    const buttons = el.querySelectorAll('button')
    return {
      centered: Math.abs(bar.left + bar.width / 2 - range.left - range.width / 2) < 1,
      above: bar.bottom < range.top,
      compact: bar.width - [...buttons].reduce((sum, b) => sum + b.getBoundingClientRect().width, 0) < 24,
    }
  })
  expect(placement).toEqual({centered:true,above:true,compact:true})
  await page.getByRole('button',{name:'添加到对话',exact:true}).click()
  await expect(main.getByLabel('待发引用')).toContainText('假模型已应答')
  await expect(input).toHaveValue('保留原有草稿');expect(dawn.requests.length).toBe(before)
  await main.getByRole('button',{name:'查看引用来源 1',exact:true}).click();await expect(main.locator('.turn.agent[data-search-hit="true"]')).toBeVisible()
  await main.getByRole('button',{name:'移除引用 1',exact:true}).click();await expect(main.getByLabel('待发引用')).toHaveCount(0);await expect(input).toHaveValue('保留原有草稿')
  await 进坞(page,'对话');const side=page.locator('aside.right-dock')
  await side.getByRole('button',{name:'另开一段',exact:true}).click();const sideInput=side.locator('textarea.composer-field');await expect(sideInput).toBeVisible();await sideInput.fill('保留侧边草稿')
  await selectText(page,reply);await page.getByRole('button',{name:'在侧边聊天中提问',exact:true}).click()
  await expect(side.getByLabel('待发引用')).toContainText('假模型已应答');await expect(sideInput).toHaveValue('保留侧边草稿');await expect(input).toHaveValue('保留原有草稿')
  expect(dawn.requests.length).toBe(before);await shot(page,'02-chat-side-quote')
  await sideInput.press('Enter');await expect(side.locator('.turn.user').last()).toContainText('引用（来源：会话文字片段）')
  await expect(side.locator('.turn.user').last()).toContainText('保留侧边草稿');await expect(side.getByLabel('待发引用')).toHaveCount(0)
  await expect(input).toHaveValue('保留原有草稿')
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await page.getByRole('button',{name:'展开',exact:true}).click()
  await page.getByRole('radio',{name:'蓝',exact:true}).click()
  await page.getByRole('radio',{name:'暗色',exact:true}).click()
  await page.getByRole('button',{name:'返回',exact:true}).click()
  await page.setViewportSize({width:980,height:780});await selectText(page,reply);await shot(page,'03-chat-dark-narrow')
  await checkSegments(toolbar)
  await page.keyboard.press('Escape');await expect(page.getByRole('toolbar',{name:'选中文字操作'})).toHaveCount(0)
})
for(const home of [false,true])test(`${home?'homepage':'dock'} terminal selection keeps the editor, stages quotes and opens a side question`,async({dawn})=>{
  const {page}=dawn
  if(home){await page.getByRole('button',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'终端模式',exact:true}).click()}
  else{await 在项目里开会话(page);await 等进了对话(page);await page.getByRole('button',{name:'终端面板',exact:true}).click()}
  const pane=page.locator('main.main .dock'),screen=pane.locator('.xterm-screen'),input=pane.locator('.xterm-helper-textarea')
  await expect.poll(async()=>readyPrompt('shell', stripVTControlCharacters(await screen.innerText()), false)).toBe(true)
  await input.focus();await page.keyboard.type("printf 'TERMINAL_SELECTION_SOURCE_OK\\n'");await page.keyboard.press('Enter')
  const shellSource=pane.locator('.xterm-rows>div').filter({hasText:/^TERMINAL_SELECTION_SOURCE_OK/}).first();await expect(shellSource).toBeVisible()
  await selectTerminalRow(page,pane,'TERMINAL_SELECTION_SOURCE_OK')
  await expect(page.getByRole('button',{name:'添加到对话',exact:true})).toBeDisabled()
  const controlBefore=await page.evaluate(async terminalId=>(await window.dawn!.invoke('getTerminalControl',{terminalId}) as any).data,(await getTarget(page)).terminalId)
  await page.keyboard.press('Escape')
  const controlAfter=await page.evaluate(async terminalId=>(await window.dawn!.invoke('getTerminalControl',{terminalId}) as any).data,(await getTarget(page)).terminalId)
  expect(controlAfter.revision).toBe(controlBefore.revision)
  await pane.getByRole('button',{name:'DAWN 模式',exact:true}).click();await expect(screen).toContainText('> DAWN');const target=await getTarget(page)
  await input.focus();await page.keyboard.type('展示选区');await page.keyboard.press('Enter');await expect(screen).toContainText('假模型已应答')
  await input.focus();await page.keyboard.type('KEEP_TERMINAL_DRAFT')
  await selectTerminalRow(page,pane,'假模型已应答');await shot(page,home?'06-home-selection':'04-terminal-selection')
  await page.getByRole('button',{name:'添加到对话',exact:true}).click();await expect(pane.getByLabel('待发引用')).toContainText('假模型已应答');await expect(screen).toContainText('KEEP_TERMINAL_DRAFT')
  await pane.getByRole('button',{name:'查看引用来源 1',exact:true}).click();await expect(pane.getByRole('textbox',{name:'搜索终端历史内容'})).toHaveValue(/假模型已应答/)
  await pane.getByRole('textbox',{name:'搜索终端历史内容'}).press('Escape')
  if(!home){
    await pane.getByRole('button',{name:'返回会话',exact:true}).click()
    await expect(page.locator('main.main textarea.composer-field')).toBeVisible()
    await page.getByRole('button',{name:'终端面板',exact:true}).click()
    await expect(screen).toContainText('KEEP_TERMINAL_DRAFT')
    await expect(pane.getByRole('textbox',{name:'搜索终端历史内容'})).toHaveCount(0)
  }
  await input.focus();await page.keyboard.press('Enter')
  await expect.poll(async()=>JSON.stringify(await transcript(page,target.sessionId))).toContain('引用（来源：终端输出片段）')
  const records=await transcript(page,target.sessionId);expect(records.filter((x:any)=>x.type==='turn'&&x.who==='user').at(-1).text).toContain('KEEP_TERMINAL_DRAFT')
  await expect(pane.getByLabel('待发引用')).toHaveCount(0)
  await selectTerminalRow(page,pane,'假模型已应答');await page.getByRole('button',{name:'在侧边聊天中提问',exact:true}).click()
  const side=page.locator('aside.right-dock');await expect(side.getByLabel('待发引用')).toContainText('假模型已应答')
  await expect(side.locator('.turn.user')).toHaveCount(0);await expect(pane.locator('.xterm-helper-textarea')).toHaveCount(1)
  await expect(pane.locator('.terminal-model-anchor .service-mark').first()).toBeVisible()
  await shot(page,home?'07-home-side-quote':'05-terminal-side-quote')
  if(!home){
    await pane.getByRole('button',{name:'Normal 模式',exact:true}).click();await expect(screen).toContainText('TERMINAL_SELECTION_SOURCE_OK')
    await selectTerminalRow(page,pane,'TERMINAL_SELECTION_SOURCE_OK')
    await expect(page.getByRole('button',{name:'添加到对话',exact:true})).toBeEnabled()
    await page.getByRole('button',{name:'添加到对话',exact:true}).click()
    await expect(page.locator('main.main').getByLabel('待发引用')).toContainText('TERMINAL_SELECTION_SOURCE_OK')
    await page.getByRole('button',{name:'在这里再开一段',exact:true}).click();await expect(page.locator('main.main textarea.composer-field')).toBeVisible()
    await expect(side.getByLabel('待发引用')).toBeVisible()
    await side.getByRole('button',{name:'查看引用来源 1',exact:true}).click()
    await expect(page.locator('main.main .dock .xterm-screen')).toContainText('TERMINAL_SELECTION_SOURCE_OK')
    await expect(page.getByText('原终端已经关闭，引用原文仍保留',{exact:true})).toHaveCount(0)
  }
})
