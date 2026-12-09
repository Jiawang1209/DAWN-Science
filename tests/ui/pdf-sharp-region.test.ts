import {expect,it} from 'vitest'
import {sharpPdfRegion,reserveSharpPdf,releaseSharpPdf} from '../../src/ui/pdf-sharp-region.js'
it('clips magnified pages to the visible viewport and caps actual raster pixels',()=>{
 const region=sharpPdfRegion({left:-500,top:-1000,width:2000,height:2500},{left:0,top:0,width:400,height:600},2)!
 expect(region).toMatchObject({x:500,y:1000,width:400,height:600,pixelsX:800,pixelsY:1200})
 const large=sharpPdfRegion({left:0,top:0,width:6000,height:4000},{left:0,top:0,width:5120,height:2880},2)!
 expect(large.pixelsX*large.pixelsY).toBeLessThanOrEqual(2_000_000)
 expect(sharpPdfRegion({left:0,top:2000,width:1000,height:1000},{left:0,top:0,width:400,height:600},2)).toBeUndefined()
})
it('allows at most two sharp regions per document and releases a closed view',()=>{
 const doc={};expect(reserveSharpPdf(doc,'a')).toBe(true);expect(reserveSharpPdf(doc,'b')).toBe(true);expect(reserveSharpPdf(doc,'c')).toBe(false)
 releaseSharpPdf(doc,'a');expect(reserveSharpPdf(doc,'c')).toBe(true);releaseSharpPdf(doc,'b');releaseSharpPdf(doc,'c')
})
