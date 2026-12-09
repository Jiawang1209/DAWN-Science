import {workerData,parentPort} from 'node:worker_threads'
import {open,writeFile} from 'node:fs/promises'
import {constants} from 'node:fs'
import {annotatedPdf} from './pdf-export.js'
import {assertPdfFile,pdfFileIdentity,type PdfFileSource} from './pdf-file-source.js'
const input=workerData as {source:PdfFileSource;destination:string;marks:Parameters<typeof annotatedPdf>[1]}
try{if(input.source.size>512*1024*1024)throw Error('标注 PDF 导出超过独立的 512 MiB 工作预算');await assertPdfFile(input.source);const handle=await open(input.source.path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));let bytes:Buffer;try{if(pdfFileIdentity(await handle.stat())!==input.source.identity)throw Error('PDF 来源已变化');bytes=Buffer.allocUnsafe(input.source.size);let at=0;while(at<bytes.length){const result=await handle.read(bytes,at,Math.min(1024*1024,bytes.length-at),at);if(!result.bytesRead)throw Error('PDF 来源被截断');at+=result.bytesRead}if(pdfFileIdentity(await handle.stat())!==input.source.identity)throw Error('PDF 来源已变化')}finally{await handle.close()}
 const result=await annotatedPdf(bytes!,input.marks);await assertPdfFile(input.source);await writeFile(input.destination,result,{flag:'wx',mode:0o600});parentPort!.postMessage({ok:true})
}catch(error){parentPort!.postMessage({error:String(error instanceof Error?error.message:error)})}
