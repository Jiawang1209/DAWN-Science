import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { pdfOption } from './pdf-actions.js'
import { startLoopbackSsh } from '../tests/helpers/loopback-ssh.js'
import { expect, test, 等进了对话, 进坞, 在项目里开会话, 开一段临时会话, 读桌面通知, 点桌面通知, type DawnFixture } from './fixtures.js'
import type { Page } from '@playwright/test'
import type { LiteratureTarget } from '../src/protocol/literature-window.js'

async function openStudy({page,app}:DawnFixture, fromHome = false) {
  const launch = app.waitForEvent('window')
  if (fromHome) await page.getByRole('button',{name:'文献模式',exact:true}).click()
  else await page.evaluate(() => window.literatureHost!.open())
  const study = await launch
  await study.waitForURL(url=>url.pathname.endsWith('/study.html') && url.searchParams.get('literature')==='1')
  await expect(study.locator('#root > *').first()).toBeVisible()
  return study
}
async function targetOf(study:Page) {
  return study.evaluate(()=>{
    let current: LiteratureTarget | null = null
    window.literature!.onTarget(t=>{current = t})()
    return current as LiteratureTarget | null
  })
}

test.describe('independent literature window', () => {
  test.use({dawnOptions:{showHome:true}})
  test('no session needed and no workbench APIs, subscriptions or shared browser storage', async ({dawn})=>{
    const {app,page} = dawn
    await page.evaluate(()=>{
      localStorage.setItem('dawn.global.accent','#bb6644')
      localStorage.setItem('study-isolation-flag','private value')
    })
    const study = await openStudy(dawn,true)
    await expect(page.locator('.app-home')).toBeVisible()
    expect(await targetOf(study)).toBeNull()
    expect(await study.evaluate(()=>({
      workbench:!!window.dawn, host:!!window.literatureHost, study:!!window.literature,
      private: localStorage.getItem('study-isolation-flag'), accent: localStorage.getItem('dawn.global.accent'),
    }))).toEqual({workbench:false,host:false,study:true,private:null,accent:'#bb6644'})
    await page.getByRole('button',{name:'文献模式',exact:true}).click()
    expect(app.windows()).toHaveLength(2)
    await study.evaluate(()=>window.literature!.returnToMain())
    await study.close()
    await expect.poll(()=>app.windows().length).toBe(1)
    await page.getByRole('button',{name:'新建对话',exact:true}).click()
    await expect(page.locator('.app-shell:not([hidden]) .topbar')).toBeVisible()
    expect((await page.evaluate(()=>window.dawn!.invoke('listProjects',{}))).ok).toBe(true)
  })
})

test.describe('study excerpt handoff', () => {
  test.use({dawnOptions:{reply:'```python\nprint(42)\n```'}})
  test('an explicit pin survives closing study and does not change the unsent chat or unsaved editor', async ({dawn},info)=>{
    const {page}=dawn
    await 在项目里开会话(page)
    const chat = page.locator('.conversation .composer textarea')
    await chat.fill('核对均值')
    await chat.press('Enter')
    await page.getByRole('button',{name:'在旁边编辑',exact:true}).click()
    const editor = page.getByRole('textbox',{name:'脚本代码编辑器',exact:true})
    await editor.fill('print(422)')
    await chat.fill('正在分析的未发送内容')
    const study = await openStudy(dawn)
    await expect.poll(()=>targetOf(study)).not.toBeNull()
    const target=(await targetOf(study))!
    await study.evaluate(destination=>window.literature!.send(destination,{
      kind:'pin',text:'only valid plots',title:'Biomass',page:1,paperId:'plots',
    }),target)
    const aside=page.locator('.lit-sidecar')
    await expect(aside).toContainText('only valid plots')
    await expect(page.locator('.selection-quote-card')).toHaveCount(0)
    await expect(chat).toHaveValue('正在分析的未发送内容')
    await expect(editor).toContainText('print(422)')
    await study.close()
    await expect(aside).toContainText('Biomass')
    await page.screenshot({path:info.outputPath('editor-study.png')})
    // An editor restored at its target width must still share the dock with a pinned paper.
    for (const width of [2400, 1000]) {
      await page.setViewportSize({ width, height: 850 })
      await expect.poll(() => aside.evaluate(el => {
        const dock = el.parentElement!
        const panel = dock.querySelector('.code-editor-panel')!.getBoundingClientRect()
        const paper = el.getBoundingClientRect()
        if (dock.scrollWidth > dock.clientWidth + 1 || !panel.width || !paper.height) return 'clipped'
        if (Math.abs(panel.right - paper.left) < 2) return 'beside'
        if (Math.abs(panel.bottom - paper.top) < 2) return 'below'
        return 'overlapping'
      })).toBe(width === 2400 ? 'beside' : 'below')
      await expect(editor).toContainText('print(422)')
      await expect(chat).toHaveValue('正在分析的未发送内容')
      await page.screenshot({ path: info.outputPath('editor-study-' + width + '.png') })
    }
    await aside.getByRole('button',{name:'加入会话草稿'}).click()
    await expect(page.locator('.selection-quote-card')).toContainText('only valid plots')
    await page.getByRole('button',{name:'移除引用 1'}).click()
    await aside.getByRole('button',{name:'收起文献参考'}).click()
    await expect(chat).toHaveValue('正在分析的未发送内容')
    await expect(editor).toContainText('print(422)')
    await expect(page.locator('.conversation .turn.user')).toHaveCount(1)
  })
})

test('notification goes to the original workbench, old handoffs never reach another session', async ({dawn})=>{
  const {app,page}=dawn
  await 开一段临时会话(page)
  const study=await openStudy(dawn)
  await expect.poll(()=>targetOf(study)).not.toBeNull()
  // Hidden acceptance windows cannot take OS focus. Report the actual study
  // window as focused and observe outbound channels in this test process.
  const isolated = await app.evaluate(({BrowserWindow}) => {
    const windows = BrowserWindow.getAllWindows()
    const study = windows.find(w=>w.webContents.getURL().includes('study.html'))!
    const host = windows.find(w=>w!==study)!
    const channels = new Set<string>()
    const originalSend = study.webContents.send.bind(study.webContents)
    study.webContents.send = (channel, ...args) => {
      channels.add(channel)
      originalSend(channel,...args)
    }
    const focus = BrowserWindow.getFocusedWindow
    BrowserWindow.getFocusedWindow = () => study
    Object.assign(globalThis, { studyChannels: channels })
    study.once('closed', () => { BrowserWindow.getFocusedWindow = focus })
    return host.webContents.session !== study.webContents.session && host.webContents.ipc !== study.webContents.ipc
  })
  expect(isolated).toBe(true)
  const box = page.getByPlaceholder(/输入问题/)
  await box.fill('阅读时收到的分析通知')
  await box.press('Enter')
  const before=(await targetOf(study))!
  await expect.poll(async()=>(await 读桌面通知(app)).findIndex(n=>n.kind==='done'),{timeout:30_000}).toBeGreaterThanOrEqual(0)
  const notification=(await 读桌面通知(app)).findIndex(n=>n.kind==='done')
  await page.getByRole('button',{name:'新建任务'}).click()
  await page.getByRole('button',{name:'开始对话',exact:true}).click()
  await expect.poll(()=>targetOf(study)).toBeNull()
  const issue = await study.evaluate(async destination=>{
    try {
      await window.literature!.send(destination,{kind:'quote',title:'A',page:0,text:'B',paperId:'a'})
      return ''
    } catch(error) {return String(error)}
  },before)
  expect(issue).toContain('目标会话已变化')
  await 点桌面通知(app,notification)
  await expect(page.locator('.conv-title')).toContainText('阅读时收到的分析通知')
  await expect(page.locator('.selection-quote-card')).toHaveCount(0)
  await expect(study).toHaveURL(/study\.html\?literature=1/)
  expect(await study.evaluate(()=>!!window.dawn)).toBe(false)
  const channels = await app.evaluate(()=>[...(globalThis as unknown as {studyChannels: Set<string>}).studyChannels])
  expect(channels).toContain('dawn:literature:target')
  expect(channels.filter(channel=>!channel.startsWith('dawn:literature:'))).toEqual([])
  await study.close()
})

test('project PDF opens at the selected page in study without changing the preview or original',async ({dawn})=>{
  const {page,workspace,app}=dawn
  const file=join(workspace,'study-handoff.pdf')
  const pdf=await PDFDocument.create()
  for (const title of ['Plot methods','Original biomass result']) pdf.addPage([420,620]).drawText(title,{x:32,y:495,size:14})
  const bytes=Buffer.from(await pdf.save())
  writeFileSync(file,bytes)
  await 在项目里开会话(page)
  await 进坞(page,'文件')
  await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click()
  await page.getByText('study-handoff.pdf',{exact:true}).click()
  const original=page.getByRole('spinbutton',{name:'PDF 页码',exact:true})
  // The input mounts before the preview has restored its starting page.
  await expect(page.locator('.pdf-page[data-page="1"] canvas')).toHaveAttribute('data-rendered','true')
  await original.fill('2')
  await original.press('Enter')
  await expect(page.locator('.pdf-page[data-page="2"] canvas')).toHaveAttribute('data-rendered','true')
  const launch=app.waitForEvent('window')
  await pdfOption(page,'在文献窗口精读')
  const study=await launch
  const reading=study.getByRole('spinbutton',{name:'PDF 页码',exact:true})
  await expect(reading).toHaveValue('2')
  await reading.fill('1')
  await reading.press('Enter')
  await expect(reading).toHaveValue('1')
  await expect(original).toHaveValue('2')
  await study.close()
  await expect(original).toBeVisible()
  expect(readFileSync(file)).toEqual(bytes)
})

test('twenty study openings preserve a live SSH terminal, DAWN mode, unsent input and staged evidence',async ({dawn})=>{
  const ssh=await startLoopbackSsh()
  try {
    const {page,app}=dawn
    const connection = await page.evaluate(async settings=>{
      const result = await window.dawn!.invoke('saveConnection',settings)
      if (!result.ok) throw Error(result.error?.message)
      return result.data as {id:string}
    },{label:'文献测试',host:ssh.host,port:ssh.port,username:ssh.username,secret:ssh.password})
    await page.evaluate(async connectionId=>{
      const providers=(await window.dawn!.invoke('getProviders',{})).data as {agents:{agentId:string,kind:string}[]}
      const task=await window.dawn!.invoke('createTask',{agentId:providers.agents.find(a=>a.kind==='native')!.agentId,connectionId})
      if(!task.ok)throw Error(task.error?.message)
    },connection.id)
    await page.reload()
    await page.getByRole('region',{name:'服务器',exact:true}).getByRole('button',{name:/新会话 刚刚/}).click()
    await 等进了对话(page)
    await page.getByRole('button',{name:'终端面板',exact:true}).click()
    const dock=page.locator('.dock')
    const screen=dock.locator('.xterm-rows')
    const input=dock.locator('.xterm-helper-textarea')
    const button=dock.getByRole('button',{name:'DAWN 模式',exact:true})
    await expect(screen).toContainText('dawn-test>')
    await input.focus()
    await page.keyboard.type('mkdir preserve && cd preserve')
    await page.keyboard.press('Enter')
    const state=()=>page.evaluate(async()=>{
      const terminalId=Object.keys(JSON.parse(sessionStorage.getItem('dawn.window.terminal-owner')||'{}'))[0]!
      const {data}=await window.dawn!.invoke('getTerminalAgentMode',{terminalId})
      return {terminalId, ...data as {sessionId:string,mode:string,remote:{cwd:string}}}
    })
    await expect.poll(async()=>(await state()).remote.cwd).toBe(join(ssh.workspace,'preserve'))
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed','true')
    await input.focus()
    await page.keyboard.type('KEEP_STUDY_DRAFT')
    await expect(screen).toContainText('KEEP_STUDY_DRAFT')
    const before = await state()
    for(let i=0;i<20;i++){
      const study=await openStudy(dawn)
      if(i===0){
        await expect.poll(()=>targetOf(study)).not.toBeNull()
        const target=(await targetOf(study))!
        expect(target.remote).toBe(true)
        await study.evaluate(destination=>window.literature!.send(destination,{
          kind:'quote',paperId:'r1',title:'Study A',page:0,text:'Abstract only',
        }),target)
      }
      await study.evaluate(()=>window.literature!.returnToMain())
      await study.close()
      await expect.poll(()=>app.windows().length).toBe(1)
    }
    expect(await state()).toEqual(before)
    await expect(button).toHaveAttribute('aria-pressed','true')
    await expect(screen).toContainText('KEEP_STUDY_DRAFT')
    await page.getByRole('button',{name:'文献参考 1'}).click()
    const inbox=page.locator('.lit-inbox')
    await expect(inbox).toContainText('文献摘要')
    await expect(inbox.getByRole('button',{name:'加入远程会话草稿'})).toBeVisible()
    await inbox.getByRole('button',{name:'移除此条参考'}).click()
    await expect(inbox).toHaveCount(0)
    expect(dawn.requests).toHaveLength(0)
    await expect(screen).toContainText('KEEP_STUDY_DRAFT')
  } finally { await ssh.close() }
})


test.describe('study lifecycle', () => {
  test.use({ dawnOptions: { showHome:true } })
  test('reopening the workbench after closing it resets IPC and creates a fresh study window', async ({dawn})=>{
    test.skip(process.platform !== 'darwin', 'Only macOS keeps a hidden process alive after its last window closes')
    const {app,page} = dawn
    const study = await openStudy(dawn,true)
    await expect(study.evaluate(()=>window.literature!.ask('fixture', 'different/model'))).rejects.toThrow('模型已切换')
    expect(dawn.requests).toHaveLength(0)
    await page.close()
    await expect.poll(()=>study.isClosed()).toBe(true)
    await expect.poll(()=>app.windows().length).toBe(0)
    const opened=app.waitForEvent('window')
    await app.evaluate(({app})=>{app.emit('activate')})
    const host=await opened
    await expect(host.locator('.app-home')).toBeVisible()
    expect((await host.evaluate(()=>window.dawn!.invoke('listProjects',{}))).ok).toBe(true)
    const replacement = await openStudy({...dawn,page:host},true)
    expect(await targetOf(replacement)).toBeNull()
    expect(await replacement.evaluate(()=>window.literature!.model())).toBeTruthy()
    await replacement.evaluate(()=>window.literature!.returnToMain())
    expect(await replacement.evaluate(()=>!!window.dawn)).toBe(false)
    await replacement.close()
    expect((await host.evaluate(()=>window.dawn!.invoke('listProjects',{}))).ok).toBe(true)
  })
})

test.describe('study model cancellation', () => {
  test.use({ dawnOptions: { showHome: true, firstChunkDelayMs: 6_000 } })
  test('a reloaded page can ask immediately even during a slow request from the prior document', async ({dawn}) => {
    const study = await openStudy(dawn, true)
    const model = await study.evaluate(()=>window.literature!.model())
    expect(model).toBeTruthy()
    await study.evaluate(expected=>{
      void window.literature!.ask('Before reload', expected).catch(()=>undefined)
    }, model)
    await expect.poll(()=>dawn.requests.length).toBe(1)
    await study.reload()
    await expect(study.locator('.study-library')).toBeVisible()
    const after = study.evaluate(expected=>window.literature!.ask('After reload', expected).catch(String), model)
    await expect.poll(()=>dawn.requests.length, {timeout:4_000}).toBe(2)
    await study.evaluate(()=>window.literature!.cancelAsk())
    expect(await after).not.toContain('正在响应')
    expect(JSON.stringify(dawn.requests[1])).not.toContain('Before reload')
  })
})
