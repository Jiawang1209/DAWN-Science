import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {focusQuotedComposer} from '../../src/ui/focus-quoted-composer.js'
let frames:FrameRequestCallback[]=[]
beforeEach(()=>{frames=[];vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>{frames.push(callback);return frames.length});vi.stubGlobal('cancelAnimationFrame',vi.fn());document.body.innerHTML='<aside class="right-dock"><div class="conversation" data-quote-session-id="target"><textarea class="composer-field" disabled></textarea></div></aside>'})
afterEach(()=>{document.body.replaceChildren();vi.unstubAllGlobals()})
function frame(){const callbacks=frames.splice(0);for(const callback of callbacks)callback(0)}
it('retries a mounted but temporarily disabled composer until focus actually succeeds',()=>{
 const input=document.querySelector('textarea')!;vi.spyOn(input,'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);focusQuotedComposer('aside.right-dock textarea','target',()=>true);frame()
 expect(document.activeElement).not.toBe(input);input.disabled=false;frame();expect(document.activeElement).toBe(input)
})
it('stops pending focus when navigation changes or a newer pointer action takes priority',()=>{
 const input=document.querySelector('textarea')!;let current=true
 focusQuotedComposer('aside.right-dock textarea','target',()=>current);frame();current=false;input.disabled=false;frame();expect(document.activeElement).not.toBe(input)
 focusQuotedComposer('aside.right-dock textarea','target',()=>true);document.dispatchEvent(new Event('pointerdown'));frame();expect(document.activeElement).not.toBe(input)
})
it('never focuses a different conversation that occupies the same panel',()=>{
 const input=document.querySelector('textarea')!;input.disabled=false
 focusQuotedComposer('aside.right-dock textarea','another',()=>true);for(let n=0;n<31;n++)frame();expect(document.activeElement).not.toBe(input)
})

it('does not collapse an explicit selection made while the delayed editor focus was pending', () => {
  const input = document.querySelector('textarea')!
  input.disabled = false
  input.value = 'script'
  vi.spyOn(input, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  focusQuotedComposer('aside.right-dock textarea', 'target', () => true, 0)
  input.focus()
  input.select()
  frame()
  expect(input.selectionEnd).toBe(input.value.length)
})

it('hands off from the editor before the next input even if painting is delayed', async () => {
  const input = document.querySelector('textarea')!
  input.disabled = false
  const editor = document.body.appendChild(document.createElement('textarea'))
  editor.focus()
  vi.spyOn(input,'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  focusQuotedComposer('aside.right-dock textarea', 'target', () => true, 3)
  input.value = 'abc\n\ncontext'
  await Promise.resolve()
  expect(document.activeElement).toBe(input)
  expect(input.selectionStart).toBe(3)
  expect(input.selectionEnd).toBe(3)
})
