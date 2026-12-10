import {afterEach,expect,it} from 'vitest'
import {mkdtemp,mkdir,readFile,writeFile,rm,symlink} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {PDFDocument} from 'pdf-lib'
import {PdfResearchService} from '../../src/files/pdf-research-service.js'
import {PdfReadingStore} from '../../src/files/pdf-reading.js'
import type {PdfAnnotation} from '../../src/protocol/pdf-reading.js'
import JSZip from 'jszip'
const roots:string[]=[],services:PdfResearchService[]=[]
afterEach(async()=>{await Promise.all(services.splice(0).map(service=>service.close()));await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
async function setup(){const root=await mkdtemp(join(tmpdir(),'dawn-library-'));roots.push(root);const first=join(root,'a'),second=join(root,'b');await mkdir(first);await mkdir(second);const owner={workspace:first},reading=new PdfReadingStore(join(root,'reading')),service=new PdfResearchService(join(root,'private','research.sqlite'),id=>id==='s'?owner:undefined,()=>undefined,async()=>{throw Error('No model')},reading);services.push(service);const pdf=await PDFDocument.create(),page=pdf.addPage([400,600]);page.drawText('Auxin roots',{x:40,y:500,size:16});const bytes=await pdf.save(),path=join(first,'paper.pdf');await writeFile(path,bytes);const document={scope:'local:'+first,path,fingerprint:createHash('sha256').update(bytes).digest('hex')};return{root,first,second,owner,service,api:service.advanced,reading,bytes,document}}

const mark=(id:string):PdfAnnotation=>({id,page:1,kind:'highlight',quote:'Auxin roots',rects:[[.1,.1,.4,.2]],note:id,createdAt:1})
it('applies merged annotations to previously opened PDFs without reviving a locally deleted mark after restart',async()=>{
 const {api,reading,document,root,owner,service,second}=await setup(),from=api.editLibrary({sessionId:'s',action:'create',name:'From'}),to=api.editLibrary({sessionId:'s',action:'create',name:'To'})
 await reading.write(document,0,{page:1,zoom:1,annotations:[mark('source')]})
 const a=await api.add({sessionId:'s',libraryId:from.id,document,jobId:randomUUID()})
 await reading.write(document,1,{page:1,zoom:1,annotations:[]})
 const b=await api.add({sessionId:'s',libraryId:to.id,document,jobId:randomUUID()})
 const cached=(await api.open({sessionId:'s',id:b.id})).document
 await reading.write(cached,1,{page:1,zoom:2,annotations:[mark('local')]})
 api.transfer({sessionId:'s',ids:[a.id],target:to.id,mode:'move'})
 await api.open({sessionId:'s',id:b.id})
 let value=await reading.read(cached)
 expect(value.zoom).toBe(2);expect(value.annotations.map(a=>a.note).sort()).toEqual(['local','source'])
 await reading.write(cached,value.revision,{page:value.page,zoom:value.zoom,annotations:[mark('local')]})
 await service.close();services.splice(services.indexOf(service),1)
 const reopened=new PdfResearchService(join(root,'private','research.sqlite'),id=>id==='s'?owner:undefined,()=>undefined,async()=>{throw Error('No model')},reading);services.push(reopened)
 await reopened.advanced.open({sessionId:'s',id:b.id})
 value=await reading.read(cached);expect(value.annotations.map(a=>a.note)).toEqual(['local'])
 owner.workspace=second
 const other=(await reopened.advanced.open({sessionId:'s',id:b.id})).document
 expect((await reading.read(other)).annotations.map(a=>a.note)).toEqual(['source'])
})
it('opens immutable library snapshots in another project and scopes their quotes to that project',async()=>{
 const {api,owner,first,second,document,bytes}=await setup(),lib=api.editLibrary({sessionId:'s',action:'create',name:'A'}),paper=await api.add({sessionId:'s',libraryId:lib.id,document,jobId:randomUUID()});expect(api.search({sessionId:'s',libraryIds:[lib.id],query:'auxin'}).hits[0]?.paperId).toBe(paper.id)
 await writeFile(document.path,'changed original');owner.workspace=second;const opened=await api.open({sessionId:'s',id:paper.id});expect(opened.document.scope).toBe('local:'+second);expect(opened.document.path.startsWith(await import('node:fs/promises').then(fs=>fs.realpath(second)))).toBe(true);expect(await readFile(opened.document.path)).toEqual(Buffer.from(bytes));expect(await readFile(join(first,'paper.pdf'),'utf8')).toBe('changed original')
 await writeFile(opened.document.path,'local conflicting edit');await expect(api.open({sessionId:'s',id:paper.id})).rejects.toThrow('修改')
})
it('previews before importing, merges deduplicated notes, rejects changed sources and isolates preview ownership',async()=>{
 const {api,root}=await setup(),lib=api.editLibrary({sessionId:'s',action:'create',name:'Imports'}),path=join(root,'records.ris'),text='TY  - JOUR\nID  - key\nTI  - A paper\nAU  - Wang, A\nDO  - 10.1234/ABC\nN1  - note\nER  -\n';await writeFile(path,text);const preview=await api.preview({sessionId:'s',path});expect(api.get({sessionId:'s'}).papers).toEqual([])
 const result=await api.commit({sessionId:'s',token:preview.token,keys:['key'],libraryId:lib.id,attachments:false});expect(result.added).toBe(1);expect(result.papers[0]).toMatchObject({doi:'10.1234/abc',authors:['Wang, A'],notes:'note',sources:[]})
 const again=await api.preview({sessionId:'s',path});await writeFile(path,text+'changed');await expect(api.commit({sessionId:'s',token:again.token,keys:['key'],libraryId:lib.id,attachments:false})).rejects.toThrow('变化');expect(api.get({sessionId:'s'}).papers).toHaveLength(1)
 expect(()=>api.get({sessionId:'other'})).toThrow('会话')
})
it('preserves figures through independent copies and rejects symlinked materialization parents',async()=>{
 const {api,document,root,second,owner}=await setup(),lib=api.editLibrary({sessionId:'s',action:'create',name:'A'}),dest=api.editLibrary({sessionId:'s',action:'create',name:'B'}),paper=await api.add({sessionId:'s',libraryId:lib.id,document,jobId:randomUUID()});const image=Buffer.from('89504e470d0a1a0a','hex').toString('base64'),figure=await api.saveFigure({sessionId:'s',libraryId:lib.id,document,page:1,rect:[.1,.1,.5,.5],image,label:'Fig.1',caption:'Roots'});api.editFigure({sessionId:'s',id:figure.id,action:'update',note:'Original note',tags:['roots']});api.transfer({sessionId:'s',ids:[paper.id],target:dest.id,mode:'copy'});const copied=api.get({sessionId:'s',libraryId:dest.id}).figures[0]!;expect(copied.imageHash).toBe(figure.imageHash);api.editFigure({sessionId:'s',id:copied.id,action:'update',note:'Copy note'});expect(api.get({sessionId:'s',libraryId:lib.id}).figures[0]!.note).toBe('Original note');expect((await api.readFigure({sessionId:'s',id:copied.id,previewOnly:true})).figure.image).toBe(image)
 owner.workspace=second;const outside=join(root,'outside');await mkdir(outside);await symlink(outside,join(second,'.dawn'));await expect(api.open({sessionId:'s',id:paper.id})).rejects.toThrow('路径');expect((await import('node:fs/promises')).readdir(outside)).resolves.toEqual([])
})
it('exports a real bilingual Word archive with source text and complete Chinese translation',async()=>{
 const {service,document,bytes,first}=await setup();service.store.saveTranslation(document,'test-model',{key:'b'.repeat(64),page:1,rect:[.1,.1,.8,.2],source:'Auxin roots',text:'生长素调节根系生长。',model:'test-model',language:'zh-CN',cached:false});const exported=await service.exportTranslation('s',document,'docx'),zip=await JSZip.loadAsync(await readFile(join(first,exported.path))),xml=await zip.file('word/document.xml')!.async('string');expect(xml).toContain('Auxin roots');expect(xml).toContain('生长素调节根系生长。');expect(xml).toContain(document.fingerprint);expect(await readFile(document.path)).toEqual(Buffer.from(bytes))
})
it('binds saved crops to the collected snapshot without rereading a replaced original PDF for each image',async()=>{
 const {api,document,bytes}=await setup(),lib=api.editLibrary({sessionId:'s',action:'create',name:'Snapshots'});await api.add({sessionId:'s',libraryId:lib.id,document,jobId:randomUUID()});await writeFile(document.path,'replaced original');const request={sessionId:'s',libraryId:lib.id,document,page:1,rect:[.1,.1,.5,.5] as [number,number,number,number],image:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQPeEAAAITAR7Bhb0bAAAAAElFTkSuQmCC',label:'Figure',caption:'Archived source'};const figure=await api.saveFigure(request),opened=await api.readFigure({sessionId:'s',id:figure.id});if(!('document' in opened))throw Error('Expected a materialized source');expect(await readFile(opened.document.path)).toEqual(Buffer.from(bytes));await expect(api.saveFigure({...request,document:{...document,scope:'local:/other'}})).rejects.toThrow('工作区')
})
