import {afterEach,it,expect,vi} from 'vitest'
import {render,cleanup,waitFor} from '@testing-library/react'
import {PdfPage} from '../../src/ui/pdf-page.js'
vi.mock('pdfjs-dist',()=>({TextLayer:class{async render(){}cancel(){}}}))
afterEach(cleanup)
function fixture(deferred=false){const pages=Array.from({length:5},(_,index)=>{let reject!:(error:Error)=>void;const promise=deferred?new Promise<void>((_,fail)=>{reject=fail}):Promise.resolve();return{pageNumber:index+1,cleanup:vi.fn(()=>true),getViewport:()=>({width:600,height:800}),streamTextContent:()=>({}),render:vi.fn(()=>({promise,cancel:()=>reject?.(Object.assign(Error('cancelled'),{name:'RenderingCancelledException'}))}))}});return{pages,doc:{getPage:async(n:number)=>pages[n-1]} as any}}
it('cleans the loaded page after its in-progress paint is cancelled by unmounting',async()=>{
 const {pages,doc}=fixture(true),view=render(<PdfPage doc={doc} page={1} scale={1} width={600} height={800} annotations={[]} onSize={()=>{}}/>)
 await waitFor(()=>expect(pages[0]!.render).toHaveBeenCalled());view.unmount();await waitFor(()=>expect(pages[0]!.cleanup).toHaveBeenCalled())
})
it('reuses the same pixel buffer when the page changes without changing its dimensions',async()=>{
 const {doc}=fixture(),props={doc,scale:1,width:600,height:800,annotations:[],onSize:vi.fn()},view=render(<PdfPage {...props} page={1}/>)
 await waitFor(()=>expect(view.container.querySelector('canvas')?.getAttribute('data-rendered')).toBe('true'));const canvas=view.container.querySelector('canvas')!,resize=vi.spyOn(canvas,'width','set')
 view.rerender(<PdfPage {...props} page={2}/>);await waitFor(()=>expect(view.container.querySelector('canvas')?.getAttribute('data-rendered')).toBe('true'));expect(resize).not.toHaveBeenCalled()
})
