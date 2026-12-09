import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {Type} from 'typebox'
import {z} from 'zod'
import {PdfResearchStore} from '../files/pdf-research-store.js'
import {verifyResearchPdf} from '../files/pdf-research-source.js'
import {pdfReferenceUrl} from '../protocol/pdf-reading.js'
export const LOCAL_READING_TOOL={name:'literature_search_local',description:'只读检索当前本地工作区主动收藏的文献全文，返回实际页码、原文短摘和可点击来源；会核对文件版本，过期结果不作为证据。直接复制返回的 url 引用，不编造链接。未收藏的 PDF 可另用 pdf_read 读取。'} as const
const request=z.object({query:z.string().trim().min(1).max(300),limit:z.number().int().min(1).max(50).default(10)})
export function readingLibraryTools(workspace:string,path:string){return[{
 ...LOCAL_READING_TOOL,label:LOCAL_READING_TOOL.name,parameters:Type.Object({query:Type.String({minLength:1,maxLength:300}),limit:Type.Optional(Type.Integer({minimum:1,maximum:50}))}),
 async execute(_id:string,args:unknown,signal?:AbortSignal){
  try{signal?.throwIfAborted();const input=request.parse(args);if(!existsSync(path))return{content:[{type:'text' as const,text:JSON.stringify({hits:[],stale:0,message:'No papers have been collected in this workspace.'})}],details:undefined}
   const store=new PdfResearchStore(path,true)
   try{const candidates=store.search('local:'+workspace,input.query,input.limit);if(store.hasLibraries()){const library=store.library,ids=library.libraries().filter(lib=>lib.scope==='local:'+workspace).map(lib=>lib.id);for(const hit of library.search(ids,input.query).filter(hit=>hit.kind==='fulltext')){const paper=library.paper(hit.paperId),source=paper.sources.find(source=>source.fingerprint===hit.fingerprint);if(!source)continue;const cached=join(workspace,'.dawn','reading-library',paper.id,hit.fingerprint+'.pdf'),document={scope:'local:'+workspace,path:existsSync(cached)?cached:source.originPath,fingerprint:hit.fingerprint};if(!candidates.some(row=>row.document.fingerprint===document.fingerprint&&row.page===hit.page))candidates.push({id:paper.id,document,title:paper.title,page:hit.page,text:hit.text});if(candidates.length>=input.limit)break}}
    const hits=[],valid=new Map<string,boolean>();let stale=0
    for(const hit of candidates.slice(0,input.limit)){signal?.throwIfAborted();const key=JSON.stringify([hit.document.scope,hit.document.path,hit.document.fingerprint]);if(!valid.has(key)){try{await verifyResearchPdf(workspace,hit.document,signal);valid.set(key,true)}catch{signal?.throwIfAborted();valid.set(key,false)}}if(!valid.get(key)){stale++;continue}
     hits.push({...hit,url:pdfReferenceUrl({...hit.document,page:hit.page,quote:hit.text})})
    }signal?.throwIfAborted();return{content:[{type:'text' as const,text:JSON.stringify({hits,stale,source:'local-collected-papers'})}],details:undefined}
   }finally{store.close()}
  }catch(error){return{content:[{type:'text' as const,text:JSON.stringify({error:error instanceof Error?error.message:String(error)})}],isError:true,details:undefined}}
 },
}]}
