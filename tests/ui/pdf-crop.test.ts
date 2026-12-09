import {expect,it} from 'vitest'
import {cropPixels,normalisePdfRegion} from '../../src/ui/pdf-crop.js'
import {PdfLocationSchema,pdfReferenceUrl} from '../../src/protocol/pdf-reading.js'
it('clips reverse drags and maps CSS coordinates to backing pixels',()=>{
 expect(normalisePdfRegion([.9,.8],[-.1,.1])).toEqual([0,.1,.9,.8])
 expect(cropPixels([.1,.2,.6,.7],2000,3000)).toEqual({x:200,y:600,width:1000,height:1500})
 expect(()=>normalisePdfRegion([.5,.5],[.5,.8])).toThrow()
})
it('roundtrips image regions without inventing an original quotation',()=>{
 const source={scope:'local:/work',path:'/work/a.pdf',fingerprint:'a'.repeat(64),page:3,region:[.1,.2,.6,.7]}
 const parsed=PdfLocationSchema.parse(source);expect(parsed).not.toHaveProperty('quote');expect(parsed.region).toEqual(source.region)
 expect(decodeURIComponent(pdfReferenceUrl(parsed))).toContain('region')
})
it('keeps region references distinct from text quotations when formatting model input',async()=>{
 const {formatSelectionQuotes}=await import('../../src/protocol/selection-quotes.js')
 const {parsePdfReference}=await import('../../src/ui/pdf-reading-model.js')
 const pdf=PdfLocationSchema.parse({scope:'local:/work',path:'/work/a.pdf',fingerprint:'a'.repeat(64),page:3,region:[.1,.2,.6,.7]})
 const formatted=formatSelectionQuotes([{id:'00000000-0000-4000-8000-000000000001',text:'Figure region screenshot',source:{kind:'pdf',label:'paper figure',pdf}}],'Explain it')
 const url=formatted.match(/\]\((#dawn-pdf=[^\s)]+)\)/)![1]!
 expect(parsePdfReference(url)).toEqual(pdf);expect(parsePdfReference(url)).not.toHaveProperty('quote')
})
