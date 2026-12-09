import {expect,it} from 'vitest'
import {OPERATIONS,只读模式该拦} from '../../src/protocol/operations.js'
const document={scope:'local:/project',path:'/project/a.pdf',fingerprint:'a'.repeat(64)},owner={sessionId:'session',document},jobId='00000000-0000-4000-8000-000000000001'
it('allows cached reading/search operations and blocks translation, collection and export in readonly mode',()=>{
 for(const name of ['getPdfTranslations','listPdfLibrary','searchPdfLibrary'] as const){expect(OPERATIONS[name].mutating).toBe(false);expect(只读模式该拦(name)).toBe(false)}
 for(const name of ['translatePdfPassage','collectPdfLibrary','updatePdfLibrary','removePdfLibrary','exportPdfReading','exportPdfTranslation','cancelPdfResearch'] as const){expect(OPERATIONS[name].mutating).toBe(true);expect(只读模式该拦(name)).toBe(true)}
})
it('requires an explicit local-session owner and a bounded passage with real coordinates',()=>{
 const passage={page:1,text:'Effect = -1.25; p < 0.05.',rect:[.1,.1,.9,.2]},schema=OPERATIONS.translatePdfPassage.request
 expect(schema.safeParse({...owner,jobId,passage}).success).toBe(true)
 expect(schema.safeParse({document,jobId,passage}).success).toBe(false)
 expect(schema.safeParse({...owner,jobId,passage,connectionId:'remote'}).success).toBe(false)
 expect(schema.safeParse({...owner,jobId,passage:{...passage,text:'x'.repeat(12001)}}).success).toBe(false)
 expect(schema.safeParse({...owner,jobId,passage:{...passage,rect:[0,0,2,1]}}).success).toBe(false)
 expect(OPERATIONS.collectPdfLibrary.request.safeParse({...owner,jobId:'reused arbitrary token'}).success).toBe(false)
})
it('bounds full-text requests and requires explicit versioned sources in every result',()=>{
 expect(OPERATIONS.searchPdfLibrary.request.parse({sessionId:'s',query:'auxin'}).limit).toBe(20)
 expect(OPERATIONS.searchPdfLibrary.request.safeParse({sessionId:'s',query:'x'.repeat(301),limit:51}).success).toBe(false)
 const hit={id:'id',document,title:'Study',page:1,text:'Auxin regulates growth.',stale:true}
 expect(OPERATIONS.searchPdfLibrary.response.safeParse({hits:[hit]}).success).toBe(true)
 expect(OPERATIONS.searchPdfLibrary.response.safeParse({hits:[{...hit,document:{...document,fingerprint:'missing'}}]}).success).toBe(false)
})
