import {beforeEach,expect,it} from 'vitest'
import {$selectionQuotes,addSelectionQuote,removeSelectionQuote,takeSelectionQuotes,restoreSelectionQuotes,finishSelectionQuotes,resetSelectionQuotes} from '../../../src/ui/state/selection-quotes.js'
import type {SelectionQuote} from '../../../src/protocol/selection-quotes.js'
const quote=(n:number):SelectionQuote=>({id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,text:`片段 ${n}`,source:{kind:'conversation',sessionId:'a',itemId:'reply',label:'模型回复'}})
beforeEach(resetSelectionQuotes)
it('isolates quotations by conversation and leaves text drafts untouched',()=>{
  addSelectionQuote('a',quote(1));addSelectionQuote('b',quote(2));addSelectionQuote('a',quote(1))
  expect($selectionQuotes.get().a).toEqual([quote(1)])
  expect($selectionQuotes.get().b).toEqual([quote(2)])
  removeSelectionQuote('a',quote(1).id);expect($selectionQuotes.get().a).toEqual([])
})
it('reserves a send snapshot and restores it without losing later additions',()=>{
  addSelectionQuote('a',quote(1));const snapshot=takeSelectionQuotes('a')
  addSelectionQuote('a',quote(2));restoreSelectionQuotes('a',snapshot)
  expect($selectionQuotes.get().a).toEqual([quote(1),quote(2)])
  const next=takeSelectionQuotes('a');addSelectionQuote('a',quote(3));finishSelectionQuotes('a',next)
  expect($selectionQuotes.get().a).toEqual([quote(3)])
})
it('counts in-flight quotes against the limit and reports oversized selections',()=>{
  for(let i=1;i<=5;i++)addSelectionQuote('a',quote(i))
  const snapshot=takeSelectionQuotes('a')
  expect(()=>addSelectionQuote('a',quote(6))).toThrow('5')
  restoreSelectionQuotes('a',snapshot);expect($selectionQuotes.get().a).toHaveLength(5)
  expect(()=>addSelectionQuote('b',{...quote(7),text:'x'.repeat(20001)})).toThrow('20000')
})
