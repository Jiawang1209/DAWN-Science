import type {PDFDocumentProxy} from 'pdfjs-dist'
import type {PdfLayoutBlock} from '../protocol/pdf-layout.js'
import LayoutWorker from './pdf-layout-worker.ts?worker'
import type {GraphicStep,FigureCandidate} from '../protocol/pdf-graphics.js'
/** A caller-owned sequential worker; disposing rejects its pending request. */
export class PdfLayoutClient{
 private worker=new LayoutWorker();private pending:((error:Error)=>void)|undefined;private closed=false
 constructor(private visible:(page:number)=>boolean=()=>true){}
 close(){if(this.closed)return;this.closed=true;this.worker.terminate();this.pending?.(Error('Page analysis cancelled'));this.pending=undefined}
 async page(doc:PDFDocumentProxy,page:number,signal:AbortSignal):Promise<PdfLayoutBlock[]>{return(await this.analyse(doc,page,signal,false)).blocks}
 async graphics(doc:PDFDocumentProxy,page:number,signal:AbortSignal,includeScans=false):Promise<FigureCandidate[]>{return(await this.analyse(doc,page,signal,true,includeScans)).figures}
 private async analyse(doc:PDFDocumentProxy,page:number,signal:AbortSignal,graphics:boolean,includeScans=false):Promise<{blocks:PdfLayoutBlock[];figures:FigureCandidate[]}>{
  signal.throwIfAborted();if(this.closed)throw Error('Page analysis closed')
  const proxy=await doc.getPage(page)
  try{const content=await proxy.getTextContent(),viewport=proxy.getViewport({scale:1});signal.throwIfAborted()
   const steps:GraphicStep[]=[];if(graphics){const {OPS}=await import('pdfjs-dist')
    signal.throwIfAborted()
    if(this.closed)throw Error('Page analysis closed')
    const ops=await proxy.getOperatorList();signal.throwIfAborted();if(ops.fnArray.length>300000)throw Error('Page exceeds gallery operator budget');for(let i=0;i<ops.fnArray.length;i++){const op=ops.fnArray[i],args=ops.argsArray[i];if(op===OPS.save)steps.push({kind:'save',values:[]});else if(op===OPS.restore)steps.push({kind:'restore',values:[]});else if(op===OPS.transform)steps.push({kind:'transform',values:args});else if(op===OPS.paintImageXObject||op===OPS.paintInlineImageXObject||op===OPS.paintImageMaskXObject)steps.push({kind:'image',values:[]});else if(op===OPS.constructPath&&args[2])steps.push({kind:'path',values:Array.from(args[2])});if(steps.length>=30000)break}}
   if(this.closed)throw Error('Page analysis closed')
   return await new Promise((resolve,reject)=>{this.pending=reject;const abort=()=>this.close();signal.addEventListener('abort',abort,{once:true})
    const finish=(error?:Error,value?:{blocks:PdfLayoutBlock[];figures:FigureCandidate[]})=>{signal.removeEventListener('abort',abort);this.pending=undefined;error?reject(error):resolve(value!)}
    this.worker.onmessage=event=>event.data.error?finish(Error(event.data.error)):finish(undefined,event.data)
    this.worker.onerror=event=>finish(Error(event.message));this.worker.postMessage({items:content.items.filter(item=>'str'in item),...(graphics?{steps,includeScans}:{}),viewport:{width:viewport.width,height:viewport.height,transform:viewport.transform}})
   })
  }finally{if(!this.visible(page))proxy.cleanup()}
 }
}
