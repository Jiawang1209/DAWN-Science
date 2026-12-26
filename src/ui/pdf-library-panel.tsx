import {researchRequest} from './pdf-research-client.js'
import {useContext,useEffect,useRef,useState} from 'react'
import {PdfDrafts,usePdfEditorDraft} from './pdf-editor-drafts.js'
import type {PdfDocumentRef} from '../protocol/pdf-reading.js'
import type {PdfLibraryEntry,PdfLibraryHit} from '../protocol/pdf-research.js'
import {quotePdf,requestPdfJump,usePdfReadingContext} from './pdf-reading-context.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
// The initial list and full-text searches may both finish after a successful removal.
const newLibrarySession=()=>({alive:true,epoch:0,jobId:undefined as string|undefined,removed:new Set<string>()})
function LibraryEntry({entry,onSave,onRemove}:{entry:PdfLibraryEntry;onSave:(entry:PdfLibraryEntry)=>Promise<void>;onRemove:()=>void}){
 const {value:{title,tags,status},change,saved}=usePdfEditorDraft(useContext(PdfDrafts)?.entries,JSON.stringify([entry.id,entry.updatedAt]),
  ()=>({title:entry.title,tags:entry.tags.join(', '),status:entry.status}))
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 return <article className="pdf-library-entry"><Button size="sm" variant="ghost" onClick={()=>requestPdfJump({...entry.document,page:1})}>{entry.title}</Button>
  <p className="hint">{entry.doi??entry.document.path}</p><p className="hint">{tf("已索引 {0}/{1} 页",entry.indexedPages,entry.totalPages)}</p>
  <label>{t("文献标题")}
   <input className="control" value={title} maxLength={500} onChange={event=>change({title:event.currentTarget.value})}/>
  </label>
  <label>{t("阅读标签（逗号分隔）")}
   <input className="control" value={tags} onChange={event=>change({tags:event.currentTarget.value})}/>
  </label>
  <label>{t("文献阅读状态")}
   <select className="control" value={status} onChange={event=>change({status:event.currentTarget.value as PdfLibraryEntry['status']})}><option value="unread">{t("尚未阅读")}</option><option value="reading">{t("正在阅读")}</option><option value="read">{t("已经读完")}</option></select>
  </label>
  <div className="pdf-panel-actions"><Button size="sm" variant="outline" disabled={busy||!title.trim()} onClick={()=>{setBusy(true);setError('');void onSave({...entry,title:title.trim(),tags:tags.split(/[,，]/).map(tag=>tag.trim()).filter(Boolean),status}).then(saved).catch(reason=>setError(String(reason instanceof Error?reason.message:reason))).finally(()=>setBusy(false))}}>{t("更新文献资料")}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={onRemove}>{t("移出阅读资料库")}</Button></div>{error?<p role="alert" className="caveat">{error}</p>:null}
 </article>
}
export function PdfLibraryPanel({document,onClose}:{document:PdfDocumentRef;onClose:()=>void}){
 const context=usePdfReadingContext(),[entries,setEntries]=useState<PdfLibraryEntry[]>([]),[hits,setHits]=useState<PdfLibraryHit[]>([]),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[searched,setSearched]=useState(false)
 const active=useRef(newLibrarySession())
 useEffect(()=>{const state=newLibrarySession();active.current=state
  setEntries([]);setHits([]);setError('');setSearched(false);setBusy(false)
  if(context?.sessionId)void researchRequest(context.client,'listPdfLibrary',{sessionId:context.sessionId}).then(value=>{
   // A collection can finish before the initial list arrives.
   if(state.alive)setEntries(current=>[...current,...value.entries.filter(entry=>!state.removed.has(entry.id)&&!current.some(saved=>saved.id===entry.id))])
  }).catch(reason=>{if(state.alive)setError(String(reason instanceof Error?reason.message:reason))})
  return()=>{state.alive=false;if(state.jobId&&context?.sessionId)void researchRequest(context.client,'cancelPdfResearch',{sessionId:context.sessionId,jobId:state.jobId}).catch(()=>{})}
 },[context?.sessionId,context?.client,document.scope])
 const collect=async()=>{if(!context?.sessionId||busy)return;const state=active.current;state.jobId=crypto.randomUUID();setBusy(true);setError('')
  try{
   const entry=await researchRequest(context.client,'collectPdfLibrary',{sessionId:context.sessionId,document,jobId:state.jobId})
   if(state.alive){
    state.removed.delete(entry.id)
    setEntries(old=>[entry,...old.filter(value=>value.id!==entry.id)])
   }
  }catch(reason){if(state.alive)setError(String(reason instanceof Error?reason.message:reason))}finally{state.jobId=undefined;if(state.alive)setBusy(false)}
 }
 const search=async()=>{if(!context?.sessionId||!query.trim()||busy)return;const state=active.current,epoch=++state.epoch;setBusy(true);setError('');setHits([]);setSearched(false)
  try{
   const result=await researchRequest(context.client,'searchPdfLibrary',{sessionId:context.sessionId,query:query.trim(),limit:20})
   if(state.alive&&state.epoch===epoch){setHits(result.hits.filter(hit=>!state.removed.has(hit.id)));setSearched(true)}
  }catch(reason){if(state.alive&&state.epoch===epoch)setError(String(reason instanceof Error?reason.message:reason))}finally{if(state.alive&&state.epoch===epoch)setBusy(false)}
 }
 const remove=async(id:string)=>{
  if(!context?.sessionId)return
  const state=active.current
  try{
   await researchRequest(context.client,'removePdfLibrary',{sessionId:context.sessionId,id})
   if(!state.alive)return
   state.removed.add(id)
   setEntries(old=>old.filter(row=>row.id!==id))
   setHits(old=>old.filter(row=>row.id!==id))
  }catch(reason){if(state.alive)setError(String(reason instanceof Error?reason.message:reason))}
 }
 return <aside className="pdf-library-panel" aria-label={t("项目阅读资料库")}>
  <div className="pdf-panel-actions"><strong>{t("项目阅读资料库")}</strong><Button size="icon" variant="ghost" aria-label={t("关闭阅读资料库")} onClick={onClose}>×</Button></div>
  <p className="hint">{t("仅检索主动收藏的文献；移出资料库保留原 PDF")}</p>
  <Button size="sm" variant="primary" disabled={busy||!context?.sessionId} onClick={()=>void collect()}>{t("收藏或更新当前文献")}</Button>
  <form className="pdf-panel-actions" onSubmit={event=>{event.preventDefault();void search()}}>
   <input className="control" aria-label={t("检索已收藏文献全文")} placeholder={t("检索已收藏文献全文")} maxLength={300} value={query} onChange={event=>{active.current.epoch++;if(!active.current.jobId)setBusy(false);setSearched(false);setHits([]);setQuery(event.currentTarget.value)}}/>
   <Button type="submit" variant="outline" size="sm" disabled={busy||!query.trim()}>{t("检索阅读资料")}</Button>
  </form>
  {busy?<p role="status">{t("正在处理阅读资料")}</p>:null}{error?<p role="alert" className="caveat">{error}</p>:null}
  {searched?<section aria-label={t("文献全文命中")}>{!hits.length?<p className="hint">{t("已收藏文献中没有命中")}</p>:null}{hits.map((hit,index)=><article className="pdf-library-hit" key={index}><strong>{hit.title} · {tf("第 {0} 页",hit.page)}</strong><blockquote>{hit.text}</blockquote>{hit.stale?<p className="caveat">{t("来源文件已变化或不可用，请重新打开并更新收藏")}</p>:<div className="pdf-panel-actions"><Button size="sm" variant="ghost" onClick={()=>requestPdfJump({...hit.document,page:hit.page,quote:hit.text})}>{t("查看文献命中原文")}</Button><Button size="sm" variant="ghost" onClick={()=>void quotePdf(context,{...hit.document,page:hit.page},hit.text).catch(reason=>setError(String(reason instanceof Error?reason.message:reason)))}>{t("引用到中间讨论")}</Button></div>}</article>)}</section>:null}
  {entries.map(entry=><LibraryEntry key={entry.id+entry.updatedAt} entry={entry} onSave={async value=>{if(!context?.sessionId)return;const state=active.current;const saved=await researchRequest(context.client,'updatePdfLibrary',{sessionId:context.sessionId,id:value.id,title:value.title,tags:value.tags,status:value.status});if(state.alive)setEntries(old=>old.map(row=>row.id===saved.id?saved:row))}} onRemove={()=>void remove(entry.id)}/>) }
 </aside>
}
