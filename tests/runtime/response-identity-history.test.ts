import { expect,it } from 'vitest'
import { 消息转历史 } from '../../src/runtime/history.js'
import { 还原成条目 } from '../../src/workbench/restored-items.js'
it('restores the recorded model identity rather than applying the current selected model to history',()=>{
  const history=消息转历史([{role:'assistant',provider:'deepseek',model:'deepseek-flash',content:[{type:'text',text:'old answer'}]}] as never)
  expect(history[0]).toMatchObject({provider:'deepseek',model:'deepseek-flash'})
  expect(还原成条目(history[0]!,0)).toMatchObject({by:'deepseek',model:'deepseek-flash'})
})
