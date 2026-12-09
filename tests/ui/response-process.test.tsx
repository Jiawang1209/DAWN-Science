import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConversationView,TranscriptRow } from '../../src/ui/views.js'
import { $workStepMode } from '../../src/ui/state/work-steps.js'
import { resetAllState } from '../../src/ui/state/index.js'
import { 滚到并高亮 } from '../../src/ui/search-jump.js'
import type { TranscriptItem, SessionSummary } from '../../src/protocol/index.js'
import { ResponseProcessView } from '../../src/ui/response-process-view.js'
import { responseProcesses } from '../../src/ui/response-process.js'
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
  const active={...answer,text:'',final:false,thinkingActive:true}
  const {container,rerender}=render(view([user,active]))
  const head=container.querySelector('.response-process-head')!
  fireEvent.click(head)
  expect(head.getAttribute('aria-expanded')).toBe('true')
  rerender(view([user,{...tools[0]!,status:'running'} as TranscriptItem,{...active,thinkingActive:false}]))
  expect(container.querySelector('.response-process-head')?.getAttribute('aria-expanded')).toBe('true')
  expect(container.querySelector('.response-process .brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
  rerender(view([user,...tools,answer]))
  expect(container.querySelector('.response-process-head')?.getAttribute('aria-expanded')).toBe('true')
})
it('shows a compact action and call count while a tool-only process runs with its details closed',()=>{
  const {container}=render(view([user,{...tools[0]!,status:'running'} as TranscriptItem]))
  const head=container.querySelector('.response-process-head')!
  expect(head.getAttribute('aria-expanded')).toBe('false')
  expect(head.textContent).toContain('运行命令')
  expect(head.textContent).toContain('1 次工具调用')
  expect(head.textContent).not.toContain('pwd')
  expect(container.querySelector('.response-process-body')).toBeNull()
  expect(head.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
  fireEvent.click(head)
  expect(container.querySelector('.tool')).toBeTruthy()
  expect(head.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
})
it('reports a stopped process separately from failures and stops the animation',()=>{
  const stopped={...tools[0]!,status:'error',interrupted:true} as TranscriptItem
  const {container}=render(view([user,stopped,answer]))
  const head=container.querySelector('.response-process-head')!
  expect(head.textContent).toContain('已停止')
  expect(head.textContent).not.toContain('失败')
  expect(head.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('false')
})
it('updates measured tool time while folded and freezes it once the tool ends',()=>{
  vi.useFakeTimers();vi.setSystemTime(10_000)
  const tool={...tools[0]!,status:'running',startedAt:5000} as Extract<TranscriptItem,{type:'tool'}>
  const make=(item:TranscriptItem)=>responseProcesses([user,item,answer])[0]!
  const {container,rerender}=render(<ResponseProcessView process={make(tool)} open={false} onToggle={()=>{}} renderTool={()=>null}/>)
  expect(container.textContent).toContain('工具用时 5 秒')
  act(()=>vi.advanceTimersByTime(1000))
  expect(container.textContent).toContain('工具用时 6 秒')
  const ended={...tool,status:'ok',endedAt:11_000} as TranscriptItem
  rerender(<ResponseProcessView process={make(ended)} open={false} onToggle={()=>{}} renderTool={()=>null}/>)
  vi.setSystemTime(25_000)
  rerender(<ResponseProcessView process={make(ended)} open={false} onToggle={()=>{}} renderTool={()=>null}/>)
  expect(container.textContent).toContain('工具用时 6 秒')
  expect(container.textContent).toContain('已完成')
})
it('omits total tool timing when any completed tool lacks an endpoint',()=>{
  const {container}=render(view([user,{...tools[0]!,startedAt:1000} as TranscriptItem,answer]))
  expect(container.querySelector('.response-process-head')?.textContent).not.toContain('工具用时')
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
