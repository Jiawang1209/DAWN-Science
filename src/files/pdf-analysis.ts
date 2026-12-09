import {assertPdfFile,type PdfFileSource} from './pdf-file-source.js'
import {Worker} from 'node:worker_threads'
import type {PdfLayout} from '../protocol/pdf-layout.js'
export type PdfAnalysis={numPages:number;pages:(PdfLayout&{page:number;width:number;height:number})[]}
type Options={start?:number;end?:number;target?:number;signal?:AbortSignal}
let running=0,reservedBytes=0,reservedFileBytes=0
const waiting:(()=>void)[]=[]
async function slot(signal?:AbortSignal){
 signal?.throwIfAborted()
 if(running<2){running++;return}
 if(waiting.length>=8)throw Error('PDF analysis queue is full; retry after the current document finishes')
 await new Promise<void>((resolve,reject)=>{
  const take=()=>{signal?.removeEventListener('abort',cancel);running++;resolve()}
  const cancel=()=>{const index=waiting.indexOf(take);if(index>=0)waiting.splice(index,1);reject(signal!.reason)}
  waiting.push(take);signal?.addEventListener('abort',cancel,{once:true})
 })
}
/** One owned byte snapshot, two concurrent workers, bounded queue and lifetime.
 * Workers do not keep PDFs alive after extraction, including timeout/abort. */
export async function analysePdf(bytes:Uint8Array|PdfFileSource,options:Options={}):Promise<PdfAnalysis>{
 const file='path' in bytes?bytes:undefined,size=file?0:(bytes as Uint8Array).byteLength
 // PDF.js ChunkedStream still allocates a file-length external Uint8Array.
 // V8 heap limits do not cover it. Reserve this known allocation independently.
 const fileSize=file?.size??0
 if(file&&(!Number.isSafeInteger(fileSize)||fileSize<0||fileSize>512*1024*1024))throw Error('PDF.js 文件缓存预算为单文件 512 MiB')
 if(reservedFileBytes+fileSize>1024*1024*1024)throw Error('PDF.js 文件缓存预留达到 1 GiB，请等待现有任务结束')
 if(size>100*1024*1024||reservedBytes+size>100*1024*1024)throw Error('PDF analysis byte budget exceeded; retry after current jobs finish')
 reservedBytes+=size;reservedFileBytes+=fileSize
 let acquired=false
 try{
  await slot(options.signal);acquired=true
  options.signal?.throwIfAborted()
  return await new Promise<PdfAnalysis>((resolve,reject)=>{
   const data=file?undefined:new Uint8Array(bytes as Uint8Array),worker=new Worker(new URL('../../dist/native/pdf-analysis-worker.mjs',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:256},workerData:{bytes:data,file,start:options.start,end:options.end,target:options.target},transferList:data?[data.buffer]:[]})
   let settled=false,received=false
   const finish=(error:unknown,result?:PdfAnalysis)=>{if(settled)return;settled=true;clearTimeout(timer);options.signal?.removeEventListener('abort',abort);void worker.terminate().finally(()=>{if(error)reject(error);else resolve(result!)})}
   const abort=()=>finish(options.signal!.reason),timer=setTimeout(()=>finish(Error('PDF analysis timed out')),30_000)
   options.signal?.addEventListener('abort',abort,{once:true})
   worker.once('message',async(message:{error?:string;result?:PdfAnalysis})=>{received=true;try{if(file)await assertPdfFile(file);finish(message.error?Error(message.error):undefined,message.result)}catch(error){finish(error)}})
   worker.once('error',error=>finish(error));worker.once('exit',code=>{if(!settled&&!received)finish(Error(`PDF analysis worker exited (${code})`))})
  })
 }finally{reservedBytes-=size;reservedFileBytes-=fileSize;if(acquired){running--;waiting.shift()?.()}}
}
