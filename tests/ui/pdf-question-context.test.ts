import {afterEach,expect,it,vi} from 'vitest'
import {quotePdf} from '../../src/ui/pdf-reading-context.js'
import {resetSelectionQuotes} from '../../src/ui/state/selection-quotes.js'
import type {WorkbenchClient} from '../../src/ui/client.js'
afterEach(resetSelectionQuotes)
const location={scope:'local:/project',path:'/project/study.pdf',fingerprint:'a'.repeat(64),page:2}
function context(){return{client:{} as WorkbenchClient,scope:location.scope,root:'/project',sessionId:'session-a',onMainAsk:vi.fn(async()=>{}),onSideAsk:vi.fn(async()=>{})}}
it('hands the exact selected source and question to the existing main AI conversation',async()=>{
 const target=context()
 await quotePdf(target,location,'p < 0.05',false,'解释这个结果')
 expect(target.onMainAsk).toHaveBeenCalledWith(expect.objectContaining({text:'p < 0.05',source:expect.objectContaining({sessionId:'session-a',pdf:{...location,quote:'p < 0.05'}})}),'解释这个结果')
 expect(target.onSideAsk).not.toHaveBeenCalled()
})
it('passes the question to the side handler and rejects sources from another workspace',async()=>{
 const target=context()
 await quotePdf(target,location,'effect = -1.25',true,'如何解读？')
 expect(target.onSideAsk).toHaveBeenCalledWith(expect.objectContaining({text:'effect = -1.25'}),'如何解读？')
 await expect(quotePdf(target,{...location,scope:'local:/other'},'wrong source',false,'问题')).rejects.toThrow('工作区')
 expect(target.onMainAsk).not.toHaveBeenCalled()
})
it('rejects an expired selection intent before changing any draft',async()=>{
 const target=context();await expect(quotePdf(target,location,'old source',true,'question',undefined,()=>false)).rejects.toThrow('重新选择')
 expect(target.onSideAsk).not.toHaveBeenCalled();expect(target.onMainAsk).not.toHaveBeenCalled()
})
it('shows a library and paper title while preserving the exact cached PDF identity',async()=>{
 const target=context(),cached={...location,path:'/project/.dawn/reading-library/paper/'+location.fingerprint+'.pdf'};await quotePdf(target,cached,'Exact source text',false,undefined,undefined,undefined,'Plant library · Root growth');expect(target.onMainAsk).toHaveBeenCalledWith(expect.objectContaining({source:expect.objectContaining({label:'Plant library · Root growth · p.2',pdf:{...cached,quote:'Exact source text'}})}),undefined)
})
