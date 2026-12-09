import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {PdfLibraryPanel} from '../../src/ui/pdf-library-panel.js'
import {PdfReadingProvider} from '../../src/ui/pdf-reading-context.js'
import type {WorkbenchClient} from '../../src/ui/client.js'
afterEach(cleanup)
it('keeps collecting disabled when typing a search and cancels its owned job on close',async()=>{
 const get=vi.fn(async(operation:string)=>operation==='listPdfLibrary'?{entries:[]}:operation==='collectPdfLibrary'?new Promise(()=>{}):{}),client={get} as unknown as WorkbenchClient
 const document={scope:'local:/project',path:'/project/a.pdf',fingerprint:'a'.repeat(64)}
 const ui=render(<PdfReadingProvider client={client} scope={document.scope} root="/project" sessionId="s" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}><PdfLibraryPanel document={document} onClose={()=>{}}/></PdfReadingProvider>)
 const collect=screen.getByRole('button',{name:'收藏或更新当前文献'});fireEvent.click(collect)
 await waitFor(()=>expect((collect as HTMLButtonElement).disabled).toBe(true))
 fireEvent.change(screen.getByRole('textbox',{name:'检索已收藏文献全文'}),{target:{value:'auxin'}})
 expect((collect as HTMLButtonElement).disabled).toBe(true)
 ui.unmount();expect(get).toHaveBeenCalledWith('cancelPdfResearch',expect.objectContaining({sessionId:'s',jobId:expect.any(String)}))
})
