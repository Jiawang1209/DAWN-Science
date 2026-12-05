import { mkdirSync } from 'node:fs'
import { test, expect, 开一段临时会话, 在项目里开会话, 等进了对话 } from './fixtures.js'
import type { Locator, Page } from '@playwright/test'
import { stripVTControlCharacters } from 'node:util'

const evidence='artifacts/thinking-process'
async function screenshot(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:`${evidence}/${name}.png`})}
async function darkTheme(page:Page){
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await page.getByRole('button',{name:'展开',exact:true}).click()
  await page.getByRole('radio',{name:'暗色',exact:true}).click()
  await expect(page.locator('html.dawn-dark')).toHaveCount(1)
  await page.getByRole('button',{name:'返回',exact:true}).click()
}
async function animated(icon:Locator){
  await expect(icon).toHaveAttribute('data-active','true')
  expect(await icon.locator('.brain-circuit-brain').evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
  expect(await icon.locator('.brain-circuit-wires').evaluate(e=>e.getAnimations({subtree:true}).length)).toBeGreaterThan(0)
}
async function alignedProcess(page:Page){
  const group=page.locator('.tool-group-head').last(),thought=page.locator('.thought-head').last()
  const check=await group.locator('.tool-name').boundingBox(),brain=await thought.locator('.brain-circuit-icon').boundingBox()
  const steps=await group.locator('.tool-group-say').boundingBox(),title=await thought.locator('.thought-label').boundingBox()
  expect(check&&brain&&steps&&title).toBeTruthy()
  expect(Math.abs(check!.x-brain!.x),'P1: process icons must share a left edge').toBeLessThan(1)
  expect(Math.abs(steps!.x-title!.x),'P1: process titles must share a left edge').toBeLessThan(1)
}
async function terminalClick(page:Page,label:string){
  const row=page.locator('.dock .xterm-rows>div').filter({hasText:label}).first()
  await expect(row).toBeVisible()
  const box=await row.boundingBox();if(!box)throw Error('missing terminal row')
  await page.mouse.click(box.x+70,box.y+box.height/2)
}

test.describe('shared thought icon and execution details',()=>{
  test.use({dawnOptions:{thinking:'检查已结束，正在整理目录和验证结果。',thinkingHoldMs:3500,toolCall:{toolName:'bash',args:{command:'printf PROCESS_DETAIL_OK'},repeat:2}}})

  test('conversation: only circuits flow; completion is static and both step levels toggle',async({dawn})=>{
    const {page}=dawn;await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill('检查项目并验证')
    await page.getByRole('button',{name:'发送',exact:true}).click()
    const icon=page.locator('.thought .brain-circuit-icon').last()
    await animated(icon);await expect(page.locator('.waiting')).toHaveCount(0)
    await expect(page.locator('.tool-group').last()).toHaveAttribute('data-running','false')
    await alignedProcess(page)
    await screenshot(page,'01-conversation-thinking')
    await expect(icon).toHaveAttribute('data-active','false')
    expect(await icon.evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
    await page.locator('.thought-head').last().click()
    await expect(page.locator('.thought-body').last()).toContainText('整理目录')
    const group=page.locator('.tool-group').last(),head=group.locator('.tool-group-head')
    await expect(head).toContainText('已执行 2 步 · Shell');await head.click()
    await expect(group.locator('.tool')).toHaveCount(2)
    await group.locator('.tool-head').first().click()
    await expect(group.locator('.tool-body').first()).toContainText('PROCESS_DETAIL_OK')
    await screenshot(page,'02-conversation-expanded')
    await head.click();await expect(group.locator('.tool')).toHaveCount(0)
    await alignedProcess(page)
    await darkTheme(page)
    await screenshot(page,'03-conversation-dark')
    await page.setViewportSize({width:700,height:800})
    await alignedProcess(page)
    await screenshot(page,'10-conversation-aligned-narrow')
  })

  test('terminal: local SVG follows true thinking and mouse toggles group and tool without touching draft',async({dawn})=>{
    const {page}=dawn;await 在项目里开会话(page);await 等进了对话(page)
    await page.getByRole('button',{name:'终端面板',exact:true}).click()
    await expect.poll(async()=>stripVTControlCharacters(await page.locator('.dock .xterm-screen').innerText()).trimEnd().endsWith('$')).toBe(true)
    await page.getByRole('button',{name:'DAWN 模式',exact:true}).click()
    const area=page.locator('.dock .xterm-helper-textarea'),screen=page.locator('.dock .xterm-screen')
    await expect(screen).toContainText('> DAWN')
    await area.focus();await page.keyboard.type('检查项目并验证');await page.keyboard.press('Enter')
    const icon=page.locator('.dock .terminal-thinking-anchor .brain-circuit-icon').last()
    await animated(icon);await screenshot(page,'04-terminal-thinking')
    await expect(icon).toHaveAttribute('data-active','false')
    expect(await icon.evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
    await area.focus();await page.keyboard.type('KEEP_DRAFT')
    await expect(screen).toContainText('已执行 2 步 · Shell')
    await expect(screen).not.toContainText('运行命令')
    await expect(screen).not.toContainText('PROCESS_DETAIL_OK')
    await screenshot(page,'09-terminal-collapsed')
    await terminalClick(page,'已执行 2 步 · Shell')
    await terminalClick(page,'运行命令')
    await expect(screen).toContainText('PROCESS_DETAIL_OK')
    await screenshot(page,'05-terminal-expanded')
    await terminalClick(page,'已执行 2 步 · Shell')
    await expect(screen).not.toContainText('运行命令')
    await expect(screen).toContainText('KEEP_DRAFT')
    await darkTheme(page)
    await expect(screen).toContainText('KEEP_DRAFT')
    await page.setViewportSize({width:900,height:750})
    await expect.poll(async()=>{
      const rows=await screen.locator('.xterm-rows>div').allTextContents()
      return rows.filter(row=>/输入.*输出.*缓存.*命中/.test(row)).length
    }).toBe(1)
    await expect(screen).not.toContainText('（跟随默认）')
    await screenshot(page,'06-terminal-dark-narrow')
    await page.getByRole('button',{name:'Normal 模式',exact:true}).click()
    await expect(page.locator('.dock .terminal-thinking-anchor')).toHaveCount(0)
  })

  test('homepage terminal mode uses the same static brain, flowing circuit and expandable steps',async({dawn})=>{
    const {page}=dawn
    await page.getByRole('button',{name:'首页',exact:true}).click()
    await page.getByRole('button',{name:'终端模式',exact:true}).click()
    const pane=page.locator('.main .terminal-workspace'),screen=pane.locator('.xterm-screen')
    await expect.poll(async()=>stripVTControlCharacters(await screen.innerText()).trimEnd().endsWith('$')).toBe(true)
    await pane.getByRole('button',{name:'DAWN 模式',exact:true}).click()
    await expect(screen).toContainText('> DAWN')
    await pane.locator('.xterm-helper-textarea').focus()
    await page.keyboard.type('首页终端检查');await page.keyboard.press('Enter')
    const icon=pane.locator('.brain-circuit-icon').last()
    await animated(icon);await screenshot(page,'07-home-terminal-thinking')
    await expect(icon).toHaveAttribute('data-active','false')
    await terminalClick(page,'已执行 2 步 · Shell')
    await terminalClick(page,'运行命令')
    await expect(screen).toContainText('PROCESS_DETAIL_OK')
    await screenshot(page,'08-home-terminal-expanded')
  })
})
