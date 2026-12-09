import {webcrypto} from 'node:crypto'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'

const calls=vi.hoisted(()=>({port:vi.fn(),terminate:vi.fn(),create:vi.fn(),destroy:vi.fn(),document:vi.fn()}))
vi.mock('pdfjs-dist',()=>({PDFWorker:{create:calls.create},getDocument:calls.document}))
vi.mock('pdfjs-dist/build/pdf.worker.mjs?worker',()=>({default:class{constructor(){calls.port()}terminate(){calls.terminate()}}}))
import {loadPdf} from '../../src/ui/pdf-engine.js'

beforeEach(()=>{
 vi.clearAllMocks();calls.create.mockImplementation(()=>({destroy:calls.destroy}));calls.document.mockImplementation(()=>({destroy:async()=>{}}))
 vi.stubGlobal('crypto',webcrypto);vi.spyOn(document,'baseURI','get').mockReturnValue('file:///fixture/dist/ui/index.html')
})
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})

it('does not allocate a worker when decoding rejects the input',()=>{
 expect(()=>loadPdf('!')).toThrow()
 expect(calls.port).not.toHaveBeenCalled()
})
it('terminates the raw worker when PDFWorker initialization fails',()=>{
 calls.create.mockImplementation(()=>{throw Error('worker initialization failed')})
 expect(()=>loadPdf('YQ==')).toThrow('worker initialization failed')
 expect(calls.terminate).toHaveBeenCalledOnce()
})
it('releases both worker layers when document initialization fails synchronously',()=>{
 calls.document.mockImplementation(()=>{throw Error('document initialization failed')})
 expect(()=>loadPdf('YQ==')).toThrow('document initialization failed')
 expect(calls.destroy).toHaveBeenCalledOnce();expect(calls.terminate).toHaveBeenCalledOnce()
})
it('still terminates workers when asynchronous document destruction rejects',async()=>{
 calls.document.mockImplementation(()=>({destroy:async()=>{throw Error('document teardown failed')}}))
 const loaded=loadPdf('YQ==');await loaded.fingerprint
 await expect(loaded.destroy()).rejects.toThrow('document teardown failed')
 expect(calls.destroy).toHaveBeenCalledOnce();expect(calls.terminate).toHaveBeenCalledOnce()
})
