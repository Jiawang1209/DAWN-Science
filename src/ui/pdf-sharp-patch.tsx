import {useEffect,useId,useRef} from 'react'
import type {PDFDocumentProxy,RenderTask} from 'pdfjs-dist'
import {sharpPdfRegion,reserveSharpPdf,releaseSharpPdf} from './pdf-sharp-region.js'
export function PdfSharpPatch({doc,page,scale}:{doc:PDFDocumentProxy;page:number;scale:number}){
 const canvas=useRef<HTMLCanvasElement>(null),id=useId()
 useEffect(()=>{const target=canvas.current,root=target?.parentElement,viewport=root?.closest('.pdf-reader-viewport');if(!target||!root||!viewport)return
  let alive=true,timer:ReturnType<typeof setTimeout>|undefined,task:RenderTask|undefined,epoch=0
  const clear=()=>{task?.cancel();target.width=0;target.height=0;target.dataset.sharpReady='false';releaseSharpPdf(doc,id)}
  const draw=async()=>{const generation=++epoch;task?.cancel();const region=sharpPdfRegion(root.getBoundingClientRect(),viewport.getBoundingClientRect(),window.devicePixelRatio||1)
   if(!region){clear();return}if(!reserveSharpPdf(doc,id))return
   try{const proxy=await doc.getPage(page);if(!alive||generation!==epoch)return
    target.width=region.pixelsX;target.height=region.pixelsY;Object.assign(target.style,{left:`${region.x}px`,top:`${region.y}px`,width:`${region.width}px`,height:`${region.height}px`});target.dataset.sharpReady='false'
    task=proxy.render({canvas:target,viewport:proxy.getViewport({scale}),transform:[region.ratio,0,0,region.ratio,-region.x*region.ratio,-region.y*region.ratio]});await task.promise
    if(alive&&generation===epoch)target.dataset.sharpReady='true'
   }catch{if(alive&&generation===epoch)clear()}
  }
  const queue=()=>{clearTimeout(timer);timer=setTimeout(()=>void draw(),80)}
  const observer=new ResizeObserver(queue);observer.observe(viewport);viewport.addEventListener('scroll',queue,{passive:true});queue()
  return()=>{alive=false;epoch++;clearTimeout(timer);observer.disconnect();viewport.removeEventListener('scroll',queue);clear()}
 },[doc,page,scale,id])
 return <canvas ref={canvas} className="pdf-sharp-patch" data-sharp-ready="false" aria-hidden="true"/>
}
