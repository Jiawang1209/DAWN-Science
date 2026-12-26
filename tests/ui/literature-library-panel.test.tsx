import {afterEach,expect,it,vi} from 'vitest'
import {render,cleanup,fireEvent,screen,waitFor} from '@testing-library/react'
import {LiteratureLibraryPanel} from '../../src/ui/literature-library-panel.js'
import {PdfReadingProvider} from '../../src/ui/pdf-reading-context.js'
import type {WorkbenchClient} from '../../src/ui/client.js'
afterEach(cleanup)
async function editor(){const document={scope:'local:/project',path:'/project/a.pdf',fingerprint:'a'.repeat(64)},paper={id:'p',libraryId:'l',title:'Paper',authors:[],tags:[],notes:'',sources:[],origin:'test',updatedAt:1},get=vi.fn(async()=>({libraries:[{id:'l',name:'Library',scope:document.scope,createdAt:1}],papers:[paper],figures:[]})),client={get} as unknown as WorkbenchClient;render(<PdfReadingProvider client={client} scope={document.scope} root="/project" sessionId="s" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}><LiteratureLibraryPanel document={document} onClose={()=>{}}/></PdfReadingProvider>);await waitFor(()=>expect(screen.getByText('Paper ·')).toBeTruthy());fireEvent.click(screen.getByText('Paper ·'));await waitFor(()=>expect(screen.getByRole('textbox',{name:'作者（每行一位）'})).toBeTruthy())}
it('keeps the newline while typing the next bibliography author',async()=>{await editor();const input=screen.getByRole('textbox',{name:'作者（每行一位）'}) as HTMLTextAreaElement;fireEvent.change(input,{target:{value:'Wang, A\n'}});expect(input.value).toBe('Wang, A\n')})
it('keeps the comma while typing the next bibliography tag',async()=>{await editor();const input=screen.getByRole('textbox',{name:'标签（逗号分隔）'}) as HTMLTextAreaElement;fireEvent.change(input,{target:{value:'roots, '}});expect(input.value).toBe('roots, ')})
it('mounts only fifty of a thousand papers and creates editing controls only after expansion',async()=>{
 const document={scope:'local:/project',path:'/project/a.pdf',fingerprint:'a'.repeat(64)},papers=Array.from({length:1000},(_,id)=>({id:String(id),libraryId:'l',title:'Paper '+id,authors:[],tags:[],notes:'',sources:[],origin:'test',updatedAt:1})),client={get:async(_operation:string,request:{offset?:number;limit?:number})=>({libraries:[{id:'l',name:'Library',scope:document.scope,createdAt:1}],papers:papers.slice(request.offset??0,(request.offset??0)+(request.limit??50)),total:1000,figures:[]})} as unknown as WorkbenchClient
 const {container}=render(<PdfReadingProvider client={client} scope={document.scope} root="/project" sessionId="s" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}><LiteratureLibraryPanel document={document} onClose={()=>{}}/></PdfReadingProvider>);await waitFor(()=>expect(container.querySelectorAll('.literature-paper')).toHaveLength(50));expect(screen.queryByRole('textbox',{name:'作者（每行一位）'})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'载入下一组题录'}));expect(container.querySelectorAll('.literature-paper')).toHaveLength(50);await waitFor(()=>expect(container.querySelector('.literature-metadata summary')?.textContent).toContain('Paper 50'));fireEvent.click(screen.getByRole('button',{name:'载入上一组题录'}));await waitFor(()=>expect(container.querySelector('.literature-metadata summary')?.textContent).toContain('Paper 0'))
})

it('caps transfer selection at 100 across pages and still lets the user deselect a paper', async () => {
 const document = {scope:'local:/project',path:'/project/a.pdf',fingerprint:'a'.repeat(64)}
 const papers = Array.from({length:101},(_,n)=>({id:String(n),libraryId:'a',title:'Paper '+n,authors:[],tags:[],notes:'',sources:[],origin:'test',updatedAt:1}))
 const libraries = ['a','b'].map(id=>({id,name:id,scope:document.scope,createdAt:1}))
 const client = {get:async (_operation:string,{offset=0,limit=50})=>({libraries,papers:papers.slice(offset,offset+limit),total:papers.length,figures:[]})} as unknown as WorkbenchClient
 const {container} = render(<PdfReadingProvider client={client} scope={document.scope} root="/project" sessionId="s" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}>
  <LiteratureLibraryPanel document={document} onClose={()=>{}}/>
 </PdfReadingProvider>)
 const checks=()=>Array.from(container.querySelectorAll<HTMLInputElement>('.literature-paper input[type="checkbox"]'))
 for(const page of [0,50]){
  await screen.findByText('Paper '+page+' ·')
  for(const check of checks())fireEvent.click(check)
  fireEvent.click(screen.getByRole('button',{name:'载入下一组题录'}))
 }
 await screen.findByText('Paper 100 ·')
 expect(checks()[0]?.disabled).toBe(true)
 expect(screen.getByText('每次最多移动或复制 100 条文献')).toBeTruthy()
 fireEvent.click(screen.getByRole('button',{name:'载入上一组题录'}))
 await screen.findByText('Paper 50 ·')
 const first=checks()[0]!
 expect(first.disabled).toBe(false)
 fireEvent.click(first)
 expect(screen.getByText('共 101 条，已选 99 条')).toBeTruthy()
 fireEvent.click(screen.getByRole('button',{name:'载入下一组题录'}))
 await screen.findByText('Paper 100 ·')
 expect(checks()[0]?.disabled).toBe(false)
})

function renderCollections(search: () => Promise<unknown> = async () => ({hits:[]}), unavailable?:string) {
 const document = { scope:'local:/project', path:'/project/a.pdf', fingerprint:'a'.repeat(64) }
 const libraries = ['a','b'].map(id=>({id,name:id,scope:document.scope,createdAt:1}))
 const client = {get: async (operation:string, request:{libraryId?:string})=>{
  if(operation==='searchLiteratureLibraries')return search()
  const libraryId=request.libraryId??'a'
  if(libraryId===unavailable)throw new Error('Collection unavailable')
  const paper={id:libraryId,libraryId,title:'Study '+libraryId,authors:[],tags:[],notes:'',sources:[],origin:'test',updatedAt:1}
  return {libraries,papers:[paper],total:1,figures:[]}
 }} as unknown as WorkbenchClient
 render(<PdfReadingProvider client={client} scope={document.scope} root="/project" sessionId="s" onSideAsk={async()=>{}} onOpen={()=>{}} onError={()=>{}}>
  <LiteratureLibraryPanel document={document} onClose={()=>{}}/>
 </PdfReadingProvider>)
}
it('clears selection and transfer target before changing to the previous destination', async () => {
 renderCollections()
 await screen.findByText('Study a ·')
 const source=screen.getByRole('combobox',{name:'当前文献库'})
 const target=screen.getByRole('combobox',{name:'条目转入目标库'}) as HTMLSelectElement
 const move=screen.getByRole('button',{name:'移动所选条目到目标库'}) as HTMLButtonElement
 fireEvent.click(screen.getByRole('checkbox',{name:'选中此条题录'}))
 fireEvent.change(target,{target:{value:'b'}})
 await waitFor(()=>expect(move.disabled).toBe(false))
 fireEvent.change(source,{target:{value:'b'}})
 expect(move.disabled).toBe(true)
 await screen.findByText('Study b ·')
 expect(target.value).toBe('')
 const check=screen.getByRole('checkbox',{name:'选中此条题录'}) as HTMLInputElement
 expect(check.checked).toBe(false)
 fireEvent.click(check)
 expect(move.disabled).toBe(true)
 fireEvent.change(source,{target:{value:'a'}})
 await screen.findByText('Study a ·')
 expect(target.value).toBe('')
})
it('does not treat a failed library load as confirmation that it is empty', async () => {
 renderCollections(undefined,'b')
 await screen.findByText('Study a ·')
 fireEvent.change(screen.getByRole('combobox',{name:'当前文献库'}),{target:{value:'b'}})
 expect((await screen.findByRole('alert')).textContent).toBe('Collection unavailable')
 expect(screen.queryByText('Study a ·')).toBeNull()
 expect(screen.queryByText('当前库共 0 条文献')).toBeNull()
 expect((screen.getByRole('button',{name:'移除空文献库'}) as HTMLButtonElement).disabled).toBe(true)
})
it('does not show results from a different query or search scope', async () => {
 const pending=Promise.withResolvers<unknown>()
 const search=vi.fn(async()=>({hits:[]} as unknown)).mockReturnValueOnce(pending.promise)
 renderCollections(search)
 await screen.findByText('Study a ·')
 const query=screen.getByRole('textbox',{name:'馆藏全文检索词'})
 const submit=screen.getByRole('button',{name:'检索馆藏全文'}) as HTMLButtonElement
 fireEvent.change(query,{target:{value:'old'}})
 fireEvent.click(submit)
 fireEvent.change(query,{target:{value:'new'}})
 pending.resolve({hits:[{title:'Study',text:'Old passage',library:'a',kind:'metadata'}]})
 await waitFor(()=>expect(submit.disabled).toBe(false))
 expect(screen.queryByText('Old passage')).toBeNull()
 fireEvent.click(submit)
 await screen.findByText('没有匹配内容')
 fireEvent.click(screen.getByRole('checkbox',{name:'跨全部文献库'}))
 expect(screen.queryByText('没有匹配内容')).toBeNull()
})
it('shows a page location only when the hit is in the PDF text', async () => {
 renderCollections(async()=>({hits:[
  {library:'a',title:'Notes',kind:'metadata',text:'Found in notes',page:1,fingerprint:'source'},
  {library:'a',title:'Original',kind:'fulltext',text:'Found in original',page:7,fingerprint:'source'},
 ]}))
 await screen.findByText('Study a ·')
 fireEvent.change(screen.getByRole('textbox',{name:'馆藏全文检索词'}),{target:{value:'Found'}})
 fireEvent.click(screen.getByRole('button',{name:'检索馆藏全文'}))
 expect((await screen.findByText('Found in notes')).closest('article')?.querySelector('strong')?.textContent).toBe('a · Notes')
 expect(screen.getByText('Found in original').closest('article')?.querySelector('strong')?.textContent).toBe('a · Original · p.7')
})
