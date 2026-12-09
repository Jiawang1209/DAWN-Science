import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach,expect,it} from 'vitest'
import {PDFDocument,StandardFonts} from 'pdf-lib'
import {officeTools} from '../../src/tools/office/index.js'
import {PdfLocationSchema} from '../../src/protocol/pdf-reading.js'

const roots:string[]=[]
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true})})
async function source(lines:string[]){
 const workspace=realpathSync(mkdtempSync(join(tmpdir(),'dawn-pdf-tool-source-')));roots.push(workspace)
 const path=join(workspace,'study (draft.pdf');await save(path,lines)
 return{workspace,path}
}
async function save(path:string,lines:string[]){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica)
 for(const text of lines){const rows=text.match(/.{1,75}/g)??[];const height=Math.max(750,rows.length*16+100),page=doc.addPage([600,height]);for(const [index,row] of rows.entries())page.drawText(row,{x:40,y:height-70-index*16,size:12,font})}
 writeFileSync(path,await doc.save({useObjectStreams:false}))
}
function tool(workspace:string,remote=false){return officeTools(workspace,{off:false,pdf:true,xlsx:false,ppt:false,docx:false},{remote}).find((tool:any)=>tool.name==='pdf_read') as {execute:(id:string,args:Record<string,unknown>)=>Promise<{content:{text:string}[];isError?:boolean}>}}
function locations(text:string){return [...text.matchAll(/\[PDF p\.\d+\]\(#dawn-pdf=([^\s)]+)\)/g)].map(match=>PdfLocationSchema.parse(JSON.parse(decodeURIComponent(match[1]!))))}
it('returns only actually read physical pages with the exact file hash and a real excerpt',async()=>{
 const {workspace,path}=await source(['Introduction','Measured effect = -1.25; p < 0.05 (n=3','Final limitations'])
 const hash=createHash('sha256').update(readFileSync(path)).digest('hex')
 const result=await tool(workspace).execute('read',{file_path:'study (draft.pdf',start_page:2,end_page:2})
 expect(result.isError).toBeUndefined();expect(result.content).toHaveLength(1)
 expect(locations(result.content[0]!.text)).toEqual([{scope:'local:'+workspace,path,fingerprint:hash,page:2,quote:'Measured effect = -1.25; p < 0.05 (n=3'}])
 expect(result.content[0]!.text).not.toContain('--- Page 1 ---')
 expect(createHash('sha256').update(readFileSync(path)).digest('hex')).toBe(hash)
})
it('changes identity after replacement and ignores model-supplied source fields',async()=>{
 const {workspace,path}=await source(['Version A'])
 const a=await tool(workspace).execute('a',{file_path:path,scope:'fake',fingerprint:'0'.repeat(64),workspace:'/other'})
 await save(path,['Version B'])
 const b=await tool(workspace).execute('b',{file_path:path,scope:'fake'})
 const old=locations(a.content[0]!.text)[0]!,current=locations(b.content[0]!.text)[0]!
 expect(old).toBeDefined();expect(current).toBeDefined()
 expect(current.scope).toBe('local:'+workspace);expect(current.fingerprint).not.toBe(old.fingerprint)
 expect(current.quote).toBe('Version B')
})
it('does not invent an original sentence for an empty or scanned page',async()=>{
 const {workspace,path}=await source([''])
 const result=await tool(workspace).execute('empty',{file_path:path})
 expect(locations(result.content[0]!.text)).toHaveLength(1)
 expect(locations(result.content[0]!.text)[0]).not.toHaveProperty('quote')
 expect(result.content[0]!.text).toContain('no extractable text')
})
it('does not emit a local document reference from a remote execution context',async()=>{
 const {workspace,path}=await source(['Remote source must not be fabricated'])
 const result=await tool(workspace,true).execute('remote',{file_path:path})
 expect(locations(result.content[0]!.text)).toEqual([])
 expect(result.content[0]!.text).toContain('Remote source must not be fabricated')
})
it('never attaches source links for pages omitted by the context budget',async()=>{
 const {workspace,path}=await source(Array.from({length:4},(_,index)=>`Page ${index+1} `+'real text '.repeat(300)))
 const result=await tool(workspace).execute('budget',{file_path:path})
 const text=result.content[0]!.text,refs=locations(text)
 expect(refs.length).toBeGreaterThan(0);expect(refs.length).toBeLessThan(4)
 const shown=[...text.matchAll(/--- Page (\d+) ---/g)].map(match=>Number(match[1]))
 expect(refs.map(ref=>ref.page)).toEqual(shown)
 expect(text).toContain(`Continue with start_page: ${shown.at(-1)!+1}`)
})
it('explicitly reports an oversized first page instead of claiming a strict output cap',async()=>{
 const {workspace,path}=await source(['dense '.repeat(1600),'Next page'])
 const result=await tool(workspace).execute('dense',{file_path:path})
 expect(result.content[0]!.text).toContain('exceeds the 8000-character target')
 expect(locations(result.content[0]!.text).map(ref=>ref.page)).toEqual([1])
 expect(result.content[0]!.text).toContain('Continue with start_page: 2')
})
