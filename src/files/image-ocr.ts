import {createHash,randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,mkdir,readFile,writeFile,rename,rm,readdir,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import type {PdfDocumentRef} from '../protocol/pdf-reading.js'
import {PdfOcrResultSchema,type PdfOcrResult} from '../protocol/pdf-ocr.js'
import {描述图片,type 视觉端点} from '../runtime/vision.js'
const execute=promisify(execFile)
export function validateOcrPng(image:string){
 if(image.length>6_000_000||image.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(image))throw Error('Invalid OCR PNG')
 const bytes=Buffer.from(image,'base64')
 if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid OCR PNG')
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20)
 if(!width||!height||width*height>4_000_000)throw Error('OCR PNG exceeds 4000000 pixels')
 return bytes
}
export class PdfOcrService{
 private active=0
 constructor(private cacheRoot:string|undefined,private endpoint:()=>视觉端点|undefined,private fetchImpl:typeof fetch=fetch){}
 async recognise(document:PdfDocumentRef,page:number,image:string,engine:'system'|'vision',signal?:AbortSignal):Promise<PdfOcrResult>{
  signal?.throwIfAborted();const bytes=validateOcrPng(image),endpoint=engine==='vision'?this.endpoint():undefined
  if(engine==='vision'&&!endpoint)throw Error('视觉服务尚未配置，请先在设置中配置视觉服务')
  const key=createHash('sha256').update(JSON.stringify({document,page,engine,image:createHash('sha256').update(bytes).digest('hex'),model:endpoint?.model,url:endpoint?.baseUrl,version:1})).digest('hex')
  const cache=this.cacheRoot?join(this.cacheRoot,`${key}.json`):undefined
  if(cache){try{if((await stat(cache)).size<=2_000_000){const parsed=PdfOcrResultSchema.parse(JSON.parse(await readFile(cache,'utf8')));signal?.throwIfAborted();return parsed}}catch(error){if(signal?.aborted)throw error}}
  if(this.active>=2)throw Error('OCR is busy; wait for the current page to finish')
  this.active++
  try{
   signal?.throwIfAborted();let result:PdfOcrResult
   if(engine==='system'){
    if(process.platform!=='darwin')throw Error('本机 OCR 当前仅提供 macOS Vision，请使用已配置的视觉服务')
    const root=await mkdtemp(join(tmpdir(),'dawn-pdf-ocr-'))
    try{
     const input=join(root,'page.png');await writeFile(input,bytes)
     const helper=fileURLToPath(new URL('../../dist/native/pdf-ocr',import.meta.url))
     const {stdout}=await execute(helper,[input],{timeout:45_000,maxBuffer:2_000_000,...(signal?{signal}:{})})
     result=PdfOcrResultSchema.parse(JSON.parse(stdout))
    }finally{await rm(root,{recursive:true,force:true})}
   }else{
    const text=await 描述图片(endpoint!,[{data:image,mimeType:'image/png'}],'只识别图片文字，不解释、不补充。返回 JSON：{"engine":"vision","lines":[{"text":"原样文字","rect":[左,上,右,下],"confidence":null}]}。坐标归一化到 0 到 1，原点左上。置信度未知填 null。保留数值、符号、单位。',this.fetchImpl,signal)
    result=PdfOcrResultSchema.parse(JSON.parse(text.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'')))
    result.engine='vision'
   }
   signal?.throwIfAborted()
   if(cache&&this.cacheRoot){
    const text=JSON.stringify(result)
    if(text.length<=2_000_000){await mkdir(this.cacheRoot,{recursive:true});const temporary=`${cache}.${randomUUID()}.tmp`;try{await writeFile(temporary,text,{mode:0o600});await rename(temporary,cache)}finally{await rm(temporary,{force:true})}await this.trim()}
   }
   return result
  }finally{this.active--}
 }
 private async trim(){
  if(!this.cacheRoot)return
  const root=this.cacheRoot,files=(await Promise.all((await readdir(root)).filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).map(async name=>{const path=join(root,name);try{return{path,...await stat(path)}}catch{return undefined}}))).filter(file=>!!file).sort((a,b)=>b.mtimeMs-a.mtimeMs)
  let bytes=0,count=0
  for(const file of files){bytes+=file.size;count++;if(bytes>20_000_000||count>128)await rm(file.path,{force:true})}
 }
}
