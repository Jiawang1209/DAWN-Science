import {useRef,useState,type PointerEvent} from 'react'
import type {PdfRect} from '../protocol/pdf-reading.js'
import {normalisePdfRegion,cropPdfCanvas} from './pdf-crop.js'
import {rectStyle} from './pdf-page.js'
import {t} from './i18n/index.js'
export type PdfRegion={page:number;rect:PdfRect;image:string}
export function PdfRegionSelector({page,onRegion,onError}:{page:number;onRegion:(region:PdfRegion)=>void;onError:(error:string)=>void}){
 const start=useRef<readonly[number,number]|undefined>(undefined),[rect,setRect]=useState<PdfRect>()
 const point=(event:PointerEvent<HTMLDivElement>)=>{const box=event.currentTarget.getBoundingClientRect();return[(event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height] as const}
 return <div className="pdf-region-selector" aria-label={t("框选 PDF 图表区域")} onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);start.current=point(event);setRect(undefined)}} onPointerMove={event=>{if(!start.current)return;try{setRect(normalisePdfRegion(start.current,point(event)))}catch{setRect(undefined)}}} onPointerCancel={()=>{start.current=undefined;setRect(undefined)}} onPointerUp={event=>{
  if(!start.current)return
  const a=start.current;start.current=undefined
  try{const region=normalisePdfRegion(a,point(event)),canvas=event.currentTarget.parentElement?.querySelector('canvas');if(!canvas)throw Error('Page unavailable');onRegion({page,rect:region,image:cropPdfCanvas(canvas,region)})}catch(reason){onError(reason instanceof Error?reason.message:String(reason))}setRect(undefined)
 }}>{rect?<span style={rectStyle(rect)}/>:null}</div>
}
