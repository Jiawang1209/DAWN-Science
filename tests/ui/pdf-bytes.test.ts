import {afterEach,expect,it,vi} from 'vitest'
import {decodePdfBytes} from '../../src/ui/pdf-bytes.js'

const descriptor=Object.getOwnPropertyDescriptor(Uint8Array,'fromBase64')
const native=(value:unknown)=>Object.defineProperty(Uint8Array,'fromBase64',{configurable:true,writable:true,value})
afterEach(()=>{vi.unstubAllGlobals();if(descriptor)Object.defineProperty(Uint8Array,'fromBase64',descriptor);else delete (Uint8Array as any).fromBase64})

it('decodes through the available binary API without requiring an atob string',()=>{
 native((value:string)=>new Uint8Array(Buffer.from(value,'base64')));vi.stubGlobal('atob',undefined)
 expect([...decodePdfBytes('AP+A8J2Eng==')]).toEqual([0,255,128,240,157,132,158])
})
it('bounds fallback temporary strings while preserving every byte across chunk boundaries',()=>{
 native(undefined)
 const original=globalThis.atob.bind(globalThis),calls:number[]=[]
 vi.stubGlobal('atob',(value:string)=>{calls.push(value.length);expect(value.length).toBeLessThanOrEqual(65536);return original(value)})
 const bytes=Uint8Array.from({length:256*1024+2},(_,index)=>index%256)
 expect(decodePdfBytes(Buffer.from(bytes).toString('base64'))).toEqual(bytes)
 expect(calls.length).toBeGreaterThan(1)
})
it('supports whitespace and omitted final padding without appending zero bytes',()=>{
 native(undefined)
 for(const [encoded,bytes] of [['',[]],['YQ',[97]],['YWI',[97,98]],['YQ==',[97]],[' Y W\nI=\r',[97,98]]] as const)expect([...decodePdfBytes(encoded)]).toEqual(bytes)
})
it('rejects malformed base64 instead of passing corrupted PDF bytes to the worker',()=>{
 native(undefined)
 for(const value of ['A','Y@==','Y\u00a0Q==','Y\u000bQ==','YQ==AAAA','='.repeat(65536)+'YQ=='])expect(()=>decodePdfBytes(value)).toThrow()
})
