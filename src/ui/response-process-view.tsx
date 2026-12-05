import type { ReactNode } from 'react'
import type { TranscriptItem } from '../protocol/events.js'
import type { ResponseProcess } from './response-process.js'
import { BrainCircuitIcon } from './brain-circuit.js'
import { ServiceMark } from './service-mark.js'
import { Button } from './primitives.js'
import { t, tf } from './i18n/index.js'

export function ResponseIdentity({provider,label,model}:{provider?:string|undefined;label:string;model?:string|undefined}){
  return <div className="response-identity"><ServiceMark provider={provider} label={label}/><span className="response-provider">{label}</span>{model?<span className="response-model">{model}</span>:null}</div>
}
export function ResponseProcessView({process,open,onToggle,renderTool}:{process:ResponseProcess;open:boolean;onToggle:()=>void;renderTool:(item:Extract<TranscriptItem,{type:'tool'}>)=>ReactNode}){
  if(!process.entries.length)return null
  const active=process.entries.some(x=>x.kind==='thought'&&x.active)
  const running=process.entries.filter(x=>x.kind==='tool').findLast(x=>x.item.status==='running')
  const label=active?t("正在思考"):running?t("正在执行"):t("思考过程")
  return <div className="response-process" data-complete={String(process.complete)}>
    <Button variant="ghost" size="inline" className="response-process-head" aria-expanded={open} onClick={onToggle}>
      <BrainCircuitIcon active={active}/><span className="response-process-title">{label}</span><span className={`caret${open?' open':''}`} aria-hidden="true">›</span>
      {process.steps?<span className="response-process-status">{running?tf("正在运行 · {0}",running.item.name):tf("已执行 {0} 步",process.steps)}</span>:null}
      {process.failed?<span className="response-process-failed">{tf("· {0} 条失败",process.failed)}</span>:null}
    </Button>
    {open?<div className="response-process-body">{process.entries.map(entry=>entry.kind==='tool'?<div className="response-process-entry" key={entry.item.id}>{renderTool(entry.item)}</div>:<details key={entry.id} className="response-thought" data-thought-id={entry.id} data-source-turn-id={entry.turnId} open={entry.active||undefined}><summary>{t("思考内容")}</summary><div className="response-thought-text">{entry.text}</div></details>)}</div>:null}
  </div>
}
