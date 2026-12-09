import {afterEach,expect,it,vi} from 'vitest'
import {mkdtemp,rm,writeFile,mkdir,symlink,readFile,realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {PDFDocument} from 'pdf-lib'
import {PdfResearchService} from '../../src/files/pdf-research-service.js'
import {PdfReadingStore} from '../../src/files/pdf-reading.js'
const roots:string[]=[],services:PdfResearchService[]=[]
afterEach(async()=>{await Promise.all(services.splice(0).map(service=>service.close()));await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
async function setup(){const root=await mkdtemp(join(tmpdir(),'dawn-research-service-'));roots.push(root);const workspace=join(root,'project');await mkdir(workspace);const pdf=await PDFDocument.create();pdf.addPage([400,600]).drawText('Auxin regulates root growth.',{x:30,y:500,size:12});const bytes=await pdf.save(),path=join(workspace,'a.pdf');await writeFile(path,bytes)
 const document={scope:'local:'+workspace,path,fingerprint:createHash('sha256').update(bytes).digest('hex')},owner={workspace},model={provider:'p',model:'m',identity:'p/m'},ask=vi.fn(async(_id:string,_request:any)=>({text:'根系生长',model:'m'})),reading=new PdfReadingStore(join(root,'reading')),service=new PdfResearchService(join(root,'research.sqlite'),id=>id==='s'?owner:undefined,()=>model,ask,reading);services.push(service);return{root,workspace,document,owner,model,ask,reading,service,bytes}}
it('collects real PDF pages and refuses stale evidence after the source changes',async()=>{
 const {document,service,bytes}=await setup();const result=await service.collect('s',randomUUID(),document);expect(result.indexedPages).toBe(1)
 expect((await service.search('s','auxin',20)).hits[0]).toMatchObject({stale:false,document})
 await writeFile(document.path,'new version');expect((await service.search('s','auxin',20)).hits[0]?.stale).toBe(true)
 await expect(service.exportReading('s',document)).rejects.toThrow('版本');await writeFile(document.path,bytes)
 await expect(service.source('s',{...document,scope:'local:/another'})).rejects.toThrow('工作区')
})
it('accepts a canonical PDF path when the workspace uses the macOS /tmp alias',async()=>{
 const {document,service,bytes}=await setup(),canonical={...document,path:await realpath(document.path)}
 expect((await service.source('s',canonical)).bytes).toEqual(Buffer.from(bytes))
})
it('guards symlinked exports and writes three new files without altering the source',async()=>{
 const {document,service,root,workspace,bytes}=await setup();const outside=join(root,'outside');await mkdir(outside);await symlink(outside,join(workspace,'outputs'))
 await expect(service.exportReading('s',document)).rejects.toThrow('symlink');await rm(join(workspace,'outputs'))
 const result=await service.exportReading('s',document);expect(result.paths).toHaveLength(3);expect(await readFile(document.path)).toEqual(Buffer.from(bytes))
})
it('cancels the active model call and never saves its late result',async()=>{
 const {document,service,ask}=await setup();let release!:(value:{text:string;model:string})=>void
 ask.mockImplementation(async()=>new Promise(resolve=>{release=resolve}))
 const pending=service.translate('s','job',document,{page:1,text:'Auxin regulates root growth.',rect:[.1,.1,.9,.2]})
 await vi.waitFor(()=>expect(ask).toHaveBeenCalledOnce());service.cancel('s','job');release({text:'late',model:'m'})
 await expect(pending).rejects.toThrow();expect(service.translations('s',document).records).toEqual([]);expect(service.busy).toBe(false)
})
it('rejects a changed model after a request instead of storing it under the wrong cache identity',async()=>{
 const {document,service,model,ask}=await setup();ask.mockImplementation(async()=>{model.identity='p/new-model';return{text:'old answer',model:'m'}})
 await expect(service.translate('s','job',document,{page:1,text:'Auxin regulates root growth.',rect:[.1,.1,.9,.2]})).rejects.toThrow('模型已变化')
 expect(service.translations('s',document).records).toEqual([])
})
it('does not save a translation if the source changes while the model is responding',async()=>{
 const {document,service,ask}=await setup();ask.mockImplementation(async()=>{await writeFile(document.path,'replacement');return{text:'old translation',model:'m'}})
 await expect(service.translate('s','job',document,{page:1,text:'Auxin regulates root growth.',rect:[.1,.1,.9,.2]})).rejects.toThrow('版本')
 expect(service.translations('s',document).records).toEqual([])
})
