import type { Terminal } from '@xterm/xterm'
export interface ThinkingAnchor { id:string; element:HTMLElement; active:boolean }
interface Placement { id:string; col:number; row:number; active:boolean }

/** Coordinates only: icons always come from the local BrainCircuitIcon component. */
export function terminalThinkingDecorations(term:Terminal, update:(anchors:ThinkingAnchor[])=>void){
  const screen=term.element?.querySelector<HTMLElement>('.xterm-screen')
  const anchors=new Map<string,ThinkingAnchor>()
  let placements:Placement[]=[], disposed=false
  const clear=()=>{const had=anchors.size>0;for(const a of anchors.values())a.element.remove();anchors.clear();placements=[];if(had)update([])}
  const layout=()=>{
    if(!screen)return
    if(term.buffer.active.type!=='alternate'){clear();return}
    const bounds=screen.getBoundingClientRect(),cw=(screen.clientWidth||bounds.width)/term.cols,ch=(screen.clientHeight||bounds.height)/term.rows
    for(const p of placements){const a=anchors.get(p.id);if(a)Object.assign(a.element.style,{left:`${p.col*cw}px`,top:`${p.row*ch}px`,width:`${3*cw}px`,height:`${ch}px`})}
  }
  const parser=term.parser.registerOscHandler(777,value=>{
    if(!value.startsWith('dawn-thinking;'))return false
    if(disposed||!screen)return true
    if(term.buffer.active.type!=='alternate'){clear();return true}
    let next:unknown
    try{next=JSON.parse(value.slice('dawn-thinking;'.length))}catch{return true}
    if(!Array.isArray(next)||next.length>100)return true
    const ids=new Set<string>()
    for(const p of next){
      if(!p||typeof p!=='object'||Object.keys(p).length!==4||!Object.keys(p).every(k=>['id','row','col','active'].includes(k))||typeof p.id!=='string'||!p.id||p.id.length>80||ids.has(p.id)||typeof p.active!=='boolean'||!Number.isSafeInteger(p.row)||!Number.isSafeInteger(p.col)||p.row<0||p.row>=term.rows||p.col<0||p.col+3>term.cols)return true
      ids.add(p.id)
    }
    let changed=false
    for(const[id,a]of anchors)if(!ids.has(id)){a.element.remove();anchors.delete(id);changed=true}
    for(const p of next as Placement[]){
      let a=anchors.get(p.id)
      if(!a){const element=document.createElement('span');element.className='terminal-thinking-anchor';screen.append(element);a={id:p.id,element,active:p.active};anchors.set(p.id,a);changed=true}
      else if(a.active!==p.active){a.active=p.active;changed=true}
    }
    placements=next as Placement[];layout();if(changed)update([...anchors.values()].map(a=>({...a})))
    return true
  })
  const listeners=[term.onRender(layout),term.onResize(clear),term.buffer.onBufferChange(()=>{if(term.buffer.active.type!=='alternate')clear()})]
  return()=>{disposed=true;clear();parser.dispose();for(const l of listeners)l.dispose()}
}
