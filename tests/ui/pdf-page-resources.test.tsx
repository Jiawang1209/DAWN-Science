import {afterEach,it,expect,vi} from 'vitest'
import {render,cleanup,waitFor} from '@testing-library/react'
import {PdfPage} from '../../src/ui/pdf-page.js'
vi.mock('pdfjs-dist',()=>({TextLayer:class{
 constructor(private options:{container:HTMLElement}){}
 async render(){
  const {container}=this.options
  container.style.setProperty('--min-font-size','2')
  container.dataset.mainRotation='90'
  const span=document.createElement('span')
  span.textContent=container.isConnected?'live':'detached'
  container.append(span)
 }
 cancel(){}
}}))
afterEach(cleanup)
function fixture(deferred=false){const pages=Array.from({length:5},(_,index)=>{let reject!:(error:Error)=>void;const promise=deferred?new Promise<void>((_,fail)=>{reject=fail}):Promise.resolve();return{pageNumber:index+1,cleanup:vi.fn(()=>true),getViewport:()=>({width:600,height:800}),streamTextContent:()=>({}),render:vi.fn(()=>({promise,cancel:()=>reject?.(Object.assign(Error('cancelled'),{name:'RenderingCancelledException'}))}))}});return{pages,doc:{getPage:async(n:number)=>pages[n-1]} as any}}
it('cleans the loaded page after its in-progress paint is cancelled by unmounting',async()=>{
 const {pages,doc}=fixture(true),view=render(<PdfPage doc={doc} page={1} scale={1} width={600} height={800} annotations={[]} onSize={()=>{}}/>)
 await waitFor(()=>expect(pages[0]!.render).toHaveBeenCalled());view.unmount();await waitFor(()=>expect(pages[0]!.cleanup).toHaveBeenCalled())
})
it('lays out text off the live page and publishes the spans with their scale and rotation',async()=>{
 const {doc}=fixture()
 const view=render(<PdfPage doc={doc} page={1} scale={1.5} width={900} height={1200} annotations={[]} onSize={()=>{}}/>)
 const layer=view.container.querySelector<HTMLElement>('.pdf-text-layer')!
 await waitFor(()=>expect(layer.dataset.ready).toBe('true'))
 expect(layer.querySelector('span')?.textContent).toBe('detached')
 expect(layer.style.getPropertyValue('--min-font-size')).toBe('2')
 expect(layer.style.getPropertyValue('--total-scale-factor')).toBe('1.5')
 expect(layer.dataset.mainRotation).toBe('90')
})
it('reuses the same pixel buffer when the page changes without changing its dimensions',async()=>{
 const {doc}=fixture(),props={doc,scale:1,width:600,height:800,annotations:[],onSize:vi.fn()},view=render(<PdfPage {...props} page={1}/>)
 await waitFor(()=>expect(view.container.querySelector('canvas')?.getAttribute('data-rendered')).toBe('true'));const canvas=view.container.querySelector('canvas')!,resize=vi.spyOn(canvas,'width','set')
 view.rerender(<PdfPage {...props} page={2}/>);await waitFor(()=>expect(view.container.querySelector('canvas')?.getAttribute('data-rendered')).toBe('true'));expect(resize).not.toHaveBeenCalled()
})
