import type { Terminal } from '@xterm/xterm'
export interface ModelAnchor { id:string; element:HTMLElement; provider:string; model:string }
interface Placement { id:string; col:number; row:number; provider:string; model:string }

/** Coordinates only: icons always come from the local ServiceMark component. */
export function terminalModelDecorations(term:Terminal, update:(anchors:ModelAnchor[])=>void){
  const screen=term.element?.querySelector<HTMLElement>('.xterm-screen')
  const anchors=new Map<string,ModelAnchor>()
  let placements:Placement[]=[], disposed=false
  const clear=()=>{const had=anchors.size>0;for(const a of anchors.values())a.element.remove();anchors.clear();placements=[];if(had)update([])}
  const layout=()=>{
    if(!screen)return
    if(term.buffer.active.type!=='alternate'){clear();return}
    const bounds=screen.getBoundingClientRect(),cw=(screen.clientWidth||bounds.width)/term.cols,ch=(screen.clientHeight||bounds.height)/term.rows
    for(const p of placements){const a=anchors.get(p.id);if(a)Object.assign(a.element.style,{left:`${p.col*cw}px`,top:`${p.row*ch}px`,width:`${3*cw}px`,height:`${ch}px`})}
  }
  const parser=term.parser.registerOscHandler(777,value=>{
    if(!value.startsWith('dawn-model;'))return false
    if(disposed||!screen)return true
    if(term.buffer.active.type!=='alternate'){clear();return true}
    let next:unknown
    try{next=JSON.parse(value.slice('dawn-model;'.length))}catch{return true}
    if(!Array.isArray(next)||next.length>100)return true
    const ids=new Set<string>()
    for(const p of next){
      if(!p||typeof p!=='object'||Object.keys(p).length!==5||!Object.keys(p).every(k=>['id','row','col','provider','model'].includes(k))||typeof p.id!=='string'||!p.id||p.id.length>80||ids.has(p.id)||typeof p.provider!=='string'||p.provider.length>100||typeof p.model!=='string'||p.model.length>200||!Number.isSafeInteger(p.row)||!Number.isSafeInteger(p.col)||p.row<0||p.row>=term.rows||p.col<0||p.col+3>term.cols)return true
      ids.add(p.id)
    }
    let changed=false
    for(const[id,a]of anchors)if(!ids.has(id)){a.element.remove();anchors.delete(id);changed=true}
    for(const p of next as Placement[]){
      let a=anchors.get(p.id)
      if(!a){const element=document.createElement('span');element.className='terminal-model-anchor';screen.append(element);a={id:p.id,element,provider:p.provider,model:p.model};anchors.set(p.id,a);changed=true}
      else if(a.provider!==p.provider||a.model!==p.model){a.provider=p.provider;a.model=p.model;changed=true}
    }
    placements=next as Placement[];layout();if(changed)update([...anchors.values()].map(a=>({...a})))
    return true
  })
  const listeners=[term.onRender(layout),term.onResize(clear),term.buffer.onBufferChange(()=>{if(term.buffer.active.type!=='alternate')clear()})]
  return()=>{disposed=true;clear();parser.dispose();for(const l of listeners)l.dispose()}
}
