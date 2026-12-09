import {Worker} from 'node:worker_threads'
import type {ImportedPaper} from '../literature/bibliography.js'
let running=false
/** Parsing large bibliographies never blocks the host event loop. One worker, 30 s, 8 MB result. */
export async function importBibliography(path:string,sqlite:boolean,signal:AbortSignal):Promise<ImportedPaper[]>{
 signal.throwIfAborted();if(running)throw Error('已有题录解析任务，请稍后重试');running=true
 try{return await new Promise((resolve,reject)=>{const worker=new Worker(new URL('../../dist/native/literature-import-worker.mjs',import.meta.url),{workerData:{path,sqlite},resourceLimits:{maxOldGenerationSizeMb:128}});let settled=false;const finish=(error?:Error,entries?:ImportedPaper[])=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);void worker.terminate().finally(()=>error?reject(error):resolve(entries!))},cancel=()=>finish(Error('题录解析已结束')),timer=setTimeout(()=>finish(Error('题录解析超过 30 秒，请分批导入')),30000);signal.addEventListener('abort',cancel,{once:true});worker.once('message',message=>finish(message.error?Error(message.error):undefined,message.entries));worker.once('error',finish);worker.once('exit',()=>{if(!settled)finish(Error('题录解析进程意外退出'))})})}finally{running=false}
}
