import {it,expect} from 'vitest'
import {fitTranslation} from '../../src/protocol/pdf-translation-layout.js'
it('fits measured bilingual glyphs, preserves explicit lines and signals unavoidable overflow',()=>{
 const measure=(text:string,size:number)=>[...text].reduce((n,char)=>n+size*(char.charCodeAt(0)>127?1:.5),0)
 expect(fitTranslation('根系 root',200,30,12,measure)).toEqual({size:12,overflow:false})
 expect(fitTranslation('根系 root'.repeat(30),50,15,12,measure)).toEqual({size:8,overflow:true})
 expect(fitTranslation('a\nb\nc',200,20,12,measure).overflow).toBe(true)
})
