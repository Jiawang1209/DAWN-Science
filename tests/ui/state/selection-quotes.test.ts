import {beforeEach,expect,it} from 'vitest'
import {$selectionQuotes,addSelectionQuote,stageSelectionQuestion,removeSelectionQuote,takeSelectionQuotes,restoreSelectionQuotes,finishSelectionQuotes,resetSelectionQuotes} from '../../../src/ui/state/selection-quotes.js'
import {$drafts,draftOf,setDraft} from '../../../src/ui/state/view.js'
import type {SelectionQuote} from '../../../src/protocol/selection-quotes.js'
const quote=(n:number):SelectionQuote=>({id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,text:`片段 ${n}`,source:{kind:'conversation',sessionId:'a',itemId:'reply',label:'模型回复'}})
beforeEach(()=>{resetSelectionQuotes();$drafts.set({})})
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
it('stages a question with its source while preserving both conversations existing drafts',()=>{
 setDraft('a','原有主区草稿');setDraft('b','保留侧边草稿')
 stageSelectionQuestion('a',quote(1),'  为什么这样设计？  ')
 expect(draftOf('a')).toBe('原有主区草稿\n\n为什么这样设计？')
 expect(draftOf('b')).toBe('保留侧边草稿');expect($selectionQuotes.get().a).toEqual([quote(1)])
})
it('does not append a question if its source or question cannot be staged',()=>{
 setDraft('a','不能覆盖')
 for(let index=1;index<=5;index++)addSelectionQuote('a',quote(index))
 expect(()=>stageSelectionQuestion('a',quote(6),'这个问题应保留在阅读器')).toThrow('5')
 expect(draftOf('a')).toBe('不能覆盖')
 expect(()=>stageSelectionQuestion('b',quote(7),'x'.repeat(10001))).toThrow('10000')
 expect($selectionQuotes.get().b).toBeUndefined();expect(draftOf('b')).toBe('')
})
it('keeps crop images and questions together and rejects invalid or full attachment drafts atomically',async()=>{
 const {$退回的图}=await import('../../../src/ui/state/view.js');$退回的图.set({})
 const image={data:'aGVsbG8=',mimeType:'image/png'}
 setDraft('a','existing');stageSelectionQuestion('a',quote(1),'Image question',image)
 expect(draftOf('a')).toBe('existing\n\nImage question');expect($退回的图.get().a).toEqual([{from:'bytes',...image}])
 expect(()=>stageSelectionQuestion('a',quote(2),'bad',{data:'!',mimeType:'image/png'})).toThrow()
 expect($selectionQuotes.get().a).toHaveLength(1);expect(draftOf('a')).toBe('existing\n\nImage question')
 $退回的图.set({b:Array.from({length:5},()=>({from:'bytes' as const,...image}))})
 expect(()=>stageSelectionQuestion('b',quote(3),'full',image)).toThrow();expect($selectionQuotes.get().b).toBeUndefined();expect(draftOf('b')).toBe('')
 $退回的图.set({})
})
