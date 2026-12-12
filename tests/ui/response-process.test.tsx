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
  fireEvent.click(process.querySelector('button')!)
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
  const head=container.querySelector('.response-process-head')!
  fireEvent.click(head)
  expect(head.getAttribute('aria-expanded')).toBe('true')
  rerender(view([request,{...tools[0]!,status:'running'} as TranscriptItem,{...active,thinkingActive:false}]))
  expect(container.querySelector('.response-process-head')?.getAttribute('aria-expanded')).toBe('true')
  expect(container.querySelector('.response-process .brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
  rerender(view([{...request,responseTiming:{...request.responseTiming,endedAt:Date.now()}},...tools,answer]))
  expect(container.querySelector('.response-process-head')?.getAttribute('aria-expanded')).toBe('true')
})
it('keeps the tool step inside the fold and the brain clock on its own row',()=>{
  const request={...user,responseTiming:{startedAt:Date.now()-5000}} as TranscriptItem
  const {container}=render(view([request,{...tools[0]!,status:'running'} as TranscriptItem]))
  const head=container.querySelector('.response-process-head')!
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
  expect(clock()).toBe('本轮用时 5 秒')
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
  const {container}=render(<ConversationView session={session} items={[prior,past,request,failed]} onSend={()=>{}} 待答权限={{requestId:'pending',title:'运行脚本',options:[]}} />)
  const heads=container.querySelectorAll('.response-process-head')
  expect(heads[0]?.textContent).not.toContain('等待确认')
  expect(heads[1]?.getAttribute('aria-expanded')).toBe('false')
  expect(heads[1]?.textContent).toContain('等待确认')
  expect(heads[1]?.textContent).toContain('1 条失败')
})
it('opens workspace inputs and tool-associated artifacts from the event that used them',()=>{
  const onOpenReference=vi.fn()
  const onOpenArtifact=vi.fn()
  const input:TranscriptItem={type:'tool',id:'input',name:'read',input:{path:'data/样点.csv'},status:'ok',result:'raw rows'}
  const run:TranscriptItem={type:'tool',id:'run',name:'bash',input:{command:'Rscript "scripts/plot.R"'},status:'ok',result:'PLOT_READY'}
  const {container}=render(<ConversationView session={session} items={[user,input,run,answer]} onSend={()=>{}} onOpenReference={onOpenReference} onOpenArtifact={onOpenArtifact} artifacts={{artifacts:[{path:'out/分布图.pdf',kind:'pdf',bornRunId:'run-1',bornToolCallId:'run',bornAt:session.createdAt}],unknown:[]}} />)
  fireEvent.click(container.querySelector('.response-process-head')!)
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

it('keeps the currently running script visible and folds the model’s declared next step',()=>{
  const request={...user,responseTiming:{startedAt:Date.now()-5000}} as TranscriptItem
  const next={type:'turn',id:'next',who:'agent',text:'接下来核对图件和源数据是否一致。',thinking:'先核对分组口径。',final:true,progress:true} as TranscriptItem
  const run:TranscriptItem={type:'tool',id:'run',name:'bash',input:{command:'Rscript plot.R'},status:'running'}
  const {container}=render(<ConversationView session={session} items={[request,next,run]} onSend={()=>{}} onOpenReference={()=>{}} />)
  const head=container.querySelector('.response-process-head')!
  expect(head.textContent).toContain('正在运行 R 脚本 · plot.R')
  expect(screen.queryByText(/核对图件和源数据/)).toBeNull()
  fireEvent.click(head)
  expect(screen.getByText(/接下来核对图件和源数据/).closest('.response-process-body')).toBeTruthy()
  const thought=container.querySelector('.response-thought')!
  const progress=container.querySelector('.response-progress')!
  expect(thought.compareDocumentPosition(progress)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
