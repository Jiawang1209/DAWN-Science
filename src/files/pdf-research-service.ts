import {exportAnnotatedFile} from './pdf-file-export.js'
import {basename} from 'node:path'
import {AdvancedLiteratureService} from './advanced-literature.js'
import {randomUUID} from 'node:crypto'
import {PdfResearchStore} from './pdf-research-store.js'
import {translatePdfPassage} from './pdf-translation.js'
import {analysePdf} from './pdf-analysis.js'
import {writeReadingExports} from './pdf-export.js'
import {assertPdfFile} from './pdf-file-source.js'
import {readResearchPdf,researchPdfPath,verifyResearchPdf} from './pdf-research-source.js'
import type {PdfDocumentRef} from '../protocol/pdf-reading.js'
import {pdfReferenceUrl} from '../protocol/pdf-reading.js'
import type {PdfPassage} from '../protocol/pdf-research.js'
import type {PdfReadingStore} from './pdf-reading.js'
type Owner={workspace:string;connectionId?:string|undefined}
type Model={provider:string;model:string;identity:string}
type Ask=(sessionId:string,req:{system?:string;user:string;maxTokens:number;temperature?:number;signal?:AbortSignal})=>Promise<{text:string;model:string}>
export class PdfResearchService{
 private advancedService:AdvancedLiteratureService|undefined
 get advanced(){return this.advancedService??=new AdvancedLiteratureService({path:this.path,reading:this.reading,store:()=>this.store.library,session:id=>this.session(id),source:(id,doc)=>this.source(id,doc),verified:(id,doc,signal)=>this.verified(id,doc,signal),job:(id,job,run)=>this.job(id,job,run)})}
 private database:PdfResearchStore|undefined
 private jobs=new Map<string,{sessionId:string;controller:AbortController;task:Promise<unknown>}>()
 constructor(private path:string,private owner:(id:string)=>Owner|undefined,private model:(id:string)=>Model|undefined,private ask:Ask,private reading:PdfReadingStore){}
 get store(){return this.database??=new PdfResearchStore(this.path)}
 get busy(){return this.jobs.size>0}
 async close(){for(const job of this.jobs.values())job.controller.abort(Error('Reading service closed'));await Promise.allSettled([...this.jobs.values()].map(job=>job.task));this.database?.close()}
 session(id:string){const rec=this.owner(id);if(!rec||rec.connectionId)throw Error('请先打开本地项目会话');return rec}
 scope(id:string){return'local:'+this.session(id).workspace}
 private checked(id:string,document:PdfDocumentRef){const rec=this.session(id);return{workspace:rec.workspace,path:researchPdfPath(rec.workspace,document)}}
 async verified(id:string,document:PdfDocumentRef,signal?:AbortSignal){return verifyResearchPdf(this.session(id).workspace,document,signal)}
 async source(id:string,document:PdfDocumentRef){this.checked(id,document);return readResearchPdf(this.session(id).workspace,document)}
 cancel(sessionId:string,jobId:string){const job=this.jobs.get(jobId);if(job?.sessionId===sessionId)job.controller.abort(Error('Reading operation cancelled'))}
 private async job<T>(sessionId:string,jobId:string,run:(signal:AbortSignal)=>Promise<T>):Promise<T>{
  this.session(sessionId);if(this.jobs.has(jobId)||this.jobs.size>=4)throw Error('阅读任务重复或过多，请等待或停止当前任务')
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(Error('Reading operation timed out')),120000),task=Promise.resolve().then(()=>run(controller.signal));this.jobs.set(jobId,{sessionId,controller,task})
  try{return await task}finally{clearTimeout(timer);this.jobs.delete(jobId)}
 }
 translations(sessionId:string,document:PdfDocumentRef){this.checked(sessionId,document);const model=this.model(sessionId);return{...(model?{model:model.provider+'/'+model.model}:{}),records:this.store.translations(document,model?.identity)}}
 translate(sessionId:string,jobId:string,document:PdfDocumentRef,passage:PdfPassage){return this.job(sessionId,jobId,async signal=>{
  const selected=this.model(sessionId);if(!selected)throw Error('对照翻译需要已启动的内置模型会话');const model={...selected}
  const source=await this.verified(sessionId,document,signal);signal.throwIfAborted()
  const current=async()=>{this.checked(sessionId,document);await assertPdfFile(source);if(this.model(sessionId)?.identity!==model.identity)throw Error('当前模型已变化，请重新开始翻译');signal.throwIfAborted()}
  return translatePdfPassage(this.store,{document,passage,language:'zh-CN',model:model.identity},async request=>{await current();const result=await this.ask(sessionId,request);await current();return result},signal)
 })}
 collect(sessionId:string,jobId:string,document:PdfDocumentRef){return this.job(sessionId,jobId,async signal=>{
  const source=await this.verified(sessionId,document,signal),parsed=await analysePdf(source,{target:2_000_000,signal});signal.throwIfAborted();this.checked(sessionId,document)
  const first=parsed.pages[0],title=first?.blocks.find(block=>block.kind==='heading')?.text.slice(0,500)??basename(document.path),doi=/\b10\.\d{4,9}\/[^\s<>]+/i.exec(first?.text??'')?.[0].replace(/[.,;)]*$/,'')
  return this.store.collect(document,{title,doi,pages:parsed.pages.map(page=>({page:page.page,text:page.text})),totalPages:parsed.numPages})
 })}
 async search(sessionId:string,query:string,limit:number){return this.job(sessionId,randomUUID(),async signal=>{const scope=this.scope(sessionId),hits=this.store.search(scope,query,limit),checked=new Map<string,boolean>()
  // Reject old index versions explicitly instead of attaching an inaccurate source.
  for(const hit of hits){signal.throwIfAborted();if(!checked.has(hit.id)){try{await this.verified(sessionId,hit.document,signal);checked.set(hit.id,true)}catch{checked.set(hit.id,false)}}}
  signal.throwIfAborted()
  if(this.scope(sessionId)!==scope)throw Error('会话工作区已变化，请重新检索文献')
  return{hits:hits.map(hit=>({...hit,stale:!checked.get(hit.id)}))}
 })}
 exportReading(sessionId:string,document:PdfDocumentRef){return this.job(sessionId,randomUUID(),signal=>this.exportReadingRun(sessionId,document,signal))}
 private async exportReadingRun(sessionId:string,document:PdfDocumentRef,signal:AbortSignal){
  const source=await this.verified(sessionId,document,signal),workspace=source.workspace,record=await this.reading.read(document)
  const text=['# 阅读标注',`来源：${document.path}`,`SHA256：${document.fingerprint}`,'',...record.annotations.flatMap(mark=>[`## 第 ${mark.page} 页`,`[查看来源](${pdfReferenceUrl({...document,page:mark.page,quote:mark.quote})})`,'',...mark.quote.split('\n').map(line=>'> '+line),'',mark.note,''])].join('\n')
  const paths=await exportAnnotatedFile(workspace,source,record.annotations,[{name:'annotations.md',data:text},{name:'annotations.json',data:JSON.stringify({document,...record},null,2)}],signal);return{paths,annotations:record.annotations.length}
 }
 async exportTranslation(sessionId:string,document:PdfDocumentRef,format?:'markdown'|'docx'){
  const {workspace}=await this.verified(sessionId,document),records=this.translations(sessionId,document).records;if(!records.length)throw Error('还没有已保存的译文')
  if(format==='docx'){
   const {Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,WidthType}=await import('docx')
   const file=new Document({sections:[{children:[new Paragraph({text:basename(document.path),heading:'Heading1'}),new Paragraph({text:'SHA256: '+document.fingerprint}),new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:records.sort((a,b)=>a.page-b.page||a.rect[1]-b.rect[1]).map(row=>new TableRow({children:[new TableCell({children:[new Paragraph({children:[new TextRun({text:'p.'+row.page+' · '+row.model,bold:true})]}),...row.source.split('\n').map(text=>new Paragraph({text}))]}),new TableCell({children:row.text.split('\n').map(text=>new Paragraph({text}))})]}))})]}]})
   return{path:(await writeReadingExports(workspace,[{name:'translation.docx',data:await Packer.toBuffer(file)}]))[0]!}
  }
  const text=['# 逐段对照译文' ,`来源：${document.path}`,`SHA256：${document.fingerprint}`,'已保存段落的译文；未翻译段落不包含在此文件中。','',...records.flatMap(row=>[`## 第 ${row.page} 页 · ${row.model}`,`[查看原文](${pdfReferenceUrl({...document,page:row.page,quote:row.source})})`,'',...row.source.split('\n').map(line=>'> '+line),'',row.text,''])].join('\n')
  return{path:(await writeReadingExports(workspace,[{name:'translation.md',data:text}]))[0]!}
 }
}
