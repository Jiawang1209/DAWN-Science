import { afterEach, beforeEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConversationView,TranscriptRow } from '../../src/ui/views.js'
import { $workStepMode } from '../../src/ui/state/work-steps.js'
import { resetAllState } from '../../src/ui/state/index.js'
import { 滚到并高亮 } from '../../src/ui/search-jump.js'
import type { TranscriptItem, SessionSummary } from '../../src/protocol/index.js'
const session:SessionSummary={sessionId:'response',projectId:'p',agentId:'ds-chat',kind:'native',pinned:false,sortOrder:0,state:'alive',createdAt:'2026-12-05T00:00:00Z'}
const user:TranscriptItem={type:'turn',id:'u',who:'user',text:'检查',final:true}
const tools:TranscriptItem[]=[{type:'tool',id:'t1',name:'bash',input:{command:'pwd'},status:'ok',result:'OK_ONE'},{type:'tool',id:'t2',name:'bash',input:{command:'node -v'},status:'ok',result:'OK_TWO'}]
const answer:TranscriptItem={type:'turn',id:'a',who:'agent',text:'最终回答',final:true,by:'deepseek',model:'deepseek-flash',thinking:'先思考。再整理。',thinkingSegments:[{text:'先思考。'},{text:'再整理。',afterToolCallId:'t2'}],thinkingMs:1000,thinkingActive:false}
beforeEach(()=>{resetAllState();$workStepMode.set('simple')});afterEach(cleanup)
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
it('preserves manual expansion through thinking/tool/output updates and does not animate during execution',()=>{
  const active={...answer,text:'',final:false,thinkingActive:true}
  const {container,rerender}=render(view([user,active]))
  const head=container.querySelector('.response-process-head')!
  fireEvent.click(head)
  expect(head.getAttribute('aria-expanded')).toBe('true')
  rerender(view([user,{...tools[0]!,status:'running'} as TranscriptItem,{...active,thinkingActive:false}]))
  expect(container.querySelector('.response-process-head')?.getAttribute('aria-expanded')).toBe('true')
  expect(container.querySelector('.response-process .brain-circuit-icon')?.getAttribute('data-active')).toBe('false')
  rerender(view([user,...tools,answer]))
  expect(container.querySelector('.response-process-head')?.getAttribute('aria-expanded')).toBe('true')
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
