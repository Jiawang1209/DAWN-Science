import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConversationView,TranscriptRow } from '../../src/ui/views.js'
import { $workStepMode } from '../../src/ui/state/work-steps.js'
import { resetAllState } from '../../src/ui/state/index.js'
import { 滚到并高亮 } from '../../src/ui/search-jump.js'
import type { TranscriptItem, SessionSummary } from '../../src/protocol/index.js'
const session:SessionSummary={sessionId:'response',projectId:'p',agentId:'ds-chat',kind:'native',pinned:false,sortOrder:0,state:'alive',createdAt:'2026-12-05T00:00:00Z'}
const user:TranscriptItem={type:'turn',id:'u',who:'user',text:'检查',final:true}
const tools:TranscriptItem[]=[{type:'tool',id:'t1',name:'bash',input:{command:'pwd'},status:'ok',result:'OK_ONE'},{type:'tool',id:'t2',name:'bash',input:{command:'node -v'},status:'ok',result:'OK_TWO'}]
const answer:TranscriptItem={type:'turn',id:'a',who:'agent',text:'最终回答',final:true,by:'deepseek',model:'deepseek-flash',thinking:'先思考。再整理。',thinkingSegments:[{text:'先思考。'},{text:'再整理。',afterToolCallId:'t2'}],thinkingMs:1000,thinkingActive:false}
beforeEach(()=>{resetAllState();$workStepMode.set('simple')});afterEach(()=>{cleanup();vi.useRealTimers()})
const view=(items:TranscriptItem[])=> <ConversationView session={session} items={items} agentLabel={()=>'DeepSeek'} onSend={()=>{}} />
it('hides an existing row identity when the response header takes over without changing the item',()=>{
  const {container,rerender}=render(<TranscriptRow item={answer} agentId="DeepSeek"/>)
  expect(container.querySelector('.who')).toBeTruthy()
  rerender(<TranscriptRow item={answer} agentId="DeepSeek" hideIdentity/>)
  expect(container.querySelector('.who')).toBeNull()
})
it('puts one branded model header above a unified process and keeps the answer outside',()=>{
  const {container}=render(view([user,...tools,answer]))
  const identity=container.querySelector('.response-identity')!
  expect(identity?.querySelector('[data-service-mark="deepseek"]')).toBeTruthy()
  expect(identity.textContent).toContain('deepseek-flash')
  const process=container.querySelector('.response-process')!
  expect(identity.compareDocumentPosition(process)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(container.querySelectorAll('.response-process')).toHaveLength(1)
  expect(container.querySelector('.completed-process-head')).toBeNull()
  expect(screen.getByText('最终回答').closest('.response-process')).toBeNull()
  fireEvent.click(process.querySelector('.response-process-head')!)
  fireEvent.click(process.querySelector('.response-phase-head')!)
  expect(process.querySelectorAll('.tool')).toHaveLength(2)
  const thoughts=process.querySelectorAll('.response-thought'),toolRows=process.querySelectorAll('.tool')
  expect(thoughts[0]!.compareDocumentPosition(toolRows[0]!)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(toolRows[1]!.compareDocumentPosition(thoughts[1]!)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(container.querySelectorAll('.who-name')).toHaveLength(1) // user remains accessible; model has the shared header
})
it('preserves manual expansion through thinking/tool/output updates and animates during execution',()=>{
  const request={...user,responseTiming:{startedAt:Date.now()-1000}}
  const active={...answer,text:'',final:false,thinkingActive:true}
  const {container,rerender}=render(view([request,active]))
  const head=container.querySelector('.response-phase-head')!
  fireEvent.click(head)
  expect(head.getAttribute('aria-expanded')).toBe('true')
  rerender(view([request,{...tools[0]!,status:'running'} as TranscriptItem,{...active,thinkingActive:false}]))
  expect(container.querySelector('.response-phase-head')?.getAttribute('aria-expanded')).toBe('true')
  expect(container.querySelector('.response-process .brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
  rerender(view([{...request,responseTiming:{...request.responseTiming,endedAt:Date.now()}},...tools,answer]))
  expect(container.querySelector('.response-process-head')?.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(container.querySelector('.response-process-head')!)
  expect(container.querySelector('.response-phase-head')?.getAttribute('aria-expanded')).toBe('true')
})
it('keeps the tool step inside the fold and the brain clock on its own row',()=>{
  const request={...user,responseTiming:{startedAt:Date.now()-5000}} as TranscriptItem
  const {container}=render(view([request,{...tools[0]!,status:'running'} as TranscriptItem]))
  const head=container.querySelector('.response-phase-head')!
  expect(head.getAttribute('aria-expanded')).toBe('false')
  expect(head.textContent).toContain('正在运行命令')
  expect(head.querySelector('.brain-circuit-icon')).toBeNull()
  expect(container.querySelector('.response-process-clock')?.textContent).toMatch(/^本轮用时 /)
  expect(container.querySelector('.response-process-clock .brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
  expect(container.querySelector('.response-process-body')).toBeNull()
  fireEvent.click(head)
  expect(container.querySelector('.tool')?.textContent).toContain('pwd')
})
it('reports a stopped process separately from failures and stops the animation',()=>{
  const stopped={...tools[0]!,status:'error',interrupted:true} as TranscriptItem
  const {container}=render(view([user,stopped,answer]))
  const head=container.querySelector('.response-process-head')!
  expect(head.textContent).toContain('已停止')
  expect(head.textContent).not.toContain('失败')
  expect(head.querySelector('.brain-circuit-icon')).toBeNull()
})
it('starts before any model output and freezes whole-turn time only at the host boundary',()=>{
  vi.useFakeTimers();vi.setSystemTime(10_000)
  const request={...user,responseTiming:{startedAt:5000}}
  const tool={...tools[0]!,status:'ok',startedAt:9000,endedAt:9500} as TranscriptItem
  const {container,rerender}=render(view([request]))
  const clock=()=>container.querySelector('.response-process-clock')?.textContent
  expect(clock()).toBe('等待响应5 秒')
  act(()=>vi.advanceTimersByTime(1000))
  rerender(view([request,tool,answer]))
  expect(clock()).toBe('本轮用时 6 秒')
  rerender(view([{...request,responseTiming:{startedAt:5000,endedAt:11_500}},tool,answer]))
  act(()=>vi.advanceTimersByTime(15_000))
  expect(clock()).toBe('总用时 6.5 秒')
  expect(container.querySelector('.response-process-clock .brain-circuit-icon')?.getAttribute('data-active')).toBe('false')
})
it('leaves old undated runs without a whole-turn clock',()=>{
  const {container}=render(view([user,{...tools[0]!,startedAt:1000,endedAt:2000} as TranscriptItem,answer]))
  expect(container.querySelector('.response-process-clock')).toBeNull()
})
it('shows pending approval and failures on the closed header for the relevant response',()=>{
  const request={...user,responseTiming:{startedAt:Date.now()-5000}} as TranscriptItem
  const prior={...user,id:'earlier'} as TranscriptItem
  const past={...answer,id:'past'} as TranscriptItem
  const failed={...tools[0]!,status:'error',result:'FAILED'} as TranscriptItem
  const {container}=render(<ConversationView session={session} items={[prior,past,request,failed,{...tools[1]!,status:"running"} as TranscriptItem]} onSend={()=>{}} 待答权限={{requestId:'pending',title:'运行脚本',options:[]}} />)
  const heads=container.querySelectorAll('.response-process-head, .response-phase-head')
  expect(heads[0]?.textContent).not.toContain('等待确认')
  expect(heads[1]?.getAttribute('aria-expanded')).toBe('false')
  expect(heads[1]?.textContent).toContain('等待确认')
  expect(heads[1]?.textContent).not.toContain('正在运行命令')
  expect(heads[1]?.textContent).toContain('1 条失败')
})
it('opens workspace inputs and tool-associated artifacts from the event that used them',()=>{
  const onOpenReference=vi.fn()
  const onOpenArtifact=vi.fn()
  const input:TranscriptItem={type:'tool',id:'input',name:'read',input:{path:'data/样点.csv'},status:'ok',result:'raw rows'}
  const run:TranscriptItem={type:'tool',id:'run',name:'bash',input:{command:'Rscript "scripts/plot.R"'},status:'ok',result:'PLOT_READY'}
  const {container}=render(<ConversationView session={session} items={[user,input,run,answer]} onSend={()=>{}} onOpenReference={onOpenReference} onOpenArtifact={onOpenArtifact} artifacts={{artifacts:[{path:'out/分布图.pdf',kind:'pdf',bornRunId:'run-1',bornToolCallId:'run',bornAt:session.createdAt}],unknown:[]}} />)
  fireEvent.click(container.querySelector('.response-process-head')!)
  fireEvent.click(container.querySelector('.response-phase-head')!)
  fireEvent.click(screen.getByRole('button',{name:'data/样点.csv'}))
  fireEvent.click(screen.getByRole('button',{name:'scripts/plot.R'}))
  expect(onOpenReference.mock.calls).toEqual([['data/样点.csv'],['scripts/plot.R']])
  fireEvent.click(screen.getByRole('button',{name:'out/分布图.pdf'}))
  expect(onOpenArtifact).toHaveBeenCalledWith('out/分布图.pdf')
  fireEvent.click(container.querySelector('[data-tool-name="bash"] .tool-head')!)
  expect(screen.getByText('PLOT_READY')).toBeTruthy()
})
it('does not create reasoning for tool-only responses and keeps errors visible in the summary',()=>{
  const failed={...tools[0]!,status:'error',result:'FAILED'} as TranscriptItem
  const {container}=render(view([user,failed,{...answer,thinking:undefined,thinkingSegments:undefined}]))
  expect(container.querySelector('.response-process-head')?.textContent).toContain('1')
  expect(container.querySelector('.response-process-head')?.textContent).toContain('失败')
  expect(container.querySelector('.response-thought')).toBeNull()
})
it('searches the answer itself when its thinking fragments are already expanded',()=>{
  $workStepMode.set('standard')
  const {container}=render(view([user,...tools,answer]))
  expect(container.querySelectorAll('.response-thought')).toHaveLength(2)
  expect(滚到并高亮(container,'a',['最终回答'])).toBe(true)
  expect(container.querySelector('[data-turn-id="a"]')?.getAttribute('data-search-hit')).toBe('true')
  expect(container.querySelector('.response-thought[data-search-hit]')).toBeNull()
})


it('keeps the next step between independently folded phases and prioritizes command purpose',()=>{
  const request:TranscriptItem={...user,responseTiming:{startedAt:1000}}
  const read:TranscriptItem={type:'tool',id:'read',name:'read',input:{path:'samples.csv'},status:'ok',result:'csv rows'}
  const next:TranscriptItem={type:'turn',id:'next',who:'agent',text:'接下来核对图件和源数据是否一致。',thinking:'先核对分组口径。',final:true,progress:true}
  const command = `Rscript plot.R
# ${'long shell input '.repeat(15)}`
  const run:TranscriptItem={type:'tool',id:'run',name:'bash',input:{command,description:'生成样点分布图'},status:'running',result:'PLOT_READY'}
  const {container,rerender}=render(view([request,read,next,run]))
  const process=container.querySelector('.response-process')!
  const [prior,current]=process.querySelectorAll<HTMLButtonElement>('.response-phase-head')
  expect(process.querySelector('.response-process-head')).toBeNull()
  expect(prior?.textContent).toContain('读取了文件')
  expect(current?.textContent).toContain('正在运行命令 · 生成样点分布图')
  expect(current?.textContent).not.toContain('Rscript')
  const progress=screen.getByText('接下来核对图件和源数据是否一致。')
  expect(prior!.compareDocumentPosition(progress)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(progress.compareDocumentPosition(current!)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  fireEvent.click(prior!)
  expect(process.querySelector('.response-thought-preview')?.textContent).toBe('先核对分组口径。')
  expect(current!.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(current!)
  fireEvent.click(prior!)
  expect(process.querySelector('.response-thought')).toBeNull()
  const bash=process.querySelector('[data-tool-name="bash"] .tool-head')!
  expect(bash.textContent).toContain('生成样点分布图')
  expect(bash.textContent).not.toContain('Rscript')
  fireEvent.click(bash)
  expect(process.querySelector('.tool-input')?.textContent).toBe(command)
  expect(process.querySelector('.tool-result')?.textContent).toBe('PLOT_READY')
  expect(screen.getByText('接下来核对图件和源数据是否一致。')).toBeTruthy()

  rerender(view([{...request,responseTiming:{startedAt:1000,endedAt:4500}},read,next,{...run,status:'ok'},answer]))
  const whole=process.querySelector('.response-process-head')!
  expect(whole.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('接下来核对图件和源数据是否一致。')).toBeNull()
  expect(screen.getByText('最终回答')).toBeTruthy()
  expect(process.querySelectorAll('.response-process-clock')).toHaveLength(1)
  expect(process.querySelector('.response-process-clock')?.textContent).toBe('总用时 3.5 秒')
  fireEvent.click(whole)
  const [settledPrior,settledCurrent]=process.querySelectorAll('.response-phase-head')
  expect(settledPrior?.getAttribute('aria-expanded')).toBe('false')
  expect(settledCurrent?.getAttribute('aria-expanded')).toBe('true')
  expect(settledCurrent?.textContent).toContain('运行了命令 · 生成样点分布图')
  expect(screen.getByText('接下来核对图件和源数据是否一致。')).toBeTruthy()
})

it.each(['simple','standard'] as const)('keeps one status line from send through reply in %s mode', mode => {
  $workStepMode.set(mode)
  vi.useFakeTimers()
  vi.setSystemTime(5000)
  const timing = {startedAt:1000, provider:'deepseek', model:'deepseek-flash'}
  const request = {...user, responseTiming:timing}
  const thought = {...answer, text:'', final:false, thinkingActive:true, thinking:'Long English text', thinkingSegments:[{text:'Long English text'}]}
  const {container,rerender} = render(view([request]))
  const clock = container.querySelector('.response-process-clock')!
  expect(container.querySelector('.response-model')?.textContent).toBe('deepseek-flash')
  expect(clock.textContent).toContain('等待响应')
  expect(clock.textContent).toContain('4 秒')
  expect(clock.querySelector('button')).toBeNull()
  act(()=>vi.advanceTimersByTime(13000))
  rerender(view([request,thought]))
  expect(container.querySelector('.response-process-clock')).toBe(clock)
  expect(clock.textContent).toContain('正在思考')
  expect(clock.textContent).toContain('17 秒')
  expect(container.textContent).not.toContain('Long English text')
  const toggle = clock.querySelector('button')!
  fireEvent.click(toggle)
  expect(container.querySelector('.response-thought-text')?.textContent).toBe('Long English text')
  const writing = {...thought,text:'可以',thinkingActive:false}
  rerender(view([request,writing]))
  expect(clock.textContent).toContain('正在回复')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  rerender(view([{...request,responseTiming:{...timing,endedAt:19000}},{...writing,final:true}]))
  expect(container.querySelector('.response-process-clock')).toBe(clock)
  expect(clock.textContent).toContain('思考过程')
  expect(clock.getAttribute('data-active')).toBe('false')
  const brain = clock.querySelector('.brain-circuit-icon')!
  expect(brain.getAttribute('data-active')).toBe('true')
  const elapsed = clock.querySelector('.response-elapsed')!.textContent
  act(()=>vi.advanceTimersByTime(3000))
  expect(clock.querySelector('.response-elapsed')!.textContent).toBe(elapsed)
  expect(clock.querySelector('button')).toBe(toggle)
  fireEvent.click(toggle)
  expect(brain.getAttribute('data-active')).toBe('true')
  expect(container.querySelector('.response-thought-text')).toBeNull()
  expect(screen.getByText('可以')).toBeTruthy()
})

it('skips thinking when the first chunk is an answer and displays the actual responding model',()=>{
  const request = {...user,responseTiming:{startedAt:1,provider:'other',model:'fallback'}}
  const {container}=render(view([request,{...answer,final:false,thinking:undefined,thinkingSegments:undefined}]))
  expect(container.querySelector('.response-model')?.textContent).toBe('deepseek-flash')
  const clock=container.querySelector('.response-process-clock')!
  expect(clock.textContent).toContain('正在回复')
  expect(clock.querySelector('button')).toBeNull()
})

it('shows the pending native echo in the same layout and drops it if sending fails', () => {
  const echo = {...user, id:'echo:1', at:Date.now()}
  const renderItems = (items:TranscriptItem[]) => <ConversationView session={session} items={items}
    model={{provider:'deepseek',model:'deepseek-flash'}} onSend={()=>{}}/>
  const {container,rerender} = render(renderItems([echo]))
  expect(container.querySelector('.response-model')?.textContent).toBe('deepseek-flash')
  expect(container.querySelector('.response-process-title')?.textContent).toBe('等待响应')
  expect(container.querySelector('.waiting')).toBeNull()
  expect(echo).not.toHaveProperty('responseTiming')
  rerender(renderItems([]))
  expect(container.querySelector('.response-process')).toBeNull()
})

const kernel = (id: string, text: string, language: "python" | "R" = "python") => ({
  type: "kernelOutput" as const, id, language, kernelInstanceId: language, kernelRevision: 1,
  output: { kind: "stream" as const, stream: "stdout" as const, text },
})
const run = (id: string, language: "python" | "R") => ({
  type: "tool" as const, id, name: "run_code", status: "ok" as const, input: { language, code: "print(x)" },
})

it("keeps streamed text under its own tool across languages and leaves errors, warnings and figures visible", () => {
  $workStepMode.set("standard")
  const items: TranscriptItem[] = [user, run("py", "python"), run("r", "R"),
    kernel("one", "python first"), kernel("two", "R result", "R"),
    { ...kernel("three", ""), output: {kind:"stream",stream:"stderr",text:"check sample"} },
    { ...kernel("plot", ""), output: {kind:"display",mediaType:"image/png",data:"AAAA",bytes:3,alsoAvailable:[]} },
    { ...kernel("err", ""), output: {kind:"error",ename:"AttributeError",evalue:"legend",traceback:["trace"]} },
  ]
  const {container, rerender} = render(view(items))
  expect(screen.getByText("check sample")).toBeTruthy()
  expect(screen.getByText("AttributeError: legend")).toBeTruthy()
  expect(container.querySelector(".kout-img")).toBeTruthy()
  expect(screen.queryByText("python first")).toBeNull()
  const py = container.querySelector('[data-item-id="py"]')!
  fireEvent.click(py.querySelector(".tool-head")!)
  expect(py.textContent).toContain("python first")
  expect(screen.queryByText("R result")).toBeNull()
  rerender(view([...items, { ...kernel("next",""), output: {kind:"result",mediaType:"text/plain",data:"python next",bytes:11,alsoAvailable:[]} }, answer]))
  expect(py.textContent).toContain("python next")
  fireEvent.click(container.querySelector('[data-item-id="r"] .tool-head')!)
  expect(screen.getByText("R result").closest(".tool")?.getAttribute("data-item-id")).toBe("r")
  expect(screen.getByText("最终回答").closest(".response-process")).toBeNull()
})

it("keeps short manual results and folds long prints once per execution without consuming the next run", () => {
  const manual = { type:"cell" as const, id:"manual", language:"python" as const, status:"ok" as const, code:"print(x)", startedAt:1 }
  const {container} = render(view([user, manual, kernel("part-a","a\nb\nc"), kernel("d","d\ne\nf"),
    {...kernel("short","42"),kernelRevision:2}, answer]))
  expect(screen.getByText("42")).toBeTruthy()
  expect(container.querySelectorAll(".kernel-text-fold")).toHaveLength(1)
  const toggle = screen.getByRole("button", {name:"Python 内核输出"})
  expect(toggle.getAttribute("aria-expanded")).toBe("false")
  expect(container.querySelector(".kernel-text-body")).toBeNull()
  fireEvent.click(toggle)
  expect(container.querySelectorAll(".kernel-text-body .kout-text")).toHaveLength(2)
  fireEvent.click(toggle)
  expect(container.querySelector(".kernel-text-body")).toBeNull()
})

it("keeps a usable disclosure if the tool has scrolled outside the transcript budget", () => {
  const rows = Array.from({length:55}, (_,i) => kernel("part"+i,"row "+i))
  const {container} = render(view([user, run("py","python"), ...rows, answer]))
  expect(container.querySelector(".response-process")).toBeNull()
  fireEvent.click(screen.getByRole("button", {name:"Python 内核输出"}))
  expect(screen.getByText("row 54")).toBeTruthy()
  expect(screen.queryByText("row 0")).toBeNull()
  fireEvent.click(screen.getByRole("button", {name:/显示更早的/}))
  expect(container.querySelector(".kernel-text-fold")).toBeNull()
  fireEvent.click(container.querySelector(".response-process-head")!)
  fireEvent.click(container.querySelector(".response-phase-head")!)
  fireEvent.click(container.querySelector(".tool-head")!)
  expect(container.querySelectorAll(".tool .kout-text")).toHaveLength(55)
})

it("opens the searchable tool return alongside the original kernel text on a search jump", async () => {
  const tool = { ...run("py", "python"), result: "model-only-summary" }
  const items = [user, tool, kernel("out", "kernel-only-table"), answer]
  const { container } = render(<ConversationView session={session} items={items} onSend={() => {}}
    搜索跳到={{sessionId:session.sessionId, itemId:tool.id, nth:0, 词们:["model-only-summary"], 起:1}} />)
  expect(await screen.findByText("model-only-summary")).toBeTruthy()
  expect(container.querySelector(".tool-result")?.closest("details")?.open).toBe(true)
  expect(container.querySelector(".tool .kout-text")?.textContent).toBe("kernel-only-table")
})

it("keeps the standalone console direct even when a print exceeds the chat limit", () => {
  const text = "x".repeat(401)
  const { container } = render(<ConversationView session={{...session,kind:"kernel"}}
    items={[kernel("long",text)]} onSend={() => {}} />)
  expect(container.querySelector(".kout-text")?.textContent).toBe(text)
  expect(container.querySelector(".kernel-text-fold")).toBeNull()
})

it('keeps the Orchestrator summary visible and copyable outside a collapsed model response and treats receipt text literally', () => {
  const summary: TranscriptItem = {
    type: 'researchSummary', id: 'research-summary:plan_' + 'a'.repeat(24) + ':1', at: 123,
    text: 'Orchestrator · 科研结果摘要 · 方案第 1 版\n\n均值\n主要结果 · mean = 2\n产物 · [table.csv](https://example.invalid)',
  }
  const { container } = render(view([user, ...tools, answer, summary]))
  const row = container.querySelector('.turns [data-research-summary]')!
  expect(row.querySelector('.who')?.textContent).toContain('Orchestrator')
  expect(row.closest('.response-process')).toBeNull()
  expect(row.textContent).toContain('mean = 2')
  expect(row.textContent).toContain('[table.csv](https://example.invalid)')
  expect(row.querySelector('a')).toBeNull()
  expect(row.querySelector('button.copy-btn')).toBeTruthy()
  expect(container.querySelectorAll('.response-identity')).toHaveLength(1)
})
