import {expect,it,vi} from 'vitest'
import {locateTerminalQuote} from '../../src/ui/terminal-quote-source.js'
it('uses the original row for repeated text and counts wide-character cells',()=>{
  const line={translateToString:()=> '重复输出',getCell:(column:number)=>({getChars:()=>['重','','复','','输','','出',''][column]??'',getWidth:()=>column%2?0:2})}
  const term={cols:80,buffer:{active:{getLine:vi.fn(()=>line)}},scrollToLine:vi.fn(),select:vi.fn()}
  expect(locateTerminalQuote(term as never,'row:3:0','重复输出')).toBe(true)
  expect(term.scrollToLine).toHaveBeenCalledWith(3)
  expect(term.select).toHaveBeenCalledWith(0,3,8)
})
it('does not pretend a stale row is the original source',()=>{
  const term={cols:80,buffer:{active:{getLine:()=>({translateToString:()=> '新输出'})}},scrollToLine:vi.fn(),select:vi.fn()}
  expect(locateTerminalQuote(term as never,'row:3:0','旧输出')).toBe(false)
  expect(term.select).not.toHaveBeenCalled()
})
