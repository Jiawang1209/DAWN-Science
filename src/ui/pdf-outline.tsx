import {useEffect,useRef,useState} from 'react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import type {PdfTextItem} from '../protocol/pdf-layout.js'
import LayoutWorker from './pdf-layout-worker.ts?worker'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
import {readPdfBookmarks,type PdfHeading} from './pdf-navigation.js'
/** Incremental structure analysis stays outside the canvas and chat subscriptions. */
export function PdfOutline({doc,onJump,isVisible}:{doc:PDFDocumentProxy;onJump:(page:number,quote?:string,offset?:number)=>void;isVisible:(page:number)=>boolean}){
 const [headings,setHeadings]=useState<PdfHeading[]>([]),[native,setNative]=useState(false),[progress,setProgress]=useState(0),[busy,setBusy]=useState(true),[error,setError]=useState(''),[run,setRun]=useState(0)
 const stop=useRef<(()=>void)|undefined>(undefined),epoch=useRef(0),visible=useRef(isVisible);visible.current=isVisible
 useEffect(()=>{
  const worker=new LayoutWorker(),controller=new AbortController()
  let rejectPending:((error:Error)=>void)|undefined
  const dispose=()=>{controller.abort();worker.terminate();rejectPending?.(Error('Structure analysis cancelled'));rejectPending=undefined}
  stop.current=dispose
  const generation=++epoch.current;let stopped=false;setHeadings([]);setNative(false);setProgress(0);setBusy(true);setError('')
  void(async()=>{const found:PdfHeading[]=[]
   try{const marked=await readPdfBookmarks(doc,controller.signal);if(stopped||generation!==epoch.current)return;if(marked.length){setNative(true);setHeadings(marked);setProgress(doc.numPages);return}
   for(let page=1;page<=doc.numPages;page++){
    if(stopped||generation!==epoch.current)return
    const proxy=await doc.getPage(page),content=await proxy.getTextContent()
    if(stopped||generation!==epoch.current){if(!visible.current(page))proxy.cleanup();return}
    const viewport=proxy.getViewport({scale:1})
    let headings:string[]
    try{headings=await new Promise<string[]>((resolve,reject)=>{
     rejectPending=reject
     worker.onmessage=(event:MessageEvent<{headings?:string[];error?:string}>)=>{rejectPending=undefined;if(event.data.error)reject(Error(event.data.error));else resolve(event.data.headings??[])}
     worker.onerror=event=>reject(Error(event.message))
     worker.postMessage({items:content.items.filter((item):item is typeof item&{str:string}=>'str'in item) as PdfTextItem[],viewport:{width:viewport.width,height:viewport.height,transform:viewport.transform}})
    })}finally{if(!visible.current(page))proxy.cleanup()}
    if(stopped||generation!==epoch.current)return
    for(const text of headings)if(found.length<500)found.push({page,title:text,level:1})
    setHeadings([...found]);setProgress(page);await new Promise(resolve=>setTimeout(resolve,0))
   }}catch(reason){if(!stopped&&generation===epoch.current)setError(reason instanceof Error?reason.message:String(reason))}
   finally{dispose();if(!stopped&&generation===epoch.current)setBusy(false)}
  })()
  return()=>{stopped=true;epoch.current++;dispose()}
 },[doc,run])
 return <aside className="pdf-outline" aria-label={t("文献章节")}>
  <strong>{t("文献章节")}</strong><p className="hint">{native?t("PDF 自带书签"):t("按版面推断，仅供导航；最多显示 500 个标题")}</p>
  <p role="status" className="hint">{tf("已分析 {0}/{1} 页",progress,doc.numPages)}</p>
  {busy?<Button variant="ghost" size="sm" onClick={()=>{epoch.current++;stop.current?.();setBusy(false)}}>{t("结束章节分析")}</Button>:<Button variant="ghost" size="sm" onClick={()=>setRun(n=>n+1)}>{t("重新分析")}</Button>}
  {error?<p role="alert" className="caveat">{error}</p>:null}
  {!busy&&!headings.length?<p className="hint">{t("未推断出标题，可使用页码或全文查找")}</p>:null}
  {headings.map((heading,index)=><Button key={index} variant="ghost" size="sm" style={{paddingInlineStart:8+(heading.level-1)*12}} onClick={()=>onJump(heading.page,native?undefined:heading.title,heading.top)}>{heading.page} · {heading.title}</Button>)}
 </aside>
}
