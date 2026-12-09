import {parentPort,workerData} from 'node:worker_threads'
import {createRequire} from 'node:module'
import {dirname,join} from 'node:path'
import {open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {pdfFileIdentity,type PdfFileSource} from './pdf-file-source.js'
import {getDocument,PDFDataRangeTransport} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {analysePdfLayout,type PdfTextItem} from '../protocol/pdf-layout.js'
const input=workerData as {bytes?:Uint8Array;file?:PdfFileSource;start?:number;end?:number;target?:number}
const packageRoot=dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
const handle=input.file?await open(input.file.path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)):undefined
if(handle&&pdfFileIdentity(await handle.stat())!==input.file!.identity){await handle.close();throw Error('PDF 来源已替换')}
let stopped=false
const transport=handle?new class extends PDFDataRangeTransport{
 constructor(){super(input.file!.size,new Uint8Array(),false)}
 override requestDataRange(begin:number,end:number){void(async()=>{if(end-begin>32*1024*1024)throw Error('PDF 对象读取跨度超过 32 MiB 预算');const buffer=new Uint8Array(end-begin);let at=0;while(at<buffer.length){if(stopped)return;const {bytesRead}=await handle!.read(buffer,at,Math.min(1024*1024,buffer.length-at),begin+at);if(!bytesRead)throw Error('PDF 来源被截断');at+=bytesRead}if(pdfFileIdentity(await handle!.stat())!==input.file!.identity)throw Error('PDF 来源已变化');if(!stopped)this.onDataRange(begin,buffer)})().catch(error=>{parentPort!.postMessage({error:String(error instanceof Error?error.message:error)});void task.destroy()})}
 override abort(){stopped=true}
}():undefined
const task=getDocument({...(transport?{range:transport,length:input.file!.size,rangeChunkSize:256*1024,disableAutoFetch:true,disableStream:true}:{data:input.bytes!}),disableFontFace:true,useSystemFonts:true,useWasm:false,cMapUrl:join(packageRoot,'cmaps/'),cMapPacked:true,standardFontDataUrl:join(packageRoot,'standard_fonts/'),wasmUrl:join(packageRoot,'wasm/')})
try{
 const doc=await task.promise,start=Math.max(1,input.start??1),end=Math.min(doc.numPages,input.end??doc.numPages)
 if(!Number.isInteger(start)||!Number.isInteger(end)||start>end)throw Error(`invalid page range: ${start}-${end} (total ${doc.numPages} pages)`)
 const pages=[];let chars=0
 for(let page=start;page<=end;page++){
  const proxy=await doc.getPage(page),content=await proxy.getTextContent(),viewport=proxy.getViewport({scale:1})
  const items=content.items.filter((item):item is typeof item&{str:string}=>'str'in item) as PdfTextItem[]
  if(items.length>100_000||items.reduce((size,item)=>size+item.str.length,0)>1_000_000)throw Error(`Page ${page} exceeds the text analysis limit`)
  const layout=analysePdfLayout(items,viewport)
  if(pages.length&&chars+layout.text.length>(input.target??8000)){proxy.cleanup();break}
  pages.push({page,width:viewport.width,height:viewport.height,...layout,...(input.file?{items:[]}:{})});chars+=layout.text.length;proxy.cleanup()
  if(chars>(input.target??8000))break
 }
 parentPort!.postMessage({result:{numPages:doc.numPages,pages}})
}catch(reason){parentPort!.postMessage({error:reason instanceof Error?reason.message:String(reason)})}
finally{stopped=true;await task.destroy();await handle?.close()}
