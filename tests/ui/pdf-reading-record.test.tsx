import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {PdfReadingProvider,usePdfReadingRecord} from '../../src/ui/pdf-reading-context.js'
import {PdfReadingContentSchema,type PdfReadingRecord} from '../../src/protocol/pdf-reading.js'
import type {WorkbenchClient} from '../../src/ui/client.js'
import {requestPdfJump,$pdfJump} from '../../src/ui/pdf-reading-context.js'
afterEach(cleanup)
const document={scope:'local:/project',path:'/project/paper.pdf',fingerprint:'a'.repeat(64)}
function Probe(){const reading=usePdfReadingRecord(document);return <><button disabled={!reading.ready} onClick={()=>reading.update({...reading.record,page:3})}>change</button><span data-testid="page">{reading.record.page}</span><span role="alert">{reading.error}</span></>}
function Position(){const reading=usePdfReadingRecord(document);return <button disabled={!reading.ready} onClick={()=>reading.position(7,1.5)}>position</button>}
it('sends only reading content, leaving revision in the CAS envelope',async()=>{
 let saved:PdfReadingRecord={revision:0,page:1,zoom:1,annotations:[]}
 const get=vi.fn(async(op:string,request:any)=>{if(op==='getPdfReading')return saved;const content=PdfReadingContentSchema.parse(request.content);saved={...content,revision:request.revision+1};return saved})
 render(<PdfReadingProvider client={{get} as unknown as WorkbenchClient} scope={document.scope} root="/project" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}><Probe/></PdfReadingProvider>)
 await waitFor(()=>expect((screen.getByRole('button',{name:'change'}) as HTMLButtonElement).disabled).toBe(false))
 fireEvent.click(screen.getByRole('button',{name:'change'}))
 await waitFor(()=>expect(saved.page).toBe(3))
 expect(get.mock.calls.find(([op])=>op==='putPdfReading')?.[1].content).not.toHaveProperty('revision')
 expect(screen.getByRole('alert').textContent).toBe('')
})
it('flushes the last reading position when a reader closes before the debounce expires',async()=>{
 let saved:PdfReadingRecord={revision:0,page:1,zoom:1,annotations:[]}
 const get=vi.fn(async(op:string,request:any)=>{if(op==='getPdfReading')return saved;saved={...PdfReadingContentSchema.parse(request.content),revision:request.revision+1};return saved})
 const {unmount}=render(<PdfReadingProvider client={{get} as unknown as WorkbenchClient} scope={document.scope} root="/project" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}><Position/></PdfReadingProvider>)
 await waitFor(()=>expect((screen.getByRole('button',{name:'position'}) as HTMLButtonElement).disabled).toBe(false))
 fireEvent.click(screen.getByRole('button',{name:'position'}));unmount()
 await waitFor(()=>expect(saved.page).toBe(7));expect(saved.zoom).toBe(1.5)
})
it('rolls back a failed save and exposes the conflict instead of showing optimistic success',async()=>{
 const get=vi.fn(async(op:string)=>{if(op==='getPdfReading')return{revision:2,page:1,zoom:1,annotations:[]};throw Error('Reading record conflict')})
 render(<PdfReadingProvider client={{get} as unknown as WorkbenchClient} scope={document.scope} root="/project" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}><Probe/></PdfReadingProvider>)
 await waitFor(()=>expect((screen.getByRole('button',{name:'change'}) as HTMLButtonElement).disabled).toBe(false))
 fireEvent.click(screen.getByRole('button',{name:'change'}))
 await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('Reading record conflict'))
 expect(screen.getByTestId('page').textContent).toBe('1')
})
it('does not navigate a PDF citation from another workspace',async()=>{
 const open=vi.fn(),error=vi.fn()
 render(<PdfReadingProvider client={{} as WorkbenchClient} scope={document.scope} root="/project" onSideAsk={async()=>{}} onOpen={open} onError={error}>Reader</PdfReadingProvider>)
 requestPdfJump({...document,scope:'local:/other',page:1})
 await waitFor(()=>expect(error).toHaveBeenCalledOnce())
 expect(open).not.toHaveBeenCalled();expect($pdfJump.get()).toBeUndefined()
})
