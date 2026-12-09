import { useEffect, useId, useState, type ReactNode } from 'react'
import type { TranscriptItem } from '../protocol/events.js'
import { processToolDuration, type ResponseProcess } from './response-process.js'
import { BrainCircuitIcon } from './brain-circuit.js'
import { ServiceMark } from './service-mark.js'
import { Button } from './primitives.js'
import { formatDuration } from './format.js'
import { t, tf } from './i18n/index.js'

export function ResponseIdentity({provider,label,model}:{provider?:string|undefined;label:string;model?:string|undefined}){
  return <div className="response-identity"><ServiceMark provider={provider} label={label}/><span className="response-provider">{label}</span>{model?<span className="response-model">{model}</span>:null}</div>
}
function toolAction(name:string):string{
  switch(name){
    case 'bash':return t("运行命令")
    case 'read':case 'read_file':return t("读取文件")
    case 'write':case 'write_file':return t("写入文件")
    case 'edit':return t("编辑文件")
    case 'grep':return t("搜索内容")
    case 'find':return t("查找文件")
    case 'ls':return t("查看目录")
    case 'run_code':return t("运行代码")
    default:return tf("调用 {0}",name)
  }
}

export function ResponseProcessView({process,open,onToggle,renderTool}:{process:ResponseProcess;open:boolean;onToggle:()=>void;renderTool:(item:Extract<TranscriptItem,{type:'tool'}>)=>ReactNode}){
  const bodyId=useId()
  const thinking=process.entries.some(x=>x.kind==='thought'&&x.active)
  const tools=process.entries.filter(x=>x.kind==='tool')
  const running=tools.findLast(x=>x.item.status==='running')
  // Tick only this small header, including when its details are closed.
  const ticking=tools.some(x=>x.item.status==='running'&&x.item.startedAt!==undefined)
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    if(!ticking)return
    setNow(Date.now())
    const timer=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[ticking])
  if(!process.entries.length)return null
  const active=thinking||Boolean(running)
  const stopped=!active&&tools.at(-1)?.item.interrupted
  const label=thinking?t("正在思考"):running?t("正在执行"):stopped?t("已停止"):process.failed?t("执行遇到问题"):process.complete?t("已完成"):t("正在处理")
  const duration=processToolDuration(process,now)
  const hasMeta=process.steps>0||duration!==undefined||process.failed>0
  return <div className="response-process" data-complete={String(process.complete)}>
    <Button variant="ghost" size="inline" className="response-process-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
      <BrainCircuitIcon active={active}/>
      <span className="response-process-summary">
        <span className="response-process-heading"><span className="response-process-title">{label}{running&&!thinking?` · ${toolAction(running.item.name)}`:null}</span><span className={`caret${open?' open':''}`} aria-hidden="true">›</span></span>
        {hasMeta?<span className="response-process-status">
          {process.steps>0?<span>{tf("{0} 次工具调用",process.steps)}</span>:null}
          {duration!==undefined?<span>{tf("工具用时 {0}",formatDuration(duration))}</span>:null}
          {process.failed>0?<span className="response-process-failed">{tf("· {0} 条失败",process.failed)}</span>:null}
        </span>:null}
      </span>
    </Button>
    <div id={bodyId} hidden={!open}>
      {open?<div className="response-process-body">{process.entries.map(entry=>entry.kind==='tool'?<div className="response-process-entry" key={entry.item.id}>{renderTool(entry.item)}</div>:<details key={entry.id} className="response-thought" data-thought-id={entry.id} data-source-turn-id={entry.turnId} open={entry.active||undefined}><summary>{t("思考内容")}</summary><div className="response-thought-text">{entry.text}</div></details>)}</div>:null}
    </div>
  </div>
}
