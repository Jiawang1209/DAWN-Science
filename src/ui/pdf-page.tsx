import type {PdfOcrResult} from '../protocol/pdf-ocr.js'
import {PdfOcrLayer} from './pdf-ocr-layer.js'
import {PdfSharpPatch} from './pdf-sharp-patch.js'
import {memo,useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import type {PDFDocumentProxy,PDFPageProxy,RenderTask,TextLayer as PdfTextLayer} from 'pdfjs-dist'
import type {PdfAnnotation,PdfRect} from '../protocol/pdf-reading.js'
import {PdfRegionSelector,type PdfRegion} from './pdf-region-selector.js'
import {locatePdfText} from './pdf-selection.js'
import {t,tf} from './i18n/index.js'

type PageProps={textSource?: (page:PDFPageProxy)=>ReturnType<PDFPageProxy['getTextContent']>;locateEvidence?:((layer:HTMLElement)=>PdfRect[])|undefined;onTextNavigate?:((text:string,offset:number)=>void)|undefined;ocr?:PdfOcrResult|undefined;crop?:boolean;region?:PdfRect|undefined;onRegion?:(region:PdfRegion)=>void;onRegionError?:(error:string)=>void;doc:PDFDocumentProxy;page:number;scale:number;width:number;height:number;annotations:readonly PdfAnnotation[];query?:string|undefined;querySequence?:number|undefined;onLocated?:(state:'found'|'partial'|'missing')=>void;onSize:(page:number,width:number,height:number)=>void}
const activePages=new WeakMap<PDFDocumentProxy,Set<number>>()
const pageCaches=new WeakMap<PDFDocumentProxy,Map<number,PDFPageProxy>>()
function keepPage(doc:PDFDocumentProxy,page:PDFPageProxy){
 const cache=pageCaches.get(doc)??new Map<number,PDFPageProxy>();pageCaches.set(doc,cache)
 cache.delete(page.pageNumber);cache.set(page.pageNumber,page)
 for(const [number,old] of cache){if(cache.size<=8)break;if(number!==page.pageNumber&&!activePages.get(doc)?.has(number)&&old.cleanup())cache.delete(number)}
 return cache.size
}
const NO_ANNOTATIONS:readonly PdfAnnotation[]=[]
export const PdfPage=memo(function PdfPage({doc,page,scale,width,height,annotations=NO_ANNOTATIONS,crop,region,ocr,onRegion,onRegionError,query,querySequence,onLocated,onSize,onTextNavigate,locateEvidence,textSource}:PageProps){
 const canvas=useRef<HTMLCanvasElement>(null),text=useRef<HTMLDivElement>(null)
 const [paintedAt,setPaintedAt]=useState<{doc:PDFDocumentProxy;page:number;scale:number}>(),[error,setError]=useState(''),[located,setLocated]=useState<PdfRect[]>([]),[textReady,setTextReady]=useState(0)
 const painted=paintedAt?.doc===doc&&paintedAt.page===page&&paintedAt.scale===scale
 const renderCount=useRef(0)
 useEffect(()=>{const active=activePages.get(doc)??new Set<number>();activePages.set(doc,active);active.add(page);return()=>{active.delete(page)}},[doc,page])
 useLayoutEffect(()=>{
  const element=canvas.current
  return()=>{if(element){element.width=0;element.height=0}}
 },[])
 useEffect(()=>{
  let alive=true,draw:RenderTask|undefined,layer:PdfTextLayer|undefined,loaded:PDFPageProxy|undefined
  setPaintedAt(undefined);setError('');setLocated([])
  void doc.getPage(page).then(async pdfPage=>{
   loaded=pdfPage
   if(!alive||!canvas.current||!text.current)return
   const original=pdfPage.getViewport({scale:1});onSize(page,original.width,original.height)
   const viewport=pdfPage.getViewport({scale}),ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(2_000_000/(viewport.width*viewport.height)))
   const el=canvas.current,pixelsWide=Math.max(1,Math.ceil(viewport.width*ratio)),pixelsHigh=Math.max(1,Math.ceil(viewport.height*ratio))
   if(el.width!==pixelsWide)el.width=pixelsWide
   if(el.height!==pixelsHigh)el.height=pixelsHigh
   draw=pdfPage.render({canvas:el,viewport,transform:[ratio,0,0,ratio,0,0]})
   // Cancellation can happen while the dynamic text-layer import is pending.
   // Attach a handler immediately, including the early-return path below.
   const rendered=draw.promise;void rendered.catch(()=>{})
   // PDF.js alternates appending spans with measureText. Measuring after
   // each live DOM mutation forces layout repeatedly on text-heavy pages.
   const target=text.current
   const container=target.cloneNode(false) as HTMLDivElement
   container.style.setProperty('--total-scale-factor',String(scale));container.style.setProperty('--scale-factor',String(scale))
   const {TextLayer}=await import('pdfjs-dist')
   if(!alive)return
   const textContentSource=textSource?await textSource(pdfPage):pdfPage.streamTextContent()
   if(!alive)return
   layer=new TextLayer({textContentSource,container,viewport})
   await Promise.all([rendered,layer.render()])
   if(!alive)return
   const range=document.createRange()
   range.selectNodeContents(container)
   target.style.cssText=container.style.cssText
   target.dataset.mainRotation=container.dataset.mainRotation ?? String(viewport.rotation)
   target.replaceChildren(range.extractContents())
   el.dataset.cachePages=String(keepPage(doc,pdfPage));renderCount.current++;setPaintedAt({doc,page,scale});setTextReady(value=>value+1)
  }).catch(reason=>{if(alive&&reason?.name!=='RenderingCancelledException'&&reason?.name!=='AbortException')setError(reason instanceof Error?reason.message:String(reason))}).finally(()=>{
   // An interrupted paint never reaches keepPage. Release its operator/image
   // resources once cancellation settles instead of leaving it outside the LRU.
   if(!alive&&!activePages.get(doc)?.has(page))loaded?.cleanup()
  })
  return()=>{alive=false;draw?.cancel();layer?.cancel()}
 },[doc,page,scale,onSize,textSource])
 useEffect(()=>{
  if(!painted||!text.current)return
  if(!query&&!locateEvidence){setLocated([]);return}
  const layer=ocr?(text.current.parentElement?.querySelector<HTMLElement>('.pdf-ocr-layer')??text.current):text.current
  if(locateEvidence){setLocated(locateEvidence(layer));return}
  const result=locatePdfText(layer,query!);setLocated(result.rects);onLocated?.(result.state)
  const first=result.rects[0],root=text.current.parentElement,viewport=root?.closest<HTMLElement>('.pdf-reader-viewport')
  if(first&&root&&viewport){const box=root.getBoundingClientRect(),view=viewport.getBoundingClientRect();viewport.scrollTo({top:Math.max(0,viewport.scrollTop+box.top-view.top+first[1]*box.height-viewport.clientHeight*.25),behavior:'instant'})}
 },[query,querySequence,painted,textReady,onLocated,ocr,locateEvidence])
 return <section className="pdf-page" data-page={page} style={{width,height}} aria-label={tf("PDF 第 {0} 页",page)}>
  {error?<p className="caveat" role="alert">{t("页面读取失败")} · {error}</p>:null}
  <canvas ref={canvas} style={{visibility:painted?'visible':'hidden'}} data-page={page} role="img" aria-label={tf("PDF 第 {0} 页",page)} data-rendered={painted} data-render-count={renderCount.current}/>
  {painted&&scale>1.5?<PdfSharpPatch doc={doc} page={page} scale={scale}/>:null}
  <div ref={text} className="textLayer pdf-text-layer" style={{visibility:painted?'visible':'hidden'}} data-ready={painted} onClick={event=>{if(!onTextNavigate||!window.getSelection()?.isCollapsed)return;const at=document.caretRangeFromPoint?.(event.clientX,event.clientY);if(at&&text.current?.contains(at.startContainer))onTextNavigate(at.startContainer.textContent??'',at.startOffset)}}/>
  {ocr?<PdfOcrLayer result={ocr} width={width} height={height}/>:null}
  <div className="pdf-mark-layer" aria-hidden="true">
   {annotations.flatMap(mark=>mark.rects.map((rect,index)=><span key={`${mark.id}:${index}`} className={`pdf-annotation-${mark.kind}`} style={rectStyle(rect)}/>))}
   {region?<span className="pdf-evidence-match" data-pdf-region="" style={rectStyle(region)}/>:null}
   {located.map((rect,index)=><span key={`located:${index}`} className="pdf-evidence-match" style={rectStyle(rect)}/>)}
  </div>
  {crop&&painted&&onRegion?<PdfRegionSelector page={page} onRegion={onRegion} onError={onRegionError??(()=>{})}/>:null}
 </section>
})
export function rectStyle([x0,y0,x1,y1]:PdfRect):CSSProperties{return{left:`${x0*100}%`,top:`${y0*100}%`,width:`${(x1-x0)*100}%`,height:`${(y1-y0)*100}%`}}
