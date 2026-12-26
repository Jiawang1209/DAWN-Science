import {useContext,useEffect,useRef,useState} from 'react'
import {PdfDrafts,usePdfEditorDraft} from './pdf-editor-drafts.js'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import type {LibraryFigure,LiteratureLibrary} from '../protocol/literature-library.js'
import type {PdfDocumentRef} from '../protocol/pdf-reading.js'
import {researchRequest} from './pdf-research-client.js'
import {quotePdf,requestPdfJump,usePdfReadingContext} from './pdf-reading-context.js'
import {PdfLayoutClient} from './pdf-layout-client.js'
import {renderPdfRegion} from './pdf-crop.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
import type {PdfRegion} from './pdf-region-selector.js'
const figureKey=(figure:LibraryFigure)=>JSON.stringify([figure.paperId,figure.id,figure.label,figure.caption,figure.tags,figure.note])
function FigureCard({figure,onUpdate,onOpen,onAsk}:{figure:LibraryFigure;onUpdate:(value:LibraryFigure,remove?:boolean)=>Promise<void>;onOpen:()=>Promise<void>;onAsk:()=>Promise<void>}){
 const context=usePdfReadingContext(),root=useRef<HTMLElement>(null),[image,setImage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const {value,change,saved}=usePdfEditorDraft(useContext(PdfDrafts)?.figures,figureKey(figure),
  ()=>({label:figure.label,caption:figure.caption,tags:figure.tags,note:figure.note}))
 useEffect(()=>{let alive=true,started=false;const observer=new IntersectionObserver(entries=>{if(!entries.some(entry=>entry.isIntersecting)||started||!context?.sessionId)return;started=true;observer.disconnect();void researchRequest(context.client,'readLiteratureFigure',{sessionId:context.sessionId,id:figure.id,previewOnly:true}).then(result=>{if(alive)setImage(result.figure.image??'')}).catch(reason=>{if(alive)setError(String(reason instanceof Error?reason.message:reason))})},{rootMargin:'120px'});if(root.current)observer.observe(root.current);return()=>{alive=false;observer.disconnect()}},[figure.id,context?.sessionId,context?.client])
 const run=async(action:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setError('');try{await action()}catch(reason){setError(String(reason instanceof Error?reason.message:reason))}finally{setBusy(false)}}
 return <article ref={root} className="pdf-gallery-card"><strong>{figure.label} · p.{figure.page}</strong>{image?<img src={'data:image/png;base64,'+image} loading="lazy" alt={figure.caption||figure.label}/>:<p className="hint">{t("图库预览按需载入")}</p>}<p>{figure.caption}</p>
  <div className="pdf-panel-actions"><Button size="sm" variant="ghost" disabled={busy} onClick={()=>void run(onOpen)}>{t("定位图片来源页")}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>void run(onAsk)}>{t("图片送入中间讨论")}</Button></div>
  <details><summary>{t("编辑图片资料")}</summary><label>{t("图片名称")}
   <input className="control" aria-label={t("图片名称")} maxLength={200} value={value.label} onChange={event=>{const text=event.currentTarget.value;change({label:text})}}/></label><label>{t("图片图注")}
   <textarea className="control" aria-label={t("图片图注")} maxLength={6000} value={value.caption} onChange={event=>{const text=event.currentTarget.value;change({caption:text})}}/></label><label>{t("图片标签")}
   <input className="control" aria-label={t("图片标签")} value={value.tags.join(', ')} onChange={event=>{const text=event.currentTarget.value;change({tags:text.split(/[,，]/).map(tag=>tag.trim())})}}/></label><label>{t("图片笔记")}
   <textarea className="control" aria-label={t("图片笔记")} maxLength={10000} value={value.note} onChange={event=>{const text=event.currentTarget.value;change({note:text})}}/></label>
   <div className="pdf-panel-actions"><Button size="sm" variant="outline" disabled={busy} onClick={()=>void run(()=>onUpdate({...figure,...value}).then(saved))}>{t("更新图片资料")}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>void run(()=>onUpdate({...figure,...value},true).then(saved))}>{t("移出这张馆藏图")}</Button></div>
  </details>{error?<p role="alert">{error}</p>:null}
 </article>
}
export function PdfGallery({doc,document,onClose,isVisible,initialRegion}:{doc:PDFDocumentProxy;document:PdfDocumentRef;onClose:()=>void;isVisible:(page:number)=>boolean;initialRegion?:PdfRegion|undefined}){
 const context=usePdfReadingContext(),[libraries,setLibraries]=useState<LiteratureLibrary[]>([]),[libraryId,setLibraryId]=useState(''),[figures,setFigures]=useState<LibraryFigure[]>([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[filter,setFilter]=useState(''),[count,setCount]=useState(30)
 const currentOwner=useRef(context?.sessionId);currentOwner.current=context?.sessionId
 const active=useRef<{controller:AbortController;layout:PdfLayoutClient;job?:string|undefined}|undefined>(undefined),alive=useRef(true),visible=useRef(isVisible);visible.current=isVisible
 const drafts=useContext(PdfDrafts)
 const [crop,setCrop]=useState(()=>initialRegion?{region:initialRegion,caption:''}:drafts?.crop)
 const pending=crop?.region,caption=crop?.caption??''
 useEffect(()=>{
  if(!initialRegion)return
  const next={region:initialRegion,caption:''}
  if(drafts)drafts.crop=next
  setCrop(next)
 },[initialRegion])
 const stop=()=>{const run=active.current;active.current=undefined;run?.controller.abort();run?.layout.close();if(run?.job&&context?.sessionId)void researchRequest(context.client,'cancelPdfResearch',{sessionId:context.sessionId,jobId:run.job}).catch(()=>{});setBusy(false)}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;stop()}},[])
 const refresh=async(id=libraryId)=>{if(!context?.sessionId)return;const result=await researchRequest(context.client,'getLiteratureLibrary',{sessionId:context.sessionId,summary:true,...(id?{libraryId:id}:{})});if(!alive.current)return;setLibraries(result.libraries);const chosen=id||result.libraries.find(lib=>result.papers.some(paper=>paper.libraryId===lib.id&&paper.sources.some(source=>source.fingerprint===document.fingerprint)))?.id||result.libraries[0]?.id;if(chosen!==libraryId)setLibraryId(chosen??'');setFigures(chosen?result.figures.filter(figure=>result.papers.some(paper=>paper.id===figure.paperId&&paper.libraryId===chosen)):[])}
 useEffect(()=>{setFigures([]);setCount(30);void refresh().catch(reason=>setError(String(reason instanceof Error?reason.message:reason)));return stop},[libraryId,document,context?.sessionId,context?.client])
 const scan=async()=>{if(!context?.sessionId||active.current)return;setError('');setBusy(true);const run={controller:new AbortController(),layout:new PdfLayoutClient(n=>visible.current(n)),job:crypto.randomUUID() as string|undefined};active.current=run
  try{let target=libraryId;if(!target){target=(await researchRequest(context.client,'editLiteratureLibrary',{sessionId:context.sessionId,action:'create',name:t("阅读馆藏")})).id}
   await researchRequest(context.client,'addLiteraturePdf',{sessionId:context.sessionId,libraryId:target,document,jobId:run.job!});run.job=undefined;run.controller.signal.throwIfAborted();let found=0
   for(let page=1;page<=doc.numPages;page++){run.controller.signal.throwIfAborted();setProgress(tf("正在提取第 {0}/{1} 页，已入库 {2} 张",page,doc.numPages,found));const candidates=await run.layout.graphics(doc,page,run.controller.signal)
    for(const candidate of candidates){run.controller.signal.throwIfAborted();if(found>=500)throw Error(t("本轮图库达到 500 张上限，已提取结果已保留"));const image=await renderPdfRegion(doc,page,candidate.rect,run.controller.signal);run.controller.signal.throwIfAborted();const figure=await researchRequest(context.client,'saveLiteratureFigure',{sessionId:context.sessionId,libraryId:target,document,page,rect:candidate.rect,image,label:candidate.label,caption:candidate.caption});run.controller.signal.throwIfAborted();found++;setFigures(old=>[...old.filter(row=>row.id!==figure.id),figure])}if(!visible.current(page))(await doc.getPage(page)).cleanup()
   }setProgress(tf("图库提取完成，共 {0} 张候选图，请核对图注和范围",found));await refresh(target)
  }catch(reason){if(!run.controller.signal.aborted&&alive.current)setError(String(reason instanceof Error?reason.message:reason))}finally{run.layout.close();if(active.current===run){active.current=undefined;if(alive.current)setBusy(false)}}
 }
 const operate=async(figure:LibraryFigure,discuss:boolean)=>{if(!context?.sessionId)return;const result=await researchRequest(context.client,'readLiteratureFigure',{sessionId:context.sessionId,id:figure.id});if(!alive.current||currentOwner.current!==context.sessionId)return;if(!result.document)throw Error(t("馆藏来源无法打开"));const location={...result.document,page:figure.page,region:figure.rect};if(discuss)await quotePdf(context,location,figure.caption||figure.label,false,t("解释这张图表及其局限"),{data:result.figure.image!,mimeType:'image/png'},()=>alive.current&&currentOwner.current===context.sessionId,result.label);else requestPdfJump(location)}
 const matches=figures.filter(figure=>[figure.label,figure.caption,figure.note,...figure.tags].join(' ').toLowerCase().includes(filter.toLowerCase()))
 useEffect(()=>setCount(old=>Math.min(old,Math.max(30,Math.ceil(matches.length/30)*30))),[matches.length])
 return <aside className="pdf-library-panel pdf-gallery" aria-label={t("自动文献图库")}><div className="pdf-panel-actions"><strong>{t("自动文献图库")}</strong><Button variant="ghost" size="icon" aria-label={t("收起文献图库")} onClick={onClose}>×</Button></div>
  <p className="hint">{t("识别 PDF 位图与图注附近的矢量绘图，保存截图、图注和原页坐标；候选结果需要核对")}</p>

   <select className="control" aria-label={t("图库所属文献库")} value={libraryId} disabled={busy} onChange={event=>setLibraryId(event.currentTarget.value)}><option value="">{t("使用新阅读馆藏")}</option>{libraries.map(lib=><option key={lib.id} value={lib.id}>{lib.name}</option>)}</select>
  {pending?<section><img className="pdf-gallery-pending" src={pending.image} alt={t("待入库框选区域")}/>
   <textarea className="control" aria-label={t("框选区域图注")} maxLength={6000} value={caption} onChange={event=>{
    const next={region:pending,caption:event.currentTarget.value}
    if(drafts)drafts.crop=next
    setCrop(next)
   }}/>
   <Button size="sm" variant="primary" disabled={busy||!context?.sessionId} onClick={()=>{if(!context?.sessionId)return;setBusy(true);setError('');void(async()=>{const target=libraryId||(await researchRequest(context.client,'editLiteratureLibrary',{sessionId:context.sessionId!,action:'create',name:t("阅读馆藏")})).id;await researchRequest(context.client,'addLiteraturePdf',{sessionId:context.sessionId!,libraryId:target,document,jobId:crypto.randomUUID()});await researchRequest(context.client,'saveLiteratureFigure',{sessionId:context.sessionId!,libraryId:target,document,page:pending.page,rect:pending.rect,image:pending.image.split(',')[1]!,label:t("框选区域"),caption});if(drafts&&drafts.crop===crop)drafts.crop=undefined
    if(alive.current){setCrop(current=>current===crop?undefined:current);await refresh(target)}})().catch(reason=>{if(alive.current)setError(String(reason instanceof Error?reason.message:reason))}).finally(()=>{if(alive.current)setBusy(false)})}}>{t("将框选图存入所选库")}</Button>
  </section>:null}
  <div className="pdf-panel-actions">{busy?<Button variant="outline" size="sm" onClick={stop}>{t("结束自动提图")}</Button>:<Button variant="primary" size="sm" disabled={!context?.sessionId} onClick={()=>void scan()}>{t("从当前 PDF 生成图库")}</Button>}</div>

   <input className="control" aria-label={t("筛选图注标签或笔记")} placeholder={t("筛选图注标签或笔记")} value={filter} onChange={event=>{setFilter(event.currentTarget.value);setCount(30)}}/>
  <p className="hint" role="status">{progress||tf("图库共 {0} 张",matches.length)}</p>{error?<p className="caveat" role="alert">{error}</p>:null}
  {matches.slice(Math.max(0,count-30),count).map(figure=><FigureCard key={figureKey(figure)} figure={figure} onOpen={()=>operate(figure,false)} onAsk={()=>operate(figure,true)} onUpdate={async(value,remove)=>{if(!context?.sessionId)return;await researchRequest(context.client,'editLiteratureFigure',{sessionId:context.sessionId,id:value.id,action:remove?'remove':'update',label:value.label,caption:value.caption,tags:value.tags.filter(Boolean),note:value.note});await refresh()}}/>)}
  {count>30?<Button variant="ghost" size="sm" onClick={()=>setCount(n=>Math.max(30,n-30))}>{t("载入上一组馆藏图")}</Button>:null}
  {matches.length>count?<Button variant="ghost" size="sm" onClick={()=>setCount(n=>n+30)}>{t("载入下一组馆藏图")}</Button>:null}
 </aside>
}
