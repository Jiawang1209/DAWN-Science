import {afterEach,expect,it,vi} from 'vitest'
import * as sourceReader from '../../src/files/pdf-research-source.js'
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {PdfResearchStore} from '../../src/files/pdf-research-store.js'
import {readingLibraryTools} from '../../src/literature/local.js'
const roots:string[]=[]
afterEach(async()=>{vi.restoreAllMocks();await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
it('offers only read-only local evidence, preserves exact links and rejects a changed PDF',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dawn-local-evidence-'));roots.push(root);const file=join(root,'study.pdf'),db=join(root,'reading.sqlite'),bytes=Buffer.from('%PDF-1.7 test snapshot');await writeFile(file,bytes)
 const document={scope:'local:'+root,path:file,fingerprint:createHash('sha256').update(bytes).digest('hex')},store=new PdfResearchStore(db)
 store.collect(document,{title:'Root study',totalPages:1,pages:[{page:1,text:'Root growth depends on auxin.'}]});store.close()
 const tool=readingLibraryTools(root,db)[0]!,result=await tool.execute('call',{query:'auxin'},undefined),data=JSON.parse(result.content[0]!.text)
 expect(data.hits[0]).toMatchObject({page:1,text:expect.stringContaining('auxin'),url:expect.stringContaining('#dawn-pdf=')});expect(await readFile(file)).toEqual(bytes)
 await writeFile(file,'changed');const stale=JSON.parse((await tool.execute('call',{query:'auxin'},undefined)).content[0]!.text);expect(stale.hits).toEqual([]);expect(stale.stale).toBe(1)
})
it('does not create a database when nothing has been collected',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dawn-local-empty-'));roots.push(root)
 const result=await readingLibraryTools(root,join(root,'absent.sqlite'))[0]!.execute('call',{query:'root'},undefined)
 expect(JSON.parse(result.content[0]!.text).hits).toEqual([])
 await expect(readFile(join(root,'absent.sqlite'))).rejects.toThrow()
})
it('reads current-project advanced library text without writing or citing bibliography metadata as PDF text',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dawn-local-libraries-'));roots.push(root);const path=join(root,'a.pdf'),db=join(root,'research.sqlite'),bytes=Buffer.from('%PDF-1.7 snapshot');await writeFile(path,bytes);const fingerprint=createHash('sha256').update(bytes).digest('hex'),store=new PdfResearchStore(db),lib=store.library.create('local:'+root,'Research'),foreign=store.library.create('local:/elsewhere','Foreign')
 const metadata={title:'Roots',authors:[],tags:[],notes:'metadata-only-term'},source={fingerprint,originPath:path,name:'a.pdf',pages:1,indexedPages:1};store.library.add(lib.id,metadata,[source],'test');store.library.add(foreign.id,metadata,[source],'test');store.library.index(fingerprint,[{page:1,text:'Auxin causes root growth.'}]);store.close()
 const before=await readFile(db),tool=readingLibraryTools(root,db)[0]!,data=JSON.parse((await tool.execute('call',{query:'auxin'},undefined)).content[0]!.text);expect(data.hits).toHaveLength(1);expect(data.hits[0]).toMatchObject({title:'Roots',page:1,document:{path,fingerprint}});expect(JSON.parse((await tool.execute('call',{query:'metadata-only-term'},undefined)).content[0]!.text).hits).toHaveLength(0);expect(await readFile(db)).toEqual(before)
})
it('verifies each attachment separately in a merged paper and passes cancellation into file verification',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dawn-local-attachments-'));roots.push(root);const db=join(root,'research.sqlite'),store=new PdfResearchStore(db),lib=store.library.create('local:'+root,'Research'),sources=[]
 for(const name of ['original','supplement']){const path=join(root,name+'.pdf'),bytes=Buffer.from('%PDF '+name);await writeFile(path,bytes);const fingerprint=createHash('sha256').update(bytes).digest('hex');sources.push({path,fingerprint});store.library.index(fingerprint,[{page:1,text:'Auxin '+name}])}
 store.library.add(lib.id,{title:'Merged paper',authors:[],tags:[],notes:''},sources.map(row=>({fingerprint:row.fingerprint,originPath:row.path,name:row.path,pages:1,indexedPages:1})),'test');store.close();await writeFile(sources[1]!.path,'replacement')
 const spy=vi.spyOn(sourceReader,'verifyResearchPdf'),controller=new AbortController(),data=JSON.parse((await readingLibraryTools(root,db)[0]!.execute('call',{query:'auxin'},controller.signal)).content[0]!.text)
 expect(data.hits).toHaveLength(1);expect(data.hits[0].document.fingerprint).toBe(sources[0]!.fingerprint);expect(data.stale).toBe(1);expect(spy.mock.calls).toHaveLength(2);expect(spy.mock.calls.every(call=>call[2]===controller.signal)).toBe(true)
})
