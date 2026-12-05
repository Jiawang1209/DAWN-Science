import { expect, it, vi } from 'vitest'
import { terminalThinkingDecorations } from '../../src/ui/terminal-thinking-decoration.js'

function fixture(){
  const root=document.createElement('div'), screen=document.createElement('div');screen.className='xterm-screen';root.append(screen)
  Object.defineProperties(screen,{clientWidth:{value:600},clientHeight:{value:300}})
  let parse=(_:string)=>false
  const current={type:'alternate'}, handlers:Record<string,()=>void>={}
  const listen=(key:string,fn:()=>void)=>{handlers[key]=fn;return{dispose:vi.fn()}}
  const term={element:root,cols:60,rows:30,buffer:{active:current,onBufferChange:(fn:()=>void)=>listen('buffer',fn)},
    onRender:(fn:()=>void)=>listen('render',fn),onResize:(fn:()=>void)=>listen('resize',fn),
    parser:{registerOscHandler:(_:number,fn:typeof parse)=>{parse=fn;return{dispose:vi.fn()}}}}
  const update=vi.fn(),dispose=terminalThinkingDecorations(term as never,update)
  return{screen,current,handlers,update,dispose,frame:(value:unknown)=>parse('dawn-thinking;'+JSON.stringify(value))}
}
it('keeps a stable local icon anchor and changes its active state without recreating it',()=>{
  const f=fixture();f.frame([{id:'thought:1',row:4,col:2,active:true}])
  const element=f.screen.querySelector<HTMLElement>('.terminal-thinking-anchor')!
  expect(element).toBeTruthy();expect(element.style.left).toBe('20px');expect(element.style.top).toBe('40px')
  f.frame([{id:'thought:1',row:5,col:2,active:false}])
  expect(f.screen.querySelector('.terminal-thinking-anchor')).toBe(element)
  expect(f.update.mock.lastCall?.[0][0]).toMatchObject({id:'thought:1',element,active:false})
  f.frame([]);expect(f.screen.children).toHaveLength(0);expect(f.update).toHaveBeenLastCalledWith([])
  f.dispose()
})
it('rejects arbitrary fields and invalid geometry and clears on resize, Shell and teardown',()=>{
  const f=fixture()
  for(const value of [[{id:'a',row:-1,col:2,active:true}],[{id:'a',row:30,col:2,active:true}],[{id:'a',row:1,col:59,active:true}],[{id:'a',row:1,col:2,active:true,svg:'malicious'}]])f.frame(value)
  expect(f.screen.children).toHaveLength(0)
  f.frame([{id:'a',row:1,col:2,active:true}]);f.handlers.resize!();expect(f.screen.children).toHaveLength(0)
  f.frame([{id:'a',row:1,col:2,active:true}]);f.current.type='normal';f.handlers.buffer!();expect(f.screen.children).toHaveLength(0)
  f.current.type='alternate';f.frame([{id:'a',row:1,col:2,active:true}]);f.dispose();expect(f.screen.children).toHaveLength(0)
})
