import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {createPortal} from 'react-dom'
import type {SelectionQuote} from '../protocol/selection-quotes.js'
import {Button} from './primitives.js'
import {加号描边图标,对话描边图标} from './icons.js'
import {t} from './i18n/index.js'
export type TextSelection={text:string;source:SelectionQuote['source'];rect:{left:number;top:number;width:number;height:number}}
function domSelection(root:HTMLElement,sessionId:string):TextSelection|undefined{
  const s=window.getSelection();if(!s||s.isCollapsed||!s.rangeCount||!s.toString().trim())return
  const range=s.getRangeAt(0),node=range.startContainer,el=node instanceof Element?node:node.parentElement
  if(!el||!root.contains(range.commonAncestorContainer)||el.closest('textarea,input,[contenteditable="true"],button,[role="menu"],.xterm'))return
  const source=el.closest<HTMLElement>('[data-turn-id],[data-item-id],[data-source-turn-id]')
  if(!source||!root.contains(source))return
  const rect=range.getBoundingClientRect()
  return{text:s.toString(),rect,source:{kind:'conversation',sessionId,itemId:source.dataset.sourceTurnId??source.dataset.turnId??source.dataset.itemId!,label:el.closest('.response-thought')?t("思考片段"):el.closest('.tool')?t("执行步骤片段"):t("会话文字片段")}}
}
export function SelectionActions({root,sessionId,selection,onAdd,onSideAsk,addUnavailable}:{
  root:RefObject<HTMLElement|null>;sessionId?:string|undefined;selection?:TextSelection|null|undefined
  onAdd:(quote:SelectionQuote)=>void|Promise<void>;onSideAsk?:((quote:SelectionQuote)=>void|Promise<void>)|undefined;addUnavailable?:string|undefined
}){
  const [selected,setSelected]=useState<TextSelection|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const toolbar=useRef<HTMLDivElement>(null),alive=useRef(true),dismissed=useRef('')
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
  useEffect(()=>{setSelected(selection??null);setError('');dismissed.current=''},[selection,sessionId])
  useEffect(()=>{
    const sync=()=>{
      if(selection!==undefined||toolbar.current?.contains(document.activeElement))return
      const next=root.current&&sessionId?domSelection(root.current,sessionId):undefined
      const signature=next?`${next.source.itemId}:${next.text}`:''
      if(!next){dismissed.current='';setSelected(null)}else if(signature!==dismissed.current){setSelected(next);setError('')}
    }
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&selected){e.preventDefault();e.stopPropagation();dismissed.current=selected?`${selected.source.itemId}:${selected.text}`:'';setSelected(null);setError('')}}
    const close=()=>setSelected(null)
    const reposition=()=>{ if(selection===undefined)sync();else close() }
    document.addEventListener('selectionchange',sync);document.addEventListener('mouseup',sync);document.addEventListener('keyup',sync);document.addEventListener('keydown',key,true)
    window.addEventListener('resize',reposition);window.addEventListener('scroll',reposition,true)
    return()=>{document.removeEventListener('selectionchange',sync);document.removeEventListener('mouseup',sync);document.removeEventListener('keyup',sync);document.removeEventListener('keydown',key,true);window.removeEventListener('resize',reposition);window.removeEventListener('scroll',reposition,true)}
  },[root,sessionId,selection,selected])
  useLayoutEffect(()=>{
    const bar=toolbar.current
    if(!bar||!selected)return
    // 按实际尺寸避开选区，提示换行和中英文切换时也要留出间距。
    const place=()=>{
      const {left,top,width,height}=selected.rect
      const {width:w,height:h}=bar.getBoundingClientRect()
      const gap=8
      const x=left+(width-w)/2
      const y=top>=h+gap*2?top-h-gap:top+height+gap
      bar.style.left=`${Math.max(gap,Math.min(x,window.innerWidth-w-gap))}px`
      bar.style.top=`${Math.max(gap,Math.min(y,window.innerHeight-h-gap))}px`
    }
    place()
    const observer=new ResizeObserver(place)
    observer.observe(bar)
    return()=>observer.disconnect()
  },[selected])
  if(!selected)return null
  const act=async(callback:((q:SelectionQuote)=>void|Promise<void>)|undefined)=>{
    if(!callback||busy)return
    setBusy(true);setError('')
    try{
      if(selected.text.length>20000)throw Error(t("选中文字超过 20000 字符，请缩小范围"))
      await callback({id:crypto.randomUUID(),text:selected.text,source:selected.source})
      if(alive.current)setSelected(null)
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:String(e))}
    finally{if(alive.current)setBusy(false)}
  }
  return createPortal(<div ref={toolbar} className="selection-actions" role="toolbar" aria-label={t("选中文字操作")} onMouseDown={e=>e.preventDefault()}>
    <Button variant="ghost" size="sm" disabled={busy||!!addUnavailable} onClick={()=>void act(onAdd)}><加号描边图标 />{t("添加到对话")}</Button>
    <Button variant="ghost" size="sm" disabled={busy||!onSideAsk} onClick={()=>void act(onSideAsk)}><对话描边图标 />{t("在侧边聊天中提问")}</Button>
    {error||addUnavailable?<span className={error?'selection-error':'hint'} role={error?'alert':undefined}>{error||addUnavailable}</span>:null}
  </div>,document.body)
}
