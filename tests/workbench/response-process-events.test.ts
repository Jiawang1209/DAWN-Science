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

it('records elapsed boundaries on the exact user turn, including handoff and final idle', () => {
  let now=1000
  const h=new SessionTranscripts({terminalMaxChars:1000,now:()=>now});h.track('s','native')
  h.userTurn('s','first')
  expect(h.subscribe('s').items[0]).toMatchObject({responseTiming:{startedAt:1000}})
  h.ingest('s',{kind:'thinking',sessionId:'s',delta:'考虑一下'})
  now=2000
  h.ingest('s',{kind:'turn_end',sessionId:'s'})
  expect(h.subscribe('s').items[0]).not.toHaveProperty('responseTiming.endedAt')
  now=3000
  h.userTurn('s','second')
  expect(h.subscribe('s').items[0]).toMatchObject({responseTiming:{startedAt:1000,endedAt:3000}})
  now=5000
  h.ingest('s',{kind:'idle',sessionId:'s'})
  now=8000
  h.ingest('s',{kind:'idle',sessionId:'s'})
  expect(h.subscribe('s').items.find(x=>x.type==='turn'&&x.who==='user'&&x.text==='second')).toMatchObject({responseTiming:{startedAt:3000,endedAt:5000}})
})

it('commits prose sent before a tool as progress while leaving the actual response as an answer', () => {
  const h=new SessionTranscripts({terminalMaxChars:1000});h.track('s','native')
  h.userTurn('s','check')
  h.ingest('s',{kind:'output',sessionId:'s',data:'接下来核对输入。'})
  h.ingest('s',{kind:'tool_start',sessionId:'s',toolCallId:'read',toolName:'read',input:{path:'samples.csv'}})
  h.ingest('s',{kind:'tool_end',sessionId:'s',toolCallId:'read',toolName:'read',isError:false,text:'ok',truncated:false,bytes:2})
  h.ingest('s',{kind:'output',sessionId:'s',data:'已核对完毕。'})
  h.ingest('s',{kind:'idle',sessionId:'s'})
  const turns=h.subscribe('s').items.filter(x=>x.type==='turn'&&x.who==='agent')
  expect(turns).toHaveLength(2)
  expect(turns[0]).toMatchObject({text:'接下来核对输入。',progress:true,final:true})
  expect(turns[1]).toMatchObject({text:'已核对完毕。',final:true})
  expect(turns[1]).not.toHaveProperty('progress')
})

it('keeps restored reasoning with its own user turn when a new response thinks', () => {
  const h=new SessionTranscripts({terminalMaxChars:1000});h.track('s','native')
  h.restore('s',[
    {type:'turn',id:'r0',who:'user',text:'previous question',final:true},
    {type:'turn',id:'r1',who:'agent',text:'',thinking:'previous reasoning',final:true},
  ])
  h.userTurn('s','new question')
  h.ingest('s',{kind:'thinking',sessionId:'s',delta:'new reasoning'})
  const items=h.subscribe('s').items
  expect(items.find(item=>item.id==='r1')).toMatchObject({thinking:'previous reasoning'})
  expect(items.at(-1)).toMatchObject({thinking:'new reasoning'})
})
