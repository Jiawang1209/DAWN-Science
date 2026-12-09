import {expect,it} from 'vitest'
import {PDFDocument,PDFArray,PDFName,PDFDict} from 'pdf-lib'
import {annotatedPdf,pdfPoint} from '../../src/files/pdf-export.js'
it('maps normalized screen coordinates back through crop and page rotation',()=>{
 expect(pdfPoint([.1,.2],{x:20,y:30,width:400,height:600},0)).toEqual([60,510])
 expect(pdfPoint([.1,.2],{x:20,y:30,width:400,height:600},90)).toEqual([100,90])
 expect(pdfPoint([.1,.2],{x:20,y:30,width:400,height:600},180)).toEqual([380,150])
 expect(pdfPoint([.1,.2],{x:20,y:30,width:400,height:600},270)).toEqual([340,570])
})
it('exports standard annotations with Unicode notes without mutating input bytes',async()=>{
 const source=await PDFDocument.create();source.addPage([480,640]);const bytes=await source.save(),before=Buffer.from(bytes).toString('base64')
 const result=await annotatedPdf(bytes,[{id:'a',page:1,kind:'highlight',quote:'p < 0.05',note:'核对统计方法',rects:[[.1,.2,.6,.25]],createdAt:1}])
 expect(Buffer.from(bytes).toString('base64')).toBe(before)
 const doc=await PDFDocument.load(result),refs=doc.getPage(0).node.lookup(PDFName.of('Annots'),PDFArray),annotation=doc.context.lookup(refs.get(0),PDFDict)
 expect(annotation.get(PDFName.of('Subtype'))?.toString()).toBe('/Highlight')
 expect(annotation.get(PDFName.of('QuadPoints'))).toBeInstanceOf(PDFArray)
 expect((annotation.get(PDFName.of('Contents')) as any).decodeText()).toContain('核对统计方法')
})
