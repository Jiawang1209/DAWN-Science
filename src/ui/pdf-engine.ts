import type {PdfRange} from '../protocol/pdf-range.js'
import type {WorkbenchClient} from './client.js'
/** Offline renderer: consumes guarded readFile bytes, never a document URL. */
import { getDocument, PDFWorker, PDFDataRangeTransport } from 'pdfjs-dist'
import Worker from 'pdfjs-dist/build/pdf.worker.mjs?worker'
import {decodePdfBytes} from './pdf-bytes.js'

export function loadPdf(base64: string, source?:{range:PdfRange;client:WorkbenchClient;onError:(error:string)=>void;onProgress?:(bytes:number)=>void}) {
  const data = source?undefined:decodePdfBytes(base64)
  const fingerprint = source?Promise.resolve(source.range.document.fingerprint):crypto.subtle.digest('SHA-256', data!).then(hash => Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join(''))
  const assets = new URL('./pdf-assets/', document.baseURI).href
  const port = new Worker()
  let worker: PDFWorker | undefined
  const release = () => { try { worker?.destroy() } finally { port.terminate() } }
  try {
    worker = PDFWorker.create({ port })
    let stopped=false,active=0,received=0;const queue:{begin:number;end:number}[]=[]
    let transport:PDFDataRangeTransport|undefined
    const fetchRange=async(begin:number,end:number)=>{if(end-begin>32*1024*1024)throw Error('PDF 单个对象超过 32 MiB 读取预算');const buffer=new Uint8Array(end-begin);for(let at=begin;at<end;at+=1024*1024){if(stopped)return;const last=Math.min(end,at+1024*1024),result=await source!.client.get<{data:string}>('readPdfRange',{token:source!.range.token,begin:at,end:last});if(stopped)return;const bytes=decodePdfBytes(result.data);if(bytes.length!==last-at)throw Error('PDF 分块长度不符');buffer.set(bytes,at-begin);received+=bytes.length;source!.onProgress?.(received)}if(!stopped)transport!.onDataRange(begin,buffer)}
    const pump=()=>{while(source&&!stopped&&active<2&&queue.length){const job=queue.shift()!;active++;void fetchRange(job.begin,job.end).catch(error=>{if(!stopped){source.onError(String(error instanceof Error?error.message:error));stopped=true;void task.destroy().catch(()=>{})}}).finally(()=>{active--;pump()})}}
    if(source){transport=new class extends PDFDataRangeTransport{
     constructor(){super(source!.range.length,new Uint8Array(),false)}
     override requestDataRange(begin:number,end:number){queue.push({begin,end});pump()}
     override abort(){stopped=true;queue.length=0;void source!.client.get('closePdfRange',{token:source!.range.token}).catch(()=>{})}
    }()}
    const task = getDocument({ ...(transport?{range:transport,length:source!.range.length,rangeChunkSize:256*1024,disableAutoFetch:true,disableStream:true}:{data:data!}), worker, useWasm: false,
      cMapUrl: `${assets}cmaps/`, cMapPacked: true,
      standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`,
      useWorkerFetch: false })
    return { task, fingerprint, destroy: async () => { try { await task.destroy() } finally { release() } } }
  } catch (error) {
    release()
    throw error
  }
}
