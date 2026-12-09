import { afterEach, expect, it, vi } from 'vitest'
import { Terminal as Headless } from '@xterm/headless'
import type { Terminal } from '@earendil-works/pi-tui'
import { CliTui } from '../../src/cli/tui.js'
import { visibleWidth } from '@earendil-works/pi-tui'

const cleanup: (() => void)[] = []
it('omits default-inheritance wording from the desktop footer and keeps tokens on one row',async()=>{
  const f=fixture(80,28,true)
  f.ui.setPermissions({current:'inherit',effective:'allow-all'})
  f.ui.setPlanState({planning:false})
  f.ui.setUsage({input:4600,output:14700,cacheRead:1090000,turns:5,tools:70,toolMs:831000})
  await f.flush()
  expect(f.text()).not.toContain('跟随默认')
  const row=f.text().split('\n').find(x=>x.includes('输入 4.6k'))!
  expect(row).toContain('输出 14.7k');expect(row).toContain('缓存 1.09M');expect(row).toContain('命中 100%')
  const frame=JSON.parse([...f.bytes().matchAll(/\x1b\]777;dawn-context;([^\x07]+)\x07/g)].at(-1)![1]!)
  expect(frame.row).toBe(27);expect(frame.col+frame.width).toBeLessThanOrEqual(80)
  f.resize(180,28);await f.flush()
  expect(f.text()).toContain('完全访问权限')
  expect(f.text()).not.toContain('（跟随默认）')
})
it('animates the desktop circuit for thoughts and tools, then stops on output or host idle', async () => {
  const f = fixture(100, 38, true)
  f.ui.thinking('检查目录与参数'); await f.flush()
  const frame = () => JSON.parse([...f.bytes().matchAll(/\x1b\]777;dawn-thinking;([^\x07]+)\x07/g)].at(-1)![1]!)
  expect(f.text()).toContain('正在思考'); expect(frame().some((x: any) => x.active)).toBe(true)
  f.ui.reply('开始检查'); await f.flush()
  expect(frame().every((x: any) => !x.active)).toBe(true)
  f.ui.thinking('复核结果'); f.ui.toolStart({toolCallId:'thought-tool',toolName:'bash',input:{command:'pwd'}}); await f.flush()
  expect(frame().some((x: any) => x.active)).toBe(true)
  f.ui.thinking('最后确认'); f.ui.setState({busy:false}); await f.flush()
  expect(frame().every((x: any) => !x.active)).toBe(true)
  expect(f.bytes()).not.toMatch(/[🧠🤖]/u)
})

it('clicks tool group and individual detail headers without sending or changing a draft', async () => {
  const f = fixture(100, 42)
  for (const id of ['one','two']) {
    f.ui.toolStart({toolCallId:id,toolName:'bash',input:{command:'echo '+id}})
    f.ui.toolEnd({toolCallId:id,toolName:'bash',isError:false,text:'DETAIL_'+id,truncated:false})
  }
  f.input('KEEP_DRAFT'); await f.flush()
  const click = async (label: string) => {
    const y = f.text().split('\n').findIndex(x=>x.includes(label))+1
    expect(y).toBeGreaterThan(0)
    f.input(`\x1b[<0;6;${y}M`); f.input(`\x1b[<0;6;${y}m`); await f.flush()
  }
  expect(f.text()).toContain('已执行 2 步 · Shell')
  await click('已执行 2 步')
  await click('echo one')
  expect(f.text()).toContain('DETAIL_one'); expect(f.text()).not.toContain('DETAIL_two')
  const lines=f.text().split('\n'),groupLine=lines.find(x=>x.includes('已执行 2 步'))!,stepLine=lines.find(x=>x.includes('运行命令')&&x.includes('⌄'))!,resultLine=lines.find(x=>x.includes('DETAIL_one'))!
  const indent=(line:string)=>line.length-line.trimStart().length
  expect(indent(stepLine)).toBeGreaterThan(indent(groupLine))
  expect(indent(resultLine)).toBeGreaterThan(indent(stepLine))
  expect(f.text().match(/echo one/g)).toHaveLength(1)
  f.ui.toolStart({toolCallId:'three',toolName:'bash',input:{command:'echo three'}}); await f.flush()
  expect(f.text()).toContain('DETAIL_one')
  await click('正在执行')
  expect(f.text()).not.toContain('DETAIL_one')
  expect(f.ui.draft()).toBe('KEEP_DRAFT'); expect(f.submit).not.toHaveBeenCalled()
})
it('keeps thought anchors aligned after scrolling and out of search overlays',async()=>{
  const f=fixture(90,20,true)
  for(let i=0;i<12;i++){f.ui.user('历史问题 '+i);f.ui.reply('历史答复 '+i);f.ui.finish()}
  f.ui.thinking('当前真实思考');await f.flush()
  const frame=()=>JSON.parse([...f.bytes().matchAll(/\x1b\]777;dawn-thinking;([^\x07]+)\x07/g)].at(-1)![1]!) as {row:number;active:boolean}[]
  expect(frame()).toHaveLength(1)
  const row=frame()[0]!.row
  expect(f.text().split('\n')[row]).toContain('正在思考')
  f.input(`\x1b[<0;9;${row+1}M`);f.input(`\x1b[<0;9;${row+1}m`);await f.flush()
  expect(f.text()).toContain('当前真实思考')
  f.input('\x12');await f.flush();expect(frame()).toHaveLength(0)
  f.input('\x1b');await f.flush();expect(frame()).toHaveLength(1)
  f.resize(45,16);await f.flush();expect(frame()[0]!.row).toBeLessThan(11)
  f.ui.stop();expect(frame()).toHaveLength(0)
})
it('keeps numbered question choices and restores the same submitted answers from native history', async () => {
  const f = fixture(100, 36)
  const record = { requestId: 'tui-question', state: 'pending' as const, questions: [{ id: 'scope', question: '选择分析范围？', options: [{ label: '全部样本', description: '保留全部样本。' }, { label: '健康组' }] }] }
  f.ui.question(record); f.ui.setState({ busy: true, question: true }); await f.flush()
  expect(f.text()).toContain('选择分析范围？')
  expect(f.text()).not.toContain('需要你确认')
  expect(f.text()).toContain('1. 全部样本 · 保留全部样本。')
  f.input('1'); f.input('\r')
  expect(f.submit).toHaveBeenCalledExactlyOnceWith('1')
  expect(f.text()).not.toContain('❯ 1')
  const done = { ...record, state: 'answered' as const, answer: { answers: [{ id: 'scope', selected: ['全部样本'] }] } }
  f.ui.question(done); await f.flush()
  expect(f.text()).toContain('已提交答案')
  expect(f.text()).toContain('✓ 已选：全部样本')
  const restored = fixture(100, 36)
  restored.ui.restore({ items: [{ kind: 'question', question: done }], pictures: [], truncated: false }); await restored.flush()
  expect(restored.text()).toContain('已提交答案')
  expect(restored.text()).toContain('✓ 已选：全部样本')
})
it('reports an unreadable planning state without pretending planning is disabled or clearing the draft', async () => {
  const f = fixture(120, 28)
  f.input('KEEP_PLAN_READ_DRAFT'); f.ui.setPlanState(undefined); await f.flush()
  expect(f.text()).toContain('方案状态未读取')
  expect(f.ui.draft()).toBe('KEEP_PLAN_READ_DRAFT')
})
it('renders the full plan Markdown, updates that version in place, and preserves a later draft', async () => {
  const f = fixture(110, 38)
  const plan = { type: 'plan' as const, id: 'plan:p1', planId: 'p1', version: 1, title: '分组分析方案', markdown: '## 问题与假设\n比较两组。\n## 图\n绘制散点图。', status: 'proposed' as const }
  f.ui.setPlanState({ planning: true, plan }); await f.flush()
  expect(f.text()).toContain('先出方案（只看不改）')
  expect(f.text()).toContain('分组分析方案'); expect(f.text()).toContain('比较两组。')
  expect(f.text()).toContain('/plan approve p1'); expect(f.text()).toContain('/plan discard p1')
  f.input('KEEP_LATER_DRAFT')
  f.ui.setPlanState({ planning: false, plan: { ...plan, status: 'approved', savedPath: 'analysis/plans/a.md' } }); await f.flush()
  expect(f.text()).toContain('已批准'); expect(f.text()).not.toContain('/plan approve p1')
  expect(f.text().match(/分组分析方案/g)).toHaveLength(1)
  expect(f.ui.draft()).toBe('KEEP_LATER_DRAFT')
  expect(f.ui.recoverDraft('UNSENT_EXECUTION')).toBe(false)
  expect(f.ui.draft()).toBe('KEEP_LATER_DRAFT')
})
it('restores plan cards with their status and keeps /plan out of user input history', async () => {
  const f = fixture(100, 32)
  f.ui.restore({ items: [{ kind: 'plan', plan: { planId: 'saved', version: 2, title: '历史方案', markdown: '## 图\n旧图', status: 'discarded' } }], pictures: [], truncated: false }); await f.flush()
  expect(f.text()).toContain('历史方案'); expect(f.text()).toContain('没采用')
  f.input('/plan'); f.input('\r'); await f.flush()
  expect(f.text()).not.toContain('❯ /plan')
  f.input('\x12'); f.input('/plan'); await f.flush()
  expect(f.text()).toContain('还没有输入历史')
})
it.each(['/exit', '/permissions deny-risky', '/plan', '/plan 比较数据并绘图'])('Enter submits the complete local command %s despite an older asynchronous slash candidate', async command => {
  const f = fixture(120, 28)
  f.input('/'); await f.flush()
  for (const char of command.slice(1)) f.input(char)
  f.input('\r'); await f.flush()
  expect(f.submit).toHaveBeenCalledExactlyOnceWith(command)
  expect(f.ui.draft()).toBe('')
})
it('searches sent input and restores the exact multiline draft without sending it', async () => {
  const f = fixture(100, 28)
  f.input('旧问题 数据规模'); f.input('\r')
  f.input('第二条'); f.input('\x1b[13;2u'); f.input('中文换行'); f.input('\r')
  f.input('KEEP_DRAFT'); f.input('\x12'); await f.flush()
  expect(f.text()).toContain('搜索输入历史'); expect(f.text()).toContain('旧问题 数据规模')
  f.input('中文'); await f.flush(); expect(f.text()).toContain('第二条')
  f.input('\r'); await f.flush()
  expect(f.ui.draft()).toBe('第二条\n中文换行'); expect(f.submit).toHaveBeenCalledTimes(2)
})
it('cancels history search without losing a busy draft, and does not leak search keys into the Agent', async () => {
  const f = fixture(80, 24); f.input('ORIGINAL_QUESTION'); f.input('\r')
  f.ui.setState({ busy: true }); f.input('KEEP_BUSY_DRAFT'); f.input('\x12'); f.input('MISSING_HISTORY'); await f.flush()
  expect(f.text()).toContain('没有匹配的输入'); f.input('\r'); expect(f.submit).toHaveBeenCalledTimes(1)
  f.input('\x1b'); await f.flush(); expect(f.ui.draft()).toBe('KEEP_BUSY_DRAFT')
  f.input('\x1b[102;6u'); f.input('ORIGINAL_QUESTION'); await f.flush()
  expect(f.text()).toContain('1/1'); f.input('\x03'); expect(f.ui.draft()).toBe('KEEP_BUSY_DRAFT'); expect(f.interrupt).not.toHaveBeenCalled()
  f.input('\x1b'); await f.flush(); expect(f.submit).toHaveBeenCalledTimes(1)
})
it('searches restored user input but never adopts assistant or tool output as input history', async () => {
  const f = fixture(100, 28)
  f.ui.restore({ items: [{ kind: 'text', who: 'user', text: '原图里有什么？' }, { kind: 'text', who: 'agent', text: 'ASSISTANT_ONLY' }] as never, pictures: [], truncated: false })
  f.input('\x12'); f.input('原图'); await f.flush(); expect(f.text()).toContain('1/1')
  f.input('\r'); expect(f.ui.draft()).toBe('原图里有什么？'); expect(f.submit).not.toHaveBeenCalled()
})
it.each(['\x12', '\x1b[102;6u'])('keeps image decorations out of the search overlay and restores them after %s closes', async key => {
  const f = fixture(100, 28); f.ui.image({ id: 'original-picture', name: 'original.png' }); await f.flush()
  const frame = () => JSON.parse([...f.bytes().matchAll(/\x1b\]777;dawn-viewport;([^\x07]+)\x07/g)].at(-1)![1]!)
  expect(frame().images).toHaveLength(1)
  f.input(key); await f.flush(); expect(frame().images).toHaveLength(0)
  f.input('\x1b'); await f.flush(); expect(frame().images).toHaveLength(1)
})
it('refreshes the alternate-screen keyframe while search is open without consuming the draft', async () => {
  const f = fixture(100, 28); f.input('KEEP_KEYFRAME_DRAFT'); f.input('\x12'); await f.flush()
  const entries = () => [...f.bytes().matchAll(/\x1b\[\?1049h/g)].length
  const before = entries(); f.input('\x0c'); await f.flush()
  expect(entries()).toBeGreaterThan(before); expect(f.text()).toContain('搜索输入历史')
  f.input('\x1b'); expect(f.ui.draft()).toBe('KEEP_KEYFRAME_DRAFT'); expect(f.submit).not.toHaveBeenCalled()
})
it('shows onboarding at the top and a non-editable first prompt hint that disappears on typing', async () => {
  const f = fixture(140, 28); await f.flush()
  const rows = f.text().split('\n'), prompt = rows.findIndex(row => row.includes('> DAWN'))
  expect(rows[prompt]).toContain('Enter 发送 · Shift/Alt+Enter 换行 · Tab 补全建议/展开工具 · /exit 返回 Shell')
  expect(rows.slice(0, 6).join('')).toContain('/exit 返回 Shell')
  expect(rows[prompt - 2]).not.toContain('Enter 发送')
  expect(f.ui.draft()).toBe(''); f.input('\r'); expect(f.submit).not.toHaveBeenCalled()
  f.input('新的问题'); await f.flush()
  expect(f.text().split('\n').find(row => row.includes('> DAWN'))).toContain('> DAWN 新的问题')
  expect(f.text().split('\n').find(row => row.includes('> DAWN'))).not.toContain('Enter 发送')
})
it('frames the introduction with hashes and scrolls it away with conversation content', async () => {
  const f = fixture(100, 28); await f.flush()
  const rows = f.text().split('\n')
  expect(rows[0]).toMatch(/^#{7,}\s*$/); expect(rows[5]).toMatch(/^#{7,}\s*$/)
  expect(rows[1]).toContain('DAWN Science · deepseek-flash')
  f.input('KEEP_SCROLL_DRAFT')
  f.ui.reply(Array.from({ length: 70 }, (_, i) => `FLOWING_REPLY_${i}`).join('\n\n')); await f.flush()
  expect(f.text()).toContain('FLOWING_REPLY_69'); expect(f.text()).not.toContain('DAWN Science')
  expect(f.text()).not.toContain('Enter 发送'); expect(f.text()).not.toMatch(/^#{7,}/m)
  for (let i = 0; i < 30; i++) f.input('\x1b[5~')
  await f.flush(); expect(f.text()).toContain('DAWN Science · deepseek-flash')
  expect(f.text().split('\n').filter(row => /^#{7,}\s*$/.test(row))).toHaveLength(2)
  expect(f.ui.draft()).toBe('KEEP_SCROLL_DRAFT'); expect(f.submit).not.toHaveBeenCalled()
  f.input('\x1b[1;5F'); await f.flush(); expect(f.text()).not.toContain('DAWN Science')
})
it.each(['\t', '\x1b[C'])('adopts contextual ghost text with %j without submitting it', async key => {
  const f = fixture(100, 24); f.ui.setSuggestion('检查缺失值'); await f.flush()
  expect(f.text()).toContain('> DAWN  检查缺失值'); expect(f.ui.draft()).toBe('')
  f.input('\r'); expect(f.submit).not.toHaveBeenCalled()
  f.input(key); expect(f.ui.draft()).toBe('检查缺失值'); expect(f.submit).not.toHaveBeenCalled()
  f.input('\r'); expect(f.submit).toHaveBeenCalledWith('检查缺失值')
  f.ui.setState({ busy: true }); f.ui.setSuggestion('旧建议'); await f.flush()
  expect(f.text()).not.toContain('旧建议')
  f.ui.setState({ busy: true, permission: true }); await f.flush()
  expect(f.text()).toContain('需要确认'); f.input('\x1b[C'); expect(f.ui.draft()).toBe('')
})
it('Tab adopts the entire suggestion when the grey preview is clipped, and keeps slash completion', async () => {
  const f = fixture(38, 24), text = '请把按 group 汇总的表格和两张图的绘图代码整理成可直接运行的 Python 脚本。'
  f.ui.setSuggestion(text); await f.flush(); expect(f.ui.draft()).toBe('')
  f.input('\t'); expect(f.ui.draft()).toBe(text); expect(f.submit).not.toHaveBeenCalled()
  f.input('\x03'); f.input('/sta'); f.ui.setSuggestion('不能覆盖命令'); await f.flush()
  await vi.waitFor(() => expect(f.text()).toContain('→ status'))
  f.input('\t')
  expect(f.ui.draft()).toBe('/status '); expect(f.submit).not.toHaveBeenCalled()
})
it('Tab never adopts help text, an existing draft, or a suggestion during a waiting state', async () => {
  const f = fixture(); f.input('\t'); expect(f.ui.draft()).toBe('')
  f.ui.setSuggestion('不能覆盖草稿'); f.input('MY_DRAFT'); f.input('\t'); expect(f.ui.draft()).toBe('MY_DRAFT')
  f.input('\x03')
  for (const state of [{ busy: true }, { busy: false, permission: true }, { busy: false, question: true }]) {
    f.ui.setState(state); f.ui.setSuggestion('隐藏建议'); f.input('\t'); expect(f.ui.draft()).toBe('')
  }
  expect(f.submit).not.toHaveBeenCalled()
})
it('scrolls long replies without painting character scrollbar fragments over the right edge', async () => {
  const f = fixture(40, 20)
  f.ui.reply(Array.from({ length: 80 }, (_, i) => `SCROLL_ROW_${i} 中文内容`).join('\n\n')); await f.flush()
  f.input('\x1b[5~'); await f.flush()
  expect(f.ui.following()).toBe(false)
  expect(f.text()).not.toMatch(/[│┃█]/)
  f.ui.reply('\n\nCLEAN_SCROLL_FINAL'); await f.flush(); expect(f.text()).not.toContain('CLEAN_SCROLL_FINAL')
  f.input('\x1b[1;5F'); await f.flush(); expect(f.text()).toContain('CLEAN_SCROLL_FINAL')
})
it('reserves a centered context button slot and sends only geometry to the embedded UI', async () => {
  const f = fixture(100, 24, true)
  f.ui.setUsage({ context: { model: 'deepseek-flash', usedTokens: 28000, contextWindow: 128000, bytes: { system: 0, tools: 0, history: 0 } } } as never)
  await f.flush()
  const frames = [...f.bytes().matchAll(/\x1b\]777;dawn-context;([^\x07]+)\x07/g)]
  const frame = JSON.parse(frames.at(-1)![1]!)
  expect(frame).toMatchObject({ row: 23, width: 10 }); expect(frame.col + frame.width).toBeLessThanOrEqual(100)
  expect(frame).not.toHaveProperty('usedTokens'); expect(f.text()).not.toContain('上下文 28k')
  f.resize(38, 12); await f.flush()
  const narrow = JSON.parse([...f.bytes().matchAll(/\x1b\]777;dawn-context;([^\x07]+)\x07/g)].at(-1)![1]!)
  expect(narrow.row).toBe(11); expect(narrow.col + narrow.width).toBeLessThanOrEqual(38)
})
it('keeps short-viewport image frames above the editor after the introduction scrolls out', async () => {
  const f = fixture(180, 12); f.ui.image({ id: 'short-picture', name: 'short.png' }); await f.flush()
  const frames = [...f.bytes().matchAll(/\x1b\]777;dawn-viewport;([^\x07]+)\x07/g)]
  const frame = JSON.parse(frames.at(-1)![1]!), prompt = f.text().split('\n').findIndex(row => row.includes('> DAWN'))
  expect(frame.images).toHaveLength(1)
  expect(frame.images[0].row + frame.images[0].height).toBeLessThan(prompt)
})
it('keeps the model and final context visible with the editor in a 38 by 10 terminal', async () => {
  const f = fixture(38, 10)
  f.ui.setUsage({ input: 4600, output: 14700, cacheRead: 1090000, turns: 5, tools: 70, toolMs: 831000,
    context: { model: 'deepseek-flash', usedTokens: 28100, contextWindow: 1000000 } } as never)
  f.input('KEEP_DRAFT'); f.ui.setState({ busy: true, permission: true }); await f.flush()
  expect(f.text()).toContain('> DAWN KEEP_DRAFT'); expect(f.text()).toContain('deepseek-flash')
  expect(f.text()).toContain('命中 100%'); expect(f.text()).toContain('上下文 28.1k / 1.00M（3%）')
})
it('puts hints above the single editor and centers compact cumulative statistics on the final row', async () => {
  const f = fixture(140, 28)
  f.ui.setUsage({ input: 4600, output: 14700, cacheRead: 1090000, turns: 5, tools: 70, toolMs: 831000 })
  f.input('KEEP_DRAFT'); await f.flush()
  const rows = f.text().split('\n'), prompt = rows.findIndex(row => row.includes('> DAWN'))
  const hint = rows.findIndex(row => row.includes('Enter 发送')), stats = rows.findIndex(row => row.includes('输入 4.6k'))
  expect(hint).toBeLessThan(prompt); expect(stats).toBe(rows.length - 1)
  expect(rows[stats]).toContain('5 轮 · 工具 70 次 13 m 51 s · 输入 4.6k · 输出 14.7k · 缓存 1.09M')
  const line = rows[stats]!, left = line.length - line.trimStart().length
  expect(Math.abs(left - (140 - left - visibleWidth(line.trim())))).toBeLessThanOrEqual(1)
  expect(f.text()).not.toContain('就绪 · Enter'); expect(f.ui.draft()).toBe('KEEP_DRAFT')
  f.resize(38, 22); await f.flush()
  expect(f.text()).toContain('> DAWN KEEP_DRAFT'); expect(f.text()).toContain('缓存 1.09M'); expect(f.text()).toContain('命中 100%')
  f.ui.setState({ busy: true }); await f.flush()
  expect(f.text().indexOf('生成中')).toBeLessThan(f.text().indexOf('> DAWN'))
  expect(f.ui.draft()).toBe('KEEP_DRAFT')
  f.resize(38, 10); await f.flush()
  expect(f.text()).toContain('> DAWN KEEP_DRAFT'); expect(f.text()).toContain('缓存 1.09M'); expect(f.text()).toContain('命中 100%')
  f.ui.setState({ busy: false }); await f.flush()
  expect(f.text()).toContain('> DAWN KEEP_DRAFT'); expect(f.text()).toContain('命中 100%')
  f.ui.setState({ busy: true, permission: true }); await f.flush()
  expect(f.text()).toContain('需要确认'); expect(f.text()).toContain('命中 100%')
})
it('keeps cumulative usage below the draft, replaces snapshots, and wraps all fields in narrow terminals', async () => {
  const f = fixture(); await f.flush()
  expect(f.text()).toContain('输入 未提供')
  f.ui.setUsage({ input: 30, output: 6, cacheRead: 70 }); f.input('KEEP_DRAFT'); await f.flush()
  expect(f.text()).toContain('输入 30'); expect(f.text()).toContain('输出 6'); expect(f.text()).toContain('缓存 70'); expect(f.text()).toContain('命中 70%')
  f.ui.setUsage({ input: 30, output: 6, cacheRead: 70 }); await f.flush()
  expect(f.text()).not.toContain('输入 60'); expect(f.ui.draft()).toBe('KEEP_DRAFT')
  f.resize(38, 22); await f.flush()
  expect(f.text()).toContain('缓存 70'); expect(f.text()).toContain('命中 70%'); expect(f.text()).toContain('> DAWN KEEP_DRAFT')
  f.ui.setUsage({ input: 40, output: 8, partial: ['input'] }); await f.flush()
  expect(f.text()).toContain('输入 ≥40'); expect(f.text()).toContain('缓存 未提供'); expect(f.text()).toContain('命中 未提供')
  f.ui.setUsage({ input: 100, output: 8, cacheRead: 0, partial: ['cacheRead'] }); await f.flush()
  expect(f.text()).toContain('缓存 未确认'); expect(f.text()).toContain('命中 未提供'); expect(f.text()).not.toContain('命中 0%')
})
afterEach(() => { for (const close of cleanup.splice(0)) close() })
function fixture(cols = 80, rows = 28, contextButton = false) {
  const screen = new Headless({ cols, rows, allowProposedApi: true }), pending: Promise<void>[] = []
  let receive = (_: string) => {}, resize = () => {}, bytes = ''
  const terminal: Terminal = {
    columns: cols, rows, kittyProtocolActive: false,
    async drainInput() {}, start(input, onResize) { receive = input; resize = onResize }, stop() {},
    write(data) { bytes += data; pending.push(new Promise(resolve => screen.write(data, resolve))) },
    moveBy(lines) { this.write(`\x1b[${Math.abs(lines)}${lines < 0 ? 'A' : 'B'}`) },
    hideCursor() {}, showCursor() {}, clearLine() {}, clearFromCursor() {}, clearScreen() {}, setTitle() {}, setProgress() {},
  }
  const submit = vi.fn(), interrupt = vi.fn(), exit = vi.fn()
  const ui = new CliTui({ model: 'deepseek-flash', workspace: '/work/中文 project', terminal, color: false, contextButton,
    onSubmit: submit, onInterrupt: interrupt, onExit: exit })
  ui.start(); cleanup.push(() => { ui.stop(); screen.dispose() })
  const flush = async () => { ui.renderNow(); await Promise.all(pending.splice(0)) }
  const text = () => Array.from({ length: screen.rows }, (_, i) => screen.buffer.active.getLine(i)?.translateToString(true) ?? '').join('\n')
  return { ui, screen, terminal, submit, interrupt, exit, flush, text, input: (data: string) => receive(data), bytes: () => bytes,
    resize(cols: number, rows: number) { screen.resize(cols, rows); Object.assign(terminal, { columns: cols, rows }); resize() } }
}
it('streams Markdown before idle while the input editor stays below the transcript', async () => {
  const f = fixture(); f.ui.setState({ busy: true }); f.ui.reply('## 检查结果\n\n已经读到 **1200 行**，正在继续。'); await f.flush()
  expect(f.text()).toContain('检查结果'); expect(f.text()).toContain('1200 行'); expect(f.text()).not.toContain('**1200')
  expect(f.text()).toContain('生成中'); expect(f.text().lastIndexOf('> DAWN')).toBeGreaterThan(f.text().indexOf('检查结果'))
  expect(f.screen.buffer.active.type).toBe('alternate')
})
it('submits multiline input once, retains a busy draft, and handles idle Ctrl-C as clear then exit', async () => {
  const f = fixture(); f.input('第一行'); f.input('\x1b[13;2u'); f.input('第二行'); f.input('\r'); await f.flush()
  expect(f.submit).toHaveBeenCalledWith('第一行\n第二行')
  f.ui.setState({ busy: true }); f.input('下一问'); f.input('\r'); await f.flush()
  expect(f.submit).toHaveBeenCalledTimes(1); expect(f.ui.draft()).toBe('下一问')
  f.ui.setState({ busy: false }); f.input('\x03'); expect(f.ui.draft()).toBe(''); expect(f.interrupt).not.toHaveBeenCalled()
  f.input('\x03'); expect(f.interrupt).toHaveBeenCalledOnce()
})
it('keeps the inline prompt outside the draft and aligns cursor, mouse editing and continuation text', async () => {
  const f = fixture(40, 24); f.input('ABCDE'); await f.flush()
  expect(f.text()).toContain('> DAWN ABCDE'); expect(f.screen.buffer.active.cursorX).toBe(12)
  const row = f.screen.buffer.active.cursorY + 1
  f.input(`\x1b[<0;10;${row}M`); f.input(`\x1b[<0;10;${row}m`); f.input('X'); await f.flush()
  expect(f.ui.draft()).toBe('ABXCDE')
  f.input('\x05'); f.input('\x1b[13;2u'); f.input('中文续行'); await f.flush()
  expect(f.text()).toMatch(/> DAWN ABXCDE *\n       中文续行/)
  f.input('\r'); expect(f.submit).toHaveBeenCalledWith('ABXCDE\n中文续行')
})
it.each(['/tmp/example.csv 请分析这个文件', '/Users/example/data.csv', '/help-me 分析数据'])('records and recalls slash-leading user prompts: %s', async text => {
  const f = fixture(); f.input(`\x1b[200~${text}\x1b[201~`); f.input('\r'); await f.flush()
  expect(f.submit).toHaveBeenCalledWith(text)
  expect(f.text()).toContain(text)
  f.input('\x1b[A'); expect(f.ui.draft()).toBe(text)
})
it('keeps only recognized local commands out of the user transcript and history', async () => {
  const f = fixture(); f.input('  /help  '); f.input('\r'); await f.flush()
  expect(f.submit).toHaveBeenCalledWith('/help')
  expect(f.text()).not.toContain('› 你')
  f.input('\x1b[A'); expect(f.ui.draft()).toBe('')
})
it('keeps a pasted multiline paragraph as one turn and can recall it from history', async () => {
  const f = fixture(); f.input('\x1b[200~line one\nline two\x1b[201~'); f.input('\r')
  expect(f.submit).toHaveBeenCalledWith('line one\nline two')
  f.input('\x1b[A'); expect(f.ui.draft()).toBe('line one\nline two')
})
it('summarizes tools, expands them with Tab and keeps failures visible', async () => {
  const f = fixture(); f.ui.toolStart({ toolCallId: 't1', toolName: 'bash', input: { command: 'printf demo' } })
  f.ui.toolEnd({ toolCallId: 't1', toolName: 'bash', isError: false, text: Array.from({ length: 12 }, (_, i) => `RESULT_${i}`).join('\n'), truncated: false })
  await f.flush(); expect(f.text()).not.toContain('RESULT_0'); expect(f.text()).not.toContain('RESULT_11'); expect(f.text()).toContain('已执行 1 步')
  f.input('\t'); await f.flush(); expect(f.text()).toContain('RESULT_11')
  f.ui.toolStart({ toolCallId: 't2', toolName: 'read', input: { path: '/missing' } })
  f.ui.toolEnd({ toolCallId: 't2', toolName: 'read', isError: true, text: 'ENOENT missing', truncated: false })
  await f.flush(); expect(f.text()).toContain('失败'); expect(f.text()).toContain('ENOENT')
})
it('uses only a prompt marker for historical questions and a light bullet for streamed answers', async () => {
  const f = fixture(); f.input('你是什么模型？'); f.input('\r'); f.ui.reply('我是 DeepSeek Flash。'); await f.flush()
  expect(f.text()).toContain('❯ 你是什么模型？'); expect(f.text()).toContain('我是 DeepSeek Flash。'); expect(f.text()).toContain('● deepseek-flash')
  expect(f.text()).not.toContain('› 你'); expect(f.text()).not.toContain('● DAWN'); expect(f.text()).not.toContain('你：')
  f.resize(38, 20); f.ui.reply('\n\n```python\nprint("STILL_CODE")\n```'); await f.flush()
  expect(f.text()).toContain('STILL_CODE'); expect(f.text()).toContain('> DAWN')
})
it('keeps recovered errors and original-output links visible with collapsed tools', async () => {
  const f = fixture(100, 32)
  f.ui.restore({ items: [
    { kind: 'tool', id: 'failed', name: 'read', input: { path: '/missing' }, result: 'RESTORED_ENOENT', isError: true },
    { kind: 'tool', id: 'trimmed', name: 'bash', input: { command: 'cat huge' }, result: 'part', truncated: true, fullOutputPath: '/tmp/full-output' },
  ] as never, pictures: [], truncated: false })
  await f.flush()
  expect(f.text()).toContain('失败'); expect(f.text()).toContain('RESTORED_ENOENT')
  expect(f.text()).toContain('工具输出已截断'); expect(f.text()).toContain('/tmp/full-output')
})
it('scrolls without stealing the reader back on streamed output and resumes on Ctrl-End', async () => {
  const f = fixture(); f.ui.reply(Array.from({ length: 70 }, (_, i) => `line ${i}`).join('\n\n')); await f.flush()
  f.input('\x1b[5~'); await f.flush(); const before = f.ui.following()
  f.ui.reply('\n\nNEW_BOTTOM'); await f.flush(); expect(before).toBe(false); expect(f.ui.following()).toBe(false); expect(f.text()).not.toContain('NEW_BOTTOM')
  f.input('\x1b[1;5F'); await f.flush(); expect(f.text()).toContain('NEW_BOTTOM'); expect(f.ui.following()).toBe(true)
})
it('uses only current visible image positions and restores the Shell buffer on stop', async () => {
  const f = fixture(70, 30); f.ui.image({ id: '58b52380-f46a-4a64-8450-f66a696571c4', name: 'plot.png' }); await f.flush()
  const frames = [...f.bytes().matchAll(/\x1b\]777;dawn-viewport;([^\x07]+)\x07/g)]
  const frame = JSON.parse(frames.at(-1)![1]!); expect(frame.images).toHaveLength(1)
  expect(frame.images[0].row + frame.images[0].height).toBeLessThan(24)
  f.resize(40, 18); await f.flush(); expect(f.text()).toContain('DAWN'); expect(f.text()).toContain('> DAWN')
  f.ui.stop(); await Promise.all([]); await f.flush(); expect(f.screen.buffer.active.type).toBe('normal')
})
it('never lets model content execute screen, title, clipboard or image control sequences', async () => {
  const f = fixture(); f.ui.reply('\x1b[2JSAFE\x1b]0;injected-title\x07\x1b]777;dawn-image;fake\x07'); await f.flush()
  expect(f.text()).toContain('SAFE'); expect(f.bytes()).not.toContain('injected-title'); expect(f.bytes()).not.toContain('dawn-image;fake')
})
it('reconstructs the alternate viewport on Ctrl-L after a trimmed terminal snapshot lost its screen mode', async () => {
  const f = fixture(); f.ui.reply('STILL_CURRENT_CONTEXT'); await f.flush()
  f.terminal.write('\x1b[?1049l'); await f.flush(); expect(f.screen.buffer.active.type).toBe('normal')
  f.input('\x0c'); await f.flush()
  expect(f.screen.buffer.active.type).toBe('alternate'); expect(f.text()).toContain('STILL_CURRENT_CONTEXT')
})
it('restores terminal mode if starting input capture fails', async () => {
  const f = fixture(); f.ui.stop(); await f.flush()
  f.terminal.start = () => { throw Error('input capture failed') }
  expect(() => f.ui.start()).toThrow('input capture failed')
  await f.flush(); expect(f.screen.buffer.active.type).toBe('normal')
})
it('NO_COLOR also applies to the scrollbars shown while browsing history', async () => {
  const f = fixture(); f.ui.reply(Array.from({ length: 70 }, (_, i) => `paragraph ${i}`).join('\n\n')); await f.flush()
  f.input('\x1b[5~'); await f.flush()
  expect(f.bytes()).not.toMatch(/\x1b\[(?:3[0-7]|9[0-7])m/)
})
it('reveals a new permission request even when the reader is browsing old output', async () => {
  const f = fixture(); f.ui.reply(Array.from({ length: 70 }, (_, i) => `paragraph ${i}`).join('\n\n')); await f.flush()
  f.input('\x1b[5~'); await f.flush(); expect(f.ui.following()).toBe(false)
  f.ui.notice('CHOICE_VISIBLE 允许这次操作？\n1. 允许\n2. 拒绝'); f.ui.setState({ busy: true, permission: true }); await f.flush()
  expect(f.text()).toContain('CHOICE_VISIBLE'); expect(f.text()).toContain('1. 允许')
})
it('reveals an urgent failure without losing the existing editor draft', async () => {
  const f = fixture(); f.ui.reply(Array.from({ length: 70 }, (_, i) => `paragraph ${i}`).join('\n\n')); await f.flush()
  f.input('\x1b[5~'); f.input('KEEP_DRAFT'); f.ui.notice('URGENT_MODEL_FAILURE', true); await f.flush()
  expect(f.text()).toContain('URGENT_MODEL_FAILURE'); expect(f.ui.draft()).toBe('KEEP_DRAFT')
})
it('refresh restores terminal input modes as well as the alternate screen after snapshot replay', async () => {
  const f = fixture(); await f.flush()
  f.terminal.write('\x1b[?2004l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1004l\x1b[?7h\x1b[?1049l'); await f.flush()
  f.input('\x0c'); await f.flush()
  expect(f.screen.modes.bracketedPasteMode).toBe(true); expect(f.screen.modes.mouseTrackingMode).not.toBe('none')
  expect(f.screen.modes.sendFocusMode).toBe(true); expect(f.screen.modes.wraparoundMode).toBe(false)
})
it('reveals a tool failure received while reading old output', async () => {
  const f = fixture(); f.ui.reply(Array.from({ length: 70 }, (_, i) => `paragraph ${i}`).join('\n\n')); await f.flush()
  f.input('\x1b[5~'); await f.flush(); expect(f.ui.following()).toBe(false)
  f.ui.toolStart({ toolCallId: 'err', toolName: 'read', input: { path: 'missing' } })
  f.ui.toolEnd({ toolCallId: 'err', toolName: 'read', isError: true, text: 'VISIBLE_TOOL_FAILURE', truncated: false }); await f.flush()
  expect(f.text()).toContain('VISIBLE_TOOL_FAILURE'); expect(f.text()).toContain('失败')
})
it('displays live permission tier and treats /permissions as a local command without recording a user turn', async () => {
  const f = fixture(120, 28)
  f.ui.setPermissions({ current: 'inherit', effective: 'ask-risky' })
  await f.flush()
  expect(f.text()).toContain('请求批准')
  f.input('/permissions deny-risky'); f.input('\r'); await f.flush()
  expect(f.submit).toHaveBeenCalledWith('/permissions deny-risky')
  expect(f.text()).not.toContain('› /permissions deny-risky')
  f.ui.setPermissions({ current: 'allow-all', effective: 'allow-all' }); await f.flush()
  expect(f.text()).toContain('完全访问权限')
})
