import {it,expect} from 'vitest'
import {默认转录预算,transcriptStart} from '../../src/ui/transcript-budget.js'
import type {转录块} from '../../src/ui/tool-group.js'
const rows=(text:string)=>Array.from({length:60},(_,i)=>({kind:'item',key:String(i),下标:i,
  item:{id:String(i),type:'turn',who:i%2?'agent':'user',text:i%2?text:'question',final:true}
} as 转录块))
it('retains the normal window for short turns',()=>{
  expect(transcriptStart(rows('ok'))).toBe(60-默认转录预算)
})
it('bounds rich history, never drops the newest question and honors explicit expansion',()=>{
  const heavy=rows(('~~~python\nprint(1)\n~~~\n').repeat(5))
  const start=transcriptStart(heavy)
  expect(start).toBeGreaterThan(20)
  expect(start).toBeLessThanOrEqual(50)
  expect(start%2).toBe(0)
  expect(transcriptStart(heavy,60)).toBe(0)
  expect(transcriptStart(heavy,45)).toBe(15)
})
