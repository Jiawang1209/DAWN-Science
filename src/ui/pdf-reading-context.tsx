import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {atom} from 'nanostores'
import {useStore} from '@nanostores/react'
import type {PdfDocumentRef,PdfLocation,PdfReadingContent,PdfReadingRecord} from '../protocol/pdf-reading.js'
import type {SelectionQuote} from '../protocol/selection-quotes.js'
import type {WorkbenchClient} from './client.js'
import {absoluteFilePath} from './file-navigation.js'
import {stageSelectionQuestion} from './state/selection-quotes.js'
import {t} from './i18n/index.js'

export const $pdfJump=atom<{location:PdfLocation;sequence:number}|undefined>()
export function requestPdfJump(location:PdfLocation){$pdfJump.set({location,sequence:performance.now()})}
type ReadingContext={onStudyReference?:((item:import('../protocol/literature-window.js').LiteratureReference,ref:string)=>boolean)|undefined;client:WorkbenchClient;origin?:string|undefined;scope:string;root:string;sessionId?:string|undefined;onMainAsk?:((quote:SelectionQuote,question?:string,image?:{data:string;mimeType:string},current?:()=>boolean)=>Promise<void>)|undefined;onSideAsk:(quote:SelectionQuote,question?:string,image?:{data:string;mimeType:string},current?:()=>boolean)=>Promise<void>}
// Project imports outlive a temporary switch away from the Files dock, but
// not a session/project change. Only the file actions subscribe to progress.
export const createProjectTransfer = () =>
  atom<{ owner: string; controller: AbortController; progress: string } | undefined>()
const PdfReadingContext=createContext<(ReadingContext & { transfer: ReturnType<typeof createProjectTransfer> })|undefined>(undefined)
export const usePdfReadingContext=()=>useContext(PdfReadingContext)
export function PdfReadingProvider({onStudyReference,client,origin,scope,root,sessionId,onMainAsk,onSideAsk,onOpen,onError,children}:ReadingContext&{onOpen:(path:string)=>void;onError:(error:Error)=>void;children:ReactNode}){
 const jump=useStore($pdfJump),open=useRef(onOpen),error=useRef(onError),handled=useRef<typeof jump>(undefined)
 open.current=onOpen;error.current=onError
 useEffect(()=>{if(!jump||handled.current===jump)return;handled.current=jump;if(jump.location.scope!==scope){error.current(Error(t("PDF 引用不属于当前工作区，请切回来源工作区")));$pdfJump.set(undefined);return}open.current(jump.location.path)},[jump,scope])
 const transfer=useMemo(createProjectTransfer,[client,origin,scope,root,sessionId])
 useLayoutEffect(()=>()=>{transfer.get()?.controller.abort()},[transfer])
 const value=useMemo(()=>({onStudyReference,client,origin,scope,root,sessionId,onMainAsk,onSideAsk,transfer}),[onStudyReference,client,origin,scope,root,sessionId,onMainAsk,onSideAsk,transfer])
 return <PdfReadingContext.Provider value={value}>{children}</PdfReadingContext.Provider>
}
/** Read the current project from React, never from a generated link. */
export function useJumpDockSource(){
 const context=usePdfReadingContext()
 const current=useRef(context)
 useLayoutEffect(()=>{current.current=context;return()=>{current.current=undefined}},[context])
 return async(key:string)=>{
  const valid=()=>!!context?.sessionId && current.current?.transfer===context.transfer
  if(!context || !valid())throw Error(t("请先打开一段会话，再引用 PDF"))
  const {jumpDockSource}=await import('./study-dock-state.js')
  if(valid())await jumpDockSource(context,key,valid)
 }
}
export function pdfDocument(context:ReadingContext|undefined,path:string,fingerprint:string):PdfDocumentRef{
 return{scope:context?.scope??'standalone',path:context?absoluteFilePath(path,context.root):path,fingerprint}
}
export async function quotePdf(context:ReadingContext|undefined,location:PdfLocation,text:string,side=false,question?:string,image?:{data:string;mimeType:string},current?:()=>boolean,displayLabel?:string){
 if(!context?.sessionId)throw Error(t("请先打开一段会话，再引用 PDF"))
 if(current&&!current())throw Error(t("当前会话已变化，请重新选择文字"))
 if(location.scope!==context.scope)throw Error(t("PDF 引用不属于当前工作区，请切回来源工作区"))
 const quote:SelectionQuote={id:crypto.randomUUID(),text,source:{kind:'pdf',sessionId:context.sessionId,label:`${(displayLabel?.trim()||location.path.split('/').pop()||'PDF').slice(0,175)} · p.${location.page}${location.textOrigin==='ocr'?' · OCR':''}`,pdf:location.region?location:{...location,quote:text}}}
 const send=(handler:NonNullable<ReadingContext['onMainAsk']>)=>current?handler(quote,question,image,current):image?handler(quote,question,image):handler(quote,question)
 if(side)await send(context.onSideAsk)
 else if(context.onMainAsk)await send(context.onMainAsk)
 else stageSelectionQuestion(context.sessionId,quote,question,image)
}
const empty:PdfReadingRecord={revision:0,page:1,zoom:1,annotations:[]}
const pendingWrites=new Map<string,Promise<unknown>>()
type ReadingEntry={key:string;document:PdfDocumentRef|undefined;client:WorkbenchClient|undefined;record:PdfReadingRecord;saved:PdfReadingRecord;queue:Promise<unknown>;alive:boolean;failed:boolean;ready:boolean;pending:number;position?:{page:number;zoom:number};timer?:ReturnType<typeof setTimeout>}
/** Position debounces, annotation edits save immediately; unmount flushes without losing annotations. */
export function usePdfReadingRecord(document:PdfDocumentRef|undefined){
 const context=usePdfReadingContext(),client=context?.client,key=document?JSON.stringify(document):''
 const [record,setRecord]=useState<PdfReadingRecord>(empty),[ready,setReady]=useState(false),[error,setError]=useState(''),[saving,setSaving]=useState(false),[reloadIndex,setReloadIndex]=useState(0)
 const state=useRef<ReadingEntry|undefined>(undefined)
 function enqueue(current:ReadingEntry,value:PdfReadingContent){
  if(!current.document||!current.client||!current.ready||current.failed)return
  const content:PdfReadingContent={page:value.page,zoom:value.zoom,annotations:value.annotations}
  current.record={...content,revision:current.saved.revision};current.pending++
  if(current.alive){setRecord(current.record);setSaving(true)}
  const next=current.queue.then(async()=>{
   if(current.failed)return
   try{current.saved=await current.client!.get<PdfReadingRecord>('putPdfReading',{document:current.document!,revision:current.saved.revision,content})}
   catch(reason){current.failed=true;current.record=current.saved;if(current.alive){setRecord(current.saved);setError(reason instanceof Error?reason.message:String(reason))}}
  }).finally(()=>{
   current.pending--;if(current.alive)setSaving(current.pending>0)
   if(pendingWrites.get(current.key)===next)pendingWrites.delete(current.key)
  })
  current.queue=next;pendingWrites.set(current.key,next)
 }
 function flush(current:ReadingEntry){
  clearTimeout(current.timer)
  const position=current.position
  if(position&&(current.record.page!==position.page||current.record.zoom!==position.zoom))enqueue(current,{...current.record,...position})
 }
 useEffect(()=>{
  const current:ReadingEntry={key,document,client,record:empty,saved:empty,queue:Promise.resolve(),alive:true,failed:false,ready:false,pending:0};state.current=current;setReady(false);setError('');setSaving(false);setRecord(empty)
  if(document&&client)void (async()=>{
   await pendingWrites.get(key)
   if(!current.alive)return
   const value=await client.get<PdfReadingRecord>('getPdfReading',{document})
   if(current.alive){current.record=value;current.saved=value;current.ready=true;setRecord(value);setReady(true)}
  })().catch(reason=>{if(current.alive)setError(reason instanceof Error?reason.message:String(reason))})
  const unloading=()=>flush(current);window.addEventListener('beforeunload',unloading)
  return()=>{current.alive=false;window.removeEventListener('beforeunload',unloading);flush(current)}
 },[key,client,reloadIndex])
 function update(value:PdfReadingContent){const current=state.current;if(current?.key===key)enqueue(current,{...value,...current.position})}
 function position(page:number,zoom:number){
  const current=state.current;if(!current||current.key!==key||!current.ready)return
  current.position={page,zoom};clearTimeout(current.timer);current.timer=setTimeout(()=>flush(current),400)
 }
 return{record,ready,error,saving,update,position,reload:()=>setReloadIndex(value=>value+1)}
}
