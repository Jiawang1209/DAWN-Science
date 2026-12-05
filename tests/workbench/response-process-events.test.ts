import { expect, it } from 'vitest'
import { SessionTranscripts } from '../../src/workbench/events.js'

it('preserves ordered thinking fragments and the model that produced the reply', () => {
  let now=1000
  const h=new SessionTranscripts({terminalMaxChars:1000,now:()=>now});h.track('s','native')
  h.userTurn('s','check')
  h.setModelIdentity('s','deepseek','deepseek-flash')
  h.ingest('s',{kind:'thinking',sessionId:'s',delta:'先检查。'})
  now=2000
  h.ingest('s',{kind:'tool_start',sessionId:'s',toolCallId:'tool1',toolName:'bash',input:{}})
  h.ingest('s',{kind:'tool_end',sessionId:'s',toolCallId:'tool1',toolName:'bash',isError:false,text:'ok',truncated:false,bytes:2})
  h.ingest('s',{kind:'turn_end',sessionId:'s'})
  now=3000
  h.ingest('s',{kind:'thinking',sessionId:'s',delta:'再整理'})
  h.ingest('s',{kind:'thinking',sessionId:'s',delta:'结果。'})
  now=5000
  h.ingest('s',{kind:'output',sessionId:'s',data:'完成'})
  h.ingest('s',{kind:'turn_end',sessionId:'s'})
  const turns=h.subscribe('s').items.filter(x=>x.type==='turn'&&x.who==='agent')
  expect(turns).toHaveLength(1)
  expect(turns[0]).toMatchObject({by:'deepseek',model:'deepseek-flash',thinkingMs:3000,thinkingActive:false,thinkingSegments:[{text:'先检查。'},{text:'再整理结果。',afterToolCallId:'tool1'}]})
  h.userTurn('s','next')
  h.ingest('s',{kind:'model',sessionId:'s',provider:'openai',model:'gpt-next'})
  h.ingest('s',{kind:'output',sessionId:'s',data:'新回答'})
  expect(h.subscribe('s').items.find(x=>x.id===turns[0]!.id)).toMatchObject({by:'deepseek',model:'deepseek-flash'})
})
