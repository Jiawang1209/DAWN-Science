import {expect,it} from 'vitest'
import {PDFDocument,StandardFonts} from 'pdf-lib'
import {analysePdf} from '../../src/files/pdf-analysis.js'
async function fixture(){const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica)
 for(let n=1;n<=4;n++){const page=doc.addPage([600,n%2?800:900]);page.drawText(`Methods ${n}`,{x:30,y:740,size:20,font});page.drawText('Effect = -1.25; p < 0.05',{x:30,y:680,size:12,font})}
 return doc.save()}
it('uses real PDF.js geometry and physical page ranges in a background worker',async()=>{
 const bytes=await fixture(),result=await analysePdf(bytes,{start:2,end:3})
 expect(result.numPages).toBe(4);expect(result.pages.map(p=>p.page)).toEqual([2,3]);expect(result.pages[0]?.height).toBe(900)
 expect(result.pages[0]?.blocks[0]?.kind).toBe('heading');expect(result.pages[0]?.text).toContain('-1.25; p < 0.05')
 expect(bytes.byteLength).toBeGreaterThan(0)
})
it('rejects a corrupt file and invalid range without poisoning later jobs',async()=>{
 await expect(analysePdf(new Uint8Array([0,1]))).rejects.toThrow()
 const bytes=await fixture();await expect(analysePdf(bytes,{start:20})).rejects.toThrow('invalid page range')
 expect((await analysePdf(bytes,{end:1})).pages).toHaveLength(1)
})
it('can cancel queued and active jobs, then continue processing',async()=>{
 const bytes=await fixture(),controller=new AbortController();controller.abort(Error('cancelled by reader'))
 await expect(analysePdf(bytes,{signal:controller.signal})).rejects.toThrow('cancelled')
 const active=new AbortController(),job=analysePdf(bytes,{signal:active.signal});setTimeout(()=>active.abort(Error('closed document')),1)
 await expect(job).rejects.toThrow('closed document');expect((await analysePdf(bytes,{target:1})).pages).toHaveLength(1)
})
it('cancels a queued request without blocking the two occupied workers',async()=>{
 const bytes=await fixture(),controller=new AbortController()
 const first=analysePdf(bytes),second=analysePdf(bytes),queued=analysePdf(bytes,{signal:controller.signal})
 const rejection=expect(queued).rejects.toThrow('queued cancellation');controller.abort(Error('queued cancellation'));await rejection
 expect((await Promise.all([first,second])).every(result=>result.numPages===4)).toBe(true)
})
it('rejects excessive PDF.js file-length allocation before starting a worker',async()=>{
 await expect(analysePdf({path:'/not-opened.pdf',size:513*1024*1024,fingerprint:'a'.repeat(64),identity:'unused'})).rejects.toThrow('512 MiB')
})
it('reserves file-length buffers globally and releases them after failed workers terminate',async()=>{
 const file={path:'/not-opened.pdf',size:512*1024*1024,fingerprint:'a'.repeat(64),identity:'unused'},pending=Promise.allSettled([analysePdf(file),analysePdf(file)])
 await expect(analysePdf(file)).rejects.toThrow('1 GiB');await pending
 await expect(analysePdf(file)).rejects.toThrow('ENOENT')
})
