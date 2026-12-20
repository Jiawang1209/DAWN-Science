import { readyPrompt } from '../src/terminal/commands.js'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { test,expect,开一段临时会话,在项目里开会话,等进了对话 } from './fixtures.js'
import type { Page,Locator } from '@playwright/test'
const evidence=process.env.DAWN_PROCESS_EVIDENCE??'test-results/validation/artifacts/compact-response-process'
async function shot(page: Page, name: string, area?: Locator) {
  mkdirSync(evidence, { recursive: true })
  const path = `${evidence}/${name}.png`
  if (area) await area.screenshot({ path })
  else await page.screenshot({ path })
}
async function dark(page:Page){await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('button',{name:'展开',exact:true}).click();await page.getByRole('radio',{name:'暗色',exact:true}).click();await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page.locator('html.dawn-dark')).toHaveCount(1)}
async function clickRow(page:Page,pane:Locator,label:string){const row=pane.locator('.xterm-rows>div').filter({hasText:label}).first();await expect(row).toBeVisible();const box=await row.boundingBox();if(!box)throw Error('missing row');await page.mouse.click(box.x+65,box.y+box.height/2)}
test.describe('unified response identity and process',()=>{
  test.use({dawnOptions:{thinking:'准备检查并核对执行结果。',thinkingBeforeTools:true,thinkingHoldMs:1800,toolCall:{toolName:'bash',args:{command:'sleep 4; printf UNIFIED_DETAIL_OK',description:'检查本地执行环境'},repeat:2}}})
  test('conversation keeps the logo first and preserves ordered thinking/tool fragments inside one fold',async({dawn})=>{
    const {page}=dawn;await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill('检查目录和环境');await page.getByRole('button',{name:'发送',exact:true}).click()
    const process=page.locator('.response-process').last(),identity=page.locator('.response-identity').last()
    const phase=process.locator('.response-phase-head'),whole=process.locator('.response-process-head')
    await expect(identity.locator('[data-service-mark="deepseek"]')).toBeVisible()
    await expect(identity).toContainText('deepseek-flash')
    const logoBox=await identity.locator('.service-mark').boundingBox(),brainBox=await process.locator('.brain-circuit-icon').boundingBox()
    const nameBox=await identity.locator('.response-provider').boundingBox(),timeBox=await process.locator('.response-process-clock .response-process-title').boundingBox()
    expect(Math.abs(logoBox!.x-brainBox!.x),'model and process icons align').toBeLessThan(1)
    expect(Math.abs(nameBox!.x-timeBox!.x),'model and status labels align').toBeLessThan(1)
    expect(logoBox!.width,'brand logo stays compact').toBeLessThanOrEqual(22)
    const titleSize=await phase.locator('.response-process-title').evaluate(e=>parseFloat(getComputedStyle(e).fontSize))
    expect(brainBox!.width,'brain icon is larger than its label').toBeGreaterThan(titleSize)
    expect(await identity.locator('.response-provider').evaluate(e=>getComputedStyle(e).fontWeight)).toBe('500')
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','true')
    expect(await process.locator('.brain-circuit-brain').evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
    expect(await process.locator('.brain-circuit-wires').evaluate(e=>e.getAnimations({subtree:true}).length)).toBeGreaterThan(0)
    expect((await identity.boundingBox())!.y).toBeLessThan((await process.boundingBox())!.y)
    await expect(page.locator('.waiting')).toHaveCount(0)
    await expect(phase).toHaveAttribute('aria-expanded','false')
    await expect(whole).toHaveCount(0)
    await shot(page,'01-conversation-thinking-closed')
    await expect(phase).toContainText('正在运行命令')
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','true')
    expect(await process.locator('.brain-circuit-wires').evaluate(e=>e.getAnimations({subtree:true}).length)).toBeGreaterThan(0)
    await expect(phase).not.toContainText('UNIFIED_DETAIL_OK')
    await expect(process.locator('.response-process-clock')).toContainText('本轮用时')
    await shot(page,'02-conversation-executing-closed')
    await page.emulateMedia({reducedMotion:'reduce'})
    expect(await process.locator('.brain-circuit-wires').evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
    await page.emulateMedia({reducedMotion:'no-preference'})
    await phase.focus();await page.keyboard.press('Enter')
    await expect(phase).toHaveAttribute('aria-expanded','true')
    await expect(page.getByText('假模型已应答：DAWN 的整条链路是通的。',{exact:true})).toBeVisible()
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','false')
    expect(await process.locator('.brain-circuit-icon').evaluate(e=>e.getAnimations({subtree:true}).length)).toBe(0)
    await expect(page.locator('.response-process')).toHaveCount(1)
    await expect(page.locator('.completed-process-head')).toHaveCount(0)
    await expect(page.locator('.turn.agent .who')).toHaveCount(0)
    await expect(whole).toHaveAttribute('aria-expanded','false')
    await whole.click()
    await expect(phase).toHaveAttribute('aria-expanded','true')
    await expect(process.locator('.tool')).toHaveCount(2)
    const kinds=await process.locator('.response-process-body').evaluate(e=>Array.from(e.querySelectorAll('.response-thought, .tool')).map(x=>x.classList.contains('response-thought')?'thought':'tool'))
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
    await expect.poll(async()=>readyPrompt('shell', stripVTControlCharacters(await screen.innerText()), false)).toBe(true)
    await pane.getByRole('button',{name:'DAWN 模式',exact:true}).click();await expect(screen).toContainText('> DAWN')
    await input.focus();await page.keyboard.type('检查目录和环境');await page.keyboard.press('Enter')
    const logo=pane.locator('.terminal-model-anchor .service-mark').last(),brain=pane.locator('.terminal-thinking-anchor .brain-circuit-icon').last()
    await expect(logo).toHaveAttribute('data-service-mark','deepseek');await expect(brain).toHaveAttribute('data-active','true')
    expect((await logo.boundingBox())!.y).toBeLessThan((await brain.boundingBox())!.y)
    expect((await brain.boundingBox())!.y-(await logo.boundingBox())!.y,'blank line separates identity and process').toBeGreaterThanOrEqual((await logo.boundingBox())!.height*1.8)
    await shot(page,home?'06-home-thinking':'04-terminal-thinking')
    await expect(screen).toContainText('正在执行')
    await expect(brain).toHaveAttribute('data-active','true')
    expect(await brain.locator('.brain-circuit-wires').evaluate(e=>e.getAnimations({subtree:true}).length)).toBeGreaterThan(0)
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

test.describe('compact process lifecycle',()=>{
  test.use({dawnOptions:{toolCall:{toolName:'bash',args:{command:'sleep 3; printf COMPACT_DONE'}}}})
  test('an untouched process stays closed on completion',async({dawn})=>{
    const {page}=dawn;await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill('检查执行进度');await page.getByRole('button',{name:'发送',exact:true}).click()
    const process=page.locator('.response-process').last(),head=process.locator('.response-process-head')
    await expect(process.locator('.response-phase-head')).toHaveAttribute('aria-expanded','false')
    await expect(head).toHaveCount(0)
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','true')
    await expect(process.locator('.response-process-clock')).toContainText('本轮用时')
    await expect(page.getByText('假模型已应答：DAWN 的整条链路是通的。',{exact:true})).toBeVisible()
    await expect(process.locator('.response-process-clock')).toContainText('总用时')
    await expect(head).toHaveAttribute('aria-expanded','false')
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','false')
    await shot(page,'09-completed-closed')
  })
})

test.describe('compact failure summary',()=>{
  test.use({dawnOptions:{toolCall:{toolName:'bash',args:{command:'sleep 2; printf COMPACT_ERROR >&2; exit 1'}}}})
  test('keeps failures visible while details remain closed',async({dawn})=>{
    const {page}=dawn;await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill('检查失败提示');await page.getByRole('button',{name:'发送',exact:true}).click()
    const process=page.locator('.response-process').last(),head=process.locator('.response-process-head')
    await expect(head.locator('.response-process-failed')).toContainText('1 条失败')
    await expect(head).toHaveAttribute('aria-expanded','false')
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','false')
    await shot(page,'10-failed-closed')
    await head.click();await process.locator('.response-phase-head').click()
    await process.locator('.tool-head').click();await expect(process).toContainText('COMPACT_ERROR')
  })
})

test.describe('compact interrupted summary',()=>{
  test.use({dawnOptions:{toolCall:{toolName:'bash',args:{command:'sleep 30'}}}})
  test('stops animation and distinguishes cancellation from tool failure',async({dawn})=>{
    const {page}=dawn;await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill('检查停止状态');await page.getByRole('button',{name:'发送',exact:true}).click()
    const process=page.locator('.response-process').last()
    await expect(process.locator('.response-process-title')).toContainText('正在运行命令')
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','true')
    await page.locator('main.main').getByRole('button',{name:'停止',exact:true}).click()
    await expect(process.locator('.response-process-head')).toContainText('已停止')
    await expect(process.locator('.brain-circuit-icon')).toHaveAttribute('data-active','false')
    await expect(process.locator('.response-process-failed')).toHaveCount(0)
    await shot(page,'11-stopped-closed')
  })
})

test.describe('science process files and announced next step', () => {
  test.use({ dawnOptions: {
    gitInit: true,
    thinkingBeforeTools: true,
    thinkingHoldMs: 1400,
    toolCall: [
      { toolName: 'todo_write', args: { todos: [
        { content: '核对样点数据', status: 'in_progress' },
        { content: '绘制利用强度分布图', status: 'pending' },
      ] } },
      { toolName: 'read', args: { path: 'samples.csv' }, thinking: '先检查 CSV 中样点的利用强度分级。' },
      {
        toolName: 'bash',
        args: { command: 'Rscript plot.R', description: '生成草地利用强度分布图' },
        thinking: '样点分为低、中、高三级，可以按等级汇总样点数量。',
        say: '接下来运行 R 脚本生成分布图，并核对样点总数。',
      },
    ],
    reply: '已核对样点并生成利用强度分布图。',
  } })

  test('opens the real CSV, R script, execution log and PDF from inside the same process', async ({ dawn }) => {
    test.skip(spawnSync('Rscript', ['--version']).status !== 0, 'Rscript is unavailable')
    const { page, workspace } = dawn
    writeFileSync(join(workspace, 'samples.csv'), 'sample,intensity\nSAMPLE_001,low\nSAMPLE_002,high\nSAMPLE_003,medium\n')
    writeFileSync(join(workspace, 'plot.R'), [
      'Sys.sleep(7)',
      'input <- read.csv("samples.csv")',
      'pdf("intensity-distribution.pdf", width=7, height=4)',
      'barplot(table(input$intensity), main="Grassland utilization intensity", ylab="Samples", col="#16786D")',
      'invisible(dev.off())',
      'cat("PLOT_READY: ", nrow(input), " samples\\n", sep="")',
    ].join('\n'))
    await 在项目里开会话(page)
    await 等进了对话(page)
    await page.getByPlaceholder(/输入问题/).fill('检查样点数据并生成草地利用强度分布图。')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    const process = page.locator('.response-process').last()
    const whole = process.locator('.response-process-head')
    const prior = process.getByRole('button', { name: '更新任务清单、读取了文件', exact: true })
    const current = process.getByRole('button', { name: '正在运行命令 · 生成草地利用强度分布图', exact: true })
    const next = process.locator('.response-progress')
    await expect(current).toHaveAttribute('aria-expanded', 'false')
    await expect(prior).toHaveAttribute('aria-expanded', 'false')
    await expect(whole).toHaveCount(0)
    await expect(next).toContainText('接下来运行 R 脚本生成分布图')
    await expect(process.locator('.response-process-clock')).toContainText('本轮用时')
    await expect(process.locator('.response-process-body')).toHaveCount(0)
    await shot(page, '12-science-running-collapsed', process)
    await prior.click()
    await expect(process.getByRole('button', { name: 'samples.csv', exact: true })).toBeVisible()
    await expect(process.locator('.response-thought-preview').first()).toContainText('先检查 CSV 中样点的利用强度分级')
    await expect(process.locator('.response-thought-preview').last()).toContainText('可以按等级汇总样点数量')
    await expect(current).toHaveAttribute('aria-expanded', 'false')
    await current.click()
    await expect(process.locator('[data-tool-name="bash"] .tool-head')).toContainText('生成草地利用强度分布图')
    await expect(process.locator('[data-tool-name="bash"] .tool-head')).not.toContainText('Rscript')
    await expect(next).toBeVisible()
    await expect(process.locator('.response-process-clock')).toBeInViewport({ ratio: 1 })
    await shot(page, '13-science-running-expanded', process)
    await expect(page.getByText('已核对样点并生成利用强度分布图。', { exact: true })).toBeVisible()
    await expect(process.locator('.response-process-clock')).toContainText('总用时')
    await expect(whole).toHaveAttribute('aria-expanded', 'false')
    await expect(next).toHaveCount(0)
    await shot(page, '17-science-completed-collapsed')
    await whole.click()
    await expect(prior).toHaveAttribute('aria-expanded', 'true')
    await expect(process.getByRole('button', { name: '运行了命令 · 生成草地利用强度分布图', exact: true })).toHaveAttribute('aria-expanded', 'true')
    await process.getByRole('button', { name: 'samples.csv', exact: true }).click()
    await expect(page.locator('.file-preview')).toContainText('SAMPLE_001')
    await process.getByRole('button', { name: 'plot.R', exact: true }).click()
    await expect(page.locator('.file-preview')).toContainText('read.csv')
    await expect(process.locator('.response-thought-label').first()).toHaveCSS('white-space', 'nowrap')
    await prior.click()
    await process.locator('[data-tool-name="bash"] .tool-head').click()
    await expect(process.locator('.tool-input').last()).toHaveText('Rscript plot.R')
    const log = process.locator('.tool-result')
    await expect(log).toContainText('PLOT_READY: 3 samples')
    await log.scrollIntoViewIfNeeded()
    await expect(log).toBeInViewport({ ratio: 1 })
    await page.mouse.move(0, 0)
    await shot(page, '14-science-log-and-script')
    await process.getByRole('button', { name: 'intensity-distribution.pdf', exact: true }).click()
    await expect(page.locator('.artifacts-preview .pdf-page canvas[data-rendered="true"]')).toBeVisible()
    expect(readFileSync(join(workspace, 'intensity-distribution.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
    await shot(page, '15-science-generated-pdf')
  })
})

test.describe('confirmation remains visible when the process is closed', () => {
  test.use({ dawnOptions: { thinking: '先检查是否获准执行。', thinkingBeforeTools: true } })
  test('keeps waiting for approval on the collapsed header, then clears it on denial', async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    await page.locator('.composer-tools .perm-pill-trigger').click()
    await page.getByRole('menuitemradio', { name: /^请求批准/ }).click()
    await page.getByPlaceholder(/输入问题/).fill('演一次权限')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    const card = page.locator('.perm-card')
    await expect(card).toBeVisible()
    const process = page.locator('.response-process').last()
    const head = process.locator('.response-phase-head').filter({ hasText: '等待确认' })
    await expect(head).toHaveAttribute('aria-expanded', 'false')
    await expect(head).toContainText('等待确认')
    await expect(process.locator('.response-process-clock')).toContainText('本轮用时')
    await shot(page, '16-confirmation-collapsed')
    await card.getByRole('button', { name: '拒绝', exact: true }).click()
    await expect(process.locator('.response-process-waiting')).toHaveCount(0)
    await expect(process.locator('.response-process-clock')).toContainText('总用时')
  })
})
