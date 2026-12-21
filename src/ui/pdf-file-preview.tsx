import type {PdfRange} from '../protocol/pdf-range.js'
import {放大预览图标,外部打开图标,下载图标,文件夹描边图标,返回图标} from './icons.js'
import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from 'react'
import {createPortal} from 'react-dom'
import {PdfCanvas} from './pdf-canvas.js'
import {Button} from './primitives.js'
import {PreviewCloseButton} from './preview-close-button.js'
import {t} from './i18n/index.js'

/** Expansion keeps the same reader mounted and the conversation interactive. */
export function PdfFilePreview({path,base64,range,onOpenExternally,onClosePreview,onDownload,onLocate,onDelete,navigation,进废纸篓}:{path:string;base64:string;range?:PdfRange|undefined;onOpenExternally?:((path:string)=>void)|undefined;onClosePreview?:(()=>void)|undefined;onDownload?:((path:string)=>void)|undefined;onLocate?:(()=>void)|undefined;onDelete?:((path:string)=>void)|undefined;navigation?:import("./visual-file-preview.js").PreviewNavigation|undefined;进废纸篓?:boolean|undefined}){
 const host=useRef<HTMLDivElement>(null),[portal]=useState(()=>{const node=document.createElement('div');node.className='pdf-portal-root';return node})
 const expandButton=useRef<HTMLButtonElement>(null),wasExpanded=useRef(false)
 const [expanded,setExpanded]=useState(false),[width,setWidth]=useState(()=>Math.round(Math.max(320,window.innerWidth-300)*.5))
 useLayoutEffect(()=>{(expanded?document.body:host.current)?.append(portal);return()=>portal.remove()},[expanded,portal])
 useEffect(()=>{if(expanded)portal.querySelector<HTMLElement>('.pdf-reader-viewport')?.focus();else if(wasExpanded.current)expandButton.current?.focus();wasExpanded.current=expanded},[expanded,portal])
 const [menu,setMenu]=useState(false),menuRoot=useRef<HTMLDivElement>(null)
 useEffect(()=>{if(!menu)return;const outside=(event:globalThis.PointerEvent)=>{if(!menuRoot.current?.contains(event.target as Node))setMenu(false)};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside)},[menu])
 const available=()=>window.innerWidth-(document.querySelector('main.main')?.getBoundingClientRect().left??0)
 const minimum=()=>Math.min(320,available()*.5)
 const clamp=(value:number)=>Math.max(minimum(),Math.min(available()-Math.min(320,available()*.4),value))
 useLayoutEffect(()=>{
  if(!expanded)return
  const root=document.documentElement,main=document.querySelector('main.main')
  root.classList.add('pdf-reading-open')
  root.style.setProperty('--dawn-pdf-chat-width',`${Math.max(200,window.innerWidth-clamp(width)-(main?.getBoundingClientRect().left??0))}px`)
 })
 useLayoutEffect(()=>{if(!expanded)return;return()=>{document.documentElement.classList.remove('pdf-reading-open');document.documentElement.style.removeProperty('--dawn-pdf-chat-width')}},[expanded])
 useEffect(()=>{const resized=()=>setWidth(value=>clamp(value));window.addEventListener('resize',resized);return()=>window.removeEventListener('resize',resized)},[])
 const resize=(event:PointerEvent<HTMLDivElement>)=>{
  event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId)
  const element=event.currentTarget
  const move=(next:globalThis.PointerEvent)=>setWidth(clamp(window.innerWidth-next.clientX))
  const done=()=>{element.removeEventListener('pointermove',move);element.removeEventListener('pointerup',done);element.removeEventListener('pointercancel',done)}
  element.addEventListener('pointermove',move);element.addEventListener('pointerup',done);element.addEventListener('pointercancel',done)
 }
 return <div ref={host} className="pdf-file-host">{createPortal(<div className={`preview visual-preview pdf-file-preview${expanded?' pdf-reading-expanded':''}`} style={expanded?{width:clamp(width)}:undefined} onKeyDown={event=>{if(event.key==='Escape'&&expanded){event.preventDefault();setExpanded(false)}}}>
  {expanded?<div className="pdf-reading-divider" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t("调整 PDF 阅读宽度")} aria-valuenow={Math.round(clamp(width))} aria-valuemin={Math.round(minimum())} aria-valuemax={Math.round(clamp(Number.POSITIVE_INFINITY))} onPointerDown={resize} onKeyDown={event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();setWidth(value=>clamp(clamp(value)+(event.key==='ArrowLeft'?32:-32)))}}}/>:null}
  <header className="preview-head visual-preview-head">
   {navigation?<Button variant="ghost" size="icon" aria-label={t("回到清单")} onClick={navigation.onBack}><返回图标/></Button>:null}
   <span className="name">{path.split('/').pop()}</span>
   <div className="visual-preview-actions">
    <Button ref={expandButton} variant="ghost" size="icon" aria-label={expanded?t("还原 PDF 阅读"):t("展开 PDF 阅读")} onClick={()=>setExpanded(value=>!value)}><放大预览图标/></Button>
    {onOpenExternally?<Button variant="ghost" size="icon" aria-label={t("用系统程序打开")} onClick={()=>onOpenExternally(path)}><外部打开图标/></Button>:null}
    {onDownload?<Button variant="ghost" size="icon" aria-label={t("下载")} onClick={()=>onDownload(path)}><下载图标/></Button>:null}
    {onLocate?<Button variant="ghost" size="icon" aria-label={t("打开所在目录")} onClick={onLocate}><文件夹描边图标/></Button>:null}
    {navigation?.fileMenu ?? (onDelete||navigation?<div className="visual-preview-more" ref={menuRoot} onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();setMenu(false)}}}>
     <Button variant="ghost" size="icon" aria-label={t("文件操作")} aria-haspopup="menu" aria-expanded={menu} onClick={()=>setMenu(value=>!value)}>⋯</Button>
     {menu?<div className="visual-preview-menu" role="menu">
      {navigation?<Button role="menuitem" variant="ghost" size="sm" onClick={()=>{setMenu(false);navigation.onLocate()}}>{t("在文件里定位")}</Button>:null}
      {onDelete?<Button role="menuitem" variant="ghost" size="sm" onClick={()=>{setMenu(false);onDelete(path)}}>{进废纸篓?t("移到废纸篓"):t("永久删除")}</Button>:null}
     </div>:null}
    </div>:null)}
    {onClosePreview?<PreviewCloseButton onClose={onClosePreview}/>:null}
   </div>
  </header>
  <PdfCanvas range={range} base64={base64} path={path} expanded={expanded} fitContainer onExpandReading={()=>setExpanded(true)}/>
 </div>,portal)}</div>
}
