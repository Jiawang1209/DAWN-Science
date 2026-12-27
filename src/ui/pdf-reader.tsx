import type {PdfRange} from '../protocol/pdf-range.js'
import {researchRequest} from './pdf-research-client.js'
import type {PdfOcrResult} from '../protocol/pdf-ocr.js'
import {renderPdfPageImage} from './pdf-crop.js'
import {ProjectPreviewDock} from './project-literature.js'
import {useContext,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {useStore} from '@nanostores/react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import type {PdfRegion} from './pdf-region-selector.js'
import type {PdfAnnotation,PdfRect} from '../protocol/pdf-reading.js'
import {Button,Loader} from './primitives.js'
import {t,tf} from './i18n/index.js'
import {在组词} from './ime.js'
import {PdfOutline} from './pdf-outline.js'
import {PdfNavigationHistory} from './pdf-navigation.js'
import {PdfThumbnails} from './pdf-thumbnails.js'
import {PdfContentsNavigation} from './pdf-contents-navigation.js'
import {PdfTranslationPanel} from './pdf-translation-panel.js'
import {PdfDrafts,createPdfDrafts} from './pdf-editor-drafts.js'
import {PdfGallery} from './pdf-gallery.js'
import {PdfLibraryPanel} from './pdf-library-panel.js'
import {LiteratureLibraryPanel} from './literature-library-panel.js'
import {pdfTextTarget} from '../protocol/pdf-contents.js'
import {PdfPage} from './pdf-page.js'
import {PdfAnnotations} from './pdf-annotations.js'
import {BoundedCache,pageLayout,visiblePages,pdfText} from './pdf-reading-model.js'
import {$pdfJump,pdfDocument,quotePdf,usePdfReadingContext,usePdfReadingRecord} from './pdf-reading-context.js'
import {readPdfSelection,type PdfTextSelection} from './pdf-selection.js'
import {SessionMenu} from './session-menu-items.js'
import {上箭头图标,下箭头图标,搜索图标,概览图标,铅笔图标,下划线图标,图片文件图标} from './icons.js'

const DEFAULT_SIZE:[number,number]=[480,640]
const EMPTY_MARKS:readonly PdfAnnotation[]=[]
// All of these occupy the same slot beside the paper. Only the active panel
// owns focus, document-scanning workers, and any reference or crop that opened it.
type ReaderPanel =
 | {kind:'chapters'|'pages'}
 | {kind:'figures'|'references';number?:string}
 | {kind:'gallery';region?:PdfRegion}
 | {kind:'manager'|'library'}
/** The reader owns navigation; page canvases do not subscribe to chat or annotations. */
export function PdfReader({base64,path,range:pdfRange,expanded=false,fitContainer=false,onExpandReading}:{base64:string;path:string;range?:PdfRange|undefined;expanded?:boolean;fitContainer?:boolean;onExpandReading?:(()=>void)|undefined}){
 const context=usePdfReadingContext(),jump=useStore($pdfJump),papers=useContext(ProjectPreviewDock)
 const [panel,setPanel]=useState<ReaderPanel>()
 const [showTranslation,setShowTranslation]=useState(false),[exporting,setExporting]=useState(false)
 const commitCount=useRef(0)
 useLayoutEffect(()=>{if(reader.current)reader.current.dataset.readerCommits=String(++commitCount.current)})
 const history=useRef(new PdfNavigationHistory()),pageNow=useRef(1)
 const [doc,setDoc]=useState<PDFDocumentProxy>(),[fingerprint,setFingerprint]=useState(''),[error,setError]=useState('')
 const [page,setPage]=useState(1),[pageInput,setPageInput]=useState('1'),[zoom,setZoom]=useState(1),[fit,setFit]=useState<'width'|'page'>('width'),[continuous,setContinuous]=useState(false)
 pageNow.current=page
 const textNavigate=useCallback((text:string,at:number)=>{const target=pdfTextTarget(text,at);if(target)setPanel({kind:target.kind==='figure'?'figures':'references',number:target.number})},[])
 const [dimensions,setDimensions]=useState<ReadonlyMap<number,[number,number]>>(new Map()),[box,setBox]=useState({width:400,height:500}),[top,setTop]=useState(0)
 const [selected,setSelected]=useState<PdfTextSelection>(),[crop,setCrop]=useState(false),[region,setRegion]=useState<PdfRegion>(),[regionEvidence,setRegionEvidence]=useState<{page:number;rect:PdfRect}>(),[showMarks,setShowMarks]=useState(false),[showSearch,setShowSearch]=useState(false)
 const [query,setQuery]=useState(''),[searching,setSearching]=useState(false),[searched,setSearched]=useState(0),[matches,setMatches]=useState<number[]>([]),[searchAt,setSearchAt]=useState(0),[hitCount,setHitCount]=useState(0)
 const [notice,setNotice]=useState(''),[evidence,setEvidence]=useState<{page:number;quote:string}>(),[jumpNonce,setJumpNonce]=useState(0)
 const [options,setOptions]=useState<{top:number;left:number}>(),optionsButton=useRef<HTMLButtonElement>(null),reader=useRef<HTMLDivElement>(null),[selectionAt,setSelectionAt]=useState({top:45,left:12}),staging=useRef(false)
 const viewport=useRef<HTMLDivElement>(null),scrollFrame=useRef(0),requestedPage=useRef<number|undefined>(undefined),requestedOffset=useRef(0),searchEpoch=useRef(0)
 const searchButton=useRef<HTMLButtonElement>(null),chaptersButton=useRef<HTMLButtonElement>(null),panelRoot=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{if(panel)panelRoot.current?.querySelector('button')?.focus({preventScroll:true})},[panel])
 const closePanel=()=>{
  setPanel(undefined)
  const trigger=panel?.kind==='chapters'?chaptersButton:optionsButton
  trigger.current?.focus()
 }
 const closeSearch=()=>{
  searchEpoch.current++
  setSearching(false)
  setShowSearch(false)
  searchButton.current?.focus()
 }
 const [ocrPages,setOcrPages]=useState<ReadonlyMap<number,PdfOcrResult>>(new Map()),[ocrBusy,setOcrBusy]=useState(false)
 const ocrJob=useRef<{id:string;controller:AbortController}|undefined>(undefined)
 const cancelOcr=()=>{const job=ocrJob.current;if(job){job.controller.abort();void context?.client.get('cancelPdfOcr',{jobId:job.id}).catch(()=>{});ocrJob.current=undefined}setOcrBusy(false)}
 useEffect(()=>()=>{const job=ocrJob.current;if(job){job.controller.abort();void context?.client.get('cancelPdfOcr',{jobId:job.id}).catch(()=>{});ocrJob.current=undefined}},[base64,path,pdfRange,context?.scope,context?.client])
 const intent=useRef(0)
 const textCache=useRef(new BoundedCache<number,string>(16,2_000_000,value=>value.length*2))
 const document=useMemo(()=>fingerprint?pdfDocument(context,path,fingerprint):undefined,[fingerprint,path,context?.scope,context?.root])
 const drafts=useMemo(createPdfDrafts,[document,context?.sessionId])
 const reading=usePdfReadingRecord(document)
 const first=dimensions.get(1)??DEFAULT_SIZE
 const sizeFor=useCallback((n:number)=>dimensions.get(n)??first,[dimensions,first])
 const scaleFor=useCallback((n:number)=>{
  const [w,h]=sizeFor(n)
  // 整页模式扣除视口四周各 12px 的内边距。窄坞里可用高度可能不足 180px。
  if(fit==='page')return Math.min(Math.max(1,box.width-24)/w,Math.max(1,box.height-24)/h)*zoom
  return Math.max(.1,Math.max(160,box.width-24)/w*zoom)
 },[sizeFor,box,fit,zoom])
 const layout=useMemo(()=>pageLayout(doc?.numPages??0,first[1]!*scaleFor(1),new Map([...dimensions].map(([n,[,h]])=>[n,h*scaleFor(n)])),12),[doc,dimensions,first,scaleFor])
 const range=continuous?visiblePages(layout,top,box.height):{start:page-1,end:page-1}
 const committedRange=useRef(range);committedRange.current=range
 useLayoutEffect(()=>{if(continuous)setTop(viewport.current?.scrollTop??0)},[layout,box.height,continuous])
 const visible=useRef(new Set<number>());visible.current=new Set(Array.from({length:Math.max(0,range.end-range.start+1)},(_,i)=>range.start+i+1))
 const geometry=useRef({layout,continuous});geometry.current={layout,continuous}
 const rememberPosition=()=>{const state=geometry.current,n=pageNow.current,start=state.continuous?(state.layout.offsets[n-1]??0):0,height=state.layout.sizes[n-1]??1;history.current.updateCurrent(n,Math.max(0,Math.min(1,((viewport.current?.scrollTop??0)-start)/height)))}
 const onSize=useCallback((n:number,w:number,h:number)=>setDimensions(previous=>previous.get(n)?.[0]===w&&previous.get(n)?.[1]===h?previous:new Map(previous).set(n,[w,h])),[])
 const go=useCallback((n:number,quote?:string,record=true,offset=0)=>{
  if(!doc)return
  cancelOcr();intent.current++
  n=Math.max(1,Math.min(doc.numPages,Math.floor(n)||1));if(record){rememberPosition();history.current.visit(n,offset)}setPage(n);setPageInput(String(n));setSelected(undefined);setRegion(undefined);setCrop(false);setRegionEvidence(undefined)
  setNotice('');setEvidence(quote?{page:n,quote}:undefined);requestedPage.current=quote&&n===pageNow.current?undefined:n;requestedOffset.current=offset;setJumpNonce(value=>value+1)
 },[doc])
 useEffect(()=>{
  let alive=true,cleanup:(()=>Promise<void>)|undefined
  history.current=new PdfNavigationHistory();setPanel(undefined)
  setShowTranslation(false);setShowSearch(false);setQuery('');setShowMarks(false);setOptions(undefined)
  intent.current++;setOcrPages(new Map());setOcrBusy(false);setDoc(undefined);setFingerprint('');setError('');setPage(1);setPageInput('1');setDimensions(new Map());setSelected(undefined);setRegion(undefined);setCrop(false);setRegionEvidence(undefined);setEvidence(undefined);setNotice('');setTop(0);textCache.current.clear();setHitCount(0);setSearchAt(0);setSearched(0);searchEpoch.current++;setSearching(false);setMatches([])
  void import('./pdf-engine.js').then(async({loadPdf})=>{
   if(!alive)return
   if(pdfRange&&!context)throw Error('PDF 分块读取缺少本地阅读上下文');const loaded=loadPdf(base64,pdfRange&&context?{range:pdfRange,client:context.client,onProgress:bytes=>{if(alive&&reader.current)reader.current.dataset.rangeBytes=String(bytes)},onError:message=>{if(alive)setError(message)}}:undefined);cleanup=loaded.destroy
   const [pdf,hash]=await Promise.all([loaded.task.promise,loaded.fingerprint]);if(!alive)return
   const first=await pdf.getPage(1),size=first.getViewport({scale:1})
   if(alive){setDimensions(new Map([[1,[size.width,size.height]]]));setFingerprint(hash);setDoc(pdf)}
  }).catch(reason=>{if(alive)setError(reason instanceof Error?reason.message:String(reason))})
  return()=>{alive=false;intent.current++;searchEpoch.current++;void cleanup?.().catch(()=>{});if(pdfRange&&context)void context.client.get('closePdfRange',{token:pdfRange.token}).catch(()=>{})}
 },[base64,path,pdfRange,context?.scope])
 useEffect(()=>{
  const el=viewport.current;if(!el)return
  const measure=()=>setBox(previous=>{const next={width:el.clientWidth||400,height:el.clientHeight||500};return next.width===previous.width&&next.height===previous.height?previous:next})
  let frame=0
  const observer=new ResizeObserver(()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure)})
  observer.observe(el);measure();return()=>{observer.disconnect();cancelAnimationFrame(frame)}
 },[expanded,fitContainer])
 useEffect(()=>{if(reading.ready&&doc){setZoom(reading.record.zoom);go(Math.min(doc.numPages,reading.record.page))}},[reading.ready,doc])
 useEffect(()=>{
  const location=jump?.location
  if(!location||!document||!reading.ready||location.path!==document.path||location.scope!==document.scope)return
  if(location.fingerprint!==document.fingerprint){setNotice(t("PDF 文件版本已变化，未套用旧引用位置"));$pdfJump.set(undefined);return}
  if(location.page>doc!.numPages){setNotice(t("PDF 引用页码超出文档范围，请核对来源"));$pdfJump.set(undefined);return}
  go(location.page,location.textOrigin==='ocr'&&!ocrPages.has(location.page)?undefined:location.quote,true,location.region?.[1]??0);if(location.textOrigin==='ocr'&&!ocrPages.has(location.page))setNotice(t("这是 OCR 来源，请先识别该页后再核对文字"));if(location.region){setRegionEvidence({page:location.page,rect:location.region});setNotice(t("已定位图像区域，请结合原图核对"))}$pdfJump.set(undefined)
 },[jump,document,go,reading.ready])
 useEffect(()=>{
  if(requestedPage.current===undefined)return
  const n=requestedPage.current,offset=(continuous?(layout.offsets[n-1]??0):0)+requestedOffset.current*(layout.sizes[n-1]??0)
  viewport.current?.scrollTo({top:offset,behavior:'instant'});setTop(offset);if(dimensions.has(n))requestedPage.current=undefined
 },[layout,continuous,jumpNonce,dimensions])
 useEffect(()=>{setPageInput(String(page))},[page])
 useEffect(()=>{if(reading.ready)reading.position(page,zoom)},[page,zoom,reading.ready])
 useEffect(()=>()=>{cancelAnimationFrame(scrollFrame.current)},[])
 const located=useCallback((state:'found'|'partial'|'missing')=>setNotice(state==='found'?t("已定位原文；文字匹配不代表结论已核验"):state==='partial'?t("仅匹配部分原文，请核对完整引文"):t("当前页未找到所引原句，请核对页码或文件")),[])
 const scroll=()=>{
  if(scrollFrame.current)return
  scrollFrame.current=requestAnimationFrame(()=>{scrollFrame.current=0;const y=viewport.current?.scrollTop??0;if(continuous){const next=visiblePages(layout,y,box.height),n=visiblePages(layout,y+20,0,0).start+1,previous=committedRange.current;if(next.start!==previous.start||next.end!==previous.end||n!==pageNow.current){committedRange.current=next;setTop(y);if(n!==pageNow.current){pageNow.current=n;setPage(n)}}}})
 }
 const select=()=>{
  if(!viewport.current||crop)return
  intent.current++;setRegion(undefined)
  const result=readPdfSelection(viewport.current,window.getSelection())
  if(result.state==='selected'){setSelected(result);setNotice('');const box=window.getSelection()?.getRangeAt(0).getBoundingClientRect(),root=reader.current?.getBoundingClientRect();if(box&&root)setSelectionAt({left:Math.max(8,Math.min(root.width-440,box.left-root.left)),top:Math.max(42,Math.min(root.height-84,box.bottom-root.top+6))})}
  else{setSelected(undefined);if(result.state==='invalid')setNotice(result.reason==='cross-page'?t("跨页选段请分开提问，每次选择一页原文"):t("请将 PDF 选段限制在 20000 字符以内"))}
 }
 const mark=(kind:'highlight'|'underline')=>{
  if(!selected)return
  const annotation:PdfAnnotation={id:crypto.randomUUID(),page:selected.page,kind,quote:selected.text,rects:selected.rects,note:'',createdAt:Date.now()}
  reading.update({...reading.record,annotations:[...reading.record.annotations,annotation]});setSelected(undefined);window.getSelection()?.removeAllRanges()
 }
 const stageQuote=async(source:PdfTextSelection|PdfRegion,question?:string)=>{
  if(!document||staging.current)return
  staging.current=true
  const generation=intent.current,current=()=>intent.current===generation
  try{
   if('image'in source)await quotePdf(context,{...document,page:source.page,region:source.rect},t("PDF 图表截图"),false,undefined,{data:source.image.split(',')[1]!,mimeType:'image/png'},current)
   else await quotePdf(context,{...document,page:source.page,...(source.origin?{textOrigin:source.origin}:{})},source.text,false,question,undefined,current)
   if(current()){setSelected(undefined);setRegion(undefined);setCrop(false);window.getSelection()?.removeAllRanges();setNotice(t("已加入中间会话，在输入框中编辑问题"))}
  }catch(reason){if(current())setNotice(reason instanceof Error?reason.message:String(reason))}
  finally{staging.current=false}
 }
 const recognise=async(engine:'system'|'vision')=>{
  if(!doc||!document||!context||ocrJob.current)return
  const job={id:crypto.randomUUID(),controller:new AbortController()},number=page,client=context.client
  ocrJob.current=job;setOcrBusy(true);setNotice(t("正在识别当前页，可随时停止"))
  try{
   // A scan can still contain native page numbers or headers. Explicit OCR
   // operates on the whole page and keeps its origin visible to the reader.
   job.controller.signal.throwIfAborted()
   const image=await renderPdfPageImage(doc,number,job.controller.signal)
   job.controller.signal.throwIfAborted()
   const result=await client.get<PdfOcrResult>('recognisePdfPage',{jobId:job.id,document,page:number,image,engine})
   if(ocrJob.current!==job||job.controller.signal.aborted)return
   setOcrPages(previous=>{const next=new Map(previous);next.delete(number);next.set(number,result);let bytes=[...next.values()].reduce((sum,value)=>sum+JSON.stringify(value).length*2,0);while(next.size>16||bytes>4_000_000){const first=next.keys().next().value!;bytes-=JSON.stringify(next.get(first)).length*2;next.delete(first)}return next})
   setNotice(result.lines.length?t("OCR 识别文字，可能有误，请核对原图"):t("未识别到文字，请检查页面或使用视觉服务"))
  }catch(reason){if(ocrJob.current===job&&!job.controller.signal.aborted)setNotice(reason instanceof Error?reason.message:String(reason))}
  finally{if(ocrJob.current===job){ocrJob.current=undefined;setOcrBusy(false)}}
 }
 const search=async()=>{
  if(!doc||!query.trim()||searching)return
  const epoch=++searchEpoch.current,wanted=query.trim(),found:number[]=[];setSearching(true);setSearched(0);setMatches([]);setSearchAt(0);setHitCount(0)
  try{
   const needle=pdfText(wanted).toLocaleLowerCase()
   let hits=0,lastUpdate=performance.now()
   for(let n=1;n<=doc.numPages;n++){
    if(epoch!==searchEpoch.current)return
    let text=textCache.current.get(n)
    if(text===undefined){
     const pdfPage=await doc.getPage(n)
     try{
      if(epoch!==searchEpoch.current)return
      const content=await pdfPage.getTextContent()
      if(epoch!==searchEpoch.current)return
      text=pdfText(content.items.map(item=>'str'in item?item.str:'').join(' ')).toLocaleLowerCase()
      textCache.current.set(n,text)
     }finally{if(!visible.current.has(n))pdfPage.cleanup()}
    }
    if(text.includes(needle)){hits++;if(found.length<100)found.push(n)}
    // Keep cancellation responsive without a timer and a render per page.
    if(n===doc.numPages||performance.now()-lastUpdate>=16){
     setHitCount(hits);setSearched(n);setMatches([...found])
     if(n<doc.numPages)await new Promise(resolve=>setTimeout(resolve,0))
     lastUpdate=performance.now()
    }
   }
   if(epoch===searchEpoch.current&&found.length)go(found[0]!,wanted)
  }catch(reason){if(epoch===searchEpoch.current)setNotice(reason instanceof Error?reason.message:String(reason))}
  finally{if(epoch===searchEpoch.current)setSearching(false)}
 }
 const openInLiterature=async()=>{
  if(!window.literatureHost||!doc)return
  const ticket=intent.current
  try {
   if(pdfRange&&pdfRange.length>100*1024*1024)throw Error(t("请在文献窗口直接导入这份大型 PDF"))
   // Explicitly copy only the authorized preview. Pass no filesystem path,
   // original session, or reusable range capability to the study renderer.
   const data=pdfRange?(await doc.getData() as Uint8Array & {toBase64():string}).toBase64():base64
   if(ticket===intent.current)await window.literatureHost.open({origin:context?.origin,base64:data,path:path.split(/[\\/]/).at(-1)||'paper.pdf',page})
  } catch(error) { if(ticket===intent.current)setNotice(error instanceof Error?error.message:String(error)) }
 }
 const stepSearch=(direction:number)=>{if(!matches.length)return;const next=(searchAt+direction+matches.length)%matches.length;setSearchAt(next);go(matches[next]!,query.trim())}
 const commitPage=()=>{
  const n=Math.floor(Number(pageInput))
  if(!pageInput.trim()||!Number.isFinite(n)||n===page)setPageInput(String(page))
  else go(n)
 }
 const pageMarks=useMemo(()=>{const map=new Map<number,PdfAnnotation[]>();for(const mark of reading.record.annotations){const entries=map.get(mark.page)??[];entries.push(mark);map.set(mark.page,entries)}return map},[reading.record.annotations])
 return <div ref={reader} className={`pdf-figure pdf-reader${expanded?' is-expanded':''}`} data-range-length={pdfRange?.length} data-fingerprint={fingerprint} data-page={page} onKeyDown={event=>{
  if(event.key!=='Escape'||event.defaultPrevented)return
  if(在组词(event)){event.stopPropagation();return}
  // Escape in an editor belongs to the editor, not the containing panel.
  if(showSearch)closeSearch()
  else if(panelRoot.current?.contains(event.target as Node)&&(event.target as Element).closest('input, textarea, select, [contenteditable="true"]')){
   event.stopPropagation();return
  }
  else if(panel)closePanel()
  else if(selected||region||crop){intent.current++;setSelected(undefined);setRegion(undefined);setCrop(false);setRegionEvidence(undefined)}
  else return
  event.preventDefault();event.stopPropagation()
 }}>
  <div className="pdf-reader-toolbar" role="toolbar" aria-label={t("PDF 阅读工具")}>
   <div className="pdf-page-navigation">
    <Button variant="ghost" size="icon" disabled={!doc||page<=1} data-tooltip={t("上一页")} aria-label={t("上一页")} onClick={()=>go(page-1)}><上箭头图标 className="pdf-page-previous"/></Button>
    <input className="control pdf-page-input" type="number" aria-label={t("PDF 页码")} min={1} max={doc?.numPages??1} value={pageInput} disabled={!doc} onChange={event=>setPageInput(event.currentTarget.value)} onKeyDown={event=>{
     if(在组词(event))return
     if(event.key==='Enter'){event.preventDefault();commitPage()}
     if(event.key==='Escape'&&pageInput!==String(page)){event.preventDefault();event.stopPropagation();setPageInput(String(page))}
    }} onBlur={commitPage}/>
    <span className="hint" aria-label={t("PDF 翻页")}>/ {doc?.numPages??'…'}</span>
    <Button variant="ghost" size="icon" disabled={!doc||page===doc.numPages} data-tooltip={t("下一页")} aria-label={t("下一页")} onClick={()=>go(page+1)}><下箭头图标 className="pdf-page-next"/></Button>
   </div>
   <Button ref={optionsButton} variant="ghost" size="sm" className="pdf-options-trigger" data-tooltip={t("PDF 阅读选项")} aria-label={t("PDF 阅读选项")} aria-haspopup="menu" aria-expanded={!!options} onClick={event=>{const box=event.currentTarget.getBoundingClientRect();setOptions(options?undefined:{top:box.bottom+4,left:box.left})}}>{Math.round(scaleFor(page)*100)}%⌄</Button>
   <div className="pdf-reader-actions">
    <Button ref={searchButton} variant="ghost" size="icon" data-tooltip={t("查找原文")} aria-label={t("查找原文")} aria-expanded={showSearch} disabled={!doc} onClick={()=>showSearch?closeSearch():setShowSearch(true)}><搜索图标/></Button>
    <Button ref={chaptersButton} variant="ghost" size="icon" data-tooltip={t("文献章节")} aria-label={t("文献章节")} aria-expanded={panel?.kind==='chapters'} disabled={!doc} onClick={()=>setPanel(panel?.kind==='chapters'?undefined:{kind:'chapters'})}><概览图标/></Button>
    <Button variant="ghost" size="icon" data-tooltip={t("标注与笔记")} aria-label={t("标注与笔记")} aria-expanded={showMarks} onClick={()=>setShowMarks(value=>!value)}><铅笔图标/></Button>
    <Button variant="ghost" size="icon" data-tooltip={t("截图提问")} aria-label={t("截图提问")} aria-pressed={crop} disabled={!doc||!context?.sessionId} onClick={()=>{intent.current++;setCrop(value=>!value);setSelected(undefined);setRegion(undefined)}}><图片文件图标/></Button>
   </div>
  </div>
  {options?<SessionMenu label={t("PDF 阅读选项")} position={options} onClose={()=>setOptions(undefined)} restoreFocus={()=>optionsButton.current?.focus()}><div className="pdf-options-actions" onClick={event=>{if((event.target as Element).closest('[role="menuitem"]')){setOptions(undefined);optionsButton.current?.focus()}}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOptions(undefined);optionsButton.current?.focus()}}}>
   <Button role="menuitem" variant="ghost" size="sm" disabled={zoom<=.25} onClick={()=>{requestedPage.current=page;setZoom(value=>Math.max(.25,value/1.2))}}>{t("缩小 PDF")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={zoom>=4} onClick={()=>{requestedPage.current=page;setZoom(value=>Math.min(4,value*1.2))}}>{t("放大 PDF")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" onClick={()=>{requestedPage.current=page;setFit('width');setZoom(1)}}>{t("适应宽度")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" onClick={()=>{requestedPage.current=page;setFit('page');setZoom(1)}}>{t("适应整页")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" aria-pressed={continuous} onClick={()=>{requestedPage.current=page;setContinuous(value=>!value)}}>{t("连续阅读")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!history.current.canBack} onClick={()=>{rememberPosition();const n=history.current.back();if(n)go(n,undefined,false,history.current.offset)}}>{t("回到先前位置")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!history.current.canForward} onClick={()=>{rememberPosition();const n=history.current.forward();if(n)go(n,undefined,false,history.current.offset)}}>{t("前往后续位置")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={panel?.kind==='pages'} onClick={()=>setPanel({kind:'pages'})}>{t("页面缩略图")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={panel?.kind==='figures'} onClick={()=>setPanel({kind:'figures'})}>{t("图表导航")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!doc} aria-pressed={panel?.kind==='references'} onClick={()=>setPanel({kind:'references'})}>{t("参考文献导航")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!doc||!document||!context?.sessionId} aria-pressed={showTranslation} onClick={()=>{if(!showTranslation&&!expanded)onExpandReading?.();setShowTranslation(value=>!value)}}>{t("全文对照翻译")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!doc||!document||!context?.sessionId} aria-pressed={panel?.kind==='gallery'} onClick={()=>setPanel(panel?.kind==='gallery'?undefined:{kind:'gallery'})}>{t("自动图库")}</Button>
   {papers?.openDock&&papers.allows(path)?<Button role="menuitem" variant="ghost" size="sm" disabled={!doc||!!papers.progress} onClick={()=>void papers.openDock?.([path],page)}>{t("在文献坞精读")}</Button>:null}
   {window.literatureHost?<Button role="menuitem" variant="ghost" size="sm" disabled={!doc} onClick={()=>void openInLiterature()}>{t("在文献窗口精读")}</Button>:null}
   <Button role="menuitem" variant="ghost" size="sm" disabled={!document||!context?.sessionId} aria-pressed={panel?.kind==='manager'} onClick={()=>setPanel(panel?.kind==='manager'?undefined:{kind:'manager'})}>{t("文献库管理")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!document||!context?.sessionId} aria-pressed={panel?.kind==='library'} onClick={()=>setPanel(panel?.kind==='library'?undefined:{kind:'library'})}>{t("项目阅读资料库")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!document||!context?.sessionId||!reading.ready||reading.saving||!!reading.error||exporting} onClick={()=>{if(!document||!context?.sessionId)return;setExporting(true);const current=intent.current;void researchRequest(context.client,'exportPdfReading',{sessionId:context.sessionId,document}).then(value=>{if(intent.current===current)setNotice(tf("阅读成果已保存：{0}",value.paths.join(' · ')))}).catch(reason=>{if(intent.current===current)setNotice(reason instanceof Error?reason.message:String(reason))}).finally(()=>setExporting(false))}}>{t("导出阅读标注")}</Button>
   <hr/>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!doc||!context||ocrBusy} onClick={()=>void recognise('system')}>{t("本机 OCR 当前页")}</Button>
   <Button role="menuitem" variant="ghost" size="sm" disabled={!doc||!context||ocrBusy} aria-description={t("将当前页图像交给已配置的视觉服务，仅识别文字")} onClick={()=>void recognise('vision')}>{t("视觉服务识别此页")}</Button>
   {ocrBusy?<Button role="menuitem" variant="ghost" size="sm" onClick={()=>{cancelOcr();setNotice(t("已停止 OCR"))}}>{t("结束 OCR 识别")}</Button>:null}
  </div></SessionMenu>:null}
  {showSearch?<form className="pdf-search" onSubmit={event=>{event.preventDefault();void search()}}>
   <input className="control" autoFocus aria-label={t("PDF 全文查找")} placeholder={t("PDF 全文查找")} value={query} onChange={event=>{searchEpoch.current++;setSearching(false);setMatches([]);setHitCount(0);setSearched(0);setQuery(event.currentTarget.value)}} maxLength={500}/>
   <Button variant="outline" size="sm" disabled={!doc||!query.trim()||searching} type="submit">{t("检索正文")}</Button>
   {searching?<Button variant="ghost" size="sm" onClick={()=>{searchEpoch.current++;setSearching(false)}}>{t("结束查找")}</Button>:null}
   <Button variant="ghost" size="sm" disabled={!matches.length} onClick={()=>stepSearch(-1)}>{t("上一处")}</Button><Button variant="ghost" size="sm" disabled={!matches.length} onClick={()=>stepSearch(1)}>{t("下一处")}</Button>
   <span role="status" className="hint">{tf("已查 {0}/{1} 页 · 命中 {2} 页（最多列 100 页）",searched,doc?.numPages??0,hitCount)}</span>
  </form>:null}
  {selected||region?<div className="pdf-selection-tools" style={selectionAt} role="toolbar" aria-label={t("PDF 选段操作")} onMouseDown={event=>event.preventDefault()}>
   <Button variant="primary" size="sm" disabled={!context?.sessionId} onClick={()=>void stageQuote((selected??region)!)}>{t("向 AI 提问")}</Button>
   {region?<Button variant="ghost" size="sm" disabled={!context?.sessionId} onClick={()=>{setPanel({kind:'gallery',region});setRegion(undefined)}}>{t("将框选区域加入图库")}</Button>:null}
   {selected?<>
    <Button variant="ghost" size="sm" disabled={!context?.sessionId} onClick={()=>void stageQuote(selected,t("请将所选原文翻译成中文，保留数值、单位和术语。"))}>{t("译为中文")}</Button>
    <Button variant="ghost" size="sm" disabled={!context?.sessionId} onClick={()=>void stageQuote(selected,t("请提炼所选原文的要点，并说明这段文字没有交代的信息。"))}>{t("提炼要点")}</Button>
   </>:null}
   {selected?<><Button variant="ghost" size="icon" aria-label={t("高亮选段")} data-tooltip={t("高亮选段")} disabled={!reading.ready||!!reading.error} onClick={()=>mark('highlight')}><铅笔图标/></Button><Button variant="ghost" size="icon" aria-label={t("划线选段")} data-tooltip={t("划线选段")} disabled={!reading.ready||!!reading.error} onClick={()=>mark('underline')}><下划线图标/></Button></>:null}
   <Button variant="ghost" size="icon" aria-label={t("收起选段操作")} onClick={()=>{intent.current++;setSelected(undefined);setRegion(undefined)}}>×</Button>
  </div>:null}
  <div className="pdf-reader-body">
   <PdfDrafts.Provider value={drafts} key={context?.sessionId}>
   {panel?.kind==='gallery'&&document&&doc?<div ref={panelRoot} className="pdf-library-overlay"><PdfGallery doc={doc} document={document} initialRegion={panel.region} onClose={closePanel} isVisible={n=>visible.current.has(n)}/></div>:null}
   {panel?.kind==='manager'&&document?<div ref={panelRoot} className="pdf-library-overlay"><LiteratureLibraryPanel key={context?.sessionId} document={document} onClose={closePanel}/></div>:null}
   {panel?.kind==='library'&&document?<div ref={panelRoot} className="pdf-library-overlay"><PdfLibraryPanel document={document} onClose={closePanel}/></div>:null}
   </PdfDrafts.Provider>
   {panel&&doc&&(panel.kind==='chapters'||panel.kind==='pages'||panel.kind==='figures'||panel.kind==='references')?<div ref={panelRoot} className="pdf-navigation-overlay">
    <Button size="sm" variant="ghost" onClick={closePanel}>{t("关闭阅读导航")}</Button>
    {panel.kind==='chapters'?<PdfOutline doc={doc} onJump={(n,quote,offset)=>go(n,quote,true,offset)} isVisible={n=>visible.current.has(n)}/>:null}
    {panel.kind==='pages'?<PdfThumbnails doc={doc} page={page} onJump={go} isVisible={n=>visible.current.has(n)}/>:null}
    {panel.kind==='figures'||panel.kind==='references'?<PdfContentsNavigation key={panel.kind} doc={doc} mode={panel.kind} number={panel.number} onJump={go} isVisible={n=>visible.current.has(n)}/>:null}
   </div>:null}
   <div ref={viewport} className="pdf-reader-viewport" onScroll={scroll} onMouseUp={select} onKeyUp={event=>{if(event.key==='Escape')setSelected(undefined);else select()}} tabIndex={0} aria-label={t("PDF 阅读区域")}>
    {error?<p className="caveat" role="alert">{t("无法预览 PDF，请用系统程序打开。")} · {error}</p>:!doc?<Loader label={tf("预览：{0}",path)}/>:<>
     {continuous?<div aria-hidden="true" style={{height:layout.offsets[range.start]??0}}/>:null}
     {Array.from({length:Math.max(0,range.end-range.start+1)},(_,index)=>{
      const n=range.start+index+1,[w,h]=sizeFor(n),scale=scaleFor(n)
      return <PdfPage key={`${fingerprint}:slot-${continuous?n%7:0}`} doc={doc} page={n} scale={scale} width={w*scale} height={h*scale} annotations={pageMarks.get(n)??EMPTY_MARKS} crop={crop} ocr={ocrPages.get(n)} region={regionEvidence?.page===n?regionEvidence.rect:undefined} onRegion={value=>{intent.current++;setSelected(undefined);setRegion(value);setCrop(false);void stageQuote(value)}} onRegionError={setNotice} onSize={onSize} query={evidence?.page===n?evidence.quote:undefined} querySequence={evidence?.page===n?jumpNonce:undefined} onLocated={located} onTextNavigate={textNavigate}/>
     })}
     {continuous?<div aria-hidden="true" style={{height:Math.max(0,layout.total-(layout.offsets[range.end]??0)-(layout.sizes[range.end]??0))}}/>:null}
    </>}
   </div>
   {showTranslation&&doc&&document?<PdfTranslationPanel ocrPages={ocrPages} doc={doc} document={document} page={page} onClose={()=>setShowTranslation(false)} onNotice={setNotice} isVisible={n=>visible.current.has(n)}/>:null}
   {showMarks?<PdfAnnotations annotations={reading.record.annotations} disabled={!reading.ready||!!reading.error} onChange={annotations=>reading.update({...reading.record,annotations})} onJump={go}/>:null}
  </div>
  <div className="pdf-reading-status" aria-live="polite" title={reading.error||notice}>{reading.error?<><span role="alert" className="caveat">{t("阅读记录未保存")} · {reading.error}</span><Button variant="ghost" size="sm" onClick={reading.reload}>{t("重读阅读记录")}</Button></>:reading.saving?<span className="hint">{t("正在保存阅读记录")}</span>:reading.ready?<span className="hint">{t("阅读记录已保存")}</span>:null}{crop?<span role="status">{t("框选图表后，在中间会话中提问")}</span>:notice?<span role="status">{notice}</span>:null}</div>
 </div>
}
