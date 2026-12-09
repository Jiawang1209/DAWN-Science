import {pdfPassages,hasOcrText} from '../protocol/pdf-passages.js'
import type {PdfOcrResult} from '../protocol/pdf-ocr.js'
import {PdfTranslatedPage} from './pdf-translated-page.js'
import {researchRequest} from './pdf-research-client.js'
import {useEffect,useRef,useState} from 'react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import type {PdfDocumentRef} from '../protocol/pdf-reading.js'
import type {PdfPassage,PdfTranslation} from '../protocol/pdf-research.js'
import {PdfLayoutClient} from './pdf-layout-client.js'
import {quotePdf,usePdfReadingContext} from './pdf-reading-context.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'

const matches=(row:PdfTranslation,passage:PdfPassage)=>row.page===passage.page&&row.source===passage.text&&JSON.stringify(row.rect)===JSON.stringify(passage.rect)&&row.textOrigin===passage.textOrigin&&(!passage.textOrigin||(row.confidence??null)===(passage.confidence??null))
export function PdfTranslationPanel({doc,document,page,onClose,onNotice,isVisible,ocrPages}:{doc:PDFDocumentProxy;document:PdfDocumentRef;page:number;onClose:()=>void;onNotice:(text:string)=>void;isVisible:(page:number)=>boolean;ocrPages?:ReadonlyMap<number,PdfOcrResult>|undefined}){
 const ocr=useRef(ocrPages);ocr.current=ocrPages
 const [layoutView,setLayoutView]=useState(false)
 const context=usePdfReadingContext(),[rows,setRows]=useState<PdfTranslation[]>([]),[current,setCurrent]=useState<PdfPassage[]>([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[model,setModel]=useState('')
 const run=useRef<{controller:AbortController;jobId?:string|undefined;layout:PdfLayoutClient}|undefined>(undefined),visible=useRef(isVisible);visible.current=isVisible
 const stop=()=>{const active=run.current;run.current=undefined;if(active){active.controller.abort();active.layout.close();if(active.jobId&&context?.sessionId)void researchRequest(context.client,'cancelPdfResearch',{sessionId:context.sessionId,jobId:active.jobId}).catch(()=>{})}setBusy(false)}
 useEffect(()=>{setRows([]);setError('');let alive=true
  if(context?.sessionId)void researchRequest(context.client,'getPdfTranslations',{sessionId:context.sessionId,document}).then(value=>{if(alive){setRows(value.records);setModel(value.model??'')}}).catch(reason=>{if(alive)setError(String(reason instanceof Error?reason.message:reason))})
  return()=>{alive=false;stop()}
 },[document,context?.sessionId,context?.client])
 useEffect(()=>{const controller=new AbortController(),layout=new PdfLayoutClient(n=>visible.current(n));let alive=true;setCurrent([])
  void layout.page(doc,page,controller.signal).then(blocks=>{if(alive)setCurrent(pdfPassages(page,blocks,ocrPages?.get(page)))}).catch(reason=>{if(alive)setError(String(reason instanceof Error?reason.message:reason))}).finally(()=>layout.close())
  return()=>{alive=false;controller.abort();layout.close()}
 },[doc,page,ocrPages])
 const start=async()=>{
  if(!context?.sessionId||run.current)return
  const active:{controller:AbortController;jobId?:string|undefined;layout:PdfLayoutClient}={controller:new AbortController(),layout:new PdfLayoutClient(n=>visible.current(n))};run.current=active;setBusy(true);setError('')
  try{const saved=await researchRequest(context.client,'getPdfTranslations',{sessionId:context.sessionId,document});active.controller.signal.throwIfAborted();setRows(saved.records);setModel(saved.model??'');const complete=[...saved.records];let count=0,chars=0
   for(let index=0;index<doc.numPages;index++){
    const number=(page-1+index)%doc.numPages+1,blocks=await active.layout.page(doc,number,active.controller.signal)
    const readable=pdfPassages(number,blocks,ocr.current?.get(number))
    if(!hasOcrText(ocr.current?.get(number))&&blocks.reduce((chars,block)=>chars+block.text.length,0)<200&&blocks.length){
     const graphics=await active.layout.graphics(doc,number,active.controller.signal,true)
     if(graphics.some(figure=>figure.kind==='raster'&&(figure.rect[2]-figure.rect[0])*(figure.rect[3]-figure.rect[1])>.5))throw Error(tf("第 {0} 页可能含扫描正文，请先识别当前页再继续",number))
    }
    if(!blocks.length&&!readable.length)throw Error(tf("第 {0} 页没有可译文字，请先识别扫描页再继续",number))
    for(const passage of readable){
     active.controller.signal.throwIfAborted();if(complete.some(row=>matches(row,passage)))continue
     chars+=passage.text.length;if(chars>2_000_000)throw Error(t("本轮翻译达到文字预算，可再次继续翻译"))
     setProgress(tf("本轮已译 {0} 段 · 第 {1} 页",count,number));active.jobId=crypto.randomUUID()
     const result=await researchRequest(context.client,'translatePdfPassage',{sessionId:context.sessionId,jobId:active.jobId,document,passage});active.jobId=undefined;active.controller.signal.throwIfAborted();complete.push(result);count++;setRows([...complete]);setProgress(tf("本轮已译 {0} 段 · 第 {1} 页",count,number))
    }
   }setProgress(t("逐段翻译已完成"))
  }catch(reason){if(!active.controller.signal.aborted)setError(reason instanceof Error?reason.message:String(reason))}
  finally{active.layout.close();if(run.current===active){run.current=undefined;setBusy(false)}}
 }
 return <aside className="pdf-translation-panel" aria-label={t("逐段对照译文")}>
  <div className="pdf-panel-actions"><strong>{t("逐段对照译文")}</strong><Button size="icon" variant="ghost" aria-label={t("关闭对照译文")} onClick={onClose}>×</Button></div>
  <p className="hint" title={model||undefined}>{t("点击开始将原文发送给当前会话模型，已译段落自动保存")}</p>
  <div className="pdf-panel-actions">{busy?<Button size="sm" variant="outline" onClick={stop}>{t("结束全文翻译")}</Button>:<Button size="sm" variant="primary" disabled={!context?.sessionId} onClick={()=>void start()}>{rows.length?t("继续全文翻译"):t("开始全文翻译")}</Button>}
   <Button size="sm" variant="ghost" disabled={!rows.length||busy} onClick={()=>{if(context?.sessionId)void researchRequest(context.client,'exportPdfTranslation',{sessionId:context.sessionId,document}).then(result=>onNotice(tf("译文已保存：{0}",result.path))).catch(reason=>setError(String(reason instanceof Error?reason.message:reason)))}}>{t("导出对照译文")}</Button></div>
  <p className="hint" role="status">{tf("已保存 {0} 段译文",rows.length)}{progress?' · '+progress:''}</p>{error?<p role="alert" className="caveat">{error}</p>:null}
  <div className="pdf-panel-actions"><Button size="sm" variant="outline" aria-pressed={layoutView} onClick={()=>setLayoutView(value=>!value)}>{layoutView?t("切到段落对照"):t("切到版式译文")}</Button><Button size="sm" variant="ghost" disabled={!rows.length||busy} onClick={()=>{if(context?.sessionId)void researchRequest(context.client,'exportPdfTranslation',{sessionId:context.sessionId,document,format:'docx'}).then(result=>onNotice(tf("译文已保存：{0}",result.path))).catch(reason=>setError(String(reason instanceof Error?reason.message:reason)))}}>{t("导出双语 Word")}</Button></div>
  {layoutView?<PdfTranslatedPage key={document.fingerprint+':'+page} doc={doc} page={page} rows={rows.filter(row=>current.some(passage=>matches(row,passage)))}/>:null}
  {!current.length?<p className="hint">{t("扫描页需先运行 OCR；公式保留原貌")}</p>:null}
  {current.some(row=>row.textOrigin==='ocr')?<p className="caveat">{t("当前译段来自 OCR，请核对原图中的数值、符号和单位")}</p>:null}
  <div className="pdf-translated-passages" hidden={layoutView}>{current.map((passage,index)=>{const translated=rows.find(row=>matches(row,passage));return <article key={index}><blockquote>{passage.text}</blockquote><p>{translated?.text??t("此段尚未翻译")}</p><Button variant="ghost" size="sm" onClick={()=>void quotePdf(context,{...document,page,...(passage.textOrigin?{textOrigin:passage.textOrigin}:{})},passage.text).catch(reason=>setError(String(reason instanceof Error?reason.message:reason)))}>{t("就此原段提问")}</Button></article>})}</div>
 </aside>
}
