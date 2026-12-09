import {it,expect} from 'vitest'
import {pdfPassages,hasOcrText} from '../../src/protocol/pdf-passages.js'
import type {PdfLayoutBlock} from '../../src/protocol/pdf-layout.js'
const native:PdfLayoutBlock[]=[{id:'page',kind:'paragraph',text:'1',fontSize:10,rect:[.5,.97,.51,.99]}]
it('includes scanned body text even when the PDF has a native page number',()=>{
 const rows=pdfPassages(1,native,{engine:'system',lines:[{text:'Warming reduced bacterial diversity.',rect:[.1,.2,.9,.4],confidence:.95}]})
 expect(rows[0]).toMatchObject({textOrigin:'ocr',text:'Warming reduced bacterial diversity.'})
})
it('does not hide native text or count an empty OCR result as a recognized scan',()=>{
 for(const lines of [[],[{text:'  ',rect:[.1,.2,.9,.4] as [number,number,number,number],confidence:null}]]){const ocr={engine:'system' as const,lines};expect(hasOcrText(ocr)).toBe(false);expect(pdfPassages(1,native,ocr)[0]?.text).toBe('1')}
 expect(pdfPassages(1,[],{engine:'system',lines:[]})).toEqual([])
})
