import {rememberPdfFile} from './pdf-file-source.js'
import {open,stat} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {extname} from 'node:path'
import {resolveLocalBrowserFile,readLocalBrowserFile} from './browser.js'
import {resolveInWorkspace,readFileForPreview,PDF_MAX_BYTES} from './access.js'
import type {PdfRange} from '../protocol/pdf-range.js'
const stamp=(s:import('node:fs').Stats)=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':')
/** Capability contains no buffers or open descriptors. All reads recheck path and file identity. */
export class PdfRangeService{
 private files=new Map<string,{workspace:string;relative:string;path:string;browser:boolean;stamp:string;range:PdfRange}>()
 private running=0
 private closed=false
 get busy(){return this.running>0}
 close(){this.closed=true;this.files.clear()}
 release(token:string){this.files.delete(token);return{}}
 async preview(workspace:string,relative:string,browser=false){
  if(this.closed)throw Error('PDF 读取已关闭')
  if(extname(relative).toLowerCase()!=='.pdf')return browser?readLocalBrowserFile(workspace,relative):readFileForPreview(workspace,relative)
  const path=(browser?resolveLocalBrowserFile(workspace,relative):resolveInWorkspace(workspace,relative)),info=await stat(path)
  if(info.size<=1024*1024)return browser?readLocalBrowserFile(workspace,relative):readFileForPreview(workspace,relative)
  if(!info.isFile()||!Number.isSafeInteger(info.size))throw Error('Invalid PDF size')
  if(this.running>=4)throw Error('PDF 读取任务过多，请稍后重试')
  this.running++;const file=await open(path,'r').catch(error=>{this.running--;throw error})
  try{const before=stamp(await file.stat());if(before!==stamp(info))throw Error('PDF 文件在读取时发生变化');const hash=createHash('sha256'),buffer=Buffer.allocUnsafe(256*1024);let offset=0
   while(offset<info.size){if(this.closed)throw Error('PDF 读取已关闭');const {bytesRead}=await file.read(buffer,0,Math.min(buffer.length,info.size-offset),offset);if(!bytesRead)throw Error('PDF 文件在读取时发生变化');hash.update(buffer.subarray(0,bytesRead));offset+=bytesRead}
   if(before!==stamp(await file.stat())||before!==stamp(await stat((browser?resolveLocalBrowserFile(workspace,relative):resolveInWorkspace(workspace,relative)))))throw Error('PDF 文件在读取时发生变化')
   if(this.closed)throw Error('PDF 读取已关闭');const range={token:randomUUID(),length:info.size,document:{scope:'local:'+workspace,path,fingerprint:hash.digest('hex')}}
   rememberPdfFile({path,size:info.size,identity:before,fingerprint:range.document.fingerprint});if(this.files.size>=16)this.files.delete(this.files.keys().next().value!);this.files.set(range.token,{workspace,relative,path,browser,stamp:before,range})
   return{kind:'pdf' as const,mediaType:'application/pdf' as const,base64:'',bytes:info.size,range}
  }finally{await file.close();this.running--}
 }
 async read(token:string,begin:number,end:number){
  const entry=this.files.get(token);if(!entry)throw Error('PDF 读取已关闭，请重新打开文件')
  if(!Number.isSafeInteger(begin)||!Number.isSafeInteger(end)||begin<0||end<=begin||end>entry.range.length||end-begin>1024*1024)throw Error('Invalid PDF range')
  if(this.running>=4)throw Error('PDF 读取任务过多，请稍后重试');this.running++
  try{const path=(entry.browser?resolveLocalBrowserFile(entry.workspace,entry.relative):resolveInWorkspace(entry.workspace,entry.relative));if(path!==entry.path)throw Error('PDF 来源路径已变化');const file=await open(path,'r')
   try{if(stamp(await file.stat())!==entry.stamp)throw Error('PDF 文件版本已变化，请重新打开');const buffer=Buffer.allocUnsafe(end-begin);let n=0;while(n<buffer.length){const result=await file.read(buffer,n,buffer.length-n,begin+n);if(!result.bytesRead)throw Error('PDF 文件被截断');n+=result.bytesRead}
    if(!this.files.has(token)||stamp(await file.stat())!==entry.stamp||stamp(await stat((entry.browser?resolveLocalBrowserFile(entry.workspace,entry.relative):resolveInWorkspace(entry.workspace,entry.relative))))!==entry.stamp)throw Error('PDF 文件版本已变化或读取已关闭');return{data:buffer.toString('base64')}
   }finally{await file.close()}
  }finally{this.running--}
 }
}
