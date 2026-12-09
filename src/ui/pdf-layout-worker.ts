/// <reference lib="webworker" />
import {analysePdfLayout,type PdfTextItem} from '../protocol/pdf-layout.js'
import {detectPdfGraphics,type GraphicStep} from '../protocol/pdf-graphics.js'
self.onmessage=(event:MessageEvent<{items:PdfTextItem[];steps?:GraphicStep[];includeScans?:boolean;viewport:{width:number;height:number;transform:number[]}}>)=>{
 try{const {items,viewport}=event.data
  if(items.length>100_000||items.reduce((n,item)=>n+item.str.length,0)>1_000_000)throw Error('Page exceeds structure analysis limit')
  const layout=analysePdfLayout(items,viewport)
  self.postMessage({headings:layout.blocks.filter(block=>block.kind==='heading').map(block=>block.text.slice(0,180)),blocks:layout.blocks,figures:event.data.steps?detectPdfGraphics(event.data.steps,viewport,layout.blocks,event.data.includeScans):[]})
 }catch(reason){self.postMessage({error:reason instanceof Error?reason.message:String(reason)})}
}
