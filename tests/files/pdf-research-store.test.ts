import {afterEach,expect,it} from 'vitest'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {PdfResearchStore} from '../../src/files/pdf-research-store.js'
const roots:string[]=[],stores:PdfResearchStore[]=[]
afterEach(async()=>{stores.splice(0).forEach(store=>store.close());await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
async function create(){const root=await mkdtemp(join(tmpdir(),'dawn-research-store-'));roots.push(root);const store=new PdfResearchStore(join(root,'research.sqlite'));stores.push(store);return store}
const document={scope:'local:/workspace',path:'/workspace/paper.pdf',fingerprint:'a'.repeat(64)}
it('persists page-level search, scopes results and keeps versioned sources after updates',async()=>{
 const store=await create();const entry=store.collect(document,{title:'Study',pages:[{page:1,text:'Auxin regulates root growth. Measured effect = -1.25.'}],totalPages:1})
 store.collect({...document,scope:'local:/other'},{title:'Other',pages:[{page:1,text:'Auxin secret source'}],totalPages:1})
 const hits=store.search(document.scope,'auxin',10)
 expect(hits).toHaveLength(1);expect(hits[0]).toMatchObject({page:1,text:expect.stringContaining('Auxin regulates'),document})
 expect(store.search(document.scope,'root" OR secret',10)).toHaveLength(0)
 store.update(document.scope,entry.id,{tags:['root','physiology'],status:'read',title:'Edited study'})
 expect(store.list(document.scope)[0]).toMatchObject({tags:['root','physiology'],status:'read',title:'Edited study'})
 expect(()=>store.update('local:/other',entry.id,{title:'bad'})).toThrow()
 store.remove(document.scope,entry.id);expect(store.search(document.scope,'auxin',10)).toEqual([])
})
it('handles Chinese and short literal searches without executing query syntax',async()=>{
 const store=await create();store.collect(document,{title:'中文',pages:[{page:1,text:'根系生长依赖生长素，p < 0.05。 A ﬁeld study.'}],totalPages:1})
 expect(store.search(document.scope,'生长素',10)).toHaveLength(1);expect(store.search(document.scope,'根系',10)).toHaveLength(1)
 expect(store.search(document.scope,'%_',10)).toHaveLength(0)
 expect(store.search(document.scope,'field',10)).toHaveLength(1)
})
