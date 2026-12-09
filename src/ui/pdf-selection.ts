import type {PdfRect} from '../protocol/pdf-reading.js'
import {matchPdfQuote} from './pdf-reading-model.js'

export type PdfTextSelection={page:number;text:string;rects:PdfRect[];origin?:'ocr'}
type PdfSelectionResult={state:'none'}|{state:'invalid';reason:'cross-page'|'too-long'}|({state:'selected'}&PdfTextSelection)
/** Both endpoints must belong to the same page's selectable text layer. */
export function readPdfSelection(root:HTMLElement,selection:Selection|null):PdfSelectionResult{
 if(!selection||selection.isCollapsed||!selection.rangeCount)return{state:'none'}
 const range=selection.getRangeAt(0),element=(node:Node)=>node instanceof Element?node:node.parentElement
 const start=element(range.startContainer),end=element(range.endContainer)
 if(!start||!end||!root.contains(start)||!root.contains(end)||!start.closest('.textLayer')||!end.closest('.textLayer'))return{state:'none'}
 const page=start.closest<HTMLElement>('.pdf-page'),last=end.closest('.pdf-page')
 if(!page||!last)return{state:'none'}
 if(page!==last)return{state:'invalid',reason:'cross-page'}
 const text=selection.toString().trim();if(!text)return{state:'none'}
 if(text.length>20000)return{state:'invalid',reason:'too-long'}
 const number=Number(page.dataset.page);if(!Number.isInteger(number)||number<1)return{state:'none'}
 const rects=relativeRects([...range.getClientRects()],page.getBoundingClientRect())
 return rects.length?{state:'selected',page:number,text,rects,...(start.closest('[data-ocr]')?{origin:'ocr' as const}:{})}:{state:'none'}
}

export function relativeRects(rectangles:readonly DOMRect[],page:DOMRect):PdfRect[]{
 if(!page.width||!page.height)return[]
 const clamp=(v:number)=>Math.max(0,Math.min(1,v))
 return rectangles.filter(r=>r.width>0&&r.height>0&&r.bottom>page.top&&r.top<page.bottom&&r.right>page.left&&r.left<page.right).slice(0,200).map(r=>[clamp((r.left-page.left)/page.width),clamp((r.top-page.top)/page.height),clamp((r.right-page.left)/page.width),clamp((r.bottom-page.top)/page.height)] as PdfRect).filter(([x0,y0,x1,y1])=>x1>x0&&y1>y0)
}
/** Keep original DOM offsets while normalizing only typography and whitespace. */
export function locatePdfText(root:HTMLElement,quote:string):{state:'found'|'partial'|'missing';rects:PdfRect[]}{
 const entries:{node:Text;offset:number;end:number}[]=[],chars:string[]=[]
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
 while(walker.nextNode()){
  const node=walker.currentNode as Text
  for(let offset=0;offset<node.data.length;){
   const code=String.fromCodePoint(node.data.codePointAt(offset)!),normalized=code.normalize('NFKC')
   for(const c of normalized.split('')){if(c==='\u00ad')continue;if(/\s/.test(c)){if(!chars.length||chars.at(-1)===' ')continue;chars.push(' ')}else chars.push(c);entries.push({node,offset,end:offset+code.length})}
   offset+=code.length
  }
  if(chars.at(-1)!==' '&&(node.nextSibling?.nodeName==='BR'||node.parentElement?.nextSibling?.nodeName==='BR')){chars.push(' ');entries.push({node,offset:node.length,end:node.length})}
 }
 const result=matchPdfQuote(chars.join(''),quote)
 if(result.state==='missing')return{state:'missing',rects:[]}
 const first=entries[result.start],last=entries[result.start+result.length-1]
 if(!first||!last)return{state:'missing',rects:[]}
 const range=document.createRange();range.setStart(first.node,first.offset);range.setEnd(last.node,last.end)
 return{state:result.state,rects:relativeRects([...range.getClientRects()],root.getBoundingClientRect())}
}
