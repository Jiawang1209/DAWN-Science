/** App-owned metadata only: never writes a PDF or a caller-provided file path. */
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,writeFile,rename,rm,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {PdfDocumentRefSchema,PdfReadingContentSchema,PdfReadingRecordSchema,type PdfDocumentRef,type PdfReadingRecord} from '../protocol/pdf-reading.js'

const MAX_RECORD_BYTES=2*1024*1024
export class PdfReadingConflict extends Error {constructor(){super('PDF reading revision changed');this.name='PdfReadingConflict'}}
export class PdfReadingStore{
 private pending=new Map<string,Promise<unknown>>()
 constructor(private root:string){}
 get busy(){return this.pending.size>0}
 async drain(){await Promise.allSettled([...this.pending.values()])}
 private key(value:PdfDocumentRef){const d=PdfDocumentRefSchema.parse(value);return createHash('sha256').update(JSON.stringify([d.scope,d.path,d.fingerprint])).digest('hex')}
 async read(document:PdfDocumentRef):Promise<PdfReadingRecord>{
  const file=join(this.root,this.key(document)+'.json')
  try{if((await stat(file)).size>MAX_RECORD_BYTES)throw Error('PDF reading record exceeds size limit');return PdfReadingRecordSchema.parse(JSON.parse(await readFile(file,'utf8')))}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return{revision:0,page:1,zoom:1,annotations:[]};throw error}
 }
 async write(document:PdfDocumentRef,revision:number,value:unknown):Promise<PdfReadingRecord>{
  const key=this.key(document),content=PdfReadingContentSchema.parse(value)
  if(!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid PDF reading revision')
  const previous=this.pending.get(key)??Promise.resolve()
  const next=previous.catch(()=>{}).then(async()=>{
   const old=await this.read(document)
   if(old.revision!==revision)throw new PdfReadingConflict()
   const record={...content,revision:revision+1},body=JSON.stringify(record)
   if(Buffer.byteLength(body)>MAX_RECORD_BYTES)throw Error('PDF reading record exceeds size limit')
   await mkdir(this.root,{recursive:true,mode:0o700})
   const temporary=join(this.root,`${key}.${randomUUID()}.tmp`)
   try{await writeFile(temporary,body,{flag:'wx',mode:0o600});await rename(temporary,join(this.root,key+'.json'))}
   finally{await rm(temporary,{force:true})}
   return record
  })
  this.pending.set(key,next)
  try{return await next}finally{if(this.pending.get(key)===next)this.pending.delete(key)}
 }
}
