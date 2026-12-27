import { expect, it } from 'vitest'
import type { StudyPaper } from '../../src/ui/study/types.js'
import {
  assess, bindClaim, cellKey, createLedger, effectiveJudgment, evidenceState, extractSource,
  locate, parseFields, rowsFor, updateCell, visibleSources, type Evidence
} from '../../src/ui/study/synthesis-model.js'
import { exportTables, safeCsv, reviewMarkdown } from '../../src/ui/study/synthesis-export.js'

const paper:StudyPaper = {
 id:'p1', title:'草地调查', authors:'J', year:'2024', doi:'10/test', tags:[], hasPdf:true,
 createdAt:1, modified:1, abstract:'抽样单位是样地', pages:[
  {page:1,text:'A positive control',origin:'native'},
  {page:2,text:'Effect = −0.15, p < 0.05.\nThree plots.',origin:'ocr'}]
}
const fields = [{id:'effect',name:'效应',hint:'原文单位'}]
const key = cellKey('p1','effect')
const source=extractSource(paper)
const proposals = parseFields('{"fields":{"F1":{"value":"−0.15","excerpt":"Effect = −0.15","page":2}}}',fields,source)
const candidate = proposals[0]!.evidence
const verified: Evidence = {...candidate, status:'verified'}

it('keeps scientific operators, superscripts, decimal points and signed numbers intact',()=>{
 expect(locate(source,'Effect = −0.15')).toBe(2)
 expect(locate(source,'0.15')).toBeUndefined()
 expect(locate(source,'Effect = 0.15')).toBeUndefined()
 expect(locate(source,'p > 0.05')).toBeUndefined()
 expect(locate(source,'p < 0.05')).toBe(2)
 expect(locate(source,'p < 0.05',1)).toBeUndefined()
 expect(locate(extractSource({...paper,pages:[{page:1,text:'m² = 1.25',origin:'native'}]}),'m2 = 1.25')).toBeUndefined()
})
it('distinguishes abstract-only, missing input and bounded extracts',()=>{
 expect(extractSource({...paper,pages:[]}).pages[0]?.page).toBe(0)
 expect(extractSource({...paper,pages:[],abstract:''}).pages).toEqual([])
 const partial=extractSource(paper,12)
 expect(partial.truncated).toBe(true)
 expect(locate(partial,'Three plots.')).toBeUndefined()
})
it('never auto-confirms a field, fabricates a quote or silently accepts a malformed reply',()=>{
 expect(candidate.status).toBe('candidate')
 expect(candidate.page).toBe(2)
 expect(candidate.origin).toBe('ocr')
 const wrong=parseFields('{"F1":{"value":0.15,"excerpt":"Effect = 0.15","page":2}}',fields,source)[0]!.evidence
 expect(wrong.value).toBe('0.15')
 expect(wrong.quote).toBe('')
 expect(wrong.status).toBe('candidate')
 expect(parseFields('{"eff":3}',fields,source)).toEqual([])
 expect(()=>parseFields('no',fields,source)).toThrow()
})
it('keeps unselected papers and repeated comparisons separate when adding papers',()=>{
 const ledger=createLedger()
 ledger.rows.push({id:'second',paperId:'p1',label:'复测'})
 expect(rowsFor(ledger,[paper]).map(row=>row.id)).toEqual(['p1','second'])
 expect(rowsFor(ledger,[{...paper,id:'p2'}]).map(row=>row.id)).toEqual(['p2'])
})
it('invalidates judgments after a change in the cited page, claim, or interpretation only',()=>{
 const ledger=createLedger()
 ledger.fields=fields
 const updated=updateCell(ledger,key,verified)
 const sources=visibleSources(updated,[paper])
 const source=sources.get(key)!
 expect(source.state).toBe('verified')
 const claim=bindClaim('效应下降',[key])
 const checked=assess(claim,source,'supports','适用于本次试验')
 const link=checked.links[0]!
 expect(effectiveJudgment(checked,link,source)).toBe('supports')
 expect(effectiveJudgment({...checked,text:'所有研究都下降'},link,source)).toBe('pending')
 const unrelated={...paper,pages:[{page:1,origin:'native' as const,text:'Changed'},paper.pages[1]!]}
 expect(evidenceState(verified,unrelated)).toBe('verified')
 const changed={...paper,pages:paper.pages.map(p=>p.page===2?{...p,text:p.text+' Correction'}:p)}
 expect(evidenceState(verified,changed)).toBe('stale')
 expect(effectiveJudgment(checked,link,visibleSources(updated,[changed]).get(key))).toBe('pending')
 expect(effectiveJudgment(checked,link,visibleSources(updateCell(updated,key,{...verified,value:'-2'}),[paper]).get(key))).toBe('pending')
 expect(effectiveJudgment(checked,link,undefined)).toBe('pending')
})
it('does not mix hidden or unreviewed values into analysis or reveal hidden sources on scoped export',()=>{
 const ledger=createLedger()
 ledger.fields=fields
 const edited=updateCell(ledger,key,candidate)
 expect(exportTables(edited,[paper]).confirmed).toHaveLength(1)
 const confirmed=updateCell(edited,key,verified)
 expect(exportTables(confirmed,[paper]).confirmed).toHaveLength(2)
 expect(exportTables(confirmed,[]).evidence).toHaveLength(1)
 expect(reviewMarkdown(confirmed,[])).not.toContain(paper.title)
 expect(safeCsv([['=HYPERLINK("test")','+cmd','-1.25',' \t@x']])).toContain("'=HYPERLINK")
 expect(safeCsv([['=HYPERLINK("test")','+cmd','-1.25',' \t@x']])).toContain('"-1.25"')
})

it('writes all three Excel sheets and preserves literal strings such as a formula-like title',async()=>{
 const {exportWorkbook}=await import('../../src/ui/study/synthesis-export.js')
 const {default:Excel}=await import('exceljs')
 const ledger=createLedger()
 ledger.fields=fields
 const blob=await exportWorkbook(updateCell(ledger,key,verified),[{...paper,title:'=1+1'}])
 const data=await new Promise<ArrayBuffer>((resolve,reject)=>{
   const reader=new FileReader()
   reader.onerror=()=>reject(reader.error)
   reader.onload=()=>resolve(reader.result as ArrayBuffer)
   reader.readAsArrayBuffer(blob)
 })
 const workbook=new Excel.Workbook()
 await workbook.xlsx.load(data)
 expect(workbook.worksheets.map(s=>s.name)).toEqual(['文献清单','逐项证据','差异对照'])
 expect(workbook.getWorksheet('文献清单')!.getCell('B2').value).toBe('=1+1')
 expect(workbook.getWorksheet('逐项证据')!.getCell('K2').value).toBe('Effect = −0.15')
 expect(workbook.getWorksheet('差异对照')!.getCell('E2').value).toBe('−0.15')
})

it('exports a script-free offline review with only selected sources and valid internal anchors',async()=>{
  const {offlineReport}=await import('../../src/ui/study/synthesis-offline.js')
  const attack='"><img src=https://invalid.test onerror=alert(1)><script>boom</script>'
  const doc={...paper,title:attack,authors:'X & Y',abstract:'secret abstract'}
  const ledger=updateCell(createLedger(),key,{...verified,note:'private note'})
  ledger.question=attack
  ledger.fields=fields
  ledger.sections[0]!.claims=[bindClaim(attack,[key])]
  const html=offlineReport(ledger,[doc],{review:true,comparison:false,evidence:false})
  const parsed=new DOMParser().parseFromString(html,'text/html')
  expect(parsed.querySelectorAll('script,img,object,iframe,embed,link,[src],[onerror]')).toHaveLength(0)
  expect(parsed.querySelector('h1')?.textContent).toBe(attack)
  expect(parsed.querySelector('blockquote')?.textContent).toBe(verified.quote)
  expect(parsed.querySelector('article#P1')?.textContent).toContain('X & Y')
  expect(parsed.body.textContent).toContain('待核')
  expect(parsed.body.textContent).not.toContain('secret abstract')
  expect(parsed.body.textContent).not.toContain('private note')
  expect(parsed.querySelector('table')).toBeNull()
  for(const link of parsed.querySelectorAll('a')){
    const target=link.getAttribute('href')!
    expect(target).toMatch(/^#[a-zA-Z0-9]+$/)
    expect(parsed.querySelector(target)).not.toBeNull()
  }
  const table=offlineReport(ledger,[doc],{review:false,comparison:true,evidence:false})
  expect(table).toContain('<table>')
  expect(table).not.toContain('id="review"')
  expect(table).toContain(verified.quote)
  const hidden=offlineReport(ledger,[],{review:true,comparison:true,evidence:true})
  expect(hidden).not.toContain(verified.quote)
  expect(hidden).toContain('来源不在本次范围内')
})
