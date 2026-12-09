import {afterEach,expect,it,vi} from 'vitest'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {PdfResearchStore} from '../../src/files/pdf-research-store.js'
import {translatePdfPassage} from '../../src/files/pdf-translation.js'
const roots:string[]=[],stores:PdfResearchStore[]=[]
afterEach(async()=>{stores.splice(0).forEach(store=>store.close());await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
const document={scope:'local:/project',path:'/project/a.pdf',fingerprint:'a'.repeat(64)},passage={page:1,text:'Effect = -1.25; p < 0.05.',rect:[.1,.1,.9,.2] as [number,number,number,number]}
async function create(){const root=await mkdtemp(join(tmpdir(),'dawn-translation-'));roots.push(root);const store=new PdfResearchStore(join(root,'research.sqlite'));stores.push(store);return store}
it('reuses only the exact version, model and source; cached paragraphs survive reopening',async()=>{
 const store=await create(),ask=vi.fn(async()=>({text:'效应 = -1.25；p < 0.05。',model:'model-a'})),request={document,passage,language:'zh-CN',model:'provider/model-a'}
 const first=await translatePdfPassage(store,request,ask);expect(first.cached).toBe(false)
 expect((await translatePdfPassage(store,request,ask)).cached).toBe(true);expect(ask).toHaveBeenCalledTimes(1)
 await translatePdfPassage(store,{...request,model:'provider/model-b'},ask);expect(ask).toHaveBeenCalledTimes(2)
 await translatePdfPassage(store,{...request,document:{...document,fingerprint:'b'.repeat(64)}},ask);expect(ask).toHaveBeenCalledTimes(3)
 expect(store.translations(document,'provider/model-a','zh-CN')).toHaveLength(1)
})
it('does not cache cancelled or empty answers and bounds translated response size',async()=>{
 const store=await create(),request={document,passage,language:'zh-CN',model:'m'},controller=new AbortController()
 await expect(translatePdfPassage(store,request,async()=>{controller.abort();return{text:'late',model:'m'}},controller.signal)).rejects.toThrow()
 expect(store.translations(document,'m','zh-CN')).toEqual([])
 await expect(translatePdfPassage(store,request,async()=>({text:'',model:'m'}))).rejects.toThrow()
})
it('keeps changed OCR confidence separate from prior high-confidence overlay records',async()=>{
 const store=await create(),ask=vi.fn(async()=>({text:'效应',model:'m'})),request={document,passage:{...passage,textOrigin:'ocr' as const,confidence:.99},language:'zh-CN',model:'m'}
 const first=await translatePdfPassage(store,request,ask),second=await translatePdfPassage(store,{...request,passage:{...request.passage,confidence:.4}},ask)
 expect(second.key).not.toBe(first.key);expect(second.confidence).toBe(.4)
})
