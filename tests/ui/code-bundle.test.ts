import { it, expect } from 'vitest'
import JSZip from 'jszip'
import { scriptBundle } from '../../src/ui/code-bundle.js'
import type { Cell } from '../../src/protocol/notebook-cells.js'

it('includes only matching executions and plots in order, excluding unrelated outputs and paths', async () => {
  const text = 'import pandas\nprint(42)'
  const doc = { id:'current', language:'python', text, path:'/private/sensitive.py' }
  const run = {id:'current', snapshot:text, code:'print(42)', selection:true, firstLine:2, language:'python' as const, cellId:'a', at:123}
  const cell = { id:'a', n:1, language:'python', code:run.code, status:'ok', outputs:[
    {output:{kind:'stream',text:'secret'}},
    {output:{kind:'display',mediaType:'image/png',data:'YWJj'}},
  ] } as unknown as Cell
  const data = await scriptBundle(doc, [
    {...run,id:'other'}, {...run,snapshot:'old'}, {...run,cellId:'b',at:456}, run,
  ],[cell,{...cell,id:'b',n:2,outputs:[]},{...cell,id:'other'}])
  const files = await JSZip.loadAsync(data)
  const json = await files.file('manifest.json')!.async('string')
  expect(json).not.toMatch(/private|secret|sensitive/)
  const manifest = JSON.parse(json)
  expect(manifest.executions.map((e:{number:number})=>e.number)).toEqual([1,2])
  expect(manifest.dependencies).toEqual(['pandas'])
  expect(await files.file('script.py')!.async('string')).toBe(text)
  expect(await files.file(manifest.executions[0].plots[0])!.async('string')).toBe('abc')
  expect(await files.file(manifest.executions[0].source)!.async('string')).toBe(run.code)
})

import { checkedInputPaths } from '../../src/ui/code-bundle.js'
it('rejects unsafe, ambiguous, reserved and oversized project inputs before reading them', () => {
  const file = new File(['x'],'data.csv')
  for (const path of ['../x','folder/.env','/etc/a','D:/temp','runs/a','SCRIPT.R','a\\b','a\nb','a/b/'])
    expect(()=>checkedInputPaths([{path,file}])).toThrow()
  expect(()=>checkedInputPaths([{path:'data/a',file},{path:'Data/A',file}])).toThrow()
  expect(()=>checkedInputPaths([{path:'data',file},{path:'data/a',file}])).toThrow()
  expect(()=>checkedInputPaths([{path:'data.csv',file:{size:70_000_000} as File}])).toThrow()
  expect(checkedInputPaths([{path:'数据/样方.csv',file}])).toEqual(['数据/样方.csv'])
})

it('records only explicitly requested execution outputs and distinguishes reproduction from replay',async()=>{
 const doc={id:'x',language:'python',text:'print(42)'}
 const cell={id:'c',language:'python',languageKnown:true,code:doc.text,n:2,status:'ok',who:'agent',outputs:[
   {output:{kind:'stream',stream:'stdout',text:'42\n'}},
 ]} as Cell
 const run={id:'x',cellId:'c',snapshot:doc.text,code:doc.text,language:'python' as const,selection:false,at:1}
 const project={inputs:[],sessionId:'local',environment:undefined}
 const pack=await JSZip.loadAsync(await scriptBundle(doc,[run],[cell],{...project,recordOutputs:true}))
 const path='runs/001/record.json'
 expect(JSON.parse(await pack.file(path)!.async('string'))).toMatchObject({independentVerification:'not_run',environment:null,outputs:[{text:'42\n'}]})
 expect(await pack.file('SHA256SUMS')!.async('string')).toContain(path)
 expect((await JSZip.loadAsync(await scriptBundle(doc,[run],[cell],project))).file(path)).toBeNull()
})

it("assembles offline evidence without interpreting raw text or exporting partial or formula tables",async()=>{
 const doc={id:'x',language:'python',text:'print(42)'}
 const make=(text:string)=>({output:{kind:'stream',stream:'stdout',text}})
 const rows="site,temp\na,-2.5\nb,3"
 const cell={id:'c',language:'python',languageKnown:true,code:doc.text,n:2,status:'ok',who:'agent',outputs:[
   make(rows),make('a,b\n1,=1+1'),make('<script>alert(1)</script>'),
   {output:{...make(rows).output,truncated:{originalBytes:100,keptBytes:10}}},
   {output:{kind:'display',mediaType:'image/png',data:'YWJj'}}
 ]} as unknown as Cell
 const run={id:'x',cellId:'c',snapshot:doc.text,code:doc.text,language:'python' as const,selection:false,at:1}
 const pack=await JSZip.loadAsync(await scriptBundle(doc,[run],[cell],{inputs:[],sessionId:'s',environment:undefined,recordOutputs:true}))
 const html=await pack.file('report.html')!.async('string')
 expect(html).toContain('未独立重跑')
 expect(html).toContain('已截断')
 expect(html).toContain('&lt;script&gt;')
 expect(html).not.toContain('<script>')
 expect(html).toContain('runs/001/dawn-plot-1.png')
 expect(pack.file(/\.csv$/)).toHaveLength(1)
 expect(await pack.file('runs/001/table-1.csv')!.async('string')).toBe(rows)
 expect(await pack.file('SHA256SUMS')!.async('string')).toContain('report.html')
 expect(()=>checkedInputPaths([{path:'REPORT.HTML',file:new File(['x'],'data')}])).toThrow()
})
