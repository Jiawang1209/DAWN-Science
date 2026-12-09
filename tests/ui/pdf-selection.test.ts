import {afterEach,expect,it,vi} from 'vitest'
import {locatePdfText,readPdfSelection} from '../../src/ui/pdf-selection.js'

afterEach(()=>{vi.restoreAllMocks();document.body.replaceChildren()})
function selectable(){
 const root=document.createElement('div');root.innerHTML='<section class="pdf-page" data-page="1"><div class="textLayer"><span>First page evidence</span></div></section><section class="pdf-page" data-page="2"><div class="textLayer"><span>Second page evidence</span></div></section>';document.body.append(root)
 const range=document.createRange(),nodes=root.querySelectorAll('span'),selection=window.getSelection()!
 range.setStart(nodes[0]!.firstChild!,0);range.setEnd(nodes[0]!.firstChild!,5)
 selection.removeAllRanges();selection.addRange(range)
 Object.defineProperty(range,'getClientRects',{value:()=>[new DOMRect(10,10,30,10)]})
 vi.spyOn(root.firstElementChild!,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,100,100))
 return{root,range,nodes,selection}
}
it('captures a same-page text selection and rejects cross-page or collapsed selections',()=>{
 const {root,range,nodes,selection}=selectable()
 expect(readPdfSelection(root,selection)).toEqual({state:'selected',page:1,text:'First',rects:[[.1,.1,.4,.2]]})
 range.setEnd(nodes[1]!.firstChild!,6)
 expect(readPdfSelection(root,selection)).toEqual({state:'invalid',reason:'cross-page'})
 selection.removeAllRanges();expect(readPdfSelection(root,selection)).toEqual({state:'none'})
})
it('maps a normalized scientific quote back to DOM offsets after supplementary characters and ligatures',()=>{
 const root=document.createElement('div');root.textContent='😀 efﬁcacy = -1.25; p < 0.05';document.body.append(root)
 const range=document.createRange(),rectangle=new DOMRect(10,10,50,10)
 vi.spyOn(document,'createRange').mockReturnValue(range)
 vi.spyOn(root,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,100,100))
 Object.defineProperty(range,'getClientRects',{value:()=>[rectangle]})
 const result=locatePdfText(root,'efficacy = -1.25; p < 0.05')
 expect(result.state).toBe('found');expect(result.rects).toEqual([[.1,.1,.6,.2]])
 expect(range.startOffset).toBe(3);expect(range.endOffset).toBe(root.textContent.length)
})
it('keeps line breaks between PDF.js text spans searchable without losing DOM positions',()=>{
 const root=document.createElement('div');root.innerHTML='<span>measured effect</span><br><span>was -1.25</span>';document.body.append(root)
 const range=document.createRange();vi.spyOn(document,'createRange').mockReturnValue(range)
 vi.spyOn(root,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,100,100))
 Object.defineProperty(range,'getClientRects',{value:()=>[new DOMRect(0,0,80,20)]})
 expect(locatePdfText(root,'measured effect\nwas -1.25').state).toBe('found')
 expect(range.startContainer).toBe(root.firstChild!.firstChild);expect(range.endContainer).toBe(root.lastChild!.firstChild)
})
