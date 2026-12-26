import {useContext,useEffect,useRef,useState} from 'react'
import {PdfDrafts,usePdfEditorDraft} from './pdf-editor-drafts.js'
import type {Bibliography,LibraryPaper,LiteratureLibrary} from '../protocol/literature-library.js'
import type {PdfDocumentRef} from '../protocol/pdf-reading.js'
import {researchRequest} from './pdf-research-client.js'
import {quotePdf,requestPdfJump,usePdfReadingContext} from './pdf-reading-context.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
type Preview=Awaited<ReturnType<typeof loadPreview>>
const transferLimit=100 // transferLiteraturePapers limits IDs across all pages, not per page.
const loadPreview=(context:NonNullable<ReturnType<typeof usePdfReadingContext>>,path:string,jobId:string)=>researchRequest(context.client,'previewLiteratureImport',{sessionId:context.sessionId!,path,jobId})
const metadata=(paper:LibraryPaper):Bibliography=>{const {id:_,libraryId:__,sources:___,origin:____,updatedAt:_____,...value}=paper;return value}
function MetadataEditor({paper,onSave}:{paper:LibraryPaper;onSave:(value:Bibliography)=>Promise<void>}){
 const [expanded,setExpanded]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const {value,change,saved}=usePdfEditorDraft(useContext(PdfDrafts)?.papers,JSON.stringify([paper.libraryId,paper.id,paper.updatedAt]),()=>metadata(paper))
 const fields=[['title',t("题录标题")],['authors',t("作者（每行一位）")],['year',t("发表年份")],['journal',t("期刊或会议")],['doi','DOI'],['pmid','PMID'],['volume',t("卷号")],['issue',t("期号")],['pages',t("页码范围")],['url',t("文献网址")],['tags',t("标签（逗号分隔）")],['abstract',t("文献摘要")],['notes',t("题录笔记")]] as const
 return <details className="literature-metadata" onToggle={event=>setExpanded(event.currentTarget.open)}><summary>{paper.title} · {paper.year??''}</summary><p className="hint">{paper.authors.join('; ')} · {paper.journal??''}</p>
  {expanded?<> {fields.map(([key,label])=><label key={key}>{label}

   <textarea className="control" rows={key==='abstract'||key==='notes'?3:1} aria-label={label} value={key==='authors'?value.authors.join('\n'):key==='tags'?value.tags.join(', '):value[key]??''} onChange={event=>{const text=event.currentTarget.value;change({[key]:key==='authors'?text.split('\n'):key==='tags'?text.split(/[,，]/).map(v=>v.trim()):key==='year'?(text?Number(text):undefined):text})}}/>
  </label>)}
  <Button size="sm" variant="outline" disabled={busy} onClick={()=>{setBusy(true);setError('');void onSave({...value,authors:value.authors.map(author=>author.trim()).filter(Boolean),tags:value.tags.filter(Boolean)}).then(saved).catch(reason=>setError(String(reason instanceof Error?reason.message:reason))).finally(()=>setBusy(false))}}>{t("更新完整题录")}</Button>{error?<p role="alert">{error}</p>:null}</>:null}
 </details>
}
export function LiteratureLibraryPanel({document,onClose}:{document:PdfDocumentRef;onClose:()=>void}){
 const [total,setTotal]=useState<number>()
 const [displayCount,setDisplayCount]=useState(50)
 const context=usePdfReadingContext(),[libraries,setLibraries]=useState<LiteratureLibrary[]>([]),[papers,setPapers]=useState<LibraryPaper[]>([]),[libraryId,setLibraryId]=useState(''),[name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[target,setTarget]=useState(''),[selected,setSelected]=useState<string[]>([]),[query,setQuery]=useState(''),[all,setAll]=useState(false),[hits,setHits]=useState<{paperId:string;library:string;title:string;fingerprint:string;page:number;text:string;kind:'fulltext'|'metadata'}[]>([]),[preview,setPreview]=useState<Preview>(),[keys,setKeys]=useState<string[]>([]),[attachments,setAttachments]=useState(false),[previewPage,setPreviewPage]=useState(0)
 const [loading,setLoading]=useState(true),[searched,setSearched]=useState(false)
 const activeJob=useRef<string|undefined>(undefined),ownerNow=useRef(context?.sessionId),libraryNow=useRef(libraryId)
 ownerNow.current=context?.sessionId
 libraryNow.current=libraryId
 const alive=useRef(true),epoch=useRef(0),searchEpoch=useRef(0)
 useEffect(()=>{
  alive.current=true
  return()=>{
   alive.current=false;epoch.current++;searchEpoch.current++
   if(activeJob.current&&context?.sessionId)void researchRequest(context.client,'cancelPdfResearch',{sessionId:context.sessionId,jobId:activeJob.current}).catch(()=>{})
   activeJob.current=undefined
  }
 },[context?.sessionId,context?.client])
 const clearSearch=()=>{searchEpoch.current++;setSearched(false);setHits([])}
 const changeLibrary=(id:string)=>{
  if(id===libraryId)return
  // Clear synchronously so a new library never exposes the previous selection.
  epoch.current++;clearSearch();setSelected([]);setTarget('');setPapers([]);setTotal(undefined)
  setNotice('');setError('');setPreview(undefined);setDisplayCount(50);setLoading(true);setLibraryId(id)
 }
 const refresh=async(preserveSelection=false)=>{
  if(!context?.sessionId||!alive.current||ownerNow.current!==context.sessionId||libraryNow.current!==libraryId)return
  const at=++epoch.current
  setLoading(true)
  try{
   const result=await researchRequest(context.client,'getLiteratureLibrary',{sessionId:context.sessionId,offset:Math.max(0,displayCount-50),limit:50,figures:false,...(libraryId?{libraryId}:{})})
   if(!alive.current||at!==epoch.current)return
   setLibraries(result.libraries)
   const total=result.total??result.papers.length
   setTotal(total)
   if(!libraryId&&result.libraries[0]){
    setLibraryId(result.libraries[0].id)
    setPapers(result.papers.filter(row=>row.libraryId===result.libraries[0]!.id))
   }else setPapers(result.papers)
   if(!preserveSelection){setSelected([]);clearSearch()}
   setDisplayCount(old=>Math.min(old,Math.max(50,Math.ceil(total/50)*50)))
  }catch(reason){
   if(alive.current&&at===epoch.current)setError(String(reason instanceof Error?reason.message:reason))
  }finally{
   if(alive.current&&at===epoch.current)setLoading(false)
  }
 }
 useEffect(()=>{void refresh(true)},[context?.sessionId,context?.client,libraryId,displayCount])
 const run=async(action:()=>Promise<unknown>)=>{
  if(busy||!context?.sessionId)return
  const jobId=crypto.randomUUID()
  setBusy(true);setError('');setNotice('');activeJob.current=jobId
  try{await action()}catch(reason){
   if(alive.current&&activeJob.current===jobId)setError(String(reason instanceof Error?reason.message:reason))
  }finally{
   if(alive.current&&activeJob.current===jobId){activeJob.current=undefined;setBusy(false)}
  }
 }
 const canTransfer=!busy&&!loading&&selected.length>0&&selected.length<=transferLimit&&target!==libraryId&&libraries.some(lib=>lib.id===target)
 const sid=context?.sessionId??''
 const open=async(id:string,fingerprint?:string,page=1,text?:string,discuss=false)=>{if(!context)return;const result=await researchRequest(context.client,'openLiteraturePaper',{sessionId:sid,id,...(fingerprint?{fingerprint}:{})});if(!alive.current||ownerNow.current!==sid)return;const location={...result.document,page,...(text?{quote:text}:{})};if(discuss)await quotePdf(context,location,text??'',false,undefined,undefined,()=>alive.current&&ownerNow.current===sid,result.label);else requestPdfJump(location)}
 return <aside className="pdf-library-panel literature-library-manager" aria-label={t("多库文献管理")}>
  <div className="pdf-panel-actions"><strong>{t("多库文献管理")}</strong><Button size="icon" variant="ghost" aria-label={t("收起资料管理面板")} onClick={onClose}>×</Button></div>
  {busy||loading?<p role="status">{t("正在处理馆藏任务")}</p>:null}{notice?<p role="status">{notice}</p>:null}{error?<p role="alert" className="caveat">{error}</p>:null}
  <p className="hint">{t("文献库独立保存在 DAWN；库间复制保留独立笔记，移动保留条目身份")}</p>

   <select className="control" aria-label={t("当前文献库")} value={libraryId} disabled={busy} onChange={event=>changeLibrary(event.currentTarget.value)}><option value="" disabled>{t("选择文献库")}</option>{libraries.map(lib=><option key={lib.id} value={lib.id}>{lib.name} · {lib.scope===document.scope?t("当前项目"):t("其他项目")}</option>)}</select>
  <div className="pdf-panel-actions">

   <input className="control" aria-label={t("文献库名称")} placeholder={t("文献库名称")} maxLength={100} value={name} onChange={event=>setName(event.currentTarget.value)}/>
   <Button size="sm" variant="outline" disabled={busy||!name.trim()} onClick={()=>void run(async()=>{const lib=await researchRequest(context!.client,'editLiteratureLibrary',{sessionId:sid,action:'create',name});changeLibrary(lib.id);setName('')})}>{t("建立文献库")}</Button>
   <Button size="sm" variant="ghost" disabled={busy||!name.trim()||!libraryId} onClick={()=>void run(async()=>{await researchRequest(context!.client,'editLiteratureLibrary',{sessionId:sid,action:'rename',libraryId,name});await refresh()})}>{t("重命名所选库")}</Button>
   <Button size="sm" variant="ghost" disabled={busy||loading||!libraryId||total!==0} onClick={()=>void run(async()=>{await researchRequest(context!.client,'editLiteratureLibrary',{sessionId:sid,action:'remove',libraryId});changeLibrary('')})}>{t("移除空文献库")}</Button>
  </div>
  <div className="pdf-panel-actions"><Button size="sm" variant="primary" disabled={busy||loading||!libraryId} onClick={()=>void run(async()=>{await researchRequest(context!.client,'addLiteraturePdf',{sessionId:sid,libraryId,document,jobId:activeJob.current!});await refresh();setNotice(t("当前文献已入库，附件和全文索引已建立"))})}>{t("将此 PDF 纳入所选库")}</Button>
   <Button size="sm" variant="outline" disabled={busy||loading||!libraryId} onClick={()=>void run(async()=>{const paths=await window.dawn?.pickFiles?.('any');if(!paths?.[0])return;const result=await loadPreview(context!,paths[0],activeJob.current!);if(alive.current){setPreview(result);setKeys(result.entries.map(row=>row.key));setPreviewPage(0);setAttachments(false)}})}>{t("预览题录或 Zotero 文件")}</Button></div>
  {preview?<section className="literature-import-preview" aria-label={t("导入条目预览")}><p>{tf("共 {0} 条，已选 {1} 条",preview.entries.length,keys.length)}</p>{preview.warnings.map((warning,index)=><p className="hint" key={index}>{warning}</p>)}
   <label>
   <input className="control" type="checkbox" checked={keys.length===preview.entries.length} onChange={event=>setKeys(event.currentTarget.checked?preview.entries.map(row=>row.key):[])}/>{t("勾选全部题录")}</label>
   {preview.entries.slice(previewPage*40,previewPage*40+40).map(row=><label key={row.key} className="literature-import-row">
   <input className="control" type="checkbox" checked={keys.includes(row.key)} onChange={event=>{const checked=event.currentTarget.checked;setKeys(old=>checked?[...old,row.key]:old.filter(key=>key!==row.key))}}/>{row.title} · {row.authors.join('; ')} · {row.pdfs.length} PDF</label>)}
   <div className="pdf-panel-actions"><Button size="sm" variant="ghost" disabled={!previewPage} onClick={()=>setPreviewPage(n=>n-1)}>{t("前一组导入题录")}</Button><Button size="sm" variant="ghost" disabled={(previewPage+1)*40>=preview.entries.length} onClick={()=>setPreviewPage(n=>n+1)}>{t("后一组导入题录")}</Button></div>
   <label>
   <input className="control" type="checkbox" checked={attachments} onChange={event=>setAttachments(event.currentTarget.checked)}/>{t("同时复制所选条目的本地 PDF 附件（保留原文件）")}</label>
   <div className="pdf-panel-actions"><Button size="sm" variant="primary" disabled={busy||!keys.length} onClick={()=>void run(async()=>{const result=await researchRequest(context!.client,'commitLiteratureImport',{sessionId:sid,jobId:activeJob.current!,token:preview.token,libraryId,keys,attachments});setNotice(tf("新增 {0} 条，合并 {1} 条",result.added,result.merged));setPreview(undefined);await refresh();if(result.issues.length)setError(result.issues.join('\n'))})}>{t("确认所选题录入库")}</Button><Button size="sm" variant="ghost" onClick={()=>setPreview(undefined)}>{t("放弃本次导入预览")}</Button></div>
  </section>:null}
  <form className="pdf-panel-actions" onSubmit={event=>{event.preventDefault()
   if(!query.trim()||!libraryId)return
   void run(async()=>{
    clearSearch()
    const at=searchEpoch.current
    try{
     const result=await researchRequest(context!.client,'searchLiteratureLibraries',{sessionId:sid,libraryIds:all?libraries.map(lib=>lib.id):[libraryId],query:query.trim()})
     if(alive.current&&searchEpoch.current===at){setHits(result.hits);setSearched(true)}
    }catch(reason){if(searchEpoch.current===at)throw reason}
   })}}>

   <input className="control" aria-label={t("馆藏全文检索词")} placeholder={t("馆藏全文检索词")} maxLength={300} value={query} onChange={event=>{clearSearch();setQuery(event.currentTarget.value)}}/>
   <label>
   <input className="control" type="checkbox" checked={all} onChange={event=>{clearSearch();setAll(event.currentTarget.checked)}}/>{t("跨全部文献库")}</label>
   <Button type="submit" size="sm" variant="outline" disabled={busy||!query.trim()||!libraryId}>{t("检索馆藏全文")}</Button>
  </form>
  {searched&&!hits.length?<p role="status" className="hint">{t("没有匹配内容")}</p>:null}
  {hits.map((hit,index)=><article className="pdf-library-hit" key={index}><strong>{hit.library} · {hit.title}{hit.kind==='fulltext'?` · p.${hit.page}`:null}</strong><blockquote>{hit.text}</blockquote>{hit.kind==='metadata'?<p className="hint">{t("题录或笔记命中，非 PDF 原文")}</p>:null}<div className="pdf-panel-actions"><Button size="sm" variant="ghost" disabled={!hit.fingerprint||hit.kind==='metadata'} onClick={()=>void run(()=>open(hit.paperId,hit.fingerprint,hit.page,hit.text))}>{t("定位馆藏原文")}</Button><Button size="sm" variant="ghost" disabled={!hit.fingerprint||hit.kind==='metadata'} onClick={()=>void run(()=>open(hit.paperId,hit.fingerprint,hit.page,hit.text,true))}>{t("馆藏引文送入讨论")}</Button></div></article>)}
  <div className="pdf-panel-actions">
   <select className="control" aria-label={t("条目转入目标库")} disabled={busy} value={target} onChange={event=>setTarget(event.currentTarget.value)}><option value="">{t("选择目标文献库")}</option>{libraries.filter(lib=>lib.id!==libraryId).map(lib=><option key={lib.id} value={lib.id}>{lib.name}</option>)}</select>
   <Button size="sm" variant="outline" disabled={!canTransfer} onClick={()=>void run(async()=>{await researchRequest(context!.client,'transferLiteraturePapers',{sessionId:sid,ids:selected,target,mode:'copy'});await refresh()})}>{t("复制所选条目到目标库")}</Button><Button size="sm" variant="ghost" disabled={!canTransfer} onClick={()=>void run(async()=>{await researchRequest(context!.client,'transferLiteraturePapers',{sessionId:sid,ids:selected,target,mode:'move'});await refresh()})}>{t("移动所选条目到目标库")}</Button></div>
  {libraryId&&total!==undefined?<p className="hint" role="status">{selected.length?tf("共 {0} 条，已选 {1} 条",total,selected.length):tf("当前库共 {0} 条文献",total)}</p>:null}
  {selected.length>=transferLimit?<p className="hint" role="status">{tf("每次最多移动或复制 {0} 条文献",transferLimit)}</p>:null}
  {papers.map(paper=><article className="literature-paper" key={paper.id+paper.updatedAt}><label>
   <input className="control" type="checkbox" aria-description={paper.title} checked={selected.includes(paper.id)}
    disabled={selected.length>=transferLimit&&!selected.includes(paper.id)}
    onChange={event=>{const checked=event.currentTarget.checked;setSelected(old=>checked?[...old,paper.id]:old.filter(id=>id!==paper.id))}}/>{t("选中此条题录")}</label><MetadataEditor paper={paper} onSave={async value=>{await researchRequest(context!.client,'editLiteraturePaper',{sessionId:sid,id:paper.id,metadata:value});await refresh()}}/>
   <p className="hint">{paper.sources.map(source=>`${source.name} · ${source.indexedPages}/${source.pages}`).join('; ')}</p><Button size="sm" variant="ghost" disabled={!paper.sources.length||busy} onClick={()=>void run(()=>open(paper.id))}>{t("打开馆藏 PDF")}</Button>
  </article>)}
  {displayCount>50?<Button size="sm" variant="ghost" disabled={busy||loading} onClick={()=>setDisplayCount(value=>Math.max(50,value-50))}>{t("载入上一组题录")}</Button>:null}
  {total!==undefined&&total>displayCount?<Button size="sm" variant="ghost" disabled={busy||loading} onClick={()=>setDisplayCount(value=>value+50)}>{t("载入下一组题录")}</Button>:null}
 </aside>
}
