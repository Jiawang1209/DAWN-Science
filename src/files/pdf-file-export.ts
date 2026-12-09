import {Worker} from 'node:worker_threads'
import {mkdir,lstat,mkdtemp,rm} from 'node:fs/promises'
import {join,relative} from 'node:path'
import {resolveInWorkspace} from './access.js'
import {copyPdfFile,assertPdfFile,type PdfFileSource} from './pdf-file-source.js'
import type {PdfAnnotation} from '../protocol/pdf-reading.js'
let busy=false
export async function exportAnnotatedFile(workspace:string,source:PdfFileSource,marks:readonly PdfAnnotation[],sidecars:{name:string;data:string}[],signal?:AbortSignal){
 if(busy)throw Error('已有 PDF 导出任务，请稍后重试');busy=true;const root=resolveInWorkspace(workspace,'.');let destination:string|undefined
 try{let parent=root;for(const part of ['outputs','literature']){parent=join(parent,part);await mkdir(parent,{recursive:true});if((await lstat(parent)).isSymbolicLink())throw Error('Reading export directory must not be a symlink');resolveInWorkspace(root,relative(root,parent))}destination=await mkdtemp(join(parent,'reading-'));const pdf=join(destination,'annotated.pdf')
 if(!marks.length)await copyPdfFile(source,pdf,signal)
 else await new Promise<void>((resolve,reject)=>{const worker=new Worker(new URL('../../dist/native/pdf-export-worker.mjs',import.meta.url),{workerData:{source,destination:pdf,marks},resourceLimits:{maxOldGenerationSizeMb:384}});let settled=false;const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);void worker.terminate().finally(()=>error?reject(error):resolve())},abort=()=>finish(Error('PDF 导出已取消')),timer=setTimeout(()=>finish(Error('PDF 导出超过 90 秒预算')),90000);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();worker.once('message',result=>finish(result.error?Error(result.error):undefined));worker.once('error',finish);worker.once('exit',()=>{if(!settled)finish(Error('PDF 导出进程意外退出'))})})
 signal?.throwIfAborted();await assertPdfFile(source);const {writeFile}=await import('node:fs/promises');for(const item of sidecars){if(!/^[a-z0-9._-]+$/i.test(item.name))throw Error('Invalid export filename');await writeFile(join(destination,item.name),item.data,{flag:'wx',mode:0o600})}return['annotated.pdf',...sidecars.map(item=>item.name)].map(name=>relative(root,join(destination!,name)).split('\\').join('/'))
 }catch(error){if(destination)await rm(destination,{recursive:true,force:true});throw error}finally{busy=false}
}
