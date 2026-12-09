import {it,expect} from 'vitest'
import {analysePdfLayout,type PdfTextItem} from '../../src/protocol/pdf-layout.js'
import {isPdfFormula} from '../../src/protocol/pdf-formula.js'
import {ocrPassages} from '../../src/protocol/pdf-ocr-layout.js'
import {detectPdfGraphics} from '../../src/protocol/pdf-graphics.js'
const item=(str:string,x:number,y:number,width=150):PdfTextItem=>({str,width,height:10,transform:[10,0,0,10,x,800-y]})
it('only includes full-page raster images when explicitly checking for mixed scanned pages',()=>{
 const steps=[{kind:'transform' as const,values:[600,0,0,800,0,0]},{kind:'image' as const,values:[]}],viewport={width:600,height:800,transform:[1,0,0,-1,0,800]}
 expect(detectPdfGraphics(steps,viewport,[])).toEqual([]);expect(detectPdfGraphics(steps,viewport,[],true)[0]?.rect).toEqual([0,0,1,1])
})
it('does not promote unknown OCR line quality when adjacent lines form one paragraph',()=>{
 const result=ocrPassages(1,{engine:'vision',lines:[{text:'Warming reduced diversity.',rect:[.1,.1,.45,.12],confidence:.99},{text:'Effect was -1.25.',rect:[.1,.125,.45,.145],confidence:null}]})
 expect(result).toHaveLength(1);expect(result[0]?.confidence).toBe(null)
})
it('keeps three columns ordered and isolated equations separate from prose',()=>{const layout=analysePdfLayout([item('First column one',30,100),item('Middle column one',220,100),item('Third column one',410,100),item('First column two',30,114),item('Middle column two',220,114),item('Third column two',410,114),item('σ² = x + y',30,160)],{width:600,height:800,transform:[1,0,0,-1,0,800]});expect(layout.text.indexOf('First column two')).toBeLessThan(layout.text.indexOf('Middle column one'));expect(layout.text.indexOf('Middle column two')).toBeLessThan(layout.text.indexOf('Third column one'));expect(layout.blocks.find(block=>block.text==='σ² = x + y')?.kind).toBe('formula');expect(isPdfFormula('The measured effect = -1.25; p < 0.05')).toBe(false)})
it('uses OCR text with provenance and confidence while protecting isolated equations',()=>{const result=ocrPassages(2,{engine:'system',lines:[{text:'Warming reduced diversity.',rect:[.1,.1,.45,.12],confidence:.93},{text:'σ² = x + y',rect:[.1,.15,.45,.17],confidence:.7}]});expect(result).toHaveLength(1);expect(result[0]).toMatchObject({page:2,textOrigin:'ocr',confidence:.93,text:'Warming reduced diversity.'})})
it('does not merge adjacent vector figures for a single-column caption and finds tables below their caption',()=>{const viewport={width:1000,height:1000,transform:[1,0,0,-1,0,1000]},steps=[{kind:'path' as const,values:[100,400,400,700]},{kind:'path' as const,values:[550,400,900,700]}];const figures=detectPdfGraphics(steps,viewport,[{id:'a',kind:'paragraph',fontSize:10,text:'Figure 1. Left plot',rect:[.1,.64,.7,.67]}]);expect(figures).toHaveLength(1);expect(figures[0]!.rect).toEqual([.1,.3,.4,.6]);const table=detectPdfGraphics(steps,viewport,[{id:'a',kind:'paragraph',fontSize:10,text:'Table 1. Values',rect:[.1,.2,.4,.24]}]);expect(table[0]?.rect).toEqual([.1,.3,.4,.6])})
