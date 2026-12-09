import {afterEach,expect,it} from 'vitest'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {PdfReadingStore} from '../../src/files/pdf-reading.js'
const roots:string[]=[]
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
const document={scope:'local:/project',path:'papers/a.pdf',fingerprint:'a'.repeat(64)}
async function store(){const root=await mkdtemp(join(tmpdir(),'dawn-pdf-store-'));roots.push(root);return{root,store:new PdfReadingStore(root)}}
it('persists annotations separately with CAS and isolates content versions',async()=>{
 const {root,store:s}=await store()
 expect(await s.read(document)).toEqual({revision:0,page:1,zoom:1,annotations:[]})
 const record={page:4,zoom:1.5,annotations:[{id:'mark-1',page:4,kind:'highlight' as const,quote:'p < 0.05',rects:[[.1,.2,.5,.24]],note:'核对统计方法',createdAt:1}]}
 const saved=await s.write(document,0,record)
 expect(saved.revision).toBe(1)
 expect(await new PdfReadingStore(root).read(document)).toEqual(saved)
 expect((await s.read({...document,fingerprint:'b'.repeat(64)})).annotations).toEqual([])
 await expect(s.write(document,0,record)).rejects.toThrow(/revision|changed|冲突/)
 expect((await s.read(document)).annotations[0]?.quote).toBe('p < 0.05')
})
it('serializes concurrent updates and rejects malformed records before writing',async()=>{
 const {store:s}=await store(),record={page:2,zoom:1,annotations:[]}
 const results=await Promise.allSettled([s.write(document,0,record),s.write(document,0,{...record,page:3})])
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1)
 await expect(s.read({...document,fingerprint:'../../escape'})).rejects.toThrow()
 await expect(s.write(document,1,{...record,page:0})).rejects.toThrow()
 await expect(s.write(document,1,{...record,annotations:[{id:'x',kind:'highlight',page:1,quote:'x',note:'',rects:[[0,0,2,1]],createdAt:1}]})).rejects.toThrow()
})
it('rejects an oversized but individually valid annotation collection without replacing the saved record',async()=>{
 const {store:s}=await store(),saved=await s.write(document,0,{page:2,zoom:1,annotations:[]})
 const annotations=Array.from({length:150},(_,index)=>({id:String(index),page:1,kind:'highlight',quote:'q'.repeat(10_000),note:'n'.repeat(10_000),rects:[[.1,.1,.2,.2]],createdAt:1}))
 await expect(s.write(document,1,{page:3,zoom:1,annotations})).rejects.toThrow('size limit')
 expect(await s.read(document)).toEqual(saved);expect(s.busy).toBe(false)
})
