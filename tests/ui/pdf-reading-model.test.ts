import {expect,it} from 'vitest'
import {matchPdfQuote,pageLayout,visiblePages,BoundedCache,pdfReferenceUrl,parsePdfReference} from '../../src/ui/pdf-reading-model.js'
it('normalizes PDF spacing and ligatures while retaining scientific symbols',()=>{
 expect(matchPdfQuote('The efﬁcacy is high.\n p < 0.05','The efficacy is high. p < 0.05').state).toBe('found')
 for(const [actual,quote] of [['p < 0.05','p > 0.05'],['effect = -1.2','effect = 1.2'],['1.25','125']])expect(matchPdfQuote(actual!,quote!).state).toBe('missing')
 expect(matchPdfQuote('Libraries were prepared with ten replicates.','Libraries were prepared with twenty replicates.').state).toBe('partial')
})
it('bounds live pages around mixed page sizes and keeps accurate spacer positions',()=>{
 const layout=pageLayout(300,600,new Map([[1,400],[2,900]]),8)
 expect(layout.offsets.slice(0,4)).toEqual([0,408,1316,1924])
 const range=visiblePages(layout,100_000,700,1)
 expect(range.end-range.start+1).toBeLessThanOrEqual(7)
 expect(range.start).toBeGreaterThan(100)
 expect(visiblePages(layout,0,500,1).start).toBe(0)
})
it('evicts least recently used text and validates versioned PDF references',()=>{
 const cache=new BoundedCache<number,string>(2);cache.set(1,'a');cache.set(2,'b');cache.get(1);cache.set(3,'c')
 expect(cache.get(2)).toBeUndefined();expect(cache.size).toBe(2)
 const location={scope:'local:/project',path:'papers/文章.pdf',fingerprint:'a'.repeat(64),page:3,quote:'p < 0.05'}
 expect(parsePdfReference(pdfReferenceUrl(location))).toEqual(location)
 expect(parsePdfReference('https://example.org')).toBeUndefined()
 expect(parsePdfReference('dawn-pdf:'+encodeURIComponent(JSON.stringify({...location,page:-1})))).toBeUndefined()
})
it('bounds retained text by bytes as well as entry count, including oversized replacements',()=>{
 const cache=new BoundedCache<number,string>(4,8,value=>value.length*2)
 cache.set(1,'ab');cache.set(2,'cd');cache.get(1);cache.set(3,'ef')
 expect(cache.get(2)).toBeUndefined();expect(cache.bytes).toBe(8)
 cache.set(1,'oversized');expect(cache.get(1)).toBeUndefined();expect(cache.bytes).toBeLessThanOrEqual(8)
 cache.clear();expect(cache.bytes).toBe(0)
})
