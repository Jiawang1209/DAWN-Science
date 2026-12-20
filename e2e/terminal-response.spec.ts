import type { Page } from '@playwright/test'
import { stripVTControlCharacters } from 'node:util'
import { DEFAULT_CONFIG_YAML } from '../src/config/loader.js'
import { readyPrompt } from '../src/terminal/commands.js'
import { test, expect, 在项目里开会话, 等进了对话 } from './fixtures.js'

async function openTerminal(page: Page, home: boolean) {
  if (home) {
    await page.getByRole('button', {name:'首页', exact:true}).click()
    await page.getByRole('button', {name:'终端模式', exact:true}).click()
  } else {
    await 在项目里开会话(page)
    await 等进了对话(page)
    await page.getByRole('button', {name:'终端面板', exact:true}).click()
  }
  const pane = page.locator(home ? '.main .terminal-workspace' : '.dock')
  const screen = pane.locator('.xterm-screen')
  const input = pane.locator('.xterm-helper-textarea')
  await expect.poll(async () => readyPrompt('shell', stripVTControlCharacters(await screen.innerText()), false)).toBe(true)
  await pane.getByRole('button', {name:'DAWN 模式', exact:true}).click()
  await expect(screen).toContainText('> DAWN')
  async function ask(text: string) {
    await input.focus()
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  }
  return {pane, screen, input, ask}
}

for (const home of [true, false]) test.describe(home ? '首页终端' : '会话终端面板', () => {
  test.use({dawnOptions:home ? {builtinFlash:true} : {providersYaml:DEFAULT_CONFIG_YAML.replace('agents:\n', `agents:
  demo:
    kind: native
    provider: groq
    model: groq-mock
    capabilities: [chat, exec]
`)}})
  test('闲聊省略工具，分析和终端操作恢复所需能力', async ({dawn}) => {
    const {screen, ask} = await openTerminal(dawn.page, home)
    const cases = [
      ['你好', []],
      ['是的，所以我设置这个白名单限制，你觉得可以吗？', []],
      ['请读取数据并完成回归分析', ['load_tools','read','run_code','todo_write']],
      ['请在终端查看当前目录', ['load_tools','read','terminal_execute','terminal_key','terminal_list','terminal_snapshot','terminal_wait','todo_write']],
      ['谢谢', []],
    ] as const
    for (const [i,[question,names]] of cases.entries()) {
      await ask(question)
      await expect(screen).toContainText((i+1)+' 轮')
      expect(dawn.requests).toHaveLength(i+1)
      const {body} = dawn.requests[i] as {body:{model:string, tools?:{function:{name:string}}[],thinking?:unknown,reasoning_effort?:string}}
      expect(body.model).toBe(home ? 'deepseek-flash' : 'groq-mock')
      expect(body.tools?.map(tool=>tool.function.name).sort() ?? []).toEqual(names)
      expect(body.thinking).toEqual(home ? {type:names.length ? 'enabled' : 'disabled'} : undefined)
      expect(body.reasoning_effort).toBe(home && names.length ? 'high' : undefined)
    }
    await expect(screen).toContainText('已完成')
  })
})

test.describe('终端回复状态', () => {
  test.use({dawnOptions:{builtinFlash:true,firstChunkDelayMs:2000,thinking:'检查白名单的适用范围',thinkingHoldMs:2000,
    reply:'可以，建议先核对目录。请逐项确认白名单上的路径，并检查目录的访问范围。'}})
  test('模型、状态和计时保持在原位，折叠不影响正文和草稿', async ({dawn},info) => {
    const {page} = dawn
    const {pane,screen,input,ask} = await openTerminal(page, true)
    const rows = screen.locator('.xterm-rows>div')
    const brain = pane.locator('.terminal-thinking-anchor .brain-circuit-icon')
    await ask('请慢慢说，检查这个白名单。')
    await expect(screen).toContainText('等待响应', {timeout:1700})
    const row = (await rows.allTextContents()).findIndex(line => line.includes('等待响应'))
    const status = rows.nth(row)
    await expect(screen).toContainText('deepseek-flash')
    await expect(brain).toHaveAttribute('data-active','true')
    const model = pane.locator('.terminal-model-anchor')
    await expect(model).toHaveCount(1)
    const initialOffset = (await brain.boundingBox())!.y - (await model.boundingBox())!.y
    await expect(status).toContainText('1 秒')
    await page.screenshot({path:info.outputPath('waiting.png')})
    await expect(status).toContainText('正在思考')
    await expect(screen).not.toContainText('检查白名单的适用范围')
    const toggle = async () => {
      const box = (await status.boundingBox())!
      await page.mouse.click(box.x+65, box.y+box.height/2)
    }
    await toggle()
    await expect(screen).toContainText('检查白名单的适用范围')
    await expect(status).toContainText('思考过程')
    expect((await brain.boundingBox())!.y - (await model.boundingBox())!.y).toBeCloseTo(initialOffset, 0)
    await expect(screen).toContainText('可以，建议先核对目录')
    await expect(brain).toHaveAttribute('data-active','true')
    await input.focus()
    await page.keyboard.type('KEEP_DRAFT')
    await page.screenshot({path:info.outputPath('expanded.png')})
    await toggle()
    await expect(screen).not.toContainText('检查白名单的适用范围')
    await expect(screen).toContainText('可以，建议先核对目录')
    await expect(screen).toContainText('KEEP_DRAFT')
    await page.screenshot({path:info.outputPath('collapsed.png')})
  })
  test('等待期间中止后清除活动状态，可以继续输入草稿', async ({dawn}) => {
    const {page} = dawn
    const {screen, input, ask} = await openTerminal(page, true)
    await ask('检查白名单')
    await expect(screen).toContainText('等待响应')
    await input.focus()
    await page.keyboard.press('Control+c')
    await expect(screen).toContainText('已停止')
    await expect(screen).not.toContainText('等待响应')
    await expect(screen).not.toContainText('已完成')
    await page.keyboard.type('NEXT_DRAFT')
    await expect(screen).toContainText('> DAWN NEXT_DRAFT')
  })
})
