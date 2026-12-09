import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach,expect,it} from 'vitest'
import {createRequire} from 'node:module'
import {PdfOcrService} from '../../src/files/image-ocr.js'
const require=createRequire(import.meta.url),{createCanvas}=require('@napi-rs/canvas') as typeof import('@napi-rs/canvas')
const roots:string[]=[]
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
async function service(){const root=await mkdtemp(join(tmpdir(),'dawn-ocr-test-'));roots.push(root);return new PdfOcrService(root,()=>undefined)}
const source={scope:'local:/test',path:'/test/paper.pdf',fingerprint:'a'.repeat(64)}
function image(){const canvas=createCanvas(1400,500),ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1400,500);ctx.fillStyle='black';ctx.font='50px Arial';ctx.fillText('SCANNED STUDY',70,100);ctx.fillText('Effect = -1.25; n = 30',70,200);return canvas.toBuffer('image/png').toString('base64')}
it('rejects malformed PNG and unavailable vision without a network call',async()=>{
 const ocr=await service();await expect(ocr.recognise({...source},1,'AAAA','system')).rejects.toThrow('PNG')
 await expect(ocr.recognise(source,1,image(),'vision')).rejects.toThrow('视觉服务')
})
it.skipIf(process.platform!=='darwin')('recognises a real scanned image with macOS Vision and bounded boxes',async()=>{
 const ocr=await service(),png=image(),result=await ocr.recognise(source,1,png,'system')
 expect(result.engine).toBe('system');expect(result.lines.map(line=>line.text).join('\n')).toContain('SCANNED STUDY')
 expect(result.lines.every(line=>line.rect.every(n=>n>=0&&n<=1))).toBe(true)
 expect(await ocr.recognise(source,1,png,'system')).toEqual(result)
 expect((await ocr.recognise({...source,fingerprint:'b'.repeat(64)},1,png,'system')).lines.length).toBeGreaterThan(0)
})
it('honours a cancelled job before invoking an engine',async()=>{
 const ocr=await service(),controller=new AbortController();controller.abort(Error('reader closed'))
 await expect(ocr.recognise(source,1,image(),'system',controller.signal)).rejects.toThrow('reader closed')
})
it('calls an isolated vision HTTP service only on explicit request, caches by document version and validates boxes',async()=>{
 const {createServer}=await import('node:http'),bodies:unknown[]=[]
 let malformed=false
 const server=createServer(async(request,response)=>{let body='';for await(const chunk of request)body+=chunk;bodies.push(JSON.parse(body));response.setHeader('content-type','application/json');response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({engine:'vision',lines:[{text:'Effect = -1.25',rect:malformed?[0,0,2,1]:[.1,.2,.8,.3],confidence:null}]})}}]}))})
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
 try{
  const address=server.address() as import('node:net').AddressInfo,root=await mkdtemp(join(tmpdir(),'dawn-ocr-vision-'));roots.push(root)
  const ocr=new PdfOcrService(root,()=>({baseUrl:`http://127.0.0.1:${address.port}`,model:'isolated-fixture',apiKey:'synthetic-key'})),png=image()
  expect(bodies).toHaveLength(0)
  expect((await ocr.recognise(source,1,png,'vision')).lines[0]?.text).toBe('Effect = -1.25')
  await ocr.recognise(source,1,png,'vision');expect(bodies).toHaveLength(1)
  expect(JSON.stringify(bodies[0])).toContain('image/png;base64,')
  await ocr.recognise({...source,fingerprint:'c'.repeat(64)},1,png,'vision');expect(bodies).toHaveLength(2)
  malformed=true;await expect(ocr.recognise(source,2,png,'vision')).rejects.toThrow()
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()))}
})
it('aborts a pending vision request rather than applying a late result',async()=>{
 const controller=new AbortController(),root=await mkdtemp(join(tmpdir(),'dawn-ocr-cancel-'));roots.push(root)
 const fetchImpl:typeof fetch=async(_input,init)=>await new Promise((_resolve,reject)=>{init?.signal?.addEventListener('abort',()=>reject(init.signal!.reason),{once:true});controller.abort(Error('closed PDF'))})
 const ocr=new PdfOcrService(root,()=>({baseUrl:'http://fixture.invalid',model:'fixture',apiKey:'synthetic'}),fetchImpl)
 await expect(ocr.recognise(source,1,image(),'vision',controller.signal)).rejects.toThrow('closed PDF')
})
