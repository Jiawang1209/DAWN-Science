import { test, expect, 等进了对话 } from './fixtures.js'
import type { Page } from '@playwright/test'
import { startLoopbackSsh } from '../tests/helpers/loopback-ssh.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

async function call(page: Page, operation: string, input: unknown = {}) {
  return page.evaluate(async ({operation,input}) => {
    const result = await window.dawn!.invoke(operation,input)
    if (!result.ok) throw new Error(result.error?.message)
    return result.data as any
  }, {operation,input})
}
const proofCommand = 'printf "%s|%s" "$REMOTE_CONTEXT" "$PWD" > agent-proof.txt; cat agent-proof.txt'
test.use({dawnOptions:{toolCall:{when:'REMOTE_PROOF',toolName:'bash',args:{command:proofCommand},perTurn:true}}})

test('remote Normal and DAWN share the original chat, SSH connection, Chinese cwd and environment',async({dawn})=>{
 const ssh=await startLoopbackSsh()
 try {
  const {page,requests}=dawn
  const connection=await call(page,'saveConnection',{label:'远端隔离验收',host:ssh.host,port:ssh.port,username:ssh.username,secret:ssh.password})
  const providers=await call(page,'getProviders')
  const task=await call(page,'createTask',{agentId:providers.agents.find((a:any)=>a.kind==='native').agentId,connectionId:connection.id})
  await page.reload()
  await page.getByRole('region',{name:'服务器',exact:true}).getByRole('button',{name:/新会话 刚刚/}).click()
  await 等进了对话(page)
  const composer=page.locator('.main .composer-card textarea.composer-field')
  await composer.fill('REMOTE_ORIGINAL_HISTORY 中文会话上下文');await composer.press('Enter')
  await expect(page.locator('.turns')).toContainText('假模型已应答')
  const tasksBefore=await call(page,'listTasks')
  await page.getByRole('button', { name: '终端面板',exact:true}).click()
  const dock=page.locator('.dock'),input=dock.locator('.xterm-helper-textarea'),screen=dock.locator('.xterm-rows')
  await expect(screen).toContainText('dawn-test>')
  const terminalId=Object.keys(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('dawn.window.terminal-owner')||'{}')))[0]!
  const type=async(text:string)=>{await input.focus();await page.keyboard.type(text);await page.keyboard.press('Enter')}
  await type("mkdir '中文目录'; cd '中文目录'; export REMOTE_CONTEXT=中文环境; printf '中文输入正常\\n'")
  await expect(screen).toContainText('中文输入正常')
  await expect(dock.locator('.dock-cwd')).toContainText('远端隔离验收:')
  await expect.poll(async()=> (await call(page,'getTerminalAgentMode',{terminalId})).remote.cwd).toBe(join(ssh.workspace,'中文目录'))
  await input.focus();await page.keyboard.type('echo pending')
  const agent=dock.getByRole('button',{name:'DAWN 模式',exact:true}),normal=dock.getByRole('button',{name:'Normal 模式',exact:true})
  await agent.click();await expect(dock.getByRole('alert')).toContainText(/空闲|未提交/)
  await input.focus();await page.keyboard.press('Control+c')
  await agent.click();await expect(agent).toHaveAttribute('aria-pressed','true')
  expect((await call(page,'getTerminalAgentMode',{terminalId})).sessionId).toBe(task.sessionId)
  await expect(screen).toContainText('REMOTE_ORIGINAL_HISTORY')
  await type('REMOTE_PROOF 请读取当前终端环境与目录')
  await expect.poll(()=>existsSync(join(ssh.workspace,'中文目录','agent-proof.txt'))).toBe(true)
  expect(readFileSync(join(ssh.workspace,'中文目录','agent-proof.txt'),'utf8')).toBe('中文环境|'+join(ssh.workspace,'中文目录'))
  await expect.poll(async()=> (await call(page,'subscribeSession',{sessionId:task.sessionId})).items.filter((x:any)=>x.type==='turn'&&x.who==='agent'&&x.final).length).toBe(2)
  const modelRequest=JSON.stringify(requests.at(-1))
  expect(modelRequest).toContain('REMOTE_ORIGINAL_HISTORY')
  expect(modelRequest).toContain('REMOTE_PROOF')
  await page.setViewportSize({width:1100,height:780})
  await expect(agent).toBeVisible();await expect(dock.getByRole('button',{name:'返回会话',exact:true})).toBeVisible()
  await page.screenshot({path:test.info().outputPath('remote-dawn-narrow.png')})
  await type('/exit');await expect(normal).toHaveAttribute('aria-pressed','true')
  await expect(screen).toContainText('dawn-test>')
  expect((await call(page,'subscribeSession',{sessionId:task.sessionId})).state).not.toBe('exited')
  await dock.getByRole('button',{name:'返回会话',exact:true}).click()
  await expect(page.locator('.main')).toContainText('REMOTE_PROOF')
  await composer.fill('REMOTE_PROOF 继续原会话');await composer.press('Enter')
  await expect.poll(async()=> (await call(page,'subscribeSession',{sessionId:task.sessionId})).items.filter((x:any)=>x.type==='turn'&&x.who==='agent'&&x.final).length).toBe(3)
  expect(await call(page,'listTasks')).toHaveLength(tasksBefore.length)
  expect(ssh.connections).toBe(1)
 } finally {await ssh.close()}
})

test.describe('detach an active shared remote Agent',()=>{
 test.use({dawnOptions:{toolCall:{when:'REMOTE_LONG_TURN',toolName:'bash',args:{command:'printf started > started.txt; sleep 2; printf completed > completed.txt'},perTurn:true}}})
 test('returning directly from DAWN detaches presentation and lets the original server task finish',async({dawn})=>{
  const ssh=await startLoopbackSsh()
  try{
   const {page}=dawn
   const connection=await call(page,'saveConnection',{label:'远端持续任务',host:ssh.host,port:ssh.port,username:ssh.username,secret:ssh.password})
   const providers=await call(page,'getProviders')
   const task=await call(page,'createTask',{agentId:providers.agents.find((a:any)=>a.kind==='native').agentId,connectionId:connection.id})
   await page.reload();await page.getByRole('region',{name:'服务器',exact:true}).getByRole('button',{name:/新会话 刚刚/}).click();await 等进了对话(page)
   await page.getByRole('button', { name: '终端面板',exact:true}).click()
   const dock=page.locator('.dock')
   await expect(dock.locator('.xterm-rows')).toContainText('dawn-test>')
   const terminalId=Object.keys(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('dawn.window.terminal-owner')||'{}')))[0]!
   await dock.getByRole('button',{name:'DAWN 模式',exact:true}).click()
   await expect(dock.getByRole('button',{name:'DAWN 模式',exact:true})).toHaveAttribute('aria-pressed','true')
   await dock.locator('.xterm-helper-textarea').focus();await page.keyboard.type('REMOTE_LONG_TURN 请运行当前服务器任务');await page.keyboard.press('Enter')
   await expect.poll(()=>existsSync(join(ssh.workspace,'started.txt'))).toBe(true)
   await dock.getByRole('button',{name:'返回会话',exact:true}).click()
   await expect(page.locator('.main .composer-card')).toBeVisible()
   await expect.poll(async()=>(await call(page,'getTerminalAgentMode',{terminalId})).mode).toBe('normal')
   await expect.poll(()=>existsSync(join(ssh.workspace,'completed.txt'))).toBe(true)
   expect((await call(page,'subscribeSession',{sessionId:task.sessionId})).state).not.toBe('exited')
   expect((await call(page,'getTerminalControl',{terminalId})).alive).toBe(true)
   await expect.poll(async()=> (await call(page,'subscribeSession',{sessionId:task.sessionId})).items.filter((i:any)=>i.type==='turn'&&i.who==='agent'&&i.final).length).toBe(1)
   // Device replies can outlive the local presenter and reach the raw Shell after detach.
   await call(page,'writeToSession',{sessionId:terminalId,as:'user',data:'\x1b[?1;2c'})
   const composer=page.locator('.main .composer-card textarea.composer-field')
   await composer.fill('REMOTE_LONG_TURN continue from GUI after delayed presenter report');await composer.press('Enter')
   await expect.poll(async()=> (await call(page,'subscribeSession',{sessionId:task.sessionId})).items.filter((i:any)=>i.type==='tool'&&i.status==='ok').length).toBe(2)
   await expect.poll(async()=> (await call(page,'subscribeSession',{sessionId:task.sessionId})).items.filter((i:any)=>i.type==='turn'&&i.who==='agent'&&i.final).length).toBe(2)
   expect(ssh.connections).toBe(1)
  }finally{await ssh.close()}
 })
})

test('terminal-first SSH keeps the same Shell across typed dawn, /exit and mode buttons',async({dawn},info)=>{
 const ssh=await startLoopbackSsh()
 try {
  const {page}=dawn
  const connection=await call(page,'saveConnection',{label:'计算节点',host:ssh.host,port:ssh.port,username:ssh.username,secret:ssh.password})
  await page.reload()
  await page.getByRole('button',{name:'首页',exact:true}).click()
  await page.getByRole('button',{name:'终端模式',exact:true}).click()
  const dock=page.locator('.terminal-workspace'), screen=dock.locator('.xterm-rows')
  const type=async(text:string)=>{await dock.locator('.xterm-helper-textarea').focus();await page.keyboard.type(text);await page.keyboard.press('Enter')}
  await expect(screen).toBeVisible()
  const before=await call(page,'listTasks')
  await dock.getByRole('button',{name:'连接服务器',exact:true}).click()
  await page.getByRole('menuitem',{name:/计算节点/}).click()
  await expect(screen).toContainText('dawn-test>')
  await expect(dock.locator('.dock-cwd')).toContainText('计算节点:')
  await expect(dock.locator('.dock-tab')).toHaveCount(2)
  await type("mkdir '分析目录'; cd '分析目录'; export REMOTE_CONTEXT=远程变量")
  const cwd = dock.locator('.dock-cwd')
  await expect(cwd).toHaveAttribute('title', '计算节点:' + join(ssh.workspace, '分析目录'))
  expect(await cwd.textContent()).toBe('计算节点:…/分析目录')
  await expect(dock.locator('.dock-tab.current .terminal-server-icon')).toBeVisible()
  expect(await call(page,'listTasks')).toEqual(before)
  await page.screenshot({path:info.outputPath('ssh-shell.png')})
  await type('dawn')
  const agent=dock.getByRole('button',{name:'DAWN 模式',exact:true})
  await expect(agent).toHaveAttribute('aria-pressed','true')
  await type('REMOTE_PROOF 请检查远端目录与环境')
  const proof=join(ssh.workspace,'分析目录','agent-proof.txt')
  await expect.poll(()=>existsSync(proof)&&readFileSync(proof,'utf8')).toBe('远程变量|'+join(ssh.workspace,'分析目录'))
  const system = dawn.requests.flatMap((r:any)=>r.body.messages ?? []).filter((m:any)=>['system','developer'].includes(m.role))
  expect(JSON.stringify(system).includes(join(ssh.workspace,'分析目录'))).toBe(true)
  const tasks=await call(page,'listTasks')
  expect(tasks).toHaveLength(before.length+1)
  expect(tasks.some((t:any)=>t.connectionId===connection.id)).toBe(true)
  await expect(screen).toContainText('假模型已应答')
  await page.screenshot({path:info.outputPath('ssh-dawn.png')})
  await type('/exit')
  await expect(screen).toContainText('dawn-test>')
  await type('printf "retained=%s" "$REMOTE_CONTEXT"')
  await expect(screen).toContainText('retained=远程变量')
  await dock.locator('.dock-tab').first().getByRole('button').first().click()
  await expect(dock.locator('.dock-cwd')).not.toContainText('计算节点:')
  await dock.locator('.dock-tab').last().getByRole('button').first().click()
  await expect(screen).toContainText('retained=远程变量')
  await agent.click()
  await expect(agent).toHaveAttribute('aria-pressed','true')
  await dock.getByRole('button',{name:'返回会话',exact:true}).click()
  await expect(page.locator('.main .turns')).toContainText('REMOTE_PROOF')
  expect(await call(page,'listTasks')).toHaveLength(tasks.length)
  expect(ssh.connections).toBe(1)
 } finally {await ssh.close()}
})

test('terminal-first command requests use the SSH picker without sending the connection request to the model',async({dawn},info)=>{
 const ssh=await startLoopbackSsh()
 try {
  const {page}=dawn
  await call(page,'saveConnection',{label:'测试服务器',host:ssh.host,port:ssh.port,username:ssh.username,secret:ssh.password})
  await page.reload()
  await page.getByRole('button',{name:'首页',exact:true}).click()
  await page.getByRole('button',{name:'终端模式',exact:true}).click()
  const dock=page.locator('.terminal-workspace'),screen=dock.locator('.xterm-rows')
  const type=async(text:string)=>{await dock.locator('.xterm-helper-textarea').focus();await page.keyboard.type(text);await page.keyboard.press('Enter')}
  await expect(screen).toBeVisible()
  await type('dawn ssh 测试服务器')
  const target=page.getByRole('menuitem',{name:/测试服务器/})
  await expect(target).toBeVisible({timeout:5000})
  expect(ssh.connections).toBe(0)
  await page.screenshot({path:info.outputPath('ssh-picker.png')})
  await target.click()
  await expect(screen).toContainText('dawn-test>')
  await dock.getByRole('button',{name:'DAWN 模式',exact:true}).click()
  await expect(dock.getByRole('button',{name:'DAWN 模式',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(screen).not.toContainText('已恢复原会话')
  const count=dawn.requests.length
  for(const text of ['/servers','/ssh 测试服务器','帮我连接测试服务器']){
   await type(text)
   await expect(target).toBeVisible()
   await page.keyboard.press('Escape')
   await expect(target).not.toBeVisible()
  }
  expect(dawn.requests.length).toBe(count)
  const server=page.locator('.side-server').filter({hasText:'测试服务器'})
  await server.getByRole('button',{name:'打开服务器终端'}).click()
  await expect(dock.locator('.dock-tab')).toHaveCount(3)
  await expect(screen).toContainText('dawn-test>')
  expect(ssh.connections).toBe(1)
 } finally {await ssh.close()}
})

test('terminal-first add a new host, then disconnect without selecting the local tab',async({dawn}, info)=>{
 const ssh=await startLoopbackSsh()
 try {
  const {page}=dawn
  await page.getByRole('button',{name:'首页',exact:true}).click()
  await page.getByRole('button',{name:'终端模式',exact:true}).click()
  const dock=page.locator('.terminal-workspace')
  await expect(dock.locator('.xterm-rows')).toBeVisible()
  await dock.getByRole('button',{name:'连接服务器'}).click()
  await page.getByRole('menuitem',{name:'添加服务器'}).click()
  await page.locator('#conn-host').fill(ssh.host)
  await page.locator('#conn-user').fill(ssh.username)
  await page.locator('#conn-port').fill(String(ssh.port))
  await page.locator('#conn-label').fill('隔离测试节点')
  await page.locator('#conn-secret').fill(ssh.password)
  await page.getByRole('button',{name:'保存并连接',exact:true}).click()
  await expect(dock.locator('.xterm-rows')).toContainText('dawn-test>')
  expect(await call(page,'listTasks')).toEqual([])
  const [connection]=await call(page,'listConnections')
  await page.setViewportSize({width:1000,height:740})
  await expect(dock.getByRole('button',{name:'连接服务器'})).toBeEnabled()
  await page.screenshot({path:info.outputPath('ssh-narrow.png'),animations:'disabled'})
  await call(page,'disconnectRemote',{id:connection.id})
  await expect(dock.locator('.dock-tab.current')).toContainText('已结束',{timeout:5000})
  await expect(dock.locator('.dock-tab.current')).toContainText('隔离测试节点')
  await expect(dock.getByRole('button',{name:'DAWN 模式',exact:true})).toBeDisabled()
  expect(await call(page,'listTasks')).toEqual([])
 } finally {await ssh.close()}
})

test('SSH picker layout keeps server identity, state and keyboard actions distinct', async ({dawn}, info) => {
  const {page} = dawn
  await call(page, 'saveConnection', {label: '测试服务器', username: 'dawn-test', host: '127.0.0.1', port: 64670})
  const dock = page.locator('.terminal-workspace')
  const trigger = dock.getByRole('button', {name: '连接服务器', exact: true})
  const menu = page.getByRole('menu', {name: '连接服务器', exact: true})
  const server = menu.getByRole('menuitem', {name: /测试服务器/})
  const add = menu.getByRole('menuitem', {name: '添加服务器'})
  const local = menu.getByRole('menuitem', {name: '新建本地终端'})
  const openPicker = async (theme: 'light' | 'dark') => {
    await page.evaluate(theme => localStorage.setItem('dawn.global.theme', theme), theme)
    await page.reload()
    await page.getByRole('button', {name: '首页', exact: true}).click()
    await page.getByRole('button', {name: '终端模式', exact: true}).click()
    await expect(dock.locator('.xterm-rows')).toBeVisible()
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(menu).toBeVisible()
  }
  const capture = async (name: string) => {
    const anchor = (await trigger.boundingBox())!
    const box = (await menu.boundingBox())!
    await page.screenshot({path: info.outputPath('picker-' + name + '.png'), animations: 'disabled',
      clip: {x: Math.floor(box.x)-16, y: Math.floor(anchor.y)-6, width: Math.ceil(box.width)+32,
        height: Math.ceil(box.y+box.height-anchor.y)+32}})
  }
  const colors = () => menu.getByRole('menuitem').evaluateAll(rows => rows.map(row => {
    const style = getComputedStyle(row)
    return { icon: getComputedStyle(row.querySelector('svg')!).color, border: style.borderColor, fill: style.backgroundColor }
  }))
  await openPicker('light')
  await expect(server).toBeFocused()
  await expect(server).toContainText('未连接')
  await expect(server).toContainText('dawn-test@127.0.0.1:64670')
  await capture('light')
  const [highlight, normal, last] = await colors()
  expect(normal).toEqual(last)
  expect(normal!.border).not.toBe('rgba(0, 0, 0, 0)')
  expect(highlight!.icon).not.toBe(normal!.icon)
  await page.keyboard.press('ArrowDown')
  await expect(add).toBeFocused()
  await expect.poll(colors, {timeout: 2000}).toEqual([normal, highlight, normal])
  await capture('add')
  await local.hover()
  await expect(local).toBeFocused({timeout: 2000})
  await expect.poll(colors, {timeout: 2000}).toEqual([normal, normal, highlight])
  await capture('local')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.mouse.move(5, 5)
  await openPicker('dark')
  await capture('dark')
  await page.keyboard.press('Escape')

  const longLabel = '生态数据中心 · 高性能计算集群分析节点 01'
  await call(page, 'saveConnection', {label: longLabel, username:'research',host:'compute-01.internal.cluster.example.org'})
  await openPicker('light')
  await expect(menu.getByTitle(longLabel)).toBeVisible()
  expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await capture('multiple')
})
