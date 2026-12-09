import {useEffect,useRef,useState} from 'react'
import type {PDFDocumentProxy,PDFPageProxy,RenderTask} from 'pdfjs-dist'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
function Thumbnail({doc,page,current,onJump,isVisible}:{doc:PDFDocumentProxy;page:number;current:number;onJump:(page:number)=>void;isVisible:(page:number)=>boolean}){
 const canvas=useRef<HTMLCanvasElement>(null),[error,setError]=useState(false),visible=useRef(isVisible);visible.current=isVisible
 useEffect(()=>{let alive=true,task:RenderTask|undefined,loaded:PDFPageProxy|undefined;const target=canvas.current
  void doc.getPage(page).then(async proxy=>{loaded=proxy;if(!alive||!target)return;const native=proxy.getViewport({scale:1}),viewport=proxy.getViewport({scale:Math.min(96/native.width,96/native.height)});target.width=Math.ceil(viewport.width);target.height=Math.ceil(viewport.height);task=proxy.render({canvas:target,viewport});await task.promise;if(!visible.current(page))proxy.cleanup()}).catch(reason=>{if(alive&&reason?.name!=='RenderingCancelledException')setError(true)})
  return()=>{alive=false;task?.cancel();if(loaded&&!visible.current(page))loaded.cleanup();if(target){target.width=0;target.height=0}}
 },[doc,page])
 return <Button variant="ghost" className="pdf-thumbnail" aria-label={tf("缩略图：第 {0} 页",page)} aria-current={page===current?'page':undefined} onClick={()=>onJump(page)}><canvas ref={canvas} aria-hidden="true"/><span>{error?t("缩略图读取失败"):tf("第 {0} 页",page)}</span></Button>
}
export function PdfThumbnails({doc,page,onJump,isVisible}:{doc:PDFDocumentProxy;page:number;onJump:(page:number)=>void;isVisible:(page:number)=>boolean}){
 const root=useRef<HTMLDivElement>(null),[top,setTop]=useState(Math.max(0,(page-1)*130)),height=130,start=Math.max(0,Math.floor(top/height)-1),end=Math.min(doc.numPages,start+7)
 useEffect(()=>{root.current?.scrollTo({top:Math.max(0,(page-1)*130)});setTop(Math.max(0,(page-1)*130))},[doc])
 return <div ref={root} className="pdf-thumbnail-list" aria-label={t("PDF 页面缩略图")} onScroll={event=>setTop(event.currentTarget.scrollTop)}><div style={{height:start*height}}/>{Array.from({length:end-start},(_,i)=><Thumbnail key={start+i} doc={doc} page={start+i+1} current={page} onJump={onJump} isVisible={isVisible}/>)}<div style={{height:(doc.numPages-end)*height}}/></div>
}
