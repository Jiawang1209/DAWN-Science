import type { TranscriptItem } from '../protocol/events.js'
type Turn=Extract<TranscriptItem,{type:'turn'}>
type Tool=Extract<TranscriptItem,{type:'tool'}>
export type ProcessEntry={kind:'tool';item:Tool}|{kind:'thought';id:string;turnId:string;text:string;active:boolean}
export interface ResponseProcess {
  turnId:string;beforeIndex:number;itemIds:string[];thinkingTurnIds:string[];agentTurnIds:string[]
  entries:ProcessEntry[];provider?:string|undefined;model?:string|undefined;complete:boolean;steps:number;failed:number
}
/** Pure presentation grouping. Outcomes and interactive cards stay in the outer transcript. */
export function responseProcesses(items:readonly TranscriptItem[]):ResponseProcess[]{
  const result:ResponseProcess[]=[]
  const indices=new Map(items.map((item,index)=>[item,index]))
  const positionOf=(item:TranscriptItem)=>indices.get(item)!
  let start=0,key='history'
  const collect=(end:number)=>{
    const slice=items.slice(start,end)
    const turns=slice.filter((x):x is Turn=>x.type==='turn'&&x.who==='agent')
    const tools=slice.filter((x):x is Tool=>x.type==='tool')
    if(!turns.length&&!tools.length)return
    const selected=slice.filter(x=>x.type==='tool'||x.type==='turn'&&x.who==='agent')
    const beforeIndex=positionOf(selected[0]!)
    const pending:{position:number;order:number;entry:ProcessEntry}[]=[]
    for(const tool of tools)pending.push({position:positionOf(tool),order:1,entry:{kind:'tool',item:tool}})
    for(const turn of turns){
      if(!turn.thinking)continue
      const fragments=turn.thinkingSegments?.length?turn.thinkingSegments:[{text:turn.thinking}]
      fragments.forEach((fragment,index)=>{
        const anchor=fragment.afterToolCallId?tools.find(t=>t.id===fragment.afterToolCallId):undefined
        // A missing anchor in trimmed history stays at its recorded turn; never invent an earlier action.
        const position=anchor?positionOf(anchor)+0.5:turn.thinkingSegments&&!fragment.afterToolCallId?beforeIndex-0.5:positionOf(turn)
        pending.push({position,order:index+2,entry:{kind:'thought',id:`${turn.id}:${index}`,turnId:turn.id,text:fragment.text,active:!turn.final&&Boolean(turn.thinkingActive??(!turn.text&&turn.thinkingMs===undefined))&&index===fragments.length-1}})
      })
    }
    const last=turns.at(-1)
    result.push({turnId:key,beforeIndex,itemIds:tools.map(t=>t.id),thinkingTurnIds:turns.filter(t=>t.thinking).map(t=>t.id),agentTurnIds:turns.map(t=>t.id),
      entries:pending.sort((a,b)=>a.position-b.position||a.order-b.order).map(x=>x.entry),provider:turns[0]?.by,model:turns[0]?.model,
      complete:end<items.length||Boolean(last?.final&&!last.thinkingActive&&!tools.some(t=>t.status==='running')),
      steps:tools.length,failed:tools.filter(t=>t.status==='error'&&!t.interrupted).length})
  }
  for(let i=0;i<items.length;i++){const item=items[i]!;if(item.type==='turn'&&item.who==='user'){collect(i);start=i+1;key=item.id}}
  collect(items.length)
  return result
}

/** Sum only known tool intervals. Missing terminal timestamps must not keep ticking. */
export function processToolDuration(process:ResponseProcess,now:number):number|undefined{
  const tools=process.entries.filter(x=>x.kind==='tool').map(x=>x.item)
  if(!tools.length)return undefined
  let total=0
  for(const tool of tools){
    const end=tool.status==='running'?now:tool.endedAt
    if(tool.startedAt===undefined||end===undefined||end<tool.startedAt)return undefined
    total+=end-tool.startedAt
  }
  return total
}
