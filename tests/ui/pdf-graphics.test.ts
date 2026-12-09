import {expect,it} from 'vitest'
import {detectPdfGraphics} from '../../src/protocol/pdf-graphics.js'
it('transforms raster CTMs and matches vector paths to a caption without using text alone as a figure',()=>{
 const viewport={width:400,height:600,transform:[1,0,0,-1,0,600]},blocks=[{id:'b1',kind:'paragraph' as const,text:'Figure 1. Root growth',rect:[.1,.55,.9,.6] as [number,number,number,number],fontSize:12}]
 expect(detectPdfGraphics([],viewport,blocks)).toEqual([])
 expect(detectPdfGraphics([{kind:'path',values:[40,300,360,500]}],viewport,blocks)[0]).toMatchObject({kind:'vector',label:'Figure 1',rect:[.1,1/6,.9,.5]})
 const raster=detectPdfGraphics([{kind:'save',values:[]},{kind:'transform',values:[200,0,0,100,40,300]},{kind:'image',values:[]},{kind:'restore',values:[]}],viewport,blocks)[0]!
 expect(raster.kind).toBe('raster');expect(raster.rect).toEqual([.1,1/3,.6,.5])
})
