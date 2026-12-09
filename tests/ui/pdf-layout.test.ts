import {expect,it} from 'vitest'
import {analysePdfLayout,type PdfTextItem} from '../../src/protocol/pdf-layout.js'
const item=(str:string,x:number,y:number,width=180,size=10):PdfTextItem=>({str,transform:[size,0,0,size,x,800-y],width,height:size,fontName:'Helvetica'})
const viewport={width:600,height:800,transform:[1,0,0,-1,0,800]}
it('reads each column before the next and retains scientific symbols',()=>{
 const layout=analysePdfLayout([item('Methods',30,40,540,18),item('Left first −1.25 µg',30,100),item('Right first p < 0.05',330,100),item('Left second',30,114),item('Right second',330,114)],viewport)
 expect(layout.blocks.map(b=>b.text).join('\n')).toBe('Methods\nLeft first −1.25 µg\nLeft second\nRight first p < 0.05\nRight second')
 expect(layout.blocks[0]?.kind).toBe('heading');expect(layout.inferred).toBe(true)
 expect(layout.items).toHaveLength(5);expect(layout.blocks[1]?.rect[0]).toBeCloseTo(.05)
})
it('keeps raised citation marks on their line and splits distant paragraphs',()=>{
 const result=analysePdfLayout([item('Effect',30,100,30),item('2',61,96,4,6),item('= 1.25',67,100,45),item('New paragraph',30,160)],viewport)
 expect(result.blocks[0]?.text).toContain('Effect2 = 1.25')
 expect(result.blocks).toHaveLength(2)
})
it('handles empty and rotated pages with finite bounded rectangles',()=>{
 expect(analysePdfLayout([],viewport).blocks).toEqual([])
 const result=analysePdfLayout([item('Rotated',30,80)],{width:800,height:600,transform:[0,1,1,0,0,0]})
 expect(result.blocks[0]?.rect.every(n=>Number.isFinite(n)&&n>=0&&n<=1)).toBe(true)
})
