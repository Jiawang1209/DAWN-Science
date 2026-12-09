import {it,expect} from 'vitest'
import {mkdtemp,writeFile,rm,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {PdfRangeService} from '../../src/files/pdf-range.js'
it('streams a >25 MiB source, bounds chunks, rejects changed files and revokes capabilities',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dawn-range-')),service=new PdfRangeService();try{const bytes=Buffer.alloc(32*1024*1024,7),path=join(root,'big.pdf');bytes.write('%PDF-1.7');await writeFile(path,bytes);const result=await service.preview(root,'big.pdf');if(result.kind!=='pdf'||!result.range)throw Error('Expected range preview');expect(result.base64).toBe('');expect(result.range.document.fingerprint).toBe(createHash('sha256').update(bytes).digest('hex'));expect(Buffer.from((await service.read(result.range.token,0,32)).data,'base64')).toEqual(bytes.subarray(0,32));await expect(service.read(result.range.token,0,2*1024*1024)).rejects.toThrow('range');await writeFile(path,'changed');await expect(service.read(result.range.token,0,32)).rejects.toThrow('版本');service.release(result.range.token);await expect(service.read(result.range.token,0,32)).rejects.toThrow('关闭')
 }finally{service.close();await rm(root,{recursive:true,force:true})}
})
it('keeps workspace guarding distinct from explicit human file browsing',async()=>{const root=await mkdtemp(join(tmpdir(),'dawn-range-'));try{const a=join(root,'a'),file=join(root,'outside.pdf');await import('node:fs/promises').then(fs=>fs.mkdir(a));await writeFile(file,Buffer.alloc(26*1024*1024));await symlink(file,join(a,'link.pdf'));const service=new PdfRangeService();try{await expect(service.preview(a,'link.pdf')).rejects.toThrow('之外');const preview=await service.preview(a,file,true);expect(preview.kind).toBe('pdf')}finally{service.close()}}finally{await rm(root,{recursive:true,force:true})}})
