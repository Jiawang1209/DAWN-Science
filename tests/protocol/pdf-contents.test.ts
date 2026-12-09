import {expect,it} from 'vitest'
import {pdfContents,pdfTextTarget} from '../../src/protocol/pdf-contents.js'
const block=(text:string,y:number)=>({id:String(y),kind:'paragraph' as const,text,rect:[.1,y,.9,y+.03] as [number,number,number,number],fontSize:10})
it('finds caption and numbered references, joins continuation and preserves source pages',()=>{
 const result=pdfContents([{page:2,blocks:[block('Figure 2. Response curves',.2),block('Table 1. Model fits',.4)]},{page:9,blocks:[block('References',.1),block('[1] Smith A. A study.',.2),block('Journal 2024. doi:10.1234/abcd',.25),block('[2] Wang B. Another study.',.3)]}])
 expect(result.figures.map(f=>f.label)).toEqual(['Figure 2','Table 1'])
 expect(result.references).toHaveLength(2);expect(result.references[0]).toMatchObject({number:1,page:9,doi:'10.1234/abcd'})
 expect(result.references[0]!.text).toContain('Journal 2024')
})
it('does not treat every numbered results list as references or invent missing figures',()=>{
 expect(pdfContents([{page:1,blocks:[block('[1] Samples',.1),block('No figure is provided.',.2)]}]).references).toEqual([])
 expect(pdfTextTarget('See Figure 2 and [12].',7)).toEqual({kind:'figure',number:'2'})
 expect(pdfTextTarget('See Figure 2 and [12].',19)).toEqual({kind:'reference',number:'12'})
 expect(pdfTextTarget('p < 0.05',3)).toBeUndefined()
})
