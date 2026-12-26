import {afterEach,expect,it,vi} from 'vitest'
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {PdfLibraryPanel} from '../../src/ui/pdf-library-panel.js'
import {PdfReadingProvider} from '../../src/ui/pdf-reading-context.js'
import type {WorkbenchClient} from '../../src/ui/client.js'
afterEach(cleanup)
it('ignores removed IDs in late list and search responses without hiding other papers or a later collection', async () => {
 const document = { scope:'local:/project', path:'/project/a.pdf', fingerprint:'a'.repeat(64) }
 const list = Promise.withResolvers<unknown>(), search = Promise.withResolvers<unknown>()
 const entry = { id:'abc', title:'Roots', tags:[], status:'unread', document, indexedPages:5, totalPages:5, updatedAt:1 }
 const other = {...entry, id:'xyz', title:'Leaves'}
 const client = { get: async (operation:string) => {
  if (operation==='listPdfLibrary') return list.promise
  if (operation==='collectPdfLibrary') return entry
  if (operation==='searchPdfLibrary') return search.promise
  return {}
 } } as unknown as WorkbenchClient
 render(<PdfReadingProvider client={client} scope={document.scope} root="/project" sessionId="s" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}>
  <PdfLibraryPanel document={document} onClose={()=>{}}/>
 </PdfReadingProvider>)
 const collect=screen.getByRole('button',{name:'收藏或更新当前文献'})
 fireEvent.click(collect)
 await screen.findByRole('button',{name:'Roots'})
 fireEvent.change(screen.getByRole('textbox',{name:'检索已收藏文献全文'}),{target:{value:'root'}})
 fireEvent.click(screen.getByRole('button',{name:'检索阅读资料'}))
 fireEvent.click(screen.getByRole('button',{name:'移出阅读资料库'}))
 await waitFor(()=>expect(screen.queryByRole('button',{name:'Roots'})).toBeNull())
 await act(async()=>{
  list.resolve({entries:[entry,other]})
  search.resolve({hits:[{...entry,page:1,text:'removed hit'},{...other,page:1,text:'other hit'}]})
 })
 expect(screen.queryByRole('button',{name:'Roots'})).toBeNull()
 expect(screen.queryByText('removed hit')).toBeNull()
 expect(screen.getByRole('button',{name:'Leaves'})).toBeTruthy()
 expect(screen.getByText('other hit')).toBeTruthy()
 fireEvent.click(collect)
 await screen.findByRole('button',{name:'Roots'})
})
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

it('keeps a newly collected entry when the initial list is late and removes stale hits on typing', async () => {
 const document = { scope:'local:/project', path:'/project/a.pdf', fingerprint:'a'.repeat(64) }
 const list = Promise.withResolvers<{ entries: unknown[] }>()
 const entry = { id:'abc', title:'Roots', tags:[], status:'unread', document, indexedPages:5, totalPages:5, updatedAt:1 }
 const client = { get: async (operation:string) => {
  if (operation==='listPdfLibrary') return list.promise
  if (operation==='collectPdfLibrary') return entry
  if (operation==='searchPdfLibrary') return {hits:[{...entry, page:2, text:'Matching passage'}]}
  return {}
 } } as unknown as WorkbenchClient
 render(<PdfReadingProvider client={client} scope={document.scope} root="/project" sessionId="s" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}>
  <PdfLibraryPanel document={document} onClose={()=>{}}/>
 </PdfReadingProvider>)
 fireEvent.click(screen.getByRole('button',{name:'收藏或更新当前文献'}))
 await screen.findByRole('button',{name:'Roots'})
 list.resolve({entries:[{...entry,id:'other',title:'Leaves'}]})
 await screen.findByRole('button',{name:'Leaves'})
 expect(screen.getByRole('button',{name:'Roots'})).toBeTruthy()
 const query=screen.getByRole('textbox',{name:'检索已收藏文献全文'})
 fireEvent.change(query,{target:{value:'roots'}})
 fireEvent.click(screen.getByRole('button',{name:'检索阅读资料'}))
 await screen.findByText('Matching passage')
 fireEvent.change(query,{target:{value:'new query'}})
 expect(screen.queryByText('Matching passage')).toBeNull()
})
