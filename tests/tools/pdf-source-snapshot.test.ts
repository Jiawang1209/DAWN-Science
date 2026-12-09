import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {expect,it,vi} from 'vitest'
import {officeTools} from '../../src/tools/office/index.js'

const state=vi.hoisted(()=>({duringParse:()=>{}}))
vi.mock('../../src/files/pdf-analysis.js',()=>({analysePdf:async(source:{fingerprint:string})=>{
 expect(source.fingerprint).toBe(createHash('sha256').update('old-byte-snapshot').digest('hex'));state.duringParse()
 return{numPages:1,pages:[{page:1,text:'Text extracted from the original snapshot.'}]}
}}))
it('refuses to cite extracted text when its file version changes during range parsing',async()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'dawn-pdf-snapshot-'))),path=join(root,'snapshot.pdf')
 try{
  const original=Buffer.from('old-byte-snapshot');writeFileSync(path,original)
  state.duringParse=()=>writeFileSync(path,'replacement-on-disk')
  const tool=officeTools(root,{off:false,pdf:true,xlsx:false,ppt:false,docx:false}).find((tool:any)=>tool.name==='pdf_read') as any
  const result=await tool.execute('snapshot',{file_path:path})
  expect(result.isError).toBe(true)
  expect(result.content[0].text).toContain('版本')
  expect(result.content[0].text).not.toContain('#dawn-pdf=')
  expect(readFileSync(path,'utf8')).toBe('replacement-on-disk')
 }finally{rmSync(root,{recursive:true,force:true})}
})
