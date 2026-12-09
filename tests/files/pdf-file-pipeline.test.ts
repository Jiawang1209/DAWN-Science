import {it,expect} from 'vitest'
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {PDFDocument} from 'pdf-lib'
import {writeLargePdf} from '../helpers/large-pdf.js'
import {inspectPdfFile} from '../../src/files/pdf-file-source.js'
import {analysePdf} from '../../src/files/pdf-analysis.js'
import {PdfResearchService} from '../../src/files/pdf-research-service.js'
import {PdfReadingStore} from '../../src/files/pdf-reading.js'
it('parses, indexes, translates, archives, reopens and exports annotated PDFs over 100 MiB without transferring whole source bytes to the host',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dawn-file-pipeline-')),workspace=join(root,'project');await mkdir(workspace);const path=join(workspace,'large.pdf');await writeLargePdf(path);const source=await inspectPdfFile(path),document={scope:'local:'+workspace,path,fingerprint:source.fingerprint},reading=new PdfReadingStore(join(root,'reading')),service=new PdfResearchService(join(root,'private','research.sqlite'),()=>({workspace}),()=>({provider:'test',model:'m',identity:'test/m'}),async()=>({text:'生长素调节根系生长。',model:'m'}),reading)
 try{expect(source.size).toBeGreaterThan(100*1024*1024);const parsed=await analysePdf(source,{start:2,end:2});expect(parsed.pages[0]?.text).toContain('Auxin');expect(parsed.pages[0]?.items).toEqual([]);const collected=await service.collect('s',randomUUID(),document);expect(collected.totalPages).toBe(2);expect((await service.search('s','Auxin',10)).hits[0]?.stale).toBe(false);await service.translate('s',randomUUID(),document,{page:1,rect:[.1,.1,.8,.2],text:'Auxin regulates root growth.'});const library=service.advanced.editLibrary({sessionId:'s',action:'create',name:'Large'}),paper=await service.advanced.add({sessionId:'s',jobId:randomUUID(),libraryId:library.id,document});const reopened=await service.advanced.open({sessionId:'s',id:paper.id});expect((await inspectPdfFile(reopened.document.path)).fingerprint).toBe(source.fingerprint)
 await reading.write(document,0,{page:1,zoom:1,annotations:[{id:'mark',page:1,kind:'highlight',rects:[[.1,.1,.8,.2]],quote:'Auxin',note:'Large source test',createdAt:1}]});const exported=await service.exportReading('s',document),pdf=await PDFDocument.load(await readFile(join(workspace,exported.paths[0]!)));expect(pdf.getPage(0).node.Annots()?.size()).toBe(1);expect((await inspectPdfFile(path)).fingerprint).toBe(source.fingerprint)
 }finally{await service.close();await rm(root,{recursive:true,force:true})}
},90000)
