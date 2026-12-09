import type {PdfRect} from '../protocol/pdf-reading.js'
export function normalisePdfRegion(a:readonly[number,number],b:readonly[number,number]):PdfRect{
 const clamp=(n:number)=>Math.max(0,Math.min(1,n))
 const rect:PdfRect=[clamp(Math.min(a[0],b[0])),clamp(Math.min(a[1],b[1])),clamp(Math.max(a[0],b[0])),clamp(Math.max(a[1],b[1]))]
 if(rect.some(n=>!Number.isFinite(n))||rect[2]-rect[0]<.003||rect[3]-rect[1]<.003)throw Error('Choose a larger page region')
 return rect
}
export function cropPixels(rect:PdfRect,width:number,height:number){const x=Math.floor(rect[0]*width),y=Math.floor(rect[1]*height);return{x,y,width:Math.ceil(rect[2]*width)-x,height:Math.ceil(rect[3]*height)-y}}
export function cropPdfCanvas(canvas:HTMLCanvasElement,rect:PdfRect){
 if(!canvas.width||!canvas.height||canvas.dataset.rendered!=='true')throw Error('Wait for the page to finish rendering')
 const pixels=cropPixels(rect,canvas.width,canvas.height),ratio=Math.min(1,Math.sqrt(1_000_000/(pixels.width*pixels.height)))
 const output=document.createElement('canvas');output.width=Math.max(1,Math.ceil(pixels.width*ratio));output.height=Math.max(1,Math.ceil(pixels.height*ratio))
 try{const context=output.getContext('2d');if(!context)throw Error('Canvas unavailable');context.drawImage(canvas,pixels.x,pixels.y,pixels.width,pixels.height,0,0,output.width,output.height);const data=output.toDataURL('image/png');if(data.length>6_000_000)throw Error('Crop exceeds the image size limit');return data}
 finally{output.width=0;output.height=0}
}

/** Stable-resolution OCR input independent of the reader's current zoom. */
export async function renderPdfPageImage(doc:import('pdfjs-dist').PDFDocumentProxy,page:number,signal:AbortSignal){
 signal.throwIfAborted();const proxy=await doc.getPage(page);signal.throwIfAborted()
 const original=proxy.getViewport({scale:1}),scale=Math.min(2,Math.sqrt(4_000_000/(original.width*original.height))),viewport=proxy.getViewport({scale})
 const canvas=document.createElement('canvas');canvas.width=Math.floor(viewport.width);canvas.height=Math.floor(viewport.height)
 const task=proxy.render({canvas,viewport}),cancel=()=>task.cancel();signal.addEventListener('abort',cancel,{once:true})
 try{await task.promise;signal.throwIfAborted();const data=canvas.toDataURL('image/png').split(',')[1]!;if(data.length>6_000_000)throw Error('OCR image exceeds size limit');return data}
 finally{signal.removeEventListener('abort',cancel);canvas.width=0;canvas.height=0}
}
/** Region-only output, with a bounded temporary page raster and guaranteed release. */
export async function renderPdfRegion(doc:import('pdfjs-dist').PDFDocumentProxy,page:number,rect:PdfRect,signal:AbortSignal){
 signal.throwIfAborted();const proxy=await doc.getPage(page);signal.throwIfAborted();const natural=proxy.getViewport({scale:1}),viewport=proxy.getViewport({scale:Math.min(2,Math.sqrt(4_000_000/(natural.width*natural.height)))}),canvas=document.createElement('canvas');canvas.width=Math.floor(viewport.width);canvas.height=Math.floor(viewport.height);const task=proxy.render({canvas,viewport}),cancel=()=>task.cancel();signal.addEventListener('abort',cancel,{once:true})
 try{await task.promise;signal.throwIfAborted();canvas.dataset.rendered='true';return cropPdfCanvas(canvas,rect).split(',')[1]!}finally{signal.removeEventListener('abort',cancel);canvas.width=0;canvas.height=0}
}
