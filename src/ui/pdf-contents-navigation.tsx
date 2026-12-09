import {useEffect,useMemo,useRef,useState} from 'react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import {PdfLayoutClient} from './pdf-layout-client.js'
import {pdfContents,type PdfContentPage} from '../protocol/pdf-contents.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
export function PdfContentsNavigation({doc,mode,number,onJump,isVisible}:{doc:PDFDocumentProxy;mode:'figures'|'references';number?:string|undefined;onJump:(page:number,quote?:string)=>void;isVisible:(page:number)=>boolean}){
 const [pages,setPages]=useState<PdfContentPage[]>([]),[progress,setProgress]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(true),cancel=useRef<()=>void>(()=>{})
 const visible=useRef(isVisible);visible.current=isVisible
 useEffect(()=>{const layout=new PdfLayoutClient(n=>visible.current(n)),controller=new AbortController(),found:PdfContentPage[]=[]
  const stop=()=>{controller.abort();layout.close()}
  cancel.current=()=>{setPages([...found]);setBusy(false);stop()}
  setPages([]);setProgress(0);setError('');setBusy(true)
  void(async()=>{let bytes=0
   try{for(let page=1;page<=doc.numPages;page++){
    controller.signal.throwIfAborted()
    const blocks=await layout.page(doc,page,controller.signal)
    controller.signal.throwIfAborted();bytes+=blocks.reduce((n,block)=>n+block.text.length*2,0)
    if(bytes>8_000_000||found.length>=5000){setError(t("导航文字达到分析上限，以下为已完成部分"));break}
    found.push({page,blocks});setProgress(page);if(page%10===0)setPages([...found]);await new Promise(resolve=>setTimeout(resolve,0))
   }controller.signal.throwIfAborted();setPages(found)
   }catch(reason){if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:String(reason))}
   finally{layout.close();if(!controller.signal.aborted)setBusy(false)}
  })()
  return stop
 },[doc])
 const contents=useMemo(()=>pdfContents(pages),[pages]),rows=mode==='figures'?contents.figures:contents.references
 return <aside className="pdf-outline" aria-label={mode==='figures'?t("图表导航"):t("参考文献导航")}>
  <p className="hint">{t("按原文编号与图注识别，请核对原页")}</p><p role="status" className="hint">{tf("已分析 {0}/{1} 页",progress,doc.numPages)}</p>
  {busy?<Button size="sm" variant="ghost" onClick={()=>cancel.current()}>{t("结束目录识别")}</Button>:null}
  {error?<p role="alert" className="caveat">{error}</p>:null}
  {!busy&&!rows.length?<p className="hint">{t("未找到可识别条目，请使用正文查找")}</p>:null}
  {rows.map((row,index)=>{const key=String(row.number),matched=number===key;return <Button key={index} variant={matched?'secondary':'ghost'} size="sm" aria-current={matched?'location':undefined} onClick={()=>onJump(row.page,row.text.slice(0,300))}>{'label'in row?row.label:`[${row.number}]`} · {row.text.slice(0,180)}</Button>})}
 </aside>
}
