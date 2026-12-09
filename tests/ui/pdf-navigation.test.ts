import {expect,it} from 'vitest'
import {readPdfBookmarks,PdfNavigationHistory} from '../../src/ui/pdf-navigation.js'
it('resolves named and direct destinations with hierarchy, skips invalid pages and cancels',async()=>{
 const child={title:'Results',dest:[{num:5,gen:0}],items:[]}
 const doc={numPages:4,getOutline:async()=>[{title:'Methods',dest:'methods',items:[child]},{title:'Bad',dest:[99],items:[]}],getDestination:async()=>[1],getPageIndex:async()=>2}
 expect(await readPdfBookmarks(doc)).toEqual([{title:'Methods',page:2,level:1},{title:'Results',page:3,level:2}])
 await expect(readPdfBookmarks(doc,AbortSignal.abort())).rejects.toThrow()
})
it('bounds cyclic outlines and keeps useful descendants of unresolved parents',async()=>{
 const item:any={title:'cycle',dest:[0],items:[]};item.items=[item]
 const doc={numPages:2,getOutline:async()=>[{title:'unknown',dest:null,items:[item]}],getDestination:async()=>null,getPageIndex:async()=>0}
 expect(await readPdfBookmarks(doc)).toEqual([{title:'cycle',page:1,level:2}])
})
it('returns to the prior reading page and discards forward history after a new jump',()=>{
 const history=new PdfNavigationHistory();history.visit(1);history.visit(8);history.visit(3)
 expect(history.back()).toBe(8);expect(history.forward()).toBe(3);history.back();history.visit(9)
 expect(history.forward()).toBeUndefined();expect(history.back()).toBe(8)
})
it('keeps the prior scroll position and resolves native bookmark anchors within a page',async()=>{
 const history=new PdfNavigationHistory();history.visit(1);history.updateCurrent(1,.65);history.visit(2);history.back();expect(history.offset).toBe(.65)
 const doc={numPages:1,getOutline:async()=>[{title:'Results',dest:[0,{name:'XYZ'},0,300],items:[]}],getDestination:async()=>null,getPageIndex:async()=>0,getPage:async()=>({getViewport:()=>({height:600,convertToViewportPoint:(_x:number,y:number)=>[0,600-y]})})}
 expect(await readPdfBookmarks(doc)).toEqual([{title:'Results',page:1,level:1,top:.5}])
})
